import { parseMember } from './schema/concepts.js';
import type { ConceptGraph } from './schema/concepts.js';
import type { Surface } from './schema/mapping.js';

/**
 * A scope is the unit within which bijectivity must hold. It is the same
 * tuple the derive layer uses as a per-file scope: `(language, surface,
 * library?)`. Two distinct concepts whose members both live in a single
 * scope must translate to distinct displays — otherwise the reverse
 * mapping (display → canonical) is ambiguous within a source file.
 *
 * The scope key is the canonical string representation used by maps. The
 * empty-string library slot represents non-library surfaces.
 */
export interface Scope {
  language: string;
  surface: Surface;
  library?: string;
}

export type ScopeKey = string;

export function scopeKey(scope: Scope): ScopeKey {
  return `${scope.language}|${scope.surface}|${scope.library ?? ''}`;
}

export function parseScopeKey(key: ScopeKey): Scope {
  const [language, surface, library] = key.split('|') as [string, Surface, string];
  return library === '' ? { language, surface } : { language, surface, library };
}

/** Pretty-print a scope for prompts and error messages. */
export function formatScope(scope: Scope): string {
  if (scope.library !== undefined) return `${scope.language}:${scope.surface}:${scope.library}`;
  return `${scope.language}:${scope.surface}`;
}

/**
 * Return every distinct scope a concept participates in — one per
 * (language, surface, library?) tuple represented in its members.
 *
 * A concept can live in multiple scopes simultaneously. Example:
 * `py_stdlib_abs` with members `python:stdlib:abs` + `python:library:numpy:abs`
 * lives in both `python:stdlib` and `python:library:numpy`. A translation
 * for this concept must be distinct from siblings in BOTH scopes.
 */
export function getConceptScopes(concept: { members: string[] }): Scope[] {
  const seen = new Set<ScopeKey>();
  const result: Scope[] = [];
  for (const member of concept.members) {
    const { language, surface, library } = parseMember(member);
    const s: Scope = library === undefined ? { language, surface } : { language, surface, library };
    const k = scopeKey(s);
    if (seen.has(k)) continue;
    seen.add(k);
    result.push(s);
  }
  return result;
}

/**
 * For a single concept, return every OTHER concept that shares at least one
 * scope with it. The result is grouped by scope so callers can reason about
 * the sibling set per scope independently.
 *
 * "Sibling" = different concept, same scope. These are the concepts that
 * must NOT share a display string in the target locale.
 */
export function getScopedSiblings(
  conceptId: string,
  graph: ConceptGraph,
): Map<ScopeKey, Set<string>> {
  const targetConcept = graph.concepts[conceptId];
  if (targetConcept === undefined) return new Map();
  const targetScopes = new Set(getConceptScopes(targetConcept).map(scopeKey));
  if (targetScopes.size === 0) return new Map();

  const result = new Map<ScopeKey, Set<string>>();
  for (const sk of targetScopes) result.set(sk, new Set());

  for (const [otherId, other] of Object.entries(graph.concepts)) {
    if (otherId === conceptId) continue;
    for (const member of other.members) {
      const { language, surface, library } = parseMember(member);
      const k =
        library === undefined
          ? scopeKey({ language, surface })
          : scopeKey({ language, surface, library });
      if (targetScopes.has(k)) result.get(k)?.add(otherId);
    }
  }
  return result;
}

/**
 * Precompute every concept's per-scope sibling set in one pass over the
 * graph. Useful for the orchestrator, which needs sibling info for every
 * concept it's about to translate.
 *
 * Returns: conceptId → (scopeKey → Set<sibling conceptId>).
 */
export function buildSiblingIndex(
  graph: ConceptGraph,
): Map<string, Map<ScopeKey, Set<string>>> {
  // First pass: bucket concept ids by scope.
  const byScope = new Map<ScopeKey, Set<string>>();
  const conceptScopes = new Map<string, Set<ScopeKey>>();
  for (const [conceptId, concept] of Object.entries(graph.concepts)) {
    const scopes = new Set(getConceptScopes(concept).map(scopeKey));
    conceptScopes.set(conceptId, scopes);
    for (const sk of scopes) {
      const bucket = byScope.get(sk) ?? new Set<string>();
      bucket.add(conceptId);
      byScope.set(sk, bucket);
    }
  }
  // Second pass: for each concept, intersect its scopes with the bucket
  // memberships, dropping itself.
  const result = new Map<string, Map<ScopeKey, Set<string>>>();
  for (const [conceptId, scopes] of conceptScopes) {
    const perScope = new Map<ScopeKey, Set<string>>();
    for (const sk of scopes) {
      const all = byScope.get(sk) ?? new Set();
      const siblings = new Set<string>();
      for (const id of all) if (id !== conceptId) siblings.add(id);
      perScope.set(sk, siblings);
    }
    result.set(conceptId, perScope);
  }
  return result;
}

/**
 * A collision is two-or-more DISTINCT concepts that translate to the same
 * display within at least one shared scope. Aliases — same concept, multiple
 * members — are never collisions even though they share a display by design.
 */
export interface ScopeCollision {
  scope: Scope;
  display: string;
  conceptIds: string[];
}

/**
 * Walk a translation set + concept graph and surface every real collision.
 *
 * A real collision means: two distinct concept ids translate to the same
 * display, and at least one scope contains both concepts. This is the exact
 * condition the derive layer would reject at file-write time.
 *
 * The result is deterministically ordered: by scope key, then display, then
 * concept ids ascending — so reports and tests can compare against fixtures.
 */
export function findCollisions(
  translations: Record<string, { display: string }>,
  graph: ConceptGraph,
): ScopeCollision[] {
  // Bucket concept ids by (scope, display).
  const buckets = new Map<string, { scope: Scope; display: string; conceptIds: Set<string> }>();
  for (const [conceptId, entry] of Object.entries(translations)) {
    const concept = graph.concepts[conceptId];
    if (concept === undefined) continue;
    for (const scope of getConceptScopes(concept)) {
      const bucketKey = `${scopeKey(scope)}::${entry.display}`;
      const bucket = buckets.get(bucketKey) ?? {
        scope,
        display: entry.display,
        conceptIds: new Set<string>(),
      };
      bucket.conceptIds.add(conceptId);
      buckets.set(bucketKey, bucket);
    }
  }
  const collisions: ScopeCollision[] = [];
  for (const { scope, display, conceptIds } of buckets.values()) {
    if (conceptIds.size < 2) continue;
    collisions.push({
      scope,
      display,
      conceptIds: Array.from(conceptIds).sort(),
    });
  }
  collisions.sort((a, b) => {
    const sa = scopeKey(a.scope);
    const sb = scopeKey(b.scope);
    if (sa !== sb) return sa < sb ? -1 : 1;
    if (a.display !== b.display) return a.display < b.display ? -1 : 1;
    return 0;
  });
  return collisions;
}

/**
 * Build a per-scope glossary view from a flat translations map. For each
 * scope, list the translated concepts that live in it with their displays.
 *
 * This is the structure the concept-generator prompt needs to enforce
 * sibling distinctness: "in scope python:library:numpy, these displays are
 * already taken — pick something else."
 *
 * Concepts the caller is *about to translate* should be omitted from the
 * `translations` map so they don't appear as "taken".
 */
export function buildScopedGlossary(
  translations: Record<string, { display: string }>,
  graph: ConceptGraph,
): Map<ScopeKey, Array<{ conceptId: string; display: string }>> {
  const out = new Map<ScopeKey, Array<{ conceptId: string; display: string }>>();
  for (const [conceptId, entry] of Object.entries(translations)) {
    const concept = graph.concepts[conceptId];
    if (concept === undefined) continue;
    for (const scope of getConceptScopes(concept)) {
      const sk = scopeKey(scope);
      const arr = out.get(sk) ?? [];
      arr.push({ conceptId, display: entry.display });
      out.set(sk, arr);
    }
  }
  // Stable order so prompts hash the same way for cache hits.
  for (const arr of out.values()) {
    arr.sort((a, b) => a.conceptId.localeCompare(b.conceptId));
  }
  return out;
}
