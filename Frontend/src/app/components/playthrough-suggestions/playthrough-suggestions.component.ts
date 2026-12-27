import { NgTemplateOutlet } from '@angular/common';
import { afterNextRender, Component, computed, effect, ElementRef, inject, Injector, input, NgZone, OnDestroy, output, signal } from '@angular/core';
import { finalize, forkJoin } from 'rxjs';
import { LocaleService } from '../../i18n/locale.service';
import { TranslatePipe } from '../../i18n/translate.pipe';
import { TranslationKey } from '../../i18n/translations';
import { PlaythroughGameOption, PlaythroughStatus } from '../../models/playthrough.model';
import { AnalyticsService } from '../../service/analytics.service';
import { SettingsService } from '../../service/settings.service';
import { GameArtComponent } from '../game-art/game-art.component';

/** Suggestions were once hidden in the browser only; such games are skipped on the server on the next visit. */
const LEGACY_DISMISSED_KEY = 'msh.playthroughSuggestions.dismissed';
const GRID_LIMIT = 4;
const NOTICE_MS = 8000;

interface SuggestionMessage {
  key: TranslationKey;
  game?: PlaythroughGameOption;
  error?: boolean;
  /** The skip can be taken back while the message is shown. */
  undo?: boolean;
}

/**
 * Games the owner keeps streaming that are not on the shelf yet: add one in a click or skip it.
 * When a skipped game may come back is decided by the server.
 */
@Component({
  selector: 'app-playthrough-suggestions',
  imports: [NgTemplateOutlet, TranslatePipe, GameArtComponent],
  templateUrl: './playthrough-suggestions.component.html',
  styleUrl: './playthrough-suggestions.component.scss',
  host: {
    '[class.single]': "layout() === 'single'",
    '[class.empty]': '!suggestions().length && !message()',
  },
})
export class PlaythroughSuggestionsComponent implements OnDestroy {
  readonly locale = inject(LocaleService);
  private readonly settings = inject(SettingsService);
  private readonly analytics = inject(AnalyticsService);
  private readonly zone = inject(NgZone);
  private readonly injector = inject(Injector);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);

  readonly games = input.required<PlaythroughGameOption[]>();
  /** `grid`: several cards with an explanation. `single`: one compact card at a time, messages over the panel. */
  readonly layout = input<'grid' | 'single'>('grid');
  readonly added = output<PlaythroughStatus>();

  private readonly handled = signal<ReadonlySet<string>>(new Set());
  readonly suggestions = computed(() => this.games().filter((game) => game.suggested && !this.handled().has(game.twitchCategoryId)));
  readonly shown = computed(() => this.suggestions().slice(0, this.layout() === 'single' ? 1 : GRID_LIMIT));
  readonly savingId = signal<string | null>(null);
  readonly message = signal<SuggestionMessage | null>(null);
  private noticeTimer?: ReturnType<typeof setTimeout>;
  private legacyChecked = false;

  constructor() {
    effect(() => this.skipLegacyDismissed(this.games()));
  }

  ngOnDestroy(): void {
    clearTimeout(this.noticeTimer);
  }

  add(game: PlaythroughGameOption, status: PlaythroughStatus): void {
    if (this.savingId()) return;
    this.start(game);
    this.settings.savePlaythrough({
      twitchCategoryId: game.twitchCategoryId,
      status,
      autoAddNewStreams: status === 'Playing',
      streamCategoryIds: game.streamCategories.map((segment) => segment.streamCategoryId),
    }).pipe(finalize(() => this.savingId.set(null))).subscribe({
      next: () => {
        this.setHandled(game, true);
        this.show({ key: status === 'Completed' ? 'suggest.addedCompleted' : status === 'Dropped' ? 'suggest.addedDropped' : 'suggest.added', game });
        this.analytics.trackEvent('playthrough_created', { source: 'suggested', status: status.toLowerCase(), surface: this.surface });
        this.added.emit(status);
      },
      error: (err) => {
        console.error('Error adding suggested playthrough', err);
        this.show({ key: 'suggest.failed', error: true });
      },
    });
  }

  skip(game: PlaythroughGameOption): void {
    if (this.savingId()) return;
    this.start(game);
    this.settings.skipSuggestion(game.twitchCategoryId).pipe(finalize(() => this.savingId.set(null))).subscribe({
      next: () => {
        this.setHandled(game, true);
        this.show({ key: 'suggest.skipped', game, undo: true });
        this.analytics.trackEvent('playthrough_suggestion_dismiss', { surface: this.surface });
      },
      error: (err) => {
        console.error('Error skipping suggested playthrough', err);
        this.show({ key: 'suggest.skipFailed', error: true });
      },
    });
  }

  undoSkip(game: PlaythroughGameOption): void {
    if (this.savingId()) return;
    this.start(game);
    this.settings.restoreSuggestion(game.twitchCategoryId).pipe(finalize(() => this.savingId.set(null))).subscribe({
      next: () => {
        this.setHandled(game, false);
        this.keepFocus();
      },
      error: (err) => {
        console.error('Error restoring suggested playthrough', err);
        this.show({ key: 'suggest.skipFailed', error: true });
      },
    });
  }

  closeMessage(): void {
    clearTimeout(this.noticeTimer);
    this.message.set(null);
  }

  /** The compact message covers other content, so it leaves by itself unless the pointer or focus is on it. */
  hideMessageLater(): void {
    clearTimeout(this.noticeTimer);
    if (this.layout() !== 'single' || !this.message()) return;
    this.noticeTimer = this.zone.runOutsideAngular(() => setTimeout(() => this.message.set(null), NOTICE_MS));
  }

  holdMessage(): void {
    clearTimeout(this.noticeTimer);
  }

  private get surface(): string {
    return this.layout() === 'single' ? 'home' : 'profile';
  }

  private start(game: PlaythroughGameOption): void {
    this.closeMessage();
    this.savingId.set(game.twitchCategoryId);
  }

  private show(message: SuggestionMessage): void {
    this.message.set(message);
    this.hideMessageLater();
    this.keepFocus();
  }

  private setHandled(game: PlaythroughGameOption, handled: boolean): void {
    const next = new Set(this.handled());
    if (handled) next.add(game.twitchCategoryId); else next.delete(game.twitchCategoryId);
    this.handled.set(next);
  }

  /** The pressed button leaves with its card: keyboard users continue from the next one. */
  private keepFocus(): void {
    afterNextRender(() => {
      const host = this.host.nativeElement;
      const active = host.ownerDocument.activeElement;
      if (active && active !== host.ownerDocument.body && !(host.contains(active) && (active as HTMLButtonElement).disabled)) return;
      host.querySelector<HTMLElement>('.suggestion-add, .suggestion-undo')?.focus({ preventScroll: true });
    }, { injector: this.injector });
  }

  private skipLegacyDismissed(games: PlaythroughGameOption[]): void {
    if (this.legacyChecked) return;
    this.legacyChecked = true;
    let dismissed: unknown;
    try { dismissed = JSON.parse(localStorage.getItem(LEGACY_DISMISSED_KEY) ?? '[]'); } catch { return; }
    if (!Array.isArray(dismissed) || !dismissed.length) return;
    const forget = () => { try { localStorage.removeItem(LEGACY_DISMISSED_KEY); } catch { /* Storage is optional. */ } };
    const hidden = games.filter((game) => game.suggested && (dismissed as unknown[]).includes(game.twitchCategoryId));
    if (!hidden.length) { forget(); return; }
    this.handled.set(new Set(hidden.map((game) => game.twitchCategoryId)));
    forkJoin(hidden.map((game) => this.settings.skipSuggestion(game.twitchCategoryId))).subscribe({
      next: forget,
      error: (err) => console.error('Error moving dismissed suggestions to the account', err),
    });
  }
}
