import { afterNextRender, Component, ElementRef, inject, Input, OnChanges, signal, SimpleChanges } from '@angular/core';

/** Decorative cover: the adjacent game name is always the accessible label. */
@Component({
  selector: 'app-game-art',
  host: { 'aria-hidden': 'true', '[class.loading]': '!!src && !failed && !loaded()' },
  template: `
    @if (src && !failed) {
      <img [src]="imageUrl" [style.object-fit]="fit" alt="" loading="lazy" (load)="loaded.set(true)" (error)="failed = true">
    } @else {
      <svg viewBox="0 0 32 32" fill="none" stroke="currentColor" stroke-width="1.5">
        <path d="M11 10h10c3 0 5 4 6 11 .5 3-2 4-4 2l-4-4h-6l-4 4c-2 2-4.5 1-4-2 1-7 3-11 6-11Z"/>
        <path d="M11 13v6m-3-3h6m7-1h.01m3 3h.01" stroke-linecap="round"/>
      </svg>
    }
  `,
  styles: `
    :host { display: grid; place-items: center; width: var(--game-art-width, 60px);
      aspect-ratio: 3 / 4; flex-shrink: 0; overflow: hidden; border-radius: 4px;
      background: #17223a; color: #8d9ab8; }
    :host(.loading) { background: linear-gradient(100deg, #17223a 35%, #2a3b60 50%, #17223a 65%) 100% 0 / 300% 100%;
      animation: cover-loading 1.6s ease-in-out infinite; }
    @keyframes cover-loading { to { background-position: 0 0; } }
    img { display: block; width: 100%; height: 100%; object-fit: cover; }
    svg { width: 60%; max-width: 32px; }
  `
})
export class GameArtComponent implements OnChanges {
  @Input() src: string | null | undefined = '';
  @Input() fit: 'cover' | 'contain' = 'cover';
  /** Large covers (shelf posters) request a sharper Twitch image. */
  @Input() large = false;
  failed = false;
  readonly loaded = signal(false);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);

  constructor() {
    // A cover in server-rendered HTML can finish loading before Angular listens for the event.
    afterNextRender(() => {
      const image = this.host.nativeElement.querySelector('img');
      if (image?.complete && image.naturalWidth) this.loaded.set(true);
    });
  }

  get imageUrl(): string {
    const url = (this.src || '').replace(/\{width\}/g, '144').replace(/\{height\}/g, '192');
    // Twitch box art is a size template; some callers pass it already resolved to 144x192.
    return this.large ? url.replace(/-144x192(\.\w+)$/, '-288x384$1') : url;
  }

  ngOnChanges(changes: SimpleChanges): void {
    this.failed = false;
    if (changes['src'] && !changes['src'].firstChange) this.loaded.set(false);
  }
}
