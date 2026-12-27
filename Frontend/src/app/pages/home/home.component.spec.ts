import { TestBed, fakeAsync, tick } from '@angular/core/testing';
import { ChangeDetectorRef, NgZone, PLATFORM_ID } from '@angular/core';
import { provideRouter } from '@angular/router';
import { BehaviorSubject, Subject, of, throwError } from 'rxjs';
import { HomeComponent } from './home.component';
import { AuthService } from '../../auth/auth.service';
import { StreamerService } from '../../service/streamer.service';
import { SettingsService } from '../../service/settings.service';
import { AnalyticsService } from '../../service/analytics.service';

describe('Home streamer directory', () => {
  it('searches names, combines the live filter, and clears an empty result through the UI', fakeAsync(() => {
    const directory = [
      { twitchId: 1, displayName: 'Alice', avatar: '', isLive: false },
      { twitchId: 2, displayName: 'ALINA', avatar: '', isLive: true },
      { twitchId: 3, displayName: 'Bob', avatar: '', isLive: true }
    ];
    TestBed.configureTestingModule({
      imports: [HomeComponent],
      providers: [
        provideRouter([]),
        { provide: AuthService, useValue: { getAccessTokenObservable: () => of(null) } },
        { provide: StreamerService, useValue: { getAllStreamers: () => of(directory) } }
      ]
    });
    const fixture = TestBed.createComponent(HomeComponent);
    fixture.detectChanges(); tick(); fixture.detectChanges();
    const element: HTMLElement = fixture.nativeElement;
    const names = () => Array.from(element.querySelectorAll('.streamer-copy strong')).map(node => node.textContent?.trim());
    expect(names()).toEqual(['ALINA', 'Bob', 'Alice']);
    expect(element.querySelectorAll('.live-label').length).toBe(2);
    expect(element.querySelector('.streamer-row[href="/profile/1"] .live-label')).toBeNull();
    const search = element.querySelector<HTMLInputElement>('input[type="search"]')!;
    search.value = '  ali  ';
    search.dispatchEvent(new Event('input'));
    fixture.detectChanges();
    expect(names()).toEqual(['ALINA', 'Alice']);
    const liveButton = element.querySelectorAll<HTMLButtonElement>('.directory-filters button')[1];
    liveButton.click(); fixture.detectChanges();
    expect(liveButton.getAttribute('aria-pressed')).toBe('true');
    expect(names()).toEqual(['ALINA']);
    expect(element.querySelector('.streamer-row')?.getAttribute('href')).toBe('/profile/2');
    search.value = 'missing';
    search.dispatchEvent(new Event('input')); fixture.detectChanges();
    expect(element.textContent).toContain('No matching streamers');
    element.querySelector<HTMLButtonElement>('.empty-state button')!.click();
    fixture.detectChanges(); tick(); fixture.detectChanges();
    expect(names()).toEqual(['ALINA', 'Bob', 'Alice']);
    expect(search.value).toBe('');
    expect(directory.map(item => item.twitchId)).toEqual([1, 2, 3]);
    fixture.destroy();
  }));

  it('shows the last game and orders channels by activity or by name', fakeAsync(() => {
    const directory = [
      { twitchId: 1, displayName: 'Alice', avatar: '', isLive: false },
      { twitchId: 2, displayName: 'Bob', avatar: '', isLive: false, lastStreamAt: '2026-12-01T10:00:00Z', lastGame: 'Hades II', lastStreamLanguage: 'other' },
      { twitchId: 3, displayName: 'Carol', avatar: '', isLive: false, lastStreamAt: '2026-12-20T10:00:00Z', lastGame: 'Black Book', lastStreamLanguage: 'cs' },
      { twitchId: 4, displayName: 'Dave', avatar: '', isLive: true, lastStreamAt: '2026-11-01T10:00:00Z', lastGame: 'Fortnite', lastStreamLanguage: 'en' }
    ];
    TestBed.configureTestingModule({
      imports: [HomeComponent],
      providers: [
        provideRouter([]),
        { provide: AuthService, useValue: { getAccessTokenObservable: () => of(null) } },
        { provide: StreamerService, useValue: { getAllStreamers: () => of(directory) } }
      ]
    });
    const fixture = TestBed.createComponent(HomeComponent);
    fixture.detectChanges(); tick(); fixture.detectChanges();
    const element: HTMLElement = fixture.nativeElement;
    const names = () => Array.from(element.querySelectorAll('.streamer-copy strong')).map(node => node.textContent?.trim());
    const facts = (id: number) => element.querySelector(`.streamer-row[href="/profile/${id}"] .stream-facts`)?.textContent?.trim();
    expect(names()).toEqual(['Dave', 'Carol', 'Bob', 'Alice']);
    expect(element.querySelector('.streamer-row[href="/profile/3"] .last-game')?.textContent).toBe('Black Book');
    expect(facts(3)).toBe('Dec\u00a020,\u00a02026');
    expect(facts(2)).toBe('Dec\u00a01,\u00a02026');
    expect(facts(4)).toBeUndefined();
    expect(facts(1)).toBeUndefined();
    const flag = (id: number) => element.querySelector<HTMLImageElement>(`.streamer-row[href="/profile/${id}"] app-language-flag img`)?.alt;
    expect([1, 2, 3, 4].map(flag)).toEqual([undefined, undefined, 'Czech', 'English']);
    element.querySelectorAll<HTMLButtonElement>('.sort button')[1].click();
    fixture.detectChanges();
    expect(names()).toEqual(['Dave', 'Alice', 'Bob', 'Carol']);
    fixture.destroy();
  }));

  it('shows a real profile with enough history as the example', fakeAsync(() => {
    const directory = [
      { twitchId: 1, displayName: 'Fresh', avatar: '', isLive: true },
      // Several new channels in a row must not hide the example.
      ...[11, 12, 13, 14, 15, 16, 17].map(twitchId => ({ twitchId, displayName: 'New ' + twitchId, avatar: '', isLive: false, lastStreamAt: '2026-12-22T10:00:00Z' })),
      { twitchId: 2, displayName: 'Broken', avatar: '', isLive: false, lastStreamAt: '2026-12-21T10:00:00Z' },
      { twitchId: 3, displayName: 'Rich', avatar: '', isLive: false, lastStreamAt: '2026-12-20T10:00:00Z' }
    ];
    const statistics = (streams: number) => ({
      totalStreamsCount: streams, totalStreamedHours: 99.7, totalUniqueGamesCount: 4,
      categories: [['Just Chatting', '', 50], ['Small', '1', 1], ['Big', '2', 30], ['Medium', '3', 9], ['Tiny', '4', .5]]
        .map(([name, igdbId, totalHours]) => ({ twitchId: name, twitchCategoryId: name, name, igdbId, totalHours, boxArtUrl: '' }))
    });
    const viewers = ['Ann', 'Ben', 'Cid'].map(displayName => ({ viewerId: displayName, experience: 1200, viewer: { displayName }, level: { level: 5 } }));
    TestBed.configureTestingModule({
      imports: [HomeComponent],
      providers: [
        provideRouter([]),
        { provide: AuthService, useValue: { getAccessTokenObservable: () => of(null) } },
        { provide: StreamerService, useValue: {
          getAllStreamers: () => of(directory),
          getStreamerStatistics: (id: number) => id === 2 ? throwError(() => new Error('Unavailable')) : of(statistics(id === 3 ? 40 : 1)),
          getTopViewers: () => of(viewers)
        } }
      ]
    });
    const fixture = TestBed.createComponent(HomeComponent);
    fixture.detectChanges(); tick(); fixture.detectChanges();
    const example: HTMLElement = fixture.nativeElement.querySelector('.example');
    expect(example.getAttribute('href')).toBe('/profile/3');
    expect(Array.from(example.querySelectorAll('.example-game')).map(node => node.textContent?.trim())).toEqual(['Big', 'Medium', 'Small']);
    expect(Array.from(example.querySelectorAll('.viewer-name')).map(node => node.textContent)).toEqual(['Ann', 'Ben', 'Cid']);
    expect(example.querySelector('.example-totals')?.textContent).toContain('99');
    const actions = fixture.nativeElement.querySelector('.intro-actions');
    expect(actions.querySelector('.secondary-button').getAttribute('href')).toBe('/profile/3');
    expect(actions.querySelector('app-login-component').textContent.trim()).toBe('Connect my channel');
    fixture.destroy();
  }));

  it('drops the example, not the page, when no channel can serve as one', fakeAsync(() => {
    TestBed.configureTestingModule({
      imports: [HomeComponent],
      providers: [
        provideRouter([]),
        { provide: AuthService, useValue: { getAccessTokenObservable: () => of(null) } },
        { provide: StreamerService, useValue: {
          getAllStreamers: () => of([{ twitchId: 1, displayName: 'Alice', avatar: '', isLive: false }]),
          getStreamerStatistics: () => throwError(() => new Error('Unavailable')), getTopViewers: () => of([])
        } }
      ]
    });
    const fixture = TestBed.createComponent(HomeComponent);
    fixture.detectChanges(); tick(); fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('.example')).toBeNull();
    expect(fixture.nativeElement.querySelectorAll('.streamer-row').length).toBe(1);
    expect(fixture.nativeElement.querySelector('.intro-actions .secondary-button').getAttribute('href')).toBe('/profile/1');
    fixture.destroy();
  }));

  it('recovers from an initial failure and starts only one live refresh', fakeAsync(() => {
    const directory = [{ twitchId: 1, displayName: 'Alice', avatar: '', isLive: true }];
    const getAllStreamers = jasmine.createSpy().and.returnValues(
      throwError(() => new Error('Unavailable')), of(directory), of(directory)
    );
    TestBed.configureTestingModule({
      imports: [HomeComponent],
      providers: [
        provideRouter([]),
        { provide: AuthService, useValue: { getAccessTokenObservable: () => of(null) } },
        { provide: StreamerService, useValue: { getAllStreamers, getStreamers: () => throwError(() => new Error('Unavailable')) } }
      ]
    });
    spyOn(console, 'error');
    const fixture = TestBed.createComponent(HomeComponent);
    fixture.detectChanges(); tick(); fixture.detectChanges();
    const element: HTMLElement = fixture.nativeElement;
    expect(element.textContent).toContain("We couldn't load the streamers");
    element.querySelector<HTMLButtonElement>('.empty-state button')!.click();
    fixture.detectChanges();
    expect(element.querySelectorAll('.streamer-row').length).toBe(1);
    expect(fixture.componentInstance.streamersLoadFailed).toBeFalse();
    expect(fixture.componentInstance.showingRecentStreamers).toBeFalse();
    tick(60000);
    expect(getAllStreamers.calls.count()).toBe(3);
    fixture.destroy();
  }));

  it('loads every streamer and refreshes live status', fakeAsync(() => {
    const streamers = Array.from({length: 15}, (_, i) => ({twitchId: i, displayName: `Streamer ${i}`, avatar: ''}));
    let live = true;
    const service = {
      getAllStreamers: jasmine.createSpy().and.callFake(() => of(streamers.map(streamer => ({
        ...streamer, isLive: streamer.twitchId === 14 && live
      })))),
      getRecentStreams: jasmine.createSpy()
    };
    TestBed.configureTestingModule({providers: [
      {provide: ChangeDetectorRef, useValue: {markForCheck: () => {}, detectChanges: () => {}}},
      {provide: AuthService, useValue: {isLoggedIn: () => false, getAccessTokenObservable: () => of(null)}},
      {provide: StreamerService, useValue: service}
    ]});
    const component = TestBed.runInInjectionContext(() => new HomeComponent());
    component.ngOnInit(); tick(0);
    expect(component.streamers.length).toBe(15);
    expect(component.liveStreamerIds.has(14)).toBeTrue();
    expect(component.liveStreamerIds.has(0)).toBeFalse();
    expect(service.getAllStreamers.calls.count()).toBe(1);
    live = false; tick(60000);
    expect(component.liveStreamerIds.has(14)).toBeFalse();
    expect(service.getAllStreamers.calls.count()).toBe(2);
    expect(service.getRecentStreams).not.toHaveBeenCalled();
    component.ngOnDestroy();
    tick(60000);
    expect(service.getAllStreamers.calls.count()).toBe(2);
  }));

  it('preserves live status on a refresh failure and retries next minute', fakeAsync(() => {
    const streamers = [{twitchId: 1, displayName: 'Example', avatar: '', isLive: true}];
    const getAllStreamers = jasmine.createSpy().and.returnValues(
      of(streamers), throwError(() => new Error('Temporary failure')),
      of([{...streamers[0], isLive: false}, {twitchId: 2, displayName: 'New', avatar: '', isLive: true}])
    );
    TestBed.configureTestingModule({providers: [
      {provide: ChangeDetectorRef, useValue: {markForCheck: () => {}, detectChanges: () => {}}},
      {provide: AuthService, useValue: {getAccessTokenObservable: () => of(null)}},
      {provide: StreamerService, useValue: {getAllStreamers}}
    ]});
    const component = TestBed.runInInjectionContext(() => new HomeComponent());
    component.ngOnInit();
    tick(60000);
    expect(component.streamers).toEqual(streamers);
    expect(component.liveStreamerIds.has(1)).toBeTrue();
    tick(60000);
    expect(component.liveStreamerIds.has(1)).toBeFalse();
    expect(component.liveStreamerIds.has(2)).toBeTrue();
    expect(component.streamers.length).toBe(2);
    expect(getAllStreamers.calls.count()).toBe(3);
    component.ngOnDestroy();
  }));

  it('does not overlap slow refreshes and cancels them on destroy', fakeAsync(() => {
    const refresh = new Subject<any[]>();
    const getAllStreamers = jasmine.createSpy().and.returnValues(of([]), refresh);
    TestBed.configureTestingModule({providers: [
      {provide: ChangeDetectorRef, useValue: {markForCheck: () => {}, detectChanges: () => {}}},
      {provide: AuthService, useValue: {getAccessTokenObservable: () => of(null)}},
      {provide: StreamerService, useValue: {getAllStreamers}}
    ]});
    const component = TestBed.runInInjectionContext(() => new HomeComponent());
    component.ngOnInit();
    tick(120000);
    expect(getAllStreamers.calls.count()).toBe(2);
    component.ngOnDestroy();
    expect(refresh.observed).toBeFalse();
  }));

  it('refreshes live status without keeping the application unstable', fakeAsync(() => {
    const updatedInZone: boolean[] = [];
    TestBed.configureTestingModule({providers: [
      {provide: ChangeDetectorRef, useValue: {markForCheck: () => updatedInZone.push(NgZone.isInAngularZone()), detectChanges: () => {}}},
      {provide: AuthService, useValue: {getAccessTokenObservable: () => of(null)}},
      {provide: StreamerService, useValue: {getAllStreamers: () => of([])}}
    ]});
    const zone = TestBed.inject(NgZone);
    const component = TestBed.runInInjectionContext(() => new HomeComponent());
    zone.run(() => component.ngOnInit());
    // Otherwise hydration records clicks on this page and replays them after the visitor has left it.
    expect(zone.hasPendingMacrotasks).toBeFalse();
    updatedInZone.length = 0;
    tick(60000);
    expect(updatedInZone).toEqual([true]);
    component.ngOnDestroy();
  }));

  it('shows recent streamers if the full directory API is not available', fakeAsync(() => {
    const streamers = [{twitchId: 1, displayName: 'Example', avatar: ''}];
    TestBed.configureTestingModule({providers: [
      {provide: ChangeDetectorRef, useValue: {markForCheck: () => {}, detectChanges: () => {}}},
      {provide: AuthService, useValue: {isLoggedIn: () => false, getAccessTokenObservable: () => of(null)}},
      {provide: StreamerService, useValue: {
        getAllStreamers: () => throwError(() => new Error('Endpoint unavailable')),
        getStreamers: () => of(streamers), getRecentStreams: () => of([])
      }}
    ]});
    const component = TestBed.runInInjectionContext(() => new HomeComponent());
    component.ngOnInit(); tick(0);
    expect(component.streamers).toEqual(streamers);
    expect(component.showingRecentStreamers).toBeTrue();
    expect(component.streamersLoadFailed).toBeFalse();
    expect(component.isLoadingStreamers).toBeFalse();
    component.ngOnDestroy();
  }));

});

describe('Home authentication after the first render', () => {
  // A signed-in streamer without recorded streams.
  const ownerSettings = {getPlaythroughs: () => of({playthroughs: [], availableGames: []}), getCollectionStatus: () => of(null)};
  const ownerStreamers = {
    getAllStreamers: () => of([]), getRecentStreams: () => of([]),
    getStreamerStatistics: () => of(null), getSocialLinksByTwitchId: () => of({socialLinks: []})
  };

  for (const token of ['stored-session', null]) {
    it(`shows only a placeholder until auth resolves to ${token ? 'profile' : 'login'}`, fakeAsync(() => {
      const tokens = new Subject<string | null>();
      TestBed.configureTestingModule({
        imports: [HomeComponent],
        providers: [
          provideRouter([]),
          {provide: AuthService, useValue: {
            getAccessTokenObservable: () => tokens.asObservable(),
            getUsernameFromToken: () => 'kination',
            getTwitchIdFromToken: () => '106010980'
          }},
          {provide: SettingsService, useValue: ownerSettings},
          {provide: StreamerService, useValue: ownerStreamers}
        ]
      });
      const fixture = TestBed.createComponent(HomeComponent);
      fixture.detectChanges();
      tick(0);
      fixture.detectChanges();
      const element: HTMLElement = fixture.nativeElement;
      expect(element.querySelectorAll('.auth-placeholder').length).toBe(1);
      expect(element.querySelectorAll('app-login-component').length).toBe(0);
      expect(element.querySelectorAll('a[href="/profile/106010980"]').length).toBe(0);
      tokens.next(token);
      fixture.detectChanges();
      expect(element.querySelectorAll('.auth-placeholder').length).toBe(0);
      expect(element.querySelectorAll('app-login-component').length).toBe(token ? 0 : 1);
      expect(element.querySelectorAll('a[href="/profile/106010980"]').length).toBe(token ? 1 : 0);
      fixture.destroy();
    }));
  }

  it('keeps the initial server view in the guest state without reading browser authentication', () => {
    const auth = {
      isLoggedIn: jasmine.createSpy().and.returnValue(true),
      getAccessTokenObservable: jasmine.createSpy().and.returnValue(of('stored-session')),
      getUsernameFromToken: () => 'kination',
      getTwitchIdFromToken: () => '106010980'
    };
    TestBed.configureTestingModule({providers: [
      {provide: PLATFORM_ID, useValue: 'server'},
      {provide: ChangeDetectorRef, useValue: {markForCheck: () => {}, detectChanges: () => {}}},
      {provide: AuthService, useValue: auth},
      {provide: StreamerService, useValue: {getAllStreamers: () => of([])}}
    ]});

    const component = TestBed.runInInjectionContext(() => new HomeComponent());
    component.ngOnInit();
    expect(component.isLoggedIn).toBeFalse();
    expect(component.authReady).toBeFalse();
    expect(auth.isLoggedIn).not.toHaveBeenCalled();
    expect(auth.getAccessTokenObservable).not.toHaveBeenCalled();
    component.ngOnDestroy();
  });

  it('replaces the sign-in prompt with a profile link for a stored session and restores them on logout', fakeAsync(() => {
    const tokens = new BehaviorSubject<string | null>('stored-session');
    TestBed.configureTestingModule({
      imports: [HomeComponent],
      providers: [
        provideRouter([]),
        {provide: AuthService, useValue: {
          getAccessTokenObservable: () => tokens.asObservable(),
          getUsernameFromToken: () => 'kination',
          getTwitchIdFromToken: () => '106010980'
        }},
        {provide: SettingsService, useValue: ownerSettings},
        {provide: StreamerService, useValue: ownerStreamers}
      ]
    });

    const fixture = TestBed.createComponent(HomeComponent);
    fixture.detectChanges();
    tick(0);
    fixture.detectChanges();

    const element: HTMLElement = fixture.nativeElement;
    expect(element.querySelectorAll('app-login-component').length).toBe(0);
    expect(element.querySelectorAll('h1').length).toBe(1);
    expect(element.querySelector('.example, .example-loading')).toBeNull();
    expect(element.querySelectorAll('a[href="/profile/106010980"]').length).toBe(1);

    expect(element.querySelector('.intro-actions .primary-button')?.textContent).toContain('Open my profile');

    tokens.next(null);
    fixture.detectChanges();
    expect(element.querySelectorAll('app-login-component').length).toBe(1);
    expect(element.querySelectorAll('a[href="/profile/106010980"]').length).toBe(0);
    expect(fixture.componentInstance.twitchId).toBe('');
    fixture.destroy();
  }));

  it('reports a paused search by outcome only, and live filter changes', fakeAsync(() => {
    const analytics = jasmine.createSpyObj<AnalyticsService>('AnalyticsService', ['trackEvent']);
    TestBed.configureTestingModule({
      imports: [HomeComponent],
      providers: [
        provideRouter([]),
        { provide: AuthService, useValue: { getAccessTokenObservable: () => of(null) } },
        { provide: StreamerService, useValue: { getAllStreamers: () => of([{ twitchId: 1, displayName: 'Alice', avatar: '', isLive: true }]) } },
        { provide: AnalyticsService, useValue: analytics }
      ]
    });
    const fixture = TestBed.createComponent(HomeComponent);
    fixture.detectChanges(); tick(); fixture.detectChanges();
    const home = fixture.componentInstance;
    home.searchChanged('al'); tick(500);
    home.searchChanged('alice'); tick(1499);
    expect(analytics.trackEvent).not.toHaveBeenCalled();
    tick(1);
    expect(analytics.trackEvent).toHaveBeenCalledOnceWith('streamer_search', { outcome: 'found' });
    home.searchChanged('alice '); tick(1500);
    expect(analytics.trackEvent).toHaveBeenCalledTimes(1);
    home.searchChanged('zed'); tick(1500);
    expect(analytics.trackEvent).toHaveBeenCalledWith('streamer_search', { outcome: 'empty' });
    expect(JSON.stringify(analytics.trackEvent.calls.allArgs())).not.toContain('zed');

    analytics.trackEvent.calls.reset();
    home.setLiveOnly(true); home.setLiveOnly(true); home.setLiveOnly(false);
    expect(analytics.trackEvent.calls.allArgs()).toEqual([
      ['streamer_filter_select', { filter: 'live' }], ['streamer_filter_select', { filter: 'all' }]
    ]);
    fixture.destroy();
  }));
});
