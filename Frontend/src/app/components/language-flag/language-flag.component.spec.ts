import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { LanguageFlagComponent } from './language-flag.component';

describe('LanguageFlagComponent', () => {
  function render(code: string | null, decorative = false): HTMLElement {
    TestBed.configureTestingModule({ providers: [provideRouter([])] });
    const fixture = TestBed.createComponent(LanguageFlagComponent);
    fixture.componentRef.setInput('code', code);
    fixture.componentRef.setInput('decorative', decorative);
    fixture.detectChanges();
    return fixture.nativeElement;
  }

  it('shows a flag that still names the language', () => {
    const img = render('ru').querySelector('img')!;
    expect(img.getAttribute('src')).toBe('/images/flags/ru.svg');
    expect(img.alt).toBe('Russian');
    expect(img.title).toBe('Russian');
  });

  it('uses the regional flag when there is one and the main language otherwise', () => {
    expect(render('zh-hk').querySelector('img')!.getAttribute('src')).toBe('/images/flags/hk.svg');
    TestBed.resetTestingModule();
    expect(render('pt-br').querySelector('img')!.getAttribute('src')).toBe('/images/flags/pt.svg');
  });

  it('writes out languages that belong to no single country', () => {
    const element = render('ar');
    expect(element.querySelector('img')).toBeNull();
    expect(element.textContent!.trim()).toBe('Arabic');
  });

  it('adds nothing next to a written name when there is no flag', () => {
    expect(render('other', true).textContent!.trim()).toBe('');
  });
});
