import { HttpClient } from '@angular/common/http';
import { inject, Injectable } from '@angular/core';
import { Observable } from 'rxjs';
import { ApiResponse } from '../../../src/app/core/api/api-response.model';
import { unwrapData } from '../../../src/app/core/api/api-operators';
import { Overlay, OverlayPeriod, OverlayTop } from '../../../src/app/features/overlay/overlay.model';
import { OverlayService } from '../../../src/app/features/overlay/overlay.service';

/** `exists` is false when the owner has never opened the overlay settings: the defaults are returned. */
export interface ChannelOverlay extends Overlay { exists: boolean; }
export interface ChannelOverlayTop extends OverlayTop { streamStartedAt: string | null; isLive: boolean; }

export const PERIOD_LABELS: Record<OverlayPeriod, string> = { stream: 'Стрим', month: 'Месяц', all: 'Всё время' };

/** Overlays by channel ID instead of the secret link; the requests are not counted as the channel's usage. */
@Injectable({ providedIn: 'root' })
export class ChannelOverlayService implements Pick<OverlayService, 'getOverlay' | 'getTop'> {
  private readonly http = inject(HttpClient);

  getOverlay(channelId: string): Observable<ChannelOverlay> { return this.get(channelId, ''); }
  getTop(channelId: string, period: OverlayPeriod): Observable<ChannelOverlayTop> { return this.get(channelId, `/top/${period}`); }

  private get<T>(channelId: string, path: string): Observable<T> {
    return this.http.get<ApiResponse<T>>(`/api/admin/product/channels/${channelId}/overlay${path}`).pipe(unwrapData<T>());
  }
}
