import { parseMember } from './schema/concepts.js';
import type { ConceptGraph } from './schema/concepts.js';
import type { LanguageStatus } from './schema/languages.js';

/**
 * Per-language ontology profile — what does this language know, what
 * gaps does it have?
 *
 * Three disjoint sets covering every concept in the graph:
 *
 *   - `contributed`: concept ids the language has at least one member in
 *   - `absent`: concept ids the interrogator confirmed are NOT expressed
 *     in this language (with rationale stored in the interrogation file)
 *   - `unknown`: every other concept id — not yet interrogated for this
 *     language. Shrinks as the interrogator runs.
 *
 * For a `planned` language with no extracted members and no interrogation
 * file: `contributed` empty, `absent` empty, `unknown` = full concept set.
 *
 * For a fully-interrogated language: `unknown` empty; `contributed +
 * absent` = full concept set.
 *
 * Per super-family coverage rolls up to a heatmap-friendly view.
 */
export interface LanguageProfile {
  language: string;
  status: LanguageStatus;
  /** Concept ids the language has at least one member in. */
  contributed: Set<string>;
  /** Concept ids interrogator marked absent. */
  absent: Set<string>;
  /** Concept ids not yet interrogated for this language. */
  unknown: Set<string>;
  /** Per super-family coverage: contributed count vs total in family. */
  superFamilyCoverage: Map<string, { contributed: number; total: number }>;
  /** Total concept count. */
  totalConcepts: number;
}

/**
 * Minimal subset of an interrogation file the profile builder needs.
 * Full schema lives in the nada-research interrogator module; we
 * accept a structural shape so this helper stays interrogator-agnostic.
 */
export interface InterrogationLike {
  reverse_pass?: {
    results?: Record<string, { verdict: 'present' | 'absent' | 'unclear' }>;
  };
}

export function getLanguageProfile(
  language: string,
  graph: ConceptGraph,
  options?: { status?: LanguageStatus; interrogation?: InterrogationLike },
): LanguageProfile {
  const contributed = new Set<string>();
  const absent = new Set<string>();
  const unknown = new Set<string>();

  for (const [conceptId, concept] of Object.entries(graph.concepts)) {
    const inLang = concept.members.some((m) => parseMember(m).language === language);
    if (inLang) {
      contributed.add(conceptId);
      continue;
    }
    const interrogationVerdict =
      options?.interrogation?.reverse_pass?.results?.[conceptId]?.verdict;
    if (interrogationVerdict === 'absent') {
      absent.add(conceptId);
    } else if (interrogationVerdict === 'present') {
      // present per interrogation but no member yet — treat as contributed
      // (the next interrogator apply-pass will add the member).
      contributed.add(conceptId);
    } else {
      unknown.add(conceptId);
    }
  }

  const superFamilyCoverage = new Map<string, { contributed: number; total: number }>();
  for (const [conceptId, concept] of Object.entries(graph.concepts)) {
    const family = concept.super_family ?? '_uncategorized';
    const entry = superFamilyCoverage.get(family) ?? { contributed: 0, total: 0 };
    entry.total += 1;
    if (contributed.has(conceptId)) entry.contributed += 1;
    superFamilyCoverage.set(family, entry);
  }

  return {
    language,
    status: options?.status ?? 'planned',
    contributed,
    absent,
    unknown,
    superFamilyCoverage,
    totalConcepts: Object.keys(graph.concepts).length,
  };
}

/**
 * Inverse: for each concept, which languages contribute? Useful for the
 * dashboard's per-concept "languages" column and for the singletons report.
 */
export function getLanguagesPerConcept(graph: ConceptGraph): Map<string, Set<string>> {
  const result = new Map<string, Set<string>>();
  for (const [conceptId, concept] of Object.entries(graph.concepts)) {
    const langs = new Set<string>();
    for (const m of concept.members) langs.add(parseMember(m).language);
    result.set(conceptId, langs);
  }
  return result;
}
