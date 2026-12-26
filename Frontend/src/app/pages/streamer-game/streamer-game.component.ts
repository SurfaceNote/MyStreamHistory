import { Component, OnDestroy, OnInit, inject } from '@angular/core';
import { Location } from '@angular/common';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { Subscription } from 'rxjs';
import { GameArtComponent } from '../../components/game-art/game-art.component';
import { ResponseStatusService } from '../../core/api/response-status.service';
import { LocaleService } from '../../i18n/locale.service';
import { LocalPathPipe, TranslatePipe } from '../../i18n/translate.pipe';
import { TranslationKey } from '../../i18n/translations';
import { ViewerLevelBadgeComponent } from '../../components/viewer-level-badge/viewer-level-badge.component';
import { StreamerGame, StreamerGameHistory, StreamerGamePlaythrough } from '../../models/game.model';
import { PlaythroughStatus } from '../../models/playthrough.model';
import { AnalyticsService } from '../../service/analytics.service';
import { GameService } from '../../service/game.service';
import { SeoService } from '../../service/seo.service';
import { gameIdFromSegment, gameSourceFromState, streamerGamePath } from '../game/game-path';
import { GamePathPipe } from '../game/game-path.pipe';

/** Streams shown at first and added by "Show more". */
const PAGE_SIZE = 20;
/** Shorter pauses are the usual rhythm of a channel and are not marked. */
const BREAK_DAYS = 7;
/** `?playthrough=` value that opens the streams outside playthroughs. */
const OUTSIDE = 'none';
const DEFAULT_AVATAR = 'https://static-cdn.jtvnw.net/user-default-pictures-uv/cdd517fe-def4-11e9-948e-784f43822e80-profile_image-300x300.png';

/** How one streamer played one game stream by stream: a tab for each playthrough and one for the streams outside them, or a single history when there are no playthroughs. Game links on a streamer's profile lead here. */
@Component({
  selector: 'app-streamer-game',
  imports: [TranslatePipe, LocalPathPipe, GamePathPipe, RouterLink, GameArtComponent, ViewerLevelBadgeComponent],
  templateUrl: './streamer-game.component.html',
  styleUrl: './streamer-game.component.scss'
})
export class StreamerGameComponent implements OnInit, OnDestroy {
  readonly locale = inject(LocaleService);
  private readonly games = inject(GameService);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly location = inject(Location);
  private readonly seo = inject(SeoService);
  private readonly responseStatus = inject(ResponseStatusService);
  private readonly analytics = inject(AnalyticsService);

  streamerId = '';
  data: StreamerGame | null = null;
  isLoading = false;
  error: 'notFound' | 'failed' | null = null;
  playthrough: StreamerGamePlaythrough | null = null;
  /** What is on screen: the selected playthrough, or the streams outside playthroughs. */
  history: StreamerGameHistory | null = null;
  timelineCount = PAGE_SIZE;
  viewersState: 'loading' | 'failed' | null = null;
  shareState: 'copied' | 'failed' | null = null;
  readonly defaultAvatar = DEFAULT_AVATAR;
  private requestedPlaythrough: string | null = null;
  private shareTimer?: ReturnType<typeof setTimeout>;
  private querySub?: Subscription;
  private routeSub?: Subscription;
  private dataSub?: Subscription;
  private viewersSub?: Subscription;
  /** How many viewers of each history were asked for; the list itself may be shorter when it changes between pages. */
  private readonly viewersLoaded = new WeakMap<StreamerGameHistory, number>();

  readonly statusLabels: Record<PlaythroughStatus, TranslationKey> = {
    Playing: 'ui.playing', Completed: 'ui.completed', Planned: 'ui.planned', Dropped: 'ui.dropped'
  };

  ngOnInit(): void {
    this.querySub = this.route.queryParamMap.subscribe(params => {
      this.requestedPlaythrough = params.get('playthrough');
      if (this.data) {
        this.selectPlaythrough();
        this.updateSeo(this.data);
      }
    });
    this.routeSub = this.route.paramMap.subscribe(params => {
      const segment = params.get('gameId') ?? '';
      const gameId = gameIdFromSegment(segment);
      const streamerId = params.get('twitchId') ?? '';
      // A slug fix only changes the URL: keep the loaded data.
      if (this.data && this.streamerId === streamerId && this.data.summary.twitchId === gameId) return;
      this.streamerId = streamerId;
      if (!gameId || !/^\d{1,10}$/.test(streamerId)) this.showError('notFound', { status: 404 });
      else this.load(streamerId, gameId, segment);
    });
  }

  ngOnDestroy(): void {
    this.routeSub?.unsubscribe();
    this.querySub?.unsubscribe();
    clearTimeout(this.shareTimer);
    this.dataSub?.unsubscribe();
    this.viewersSub?.unsubscribe();
  }

  private load(streamerId: string, gameId: string, segment: string): void {
    const navigation = this.router.getCurrentNavigation() ?? this.router.lastSuccessfulNavigation;
    const source = gameSourceFromState(navigation?.extras.state);
    this.isLoading = true;
    this.error = null;
    this.data = null;
    this.playthrough = null;
    this.history = null;
    this.dataSub?.unsubscribe();
    this.dataSub = this.games.getStreamerGame(streamerId, gameId).subscribe({
      next: data => {
        this.responseStatus.reset();
        this.data = data;
        this.selectPlaythrough();
        this.isLoading = false;
        this.analytics.trackEvent('streamer_game_open', { source, is_game: data.summary.isGame, streams: data.streams.length, playthroughs: this.playthroughs.length });
        const canonical = streamerGamePath(streamerId, data.summary.twitchId, data.summary.name);
        if (canonical.endsWith('/' + segment)) this.updateSeo(data);
        else void this.router.navigateByUrl(this.locale.path(canonical) + this.playthroughQuery(this.requestedPlaythrough), { replaceUrl: true }).then(() => this.updateSeo(data));
      },
      error: err => this.showError(err?.status === 404 ? 'notFound' : 'failed', err)
    });
  }

  get playthroughs(): StreamerGamePlaythrough[] { return this.data?.playthroughs ?? []; }

  /** Playthroughs, then null for the streams outside them; empty when there is nothing to choose from. */
  get tabs(): (StreamerGamePlaythrough | null)[] {
    const tabs = [...this.playthroughs, ...(this.data?.history ? [null] : [])];
    return tabs.length > 1 ? tabs : [];
  }

  /** The tab from the link, otherwise the playthrough streamed last. */
  private selectPlaythrough(): void {
    const lastStream = (run: StreamerGamePlaythrough) => Date.parse(run.streams.at(-1)!.startedAt);
    const outside = this.requestedPlaythrough === OUTSIDE && !!this.data?.history;
    const selected = outside ? null : this.playthroughs.find(run => run.id === this.requestedPlaythrough)
      ?? this.playthroughs.reduce<StreamerGamePlaythrough | null>((latest, run) => !latest || lastStream(run) > lastStream(latest) ? run : latest, null);
    this.playthrough = selected;
    const history = selected ?? this.data?.history ?? null;
    if (history === this.history) return;
    this.history = history;
    this.timelineCount = PAGE_SIZE;
    this.viewersSub?.unsubscribe();
    this.viewersState = null;
  }

  /** Address of this page with the playthrough, or the streams outside them, opened; the same for the switcher and for sharing. */
  playthroughUrl(run: StreamerGamePlaythrough | null): string {
    const { twitchId, name } = this.data!.summary;
    return this.locale.path(streamerGamePath(this.streamerId, twitchId, name)) + this.playthroughQuery(this.tabs.length ? run?.id ?? OUTSIDE : null);
  }

  /** Switches in place: a router navigation would scroll the page to the top. Modified clicks open the link as usual. */
  choosePlaythrough(run: StreamerGamePlaythrough | null, event: MouseEvent): void {
    if (event.button || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    this.requestedPlaythrough = run?.id ?? OUTSIDE;
    this.selectPlaythrough();
    this.location.replaceState(this.playthroughUrl(run));
    this.updateSeo(this.data!);
  }

  private playthroughQuery(id: string | null): string {
    return id ? '?playthrough=' + encodeURIComponent(id) : '';
  }

  private showError(kind: 'notFound' | 'failed', err: { status?: number }): void {
    this.isLoading = false;
    this.data = null;
    this.error = kind;
    this.responseStatus.fail(err);
    this.seo.update({
      title: this.locale.t(kind === 'notFound' ? 'error.notFound' : 'error.unavailable'),
      description: this.locale.t(kind === 'notFound' ? 'streamerGame.notFound' : 'error.unavailable'),
      noIndex: true
    });
  }

  private updateSeo({ summary, streamer }: StreamerGame): void {
    const params = { name: streamer.streamerDisplayName, game: summary.name };
    this.seo.update({
      title: this.locale.t('streamerGame.title', params) + ' — MyStreamHistory',
      description: (this.history ? this.historySummary(this.history).replace(/\.$/, '') + '. ' : '') + this.locale.t('seo.streamerGameDescription', params),
      preview: {
        path: `/profile/${this.streamerId}/game/${summary.twitchId}`,
        playthrough: this.playthrough?.id ?? 'none',
        version: `${this.playthrough?.status ?? 'none'}-${this.history?.streams.length ?? 0}`
      },
      // One streamer's list of streams is too thin for a search result; the profile and the game page are indexed.
      noIndex: true
    });
  }

  private historySummary(history: StreamerGameHistory): string {
    return (this.playthrough ? this.locale.t(this.statusLabels[this.playthrough.status]) + ' · ' : '') + this.historyTotals(history);
  }

  historyTotals(run: StreamerGameHistory): string {
    return `${this.streamsLabel(run)} · ${this.locale.duration(run.minutes)}`;
  }

  streamsLabel(run: StreamerGameHistory): string {
    return `${this.locale.number(run.streams.length, 0)} ${this.locale.countLabel('streams', run.streams.length)}`;
  }

  /** Between streams outside playthroughs the game may have been played in a playthrough, so that is no break. */
  isBreak(days: number): boolean {
    return days >= BREAK_DAYS && (!!this.playthrough || !this.playthroughs.length);
  }

  /** Streams of the history on screen, from its first stream. */
  get timeline() {
    const streams = this.history?.streams ?? [];
    const longest = Math.max(1, ...streams.map(stream => stream.minutes));
    return streams.slice(0, this.timelineCount).map((stream, index) => ({
      ...stream,
      number: index + 1,
      share: Math.round(stream.minutes / longest * 100),
      finale: this.playthrough?.status === 'Completed' && index === streams.length - 1
    }));
  }
  showMoreTimeline(): void { this.timelineCount += PAGE_SIZE; }

  get hasMoreViewers(): boolean {
    const audience = this.history?.audience;
    return !!audience && this.viewersOffset(this.history!) < audience.viewersCount;
  }

  private viewersOffset(history: StreamerGameHistory): number {
    return this.viewersLoaded.get(history) ?? history.audience?.viewers.length ?? 0;
  }

  showMoreViewers(): void {
    const history = this.history;
    const audience = history?.audience;
    if (!this.data || !history || !audience || this.viewersState === 'loading') return;
    const offset = this.viewersOffset(history);
    this.viewersState = 'loading';
    this.viewersSub = this.games.getStreamerGameViewers(this.streamerId, this.data.summary.twitchId, this.playthrough?.id ?? null, offset).subscribe({
      next: page => {
        // During a live stream people change places between pages.
        const shown = new Set(audience.viewers.map(viewer => viewer.twitchUserId));
        audience.viewers = [...audience.viewers, ...page.viewers.filter(viewer => !shown.has(viewer.twitchUserId))];
        this.viewersLoaded.set(history, page.viewers.length ? offset + page.viewers.length : audience.viewersCount);
        this.viewersState = null;
      },
      error: () => { this.viewersState = 'failed'; }
    });
  }

  /** The system share sheet where there is one (phones), otherwise the clipboard. */
  async share(): Promise<void> {
    if (!this.data || !this.history) return;
    const contentType = this.playthrough ? 'playthrough' : 'streamer_game';
    const { summary } = this.data;
    const url = window.location.origin + this.playthroughUrl(this.playthrough);
    if (navigator.share && window.matchMedia('(pointer: coarse)').matches) {
      try {
        await navigator.share({ title: this.locale.t('streamerGame.title', { name: this.data.streamer.streamerDisplayName, game: summary.name }), url });
        this.analytics.trackEvent('share', { method: 'system', content_type: contentType });
        return;
      } catch (error) {
        if ((error as DOMException)?.name === 'AbortError') return;
      }
    }
    try {
      await navigator.clipboard.writeText(url);
      this.analytics.trackEvent('share', { method: 'link', content_type: contentType });
      this.shareState = 'copied';
    } catch {
      this.shareState = 'failed';
    }
    clearTimeout(this.shareTimer);
    this.shareTimer = setTimeout(() => { this.shareState = null; }, 2500);
  }
}
