import { BrowserPlatformLocation } from '@angular/common';
import { inject, Injectable, NgZone } from '@angular/core';

/**
 * Google Analytics and Sentry patch the History API and start timers on every navigation.
 * Inside the Angular zone those timers keep the application "unstable" for seconds,
 * which delays everything that waits for stability, such as hydration event replay.
 */
@Injectable()
export class OutsideZonePlatformLocation extends BrowserPlatformLocation {
  private readonly zone = inject(NgZone);

  override pushState(state: any, title: string, url: string): void {
    this.zone.runOutsideAngular(() => super.pushState(state, title, url));
  }

  override replaceState(state: any, title: string, url: string): void {
    this.zone.runOutsideAngular(() => super.replaceState(state, title, url));
  }
}
