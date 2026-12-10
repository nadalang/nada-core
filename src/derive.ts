import { parseMember } from './schema/concepts.js';
import type { ConceptGraph, ConceptTranslations } from './schema/concepts.js';
import type { MappingFile, ProgLang, Surface } from './schema/mapping.js';
import { PROG_LANGS } from './schema/mapping.js';

export interface DerivedMappingFile extends MappingFile {
  /**
   * The concept ids each entry was derived from. Useful for tracing why a given
   * canonical-keyword has the display string it does — and for invalidating
   * derived files when concept translations change.
   */
  derivedFromConcepts: Record<string, string>;
}

export interface DeriveResult {
  mappings: DerivedMappingFile[];
  /**
   * Members that exist in the concept-graph but whose concept has no
   * translation in this locale — these canonicals fail to canonical by
   * deliberate omission, not by error. Listed so the human reviewer can
   * see exactly what's missing.
   */
  untranslatedMembers: string[];
}

/**
 * Derive per-language mapping files from a concept-graph and one locale's
 * concept-translations.
 *
 * The output is one MappingFile per programming language with at least one
 * member in the concept graph. Each MappingFile's `entries` map canonical →
 * display by joining concept_graph.members against translations.
 *
 * This is a pure function: same inputs → identical outputs. The CI check
 * `derive produces what's checked in` is the invariant that keeps the
 * concept layer as the source of truth.
 */
export function deriveMappings(
  graph: ConceptGraph,
  translations: ConceptTranslations,
): DeriveResult {
  // English is identity per-language: each canonical renders as itself. The
  // concept layer can't represent this directly (one concept, many canonicals,
  // one display) so we short-circuit. Two SQL canonicals like WHEN and CASE
  // belong to the same concept conceptually but must render distinctly in
  // English source code.
  if (translations.locale === 'en') return deriveEnglishIdentity(graph);

  // Group members by (programming language, surface, library?). Different
  // (surface, library?) combinations of the same language go to different
  // mapping files and have INDEPENDENT bijectivity — Python's `for` (keyword)
  // and a hypothetical Python `for` (stdlib helper) and matplotlib's `scatter`
  // and plotly's `scatter` all live in separate files, so reverse-mapping is
  // unambiguous given a (language, surface, library?) context.
  type Builder = {
    entries: Record<string, { display: string; notes?: string }>;
    derivedFromConcepts: Record<string, string>;
  };
  type Key = `${ProgLang}|${Surface}|${string}`; // library is "" for non-library surfaces
  const byLanguageSurfaceLibrary = new Map<Key, Builder>();
  const untranslated: string[] = [];

  for (const [conceptId, concept] of Object.entries(graph.concepts)) {
    const translation = translations.translations[conceptId];
    if (translation === undefined) {
      for (const member of concept.members) untranslated.push(member);
      continue;
    }
    for (const member of concept.members) {
      const { language, surface, library, canonical } = parseMember(member);
      if (!(PROG_LANGS as readonly string[]).includes(language)) continue;
      const lang = language as ProgLang;
      const key: Key = `${lang}|${surface}|${library ?? ''}`;
      let builder = byLanguageSurfaceLibrary.get(key);
      if (builder === undefined) {
        builder = { entries: {}, derivedFromConcepts: {} };
        byLanguageSurfaceLibrary.set(key, builder);
      }
      const cased = applyCanonicalCasing(canonical, translation.display);
      const entry: { display: string; notes?: string } = { display: cased };
      if (translation.notes !== undefined) entry.notes = translation.notes;
      builder.entries[canonical] = entry;
      builder.derivedFromConcepts[canonical] = conceptId;
    }
  }

  const mappings: DerivedMappingFile[] = [];
  const bijectivityViolations: string[] = [];
  for (const [key, builder] of byLanguageSurfaceLibrary) {
    const [language, surface, libraryStr] = key.split('|') as [ProgLang, Surface, string];
    const library = libraryStr === '' ? undefined : libraryStr;
    // Per-(language, surface, library?) bijectivity: assert each derived
    // display is unique within this scope, with one exception — two
    // canonicals derived from the SAME concept are intentional aliases
    // (e.g. numpy.abs + numpy.absolute → same function, same translation;
    // plotext.hline + plotext.horizontal_line → same alias). Those are
    // allowed to share a display; the editor disambiguates via the source
    // canonical when going back.
    const displayToCanonical = new Map<string, string>();
    for (const [canonical, entry] of Object.entries(builder.entries)) {
      const existing = displayToCanonical.get(entry.display);
      if (existing !== undefined && existing !== canonical) {
        const sameConcept =
          builder.derivedFromConcepts[existing] === builder.derivedFromConcepts[canonical];
        if (!sameConcept) {
          const scopeLabel = library ? `${language} ${surface}:${library}` : `${language} ${surface}`;
          bijectivityViolations.push(
            `${scopeLabel}: display "${entry.display}" maps to both "${existing}" (concept ${builder.derivedFromConcepts[existing]}) and "${canonical}" (concept ${builder.derivedFromConcepts[canonical]})`,
          );
        }
      }
      displayToCanonical.set(entry.display, canonical);
    }
    const file: DerivedMappingFile = {
      $schema: '../../schema.json',
      language,
      locale: translations.locale,
      surface,
      version: translations.version,
      source: 'pipeline',
      entries: builder.entries,
      derivedFromConcepts: builder.derivedFromConcepts,
    };
    if (library !== undefined) file.library = library;
    if (translations.confidence !== undefined) file.confidence = translations.confidence;
    mappings.push(file);
  }
  if (bijectivityViolations.length > 0) {
    throw new Error(
      `derive produced ${bijectivityViolations.length} per-(language, surface, library?) bijectivity violations:\n  ${bijectivityViolations.join('\n  ')}`,
    );
  }
  return { mappings, untranslatedMembers: untranslated };
}

function deriveEnglishIdentity(graph: ConceptGraph): DeriveResult {
  type Builder = {
    entries: Record<string, { display: string }>;
    derivedFromConcepts: Record<string, string>;
  };
  type Key = `${ProgLang}|${Surface}|${string}`;
  const byLanguageSurfaceLibrary = new Map<Key, Builder>();
  for (const [conceptId, concept] of Object.entries(graph.concepts)) {
    for (const member of concept.members) {
      const { language, surface, library, canonical } = parseMember(member);
      if (!(PROG_LANGS as readonly string[]).includes(language)) continue;
      const lang = language as ProgLang;
      const key: Key = `${lang}|${surface}|${library ?? ''}`;
      let builder = byLanguageSurfaceLibrary.get(key);
      if (builder === undefined) {
        builder = { entries: {}, derivedFromConcepts: {} };
        byLanguageSurfaceLibrary.set(key, builder);
      }
      builder.entries[canonical] = { display: canonical };
      builder.derivedFromConcepts[canonical] = conceptId;
    }
  }
  const mappings: DerivedMappingFile[] = Array.from(byLanguageSurfaceLibrary).map(
    ([key, builder]) => {
      const [language, surface, libraryStr] = key.split('|') as [ProgLang, Surface, string];
      const library = libraryStr === '' ? undefined : libraryStr;
      const file: DerivedMappingFile = {
        $schema: '../../schema.json',
        language,
        locale: 'en',
        surface,
        version: '0.1.0',
        source: 'pipeline',
        entries: builder.entries,
        derivedFromConcepts: builder.derivedFromConcepts,
      };
      if (library !== undefined) file.library = library;
      return file;
    },
  );
  return { mappings, untranslatedMembers: [] };
}

/**
 * Apply the canonical token's casing convention to a base display string.
 *
 * The concept-translation layer stores a base translation in its natural
 * locale casing — typically lowercase ("und", "nichts", "wo"). But the same
 * concept's members may have different casing conventions:
 *
 *   - SQL keywords are ALL UPPERCASE by convention: AND → UND, NULL → NICHTS
 *   - Python's True/False/None are TitleCase by tradition: True → Wahr
 *   - Most other keywords are lowercase: python:and → und, kotlin:if → wenn
 *
 * Rather than store three variants per concept-translation, we infer the
 * casing convention from the canonical and apply it at derive time.
 *
 * The rule:
 *   - canonical is all uppercase (e.g. "AND")     → uppercase the display
 *   - canonical starts uppercase and has lower    → title-case the display
 *     letters somewhere (e.g. "True")
 *   - otherwise                                   → leave as-is
 */
export function applyCanonicalCasing(canonical: string, display: string): string {
  if (canonical.length === 0 || display.length === 0) return display;
  const isUpper = (s: string): boolean => s === s.toUpperCase() && /[A-Z]/.test(s);
  if (isUpper(canonical)) return display.toUpperCase();
  // Title case: first char uppercase, at least one subsequent lowercase letter.
  const first = canonical[0];
  if (first !== undefined && first === first.toUpperCase() && /[A-Z]/.test(first)) {
    const rest = canonical.slice(1);
    if (rest.length > 0 && rest !== rest.toUpperCase()) {
      // Title case the display by uppercasing its first letter; preserve the rest.
      const firstDisplay = display[0];
      if (firstDisplay === undefined) return display;
      return firstDisplay.toUpperCase() + display.slice(1);
    }
  }
  return display;
}

/**
 * Sort mapping entries alphabetically by canonical key so derive output is
 * deterministic across runs. (Object.entries() order is technically
 * insertion-order; this guards against non-determinism leaking in.)
 */
export function sortedEntries<V>(entries: Record<string, V>): Record<string, V> {
  const out: Record<string, V> = {};
  for (const k of Object.keys(entries).sort()) {
    out[k] = entries[k] as V;
  }
  return out;
}
