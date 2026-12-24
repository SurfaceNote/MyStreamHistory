import { ChangeDetectionStrategy, Component, computed, effect, ElementRef, inject, input, signal } from '@angular/core';
import { OverlayCardComponent } from './overlay-card.component';
import { OverlayShow } from './overlay-show';
import { OVERLAY_CARD_WIDTH, OVERLAY_MARGIN, OVERLAY_SCALE, OverlayPeriod, OverlaySettings } from './overlay.model';

/** The card over a mock stream picture, scaled down to the available width. */
@Component({
  selector: 'app-overlay-scene',
  standalone: true,
  imports: [OverlayCardComponent],
  template: `<div [style.zoom]="scale()">
    <app-overlay-card [settings]="settings()" [period]="period()" [rows]="show().rows()" [visible]="show().visible()" />
  </div>`,
  styles: `:host {
    display: block;
    box-sizing: border-box;
    min-height: 200px;
    padding: 16px;
    overflow: hidden;
    background: linear-gradient(160deg, #35505a, #26383f 45%, #4a4636);
    border-radius: 14px;
  }`,
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class OverlaySceneComponent {
  readonly settings = input.required<OverlaySettings>();
  readonly period = input.required<OverlayPeriod>();
  readonly show = input.required<OverlayShow>();

  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly width = signal(0);
  /** The largest card always fits, so the three sizes stay comparable. */
  readonly scale = computed(() => Math.min(1,
    Math.max(0, this.width() - OVERLAY_MARGIN * 2) / (OVERLAY_CARD_WIDTH * OVERLAY_SCALE.large)));

  constructor() {
    effect(onCleanup => {
      const host = this.host.nativeElement;
      const observer = new ResizeObserver(() => this.width.set(host.clientWidth));
      observer.observe(host);
      onCleanup(() => observer.disconnect());
    });
  }
}
