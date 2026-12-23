import { Component, inject } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { LocaleService } from '../i18n/locale.service';
import { NotFoundComponent } from './not-found.component';

let received: unknown;
@Component({ template: '' })
class HomeStub {
  constructor() { received = inject(Router).getCurrentNavigation()?.extras.state?.['streamerSearch']; }
}

describe('NotFoundComponent', () => {
  beforeEach(() => {
    received = undefined;
    localStorage.removeItem('preferred_language');
    TestBed.configureTestingModule({ providers: [provideRouter([
      { path: '', pathMatch: 'full', component: HomeStub },
      { path: 'ru', children: [{ path: 'no-such-page', component: NotFoundComponent }, { path: '**', component: HomeStub }] },
      { path: '**', component: NotFoundComponent }
    ])] });
  });
  afterEach(() => {
    localStorage.removeItem('preferred_language');
    document.cookie = 'preferred_language=; Path=/; Max-Age=0';
  });

  async function open(url: string, query: string) {
    const harness = await RouterTestingHarness.create();
    await harness.navigateByUrl(url);
    const page = harness.routeNativeElement!;
    const links = Array.from(page.querySelectorAll('nav a')).map(link => link.getAttribute('href'));
    page.querySelector('input')!.value = query;
    page.querySelector<HTMLButtonElement>('form button')!.click();
    await new Promise(resolve => setTimeout(resolve, 50));
    return links;
  }

  it('keeps the language of the address and passes the search outside the URL', async () => {
    expect(await open('/ru/no-such-page', ' kin ')).toEqual(['/ru', '/ru/games', '/ru/news', '/ru/reviews']);
    expect(TestBed.inject(Router).url).toBe('/ru/');
    expect(received).toBe('kin');
  });

  it('does not lose the search when the home page switches to the preferred language', async () => {
    TestBed.inject(LocaleService);
    localStorage.setItem('preferred_language', 'ru');
    await open('/no-such-page', 'kin');
    expect(TestBed.inject(Router).url).toBe('/ru/');
    expect(received).toBe('kin');
  });
});
