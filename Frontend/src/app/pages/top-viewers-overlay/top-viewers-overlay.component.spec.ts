import { ComponentFixture, ComponentFixtureAutoDetect, fakeAsync, flush, TestBed, tick } from '@angular/core/testing';
import { ActivatedRoute, convertToParamMap } from '@angular/router';
import { NEVER, Observable, of, switchMap, throwError, timer } from 'rxjs';
import { ViewerStats } from '../../models/viewer-stats.model';
import { HttpErrorResponse, provideHttpClient } from '@angular/common/http';
import { legacyOverlaySettings, Overlay, OverlayPeriod, OverlaySettings, OverlayTop } from '../../features/overlay/overlay.model';
import { OverlayService } from '../../features/overlay/overlay.service';
import { StreamerService } from '../../service/streamer.service';
import { TopViewersOverlayComponent } from './top-viewers-overlay.component';

const STORAGE_KEY = 'overlay_shown_123';
const CYCLE = 10 * 60 * 1000;

function viewer(name: string, experience: number): ViewerStats {
  return { id: name, viewerId: name, experience, viewer: { twitchUserId: name, displayName: name, login: name } } as ViewerStats;
}

// The tests never call detectChanges(): the overlay has to update the screen on its own, as in OBS.
describe('TopViewersOverlayComponent with a Twitch ID link', () => {
  let responses: Observable<ViewerStats[]>[];
  let getTopViewers: jasmine.Spy;
  let fixture: ComponentFixture<TopViewersOverlayComponent>;

  beforeEach(() => {
    localStorage.removeItem(STORAGE_KEY);
    responses = [];
    getTopViewers = jasmine.createSpy('getTopViewers').and.callFake(() => {
      const response = responses.shift() ?? NEVER;
      return timer(10).pipe(switchMap(() => response));
    });
    TestBed.configureTestingModule({
      imports: [TopViewersOverlayComponent],
      providers: [
        { provide: ComponentFixtureAutoDetect, useValue: true },
        provideHttpClient(),
        { provide: StreamerService, useValue: { getTopViewers } },
        { provide: ActivatedRoute, useValue: { snapshot: { paramMap: convertToParamMap({ twitchId: '123' }) } } }
      ]
    });
  });
  afterEach(() => localStorage.removeItem(STORAGE_KEY));

  /** A ranking shown one cycle ago, so the next one is due now. */
  function saveShown(...viewers: ViewerStats[]): void {
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ all: {
      shownAt: Date.now() - CYCLE, periodKey: 'all',
      viewers: viewers.map(item => ({ twitchUserId: item.viewerId, displayName: item.viewerId, experience: item.experience }))
    } }));
  }
  function open(): void {
    fixture = TestBed.createComponent(TopViewersOverlayComponent);
    tick(100);
  }
  function close(): void { fixture.destroy(); flush(); }
  function rowElements(): HTMLElement[] { return Array.from(fixture.nativeElement.querySelectorAll('.viewer-row')); }
  function nameOf(row: HTMLElement): string { return row.querySelector('.name')!.textContent!.trim(); }
  function rowOf(name: string): HTMLElement { return rowElements().find(row => nameOf(row) === name)!; }
  function names(): string[] {
    return rowElements()
      .sort((a, b) => Number(a.querySelector('.rank')!.textContent) - Number(b.querySelector('.rank')!.textContent))
      .map(nameOf);
  }
  function gainOf(name: string): string { return rowOf(name).querySelector('.gain')?.textContent?.trim() ?? ''; }
  function visible(): boolean { return !!fixture.nativeElement.querySelector('.leaderboard.visible'); }

  it('shows the card, hides it, and shows the new ranking with gains in the next cycle', fakeAsync(() => {
    responses = [of([viewer('A', 20), viewer('B', 10)]), of([viewer('B', 30.5), viewer('A', 20)])];
    open();
    expect(visible()).toBeTrue();
    expect(names()).toEqual(['A', 'B']);

    tick(12_000);
    expect(visible()).toBeFalse();
    expect(rowElements().length).toBe(0);

    tick(CYCLE - 12_000);
    expect(visible()).toBeTrue();
    expect(names()).toEqual(['A', 'B']);
    tick(5_100);
    expect(names()).toEqual(['B', 'A']);
    expect(gainOf('B')).toContain('20.5');
    tick(7_000);
    expect(visible()).toBeFalse();
    close();
  }));

  it('does not move row elements in the DOM, so every position change can be animated', fakeAsync(() => {
    saveShown(viewer('A', 30), viewer('B', 20), viewer('C', 10));
    responses = [of([viewer('C', 40), viewer('D', 35), viewer('A', 30)])];
    open();
    const [a, b, c] = rowElements();

    tick(5_100);
    expect(rowElements().slice(0, 3)).toEqual([a, b, c]);
    expect(b.classList).toContain('leaving');
    expect([rowOf('C'), rowOf('D'), rowOf('A')].map(row => row.style.transform))
      .toEqual(['translateY(0px)', 'translateY(58px)', 'translateY(116px)']);

    tick(800);
    expect(names()).toEqual(['C', 'D', 'A']);
    close();
  }));

  it('retries a failed request with growing delays instead of waiting for the next cycle', fakeAsync(() => {
    spyOn(console, 'error');
    const failure = throwError(() => new Error('offline'));
    responses = [failure, failure, of([viewer('A', 20)])];
    open();
    expect(getTopViewers).toHaveBeenCalledTimes(1);
    tick(5_000);
    expect(getTopViewers).toHaveBeenCalledTimes(2);
    tick(9_000);
    expect(getTopViewers).toHaveBeenCalledTimes(2);
    tick(1_100);
    expect(getTopViewers).toHaveBeenCalledTimes(3);
    expect(names()).toEqual(['A']);

    tick(CYCLE - 1_000);
    expect(getTopViewers).toHaveBeenCalledTimes(3);
    tick(1_000);
    expect(getTopViewers).toHaveBeenCalledTimes(4);
    close();
  }));

  it('retries a request that never answers', fakeAsync(() => {
    spyOn(console, 'error');
    responses = [NEVER, of([viewer('A', 20)])];
    open();
    tick(20_100);
    expect(names()).toEqual(['A']);
    close();
  }));

  it('counts gains from the previous display after the OBS source is reloaded', fakeAsync(() => {
    responses = [of([viewer('A', 20)]), of([viewer('A', 26)])];
    open();
    tick(6_000);
    close();

    // A reload must not bring the card back early.
    open();
    expect(getTopViewers).toHaveBeenCalledTimes(1);
    tick(CYCLE);
    expect(getTopViewers).toHaveBeenCalledTimes(2);
    expect(gainOf('A')).toContain('6');
    close();
  }));

  it('keeps the older ranking when the source is reloaded before the new one was shown', fakeAsync(() => {
    saveShown(viewer('A', 10));
    responses = [of([viewer('A', 15)]), of([viewer('A', 17)])];
    open();
    tick(1_000);
    close();

    open();
    tick(CYCLE + 5_000);
    expect(gainOf('A')).toContain('7');
    close();
  }));

  it('ignores a damaged saved ranking', fakeAsync(() => {
    localStorage.setItem(STORAGE_KEY, '{"all":{"shownAt":1,"viewers":[{"twitchUserId":1}]},"month":5}');
    responses = [of([viewer('A', 20)])];
    open();
    tick(5_100);
    expect(names()).toEqual(['A']);
    expect(gainOf('A')).toBe('');
    close();
  }));
});

describe('TopViewersOverlayComponent with a token link', () => {
  const TOKEN = 'abcdefghijklmnopqrstuvwxyz_-0123';
  const KEY = 'overlay_shown_abcdefghijkl';
  const MINUTE = 60_000;
  let overlay: Overlay;
  let revoked: boolean;
  let tops: Record<OverlayPeriod, OverlayTop>;
  let requested: { period: OverlayPeriod; at: number }[];
  let startedAt: number;
  let fixture: ComponentFixture<TopViewersOverlayComponent>;

  const top = (periodKey: string, ...experience: number[]): OverlayTop =>
    ({ periodKey, viewers: experience.map((value, index) => ({ twitchUserId: 'v' + index, displayName: 'V' + index, experience: value })) });
  const configure = (change: Partial<OverlaySettings>) => { overlay = { ...overlay, settings: { ...overlay.settings, ...change } }; };
  const every = (intervalMinutes: number, enabled = true) => ({ enabled, intervalMinutes });

  beforeEach(() => {
    localStorage.removeItem(KEY);
    revoked = false;
    requested = [];
    overlay = { isLive: true, settings: { ...legacyOverlaySettings('en'), stream: every(10), month: every(20), all: every(30), durationSeconds: 15 } };
    tops = { stream: top('s1', 3, 2, 1), month: top('2026-12', 30, 20, 10), all: top('all', 300, 200, 100) };
    TestBed.configureTestingModule({
      imports: [TopViewersOverlayComponent],
      providers: [
        { provide: ComponentFixtureAutoDetect, useValue: true },
        { provide: OverlayService, useValue: {
          getOverlay: () => timer(10).pipe(switchMap(() => revoked ? throwError(() => new HttpErrorResponse({ status: 404, url: '/overlay/' + TOKEN })) : of(overlay))),
          getTop: (_: string, period: OverlayPeriod) => {
            requested.push({ period, at: Date.now() - startedAt });
            return timer(10).pipe(switchMap(() => of(tops[period])));
          }
        } },
        { provide: ActivatedRoute, useValue: { snapshot: { paramMap: convertToParamMap({ token: TOKEN }) } } }
      ]
    });
  });
  afterEach(() => localStorage.removeItem(KEY));

  function open(): void {
    startedAt = Date.now();
    fixture = TestBed.createComponent(TopViewersOverlayComponent);
    tick(100);
  }
  function close(): void { fixture.destroy(); flush(); }
  const element = (selector: string): HTMLElement | null => fixture.nativeElement.querySelector(selector);
  const visible = () => !!element('.leaderboard.visible');
  const minutes = () => requested.map(({ period, at }) => [period, Math.round(at / MINUTE * 4) / 4]);

  it('shows the tops one after another, each at its own interval', fakeAsync(() => {
    open();
    expect(visible()).toBeTrue();
    expect(element('.eyebrow')!.textContent).toBe('TOP OF THIS STREAM');
    tick(MINUTE / 2);
    expect(fixture.componentInstance.status()).toEqual(jasmine.objectContaining({ state: 'waiting', next: jasmine.objectContaining({ period: 'month' }) }));
    tick(21 * MINUTE);
    expect(minutes()).toEqual([['stream', 0], ['month', 1.25], ['all', 2.5], ['stream', 10], ['stream', 20], ['month', 21.25]]);
    close();
  }));

  it('stays silent offline and starts with the stream', fakeAsync(() => {
    overlay = { ...overlay, isLive: false };
    open();
    tick(10 * MINUTE);
    expect(requested).toEqual([]);
    expect(element('.leaderboard')).toBeNull();
    expect(fixture.componentInstance.status().state).toBe('offline');
    overlay = { ...overlay, isLive: true };
    tick(1.1 * MINUTE);
    expect(requested.length).toBe(1);
    close();
  }));

  it('waits for three viewers in the top of the stream without holding up the others', fakeAsync(() => {
    tops.stream = top('s1', 3, 2);
    configure({ all: every(30, false) });
    open();
    tick(500);
    expect(minutes()).toEqual([['stream', 0], ['month', 0]]);
    expect(fixture.componentInstance.status().state).toBe('showing');
    tops.stream = top('s1', 3, 2, 1);
    tick(1.5 * MINUTE);
    expect(requested.length).toBe(3);
    expect(element('.eyebrow')!.textContent).toBe('TOP OF THIS STREAM');
    close();
  }));

  it('applies saved settings to the next card and leaves the visible one alone', fakeAsync(() => {
    configure({ stream: every(1), month: every(20, false), all: every(20, false), durationSeconds: 30 });
    open();
    tick(MINUTE - 200);
    configure({ stream: every(1), style: 'compact', rows: 3, language: 'ru', accent: '#ff0000' });
    // The second card appears at the same moment as the settings are read; the third one uses them.
    tick(2 * MINUTE + 5_000);
    expect(element('.leaderboard')!.classList).toContain('compact');
    expect(element('h1')!.textContent).toBe('Топ-3 зрителей');
    expect(element('.leaderboard')!.style.getPropertyValue('--overlay-accent')).toBe('#ff0000');
    close();
  }));

  it('does not compare different streams and months, but keeps the all-time base', fakeAsync(() => {
    const shownAt = Date.now() - 60 * MINUTE;
    localStorage.setItem(KEY, JSON.stringify({ stream: { shownAt, ...top('s0', 1, 1, 1) }, month: { shownAt, ...top('2026-12', 25, 20, 10) } }));
    configure({ all: every(30, false) });
    open();
    tick(6_000);
    expect(element('.gain')).toBeNull();
    tick(75_000);
    expect(element('.eyebrow')!.textContent).toBe('TOP OF THE MONTH');
    expect(element('.gain')!.textContent).toBe('+5 XP');
    close();
  }));

  it('does not repeat a card after a reload of the source, and survives a clock set back', fakeAsync(() => {
    configure({ month: every(20, false), all: every(30, false) });
    open();
    tick(MINUTE);
    close();
    open();
    tick(8 * MINUTE);
    expect(requested.length).toBe(1);
    close();

    localStorage.setItem(KEY, JSON.stringify({ stream: { shownAt: Date.now() + 1e9 } }));
    open();
    expect(requested.length).toBe(2);
    close();
  }));

  it('stops for good when the link is revoked and never logs the token', fakeAsync(() => {
    const log = spyOn(console, 'error');
    open();
    revoked = true;
    tick(MINUTE + 1_000);
    const shown = requested.length;
    tick(60 * MINUTE);
    expect(requested.length).toBe(shown);
    expect(visible()).toBeFalse();
    expect(log).toHaveBeenCalled();
    expect(JSON.stringify(log.calls.allArgs())).not.toContain(TOKEN);
    close();
  }));
});
