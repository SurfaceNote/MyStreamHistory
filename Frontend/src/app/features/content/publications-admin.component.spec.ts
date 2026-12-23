import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { UI_LANGUAGE } from '../../i18n/locale.service';
import { PublicationGroup, PublicationVersion } from './content.models';
import { CONTENT_API_BASE } from './content.service';
import { PublicationsAdminComponent } from './publications-admin.component';

describe('Publications list', () => {
  let http: HttpTestingController;
  let fixture: ComponentFixture<PublicationsAdminComponent>;
  const version = (language: PublicationVersion['language'], extra: Partial<PublicationVersion> = {}): PublicationVersion =>
    ({ id: language + '-id', language, title: 'Title ' + language, coverId: null, publishedAt: null, matches: true, ...extra });

  beforeEach(() => {
    TestBed.configureTestingModule({
      imports: [PublicationsAdminComponent],
      providers: [provideRouter([]), provideHttpClient(), provideHttpClientTesting(),
        { provide: CONTENT_API_BASE, useValue: '/api' }, { provide: UI_LANGUAGE, useValue: 'ru' }]
    });
    http = TestBed.inject(HttpTestingController);
    fixture = TestBed.createComponent(PublicationsAdminComponent);
    fixture.detectChanges();
  });
  afterEach(() => http.verify());

  function answer(versions: PublicationVersion[]): HTMLElement {
    const items: PublicationGroup[] = [{ id: 'group', type: 'news', updatedAt: '2026-12-23T10:00:00Z', versions }];
    http.expectOne('/api/content/admin/articles?grouped=true&page=1').flush({ items, total: 1, page: 1, pageSize: 20 });
    fixture.detectChanges();
    return fixture.nativeElement;
  }

  it('shows one row with a link to every language version', () => {
    const page = answer([version('en', { publishedAt: '2026-12-20T10:00:00Z' }), version('ru'), version('de')]);
    expect(page.querySelectorAll('.row').length).toBe(1);
    expect(page.querySelector('.row-link')!.textContent).toBe('Title ru');
    expect(page.querySelector('.row-link')!.getAttribute('href')).toBe('/admin/publications/ru-id');
    const links = [...page.querySelectorAll('.version')];
    expect(links.map(link => link.getAttribute('href'))).toEqual(['/admin/publications/en-id', '/admin/publications/ru-id', '/admin/publications/de-id']);
    expect(links.map(link => link.getAttribute('aria-label'))).toEqual(['English: Опубликовано', 'Русский: Черновик', 'Deutsch: Черновик']);
  });

  it('takes the title from another version while the preferred one has none', () => {
    expect(answer([version('en'), version('ru', { title: '' })]).querySelector('.row-link')!.textContent).toBe('Title en');
  });

  it('titles the row with a version that fits the filters', () => {
    const page = answer([version('en', { matches: false }), version('ru', { matches: false }), version('de')]);
    expect(page.querySelector('.row-link')!.textContent).toBe('Title de');
    expect(page.querySelectorAll('.version').length).toBe(3);
  });
});
