import { renderNumeral } from './locale-numerals.js';
import { tokenize } from './parser/index.js';
import type { TokenScope } from './parser/index.js';
import type { MappingRegistry } from './registry.js';
import type { ProgLang } from './schema/mapping.js';

export interface ProjectionSpan {
  start: { line: number; column: number };
  end: { line: number; column: number };
  canonical: string;
  display: string;
  /**
   * The FULL (non-abbreviated) localized form when `display` is a clip (e.g. display `srt`,
   * full `sous-routine`); undefined when the brain records no separate full form. Lets the renderer
   * offer a "full form above" annotation in the SAME language as the display word.
   */
  full?: string;
  /**
   * Which surface this span belongs to. The renderer uses this to pick a
   * decoration style (e.g. keyword-colored vs function-call-colored) so the
   * localized text doesn't lose syntax-highlighting cues. `numeral` = a numeric
   * literal re-rendered in the locale's native digit script (paint it like a number).
   */
  surface: 'keywords' | 'stdlib' | 'numeral';
  /**
   * The original token kind from the tokenizer — useful for callers that want
   * finer detail than the surface alone (e.g. distinguishing stdlib_callee
   * from a future stdlib_attribute). `numeral` = a native-digit numeric literal.
   */
  kind: 'keyword' | 'stdlib_callee' | 'numeral';
  /**
   * Visual colour category (tag / attribute / property / keyword …) so the editor overlay can paint
   * the localized word like the token it replaced. Falls back to the surface when the tokenizer
   * didn't tag a finer scope.
   */
  scope: TokenScope;
}

export interface Projection {
  spans: ProjectionSpan[];
}

/**
 * Which tiers of vocabulary to localize. The defaults encode NADA's stance: the language itself
 * (keywords) and its standard library are localized; the user's own code is NOT (a name the author
 * declared, even when it collides with stdlib vocab, stays English unless they opt in). Third-party
 * libraries currently localize via the stdlib surface — a dedicated tier awaits library-surface wiring.
 */
export interface ProjectionOptions {
  /** Localize language keywords (`function`, `if`, …). Default true. */
  keywords?: boolean;
  /** Localize standard-library / builtin calls (`print`, `push`, …). Default true. */
  standardLibrary?: boolean;
  /** Localize the user's OWN declarations used as bare calls. Default false (their code stays English). */
  userCode?: boolean;
  /**
   * Render numeric literals in the locale's native numeral script (e.g. `42` → `٤٢`, `१२३`). Default true
   * (on by default; toggle-able in editors/extensions). A no-op for Latin-digit locales and for non-decimal
   * literals (hex/octal/scientific stay ASCII). Display-only and reversible. See locale-numerals + POLICIES §6.
   */
  numerals?: boolean;
}

/**
 * Projects canonical English source into a stream of (canonical → display) spans
 * for a given target locale. Fails to canonical at every level: unknown locales,
 * unmapped tokens, and parse errors all degrade to producing fewer spans, never
 * to throwing or to emitting wrong content.
 */
export async function projectSource(
  language: ProgLang,
  source: string,
  locale: string,
  registry: MappingRegistry,
  options?: ProjectionOptions,
): Promise<Projection> {
  const localizeKeywords = options?.keywords !== false; // default on
  const localizeStdlib = options?.standardLibrary !== false; // default on
  const localizeUserCode = options?.userCode === true; // default OFF — never touch the user's own code
  const localizeNumerals = options?.numerals !== false; // default on
  const tokens = await tokenize(language, source);
  const spans: ProjectionSpan[] = [];
  for (const token of tokens) {
    // Numeric LITERALS → the locale's native digit script (display-only, reversible; the disk stays
    // canonical ASCII). This fires ONLY on `number` tokens, so digits inside identifiers (`h1`, `vec3`),
    // strings, and comments are never touched (Policy §6's context gate, for free from the tokenizer);
    // renderNumeral itself skips non-decimal literals (hex/octal/binary/scientific). No registry lookup.
    if (token.kind === 'number') {
      if (!localizeNumerals) continue;
      const display = renderNumeral(token.text, locale);
      if (display === token.text) continue; // latn locale / non-decimal / nothing to change
      spans.push({
        start: token.start,
        end: token.end,
        canonical: token.text,
        display,
        surface: 'numeral',
        kind: 'numeral',
        scope: 'number',
      });
      continue;
    }
    // Keyword tokens route to the keywords surface; stdlib-callee tokens
    // (bare-identifier function calls like `print(...)`) route to the
    // stdlib surface. Anything else stays canonical English. Each tier is
    // independently gated, and a stdlib-callee the user DECLARED (token.userBinding)
    // is their own code — skipped unless userCode localization is opted in.
    let surface: 'keywords' | 'stdlib' | undefined;
    if (token.kind === 'keyword') {
      if (!localizeKeywords) continue;
      surface = 'keywords';
    } else if (token.kind === 'stdlib_callee') {
      if (token.userBinding) {
        if (!localizeUserCode) continue; // the user's own `add()` — leave it English by default
      } else if (!localizeStdlib) {
        continue;
      }
      surface = 'stdlib';
    } else continue;

    // Embedded tokens (JS/CSS/JSON inside HTML) carry their own guest language; look them up under
    // THAT surface so embedded JS resolves identically to a standalone .js file. Host tokens have no
    // `language` and fall back to the file's `language`.
    const display = registry.lookup(token.language ?? language, locale, surface, token.text);
    if (display === undefined) continue; // fail-to-canonical
    const full = registry.lookupFull(token.language ?? language, locale, surface, token.text);
    spans.push({
      start: token.start,
      end: token.end,
      canonical: token.text,
      display,
      ...(full !== undefined ? { full } : {}),
      surface,
      kind: token.kind,
      scope: token.scope ?? (surface === 'stdlib' ? 'function' : 'keyword'),
    });
  }
  return { spans };
}
