import { OverlayPeriod, OverlayViewer } from './overlay.model';

/** Invented viewers for the settings preview: name, experience, experience gained since the previous display. */
const VIEWERS: Record<OverlayPeriod, [string, number, number][]> = {
  stream: [['Lina', 9.4, 4.1], ['Marten', 7.2, 1.3], ['Kosta', 6.8, 3.2], ['Yuki', 5.1, .3], ['Orbit', 4.6, 1.9],
    ['Pavel', 3.7, .3], ['Dasha', 3.2, .8], ['Remi', 2.5, .3], ['Foxglove', 2.1, .3], ['Tim', 1.4, .3]],
  month: [['Marten', 84.3, 1.3], ['Lina', 82.6, 4.1], ['Orbit', 61.9, 1.9], ['Yuki', 55.4, .3], ['Kosta', 54.7, 3.2],
    ['Remi', 40.2, .3], ['Dasha', 33.8, .8], ['Foxglove', 29.5, .3], ['Pavel', 21.3, .3], ['Tim', 12.6, .3]],
  all: [['Orbit', 512.7, 1.9], ['Marten', 498.2, 1.3], ['Lina', 455.9, 4.1], ['Remi', 402.4, .3], ['Yuki', 377.1, .3],
    ['Dasha', 340.6, .8], ['Kosta', 339.8, 3.2], ['Tim', 251.3, .3], ['Foxglove', 207.5, .3], ['Pavel', 180.9, .3]]
};

export function sampleTop(period: OverlayPeriod): { latest: OverlayViewer[]; previous: OverlayViewer[] } {
  const viewers = (gained: boolean) => VIEWERS[period]
    .map(([name, experience, gain]) => ({ twitchUserId: name, displayName: name, experience: gained ? experience : experience - gain }))
    .sort((a, b) => b.experience - a.experience);
  return { latest: viewers(true), previous: viewers(false) };
}
