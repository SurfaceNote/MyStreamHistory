import { Component, inject, Input } from '@angular/core';
import { streamLanguageFlag, streamLanguageName } from '../../i18n/language-name';
import { LocaleService } from '../../i18n/locale.service';

/**
 * Stream language as a flag; its name stays available to screen readers and on hover.
 * Languages without a flag are written out, unless `decorative` is set because the name already stands next to it.
 */
@Component({
  selector: 'app-language-flag',
  template: `
    @if (flag; as src) {
      <img [src]="src" [alt]="decorative ? '' : name" [title]="decorative ? '' : name" width="20" height="14" />
    } @else if (!decorative) { {{ name }} }
  `,
  styles: `
    :host { display: inline-flex; align-items: center; flex: none; }
    :host:empty { display: none; }
    img { width: 20px; height: 14px; border-radius: 2px; object-fit: cover; box-shadow: 0 0 0 1px #ffffff26; }
  `
})
export class LanguageFlagComponent {
  @Input({ required: true }) code: string | null | undefined;
  @Input() decorative = false;
  private readonly locale = inject(LocaleService);

  get flag(): string | null { return streamLanguageFlag(this.code); }

  get name(): string {
    if (!this.code) return this.locale.t('game.languageUnknown');
    if (this.code === 'other') return this.locale.t('game.languageOther');
    return streamLanguageName(this.code, this.locale.locale()) ?? this.code.toUpperCase();
  }
}
