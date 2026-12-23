import { Component, EventEmitter, Input, OnDestroy, Output, inject } from '@angular/core';
import { EMPTY, Subject, catchError, debounceTime, distinctUntilChanged, firstValueFrom, map, of, switchMap } from 'rxjs';
import { LocaleService } from '../../i18n/locale.service';
import { TranslatePipe } from '../../i18n/translate.pipe';
import { TranslationKey } from '../../i18n/translations';
import { GameService } from '../../service/game.service';
import { ArticleGame } from './content.models';
import { ContentService } from './content.service';

/** Games of a publication. Every change is saved at once: the list is not part of the draft. */
@Component({
  selector: 'app-article-games',
  imports: [TranslatePipe],
  template: `
    <h3>{{ 'editor.games' | t }}</h3>
    <ul class="games">
      @for (game of games; track game.twitchId) {
        <li>{{ game.name }}
          <button type="button" (click)="remove(game)" [disabled]="saving" [attr.aria-label]="'editor.gameRemove' | t: { name: game.name }">✕</button></li>
      }
    </ul>
    <input #query type="search" [placeholder]="'editor.gamesSearch' | t" [attr.aria-label]="'editor.gamesSearch' | t" autocomplete="off" (input)="queries.next(query.value)">
    @if (found) {
      <ul class="found">
        @for (game of found; track game.twitchId) {
          <li><button type="button" (click)="add(game); query.value = ''" [disabled]="saving">{{ game.name }}</button></li>
        } @empty { <li class="empty">{{ 'editor.gamesEmpty' | t }}</li> }
      </ul>
    }
    @if (error) { <p class="error" role="alert">{{ error | t }}</p> }
    <p class="note">{{ 'editor.gamesHint' | t }}</p>
  `,
  styles: `
    :host { display: block; margin: 20px 0; }
    h3 { margin: 0 0 10px; font-size: 14px; }
    ul { margin: 0 0 10px; padding: 0; list-style: none; }
    .games { display: flex; flex-wrap: wrap; gap: 6px; }
    .games li { display: inline-flex; align-items: center; gap: 4px; padding-left: 10px; border: 1px solid var(--border); border-radius: 8px; font-size: 13px; }
    .games button { width: 32px; height: 32px; padding: 0; border: 0; background: none; color: var(--muted); cursor: pointer; }
    input { width: 100%; min-height: 40px; padding: 0 12px; border: 1px solid var(--border); border-radius: 8px; background: transparent; color: inherit; }
    .found { margin-top: 6px; border: 1px solid var(--border); border-radius: 8px; }
    .found button { width: 100%; min-height: 36px; padding: 6px 12px; border: 0; background: none; color: inherit; text-align: left; cursor: pointer; }
    .found button:hover { background: #ffffff12; }
    .empty { padding: 8px 12px; } .empty, .note { color: var(--muted); font-size: 12px; line-height: 1.5; }
    .error { color: #f2a399; font-size: 13px; }
  `
})
export class ArticleGamesComponent implements OnDestroy {
  private readonly content = inject(ContentService);
  private readonly catalog = inject(GameService);
  readonly locale = inject(LocaleService);
  @Input({ required: true }) articleId = '';
  @Input() games: ArticleGame[] = [];
  @Output() readonly gamesChange = new EventEmitter<ArticleGame[]>();
  found: ArticleGame[] | null = null;
  saving = false;
  error: TranslationKey | null = null;
  readonly queries = new Subject<string>();
  private readonly search = this.queries.pipe(
    map(value => value.trim()), debounceTime(300), distinctUntilChanged(),
    switchMap(search => search
      ? this.catalog.getCatalog({ search, pageSize: 8 }).pipe(
        map(page => page.items as ArticleGame[]),
        catchError(() => { this.error = 'editor.gamesSearchFailed'; return EMPTY; }))
      : of(null))
  ).subscribe(items => {
    this.error = null;
    this.found = items && items.filter(item => this.games.every(game => game.twitchId !== item.twitchId));
  });

  ngOnDestroy(): void { this.search.unsubscribe(); }
  add(game: ArticleGame): Promise<void> {
    this.queries.next('');
    return this.save([...this.games, { twitchId: game.twitchId, name: game.name }]);
  }
  remove(game: ArticleGame): Promise<void> { return this.save(this.games.filter(item => item !== game)); }

  private async save(games: ArticleGame[]): Promise<void> {
    if (this.saving) return;
    this.saving = true;
    this.error = null;
    try {
      this.games = await firstValueFrom(this.content.saveGames(this.articleId, games));
      this.found = null;
      this.gamesChange.emit(this.games);
    } catch { this.error = 'editor.gamesFailed'; }
    finally { this.saving = false; }
  }
}
