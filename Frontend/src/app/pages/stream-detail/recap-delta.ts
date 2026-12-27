import { LocaleText } from '../../i18n/locale-text';
import { StreamRecap } from '../../models/stream-recap.model';

/** "35 min longer than usual"; small differences read as usual. */
export function durationDelta(locale: LocaleText, recap: StreamRecap): string {
  if (recap.averageDurationMinutes == null || recap.isLive) return '';
  const delta = recap.durationMinutes - recap.averageDurationMinutes;
  if (Math.abs(delta) < Math.max(10, recap.averageDurationMinutes * 0.1)) return locale.t('recap.asUsual');
  return locale.t(delta > 0 ? 'recap.longer' : 'recap.shorter', { value: locale.duration(Math.abs(delta)) });
}

export function countDelta(locale: LocaleText, value: number, average: number | null): string {
  if (average == null) return '';
  const delta = Math.round((value - average) * 10) / 10;
  if (Math.abs(delta) < 1) return locale.t('recap.asUsual');
  return locale.t(delta > 0 ? 'recap.moreThanUsual' : 'recap.fewerThanUsual', { value: locale.number(Math.abs(delta), 0) });
}
