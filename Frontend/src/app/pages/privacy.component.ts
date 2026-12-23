import { Component, effect, inject } from '@angular/core';
import { LocaleService } from '../i18n/locale.service';
import { TranslatePipe } from '../i18n/translate.pipe';
import { SeoService } from '../service/seo.service';

@Component({
  imports: [TranslatePipe],
  template: `
    <main>
      <h1>{{ 'privacy.title' | t }}</h1>
      <p>{{ 'privacy.intro' | t }}</p>
      @for (section of sections; track section[0]) {
        <h2>{{ section[0] | t }}</h2>
        <p>{{ section[1] | t }}</p>
      }
      <p class="links">
        <a href="https://discord.gg/Cm77XVeUsd" target="_blank" rel="noopener noreferrer">Discord</a>
        <a href="https://github.com/SurfaceNote/MyStreamHistory/issues" target="_blank" rel="noopener noreferrer">GitHub</a>
      </p>
    </main>
  `,
  styles: `
    main { max-width: 760px; margin: 0 auto; padding: 40px var(--page-gutter) 24px; }
    h1 { margin: 0 0 16px; font-size: clamp(28px, 4vw, 40px); letter-spacing: -1px; }
    h2 { margin: 28px 0 8px; font-size: 19px; font-weight: 600; }
    p { margin: 0; color: #c3cde2; font-size: 15px; line-height: 1.75; }
    .links { display: flex; gap: 20px; margin-top: 12px; }
    a { display: inline-flex; align-items: center; min-height: 44px; color: var(--accent); text-decoration: underline; text-underline-offset: 3px; }
  `
})
export class PrivacyComponent {
  readonly sections = [
    ['privacy.streamersTitle', 'privacy.streamersText'],
    ['privacy.viewersTitle', 'privacy.viewersText'],
    ['privacy.servicesTitle', 'privacy.servicesText'],
    ['privacy.storageTitle', 'privacy.storageText'],
    ['privacy.contactTitle', 'privacy.contactText']
  ] as const;

  constructor() {
    const locale = inject(LocaleService);
    const seo = inject(SeoService);
    effect(() => seo.update({ title: locale.t('privacy.title') + ' — MyStreamHistory', description: locale.t('seo.privacyDescription') }));
  }
}
