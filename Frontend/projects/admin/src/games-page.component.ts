import { HttpClient } from '@angular/common/http';
import { Component, inject } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { ApiResponse } from '../../../src/app/core/api/api-response.model';
import { unwrapData } from '../../../src/app/core/api/api-operators';

export interface TwitchGame { twitchId: string; name: string; boxArtUrl: string; isGame: boolean; onSite: boolean; }
type AddResult = 'Added' | 'AlreadyOnSite' | 'NotFound' | 'NotAGame';

@Component({
  selector: 'admin-games-page',
  styleUrl: './admin-tables.scss',
  styles: `
    .cover { width: 45px; min-width: 45px; height: 60px; border-radius: 5px; object-fit: cover; background: #292135; display: block; }
    .cover-cell { width: 73px; box-sizing: border-box; }
    .action { text-align: right; white-space: nowrap; }
    a { color: #c9a6ff; }
  `,
  template: `<section class="panel-page" [attr.aria-busy]="loading">
    <p class="eyebrow">КАТАЛОГ</p>
    <h1>Игры</h1>
    <p class="muted">Игры появляются на сайте сами, когда их стримят. Здесь можно добавить игру заранее, например чтобы привязать к ней новость или обзор.
      Название и обложка берутся из Twitch.</p>

    <form class="toolbar" (submit)="$event.preventDefault(); search(query)">
      <label>Название игры на Twitch<input type="search" name="query" [value]="query" (input)="query = $any($event.target).value"
        placeholder="например, Hollow Knight" maxlength="100" autocomplete="off"></label>
      <button type="submit" [disabled]="loading">Найти</button>
    </form>
    @if (message) { <p role="status" class="notice">{{ message }}</p> }
    @if (error) { <p role="alert" class="notice error">{{ error }}</p> }
    @if (loading) { <p role="status" class="notice">Ищем в Twitch…</p> }

    @if (games; as found) {
      @if (found.length) {
        <section class="block" aria-labelledby="found-title">
          <h2 id="found-title">Найдено в Twitch</h2>
          <div class="table-scroll"><table>
            <thead><tr><th scope="col"><span class="sr-only">Обложка</span></th><th scope="col">Игра</th>
              <th scope="col"><span class="sr-only">Действие</span></th></tr></thead>
            <tbody>@for (game of found; track game.twitchId) {
              <tr>
                <td class="cover-cell">@if (game.boxArtUrl) { <img class="cover" [src]="cover(game)" alt="" loading="lazy"> } @else { <span class="cover"></span> }</td>
                <td><strong>{{ game.name }}</strong><small>ID {{ game.twitchId }}</small></td>
                <td class="action">
                  @if (game.onSite) { <a [href]="'https://mystreamhistory.com/game/' + game.twitchId" target="_blank" rel="noopener">Уже на сайте ↗</a> }
                  @else if (!game.isGame) { <span class="muted">Категория, не игра</span> }
                  @else { <button type="button" (click)="add(game)" [disabled]="busy" [attr.aria-label]="'Добавить ' + game.name + ' на сайт'">Добавить</button> }
                </td>
              </tr>
            }</tbody>
          </table></div>
        </section>
      } @else { <p class="notice">Twitch ничего не нашёл. Попробуйте английское название.</p> }
    }
  </section>`
})
export class GamesPageComponent {
  private readonly http = inject(HttpClient);
  games: TwitchGame[] | null = null;
  loading = false;
  busy = false;
  query = '';
  message = '';
  error = '';

  async search(value: string): Promise<void> {
    if (this.loading) return;
    const search = value.trim();
    this.message = ''; this.error = '';
    if (search.length < 2) { this.error = 'Введите хотя бы два символа.'; return; }
    this.loading = true; this.games = null;
    try {
      this.games = await firstValueFrom(this.http.get<ApiResponse<TwitchGame[]>>('/api/admin/games', { params: { search } }).pipe(unwrapData<TwitchGame[]>()));
    } catch {
      this.error = 'Не удалось выполнить поиск в Twitch. Попробуйте ещё раз.';
    } finally { this.loading = false; }
  }

  async add(game: TwitchGame): Promise<void> {
    this.message = ''; this.error = ''; this.busy = true;
    try {
      const { result } = await firstValueFrom(this.http.post<ApiResponse<{ result: AddResult }>>('/api/admin/games', { twitchId: game.twitchId })
        .pipe(unwrapData<{ result: AddResult }>()));
      if (result === 'Added' || result === 'AlreadyOnSite') {
        game.onSite = true;
        this.message = result === 'Added'
          ? `«${game.name}» добавлена. В каталоге и поиске она появится в течение минуты.`
          : `«${game.name}» уже есть на сайте.`;
      } else {
        this.error = result === 'NotAGame'
          ? `«${game.name}» — категория Twitch, а не игра.`
          : 'Twitch не вернул данные этой игры. Попробуйте ещё раз.';
      }
    } catch {
      this.error = 'Не удалось добавить игру. Попробуйте ещё раз.';
    } finally { this.busy = false; }
  }

  cover(game: TwitchGame): string { return game.boxArtUrl.replace('{width}', '90').replace('{height}', '120'); }
}
