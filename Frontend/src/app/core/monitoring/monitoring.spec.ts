import { NgZone } from '@angular/core';
import { PlatformLocation } from '@angular/common';
import { TestBed } from '@angular/core/testing';
import { AnalyticsService } from '../../service/analytics.service';
import { AppErrorHandler, holdErrors, releaseErrors, reportError } from './error-reporting';
import { OutsideZonePlatformLocation } from './outside-zone-location';
import { redactOverlayToken, routeTemplate } from './sentry';

describe('error reporting before Sentry is loaded', () => {
  afterEach(() => releaseErrors(null));

  it('hands held errors over in order and then reports directly', () => {
    const sent: unknown[] = [];
    // Jasmine fails a test on real global errors, so the listeners are called directly.
    const listeners = new Map<string, (event: unknown) => void>();
    spyOn(window, 'addEventListener').and.callFake((type: string, listener: any) => { listeners.set(type, listener); });
    spyOn(window, 'removeEventListener').and.callFake((type: string, listener: any) => {
      if (listeners.get(type) === listener) listeners.delete(type);
    });
    holdErrors();
    reportError('first');
    listeners.get('error')!({ error: 'second' });
    listeners.get('unhandledrejection')!({ reason: 'third' });
    releaseErrors(error => sent.push(error));
    reportError('fourth');
    expect(sent).toEqual(['first', 'second', 'third', 'fourth']);
    // Sentry has its own global handlers now: ours must not report the same error twice.
    expect(listeners.size).toBe(0);
  });

  it('limits held errors and drops them when Sentry is unavailable', () => {
    const sent: unknown[] = [];
    holdErrors();
    for (let i = 0; i < 50; i++) reportError(i);
    releaseErrors(error => sent.push(error));
    expect(sent.length).toBe(20);
    releaseErrors(null);
    expect(() => reportError('later')).not.toThrow();
    expect(sent.length).toBe(20);
  });

  it('still logs errors to the console', () => {
    const log = spyOn(console, 'error');
    new AppErrorHandler().handleError('failure');
    expect(log).toHaveBeenCalledOnceWith('failure');
  });
});

describe('third-party timers', () => {
  it('are kept out of the Angular zone for navigations and analytics events', () => {
    TestBed.configureTestingModule({ providers: [{ provide: PlatformLocation, useClass: OutsideZonePlatformLocation }] });
    const inZone: boolean[] = [];
    const record = () => { inZone.push(NgZone.isInAngularZone()); };
    spyOn(history, 'pushState').and.callFake(record);
    spyOn(history, 'replaceState').and.callFake(record);
    const browser = window as Window & { gtag?: unknown };
    const original = browser.gtag;
    browser.gtag = record;
    try {
      const location = TestBed.inject(PlatformLocation);
      const analytics = TestBed.inject(AnalyticsService);
      // TestBed's zone is real here, unlike the ProxyZone the test itself runs in.
      new NgZone({}).run(() => {
        expect(NgZone.isInAngularZone()).toBeTrue();
        location.pushState(null, '', '/a');
        location.replaceState(null, '', '/b');
        analytics.trackEvent('event');
      });
    } finally {
      if (original === undefined) delete browser.gtag; else browser.gtag = original;
    }
    expect(inZone).toEqual([false, false, false]);
  });
});

describe('Sentry route name', () => {
  it('uses the route template instead of the visited address', () => {
    const node = (path?: string, firstChild: unknown = null) => ({ routeConfig: path === undefined ? null : { path }, firstChild });
    expect(routeTemplate(node(undefined, node('ru', node('profile/:twitchId'))) as any)).toBe('/ru/profile/:twitchId');
    expect(routeTemplate(node(undefined, node('')) as any)).toBe('/');
  });
});

describe('overlay links in error reports', () => {
  it('hides the token and leaves other addresses alone', () => {
    const token = 'abcdefghijklmnopqrstuvwxyz_-0123';
    expect(redactOverlayToken(`GET https://api.test/overlay/${token}/top/all: 503`)).toBe('GET https://api.test/overlay/:token/top/all: 503');
    expect(redactOverlayToken(`https://site.test/overlay/${token}`)).toBe('https://site.test/overlay/:token');
    expect(redactOverlayToken('https://site.test/overlay/top-viewers/123')).toBe('https://site.test/overlay/top-viewers/123');
  });
});
