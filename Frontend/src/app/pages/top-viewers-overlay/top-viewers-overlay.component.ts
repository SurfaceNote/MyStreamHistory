import { DOCUMENT } from '@angular/common';
import { HttpErrorResponse } from '@angular/common/http';
import { afterNextRender, Component, inject, OnDestroy, signal } from '@angular/core';
import { ActivatedRoute } from '@angular/router';
import { Observable, Subscription, timeout } from 'rxjs';
import { OverlayCardComponent } from '../../features/overlay/overlay-card.component';
import { nextShow, OverlayTimes, pauseSeconds, ScheduledShow } from '../../features/overlay/overlay-schedule';
import { OverlayShow } from '../../features/overlay/overlay-show';
import { legacyOverlaySettings, OVERLAY_PERIODS, OverlayPeriod, OverlaySettings, OverlayTop, OverlayViewer } from '../../features/overlay/overlay.model';
import { OverlayService } from '../../features/overlay/overlay.service';
import { LocaleService } from '../../i18n/locale.service';

/** What was shown last: survives a reload of the OBS source. */
interface ShownTop {
  shownAt: number;
  periodKey?: string;
  viewers?: OverlayViewer[];
}

/** What the overlay is doing now. OBS shows none of it; the admin's live view does. */
export interface OverlayStatus {
  state: 'loading' | 'failed' | 'offline' | 'off' | 'waiting' | 'showing';
  next?: ScheduledShow;
  /** Tops that had too few viewers at the last attempt. */
  empty: OverlayPeriod[];
}

const REQUEST_TIMEOUT = 15 * 1000;
const FIRST_RETRY = 5 * 1000;
const MINUTE = 60 * 1000;
/** A revoked link never comes back; keep checking only in case the answer was wrong. */
const REVOKED_RETRY = 10 * MINUTE;
/** One or two people are not a ranking yet, so the top of a stream waits for its audience. */
const MIN_STREAM_VIEWERS = 3;

@Component({
  imports: [OverlayCardComponent],
  selector: 'app-top-viewers-overlay',
  standalone: true,
  template: `
    <main class="overlay-stage" [attr.aria-label]="locale.t('overlay.label')">
      @if (card(); as card) {
        <app-overlay-card [settings]="card.settings" [period]="card.period" [rows]="show.rows()" [visible]="show.visible()" />
      }
    </main>`,
  styleUrl: './top-viewers-overlay.component.scss'
})
export class TopViewersOverlayComponent implements OnDestroy {
  readonly locale = inject(LocaleService);
  private readonly document = inject(DOCUMENT);
  private readonly route = inject(ActivatedRoute);
  private readonly service = inject(OverlayService);

  readonly show = new OverlayShow();
  /** The look is fixed when a card appears: new settings apply from the next one. */
  readonly card = signal<{ settings: OverlaySettings; period: OverlayPeriod } | null>(null);

  readonly status = signal<OverlayStatus>({ state: 'loading', empty: [] });

  private token?: string;
  private twitchId?: number;
  private settings: OverlaySettings | null = null;
  private live = false;
  private shown: Partial<Record<OverlayPeriod, ShownTop>> = {};
  private notBefore: OverlayTimes = {};
  private freeAt = 0;
  /** A card is loading or on screen. */
  private busy = false;
  private failedLoads = 0;
  private failedTops = 0;
  private refreshTimer?: ReturnType<typeof setTimeout>;
  private showTimer?: ReturnType<typeof setTimeout>;
  private readonly requests = new Subscription();

  constructor() { afterNextRender(() => this.initialize()); }

  private initialize(): void {
    this.document.documentElement.classList.add('obs-overlay');
    this.document.body.classList.add('obs-overlay');

    const { paramMap } = this.route.snapshot;
    const twitchId = Number(paramMap.get('twitchId'));
    if (paramMap.has('token')) {
      this.token = paramMap.get('token')!;
      this.shown = this.loadShown();
      this.refresh();
    } else if (/^\d+$/.test(paramMap.get('twitchId') ?? '') && Number.isSafeInteger(twitchId) && twitchId > 0) {
      this.twitchId = twitchId;
      this.shown = this.loadShown();
      this.settings = legacyOverlaySettings(this.locale.language());
      this.live = true;
      this.plan();
    }
  }

  ngOnDestroy(): void {
    this.document.documentElement.classList.remove('obs-overlay');
    this.document.body.classList.remove('obs-overlay');
    clearTimeout(this.refreshTimer);
    clearTimeout(this.showTimer);
    this.requests.unsubscribe();
    this.show.stop();
  }

  /** Picks up new settings and the start or end of a stream, so the link in OBS never has to change. */
  private refresh(): void {
    this.request(this.service.getOverlay(this.token!), overlay => {
      this.failedLoads = 0;
      this.settings = overlay.settings;
      this.live = overlay.isLive;
      this.refreshTimer = setTimeout(() => this.refresh(), MINUTE);
      this.plan();
    }, error => {
      const revoked = error instanceof HttpErrorResponse && error.status === 404;
      if (revoked) this.settings = null;
      this.refreshTimer = setTimeout(() => this.refresh(), revoked ? REVOKED_RETRY : retryDelay(this.failedLoads++));
      this.plan();
    });
  }

  private plan(): void {
    clearTimeout(this.showTimer);
    if (this.busy) return;
    const now = Date.now();
    const next = this.live && this.settings
      ? nextShow(this.settings, this.shownTimes(now), this.freeAt, now, this.notBefore) : null;
    if (next) this.showTimer = setTimeout(() => this.open(next.period), next.at - now);
    this.status.set({
      state: this.failedLoads || this.failedTops ? 'failed' : !this.settings ? 'loading' : !this.live ? 'offline' : next ? 'waiting' : 'off',
      next: next ?? undefined,
      empty: OVERLAY_PERIODS.filter(item => this.settings?.[item].enabled && this.notBefore[item]! > now)
    });
  }

  private open(period: OverlayPeriod): void {
    const settings = this.settings!;
    this.busy = true;
    this.request(this.token ? this.service.getTop(this.token, period) : this.service.getLegacyTop(this.twitchId!), top => {
      this.failedTops = 0;
      if (top.viewers.length < (period === 'stream' ? MIN_STREAM_VIEWERS : 1)) {
        this.notBefore[period] = Date.now() + MINUTE;
        this.busy = false;
        this.plan();
        return;
      }
      this.play(settings, period, top);
    }, () => {
      this.freeAt = Date.now() + retryDelay(this.failedTops++);
      this.busy = false;
      this.plan();
    });
  }

  private play(settings: OverlaySettings, period: OverlayPeriod, top: OverlayTop): void {
    const before = this.shown[period];
    const comparable = before?.viewers && before.periodKey === top.periodKey;
    this.shown[period] = { ...before, shownAt: Date.now() };
    this.saveShown();
    this.card.set({ settings, period });
    this.status.set({ state: 'showing', empty: [] });
    this.show.play({
      latest: top.viewers,
      previous: comparable ? before.viewers! : null,
      rowCount: settings.rows,
      durationMs: settings.durationSeconds * 1000,
      // Only a ranking that was actually shown becomes the base for the next comparison.
      onRanked: () => {
        this.shown[period] = { ...this.shown[period]!, ...top };
        this.saveShown();
      },
      onDone: () => {
        this.busy = false;
        this.freeAt = Date.now() + pauseSeconds(this.settings ?? settings) * 1000;
        this.plan();
      }
    });
  }

  private request<T>(source: Observable<T>, next: (value: T) => void, failed: (error: unknown) => void): void {
    this.requests.add(source.pipe(timeout(REQUEST_TIMEOUT)).subscribe({
      next,
      error: error => {
        // The message of an HTTP error contains the address, and with it the token.
        console.error('Failed to load the OBS overlay', error instanceof HttpErrorResponse ? error.status : error);
        failed(error);
      }
    }));
  }

  private shownTimes(now: number): OverlayTimes {
    const times: OverlayTimes = {};
    for (const period of OVERLAY_PERIODS) {
      const shownAt = this.shown[period]?.shownAt;
      // A time in the future means the computer's clock was changed.
      if (shownAt !== undefined && shownAt <= now) times[period] = shownAt;
    }
    return times;
  }

  /** The storage belongs to the OBS browser; a part of the token is enough to tell overlays apart. */
  private get storageKey(): string { return `overlay_shown_${this.token ? this.token.slice(0, 12) : this.twitchId}`; }

  private saveShown(): void {
    try { localStorage.setItem(this.storageKey, JSON.stringify(this.shown)); } catch { /* Storage is optional. */ }
  }

  private loadShown(): Partial<Record<OverlayPeriod, ShownTop>> {
    try {
      const saved = JSON.parse(localStorage.getItem(this.storageKey) ?? '{}');
      return Object.fromEntries(OVERLAY_PERIODS.filter(period => isShownTop(saved?.[period])).map(period => [period, saved[period]]));
    } catch { return {}; }
  }
}

function retryDelay(failures: number): number { return Math.min(FIRST_RETRY * 2 ** failures, MINUTE); }

function isShownTop(value: any): value is ShownTop {
  return Number.isFinite(value?.shownAt) && (value.viewers === undefined || Array.isArray(value.viewers) &&
    value.viewers.every((viewer: any) => typeof viewer?.twitchUserId === 'string' && Number.isFinite(viewer.experience)));
}
