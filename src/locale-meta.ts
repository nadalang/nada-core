/**
 * Locale metadata — small, hand-curated table for facts about a locale that
 * matter to the rendering layer. Currently the only fact is text direction.
 * RTL locales need bidi-isolate markers around their display strings so the
 * RTL run doesn't visually leak into adjacent LTR tokens (parens, operators,
 * other identifiers).
 *
 * Adding a new locale here is required when supporting RTL or any future
 * locale-direction work. Default (when locale is not listed) is LTR.
 */

export type TextDirection = 'ltr' | 'rtl';

/**
 * BCP-47 locale tags that are written right-to-left. Source: Unicode CLDR.
 * Only the locales NADA currently considers in scope are listed; this is
 * not a comprehensive Unicode locale-direction database.
 */
const RTL_LOCALES = new Set<string>([
  'ar', // Arabic
  'arc', // Aramaic
  'ckb', // Central Kurdish (Sorani)
  'dv', // Divehi
  'fa', // Persian / Farsi
  'he', // Hebrew
  'iw', // Hebrew (legacy code)
  'ji', // Yiddish (legacy code)
  'ks', // Kashmiri
  'ku', // Kurdish (some scripts)
  'mzn', // Mazanderani
  'pnb', // Western Punjabi (Shahmukhi)
  'ps', // Pashto
  'sd', // Sindhi
  'syr', // Syriac
  'ug', // Uyghur
  'ur', // Urdu
  'yi', // Yiddish
]);

export function textDirection(locale: string): TextDirection {
  // Honor the primary language subtag. For "ar-EG" we want "ar".
  const primary = locale.toLowerCase().split('-')[0];
  if (primary === undefined) return 'ltr';
  return RTL_LOCALES.has(primary) ? 'rtl' : 'ltr';
}

/**
 * Unicode bidi-isolate markers. Wrapping a string in FSI...PDI tells the
 * Unicode Bidi Algorithm to treat the wrapped run as a self-contained
 * directional unit — it won't bleed into surrounding LTR characters and the
 * surrounding LTR won't pull characters out of it.
 *
 * Used by the VS Code render path: when we replace an English keyword with
 * an RTL display string, we wrap it so that adjacent operators / parens /
 * identifiers stay in their natural visual position.
 */
export const BIDI_ISOLATE_FIRST_STRONG = '⁨'; // First Strong Isolate
export const BIDI_POP_DIRECTIONAL_ISOLATE = '⁩'; // Pop Directional Isolate

/**
 * Wrap a display string with bidi-isolate markers if the locale is RTL.
 * LTR locales return the display unchanged.
 */
export function isolateForBidi(display: string, locale: string): string {
  if (textDirection(locale) !== 'rtl') return display;
  return `${BIDI_ISOLATE_FIRST_STRONG}${display}${BIDI_POP_DIRECTIONAL_ISOLATE}`;
}
