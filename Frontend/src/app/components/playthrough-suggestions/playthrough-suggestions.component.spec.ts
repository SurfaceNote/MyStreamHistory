import { TestBed, fakeAsync, tick } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { of, throwError } from 'rxjs';
import { PlaythroughSuggestionsComponent } from './playthrough-suggestions.component';
import { SettingsService } from '../../service/settings.service';
import { AnalyticsService } from '../../service/analytics.service';

const LEGACY_KEY = 'msh.playthroughSuggestions.dismissed';

describe('PlaythroughSuggestionsComponent', () => {
  const game = (id: string, suggested = true) => ({
    twitchCategoryId: id, twitchCategoryTwitchId: '1', name: 'Game ' + id, boxArtUrl: '', suggested, streamsCount: 2,
    streamCategories: [{ streamCategoryId: id + '-1' }, { streamCategoryId: id + '-2' }]
  }) as any;
  let settings: jasmine.SpyObj<SettingsService>;
  let analytics: jasmine.SpyObj<AnalyticsService>;

  beforeEach(() => {
    localStorage.removeItem(LEGACY_KEY);
    settings = jasmine.createSpyObj('SettingsService', ['savePlaythrough', 'skipSuggestion', 'restoreSuggestion']);
    settings.savePlaythrough.and.returnValue(of({} as any));
    settings.skipSuggestion.and.returnValue(of(undefined));
    settings.restoreSuggestion.and.returnValue(of(undefined));
    analytics = jasmine.createSpyObj('AnalyticsService', ['trackEvent']);
    TestBed.configureTestingModule({ providers: [
      provideRouter([]), { provide: SettingsService, useValue: settings }, { provide: AnalyticsService, useValue: analytics }
    ] });
  });
  afterEach(() => localStorage.removeItem(LEGACY_KEY));

  function create(games: any[], layout: 'grid' | 'single' = 'grid') {
    const fixture = TestBed.createComponent(PlaythroughSuggestionsComponent);
    fixture.componentRef.setInput('games', games);
    fixture.componentRef.setInput('layout', layout);
    fixture.detectChanges();
    const element: HTMLElement = fixture.nativeElement;
    return {
      fixture, element,
      names: () => Array.from(element.querySelectorAll('.suggestion strong')).map((node) => node.textContent),
      click: (selector: string) => { element.querySelector<HTMLElement>(selector)!.click(); fixture.detectChanges(); }
    };
  }

  it('shows only suggested games: up to four cards, or one at a time with the number left', () => {
    const games = [game('a'), game('x', false), game('b'), game('c'), game('d'), game('e')];
    expect(create(games).names()).toEqual(['Game a', 'Game b', 'Game c', 'Game d']);
    const single = create(games, 'single');
    expect(single.names()).toEqual(['Game a']);
    expect(single.element.querySelector('.suggestions-head')!.textContent).toContain('4 more');
  });

  it('skips a game on the server, moves to the next one and takes the skip back', () => {
    const { names, click, element } = create([game('a'), game('b')], 'single');
    click('.suggestion-skip');
    expect(settings.skipSuggestion).toHaveBeenCalledOnceWith('a');
    expect(names()).toEqual(['Game b']);
    expect(element.querySelector('[role=status]')!.textContent).toContain('Game a');
    expect(analytics.trackEvent).toHaveBeenCalledOnceWith('playthrough_suggestion_dismiss', { surface: 'home' });
    click('.suggestion-undo');
    expect(settings.restoreSuggestion).toHaveBeenCalledOnceWith('a');
    expect(names()).toEqual(['Game a']);
    expect(element.querySelector('.suggestion-message')).toBeNull();
  });

  it('keeps the undo of the last game and hides the block once the message is gone', fakeAsync(() => {
    const { element, fixture, click } = create([game('a')], 'single');
    click('.suggestion-skip');
    expect(element.querySelector('.suggestion')).toBeNull();
    expect(element.querySelector('.suggestion-undo')).not.toBeNull();
    expect(element.classList).not.toContain('empty');
    // The pointer on the message holds it.
    element.querySelector('.suggestion-message')!.dispatchEvent(new Event('mouseenter'));
    tick(20000); fixture.detectChanges();
    expect(element.querySelector('.suggestion-undo')).not.toBeNull();
    element.querySelector('.suggestion-message')!.dispatchEvent(new Event('mouseleave'));
    tick(8000); fixture.detectChanges();
    expect(element.querySelector('.suggestion-message')).toBeNull();
    expect(element.classList).toContain('empty');
  }));

  it('adds a game with its streams; new ones follow only while it is being played', () => {
    const { fixture, click, names } = create([game('a'), game('b')]);
    const added: string[] = [];
    fixture.componentInstance.added.subscribe((status) => added.push(status));
    click('.suggestion-add');
    expect(settings.savePlaythrough).toHaveBeenCalledWith({ twitchCategoryId: 'a', status: 'Playing', autoAddNewStreams: true, streamCategoryIds: ['a-1', 'a-2'] });
    click('.suggestion-actions button:nth-child(2)');
    expect(settings.savePlaythrough).toHaveBeenCalledWith({ twitchCategoryId: 'b', status: 'Completed', autoAddNewStreams: false, streamCategoryIds: ['b-1', 'b-2'] });
    expect(added).toEqual(['Playing', 'Completed']);
    expect(names()).toEqual([]);
  });

  it('keeps the card and reports it when the server refuses', () => {
    settings.skipSuggestion.and.returnValue(throwError(() => new Error('x')));
    settings.savePlaythrough.and.returnValue(throwError(() => new Error('x')));
    spyOn(console, 'error');
    const { names, click, element } = create([game('a')]);
    click('.suggestion-skip');
    expect(names()).toEqual(['Game a']);
    expect(element.querySelector('.suggestion-message.error')!.textContent).toContain('Couldn’t save this');
    click('.suggestion-add');
    expect(names()).toEqual(['Game a']);
    expect(element.querySelector('.suggestion-message.error')!.textContent).toContain('Couldn’t add the game');
  });

  it('moves games hidden in this browser to the account once', () => {
    localStorage.setItem(LEGACY_KEY, JSON.stringify(['a', 'gone']));
    expect(create([game('a'), game('b')]).names()).toEqual(['Game b']);
    expect(settings.skipSuggestion).toHaveBeenCalledOnceWith('a');
    expect(localStorage.getItem(LEGACY_KEY)).toBeNull();
  });

  it('keeps the old browser list until the server has it', () => {
    settings.skipSuggestion.and.returnValue(throwError(() => new Error('x')));
    spyOn(console, 'error');
    localStorage.setItem(LEGACY_KEY, '["a"]');
    expect(create([game('a')]).names()).toEqual([]);
    expect(localStorage.getItem(LEGACY_KEY)).toBe('["a"]');
  });
});
