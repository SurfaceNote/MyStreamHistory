import { Component } from '@angular/core';
import { RouterLink } from '@angular/router';
import { LocalPathPipe, TranslatePipe } from '../../i18n/translate.pipe';

@Component({
  selector: 'app-footer',
  imports: [LocalPathPipe, RouterLink, TranslatePipe],
  template: `
    <footer>
      <div class="about">
        <strong>MyStreamHistory</strong>
        <span>{{ 'ui.independentProjectNotAffiliatedWithTwitch' | t }}</span>
      </div>
      <nav [attr.aria-label]="'footer.navigation' | t">
        <a [routerLink]="'/' | localPath">{{ 'ui.streamers' | t }}</a>
        <a [routerLink]="'/games' | localPath">{{ 'games.title' | t }}</a>
        <a [routerLink]="'/news' | localPath">{{ 'ui.news' | t }}</a>
        <a [routerLink]="'/reviews' | localPath">{{ 'ui.reviews' | t }}</a>
        <a [routerLink]="'/privacy' | localPath">{{ 'footer.privacy' | t }}</a>
        <a href="https://discord.gg/Cm77XVeUsd" target="_blank" rel="noopener noreferrer">{{ 'footer.contact' | t }}</a>
        <a href="https://github.com/SurfaceNote/MyStreamHistory" target="_blank" rel="noopener noreferrer">GitHub</a>
      </nav>
    </footer>
  `,
  styles: `
    :host { display: block; margin-top: 32px; border-top: 1px solid var(--border); background: #0a101c80; }
    footer { display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 12px 32px; max-width: var(--page-width); margin: auto; padding: 20px var(--page-gutter); color: var(--muted); font-size: 13px; }
    .about { display: flex; flex-direction: column; gap: 2px; }
    strong { color: #dfe6f5; font-weight: 600; }
    nav { display: flex; flex-wrap: wrap; gap: 0 20px; }
    a { display: inline-flex; align-items: center; min-height: 36px; }
    a:hover { color: var(--accent); }
    @media (pointer: coarse) { a { min-height: 44px; } }
  `
})
export class FooterComponent {}
