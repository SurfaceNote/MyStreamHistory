import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { GamesPageComponent, TwitchGame } from './games-page.component';

const flushAsync = () => new Promise(resolve => setTimeout(resolve));

describe('Admin games', () => {
  let http: HttpTestingController;
  let fixture: ComponentFixture<GamesPageComponent>;
  const element = (): HTMLElement => fixture.nativeElement;
  const game = (id: string, extra: Partial<TwitchGame> = {}): TwitchGame =>
    ({ twitchId: id, name: 'Game ' + id, boxArtUrl: 'https://box/{width}x{height}.jpg', isGame: true, onSite: false, ...extra });

  beforeEach(() => {
    TestBed.configureTestingModule({ imports: [GamesPageComponent], providers: [provideHttpClient(), provideHttpClientTesting()] });
    http = TestBed.inject(HttpTestingController);
    fixture = TestBed.createComponent(GamesPageComponent);
    fixture.detectChanges();
  });
  afterEach(() => http.verify());

  async function search(answer: TwitchGame[]): Promise<void> {
    void fixture.componentInstance.search(' hollow ');
    http.expectOne('/api/admin/games?search=hollow').flush({ success: true, data: answer });
    await flushAsync();
    fixture.detectChanges();
  }

  it('offers to add only games that are not on the site', async () => {
    await search([game('1'), game('2', { onSite: true }), game('3', { isGame: false })]);
    const rows = [...element().querySelectorAll('tbody tr')];
    expect(rows.map(row => !!row.querySelector('button'))).toEqual([true, false, false]);
    expect(rows[0].querySelector('img')!.getAttribute('src')).toBe('https://box/90x120.jpg');
    expect(rows[1].querySelector('a')!.getAttribute('href')).toBe('https://mystreamhistory.com/game/2');
    expect(rows[2].textContent).toContain('не игра');
  });

  it('adds a game by its Twitch id', async () => {
    await search([game('1')]);
    element().querySelector<HTMLButtonElement>('tbody button')!.click();
    const request = http.expectOne('/api/admin/games');
    expect([request.request.method, request.request.body]).toEqual(['POST', { twitchId: '1' }]);
    request.flush({ success: true, data: { result: 'Added', game: game('1', { onSite: true }) } });
    await flushAsync();
    fixture.detectChanges();
    expect(element().querySelector('[role="status"]')!.textContent).toContain('«Game 1» добавлена');
    expect(element().querySelector('tbody button')).toBeNull();
  });

  it('reports failures of the search and of adding', async () => {
    await fixture.componentInstance.search('a');
    expect(fixture.componentInstance.error).toContain('два символа');
    void fixture.componentInstance.search('hollow');
    http.expectOne('/api/admin/games?search=hollow').flush(null, { status: 503, statusText: 'Unavailable' });
    await flushAsync();
    expect(fixture.componentInstance.error).toContain('Не удалось выполнить поиск');
    await search([game('1')]);
    void fixture.componentInstance.add(fixture.componentInstance.games![0]);
    http.expectOne('/api/admin/games').flush({ success: true, data: { result: 'NotFound', game: null } });
    await flushAsync();
    expect(fixture.componentInstance.error).toContain('Twitch не вернул данные');
    expect(fixture.componentInstance.games![0].onSite).toBeFalse();
  });
});
