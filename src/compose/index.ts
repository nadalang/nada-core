/**
 * NADA identifier composer — the runtime-composed recomposition engine.
 *
 * Turns a canonical English code identifier (`getUserById`, `userList`, `database`) into its localized
 * display for a target locale, computed ON DEMAND. `compose = brain vocabulary (atoms) + research rules (glue)`:
 *   - the RULES + OVERRIDES tables shipped here are tiny and come from the composition research;
 *   - the MORPHEME ATOMS come from THE BRAIN (mappings.json) — the same 2.96M-entry localized vocabulary the
 *     IDE/API already load. They are NOT bundled here and NEVER hand-curated; the caller injects them
 *     (see `buildMorphemeIndex`). The infinite identifier x locale cross-product is never materialized.
 *
 * Three tiers, in order:
 *   1. override — a researched + adversarially-verified (+ native-review-remediated) shipping term; the
 *      per-locale CONVENTION is baked in (often "ship the English/loanword", e.g. Japanese).
 *   2. rule     — a NOVEL identifier: split into morphemes, resolve each against the injected brain atoms,
 *      apply the locale's rule (order + linker + separator + simple ops). Best-effort; flagged; also flagged
 *      when the locale needs an FST (case, construct-state, sandhi) the rule tier can't do.
 *   3. fallback — keep the English source (safe + reversible), or for a divergent script/dialect variant.
 *
 * Consistency across surfaces = every surface calling THIS function over the SAME rules + the SAME brain.
 * Doctrine: locale-profiles/composition/RECOMPOSITION.md + COMPOSE-INTEGRATION.md.
 */
import { RULES, OVERRIDES, ALIASES, DIVERGENT_ROWS, COMPOSE_DATA_VERSION, type LocaleRule } from './data.generated.js';
import type { MappingFile } from '../schema/mapping.js';

export { COMPOSE_DATA_VERSION, RULES, type LocaleRule };

export type ComposeTier = 'override' | 'rule' | 'fallback';

export interface ComposeResult {
  /** The localized term to display for this identifier in this locale. */
  term: string;
  /** How it was produced: a vetted stored term, a runtime rule-composition, or an English fallback. */
  tier: ComposeTier;
  /** The base language whose rule/vocabulary governed the result (script variants resolve to their base). */
  locale: string;
  /** True when the result is best-effort and a native / FST pass would improve it. */
  needsReview: boolean;
  /** Human-readable reason; present on rule/fallback tiers. */
  note?: string;
}

/** A source of localized morpheme atoms for ONE locale: canonical English morpheme -> its localized form.
 *  Either a plain map (from `buildMorphemeIndex`) or a resolver function. This is the BRAIN, injected. */
export type MorphemeSource = Record<string, string> | ((canonical: string) => string | undefined);

const DIVERGENT = new Set<string>(DIVERGENT_ROWS);

/** Resolve a requested locale (possibly a script row like `kk-Arab`) to the base language whose rule governs it. */
export function resolveLocale(locale: string): { base: string; divergent: boolean } {
  if (DIVERGENT.has(locale)) return { base: locale, divergent: true };
  if (RULES[locale] !== undefined) return { base: locale, divergent: false };
  const alias = ALIASES[locale];
  if (alias !== undefined) return { base: alias, divergent: false };
  return { base: locale.split('-')[0] ?? locale, divergent: false };
}

/**
 * Split an identifier into lowercase English morpheme parts.
 * Marked seams (camelCase / PascalCase / snake / kebab / dotted) split for free. `decompose` — the
 * `composed_of` table from the sense graph (`database → [data, base]`) — additionally expands solid
 * lexical compounds that carry no orthographic seam, so `database` segments like `dataBase` would.
 */
export function splitIdentifier(identifier: string, decompose?: Record<string, string[]>): string[] {
  const parts = identifier
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .replace(/([A-Z]+)([A-Z][a-z])/g, '$1 $2')
    .replace(/[_.\-]+/g, ' ')
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .map((s) => s.toLowerCase());
  if (decompose === undefined) return parts;
  return parts.flatMap((p) => decompose[p] ?? [p]); // one-level expansion; atoms are not re-expanded
}

/**
 * Derive the per-locale morpheme atom index from the BRAIN (the loaded mapping files). One localized form
 * per (locale, canonical), most-frequent wins across languages/surfaces. The IDE/API call this ONCE on the
 * brain they already load; the composer then reads atoms from it. No hand-curation, no separate vocabulary.
 */
export function buildMorphemeIndex(files: MappingFile[]): Record<string, Record<string, string>> {
  const votes: Record<string, Record<string, Record<string, number>>> = {}; // locale -> canonical -> display -> count
  for (const file of files) {
    const perLoc = (votes[file.locale] ??= {});
    for (const [canonical, entry] of Object.entries(file.entries)) {
      const perCanon = (perLoc[canonical] ??= {});
      perCanon[entry.display] = (perCanon[entry.display] ?? 0) + 1;
    }
  }
  const index: Record<string, Record<string, string>> = {};
  for (const [locale, canons] of Object.entries(votes)) {
    const m: Record<string, string> = {};
    for (const [canonical, displays] of Object.entries(canons)) {
      let best = '';
      let bestN = -1;
      for (const [display, n] of Object.entries(displays)) {
        if (n > bestN) {
          best = display;
          bestN = n;
        }
      }
      m[canonical] = best;
    }
    index[locale] = m;
  }
  return index;
}

function atom(source: MorphemeSource | undefined, canonical: string): string | undefined {
  if (source === undefined) return undefined;
  return typeof source === 'function' ? source(canonical) : source[canonical];
}

function ruleCompose(localized: string[], rule: LocaleRule): string {
  let words = [...localized];
  // English identifiers are head-final (last part is the head). Reorder for head-first targets.
  // `mixed` (Slavic noun+genitive: "list of users") is also head-first for this construction.
  const headFirst = rule.order === 'head-initial' || rule.order === 'mixed';
  if (headFirst) {
    const head = words[words.length - 1]!;
    words = [head, ...words.slice(0, -1)];
  }
  if (rule.ops.includes('lowercase_tail')) {
    words = words.map((w, i) => (i === 0 ? w : w.toLowerCase()));
  }
  let sep = rule.sep;
  // A short separate-word linker (Spanish "de", Tagalog "ng") goes after the head — and FORCES spacing.
  const linker = rule.linker !== '' && /^[a-z]{1,3}$/.test(rule.linker) ? rule.linker : '';
  if (linker !== '' && headFirst && words.length > 1) {
    words = [words[0]!, linker, ...words.slice(1)];
    sep = ' ';
  }
  return words.join(sep);
}

/**
 * Localize a canonical English code identifier into `locale`, computed on demand. Never throws.
 * @param morphemes the locale's brain atoms (from `buildMorphemeIndex(...)[base]`). Required for the rule
 *   tier (novel identifiers); without it only the override + fallback tiers are available.
 */
export function composeIdentifier(
  identifier: string,
  locale: string,
  morphemes?: MorphemeSource,
  decompose?: Record<string, string[]>,
): ComposeResult {
  const { base, divergent } = resolveLocale(locale);

  if (divergent) {
    return {
      term: identifier,
      tier: 'fallback',
      locale: base,
      needsReview: true,
      note: 'divergent script/dialect variant — needs its own rule, not the base language rule',
    };
  }

  // Tier 1 — override: researched + verified (+ remediated) vocabulary, convention baked in.
  const overrideForLocale = OVERRIDES[base];
  const override = overrideForLocale === undefined ? undefined : overrideForLocale[identifier];
  if (override !== undefined) {
    return { term: override, tier: 'override', locale: base, needsReview: false };
  }

  // Tier 2 — rule compose: a NOVEL identifier, built from BRAIN atoms + the locale rule.
  const rule = RULES[base];
  if (rule !== undefined && morphemes !== undefined) {
    const parts = splitIdentifier(identifier, decompose);
    const localized = parts.map((p) => atom(morphemes, p));
    if (parts.length > 0 && localized.every((x): x is string => x !== undefined)) {
      return {
        term: ruleCompose(localized, rule),
        tier: 'rule',
        locale: base,
        needsReview: true,
        note: rule.needsFst
          ? 'composed from brain atoms; locale needs an FST for full morphological correctness'
          : 'composed from brain atoms (best-effort)',
      };
    }
  }

  // Tier 3 — fallback: keep the English source (safe + reversible).
  return {
    term: identifier,
    tier: 'fallback',
    locale: base,
    needsReview: true,
    note:
      RULES[base] === undefined
        ? 'no rule for this locale'
        : morphemes === undefined
          ? 'no brain atoms supplied for the rule tier'
          : 'brain has no atom for one of the morphemes',
  };
}

/** Locales for which at least one composition rule is loaded (base languages, 136). */
export function supportedLocales(): string[] {
  return Object.keys(RULES);
}
