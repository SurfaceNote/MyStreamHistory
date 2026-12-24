import { OVERLAY_PERIODS, OverlayPeriod, OverlaySettings } from './overlay.model';

/** The shortest break between two cards: the previous one has left the screen for sure. */
export const MIN_PAUSE_SECONDS = 5;
const COMFORTABLE_PAUSE_SECONDS = 60;
const HOUR = 60 * 60 * 1000;

export type OverlayTimes = Partial<Record<OverlayPeriod, number>>;
export interface ScheduledShow { period: OverlayPeriod; at: number; }

/** Shows per second that the chosen intervals ask for. */
function requestedRate(settings: OverlaySettings): number {
  return OVERLAY_PERIODS.reduce((rate, period) =>
    settings[period].enabled ? rate + 1 / (settings[period].intervalMinutes * 60) : rate, 0);
}

/** A minute between cards, or less when the chosen intervals leave no room for it. */
export function pauseSeconds(settings: OverlaySettings): number {
  const rate = requestedRate(settings);
  if (!rate) return COMFORTABLE_PAUSE_SECONDS;
  return Math.min(COMFORTABLE_PAUSE_SECONDS, Math.max(MIN_PAUSE_SECONDS, Math.floor(.9 / rate - settings.durationSeconds)));
}

/** Whether every top can really appear as often as requested. */
export function scheduleFits(settings: OverlaySettings): boolean {
  return requestedRate(settings) * (settings.durationSeconds + MIN_PAUSE_SECONDS) <= 1 + 1e-9;
}

/**
 * The next card. All tops share one queue: the one that has been due the longest goes first and never
 * before `freeAt`, so two cards cannot overlap and no top can be pushed out by a more frequent one.
 * Times are in milliseconds; `notBefore` postpones tops that had nothing to show.
 */
export function nextShow(settings: OverlaySettings, shownAt: OverlayTimes, freeAt: number, now: number,
  notBefore: OverlayTimes = {}): ScheduledShow | null {
  let next: { period: OverlayPeriod; due: number } | null = null;
  for (const period of OVERLAY_PERIODS) {
    if (!settings[period].enabled) continue;
    const last = shownAt[period];
    const due = Math.max(last === undefined ? -Infinity : last + settings[period].intervalMinutes * 60 * 1000,
      notBefore[period] ?? -Infinity);
    if (!next || due < next.due) next = { period, due };
  }
  return next && { period: next.period, at: Math.max(next.due, freeAt, now) };
}

/** The first hour of a stream, planned by the same rules the overlay follows. */
export function planHour(settings: OverlaySettings): ScheduledShow[] {
  const shows: ScheduledShow[] = [];
  const shownAt: OverlayTimes = {};
  let freeAt = 0;
  for (;;) {
    const show = nextShow(settings, shownAt, freeAt, 0);
    if (!show || show.at >= HOUR) return shows;
    shows.push(show);
    shownAt[show.period] = show.at;
    freeAt = show.at + (settings.durationSeconds + pauseSeconds(settings)) * 1000;
  }
}
