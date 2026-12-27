import { ComponentFixture, TestBed } from '@angular/core/testing';
import { ActivatedRoute, Router, provideRouter, convertToParamMap } from '@angular/router';
import { BehaviorSubject, of, Subject, throwError } from 'rxjs';
import { StreamerProfileComponent } from './streamer-profile.component';
import { StreamerService } from '../../service/streamer.service';
import { SeoService } from '../../service/seo.service';
import { AuthService } from '../../auth/auth.service';
import { SettingsService } from '../../service/settings.service';
import { Location } from '@angular/common';
import { provideLocationMocks } from '@angular/common/testing';

type TestAnalyticsWindow = Window & { gtag?: jasmine.Spy };

describe('StreamerProfileComponent', () => {
  let component: StreamerProfileComponent;
  let fixture: ComponentFixture<StreamerProfileComponent>;
  let analyticsWindow: TestAnalyticsWindow;
  let originalGtag: TestAnalyticsWindow['gtag'];
  let gtag: jasmine.Spy;
  let routeParams: BehaviorSubject<ReturnType<typeof convertToParamMap>>;
  let queryParams: BehaviorSubject<ReturnType<typeof convertToParamMap>>;
  let ownerId: string | null;
  let collectionStatus: any;
  const statistics: any = {
    totalStreamsCount: 20,
    totalUniqueGamesCount: 8,
    totalStreamedHours: 90,
    categories: Array.from({ length: 8 }, (_, i) => ({
      twitchCategoryId: String(i),
      twitchId: String(100 + i),
      name: `Game ${i}`,
      boxArtUrl: '',
      totalHours: i + 1,
    })),
    playthroughs: [],
    dashboard: null,
  };
  const streams: any[] = Array.from({ length: 5 }, (_, i) => ({
    id: String(i),
    twitchUserId: 1,
    streamerLogin: 'example',
    startedAt: '2026-09-20T12:00:00Z',
    endedAt: '2026-09-20T14:00:00Z',
    isLive: i === 1,
    gameName: `Game ${i}`,
    categories: [],
  }));
  beforeEach(async () => {
    routeParams = new BehaviorSubject(convertToParamMap({ twitchId: '1' }));
    queryParams = new BehaviorSubject(convertToParamMap({}));
    ownerId = null;
    collectionStatus = {
      dataCollectionEnabled: true,
      streamsCount: 0, isLive: false, lastStreamStartedAt: null, lastStreamEndedAt: null,
      lastOverlaySeenAt: null, lastPanelSeenAt: null,
    };
    localStorage.removeItem('msh.ownerPanel.hidden');
    analyticsWindow = window as TestAnalyticsWindow;
    originalGtag = analyticsWindow.gtag;
    gtag = jasmine.createSpy('gtag');
    analyticsWindow.gtag = gtag;
    await TestBed.configureTestingModule({
      imports: [StreamerProfileComponent],
      providers: [
        provideRouter([]),
        provideLocationMocks(),
        {
          provide: ActivatedRoute,
          useValue: { paramMap: routeParams.asObservable(), queryParamMap: queryParams.asObservable() },
        },
        { provide: SeoService, useValue: { update: () => {} } },
        { provide: AuthService, useValue: { getTwitchIdFromToken: () => ownerId, isAdmin: () => false, clearNewChannel: () => {} } },
        { provide: SettingsService, useValue: { getCollectionStatus: () => of(collectionStatus), getPlaythroughs: () => of({ playthroughs: [], availableGames: [] }) } },
        {
          provide: StreamerService,
          useValue: {
            getStreamerByTwitchId: () =>
              of({ twitchId: 1, displayName: 'Example', avatar: '' }),
            getRecentStreams: () => of(streams),
            getStreamDetails: () => of({ viewers: [] }),
            getTopViewers: () => of([]),
            getSocialLinksByTwitchId: () => of({ socialLinks: [] }),
            getStreamerStatistics: () => of(statistics),
          },
        },
      ],
    }).compileComponents();
    fixture = TestBed.createComponent(StreamerProfileComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });
  afterEach(() => {
    if (originalGtag === undefined) {
      delete analyticsWindow.gtag;
    } else {
      analyticsWindow.gtag = originalGtag;
    }
  });

  it('links to the current Twitch login when it differs from the display name', () => {
    component.streamerShortDTO = {
      twitchId: 1, login: 'new_login', displayName: 'Новое имя', avatar: '',
    };
    fixture.detectChanges();
    const link: HTMLAnchorElement = fixture.nativeElement.querySelector('.social-icon.twitch');
    expect(link.href).toBe('https://www.twitch.tv/new_login');
  });

  it('keeps the Twitch link working with a legacy profile response', () => {
    const link: HTMLAnchorElement = fixture.nativeElement.querySelector('.social-icon.twitch');
    expect(link.href).toBe('https://www.twitch.tv/Example');
  });

  it('tracks each tab button click without counting the default overview', () => {
    expect(gtag).not.toHaveBeenCalled();
    const buttons: HTMLButtonElement[] = Array.from(
      fixture.nativeElement.querySelectorAll('.section-nav button'),
    );
    for (const button of buttons) {
      button.click();
      fixture.detectChanges();
      expect(gtag.calls.mostRecent().args).toEqual([
        'event', 'profile_tab_select',
        { tab_name: button.textContent!.trim().toLowerCase() },
      ]);
      expect(component.activeSection).toBe(button.textContent!.trim());
    }
    expect(gtag.calls.count()).toBe(4);
  });

  it('tracks selecting a section through its overview shortcut', () => {
    const button = Array.from<HTMLButtonElement>(
      fixture.nativeElement.querySelectorAll('button.text-button'),
    ).find(button => button.textContent?.includes('View all games'))!;
    button.click();
    fixture.detectChanges();
    expect(component.activeSection).toBe('Games');
    expect(gtag).toHaveBeenCalledOnceWith('event', 'profile_tab_select', {
      tab_name: 'games',
    });
  });

  it('allows tab navigation when analytics is unavailable', () => {
    delete analyticsWindow.gtag;
    const button: HTMLButtonElement = fixture.nativeElement.querySelectorAll('.section-nav button')[1];
    button.click();
    fixture.detectChanges();
    expect(component.activeSection).toBe('Streams');
    expect(gtag).not.toHaveBeenCalled();
  });
  it('prioritizes a live stream and falls back to the latest stream when offline', () => {
    expect(component.featuredStream?.id).toBe('1');
    component.recentStreams = streams.map((stream) => ({
      ...stream,
      isLive: false,
    }));
    expect(component.featuredStream?.id).toBe('0');
    component.recentStreams = [];
    expect(component.featuredStream).toBeUndefined();
  });

  it('clears the previous featured stream on a channel change and shows the new one before viewer details finish', () => {
    const service = TestBed.inject(StreamerService);
    const ownStreams = new Subject<any[]>();
    const ownDetails = new Subject<any>();
    spyOn(service, 'getRecentStreams').and.returnValue(ownStreams);
    spyOn(service, 'getStreamDetails').and.returnValue(ownDetails);
    expect(component.featuredStream?.id).toBe('1');

    routeParams.next(convertToParamMap({ twitchId: '2' }));
    fixture.detectChanges();
    expect(service.getRecentStreams).toHaveBeenCalledWith(2, 10);
    expect(component.featuredStream).toBeUndefined();
    expect(component.isLoadingStreams).toBeTrue();
    expect(fixture.nativeElement.querySelector('.featured-stream').textContent).toContain('Loading recent activity');

    ownStreams.next([{ ...streams[0], id: 'own', twitchUserId: 2 }]);
    ownStreams.complete();
    fixture.detectChanges();
    expect(component.featuredStream?.id).toBe('own');
    expect(component.isLoadingStreams).toBeFalse();
    expect(fixture.nativeElement.querySelectorAll('.stream-card').length).toBe(1);

    ownDetails.next({ viewers: [{}, {}] });
    ownDetails.complete();
    expect(component.featuredStream?.id).toBe('own');
    expect(component.featuredStream?.uniqueViewersCount).toBe(2);
  });

  it('cancels old list and viewer requests so they cannot overwrite the current channel', () => {
    const service = TestBed.inject(StreamerService);
    const oldList = new Subject<any[]>();
    const oldDetails = new Subject<any>();
    const ownList = new Subject<any[]>();
    spyOn(service, 'getRecentStreams').and.callFake((id) => id === 2 ? ownList : oldList);
    spyOn(service, 'getStreamDetails').and.returnValue(oldDetails);
    component.loadRecentStreams();
    oldList.next([{ ...streams[0], id: 'old-pending' }]);
    expect(component.featuredStream?.id).toBe('old-pending');
    expect(oldDetails.observed).toBeTrue();

    routeParams.next(convertToParamMap({ twitchId: '2' }));
    expect(oldList.observed).toBeFalse();
    expect(oldDetails.observed).toBeFalse();
    expect(component.isLoadingStreams).toBeTrue();
    (service.getStreamDetails as jasmine.Spy).and.returnValue(of({ viewers: [] }));
    ownList.next([{ ...streams[0], id: 'own', twitchUserId: 2 }]);
    ownList.complete();
    oldList.next(streams);
    oldDetails.next({ viewers: [] });
    oldDetails.complete();
    expect(component.featuredStream?.id).toBe('own');
    expect(component.recentStreams.length).toBe(1);
    expect(component.isLoadingStreams).toBeFalse();
  });

  for (const outcome of ['empty', 'error']) {
    it(`does not retain another channel's featured stream when the new list is ${outcome}`, () => {
      spyOn(console, 'error');
      spyOn(TestBed.inject(StreamerService), 'getRecentStreams').and.returnValue(
        outcome === 'empty' ? of([]) : throwError(() => new Error('Request failed')),
      );
      routeParams.next(convertToParamMap({ twitchId: '2' }));
      expect(component.featuredStream).toBeUndefined();
      expect(component.recentStreams).toEqual([]);
      expect(component.isLoadingStreams).toBeFalse();
    });
  }

  it('cancels pending stream loading when the profile is destroyed', () => {
    const pending = new Subject<any[]>();
    spyOn(TestBed.inject(StreamerService), 'getRecentStreams').and.returnValue(pending);
    component.loadRecentStreams();
    fixture.destroy();
    expect(pending.observed).toBeFalse();
  });
  it('limits the overview and expands the selected section', () => {
    expect(fixture.nativeElement.querySelectorAll('.stream-card').length).toBe(
      3,
    );
    expect(fixture.nativeElement.querySelectorAll('.summary-card').length).toBe(
      6,
    );
    component.selectSection('Streams');
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelectorAll('.stream-card').length).toBe(
      5,
    );
    component.selectSection('Games');
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelectorAll('.summary-card').length).toBe(
      8,
    );
  });
  it('filters and sorts games without changing the original data', () => {
    expect(component.filteredGames[0].name).toBe('Game 7');
    component.gameSort = 'name';
    expect(component.filteredGames[0].name).toBe('Game 0');
    component.gameQuery = '  GAME 3  ';
    expect(component.filteredGames.map((game) => game.name)).toEqual([
      'Game 3',
    ]);
    expect(statistics.categories[0].name).toBe('Game 0');
  });
  it('derives summary metrics from the selected period and distinguishes missing history from zero', () => {
    component.statistics = { ...statistics, dashboard: {
      totalStreamedHours: 15, totalStreamsCount: 3, totalUniqueGamesCount: 2,
      streamedHoursByDay: [{ date: '2026-10-01', value: 0 }, { date: '2026-10-02', value: 15 }],
      chatPointsByDay: [{ date: '2026-10-01', value: 12 }, { date: '2026-10-02', value: 3.5 }],
      topCategories: [],
    } };
    const values = () => Object.fromEntries(component.dashboardSummaryCards.map(card => [card.label, card.value]));
    expect(values()['Average stream']).toBe('5 h');
    expect(values()['Active days']).toBe('1');
    expect(values()['Chat points']).toBe('15.5');
    component.statistics!.dashboard.totalStreamsCount = 0;
    component.statistics!.dashboard.streamedHoursByDay = [];
    component.statistics!.dashboard.chatPointsByDay = [];
    expect(values()['Average stream']).toBe('—');
    expect(values()['Active days']).toBe('—');
    expect(values()['Chat points']).toBeUndefined();
  });

  it('opens the tab and game status from a shared link and keeps the URL in sync', () => {
    queryParams.next(convertToParamMap({ tab: 'games', status: 'completed' }));
    expect(component.activeSection).toBe('Games');
    expect(component.gameStatus).toBe('Completed');
    expect(gtag).not.toHaveBeenCalled();

    const location = TestBed.inject(Location);
    component.selectSection('Viewers');
    expect(location.path()).toBe('/?tab=viewers');
    component.selectSection('Games');
    component.selectGameStatus('Dropped');
    expect(location.path()).toBe('/?tab=games&status=dropped');
    component.selectSection('Overview');
    expect(location.path()).toBe('/');

    queryParams.next(convertToParamMap({ tab: 'unknown', status: 'completed' }));
    expect(component.activeSection).toBe('Overview');
    expect(component.gameStatus).toBe('All');
  });

  it('lists the whole archive by loading older streams before the oldest shown one', () => {
    const firstPage = Array.from({ length: 10 }, (_, i) => ({
      ...streams[0], id: 'first-' + i, isLive: false,
      startedAt: new Date(Date.UTC(2026, 9, 20 - i)).toISOString(),
    }));
    const olderPage = Array.from({ length: 20 }, (_, i) => ({
      ...streams[0], id: 'older-' + i, isLive: false,
      startedAt: new Date(Date.UTC(2026, 9, 9 - i)).toISOString(),
    }));
    const getRecentStreams = spyOn(TestBed.inject(StreamerService), 'getRecentStreams')
      .and.callFake((_id: number, count?: number) => of(count === 10 ? firstPage : olderPage));
    component.loadRecentStreams();
    expect(component.hasOlderStreams).toBeTrue();

    component.selectSection('Streams');
    fixture.detectChanges();
    expect(fixture.nativeElement.textContent).toContain('All streams');
    fixture.nativeElement.querySelector('.archive-more button').click();

    expect(getRecentStreams).toHaveBeenCalledWith(1, 20, firstPage[9].startedAt);
    expect(component.recentStreams.length).toBe(30);
    expect(component.hasOlderStreams).toBeTrue();
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelectorAll('.stream-card').length).toBe(30);

    getRecentStreams.and.returnValue(of(olderPage.slice(0, 3).map((stream) => ({ ...stream, id: stream.id + '-last' }))));
    component.loadOlderStreams();
    expect(component.recentStreams.length).toBe(33);
    expect(component.hasOlderStreams).toBeFalse();
  });

  it('shows a new owner that recording waits for the next stream, with setup steps', () => {
    ownerId = '1';
    component.loadOwnerStatus();
    fixture.detectChanges();
    const panel: HTMLElement | null = fixture.nativeElement.querySelector('.owner-panel');
    expect(component.isOwnProfile).toBeTrue();
    expect(panel!.textContent).toContain('Recording starts with your next stream');
    expect(panel!.textContent).toContain('Your past streams will not appear here');
    expect(panel!.textContent).not.toContain('Broadcast tracking');
    expect(panel!.textContent).not.toContain('overlay');
    expect(panel!.querySelectorAll('.owner-checklist li').length).toBe(2);
    expect(panel!.querySelector('.owner-checklist a')!.getAttribute('href')).toBe('/settings?section=playthroughs');
    expect(component.canHideOwnerPanel).toBeFalse();
    // The overview grid must give the panel the full page width.
    fixture.componentInstance.activeSection = 'Overview';
    fixture.detectChanges();
    expect(getComputedStyle(panel!).gridColumnStart).toBe('1');
    expect(getComputedStyle(panel!).gridColumnEnd).toBe('-1');
  });

  it('shows only unfinished setup steps to an owner with recordings, and lets them hide it', () => {
    ownerId = '1';
    collectionStatus = { ...collectionStatus, streamsCount: 4, lastStreamStartedAt: '2026-11-01T18:00:00Z' };
    component.loadOwnerStatus();
    fixture.detectChanges();
    expect(component.isOwnProfile).toBeTrue();
    const panel: HTMLElement = fixture.nativeElement.querySelector('.owner-panel');
    expect(panel.textContent).not.toContain('Recording starts');
    expect(component.canHideOwnerPanel).toBeTrue();
    component.hideOwnerPanel();
    expect(component.showOwnerPanel).toBeFalse();
    localStorage.removeItem('msh.ownerPanel.hidden');
    component.ownerPanelHidden = false;

    // Everything set up: nothing left to show.
    component.socialLinks = [{ socialNetworkType: 'YouTube', fullUrl: 'https://youtube.com/@example' } as any];
    component.statistics = { ...statistics, playthroughs: [{ playthroughId: '1' } as any] };
    expect(component.ownerChecklist.every((step) => step.done)).toBeTrue();
    expect(component.showOwnerPanel).toBeFalse();
  });

  it('tracks setup step links, and hiding the owner panel', () => {
    ownerId = '1';
    component.socialLinks = [{ socialNetworkType: 'YouTube', fullUrl: 'https://youtube.com/@example' } as any];
    component.openOwnerStep(component.ownerChecklist[0]);
    expect(gtag).toHaveBeenCalledWith('event', 'owner_step_open', { step: 'playthroughs' });
    component.hideOwnerPanel();
    expect(gtag).toHaveBeenCalledWith('event', 'owner_panel_hide', { steps_done: 1 });
    localStorage.removeItem('msh.ownerPanel.hidden');
  });

  it('offers games for the shelf to the owner only and keeps the block while the shelf reloads', () => {
    const settings = TestBed.inject(SettingsService) as any;
    const game = { twitchCategoryId: 'game', name: 'Subnautica', boxArtUrl: '', streamCategories: [], streamsCount: 3, suggested: true };
    const reload = new Subject<any>();
    const load = spyOn(settings, 'getPlaythroughs').and.returnValue(of({ playthroughs: [], availableGames: [game] }));
    component.loadOwnerPlaythroughs();
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('app-playthrough-suggestions')).toBeNull();

    ownerId = '1';
    component.loadOwnerPlaythroughs();
    fixture.detectChanges();
    const block: HTMLElement = fixture.nativeElement.querySelector('app-playthrough-suggestions');
    expect(block.textContent).toContain('Subnautica');
    load.and.returnValue(reload);
    component.refreshShelf();
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('app-playthrough-suggestions')).toBe(block);
    component.selectSection('Streams');
    fixture.detectChanges();
    expect(getComputedStyle(block).display).toBe('none');
  });

  it('states when recording began and that nothing earlier exists', () => {
    component.streamerShortDTO = { twitchId: 1, displayName: 'Example', avatar: '', statisticsSince: '2026-09-10T12:00:00Z' };
    component.selectSection('Streams');
    fixture.detectChanges();
    const page: HTMLElement = fixture.nativeElement;
    expect(page.querySelector('.lifetime .since')!.textContent).toContain('Statistics since Sep\u00a010,\u00a02026');
    expect(page.querySelector('.lifetime .since')!.textContent).toContain('There is no earlier data');
    expect(page.querySelector('.archive-start')!.textContent).toContain('Recording began on Sep\u00a010,\u00a02026');
    expect(page.querySelector('.collection-panel .eyebrow')!.textContent).toBe('THE COLLECTION · SINCE Sep\u00a010,\u00a02026');
    // Older pages are still available, so the list is not the full archive yet.
    component.hasOlderStreams = true;
    fixture.detectChanges();
    expect(page.querySelector('.archive-start')).toBeNull();
  });

  it('marks a period that starts before recording began', () => {
    component.streamerShortDTO = { twitchId: 1, displayName: 'Example', avatar: '', statisticsSince: '2026-09-10T12:00:00Z' };
    component.statistics = { ...statistics, dashboard: { from: '2026-09-01T00:00:00Z', topCategories: [], streamedHoursByDay: [] } };
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('.partial-period').textContent).toContain('Sep\u00a010,\u00a02026');
    component.statistics = { ...statistics, dashboard: { from: '2026-09-20T00:00:00Z', topCategories: [], streamedHoursByDay: [] } };
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('.partial-period')).toBeNull();
  });

  it('keeps the all-time labels when the API does not report the date', () => {
    expect(fixture.nativeElement.querySelector('.lifetime .since')).toBeNull();
    expect(component.isPartialPeriod).toBeFalse();
    expect(fixture.nativeElement.querySelector('.collection-panel .eyebrow').textContent).toBe('THE COLLECTION · ALL TIME');
  });

  it('does not show the owner panel or request the status on other channels', () => {
    const settings = TestBed.inject(SettingsService) as any;
    spyOn(settings, 'getCollectionStatus').and.callThrough();
    ownerId = '2';
    component.loadOwnerStatus();
    fixture.detectChanges();
    expect(settings.getCollectionStatus).not.toHaveBeenCalled();
    expect(fixture.nativeElement.querySelector('.owner-panel')).toBeNull();
  });

  it('limits broadcast activity to the latest 35 recorded days without mutating the source', () => {
    const series = Array.from({ length: 40 }, (_, i) => ({
      date: new Date(Date.UTC(2026, 8, i + 1)).toISOString().slice(0, 10), value: i,
    }));
    component.statistics = { ...statistics, dashboard: { streamedHoursByDay: series } };
    expect(component.activityDays.length).toBe(35);
    expect(component.activityDays[0]).toEqual({ date: '2026-09-06', label: '6', hours: 5 });
    expect(series.length).toBe(40);
    component.statistics = null;
    expect(component.activityDays).toEqual([]);
  });
  it('keeps empty playthrough sections out of the page', () => {
    component.selectSection('Games');
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('.shelf-item')).toBeNull();
    expect(fixture.nativeElement.textContent).not.toContain(
      'No playthroughs found',
    );
  });
  it('keeps every game cover in the scrollable strip without visible game names', () => {
    component.recentStreams = [
      {
        ...streams[0],
        streamTitle: 'Hidden stream title',
        categories: Array.from({ length: 25 }, (_, i) => ({
          twitchId: String(i),
          name: `Category ${i}`,
          boxArtUrl: '',
        })),
      },
    ];
    fixture.detectChanges();
    const card = fixture.nativeElement.querySelector('.stream-card');
    expect(card.querySelectorAll('.stream-game-item').length).toBe(25);
    expect(card.querySelector('.stream-game-list').getAttribute('tabindex')).toBe('0');
    expect(card.querySelector('.stream-game-item').getAttribute('aria-label')).toBe('Category 0');
    expect(card.textContent).not.toContain('Category 0');
    expect(card.querySelector('.more-games')).toBeNull();
    expect(fixture.nativeElement.textContent).not.toContain(
      'Hidden stream title',
    );
    expect(
      fixture.nativeElement.querySelector('a[aria-label="Twitch"] i.fa-twitch'),
    ).not.toBeNull();
  });
  it('opens the stream once from the card background, cover, footer or date link', () => {
    const navigate = spyOn(TestBed.inject(Router), 'navigateByUrl').and.resolveTo(true);
    const card: HTMLElement = fixture.nativeElement.querySelector('.stream-card');
    for (const target of [card, card.querySelector('.stream-game-item')!, card.querySelector('.stream-footer')!, card.querySelector('a')!]) {
      navigate.calls.reset();
      target.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
      expect(navigate).toHaveBeenCalledTimes(1);
      expect(navigate.calls.mostRecent().args[0].toString()).toBe('/stream/0');
    }
  });

  it('does not navigate after dragging covers, but allows the next normal click', () => {
    const navigate = spyOn(TestBed.inject(Router), 'navigateByUrl').and.resolveTo(true);
    const cover: HTMLElement = fixture.nativeElement.querySelector('.stream-card .stream-game-item');
    cover.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, pointerId: 1, clientX: 100, clientY: 100 }));
    cover.dispatchEvent(new PointerEvent('pointermove', { bubbles: true, pointerId: 1, clientX: 50, clientY: 100 }));
    cover.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
    expect(navigate).not.toHaveBeenCalled();
    cover.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, pointerId: 1, clientX: 100, clientY: 100 }));
    cover.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
    expect(navigate).toHaveBeenCalledTimes(1);
  });
  it('shows current and completed playthroughs on the overview and filters game status', () => {
    component.statistics = { ...statistics, playthroughs: ['Playing', 'Completed', 'Planned', 'Dropped'].map((status, i) => ({ playthroughId: String(i), gameName: status + ' game', title: '', status, twitchCategoryId: String(i), twitchCategoryTwitchId: String(i), boxArtUrl: '', uniqueViewersCount: 0, totalHours: 3 })) };
    fixture.detectChanges();
    const overview = fixture.nativeElement.querySelectorAll('.overview-playthroughs');
    expect(overview.length).toBe(2);
    expect(overview[0].textContent).toContain('Playing game');
    expect(overview[1].textContent).toContain('Completed game');
    component.selectSection('Games'); component.gameStatus = 'Planned'; fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('.shelf-item').textContent).toContain('Planned game');
    expect(fixture.nativeElement.querySelectorAll('.shelf-item').length).toBe(1);
  });

  it('links game cards and playthroughs to their game pages', () => {
    component.statistics = { ...statistics, playthroughs: [{ playthroughId: 'p', gameName: 'Hollow Knight', title: '', status: 'Playing', twitchCategoryId: 'c', twitchCategoryTwitchId: '123', boxArtUrl: '', uniqueViewersCount: 0, totalHours: 3 }] };
    fixture.detectChanges();
    const element: HTMLElement = fixture.nativeElement;

    // The overview shows the current playthrough on the shelf.
    expect(element.querySelector('.shelf-item .game-card-link')!.getAttribute('href')).toBe('/profile/1/game/123-hollow-knight');
    expect(element.querySelector('.shelf-item')!.classList).toContain('has-game-link');
    component.selectSection('Games');
    fixture.detectChanges();
    expect(element.querySelector('.game-tile .game-card-link')!.getAttribute('href')).toBe('/profile/1/game/107-game-7');
  });

  it('labels replays by run number instead of the stored playthrough title', () => {
    const run = (id: string, runNumber: number) => ({ playthroughId: id, gameName: 'Mortal Shell II', title: 'Mortal Shell II 2026-08-24', status: 'Completed', twitchCategoryId: 'g', twitchCategoryTwitchId: '501', boxArtUrl: '', uniqueViewersCount: 4, totalHours: 3, streamsCount: 5, runNumber, runsCount: 2, firstStreamStartedAt: '2026-08-24T18:00:00Z', lastStreamStartedAt: '2026-10-15T18:00:00Z' });
    component.statistics = { ...statistics, playthroughs: [run('a', 1), run('b', 2)] };
    fixture.detectChanges();
    const shelf: HTMLElement = fixture.nativeElement.querySelector('.overview-playthroughs');
    expect(shelf.textContent).not.toContain('2026-08-24');
    expect(shelf.textContent).toContain('Playthrough #2');
    expect(shelf.querySelector('.shelf-run')?.textContent).toContain('#1');
    expect(shelf.textContent).toContain('Last stream');
    expect(shelf.querySelector('select')).toBeNull();
    // Each run opens its own history on the game page.
    const links = [...shelf.querySelectorAll('a')].map(link => link.getAttribute('href'));
    expect(links).toContain('/profile/1/game/501-mortal-shell-ii?playthrough=a');
    expect(links).toContain('/profile/1/game/501-mortal-shell-ii?playthrough=b');
  });

});
