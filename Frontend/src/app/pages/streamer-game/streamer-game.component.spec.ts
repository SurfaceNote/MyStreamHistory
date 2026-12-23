import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, Router, convertToParamMap, provideRouter } from '@angular/router';
import { of, throwError } from 'rxjs';
import { ResponseStatusService } from '../../core/api/response-status.service';
import { StreamerGame } from '../../models/game.model';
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
    streams: Array.from({ length: streams }, (_, i) => ({ id: 'stream-' + i, startedAt: '2026-02-20T10:15:00Z', endedAt: null, isLive: i === 0, minutes: 95 }))
  });
  let requests: string[][];
  let navigations: string[];
  let seo: SeoData[];
  let failures: unknown[];

  function create(gameId: string, response: () => any, twitchId = '77') {
    requests = []; navigations = []; seo = []; failures = [];
    TestBed.configureTestingModule({
      imports: [StreamerGameComponent],
      providers: [
        provideRouter([]),
        { provide: ActivatedRoute, useValue: { paramMap: of(convertToParamMap({ twitchId, gameId })) } },
        { provide: GameService, useValue: { getStreamerGame: (...ids: string[]) => { requests.push(ids); return response(); } } },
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
    expect([...element.querySelectorAll('li a')].map(link => link.getAttribute('href'))).toEqual(['/stream/stream-0', '/stream/stream-1']);
    expect(element.querySelector('.minutes')!.textContent).toContain('1h 35m');
    expect(element.querySelectorAll('.live').length).toBe(1);
    expect(element.querySelector('.all')!.getAttribute('href')).toBe('/game/22197-dirt-2');
    expect(seo.at(-1)!.noIndex).toBeTrue();
  });

  it('shows long histories in parts and fixes an outdated URL', () => {
    const fixture = create('22197', () => of(game(35)));

    expect(navigations).toEqual(['/profile/77/game/22197-dirt-2']);
    expect(fixture.nativeElement.querySelectorAll('li').length).toBe(30);
    fixture.nativeElement.querySelector('button').click();
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelectorAll('li').length).toBe(35);
    expect(fixture.nativeElement.querySelector('button')).toBeNull();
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
