// Graph-driven embedding registry.
//
// Single source of truth for "which guest surfaces can a host file contain, and how" — read from the
// committed transitive closure (embedding.resolved.json, produced in the nadalang/pipeline repo and
// copied here as closure.json). The parser consults this to decide whether to ATTEMPT an embedded-region
// handoff; the extension consults it to know which surfaces a file may localize beyond its own.
//
// To refresh after editing the graph (in nadalang/pipeline):
//   python3 1-languages/embedding/closure.py
//   cp 1-languages/embedding/embedding.resolved.json <this repo>/src/embedding/closure.json
//
// Mechanism semantics (how the plugin must bridge each edge):
//   re-tokenize  — re-parse a FULL guest document with the guest grammar
//   subgrammar   — re-parse with a SUBSET of the guest grammar (e.g. a CSS selector, not a stylesheet)
//   vocab-lookup — keep the host grammar, resolve a fixed token set against the guest vocab
//   heuristic    — a recognized API string-arg that is LIKELY the guest (lowest trust)
import closure from './closure.json' with { type: 'json' };
import type { ProgLang } from '../schema/mapping.js';

export type EmbeddingMechanism = 're-tokenize' | 'subgrammar' | 'vocab-lookup' | 'heuristic';

export interface EmbeddingEdge {
  host: string;
  guest: string;
  derivation: string;
  status: string;
  confidence: string;
  mechanism: EmbeddingMechanism;
  via?: string;
  source?: string;
}

const EDGES = (closure as { edges: EmbeddingEdge[] }).edges;

// host -> guest -> edge (native edge wins; '*' guests are kept under the literal key '*')
const BY_HOST = new Map<string, Map<string, EmbeddingEdge>>();
for (const e of EDGES) {
  let m = BY_HOST.get(e.host);
  if (m === undefined) {
    m = new Map();
    BY_HOST.set(e.host, m);
  }
  // prefer a native edge over an inherited one when both resolve the same guest
  const prev = m.get(e.guest);
  if (prev === undefined || (prev.derivation !== 'native' && e.derivation === 'native')) {
    m.set(e.guest, e);
  }
}

/** Every guest surface a host file may contain (transitive closure), with how to bridge each. */
export function embeddedGuests(host: ProgLang | string): EmbeddingEdge[] {
  return [...(BY_HOST.get(host)?.values() ?? [])];
}

/** Is `guest` embeddable inside `host` per the graph? (`'*'` dynamic guests excluded.) */
export function hasGuest(host: ProgLang | string, guest: ProgLang | string): boolean {
  return BY_HOST.get(host)?.has(guest) ?? false;
}

/** The edge for a specific host→guest pair, or undefined. */
export function edgeFor(
  host: ProgLang | string,
  guest: ProgLang | string,
): EmbeddingEdge | undefined {
  return BY_HOST.get(host)?.get(guest);
}

/** All host surfaces that can embed at least one guest. */
export function embeddingHosts(): string[] {
  return [...BY_HOST.keys()];
}
