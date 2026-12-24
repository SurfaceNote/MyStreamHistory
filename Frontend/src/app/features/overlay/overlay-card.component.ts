import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import { LANGUAGES } from '../../i18n/languages';
import { LocaleService } from '../../i18n/locale.service';
import { TranslationKey } from '../../i18n/translations';
import { OVERLAY_CARD_WIDTH, OVERLAY_GEOMETRY, OVERLAY_SCALE, OverlayPeriod, OverlaySettings, overlayListHeight } from './overlay.model';
import { OverlayRow } from './overlay-show';

/** The card itself, shared by the OBS page and the preview in the settings. */
@Component({
  selector: 'app-overlay-card',
  standalone: true,
  templateUrl: './overlay-card.component.html',
  styleUrl: './overlay-card.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class OverlayCardComponent {
  private readonly locale = inject(LocaleService);
  readonly settings = input.required<OverlaySettings>();
  readonly period = input.required<OverlayPeriod>();
  readonly rows = input.required<OverlayRow[]>();
  readonly visible = input.required<boolean>();

  readonly width = OVERLAY_CARD_WIDTH;
  readonly geometry = computed(() => OVERLAY_GEOMETRY[this.settings().style]);
  readonly scale = computed(() => OVERLAY_SCALE[this.settings().size]);
  readonly listHeight = computed(() => overlayListHeight(this.settings().style, this.settings().rows));

  /** The card speaks the language chosen for the stream, not the language of the site. */
  t(key: TranslationKey, params?: Record<string, string | number>): string {
    return this.locale.t(key, params, this.settings().language);
  }

  experience(value: number): string { return this.t('overlay.xp', { value: this.number(Math.round(value), 0) }); }

  gain(value: number): string {
    const rounded = Math.round(value * 100) / 100;
    return this.t('overlay.xp', { value: `${rounded >= 0 ? '+' : ''}${this.number(rounded, 2)}` });
  }

  private number(value: number, maximumFractionDigits: number): string {
    const locale = LANGUAGES.find(item => item.code === this.settings().language)!.locale;
    return new Intl.NumberFormat(locale, { maximumFractionDigits }).format(value);
  }
}
