import { GameLayoutPreviewComponent, gamePreviewProviders } from './game-layout-preview';
import { bootstrapApplication } from '@angular/platform-browser';
import { PlatformLocation } from '@angular/common';
import { ApplicationConfig, ApplicationRef } from '@angular/core';
import { NavigationEnd, Router } from '@angular/router';
import { filter, firstValueFrom } from 'rxjs';
import { appConfig } from './app/app.config';
import { AppComponent } from './app/app.component';
import { holdErrors, releaseErrors, reportError } from './app/core/monitoring/error-reporting';
import { OutsideZonePlatformLocation } from './app/core/monitoring/outside-zone-location';
import { environment } from './environments/environment';

const sentryEnabled = !!environment.sentry.dsn;
if (sentryEnabled) holdErrors();

/** Sentry is not needed to show the page, so it is fetched once the first page is open. */
async function loadSentry(app?: ApplicationRef): Promise<void> {
  if (!sentryEnabled) return;
  try {
    if (app) {
      const router = app.injector.get(Router);
      if (!router.navigated) await firstValueFrom(router.events.pipe(filter(event => event instanceof NavigationEnd)));
    }
    const { startSentry } = await import('./app/core/monitoring/sentry');
    releaseErrors(startSentry(app));
  } catch (error) {
    // Blocked or offline: the site works without error reports.
    releaseErrors(null);
    console.warn('Sentry was not loaded', error);
  }
}

// The dev server renders the real app on the server; the preview starts from an empty, non-hydrated root.
const preview = location.pathname === '/__games-preview';
if (preview) document.querySelector('app-root')?.replaceWith(document.createElement('app-root'));

const browserConfig: ApplicationConfig = {
  ...appConfig,
  providers: [...appConfig.providers, { provide: PlatformLocation, useClass: OutsideZonePlatformLocation }]
};

(preview ? bootstrapApplication(GameLayoutPreviewComponent, { ...browserConfig, providers: [...browserConfig.providers, ...gamePreviewProviders] }) : bootstrapApplication(AppComponent, browserConfig))
  .then(app => loadSentry(app))
  .catch(error => {
    console.error(error);
    reportError(error);
    void loadSentry();
  });
