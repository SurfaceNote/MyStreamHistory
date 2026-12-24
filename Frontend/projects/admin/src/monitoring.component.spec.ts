import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { MonitoringComponent } from './monitoring.component';
import { timeGrid } from './time-chart.component';

describe('Admin monitoring', () => {
  let http: HttpTestingController;
  beforeEach(() => {
    TestBed.configureTestingModule({ imports: [MonitoringComponent], providers: [provideHttpClient(), provideHttpClientTesting()] });
    http = TestBed.inject(HttpTestingController);
  });
  afterEach(() => http.verify());

  const metric = (labels: Record<string, string>, value: number | null) => ({ labels, value, timestamp: 1000 });
  const open = (metrics: object, extra: object = {}) => {
    const fixture = TestBed.createComponent(MonitoringComponent);
    http.expectOne('/api/monitoring?range=1h').flush({ state: 'ready', updatedAt: '2026-12-24T10:00:00Z', metrics, series: [], ...extra });
    fixture.detectChanges();
    return fixture;
  };
  const cells = (element: HTMLElement, name: string) => [...element.querySelectorAll('table.services tbody tr')]
    .map(row => [...row.querySelectorAll('td')].map(cell => cell.textContent!.trim())).find(row => row[0] === name)!;

  it('shows errors, CPU and memory per service without SSR data', () => {
    const fixture = open({
      scrapes: [metric({ job: 'msh-gateway' }, 1), metric({ job: 'msh-viewer' }, 0)],
      serviceMemory: [metric({ service: 'gateway' }, 200 * 1048576)], serviceCpu: [metric({ service: 'gateway' }, 0.125)],
      serviceErrors: [metric({ service: 'gateway' }, 0.4)], serviceErrorShare: [metric({ service: 'gateway' }, 0.015)],
      errorRoutes: [metric({ service: 'gateway', route: 'streams/{id}' }, 0.4)],
    }, { serviceSeries: { memory: [{ labels: { service: 'gateway' }, points: [{ timestamp: 1000, value: 1048576 }, { timestamp: 1030, value: null }] }], cpu: [] } });
    const page: HTMLElement = fixture.nativeElement;
    expect(cells(page, 'Gateway')).toEqual(['Gateway', 'Доступен', '—', '—', '1', '1,5%', '12,5%', '200 МиБ']);
    expect(cells(page, 'Viewer')[1]).toBe('Недоступен');
    expect(cells(page, 'Auth')[1]).toBe('Не подключён');
    expect(page.textContent).toContain('streams/{id}');
    expect(page.textContent).toContain('Метрики SSR пока не собираются');
    expect(page.querySelectorAll('canvas').length).toBe(1);
    expect(fixture.componentInstance.charts[0].series[0].points).toEqual([{ timestamp: 1000, value: 1 }, { timestamp: 1030, value: null }]);
  });

  it('separates no errors from a counter that is not collected yet', () => {
    expect(open({}).nativeElement.textContent).toContain('Счётчик ошибок ещё не собирается');
    const page = open({ serviceErrors: [metric({ service: 'gateway' }, 0)], errorRoutes: [] }).nativeElement;
    expect(page.textContent).toContain('Ошибок за выбранный период не было');
    expect(cells(page, 'Gateway')[4]).toBe('0');
  });

  it('shows the SSR block when it is collected', () => {
    const page = open({ ssrP95: [metric({}, 0.25)] }, { series: [{ timestamp: 1000, value: 0.25 }] }).nativeElement;
    expect(page.textContent).toContain('250 мс');
    expect(page.querySelectorAll('canvas').length).toBe(1);
  });

  it('keeps missing scrapes on the chart axis', () => {
    const points = (...times: number[]) => ({ label: '', color: '', points: times.map(timestamp => ({ timestamp, value: 1 })) });
    expect(timeGrid([points(0, 30), points(120)])).toEqual([0, 30, 60, 90, 120]);
    expect(timeGrid([])).toEqual([]);
  });
});
