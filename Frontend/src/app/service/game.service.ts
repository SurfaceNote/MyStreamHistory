import { HttpClient, HttpContext } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable } from 'rxjs';
import { API_BASE, ANONYMOUS_REQUEST } from '../core/api/api-base';
import { ApiResponse } from '../core/api/api-response.model';
import { unwrapData } from '../core/api/api-operators';
import { API_ENDPOINTS } from '../constants/api-endpoints';
import { GamePage, GamesCatalog, GamesCatalogQuery, PlaythroughAudience, StreamerGame } from '../models/game.model';

@Injectable({ providedIn: 'root' })
export class GameService {
  private readonly http = inject(HttpClient);
  private readonly base = inject(API_BASE);

  getGamePage(twitchId: string): Observable<GamePage> {
    return this.http.get<ApiResponse<GamePage>>(this.endpoint(API_ENDPOINTS.GAME(twitchId)), {
      context: new HttpContext().set(ANONYMOUS_REQUEST, true)
    }).pipe(unwrapData<GamePage>());
  }

  getStreamerGame(streamerId: string, gameId: string): Observable<StreamerGame> {
    return this.http.get<ApiResponse<StreamerGame>>(this.endpoint(API_ENDPOINTS.STREAMER_GAME(streamerId, gameId)), {
      context: new HttpContext().set(ANONYMOUS_REQUEST, true)
    }).pipe(unwrapData<StreamerGame>());
  }

  /** Next viewers of a playthrough, or, for null, of the streams outside playthroughs. */
  getStreamerGameViewers(streamerId: string, gameId: string, playthroughId: string | null, offset: number): Observable<PlaythroughAudience> {
    return this.http.get<ApiResponse<PlaythroughAudience>>(this.endpoint(API_ENDPOINTS.STREAMER_GAME_VIEWERS(streamerId, gameId, playthroughId, offset)), {
      context: new HttpContext().set(ANONYMOUS_REQUEST, true)
    }).pipe(unwrapData<PlaythroughAudience>());
  }

  getCatalog(query: GamesCatalogQuery): Observable<GamesCatalog> {
    return this.http.get<ApiResponse<GamesCatalog>>(this.endpoint(API_ENDPOINTS.GAMES(query)), {
      context: new HttpContext().set(ANONYMOUS_REQUEST, true)
    }).pipe(unwrapData<GamesCatalog>());
  }

  private endpoint(url: string): string {
    const parsed = new URL(url, 'https://api.invalid');
    return this.base.replace(/\/$/, '') + parsed.pathname + parsed.search;
  }
}
