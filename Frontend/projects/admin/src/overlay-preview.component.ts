import { Component, DestroyRef, ElementRef, effect, inject, input, output, signal, viewChild } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { Subscription } from 'rxjs';
import { OVERLAY_PERIODS, OverlayPeriod, overlaySourceSize } from '../../../src/app/features/overlay/overlay.model';
import { OverlaySceneComponent } from '../../../src/app/features/overlay/overlay-scene.component';
import { OverlayShow } from '../../../src/app/features/overlay/overlay-show';
import { ChannelOverlay, ChannelOverlayService, ChannelOverlayTop, PERIOD_LABELS } from './channel-overlay.service';

/** Room for the status line under the overlay. */
const STATUS_HEIGHT = 70;

/** A read-only look at a channel's overlay: real viewers and the owner's appearance, any ranking at once. */
@Component({
  selector: 'admin-overlay-preview',
  imports: [OverlaySceneComponent],
  template: `<dialog #dialog aria-labelledby="overlay-preview-title" (close)="closed.emit()" (click)="$event.target === dialog && dialog.close()">
    <div class="content">
      <header>
        <div><p class="eyebrow">ОВЕРЛЕЙ</p><h2 id="overlay-preview-title">{{ name() }}</h2></div>
        <button type="button" class="secondary" (click)="dialog.close()">Закрыть</button>
      </header>
      @if (overlay(); as overlay) {
        <div class="watch">
          <p>{{ overlay.isLive ? 'Канал в эфире.' : 'Канал не в эфире: показы начнутся вместе со стримом.' }}
            В отдельном окне оверлей работает как в OBS: с очередью, частотой и приростом опыта.</p>
          <button type="button" (click)="watch()">Наблюдать</button>
        </div>
        <div class="bar">
          <div class="periods" role="group" aria-label="Какой топ показать">
            @for (item of periods; track item) {
              <button type="button" [class.secondary]="period() !== item" [attr.aria-pressed]="period() === item" (click)="open(item)">{{ labels[item] }}</button>
            }
          </div>
          <button type="button" class="secondary" [disabled]="!top()?.viewers?.length || playing()" (click)="play()">Показать анимацию</button>
        </div>
        @if (topFailed()) {
          <p role="alert" class="notice error">Не удалось загрузить топ.</p> <button type="button" (click)="open(period())">Повторить</button>
        } @else if (top()?.viewers?.length === 0) {
          <p role="status" class="notice">В этом топе пока нет зрителей.</p>
        } @else {
          <app-overlay-scene [settings]="overlay.settings" [period]="period()" [show]="show" [attr.aria-busy]="!top()" />
        }
        <ul class="muted">
          @if (!overlay.exists) { <li>Стример ещё не открывал настройки оверлея. Показан стандартный вид.</li> }
          @else if (overlay.settings[period()].enabled) { <li>В OBS этот топ выходит раз в {{ overlay.settings[period()].intervalMinutes }} мин на {{ overlay.settings.durationSeconds }} с, только во время стрима.</li> }
          @else { <li>Стример выключил этот топ: в OBS он не появляется.</li> }
          @if (period() === 'stream' && top()?.streamStartedAt; as startedAt) {
            <li>{{ top()!.isLive ? 'Текущий стрим' : 'Последний стрим' }}, начало {{ when(startedAt) }}.
              @if (top()!.viewers.length < 3) { В OBS топ стрима появляется, когда в нём хотя бы 3 зрителя. }</li>
          }
          @if (overlay.settings.showGains) { <li>Прирост опыта считается от прошлого показа, поэтому он виден в окне наблюдения со второго показа топа.</li> }
          <li>Просмотр не попадает в статистику канала.</li>
        </ul>
      } @else if (failed()) {
        <p role="alert" class="notice error">Не удалось загрузить оверлей.</p> <button type="button" (click)="load()">Повторить</button>
      } @else { <p role="status" class="notice">Загружаем оверлей…</p> }
    </div>
  </dialog>`,
  styles: `
    dialog { width: min(720px, calc(100vw - 24px)); max-height: calc(100dvh - 24px); padding: 0; border: 1px solid #32303d; border-radius: 14px; background: #191921; color: inherit; }
    dialog::backdrop { background: #08080cc0; }
    .content { padding: clamp(16px, 4vw, 26px); }
    header, .bar { display: flex; flex-wrap: wrap; justify-content: space-between; align-items: center; gap: 10px; }
    header .eyebrow { margin: 0; }
    h2 { margin: 6px 0 0; font-size: 20px; overflow-wrap: anywhere; }
    .watch { display: flex; flex-wrap: wrap; align-items: center; gap: 10px 16px; margin-top: 16px; padding: 12px 14px; border: 1px solid #32303d; border-radius: 10px; }
    .watch p { flex: 1 1 280px; margin: 0; font-size: 13px; line-height: 1.5; }
    .bar { margin: 18px 0 12px; }
    .periods { display: flex; flex-wrap: wrap; gap: 6px; }
    .secondary { background: transparent; }
    ul { margin: 14px 0 0; padding-left: 18px; font-size: 13px; }`
})
export class OverlayPreviewComponent {
  private readonly service = inject(ChannelOverlayService);
  private readonly destroyRef = inject(DestroyRef);
  readonly channelId = input.required<number>();
  readonly name = input.required<string>();
  readonly closed = output<void>();

  readonly periods = OVERLAY_PERIODS;
  readonly labels = PERIOD_LABELS;
  readonly show = new OverlayShow();
  readonly overlay = signal<ChannelOverlay | null>(null);
  readonly failed = signal(false);
  readonly period = signal<OverlayPeriod>('stream');
  readonly top = signal<ChannelOverlayTop | null>(null);
  readonly topFailed = signal(false);
  readonly playing = signal(false);

  private readonly dialog = viewChild.required<ElementRef<HTMLDialogElement>>('dialog');
  private readonly dateTime = new Intl.DateTimeFormat('ru-RU', { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' });
  private request?: Subscription;

  constructor() {
    effect(() => {
      const dialog = this.dialog().nativeElement;
      if (!dialog.open) dialog.showModal();
    });
    effect(() => { this.channelId(); this.load(); });
    this.destroyRef.onDestroy(() => this.show.stop());
  }

  load(): void {
    this.failed.set(false);
    this.service.getOverlay(String(this.channelId())).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: overlay => { this.overlay.set(overlay); this.open(this.period()); },
      error: () => this.failed.set(true)
    });
  }

  open(period: OverlayPeriod): void {
    // A slow answer for the previous tab must not replace the current one.
    this.request?.unsubscribe();
    this.show.stop();
    this.show.visible.set(false);
    this.period.set(period); this.top.set(null); this.topFailed.set(false); this.playing.set(false);
    this.request = this.service.getTop(String(this.channelId()), period).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: top => { this.top.set(top); this.showStill(); },
      error: () => this.topFailed.set(true)
    });
  }

  play(): void {
    const { rows, durationSeconds } = this.overlay()!.settings;
    this.playing.set(true);
    this.show.play({ latest: this.top()!.viewers, previous: null, rowCount: rows, durationMs: durationSeconds * 1000, onDone: () => this.showStill() });
  }

  /** One window per channel, so several channels can be watched side by side. */
  watch(): void {
    const { width, height } = overlaySourceSize(this.overlay()!.settings);
    window.open(`/live-overlay/${this.channelId()}?name=${encodeURIComponent(this.name())}`, `overlay-${this.channelId()}`,
      `popup,width=${width},height=${height + STATUS_HEIGHT}`);
  }

  when(value: string): string { return this.dateTime.format(new Date(value)); }

  private showStill(): void {
    this.playing.set(false);
    this.show.still(this.top()!.viewers, null, this.overlay()!.settings.rows);
  }
}
