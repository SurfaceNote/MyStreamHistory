import {
  ApplicationConfig,
  ErrorHandler,
  provideZoneChangeDetection
} from '@angular/core';
import { provideRouter, withInMemoryScrolling } from '@angular/router';
import { AppErrorHandler } from './core/monitoring/error-reporting';

import { routes } from './app.routes';
import { provideHttpClient, withFetch, withInterceptors } from '@angular/common/http';
import { authIntercerptor } from './auth/auth.interceptor';
import { ssrTraceInterceptor } from './core/api/ssr-trace';
import { provideClientHydration, withEventReplay, withHttpTransferCacheOptions } from '@angular/platform-browser';

export const appConfig: ApplicationConfig = {
  providers: [
    provideZoneChangeDetection({ eventCoalescing: true }), 
    provideRouter(
      routes,
      withInMemoryScrolling({
        scrollPositionRestoration: 'top',
        anchorScrolling: 'enabled'
      })
    ),
    provideHttpClient(withFetch(), withInterceptors([ssrTraceInterceptor, authIntercerptor])),
    { provide: ErrorHandler, useClass: AppErrorHandler },
    provideClientHydration(withEventReplay(), withHttpTransferCacheOptions({
      filter: request => request.method === 'GET' && !request.headers.has('Authorization') &&
        !/\/(auth|settings|admin|community)(?:\/|$)/.test(request.url) && !/\/viewers\//.test(request.url)
    }))
  ]
};
