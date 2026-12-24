import { ChangeDetectionStrategy, Component, computed, DestroyRef, effect, inject, signal, untracked } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { OverlaySceneComponent } from '../../../../features/overlay/overlay-scene.component';
import { sampleTop } from '../../../../features/overlay/overlay-sample';
import { planHour, scheduleFits } from '../../../../features/overlay/overlay-schedule';
import { OverlayShow } from '../../../../features/overlay/overlay-show';
import {
  OVERLAY_PERIODS, OverlayPeriod, OverlayRowCount, OverlaySettings, OverlaySize, OverlayStyle,
  OwnerOverlay, overlaySourceSize
} from '../../../../features/overlay/overlay.model';
import { LocaleService, LocalizedMessage } from '../../../../i18n/locale.service';
import { TranslationKey } from '../../../../i18n/translations';
import { TranslatePipe } from '../../../../i18n/translate.pipe';
import { AnalyticsService } from '../../../../service/analytics.service';
import { SettingsService } from '../../../../service/settings.service';

@Component({
  imports: [TranslatePipe, OverlaySceneComponent],
  selector: 'app-overlay-settings',
  standalone: true,
  templateUrl: './overlay-settings.component.html',
  styleUrl: './overlay-settings.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class OverlaySettingsComponent {
  readonly locale = inject(LocaleService);
  private readonly api = inject(SettingsService);
  private readonly analytics = inject(AnalyticsService);
  private readonly destroyRef = inject(DestroyRef);

  readonly periods = OVERLAY_PERIODS;
  readonly styles: OverlayStyle[] = ['card', 'compact', 'plain'];
  readonly sizes: OverlaySize[] = ['small', 'medium', 'large'];
  readonly rowCounts: OverlayRowCount[] = [3, 5, 10];
  readonly accents = ['#a3baff', '#c9a6ff', '#ff9ec4', '#ffb27a', '#ffe08a', '#7fe0b5'];

  private readonly saved = signal<OwnerOverlay | null>(null);
  readonly draft = signal<OverlaySettings | null>(null);
  readonly loadFailed = signal(false);
  readonly saving = signal(false);
  readonly saveStatus = signal<LocalizedMessage>('');
  readonly saveFailed = signal(false);
  readonly dirty = computed(() => JSON.stringify(this.draft()) !== JSON.stringify(this.saved()?.settings ?? null));

  /** Hidden by default: a streamer can open this page while the screen is on air. */
  readonly revealed = signal(false);
  readonly confirmingRotation = signal(false);
  readonly rotating = signal(false);
  readonly linkStatus = signal<LocalizedMessage>('');
  readonly linkFailed = signal(false);
  readonly url = computed(() => `${window.location.origin}/overlay/${this.saved()?.token ?? ''}`);
  readonly maskedUrl = computed(() => `${window.location.origin}/overlay/${'•'.repeat(12)}`);

  readonly sourceSize = computed(() => overlaySourceSize(this.draft()!));
  readonly plan = computed(() => planHour(this.draft()!).map(show => ({ period: show.period, left: show.at / 36000 })));
  readonly fits = computed(() => scheduleFits(this.draft()!));
  readonly minutesOnScreen = computed(() => Math.round(this.plan().length * this.draft()!.durationSeconds / 60));

  readonly show = new OverlayShow();
  readonly previewPeriod = signal<OverlayPeriod>('stream');
  readonly playing = signal(false);

  constructor() {
    this.load();
    // The confirmation must not stay over the page, where the link is copied next.
    effect(onCleanup => {
      if (!this.saveStatus() || this.saveFailed()) return;
      const timer = setTimeout(() => this.saveStatus.set(''), 5000);
      onCleanup(() => clearTimeout(timer));
    });
    // The preview always reflects the unsaved settings; a change interrupts the animation.
    effect(() => {
      const settings = this.draft();
      const period = this.previewPeriod();
      if (settings) untracked(() => this.showStill(settings, period));
    });
    this.destroyRef.onDestroy(() => this.show.stop());
  }

  load(): void {
    this.loadFailed.set(false);
    this.api.getOverlay(this.locale.language()).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: overlay => this.accept(overlay),
      error: () => this.loadFailed.set(true)
    });
  }

  update(change: Partial<OverlaySettings>): void {
    this.draft.update(settings => ({ ...settings!, ...change }));
    this.saveStatus.set('');
  }

  toggleTop(period: OverlayPeriod, enabled: boolean): void {
    this.update({ [period]: { ...this.draft()![period], enabled } });
    if (enabled) this.previewPeriod.set(period);
  }

  setInterval(period: OverlayPeriod, value: string): void {
    this.update({ [period]: { ...this.draft()![period], intervalMinutes: Number(value) } });
  }

  showsPerHour(period: OverlayPeriod): number { return this.plan().filter(show => show.period === period).length; }

  key(prefix: string, value: string): TranslationKey { return (prefix + '.' + value) as TranslationKey; }

  reset(): void {
    this.draft.set(this.saved()!.settings);
    this.saveStatus.set('');
  }

  save(): void {
    if (this.saving()) return;
    this.saving.set(true);
    this.saveStatus.set('');
    this.api.saveOverlay(this.draft()!).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: overlay => {
        this.saving.set(false);
        this.accept(overlay);
        this.setSaveStatus('settings.overlaySaved');
      },
      error: () => {
        this.saving.set(false);
        this.setSaveStatus('settings.overlaySaveFailed', true);
      }
    });
  }

  play(): void {
    const settings = this.draft()!;
    const period = this.previewPeriod();
    this.playing.set(true);
    this.show.play({
      ...sampleTop(period), rowCount: settings.rows, durationMs: settings.durationSeconds * 1000,
      onDone: () => this.showStill(settings, period)
    });
  }

  async copyLink(): Promise<void> {
    try {
      await navigator.clipboard.writeText(this.url());
      this.setLinkStatus('settings.linkCopied');
      this.analytics.trackEvent('overlay_link_copy');
    } catch {
      this.revealed.set(true);
      this.setLinkStatus('settings.copyFailed', true);
    }
  }

  rotateToken(): void {
    if (this.rotating()) return;
    this.rotating.set(true);
    this.api.rotateOverlayToken().pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: ({ token }) => {
        this.rotating.set(false);
        this.confirmingRotation.set(false);
        // Only the link changes; settings that are being edited stay as they are.
        this.saved.update(saved => ({ ...saved!, token }));
        this.setLinkStatus('settings.overlayLinkRotated');
      },
      error: () => {
        this.rotating.set(false);
        this.setLinkStatus('settings.overlayRotateFailed', true);
      }
    });
  }

  private accept(overlay: OwnerOverlay): void {
    this.saved.set(overlay);
    this.draft.set(overlay.settings);
  }

  private showStill(settings: OverlaySettings, period: OverlayPeriod): void {
    const { latest, previous } = sampleTop(period);
    this.playing.set(false);
    this.show.still(latest, previous, settings.rows);
  }

  private setSaveStatus(message: LocalizedMessage, failed = false): void {
    this.saveFailed.set(failed);
    this.saveStatus.set(message);
  }

  private setLinkStatus(message: LocalizedMessage, failed = false): void {
    this.linkFailed.set(failed);
    this.linkStatus.set(message);
  }
}
