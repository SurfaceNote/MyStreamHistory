import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { of, throwError } from 'rxjs';
import { OwnerIntroComponent } from './owner-intro.component';
import { AuthService } from '../../../auth/auth.service';
import { AnalyticsService } from '../../../service/analytics.service';
import { SettingsService } from '../../../service/settings.service';
import { StreamerService } from '../../../service/streamer.service';

const ago = (days: number, minutes = 0) => new Date(Date.now() - days * 86_400_000 + minutes * 60_000).toISOString();

describe('Home intro of a signed-in streamer', () => {
  const stream = (id: string, days: number, minutes: number, extra = {}) => ({
    id, twitchUserId: 7, streamerLogin: 'k', streamerDisplayName: 'K', startedAt: ago(days), endedAt: ago(days, minutes), isLive: false,
    categories: [{ twitchId: '509658', name: 'Just Chatting', boxArtUrl: '' }, { twitchId: '10', name: 'Subnautica', boxArtUrl: '', igdbId: '1' }, { twitchId: '11', name: 'Hades', boxArtUrl: '', igdbId: '2' }],
    ...extra
  });
  const viewer = (id: string, missedStreams?: number) => ({ twitchUserId: id, displayName: 'viewer' + id, login: id, profileImageUrl: null, minutesWatched: 1, chatPoints: 1, missedStreams });
  const recap = {
    isLive: false, viewerDataAvailable: true, durationMinutes: 180, averageDurationMinutes: 120, peakViewers: 50, averageViewers: 30,
    chatAccounts: 12, averageChatAccounts: 8, newCount: 3, returningCount: 1, newViewers: [viewer('1'), viewer('2'), viewer('3')], returningViewers: [viewer('4', 5)],
    playthroughs: [{ playthroughId: 'p1', gameName: 'Subnautica', boxArtUrl: '', status: 'Playing', streamNumber: 4, streamsCount: 4 }]
  };
  const played = (id: string, lastDays: number, status = 'Playing') => ({
    playthroughId: id, status, gameName: 'Game ' + id, boxArtUrl: '', twitchCategoryTwitchId: '10', totalHours: 12.4, streamsCount: 4, lastStreamStartedAt: ago(lastDays)
  });
  const own = (id: string, updatedDays: number) => ({
    id, twitchCategoryId: 'c' + id, title: 'T', status: 'Playing', autoAddNewStreams: true, updatedAt: ago(updatedDays), streamCategories: [{ streamCategoryId: 's' + id }]
  });
  const statistics = (playthroughs: any[], monthStreams = 4) => ({
    totalStreamsCount: 26, totalUniqueGamesCount: 5, totalStreamedHours: 61.8, playthroughs,
    categories: [{ twitchId: '509658', name: 'Just Chatting', totalHours: 90 }, { twitchId: '10', name: 'Subnautica', igdbId: '1', totalHours: 20, boxArtUrl: '' }],
    dashboard: { totalStreamsCount: monthStreams, totalUniqueGamesCount: 2, totalStreamedHours: 43.2 }
  });
  const suggestion = { twitchCategoryId: 'n', name: 'Atomic Heart', boxArtUrl: '', streamCategories: [], streamsCount: 2, suggested: true };

  let streamers: any;
  let settings: any;

  beforeEach(() => {
    streamers = {
      getRecentStreams: () => of([stream('s1', 1, 180)]), getStreamRecap: jasmine.createSpy().and.returnValue(of(recap)),
      getStreamerStatistics: jasmine.createSpy().and.returnValue(of(statistics([]))), getSocialLinksByTwitchId: () => of({ socialLinks: [{}] })
    };
    settings = {
      getPlaythroughs: () => of({ playthroughs: [], availableGames: [] }), getCollectionStatus: () => of({ lastOverlaySeenAt: null }),
      savePlaythrough: jasmine.createSpy().and.returnValue(of({})), skipSuggestion: () => of(undefined)
    };
    TestBed.configureTestingModule({ providers: [
      provideRouter([]),
      { provide: AuthService, useValue: { getUsernameFromToken: () => 'kination' } },
      { provide: AnalyticsService, useValue: { trackEvent: () => {} } },
      { provide: StreamerService, useFactory: () => streamers },
      { provide: SettingsService, useFactory: () => settings }
    ] });
  });

  function create() {
    const fixture = TestBed.createComponent(OwnerIntroComponent);
    fixture.componentRef.setInput('twitchId', '7');
    fixture.componentRef.setInput('exampleId', 9);
    fixture.detectChanges();
    const element: HTMLElement = fixture.nativeElement;
    return { fixture, element, text: (selector: string) => element.querySelector(selector)?.textContent?.replace(/[ \n]+/g, ' ').trim() ?? null };
  }

  it('sums up the last real stream and links to its recap', () => {
    streamers.getRecentStreams = () => of([stream('test', 0.1, 5), stream('s1', 1, 180)]);
    const { element, text } = create();
    expect(streamers.getStreamRecap).toHaveBeenCalledOnceWith('s1');
    expect(text('h1')).toBe('Welcome back,kination');
    expect(text('.last-copy strong')).toBe('Subnautica');
    expect(text('.last-copy > span')).toBe('Stream 4 of the playthrough · +1\u00a0game');
    expect(text('.last dl')).toContain('3h 0m');
    expect(text('.last dl')).toContain('1h 0m longer than usual');
    expect(text('.last dl')).toContain('4 more than usual');
    const crowds = element.querySelectorAll('.crowd');
    expect(crowds[0].textContent).toContain('viewer1, viewer2 and 1 more');
    expect(crowds[0].getAttribute('href')).toBe('/stream/s1');
    expect(crowds[1].textContent).toContain('after 5 missed streams');
    expect(crowds[1].getAttribute('href')).toBe('/profile/7/viewer/4');
    expect(element.querySelector('.intro-actions .primary-button')!.getAttribute('href')).toBe('/stream/s1');
  });

  it('says that the streamer is live and does not compare an unfinished stream', () => {
    streamers.getRecentStreams = () => of([stream('s1', 0.05, 5, { isLive: true, endedAt: undefined })]);
    streamers.getStreamRecap.and.returnValue(of({ ...recap, isLive: true }));
    const { text } = create();
    expect(text('.live')).toBe('You’re live');
    expect(text('.last dl')).not.toContain('usual');
  });

  it('keeps the stream card when the recap and the panel fail', () => {
    spyOn(console, 'error');
    streamers.getStreamRecap.and.returnValue(throwError(() => new Error('x')));
    streamers.getStreamerStatistics.and.returnValue(throwError(() => new Error('x')));
    settings.getPlaythroughs = () => throwError(() => new Error('x'));
    const { element, text } = create();
    expect(text('.last-copy strong')).toBe('Subnautica');
    expect(element.querySelector('.people')).toBeNull();
    expect(element.querySelector('.panel')).toBeNull();
  });

  it('shows all-time totals without reproach after a month off the air', () => {
    streamers.getRecentStreams = () => of([stream('old', 40, 180)]);
    streamers.getStreamerStatistics.and.returnValue(of(statistics([], 0)));
    const { element, text } = create();
    expect(streamers.getStreamRecap).not.toHaveBeenCalled();
    expect(text('.totals')).toMatch(/^61 hours live ?26 streams ?5 games$/);
    expect(element.querySelector('.period')).toBeNull();
    expect(text('.panel h2')).toBe('Most streamed');
    expect(text('.panel')).not.toContain('Just Chatting');
  });

  it('guides a newcomer: what is done, what is next and an example', () => {
    streamers.getRecentStreams = () => of([]);
    const { element, text } = create();
    expect(text('h1')).toContain('Channel connected');
    expect(Array.from(element.querySelectorAll('.steps li')).map((step) => step.classList.contains('done'))).toEqual([true, false, false]);
    expect(Array.from(element.querySelectorAll('.steps a')).map((link) => link.getAttribute('href'))).toEqual(['/settings?section=overlay']);
    expect(element.querySelector('.secondary-button')!.getAttribute('href')).toBe('/profile/9');
  });

  it('does not take a loading error for a new channel', () => {
    spyOn(console, 'error');
    streamers.getRecentStreams = () => throwError(() => new Error('x'));
    const { element, text } = create();
    expect(text('h1')).toContain('Welcome back');
    expect(element.querySelector('.steps')).toBeNull();
    expect(element.querySelector('.primary-button')!.getAttribute('href')).toBe('/profile/7');
  });

  it('asks only about games neither streamed nor confirmed for a month, and saves the answer', () => {
    streamers.getStreamerStatistics.and.returnValue(of(statistics([played('old', 50), played('confirmed', 50), played('done', 50, 'Completed')])));
    settings.getPlaythroughs = () => of({ playthroughs: [own('old', 45), own('confirmed', 3), own('done', 45)], availableGames: [] });
    const { element, fixture, text } = create();
    expect(Array.from(element.querySelectorAll('.playing strong')).map((node) => node.textContent)).toEqual(['Game confirmed']);
    expect(Array.from(element.querySelectorAll('.ask strong')).map((node) => node.textContent)).toEqual(['Game old']);
    element.querySelector<HTMLElement>('.ask-actions button')!.click();
    fixture.detectChanges();
    expect(settings.savePlaythrough).toHaveBeenCalledOnceWith(
      { id: 'old', twitchCategoryId: 'cold', title: 'T', status: 'Completed', autoAddNewStreams: true, streamCategoryIds: ['sold'] });
    expect(text('.answered')).toContain('Finished');
    element.querySelector<HTMLElement>('.undo')!.click();
    fixture.detectChanges();
    expect(settings.savePlaythrough.calls.mostRecent().args[0].status).toBe('Playing');
    expect(element.querySelectorAll('.ask-actions button').length).toBe(3);
  });

  it('shows two current games, a link to the rest and a suggestion instead of questions', () => {
    streamers.getStreamerStatistics.and.returnValue(of(statistics([played('a', 5), played('b', 1), played('c', 3), played('old', 50)])));
    settings.getPlaythroughs = () => of({ playthroughs: ['a', 'b', 'c', 'old'].map((id) => own(id, 45)), availableGames: [suggestion] });
    const { element, fixture, text } = create();
    expect(Array.from(element.querySelectorAll('.playing strong')).map((node) => node.textContent)).toEqual(['Game b', 'Game c']);
    expect(element.querySelector('.playing h2 a')!.getAttribute('href')).toBe('/profile/7?tab=games&status=playing');
    expect(text('.playing h2 a')).toBe('All 3');
    expect(element.querySelector('.stale')).toBeNull();
    expect(text('app-playthrough-suggestions')).toContain('Atomic Heart');
    expect(text('.period')).toContain('43 h');

    element.querySelector<HTMLElement>('.suggestion-add')!.click();
    fixture.detectChanges();
    expect(streamers.getStreamerStatistics).toHaveBeenCalledTimes(2);
    expect(text('app-playthrough-suggestions')).toContain('Atomic Heart is on your shelf');
  });
});
