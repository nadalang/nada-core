/**
 * Numeral localization — re-render the digits of a base-10 QUANTITY in the reader's own numeral script
 * (POLICIES §6; PRINCIPLES §8). Programming-language-INDEPENDENT: keyed on the locale / writing system,
 * never on the programming language. Display-only and reversible — the disk stays canonical ASCII, and
 * `canonicalizeNumeral` is the exact inverse, so localize → save round-trips byte-for-byte.
 *
 * The digit glyphs and per-locale systems are GENERATED from Unicode CLDR (see locale-numerals.generated.ts
 * / scripts/gen-numerals.mjs) — never invented here. `renderNumeral` fires only on a pure decimal literal:
 * hex/octal/binary, scientific, BigInt, and units keep ASCII (fail-to-canonical). It is the caller's job
 * (projectSource) to fire this ONLY on numeric-LITERAL tokens — never on digits inside identifiers
 * (`h1`, `vec3`), strings (emails, phone numbers, dates-as-strings), or comments.
 */
import {
  LOCALE_NUMERAL_SYSTEM,
  NUMERAL_SYSTEMS,
  NUMERALS_DATA_VERSION,
} from './locale-numerals.generated.js';

export { NUMERALS_DATA_VERSION, NUMERAL_SYSTEMS };

// Reverse map: any native digit glyph → ASCII '0'..'9'. Built from EVERY system (including those held
// for native review), since a glyph that reached the buffer must still canonicalize back to ASCII on
// save. Digit glyphs are unique per system (no cross-system collisions), so this is locale-independent
// and unambiguous.
const GLYPH_TO_ASCII: Map<string, string> = (() => {
  const m = new Map<string, string>();
  for (const digits of Object.values(NUMERAL_SYSTEMS)) {
    const g = [...digits]; // codepoint array (astral-safe: Adlam/Osmanya/Garay are outside the BMP)
    for (let i = 0; i < 10 && i < g.length; i++) m.set(g[i] as string, String(i));
  }
  return m;
})();

/**
 * The numbering system to render in this locale's CODE, or `'latn'` (no substitution). Exact match, then
 * primary-subtag fallback so `ar-EG` inherits `ar`. Returns `'latn'` for locales whose native system is
 * Latin, non-positional, or still held for native review.
 */
export function numeralSystem(locale: string): string {
  const exact = LOCALE_NUMERAL_SYSTEM[locale];
  if (exact !== undefined) return exact;
  const primary = locale.toLowerCase().split('-')[0] as string;
  return LOCALE_NUMERAL_SYSTEM[primary] ?? 'latn';
}

// A pure base-10 literal: an integer or simple decimal, ASCII underscores allowed as digit-group
// separators. Excludes hex (`0xFF`), octal (`0o17`), binary (`0b1010`), scientific (`1e10`), BigInt
// (`10n`), and units (`100px`) — those keep ASCII (Policy §6: only base-10 QUANTITIES; boundary shapes
// fail-to-canonical). The `.` and `_` are preserved verbatim; only the 0-9 digits are re-rendered.
const PURE_DECIMAL = /^[0-9][0-9_]*(?:\.[0-9_]+)?$/;

/**
 * Render a numeric-LITERAL string in the locale's native digits (display only). Maps only ASCII 0-9, and
 * only for a pure decimal literal; returns the text unchanged for Latin locales or non-decimal shapes.
 */
export function renderNumeral(text: string, locale: string): string {
  const sys = numeralSystem(locale);
  if (sys === 'latn') return text;
  const digits = NUMERAL_SYSTEMS[sys];
  if (digits === undefined || !PURE_DECIMAL.test(text)) return text;
  const glyphs = [...digits];
  let out = '';
  for (const ch of text) {
    const d = ch.charCodeAt(0) - 48; // '0' = 48
    out += d >= 0 && d <= 9 ? (glyphs[d] as string) : ch;
  }
  return out;
}

/**
 * Inverse of `renderNumeral`: map any native digit glyph back to ASCII 0-9. Locale-independent, so the
 * save/canonicalize path round-trips regardless of which locale rendered the buffer.
 */
export function canonicalizeNumeral(text: string): string {
  let out = '';
  for (const ch of text) out += GLYPH_TO_ASCII.get(ch) ?? ch;
  return out;
}
