import { TestBed, fakeAsync, flushMicrotasks, tick } from '@angular/core/testing';
import { of, throwError } from 'rxjs';
import { GameService } from '../../service/game.service';
import { ArticleGamesComponent } from './article-games.component';
import { ArticleGame } from './content.models';
import { ContentService } from './content.service';

describe('Games of a publication', () => {
  const hades = { twitchId: '1', name: 'Hades II' }, book = { twitchId: '2', name: 'Black Book' };
  let saved: ArticleGame[][];
  let save: (games: ArticleGame[]) => any;

  function create() {
    saved = [];
    save = games => of(games);
    TestBed.configureTestingModule({
      imports: [ArticleGamesComponent],
      providers: [
        { provide: ContentService, useValue: { saveGames: (_: string, games: ArticleGame[]) => { saved.push(games); return save(games); } } },
        { provide: GameService, useValue: { getCatalog: () => of({ items: [{ ...hades, hours: 5 }, { ...book, hours: 3 }] }) } }
      ]
    });
    const fixture = TestBed.createComponent(ArticleGamesComponent);
    fixture.componentRef.setInput('articleId', 'article');
    fixture.componentRef.setInput('games', [hades]);
    fixture.detectChanges();
    return fixture;
  }

  function search(fixture: ReturnType<typeof create>, text: string): string[] {
    const input: HTMLInputElement = fixture.nativeElement.querySelector('input');
    input.value = text;
    input.dispatchEvent(new Event('input'));
    tick(300); fixture.detectChanges();
    return [...fixture.nativeElement.querySelectorAll('.found button')].map((button: any) => button.textContent);
  }

  it('adds several games, hides linked ones from the search and removes them', fakeAsync(() => {
    const fixture = create();
    expect(search(fixture, 'b')).toEqual(['Black Book']);
    fixture.nativeElement.querySelector('.found button').click();
    flushMicrotasks(); tick(300); fixture.detectChanges();
    expect(saved).toEqual([[hades, book]]);
    expect(fixture.nativeElement.querySelectorAll('.games li').length).toBe(2);
    fixture.nativeElement.querySelector('.games button').click();
    flushMicrotasks(); fixture.detectChanges();
    expect(saved.at(-1)).toEqual([book]);
  }));

  it('keeps the previous list when saving fails', fakeAsync(() => {
    const fixture = create();
    save = () => throwError(() => new Error('Unavailable'));
    fixture.nativeElement.querySelector('.games button').click();
    flushMicrotasks(); fixture.detectChanges();
    expect(fixture.nativeElement.querySelectorAll('.games li').length).toBe(1);
    expect(fixture.nativeElement.querySelector('[role="alert"]').textContent).toContain('Could not save');
  }));
});
