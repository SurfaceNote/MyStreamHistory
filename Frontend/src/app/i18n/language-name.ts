/**
 * Display name of a stream language code as Twitch reports it ("ru", "zh-hk", "other"), in the UI locale.
 * Returns null for "other" and for codes the runtime does not know, so the caller can pick its own wording.
 */
export function streamLanguageName(code: string, uiLocale: string): string | null {
  if (!code || code === 'other') return null;
  try {
    const name = new Intl.DisplayNames([uiLocale], { type: 'language', fallback: 'none' }).of(code);
    return name ? name.charAt(0).toLocaleUpperCase(uiLocale) + name.slice(1) : null;
  } catch {
    return null;
  }
}

/** Flag of the country a Twitch stream language is named after; languages of many countries (Arabic, sign language) have none. */
const FLAGS: Record<string, string> = {
  en: 'gb', ru: 'ru', cs: 'cz', de: 'de', es: 'es', id: 'id', ca: 'ca', da: 'dk', fr: 'fr', it: 'it', hu: 'hu', nl: 'nl', no: 'no', nb: 'no',
  pl: 'pl', pt: 'pt', ro: 'ro', sk: 'sk', fi: 'fi', sv: 'se', vi: 'vn', tr: 'tr', tl: 'ph', el: 'gr', bg: 'bg', uk: 'ua', ms: 'my', hi: 'in',
  th: 'th', zh: 'cn', 'zh-hk': 'hk', ja: 'jp', ko: 'kr'
};

export function streamLanguageFlag(code: string | null | undefined): string | null {
  const key = code?.toLowerCase() ?? '';
  const flag = FLAGS[key] ?? FLAGS[key.split('-')[0]];
  return flag ? `/images/flags/${flag}.svg` : null;
}
