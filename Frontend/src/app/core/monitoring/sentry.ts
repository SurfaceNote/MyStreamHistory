import { ApplicationRef } from '@angular/core';
import { ActivatedRouteSnapshot, Router } from '@angular/router';
import * as Sentry from '@sentry/angular';
import { environment } from '../../../environments/environment';

/** '/profile/:twitchId' instead of '/profile/123', so page loads are grouped by route. */
export function routeTemplate(root: ActivatedRouteSnapshot): string {
  const parts: string[] = [];
  for (let route: ActivatedRouteSnapshot | null = root; route; route = route.firstChild) {
    if (route.routeConfig?.path) parts.push(route.routeConfig.path);
  }
  return '/' + parts.join('/');
}

/** Loaded as a separate chunk after the first navigation. Returns the error reporter. */
export function startSentry(app?: ApplicationRef): (error: unknown) => void {
  // Without an app the bootstrap itself failed and only the error is reported.
  const pageLoadRoute = app && routeTemplate(app.injector.get(Router).routerState.snapshot.root);
  Sentry.init({
    dsn: environment.sentry.dsn,
    environment: environment.sentry.environment,
    release: environment.sentry.release || undefined,
    sendDefaultPii: false,
    integrations: [
      Sentry.browserTracingIntegration({
        // The router resolved this route before Sentry was loaded, so TraceService cannot name it.
        beforeStartSpan: options => options.op === 'pageload' && pageLoadRoute ? {
          ...options,
          name: pageLoadRoute,
          attributes: { ...options.attributes, [Sentry.SEMANTIC_ATTRIBUTE_SENTRY_SOURCE]: 'route' }
        } : options
      }),
      Sentry.replayIntegration({
        maskAllText: true,
        blockAllMedia: true
      })
    ],
    tracePropagationTargets: [environment.api_url],
    tracesSampleRate: environment.sentry.tracesSampleRate,
    replaysSessionSampleRate: 0,
    replaysOnErrorSampleRate: environment.sentry.replaysOnErrorSampleRate,
    beforeSend(event) {
      const request = event.request;

      if (request?.url) {
        try {
          const sanitizedUrl = new URL(request.url);
          sanitizedUrl.search = '';
          sanitizedUrl.hash = '';
          request.url = sanitizedUrl.toString();
        } catch {
          request.url = request.url.split('?')[0];
        }
      }

      if (request?.headers) {
        for (const headerName of Object.keys(request.headers)) {
          if (/authorization|cookie|token|secret/i.test(headerName)) {
            delete request.headers[headerName];
          }
        }
      }

      return event;
    }
  });
  app?.injector.get(Sentry.TraceService);
  // AppErrorHandler has already logged the error.
  const handler = Sentry.createErrorHandler({ logErrors: false, showDialog: false });
  return error => handler.handleError(error);
}
