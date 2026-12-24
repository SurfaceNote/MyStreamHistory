import { signal } from '@angular/core';
import { OverlayViewer } from './overlay.model';

export const OVERLAY_ANIMATION_MS = 700;
const MAX_HOLD_MS = 5000;

export interface OverlayRow {
  key: string;
  viewer: OverlayViewer;
  position: number;
  entering: boolean;
  leaving: boolean;
  gainedExperience: number | null;
  newcomer: boolean;
}

export interface OverlayShowOptions {
  latest: OverlayViewer[];
  /** The ranking of the previous display, or null when there is nothing to compare with. */
  previous: OverlayViewer[] | null;
  rowCount: number;
  durationMs: number;
  /** The latest ranking is now on screen. */
  onRanked?: () => void;
  /** The card has left the screen. */
  onDone?: () => void;
}

/** Plays one card: the previous ranking, the move to the latest one, then the exit. */
export class OverlayShow {
  // Signals: the timers may run outside the Angular zone, where changes to plain fields never reach the screen.
  readonly rows = signal<OverlayRow[]>([]);
  readonly visible = signal(false);
  private readonly timers = new Set<ReturnType<typeof setTimeout>>();

  play({ latest, previous, rowCount, durationMs, onRanked, onDone }: OverlayShowOptions): void {
    this.stop();
    const next = latest.slice(0, rowCount);
    this.rows.set((previous?.length ? previous.slice(0, rowCount) : next).map((viewer, position) => row(viewer, position, true)));
    this.visible.set(true);
    this.schedule(() => {
      this.rank(next, previous);
      this.schedule(() => this.rows.update(rows => rows.filter(item => !item.leaving)), OVERLAY_ANIMATION_MS);
      onRanked?.();
    }, Math.min(MAX_HOLD_MS, durationMs * .4));
    this.schedule(() => this.visible.set(false), durationMs - OVERLAY_ANIMATION_MS);
    this.schedule(() => {
      this.rows.set([]);
      onDone?.();
    }, durationMs);
  }

  /** Shows the final ranking without any animation, for a preview. */
  still(latest: OverlayViewer[], previous: OverlayViewer[] | null, rowCount: number): void {
    this.stop();
    this.rows.set(rankedRows(latest.slice(0, rowCount), previous));
    this.visible.set(true);
  }

  stop(): void {
    for (const timer of this.timers) clearTimeout(timer);
    this.timers.clear();
  }

  private rank(next: OverlayViewer[], previous: OverlayViewer[] | null): void {
    const current = this.rows();
    const shown = new Set(current.map(item => item.key));
    const ranked = new Map(rankedRows(next, previous).map(item => [item.key, { ...item, entering: !shown.has(item.key) }]));
    // Keep the existing order and append new rows: `position` places them on screen, and
    // moving an element in the DOM would cancel its transition.
    this.rows.set([
      ...current.map(item => ranked.get(item.key) ?? { ...item, entering: false, leaving: true }),
      ...[...ranked.values()].filter(item => item.entering)
    ]);
  }

  private schedule(callback: () => void, delay: number): void {
    const timer = setTimeout(() => {
      this.timers.delete(timer);
      callback();
    }, delay);
    this.timers.add(timer);
  }
}

function row(viewer: OverlayViewer, position: number, entering: boolean): OverlayRow {
  return { key: viewer.twitchUserId, viewer, position, entering, leaving: false, gainedExperience: null, newcomer: false };
}

function rankedRows(next: OverlayViewer[], previous: OverlayViewer[] | null): OverlayRow[] {
  const before = new Map(previous?.map(viewer => [viewer.twitchUserId, viewer.experience]) ?? []);
  return next.map((viewer, position) => {
    const experience = before.get(viewer.twitchUserId);
    return {
      ...row(viewer, position, false),
      gainedExperience: experience === undefined ? null : viewer.experience - experience,
      newcomer: previous !== null && experience === undefined
    };
  });
}
