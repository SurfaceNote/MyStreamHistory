import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ComponentFixture, ComponentFixtureAutoDetect, fakeAsync, flush, TestBed, tick } from '@angular/core/testing';
import { ActivatedRoute, convertToParamMap } from '@angular/router';
import { OverlayService } from '../../../src/app/features/overlay/overlay.service';
import { ChannelOverlayService } from './channel-overlay.service';
import { LiveOverlayPageComponent } from './live-overlay-page.component';
import { legacyOverlaySettings } from '../../../src/app/features/overlay/overlay.model';
import { OverlayPreviewComponent } from './overlay-preview.component';
import { ProductChannel, ProductPageComponent } from './product-page.component';
import { BotsPageComponent } from './bots-page.component';

const flushAsync = () => new Promise(resolve => setTimeout(resolve));

describe('Admin product metrics', () => {
  let http: HttpTestingController;
  beforeEach(() => {
    TestBed.configureTestingModule({ imports: [ProductPageComponent], providers: [provideHttpClient(), provideHttpClientTesting()] });
    http = TestBed.inject(HttpTestingController);
  });
  afterEach(() => http.verify());

  const channel = (id: number, tracking: ProductChannel['tracking'], extra: Partial<ProductChannel> = {}): ProductChannel => ({
    twitchUserId: id, login: 'channel' + id, displayName: 'Channel ' + id, avatarUrl: null, registeredAt: null,
    streamsCount: 3, streamsLast28Days: 1, lastStreamStartedAt: '2026-11-03T18:00:00Z', isLive: false, tracking,
    lastVisitAt: null, lastOverlayAt: null, lastPanelAt: null, ...extra,
  });

  it('shows the weekly engaged channels, activation and channels with recording problems', async () => {
    const fixture = TestBed.createComponent(ProductPageComponent);
    http.expectOne(req => req.url === '/api/admin/product/overview' && req.params.get('weeks') === '12').flush({ success: true, data: {
      generatedAt: '2026-11-09T10:00:00Z', activityTrackedSince: '2026-11-02', subscriptionsAvailable: true,
      weeks: [{ weekStart: '2026-10-26', channelsStreamed: 4, engagedChannels: 1 }, { weekStart: '2026-11-02', channelsStreamed: 5, engagedChannels: 3 }],
      activation: [{ weekStart: '2026-11-02', registered: 2, streamedWithin14Days: 1, activated: 1 }],
      channels: [channel(1, 'active', { lastVisitAt: '2026-11-08T12:00:00Z' }), channel(2, 'missing'), channel(3, 'paused', { login: 'other' })],
    } });
    await flushAsync();
    fixture.detectChanges();
    const page = fixture.componentInstance;
    const text: string = fixture.nativeElement.textContent;
    expect(page.current?.engagedChannels).toBe(3);
    expect(text).toContain('из 5 стримивших');
    expect(text).toContain('60%');
    expect(text).toContain('1 (50%)');
    expect(page.problems.map(c => c.twitchUserId)).toEqual([2, 3]);
    expect(fixture.nativeElement.querySelectorAll('[data-state="missing"]').length).toBe(1);

    fixture.nativeElement.querySelector('[aria-label="Посмотреть оверлей канала Channel 2"]').click();
    fixture.detectChanges();
    http.expectOne('/api/admin/product/channels/2/overlay');
    const dialog: HTMLDialogElement = fixture.nativeElement.querySelector('dialog');
    const closed = new Promise(resolve => dialog.addEventListener('close', resolve));
    dialog.close();
    await closed;
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('dialog')).toBeNull();

    page.problemsOnly = true;
    page.query = 'OTHER';
    expect(page.visibleChannels.map(c => c.twitchUserId)).toEqual([3]);
  });

  it('shows unknown recording state instead of problems when Twitch could not be read', async () => {
    const fixture = TestBed.createComponent(ProductPageComponent);
    http.expectOne('/api/admin/product/overview?weeks=12').flush({ success: true, data: {
      generatedAt: '2026-11-09T10:00:00Z', activityTrackedSince: null, subscriptionsAvailable: false,
      weeks: [], activation: [], channels: [channel(1, 'unknown'), channel(2, 'unknown')],
    } });
    await flushAsync();
    fixture.detectChanges();
    const text: string = fixture.nativeElement.textContent;
    expect(text).toContain('Не удалось получить список подписок из Twitch');
    expect(text).toContain('нет данных');
    expect(text).not.toContain('не подключена');
    expect(fixture.componentInstance.problems).toEqual([]);
  });

  it('reports a failure and retries', async () => {
    const fixture = TestBed.createComponent(ProductPageComponent);
    http.expectOne('/api/admin/product/overview?weeks=12').flush(null, { status: 503, statusText: 'Unavailable' });
    await flushAsync();
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('[role="alert"]').textContent).toContain('Не удалось загрузить метрики');
    fixture.nativeElement.querySelector('button').click();
    http.expectOne('/api/admin/product/overview?weeks=12').flush({ success: true, data: { generatedAt: '2026-11-09T10:00:00Z',
      activityTrackedSince: null, weeks: [], activation: [], channels: [] } });
    await flushAsync();
    expect(fixture.componentInstance.error).toBe('');
  });
});

describe('Admin overlay preview', () => {
  let http: HttpTestingController;
  let fixture: ComponentFixture<OverlayPreviewComponent>;
  const base = '/api/admin/product/channels/456/overlay';
  const viewers = (...names: string[]) => names.map((name, index) => ({ twitchUserId: name, displayName: name, experience: 50 - index }));
  const top = (names: string[], extra = {}) => ({ success: true, data: { streamStartedAt: null, isLive: false, viewers: viewers(...names), ...extra } });

  beforeEach(() => {
    TestBed.configureTestingModule({ imports: [OverlayPreviewComponent], providers: [provideHttpClient(), provideHttpClientTesting()] });
    http = TestBed.inject(HttpTestingController);
    fixture = TestBed.createComponent(OverlayPreviewComponent);
    fixture.componentRef.setInput('channelId', 456);
    fixture.componentRef.setInput('name', 'Channel 456');
    fixture.detectChanges();
  });
  afterEach(() => { fixture.destroy(); http.verify(); });

  const text = (): string => { fixture.detectChanges(); return fixture.nativeElement.textContent; };
  const names = () => { fixture.detectChanges(); return [...fixture.nativeElement.querySelectorAll('.viewer-row .name')].map((item: HTMLElement) => item.textContent); };
  function click(label: string): void {
    fixture.detectChanges();
    [...fixture.nativeElement.querySelectorAll('button')].find((item: HTMLElement) => item.textContent!.trim() === label).click();
  }
  function openWith(exists = true, change = {}): void {
    http.expectOne(base).flush({ success: true, data: { exists, settings: { ...legacyOverlaySettings('en'), rows: 3, style: 'compact', ...change } } });
  }

  it('shows any ranking at once in the owner\'s style and says when OBS does not show it', () => {
    openWith();
    http.expectOne(base + '/top/stream').flush(top(['A', 'B', 'C', 'D'], { streamStartedAt: '2026-12-20T18:00:00Z' }));
    expect(names()).toEqual(['A', 'B', 'C']);
    expect(fixture.nativeElement.querySelector('.leaderboard').classList).toContain('compact');
    expect(text()).toContain('Последний стрим');
    expect(text()).toContain('Стример выключил этот топ');

    click('Всё время');
    http.expectOne(base + '/top/all').flush(top(['E']));
    expect(names()).toEqual(['E']);
    expect(text()).toContain('раз в 10 мин');
    expect(fixture.nativeElement.querySelector('.gain')).toBeNull();
  });

  it('opens the live view in its own window, without a token in the address', () => {
    const open = spyOn(window, 'open');
    openWith();
    http.expectOne(base + '/top/stream').flush(top(['A']));
    click('Наблюдать');
    expect(open.calls.mostRecent().args.slice(0, 2)).toEqual(['/live-overlay/456?name=Channel%20456', 'overlay-456']);
  });

  it('ignores a late answer for the previous ranking', () => {
    openWith();
    const late = http.expectOne(base + '/top/stream');
    click('Месяц');
    expect(late.cancelled).toBeTrue();
    http.expectOne(base + '/top/month').flush(top(['M']));
    expect(names()).toEqual(['M']);
  });

  it('explains defaults, an empty ranking and a failure', () => {
    openWith(false);
    http.expectOne(base + '/top/stream').flush(top([]));
    expect(text()).toContain('ещё не открывал настройки');
    expect(text()).not.toContain('В OBS этот топ');
    expect(text()).toContain('пока нет зрителей');
    click('Месяц');
    http.expectOne(base + '/top/month').flush(null, { status: 503, statusText: 'Unavailable' });
    expect(text()).toContain('Не удалось загрузить топ');
    click('Повторить');
    http.expectOne(base + '/top/month').flush(top(['M']));
    expect(names()).toEqual(['M']);
  });
});

describe('Admin live overlay', () => {
  const KEY = 'overlay_shown_456';
  const base = '/api/admin/product/channels/456/overlay';
  const MINUTE = 60_000;
  let http: HttpTestingController;
  let fixture: ComponentFixture<LiveOverlayPageComponent>;
  let isLive: boolean;
  let experience: number;

  beforeEach(() => {
    localStorage.removeItem(KEY);
    isLive = true; experience = 10;
    TestBed.configureTestingModule({ imports: [LiveOverlayPageComponent], providers: [
      provideHttpClient(), provideHttpClientTesting(),
      { provide: ComponentFixtureAutoDetect, useValue: true },
      { provide: OverlayService, useExisting: ChannelOverlayService },
      { provide: ActivatedRoute, useValue: { snapshot: { paramMap: convertToParamMap({ token: '456' }), queryParamMap: convertToParamMap({ name: 'Alpha' }) } } }
    ] });
    http = TestBed.inject(HttpTestingController);
  });
  afterEach(() => localStorage.removeItem(KEY));

  /** Answers every request of the running overlay; anything but the admin endpoints fails the test. */
  function answer(): void {
    http.match(request => request.url === base).filter(request => !request.cancelled).forEach(request => request.flush({ success: true, data: { exists: true, isLive,
      settings: { ...legacyOverlaySettings('en'), stream: { enabled: true, intervalMinutes: 5 }, all: { enabled: false, intervalMinutes: 5 }, durationSeconds: 10 } } }));
    http.match(request => request.url === base + '/top/stream').forEach(request => request.flush({ success: true, data: {
      periodKey: 's1', isLive: true, streamStartedAt: null,
      viewers: ['A', 'B', 'C'].map((name, index) => ({ twitchUserId: name, displayName: name, experience: experience - index })) } }));
    http.verify();
  }
  function run(duration: number): void { for (let passed = 0; passed < duration; passed += 1000) { tick(1000); answer(); } }
  const status = (): string => fixture.nativeElement.querySelector('footer').textContent;

  it('runs the real queue and shows the gains since the previous display', fakeAsync(() => {
    fixture = TestBed.createComponent(LiveOverlayPageComponent);
    tick(100); answer(); tick(0); answer();
    run(5_000);
    expect(fixture.nativeElement.querySelector('.leaderboard.visible')).not.toBeNull();
    expect(fixture.nativeElement.querySelector('.gain')).toBeNull();
    expect(status()).toContain('Идёт показ');
    run(10_000);
    expect(status()).toContain('Следующий топ: стрим');

    experience = 14.5;
    run(5 * MINUTE - 10_000);
    expect(fixture.nativeElement.querySelector('.gain').textContent).toContain('+4.5');
    fixture.destroy(); flush();
  }));

  it('waits for the stream and says so', fakeAsync(() => {
    isLive = false;
    fixture = TestBed.createComponent(LiveOverlayPageComponent);
    tick(100); answer();
    run(2 * MINUTE);
    expect(status()).toContain('Alpha');
    expect(status()).toContain('Канал не в эфире');
    isLive = true;
    // The page asks once a minute whether the channel is live.
    for (let second = 0; second < 65 && !status().includes('Идёт показ'); second++) run(1000);
    expect(status()).toContain('Идёт показ');
    fixture.destroy(); flush();
  }));

  it('reports a lost session instead of looking idle', fakeAsync(() => {
    spyOn(console, 'error');
    fixture = TestBed.createComponent(LiveOverlayPageComponent);
    tick(100);
    http.expectOne(base).flush(null, { status: 401, statusText: 'Unauthorized' });
    tick(0);
    expect(status()).toContain('закончилась сессия');
    fixture.destroy(); flush();
  }));
});

describe('Admin bot list', () => {
  let http: HttpTestingController;
  beforeEach(() => {
    TestBed.configureTestingModule({ imports: [BotsPageComponent], providers: [provideHttpClient(), provideHttpClientTesting()] });
    http = TestBed.inject(HttpTestingController);
  });
  afterEach(() => http.verify());

  const list = (accounts: string[]) => ({ success: true, data: {
    accounts: accounts.map(login => ({ login, displayName: null, addedBy: 'default', addedAt: '2026-11-09T00:00:00Z' })),
    candidates: [{ twitchUserId: '20', login: 'lurker', displayName: 'Lurker', channelsCount: 3, highPresenceChannels: 3,
      maxPresenceShare: 0.7, totalMinutes: 1860, messagePoints: 0,
      channels: [{ streamerTwitchUserId: '123', streamerDisplayName: 'kination', presenceShare: 0.7, minutes: 700 }] }],
  } });

  it('lists bots and candidates, adds a candidate and removes a bot', async () => {
    const fixture = TestBed.createComponent(BotsPageComponent);
    http.expectOne('/api/admin/bots').flush(list(['nightbot']));
    await flushAsync();
    fixture.detectChanges();
    const text: string = fixture.nativeElement.textContent;
    expect(text).toContain('nightbot');
    expect(text).toContain('список по умолчанию');
    expect(text).toContain('kination · 70%');
    expect(text).toContain('31 ч');

    void fixture.componentInstance.add('Lurker');
    const post = http.expectOne(req => req.method === 'POST' && req.url === '/api/admin/bots');
    expect(post.request.body).toEqual({ login: 'lurker' });
    post.flush({ success: true, data: { error: null } });
    await flushAsync();
    http.expectOne('/api/admin/bots').flush(list(['lurker', 'nightbot']));
    await flushAsync();
    expect(fixture.componentInstance.message).toBe('lurker добавлен в список ботов.');

    void fixture.componentInstance.remove('nightbot');
    http.expectOne(req => req.method === 'DELETE' && req.url === '/api/admin/bots/nightbot').flush({ success: true, data: { error: null } });
    await flushAsync();
    http.expectOne('/api/admin/bots').flush(list(['lurker']));
    await flushAsync();
    expect(fixture.componentInstance.data?.accounts.map(a => a.login)).toEqual(['lurker']);
  });

  it('rejects invalid logins without calling the API', async () => {
    const fixture = TestBed.createComponent(BotsPageComponent);
    http.expectOne('/api/admin/bots').flush(list([]));
    await fixture.componentInstance.add('not a login!');
    expect(fixture.componentInstance.error).toContain('от 1 до 25');
    http.expectNone('/api/admin/bots');
  });
});
