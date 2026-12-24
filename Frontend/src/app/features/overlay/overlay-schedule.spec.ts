import { OVERLAY_PERIODS, OverlayPeriod, OverlaySettings, legacyOverlaySettings, overlaySourceSize } from './overlay.model';
import { MIN_PAUSE_SECONDS, nextShow, pauseSeconds, planHour, scheduleFits } from './overlay-schedule';

const MINUTE = 60_000;

function settings(stream: number, month: number, all: number, durationSeconds = 15): OverlaySettings {
  const top = (intervalMinutes: number) => ({ enabled: intervalMinutes > 0, intervalMinutes: intervalMinutes || 10 });
  return { ...legacyOverlaySettings('en'), stream: top(stream), month: top(month), all: top(all), durationSeconds };
}

describe('Overlay schedule', () => {
  it('never overlaps cards and never starves a top, whatever the sliders say', () => {
    const intervals = [0, 1, 2, 3, 7, 20, 60];
    for (const stream of intervals) for (const month of intervals) for (const all of intervals) for (const duration of [10, 15, 30]) {
      const chosen = settings(stream, month, all, duration);
      const plan = planHour(chosen);
      const label = `${stream}/${month}/${all}, ${duration} s`;
      for (let i = 1; i < plan.length; i++) {
        const gap = (plan[i].at - plan[i - 1].at) / 1000 - duration;
        if (gap < MIN_PAUSE_SECONDS - 1e-6) fail(`${label}: gap of ${gap} s`);
      }
      for (const period of OVERLAY_PERIODS) {
        const shows = plan.filter(show => show.period === period);
        if (chosen[period].enabled !== shows.length > 0) fail(`${label}: ${period} is shown ${shows.length} times`);
        for (let i = 1; i < shows.length; i++) {
          if (shows[i].at - shows[i - 1].at < chosen[period].intervalMinutes * MINUTE) fail(`${label}: ${period} is too frequent`);
        }
      }
    }
    expect().nothing();
  });

  it('shows the default tops with a minute between them', () => {
    const plan = planHour(settings(10, 20, 30));
    expect(plan.slice(0, 4).map(show => [show.period, show.at / MINUTE])).toEqual([
      ['stream', 0], ['month', 1.25], ['all', 2.5], ['stream', 10]
    ]);
    const count = (period: OverlayPeriod) => plan.filter(show => show.period === period).length;
    expect([count('stream'), count('month'), count('all')]).toEqual([6, 3, 2]);
    expect(scheduleFits(settings(10, 20, 30))).toBeTrue();
  });

  it('shortens the pause for frequent tops and reports the ones that cannot fit', () => {
    expect(pauseSeconds(settings(1, 0, 0))).toBe(39);
    expect(planHour(settings(1, 0, 0)).length).toBe(60);
    expect(scheduleFits(settings(1, 1, 1, 15))).toBeTrue();
    expect(scheduleFits(settings(1, 1, 1, 16))).toBeFalse();
    expect(pauseSeconds(settings(1, 1, 1, 30))).toBe(MIN_PAUSE_SECONDS);
  });

  it('has nothing to plan when every top is off', () => {
    expect(planHour(settings(0, 0, 0))).toEqual([]);
    expect(nextShow(settings(0, 0, 0), {}, 0, 0)).toBeNull();
    expect(scheduleFits(settings(0, 0, 0))).toBeTrue();
  });

  it('continues from the previous displays and lets an empty top wait without blocking the others', () => {
    const chosen = settings(10, 20, 30);
    const now = 100 * MINUTE;
    expect(nextShow(chosen, { stream: now - 4 * MINUTE, month: now - 19 * MINUTE, all: now }, 0, now))
      .toEqual({ period: 'month', at: now + MINUTE });
    expect(nextShow(chosen, { month: now, all: now }, 0, now, { stream: now + MINUTE })).toEqual({ period: 'stream', at: now + MINUTE });
    expect(nextShow(chosen, { all: now }, 0, now, { stream: now + MINUTE })).toEqual({ period: 'month', at: now });
  });
});

describe('Overlay source size', () => {
  it('fits every style, size and number of rows', () => {
    const base = legacyOverlaySettings('en');
    expect(overlaySourceSize(base)).toEqual({ width: 600, height: 750 });
    expect(overlaySourceSize({ style: 'compact', size: 'small', rows: 3 })).toEqual({ width: 480, height: 210 });
    expect(overlaySourceSize({ style: 'card', size: 'large', rows: 10 })).toEqual({ width: 740, height: 920 });
  });
});
