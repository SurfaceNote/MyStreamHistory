import { DatePipe } from '@angular/common';
import { HttpClient } from '@angular/common/http';
import { Component, inject, OnDestroy } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Subscription } from 'rxjs';
import { TimeChartComponent, TimePoint, TimeSeries } from './time-chart.component';

interface Metric { labels: Record<string, string>; value: number | null; timestamp: number; }
interface MetricSeries { labels: Record<string, string>; points: TimePoint[]; }
interface Monitoring {
  state: 'ready' | 'unconfigured' | 'unavailable'; sentryUrl?: string | null; updatedAt: string;
  metrics?: Record<string, Metric[]>; series?: TimePoint[]; serviceSeries?: { memory: MetricSeries[]; cpu: MetricSeries[] };
}
type Unit = 'ms' | 'percent' | 'cpu' | 'mb' | 'kb' | 'number' | 'count';

/** The colour belongs to the service, so it stays the same when some services have no data. */
const SERVICES = [
  { key: 'gateway', name: 'Gateway', color: '#338ced' },
  { key: 'content', name: 'Content', color: '#e76624' },
  { key: 'auth', name: 'Auth', color: '#00a888' },
  { key: 'tracking', name: 'TwitchTracking', color: '#d28e05' },
  { key: 'viewer', name: 'Viewer', color: '#e24d8b' },
  { key: 'admin', name: 'Admin', color: '#0aac23' }
];

@Component({
  selector: 'admin-monitoring', imports: [FormsModule, DatePipe, TimeChartComponent], styleUrl: './admin-tables.scss',
  template: `<section class="panel-page"><p class="eyebrow">НАБЛЮДАЕМОСТЬ</p><h1>Производительность</h1>
    <p class="muted">Запросы, время ответа и ошибки — за выбранный период. CPU и память в таблице — текущие значения.</p>
    <div class="monitor-controls"><label>Период<select [(ngModel)]="range" (ngModelChange)="load()"><option value="1h">Час</option><option value="24h">Сутки</option><option value="7d">Неделя</option></select></label>
      <button type="button" (click)="load()" [disabled]="loading">{{ loading ? 'Обновляем…' : 'Обновить' }}</button>
      @if (data?.sentryUrl) { <a [href]="data!.sentryUrl" target="_blank" rel="noopener">Ошибки и browser tracing в Sentry ↗</a> }
    </div>
    @if (data) { <p class="muted">Последнее обновление: {{ data.updatedAt | date:'dd.MM.yyyy HH:mm:ss' }}</p> }
    @if (error) { <p role="alert" class="notice error">{{ error }}</p> }
    @if (data?.state === 'unconfigured') { <p class="notice">Источник метрик ещё не подключён. Настройте Prometheus и сбор показателей по инструкции развёртывания AdminService.</p> }
    @if (data?.state === 'ready') {
      <section class="block"><h2>Сервисы</h2>
        <p class="muted">CPU: 100% — одно ядро, среднее за 5 минут. Auth, TwitchTracking и Viewer получают команды через RabbitMQ, поэтому HTTP-запросов у них нет: сбои обработки сообщений смотрите в Sentry.</p>
        <div class="table-scroll"><table class="services"><thead><tr><th>Сервис</th><th>Сбор метрик</th><th>Запросов / с</th><th>p95</th><th>Ошибок 5xx</th><th>Доля 5xx</th><th>CPU</th><th>Память</th></tr></thead><tbody>
          @for (service of services; track service.key) {
            <tr><td>{{ service.name }}</td><td><span class="state" [attr.data-state]="service.state">{{ stateLabels[service.state] }}</span></td>
              <td class="numeric">{{ of('serviceRps', service.key, 'number') }}</td><td class="numeric">{{ of('serviceP95', service.key, 'ms') }}</td>
              <td class="numeric">{{ of('serviceErrors', service.key, 'count') }}</td><td class="numeric">{{ of('serviceErrorShare', service.key, 'percent') }}</td>
              <td class="numeric">{{ of('serviceCpu', service.key, 'cpu') }}</td><td class="numeric">{{ of('serviceMemory', service.key, 'mb') }}</td></tr>
          }
        </tbody></table></div>
      </section>
      @for (chart of charts; track chart.label) {
        <article class="stat" style="margin-top:20px"><h2>{{ chart.label }}</h2><p class="muted">{{ chart.hint }}</p>
          @if (chart.series.length) { <admin-time-chart [label]="chart.label" [unit]="chart.unit" [series]="chart.series" /> } @else { <p class="muted">Нет наблюдений за выбранный период.</p> }
        </article>
      }
      <section class="block"><h2>Ошибки 5xx по маршрутам</h2>
        @if (rows('errorRoutes').length) {
          <div class="table-scroll"><table><thead><tr><th>Сервис</th><th>Маршрут</th><th>Ошибок</th></tr></thead><tbody>
            @for (row of rows('errorRoutes'); track $index) { <tr><td>{{ serviceName(row.labels['service']) }}</td><td><code>{{ route(row) }}</code></td><td class="numeric">{{ show(row.value, 'count') }}</td></tr> }
          </tbody></table></div>
        } @else { <p class="muted">{{ rows('serviceErrors').length ? 'Ошибок за выбранный период не было.' : 'Счётчик ошибок ещё не собирается.' }}</p> }
      </section>
      <section class="block"><h2>API по маршрутам</h2>
        @if (rows('apiP95').length) {
          <div class="table-scroll"><table><thead><tr><th>Сервис</th><th>Маршрут</th><th>p95</th></tr></thead><tbody>
            @for (row of rows('apiP95'); track $index) { <tr><td>{{ serviceName(row.labels['service']) }}</td><td><code>{{ route(row) }}</code></td><td class="numeric">{{ show(row.value, 'ms') }}</td></tr> }
          </tbody></table></div>
        } @else { <p class="muted">Нет наблюдений за выбранный период.</p> }
      </section>
      <section class="block"><h2>SSR публичного сайта</h2>
        @if (!hasSsr) { <p class="muted">Метрики SSR пока не собираются.</p> } @else {
          <p class="muted">Время SSR включает ожидание API.</p>
          <div class="stat-grid">
            @for (card of cards; track card.key) { <article class="stat"><span>{{ card.label }}</span><strong>{{ format(card.key, card.unit) }}</strong><small>{{ card.hint }}</small></article> }
          </div>
          @if (ssrChart.length) { <article class="stat" style="margin-top:20px"><h2>SSR p95 во времени</h2><p class="muted">Скользящее окно 5 минут. Пропуски означают отсутствие наблюдений.</p><admin-time-chart label="Время SSR p95" unit=" мс" [series]="ssrChart" /></article> }
          @if (rows('pageP95').length) {
            <div class="table-scroll"><table><thead><tr><th>Язык</th><th>Страница</th><th>p95</th></tr></thead><tbody>
              @for (row of rows('pageP95'); track $index) { <tr><td>{{ row.labels['language'] }}</td><td><code>{{ row.labels['route'] }}</code></td><td class="numeric">{{ show(row.value, 'ms') }}</td></tr> }
            </tbody></table></div>
          }
        }
      </section>
    }
  </section>`
})
export class MonitoringComponent implements OnDestroy {
  private readonly http = inject(HttpClient);
  private request?: Subscription;
  range = '1h'; loading = false; error = ''; data: Monitoring | null = null;
  services: { key: string; name: string; state: 'active' | 'missing' | 'unknown' }[] = [];
  charts: { label: string; hint: string; unit: string; series: TimeSeries[] }[] = [];
  ssrChart: TimeSeries[] = [];
  hasSsr = false;
  readonly stateLabels = { active: 'Доступен', missing: 'Недоступен', unknown: 'Не подключён' };
  readonly cards: { key: string; label: string; unit: Unit; hint: string }[] = [
    { key: 'ssrRps', label: 'Запросов SSR / с', unit: 'number', hint: 'Средняя частота за период' },
    { key: 'ssrP50', label: 'SSR p50', unit: 'ms', hint: 'Медиана времени подготовки HTML' },
    { key: 'ssrP95', label: 'SSR p95', unit: 'ms', hint: '95% рендеров укладываются в это время' },
    { key: 'ssrErrors', label: 'Ошибки SSR', unit: 'percent', hint: 'Доля ответов 5xx' },
    { key: 'ssrApiPerPage', label: 'API-вызовов на страницу', unit: 'number', hint: 'Среднее число запросов внутри SSR' },
    { key: 'ssrHtmlBytes', label: 'Размер HTML', unit: 'kb', hint: 'Средний размер без сжатия' },
    { key: 'ssrMemoryBytes', label: 'Память SSR', unit: 'mb', hint: 'RSS всех экземпляров' },
    { key: 'ssrCpuCores', label: 'CPU SSR', unit: 'cpu', hint: '100% = одно ядро, окно 5 минут' },
    { key: 'eventLoopDelay', label: 'Задержка event loop', unit: 'ms', hint: 'Наибольший p95 между сборами' }
  ];
  constructor() { this.load(); }
  rows(key: string): Metric[] { return [...(this.data?.metrics?.[key] || [])].sort((a, b) => (b.value ?? -1) - (a.value ?? -1)); }
  serviceName(key: string): string { return SERVICES.find(service => service.key === key)?.name ?? key; }
  route(row: Metric): string { return row.labels['route'] === 'unmatched' ? 'Неизвестный маршрут' : row.labels['route']; }
  of(key: string, service: string, unit: Unit): string {
    return this.show(this.data?.metrics?.[key]?.find(item => item.labels['service'] === service)?.value, unit, '—');
  }
  format(key: string, unit: Unit): string { return this.show(this.data?.metrics?.[key]?.[0]?.value, unit); }
  show(v: number | null | undefined, unit: Unit, empty = 'Нет данных'): string {
    if (v == null) return empty;
    // Prometheus extrapolates counters, so a single error can come back as 1.02 or 0.4.
    if (unit === 'count') return (v > 0 ? Math.max(1, Math.round(v)) : 0).toLocaleString('ru-RU');
    const factor = unit === 'ms' ? 1000 : unit === 'percent' || unit === 'cpu' ? 100 : unit === 'mb' ? 1 / 1048576 : unit === 'kb' ? 1 / 1024 : 1;
    const suffix = unit === 'ms' ? ' мс' : unit === 'percent' || unit === 'cpu' ? '%' : unit === 'mb' ? ' МиБ' : unit === 'kb' ? ' КиБ' : '';
    return (v * factor).toLocaleString('ru-RU', { maximumFractionDigits: unit === 'ms' || unit === 'mb' ? 0 : 2 }) + suffix;
  }
  load(): void {
    this.request?.unsubscribe(); this.loading = true; this.error = '';
    this.request = this.http.get<Monitoring>('/api/monitoring', { params: { range: this.range } }).subscribe({
      next: data => { this.data = data; this.loading = false; this.prepare(data); },
      error: error => { this.loading = false; this.error = error.status === 401 ? 'Сессия завершилась. Войдите в панель заново.' : 'Источник метрик недоступен. Показанные ранее данные могут быть устаревшими.'; }
    });
  }
  private prepare(data: Monitoring): void {
    const scrapes = data.metrics?.['scrapes'] || [];
    // Scrape jobs are named msh-<service>.
    this.services = SERVICES.map(({ key, name }) => {
      const targets = scrapes.filter(item => item.labels['job'] === 'msh-' + key);
      return { key, name, state: !targets.length ? 'unknown' as const : targets.every(item => item.value === 1) ? 'active' as const : 'missing' as const };
    });
    this.hasSsr = scrapes.some(item => item.labels['job'] === 'msh-ssr') || this.cards.some(card => data.metrics?.[card.key]?.some(item => item.value !== null));
    const lines = (series: MetricSeries[] | undefined, factor: number): TimeSeries[] => SERVICES.flatMap(service => {
      const found = series?.find(item => item.labels['service'] === service.key);
      return found ? [{ label: service.name, color: service.color, points: scale(found.points, factor) }] : [];
    });
    this.charts = [
      { label: 'Память сервисов', hint: 'Занятая процессом память. Пропуски означают, что метрики не собирались.', unit: ' МиБ', series: lines(data.serviceSeries?.memory, 1 / 1048576) },
      { label: 'CPU сервисов', hint: '100% — одно ядро. Каждая точка — среднее за 5 минут (на графике за сутки — за 12, за неделю — за 84).', unit: '%', series: lines(data.serviceSeries?.cpu, 100) }
    ];
    this.ssrChart = data.series?.length ? [{ label: 'SSR p95', color: '#338ced', points: scale(data.series, 1000) }] : [];
  }
  ngOnDestroy(): void { this.request?.unsubscribe(); }
}

function scale(points: TimePoint[], factor: number): TimePoint[] {
  return points.map(point => ({ timestamp: point.timestamp, value: point.value === null ? null : point.value * factor }));
}
