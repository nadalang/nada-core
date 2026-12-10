import type { ConceptGraph, ConceptTranslations } from './schema/concepts.js';
import { parseMember } from './schema/concepts.js';
import type { MappingFile } from './schema/mapping.js';

/**
 * Reverses derive.ts's applyCanonicalCasing — given a canonical and its
 * displayed form, return the lowercase-equivalent that the concept-translation
 * should store. derive.ts will re-apply casing per-member on the way out.
 */
function normalizeDisplay(canonical: string, display: string): string {
  if (canonical.length === 0 || display.length === 0) return display;
  const isAllUpper = canonical === canonical.toUpperCase() && /[A-Z]/.test(canonical);
  if (isAllUpper) return display.toLowerCase();
  const first = canonical[0];
  if (first !== undefined && first === first.toUpperCase() && /[A-Z]/.test(first)) {
    const rest = canonical.slice(1);
    if (rest.length > 0 && rest !== rest.toUpperCase()) {
      // TitleCase canonical — lowercase the first display character so the
      // base can be re-title-cased deterministically by derive.
      const firstDisplay = display[0];
      if (firstDisplay === undefined) return display;
      return firstDisplay.toLowerCase() + display.slice(1);
    }
  }
  return display;
}

export interface BackfillConflict {
  concept: string;
  displaysByMember: Record<string, string>;
}

export interface BackfillResult {
  translations: ConceptTranslations;
  /**
   * Concepts where existing per-language mappings disagree on the right
   * display string. Backfill resolves these by majority vote (with ties
   * broken alphabetically); the human reviewer should look at each.
   */
  conflicts: BackfillConflict[];
  /**
   * Concepts in the graph for which no member had an existing mapping in
   * this locale — these translations stay unset, and the derive layer will
   * fail-to-canonical for them.
   */
  missingFromBackfill: string[];
}

/**
 * Given a concept-graph and a set of per-language mapping files for the same
 * locale, reverse-engineer the concept-level translations that would have
 * produced those mappings.
 *
 * Pure function. Where members of one concept have different displays across
 * mapping files (e.g. python's `def` is `funktion` but javascript's `function`
 * is somehow `funktionn`), the backfill resolves to the most common display
 * and records the disagreement under `conflicts`.
 */
export function backfillConceptTranslations(
  graph: ConceptGraph,
  locale: string,
  perLanguageMappings: MappingFile[],
  options: { version?: string; source?: ConceptTranslations['source'] } = {},
): BackfillResult {
  // Build a lookup: "<lang>:<surface>:<canonical>" → display.
  // Normalize the stored display to lowercase-equivalent of the canonical
  // casing — this lets the derive step re-apply each member's own casing
  // convention without baking SQL's UPPERCASE or Python's TitleCase into the
  // concept-translations file. The "base" is always the lowercase form.
  const memberDisplay = new Map<string, string>();
  for (const m of perLanguageMappings) {
    if (m.locale !== locale) continue;
    for (const [canonical, entry] of Object.entries(m.entries)) {
      memberDisplay.set(
        `${m.language}:${m.surface}:${canonical}`,
        normalizeDisplay(canonical, entry.display),
      );
    }
  }

  const translations: Record<string, { display: string; notes?: string }> = {};
  const conflicts: BackfillConflict[] = [];
  const missing: string[] = [];

  for (const [conceptId, concept] of Object.entries(graph.concepts)) {
    const observed: Record<string, string> = {};
    for (const member of concept.members) {
      // Normalize 2-segment legacy members to 3-segment for the lookup so
      // either form in the graph hits the same mapping file entry.
      const { language: ml, surface: ms, canonical: mc } = parseMember(member);
      const lookupKey = `${ml}:${ms}:${mc}`;
      const display = memberDisplay.get(lookupKey);
      if (display !== undefined) observed[member] = display;
    }

    const uniqueDisplays = new Set(Object.values(observed));
    if (uniqueDisplays.size === 0) {
      missing.push(conceptId);
      continue;
    }
    if (uniqueDisplays.size === 1) {
      const display = Array.from(uniqueDisplays)[0] as string;
      translations[conceptId] = { display };
      continue;
    }
    // Multiple displays for the same concept — resolve by frequency, then by
    // alphabetical order on ties. Record the conflict.
    const freq = new Map<string, number>();
    for (const d of Object.values(observed)) {
      freq.set(d, (freq.get(d) ?? 0) + 1);
    }
    const winner = Array.from(freq.entries()).sort((a, b) => {
      if (b[1] !== a[1]) return b[1] - a[1];
      return a[0].localeCompare(b[0]);
    })[0];
    if (winner === undefined) {
      missing.push(conceptId);
      continue;
    }
    translations[conceptId] = { display: winner[0] };
    conflicts.push({ concept: conceptId, displaysByMember: observed });
  }

  // Note: two concepts CAN share a display string in concept-translations.
  // Bijectivity is enforced per-programming-language at derive time, where
  // it actually matters (a single source file mustn't have two canonicals
  // rendering to the same display).

  const result: BackfillResult = {
    translations: {
      locale,
      version: options.version ?? '0.1.0',
      source: options.source ?? 'backfilled',
      translations,
    },
    conflicts,
    missingFromBackfill: missing.sort(),
  };
  return result;
}
