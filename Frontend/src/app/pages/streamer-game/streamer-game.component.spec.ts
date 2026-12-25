import { TestBed } from '@angular/core/testing';
import { Location } from '@angular/common';
import { ActivatedRoute, Router, convertToParamMap, provideRouter } from '@angular/router';
import { of, throwError } from 'rxjs';
import { ResponseStatusService } from '../../core/api/response-status.service';
import { PlaythroughAudience, StreamerGame, StreamerGameHistory, StreamerGamePlaythrough } from '../../models/game.model';
import { AnalyticsService } from '../../service/analytics.service';
import { GameService } from '../../service/game.service';
import { SeoData, SeoService } from '../../service/seo.service';
import { StreamerGameComponent } from './streamer-game.component';

describe('Streamer game page', () => {
  const game = (streams = 2): StreamerGame => ({
    summary: {
      twitchId: '22197', name: 'DiRT 2', boxArtUrl: 'https://box/{width}x{height}.jpg', igdbId: '1', isGame: true, totalHours: 90,
      hoursLast30Days: 0, streamsCount: 15, channelsCount: 3, languages: ['ru'], liveCount: 1, completedCount: 1,
      firstStreamedAt: '2026-02-07T00:00:00Z', lastStreamedAt: '2026-02-20T00:00:00Z'
    },
    streamer: {
      twitchUserId: 77, streamerLogin: 'kination', streamerDisplayName: 'kination', streamerAvatarUrl: null, language: 'ru', hours: 8.1,
      streamsCount: streams, firstStreamedAt: '2026-02-07T10:00:00Z', lastStreamedAt: '2026-02-20T10:00:00Z', isLiveWithGame: false,
      playthrough: { status: 'Completed', title: 'Run', streamsCount: 4 }
    },
    streams: Array.from({ length: streams }, (_, i) => ({ id: 'stream-' + i, startedAt: '2026-02-20T10:15:00Z', endedAt: null, isLive: i === 0, minutes: 95 })),
    history: {
      minutes: 95 * streams,
      streams: Array.from({ length: streams }, (_, i) => ({ id: 'stream-' + i, startedAt: '2026-02-20T10:15:00Z', isLive: i === 0, minutes: 95, totalMinutes: 95 * (i + 1), daysSincePrevious: 0 }))
    }
  });
  let requests: string[][];
  let navigations: string[];
  let seo: SeoData[];
  let failures: unknown[];
  let viewerRequests: unknown[][];
  let nextViewers: () => any;

  function create(gameId: string, response: () => any, twitchId = '77', query: Record<string, string> = {}) {
    viewerRequests = []; requests = []; navigations = []; seo = []; failures = [];
    TestBed.configureTestingModule({
      imports: [StreamerGameComponent],
      providers: [
        provideRouter([]),
        { provide: ActivatedRoute, useValue: { paramMap: of(convertToParamMap({ twitchId, gameId })), queryParamMap: of(convertToParamMap(query)) } },
        { provide: GameService, useValue: { getStreamerGame: (...ids: string[]) => { requests.push(ids); return response(); }, getStreamerGameViewers: (...args: unknown[]) => { viewerRequests.push(args); return nextViewers(); } } },
        { provide: SeoService, useValue: { update: (data: SeoData) => seo.push(data) } },
        { provide: ResponseStatusService, useValue: { reset: () => {}, fail: (error: unknown) => failures.push(error) } },
        { provide: AnalyticsService, useValue: { trackEvent: () => {} } }
      ]
    });
    spyOn(TestBed.inject(Router), 'navigateByUrl').and.callFake((url: any) => { navigations.push(String(url)); return Promise.resolve(true); });
    const fixture = TestBed.createComponent(StreamerGameComponent);
    fixture.detectChanges();
    return fixture;
  }

  it('lists the streams of this streamer with the time spent on the game', () => {
    const element: HTMLElement = create('22197-dirt-2', () => of(game())).nativeElement;

    expect(requests).toEqual([['77', '22197']]);
    expect(navigations).toEqual([]);
    expect(element.querySelector('h1')!.textContent).toBe('DiRT 2');
    expect(element.querySelector('.channel')!.textContent).toContain('kination');
    expect([...element.querySelectorAll('.step a')].map(link => link.getAttribute('href'))).toEqual(['/stream/stream-0', '/stream/stream-1']);
    expect(element.querySelector('.spent')!.textContent).toContain('1h 35m');
    expect(element.querySelectorAll('.live').length).toBe(1);
    expect(element.querySelector('.all')!.getAttribute('href')).toBe('/game/22197-dirt-2');
    expect(seo.at(-1)!.noIndex).toBeTrue();
  });

  it('shows long histories in parts and fixes an outdated URL', () => {
    const fixture = create('22197', () => of(game(35)));

    expect(navigations).toEqual(['/profile/77/game/22197-dirt-2']);
    expect(fixture.nativeElement.querySelectorAll('li').length).toBe(20);
    fixture.nativeElement.querySelector('.more-streams').click();
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelectorAll('li').length).toBe(35);
    expect(fixture.nativeElement.querySelector('.more-streams')).toBeNull();
  });

  const viewer = (id: number) => ({ twitchUserId: String(id), displayName: 'viewer' + id, profileImageUrl: null, minutes: 125, streamsCount: 2, level: null });
  const run = (id: string, over: Partial<StreamerGamePlaythrough> = {}): StreamerGamePlaythrough => ({
    id, runNumber: 1, status: 'Completed', minutes: 180,
    streams: [
      { id: id + '-a', startedAt: '2026-02-07T10:00:00Z', isLive: false, minutes: 60, totalMinutes: 60, daysSincePrevious: 0 },
      { id: id + '-b', startedAt: '2026-02-20T10:00:00Z', isLive: false, minutes: 120, totalMinutes: 180, daysSincePrevious: 12 }
    ],
    audience: { recordedStreamsCount: 2, viewersCount: 5, viewers: [viewer(1), viewer(2)] },
    ...over
  });
  const withRuns = (...playthroughs: StreamerGamePlaythrough[]): StreamerGame => ({ ...game(), playthroughs, history: null });
  const text = (element: Element | null) => element!.textContent!.replace(/\s+/g, ' ').trim();

  it('tells the story of a playthrough from the first stream to the finale', () => {
    const data = withRuns(run('p1'));
    const element: HTMLElement = create('22197-dirt-2', () => of(data)).nativeElement;

    expect([...element.querySelectorAll('.step a')].map(link => link.getAttribute('href'))).toEqual(['/stream/p1-a', '/stream/p1-b']);
    expect(text(element.querySelector('.break'))).toBe('A break of 12 days');
    expect(element.querySelectorAll('.step.finale').length).toBe(1);
    expect(text(element.querySelector('.step.finale .total'))).toContain('3h 0m');
    expect(text(element.querySelector('.history-head p'))).toContain('2 streams');
    // One playthrough with nothing outside it needs no tabs.
    expect(element.querySelector('.runs')).toBeNull();
    expect(seo.at(-1)!.description).toContain('Completed · 2 streams · 3h 0m');
  });

  it('shows who was in chat', () => {
    const element: HTMLElement = create('22197-dirt-2', () => of(withRuns(run('p1')))).nativeElement;

    expect([...element.querySelectorAll('.top a')].map(link => link.getAttribute('href'))).toEqual(['/profile/77/viewer/1', '/profile/77/viewer/2']);
    expect(text(element.querySelector('.attendance'))).toContain('2h 5m in chat');
    expect(element.textContent).not.toContain('At the finale');
    expect(text(element.querySelector('.people .note'))).not.toContain('of the 2 streams');
  });

  it('says honestly when chat data is partial, missing or failed to load', () => {
    const note = (audience: StreamerGamePlaythrough['audience']) => {
      TestBed.resetTestingModule();
      return text(create('22197-dirt-2', () => of(withRuns(run('p1', { audience })))).nativeElement.querySelector('.people .note'));
    };
    const audience = run('p1').audience!;
    expect(note({ ...audience, recordedStreamsCount: 1 })).toContain('1 of the 2 streams');
    expect(note({ ...audience, recordedStreamsCount: 0, viewersCount: 0, viewers: [] })).toContain('were not recorded');
    expect(note({ ...audience, viewersCount: 0, viewers: [] })).toContain('Nobody but the streamer');
    expect(note(null)).toContain('could not be loaded');
  });

  it('opens the latest playthrough, or the one from the link, and switches in place', () => {
    const older = run('old');
    const newer = run('new', { runNumber: 2, status: 'Playing', streams: [{ id: 'new-a', startedAt: '2026-11-01T10:00:00Z', isLive: false, minutes: 30, totalMinutes: 30, daysSincePrevious: 0 }] });
    const fixture = create('22197-dirt-2', () => of(withRuns(older, newer)));
    const element: HTMLElement = fixture.nativeElement;
    const location = spyOn(TestBed.inject(Location), 'replaceState');
    const links = () => [...element.querySelectorAll<HTMLAnchorElement>('.runs a')];

    expect(links().map(link => link.getAttribute('aria-current'))).toEqual([null, 'true']);
    expect(element.querySelector('.step.finale')).toBeNull();
    links()[0].click();
    fixture.detectChanges();
    expect(links().map(link => link.getAttribute('aria-current'))).toEqual(['true', null]);
    expect(element.querySelectorAll('.step').length).toBe(2);
    expect(location).toHaveBeenCalledOnceWith('/profile/77/game/22197-dirt-2?playthrough=old');

    TestBed.resetTestingModule();
    const linked = create('22197', () => of(withRuns(older, newer)), '77', { playthrough: 'old' });
    expect(linked.nativeElement.querySelector('.step.finale')).not.toBeNull();
    expect(navigations).toEqual(['/profile/77/game/22197-dirt-2?playthrough=old']);

    TestBed.resetTestingModule();
    const unknown = create('22197-dirt-2', () => of(withRuns(older, newer)), '77', { playthrough: 'deleted' });
    expect(unknown.nativeElement.querySelector('.runs [aria-current]').textContent).toContain('#2');
  });

  it('shows twenty streams of a long playthrough and then the rest', () => {
    const streams = Array.from({ length: 25 }, (_, i) => ({ id: 's' + i, startedAt: '2026-02-07T10:00:00Z', isLive: false, minutes: 10, totalMinutes: 10 * (i + 1), daysSincePrevious: 0 }));
    const fixture = create('22197-dirt-2', () => of(withRuns(run('p1', { streams }))));
    const numbers = () => [...fixture.nativeElement.querySelectorAll('.step .number')].map((item: any) => item.textContent);

    expect([numbers()[0], numbers().at(-1)]).toEqual(['1', '20']);
    expect(fixture.nativeElement.querySelector('.finale')).toBeNull();
    fixture.nativeElement.querySelector('.more-streams').click();
    fixture.detectChanges();
    expect(numbers().at(-1)).toBe('25');
    expect(fixture.nativeElement.querySelector('.finale')).not.toBeNull();
    expect(fixture.nativeElement.querySelector('.more-streams')).toBeNull();
  });

  it('loads the next viewers, skips repeats and lets a failed page be retried', () => {
    const fixture = create('22197-dirt-2', () => of(withRuns(run('p1'))));
    const element: HTMLElement = fixture.nativeElement;
    const names = () => [...element.querySelectorAll('.top .name')].map(text);
    const more = () => { element.querySelector<HTMLButtonElement>('.more-viewers')!.click(); fixture.detectChanges(); };
    const page = (...ids: number[]): PlaythroughAudience => ({ recordedStreamsCount: 2, viewersCount: 5, viewers: ids.map(viewer) });

    nextViewers = () => throwError(() => ({ status: 500 }));
    more();
    expect(element.querySelector('.people [role=alert]')).not.toBeNull();
    nextViewers = () => of(page(2, 3));
    more();
    expect(names()).toEqual(['viewer1', 'viewer2', 'viewer3']);
    expect(element.querySelector('.people [role=alert]')).toBeNull();
    nextViewers = () => of(page(4));
    more();
    expect(viewerRequests).toEqual([['77', '22197', 'p1', 2], ['77', '22197', 'p1', 2], ['77', '22197', 'p1', 4]]);
    expect(names().length).toBe(4);
    expect(element.querySelector('.more-viewers')).toBeNull();
  });

  it('shows the same history for a game without playthroughs', () => {
    const { minutes, streams, audience } = run('all');
    const history: StreamerGameHistory = { minutes, streams, audience };
    const data = { ...game(0), playthroughs: [], history };
    data.streams = streams.map(stream => ({ ...stream, endedAt: null }));
    data.streamer.playthrough = null;
    const fixture = create('22197-dirt-2', () => of(data));
    const element: HTMLElement = fixture.nativeElement;

    expect(text(element.querySelector('#history-title'))).toBe('Stream history');
    expect(element.querySelectorAll('.step').length).toBe(2);
    expect(element.querySelector('.break')).not.toBeNull();
    expect(element.querySelector('.finale, .game-status, .runs')).toBeNull();
    expect(element.querySelectorAll('.top li').length).toBe(2);
    expect(seo.at(-1)!.description).toMatch(/^2 streams · 3h 0m\. /);
    nextViewers = () => of({ ...audience, viewers: [viewer(3), viewer(4), viewer(5)] });
    element.querySelector<HTMLButtonElement>('.more-viewers')!.click();
    expect(viewerRequests).toEqual([['77', '22197', null, 2]]);
  });

  it('keeps streams outside playthroughs in their own tab', () => {
    const { minutes, streams, audience } = run('outside');
    const data = (): StreamerGame => ({ ...withRuns(run('p1')), history: { minutes, streams, audience: { ...audience!, viewers: [...audience!.viewers] } } });
    const fixture = create('22197-dirt-2', () => of(data()));
    const element: HTMLElement = fixture.nativeElement;
    const location = spyOn(TestBed.inject(Location), 'replaceState');
    const tabs = () => [...element.querySelectorAll<HTMLAnchorElement>('.runs a')];

    expect(tabs().map(text)).toEqual(['Playthrough #1Completed', 'Outside playthroughs2 streams']);
    expect(tabs().map(tab => tab.getAttribute('aria-current'))).toEqual(['true', null]);
    tabs()[1].click();
    fixture.detectChanges();
    expect(location).toHaveBeenCalledOnceWith('/profile/77/game/22197-dirt-2?playthrough=none');
    expect(tabs().map(tab => tab.getAttribute('aria-current'))).toEqual([null, 'true']);
    expect(text(element.querySelector('#history-title'))).toBe('Streams outside playthroughs');
    expect([...element.querySelectorAll('.step a')].map(link => link.getAttribute('href'))).toEqual(['/stream/outside-a', '/stream/outside-b']);
    // The gap may be filled by the playthrough, and there is no finale here.
    expect(element.querySelector('.break, .finale, .game-status')).toBeNull();
    nextViewers = () => of({ ...audience!, viewers: [viewer(3)] });
    element.querySelector<HTMLButtonElement>('.more-viewers')!.click();
    expect(viewerRequests).toEqual([['77', '22197', null, 2]]);

    TestBed.resetTestingModule();
    const linked = create('22197', () => of(data()), '77', { playthrough: 'none' });
    expect(text(linked.nativeElement.querySelector('.runs [aria-current]'))).toContain('Outside');
    expect(navigations).toEqual(['/profile/77/game/22197-dirt-2?playthrough=none']);
  });

  it('copies a link to the playthrough and reports a refusal', async () => {
    const fixture = create('22197-dirt-2', () => of(withRuns(run('p1'), run('p2', { runNumber: 2 }))), '77', { playthrough: 'p1' });
    spyOn(window, 'matchMedia').and.returnValue({ matches: false } as MediaQueryList);
    const write = spyOn(navigator.clipboard, 'writeText').and.resolveTo();
    await fixture.componentInstance.share();
    expect(write).toHaveBeenCalledOnceWith(location.origin + '/profile/77/game/22197-dirt-2?playthrough=p1');
    expect(fixture.componentInstance.shareState).toBe('copied');
    write.and.rejectWith(new Error('denied'));
    await fixture.componentInstance.share();
    expect(fixture.componentInstance.shareState).toBe('failed');
    fixture.destroy();
  });

  it('tells an unknown game from a failure and leads back to the profile', () => {
    let element: HTMLElement = create('hades', () => of(game())).nativeElement;
    expect(requests).toEqual([]);
    expect(failures).toEqual([{ status: 404 }]);
    expect(element.textContent).toContain('no recorded streams with this game');
    expect(element.querySelector('.state a')!.getAttribute('href')).toBe('/profile/77');

    TestBed.resetTestingModule();
    element = create('22197-dirt-2', () => throwError(() => ({ status: 502 }))).nativeElement;
    expect(element.textContent).not.toContain('no recorded streams with this game');
    expect(failures).toEqual([{ status: 502 }]);
  });
});
