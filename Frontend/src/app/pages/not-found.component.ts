import { Component, inject } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { LocaleService } from '../i18n/locale.service';
import { LocalPathPipe, TranslatePipe } from '../i18n/translate.pipe';
import { SeoService } from '../service/seo.service';
import { ResponseStatusService } from '../core/api/response-status.service';

@Component({
  imports: [TranslatePipe, LocalPathPipe, RouterLink],
  template: `
    <main>
      <p class="code" aria-hidden="true">404</p>
      <h1>{{ 'error.notFound' | t }}</h1>
      <p>{{ 'notFound.text' | t }}</p>
      <form role="search" (submit)="search($event, query.value)">
        <input #query type="search" [placeholder]="'ui.searchByStreamerName' | t" [attr.aria-label]="'ui.searchStreamers' | t" autocomplete="off">
        <button type="submit">{{ 'notFound.search' | t }}</button>
      </form>
      <nav [attr.aria-label]="'ui.mainNavigation' | t">
        <a [routerLink]="'/' | localPath">{{ 'ui.streamers' | t }}</a>
        <a [routerLink]="'/games' | localPath">{{ 'games.title' | t }}</a>
        <a [routerLink]="'/news' | localPath">{{ 'ui.news' | t }}</a>
        <a [routerLink]="'/reviews' | localPath">{{ 'ui.reviews' | t }}</a>
      </nav>
    </main>
  `,
  styles: `
    main { max-width: 560px; margin: 0 auto; padding: 64px var(--page-gutter); text-align: center; }
    .code { margin: 0; font-size: clamp(72px, 16vw, 120px); font-weight: 750; line-height: 1; letter-spacing: -4px; background: linear-gradient(95deg, #92c8ff, #c5a1ff); background-clip: text; -webkit-text-fill-color: transparent; }
    h1 { margin: 12px 0; font-size: 28px; letter-spacing: -.6px; }
    p { margin: 0; color: var(--muted); font-size: 15px; line-height: 1.7; }
    form { display: flex; gap: 8px; margin: 28px 0 20px; }
    input, button, nav a { min-height: 44px; border: 1px solid var(--border); border-radius: 12px; color: white; font-size: 14px; }
    input { flex: 1; min-width: 0; padding: 0 16px; background: var(--surface); }
    button { padding: 0 20px; background: var(--action-fill); font-weight: 600; cursor: pointer; }
    nav { display: flex; flex-wrap: wrap; justify-content: center; gap: 8px; }
    nav a { display: inline-flex; align-items: center; padding: 0 18px; background: var(--surface); }
    nav a:hover { border-color: var(--accent); color: var(--accent); }
  `
})
export class NotFoundComponent {
  private readonly locale = inject(LocaleService);
  private readonly router = inject(Router);
  constructor() {
    inject(ResponseStatusService).fail({ status: 404 });
    inject(SeoService).update({ title: this.locale.t('error.notFound'), description: this.locale.t('error.notFound'), noIndex: true });
  }

  /** The query travels in the navigation state, so it never appears in the URL or in analytics. */
  search(event: Event, query: string): void {
    event.preventDefault();
    // The bare home page redirects to the preferred language and would lose the state, so go there at once.
    const shown = this.locale.language();
    const language = shown === 'en' ? this.locale.preferredLanguage() : shown;
    void this.router.navigateByUrl(this.locale.path('/', language), { state: { streamerSearch: query.trim() } });
  }
}
