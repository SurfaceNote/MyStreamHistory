import { Component, inject } from '@angular/core';
import { Title } from '@angular/platform-browser';
import { ActivatedRoute } from '@angular/router';
import { OverlayPeriod } from '../../../src/app/features/overlay/overlay.model';
import { OverlayStatus, TopViewersOverlayComponent } from '../../../src/app/pages/top-viewers-overlay/top-viewers-overlay.component';
import { PERIOD_LABELS } from './channel-overlay.service';

/** The very overlay that runs in OBS, for watching another channel: same queue, intervals and gains. */
@Component({
  selector: 'admin-live-overlay-page',
  imports: [TopViewersOverlayComponent],
  template: `<app-top-viewers-overlay #overlay />
    <footer role="status"><strong>{{ name }}</strong> <span>{{ describe(overlay.status()) }}</span></footer>`,
  styles: `
    :host { display: flex; flex-direction: column; height: 100dvh; background: linear-gradient(160deg, #35505a, #26383f 45%, #4a4636); }
    app-top-viewers-overlay { flex: 1; height: auto; min-height: 0; }
    footer { box-sizing: border-box; min-height: 48px; padding: 8px 16px; background: #15151d; color: #aaa7b6; font-size: 13px; line-height: 1.5; }
    strong { margin-right: 6px; color: #efedf5; }`
})
export class LiveOverlayPageComponent {
  private readonly route = inject(ActivatedRoute).snapshot;
  private readonly time = new Intl.DateTimeFormat('ru-RU', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
  readonly name = this.route.queryParamMap.get('name') || 'Канал ' + this.route.paramMap.get('token');

  constructor() { inject(Title).setTitle(this.name + ' — оверлей'); }

  describe({ state, next, empty }: OverlayStatus): string {
    switch (state) {
      case 'loading': return 'Загружаем…';
      case 'failed': return 'Нет связи с сервером или закончилась сессия админки. Пробуем снова.';
      case 'offline': return 'Канал не в эфире. Оверлей начнёт показы, когда начнётся стрим.';
      case 'off': return 'Стример выключил все топы.';
      case 'showing': return 'Идёт показ.';
      case 'waiting': {
        const at = this.time.format(next!.at);
        const waiting = empty.length ? ` Пока мало зрителей: ${this.labels(empty)}.` : '';
        return empty.includes(next!.period) ? `Следующая проверка в ${at}.${waiting}` : `Следующий топ: ${this.labels([next!.period])}, в ${at}.${waiting}`;
      }
    }
  }

  private labels(periods: OverlayPeriod[]): string { return periods.map(period => PERIOD_LABELS[period].toLowerCase()).join(', '); }
}
