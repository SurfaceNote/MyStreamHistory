import { ErrorHandler, Injectable } from '@angular/core';

type Report = (error: unknown) => void;

/** Errors raised before Sentry has loaded; a crash loop must not grow this without limit. */
const MAX_PENDING_ERRORS = 20;

let pending: unknown[] | null = null;
let report: Report | null = null;

const onError = (event: ErrorEvent) => reportError(event.error ?? event.message);
const onRejection = (event: PromiseRejectionEvent) => reportError(event.reason);

/** Keeps errors until the lazily loaded Sentry chunk is ready. Never called on the server. */
export function holdErrors(): void {
  pending = [];
  window.addEventListener('error', onError);
  window.addEventListener('unhandledrejection', onRejection);
}

/** Hands held and later errors to Sentry, or drops them when Sentry could not be loaded. */
export function releaseErrors(next: Report | null): void {
  // From here on Sentry installs its own global handlers.
  window.removeEventListener('error', onError);
  window.removeEventListener('unhandledrejection', onRejection);
  const held = pending ?? [];
  pending = null;
  report = next;
  if (next) held.forEach(next);
}

export function reportError(error: unknown): void {
  if (report) report(error);
  else if (pending && pending.length < MAX_PENDING_ERRORS) pending.push(error);
}

@Injectable()
export class AppErrorHandler implements ErrorHandler {
  handleError(error: unknown): void {
    console.error(error);
    reportError(error);
  }
}
