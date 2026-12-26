import { Language } from './languages';
import { DICTIONARIES, TranslationKey } from './translations';

/** Texts, numbers and plurals of one language. Free of Angular services: the SSR server uses it for link preview images. */
export abstract class LocaleText {
  abstract readonly language: () => Language;
  /** BCP 47 tag for Intl, e.g. "ru-RU". */
  abstract readonly locale: () => string;

  t(key: TranslationKey, params: Record<string, string | number> = {}, language = this.language()): string {
    const value = DICTIONARIES[language][key];
    return value.replace(/\{(\w+)\}/g, (_, name: string) => String(params[name] ?? '{' + name + '}'));
  }
  number(value: number, maximumFractionDigits = 1): string {
    return new Intl.NumberFormat(this.locale(), { maximumFractionDigits }).format(value);
  }
  /** Keeps a formatted date on one line: Intl puts ordinary spaces in it, and the Russian "г." could wrap alone. */
  unbroken(date: string): string {
    return date.replace(/\s/g, '\u00a0');
  }
  duration(minutes: number): string {
    if (minutes > 0 && minutes < 1) return this.t('duration.lessThanMinute');
    const total = Math.max(0, Math.floor(minutes));
    const hours = Math.floor(total / 60);
    return hours ? this.t('duration.hoursMinutes', { hours: this.number(hours, 0), minutes: this.number(total % 60, 0) })
      : this.t('duration.minutes', { minutes: this.number(total, 0) });
  }
  /** Whole hours for long totals, but never "0 h" for someone who was there for some minutes. */
  roughDuration(minutes: number): string {
    return minutes >= 60 ? this.number(Math.floor(minutes / 60), 0) + ' ' + this.t('unit.hours') : this.duration(minutes);
  }
  countLabel(noun: 'streams' | 'games' | 'hours' | 'chatAccounts' | 'uniqueChatAccounts' | 'uniqueViewers' | 'minutes', count: number): string {
    const category = new Intl.PluralRules(this.locale()).select(count);
    const dictionary = DICTIONARIES[this.language()];
    return dictionary[('noun.' + noun + '.' + category) as TranslationKey] || dictionary[('noun.' + noun + '.other') as TranslationKey];
  }
  plural(key: 'streamerCount' | 'dayCount' | 'broadcastDayCount' | 'broadcastCount' | 'recapComparison' | 'streakCount' | 'missedCount' | 'onStreamsCount' | 'breakDays', count: number): string {
    const category = new Intl.PluralRules(this.locale()).select(count);
    const forms = DICTIONARIES[this.language()];
    const form = (key + '.' + category) as TranslationKey;
    return (forms[form] || forms[(key + '.other') as TranslationKey]).replace('{count}', this.number(count, 0));
  }
}
