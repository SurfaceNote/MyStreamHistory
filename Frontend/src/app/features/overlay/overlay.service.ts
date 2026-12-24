import { HttpClient, HttpContext } from '@angular/common/http';
import { inject, Injectable } from '@angular/core';
import { map, Observable } from 'rxjs';
import { API_BASE, ANONYMOUS_REQUEST } from '../../core/api/api-base';
import { ApiResponse } from '../../core/api/api-response.model';
import { unwrapData } from '../../core/api/api-operators';
import { StreamerService } from '../../service/streamer.service';
import { Overlay, OverlayPeriod, OverlayTop } from './overlay.model';

/** Data for the OBS page. The link itself grants access, so the requests carry no session. */
@Injectable({ providedIn: 'root' })
export class OverlayService {
  private readonly base = inject(API_BASE).replace(/\/$/, '');
  private readonly http = inject(HttpClient);
  private readonly streamers = inject(StreamerService);

  getOverlay(token: string): Observable<Overlay> { return this.get<Overlay>(encodeURIComponent(token)); }

  getTop(token: string, period: OverlayPeriod): Observable<OverlayTop> {
    return this.get<OverlayTop>(`${encodeURIComponent(token)}/top/${period}`);
  }

  /** For links with a Twitch ID, issued before overlays had tokens. */
  getLegacyTop(twitchId: number): Observable<OverlayTop> {
    return this.streamers.getTopViewers(twitchId, 100, 'overlay').pipe(map(viewers => ({
      periodKey: 'all',
      viewers: viewers.map(({ viewerId, viewer, experience }) => ({
        twitchUserId: viewer?.twitchUserId || viewerId,
        displayName: viewer?.displayName || viewer?.login || '',
        profileImageUrl: viewer?.profileImageUrl,
        experience
      }))
    })));
  }

  private get<T>(path: string): Observable<T> {
    return this.http.get<ApiResponse<T>>(`${this.base}/overlay/${path}`, { context: new HttpContext().set(ANONYMOUS_REQUEST, true) })
      .pipe(unwrapData<T>());
  }
}
