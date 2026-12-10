import { describe, expect, it } from 'vitest';
import type { ConceptGraph } from './schema/concepts.js';
import {
  buildScopedGlossary,
  buildSiblingIndex,
  findCollisions,
  formatScope,
  getConceptScopes,
  getScopedSiblings,
  scopeKey,
} from './scope.js';

const graph: ConceptGraph = {
  version: '0.1.0',
  concepts: {
    // Pure stdlib concept also exposed by numpy under two aliased canonicals.
    // Lives in TWO scopes simultaneously: python:stdlib and python:library:numpy.
    py_stdlib_abs: {
      description: 'Return the absolute value of the argument.',
      members: [
        'python:stdlib:abs',
        'python:library:numpy:abs',
        'python:library:numpy:absolute',
      ],
    },
    // Pure library concept — lives ONLY in python:library:numpy.
    np_array: {
      description: 'Create a numpy array.',
      members: ['python:library:numpy:array'],
    },
    // Sibling of np_array in the numpy scope.
    np_asarray: {
      description: 'Convert input to a numpy array without copying when possible.',
      members: ['python:library:numpy:asarray'],
    },
    // Lives in pandas — different scope from numpy.
    pd_merge: {
      description: 'Database-style join of two DataFrames.',
      members: ['python:library:pandas:merge'],
    },
    // Sibling of pd_merge in pandas scope (DIFFERENT semantics from merge).
    pd_join: {
      description: 'Join columns of another DataFrame on index or key column.',
      members: ['python:library:pandas:join'],
    },
    // Cross-language concept — same scope-shape for each language.
    conditional_branch: {
      description: 'Branch taken only when a condition holds.',
      members: ['python:keywords:if', 'kotlin:keywords:if', 'swift:keywords:if'],
    },
  },
};

describe('getConceptScopes', () => {
  it('returns one scope for a single-member concept', () => {
    const scopes = getConceptScopes(graph.concepts.np_array as ConceptGraph['concepts'][string]);
    expect(scopes).toEqual([{ language: 'python', surface: 'library', library: 'numpy' }]);
  });

  it('returns multiple scopes when a concept spans stdlib and a library', () => {
    const scopes = getConceptScopes(
      graph.concepts.py_stdlib_abs as ConceptGraph['concepts'][string],
    );
    const keys = new Set(scopes.map(scopeKey));
    expect(keys).toEqual(new Set(['python|stdlib|', 'python|library|numpy']));
  });

  it('dedupes scopes when multiple members share one (aliases inside one library)', () => {
    // py_stdlib_abs has python:library:numpy:abs AND :absolute — that's ONE numpy scope, not two.
    const scopes = getConceptScopes(
      graph.concepts.py_stdlib_abs as ConceptGraph['concepts'][string],
    );
    const numpyScopes = scopes.filter((s) => s.library === 'numpy');
    expect(numpyScopes).toHaveLength(1);
  });

  it('cross-language concept has one scope per language', () => {
    const scopes = getConceptScopes(
      graph.concepts.conditional_branch as ConceptGraph['concepts'][string],
    );
    expect(scopes).toHaveLength(3);
    const langs = new Set(scopes.map((s) => s.language));
    expect(langs).toEqual(new Set(['python', 'kotlin', 'swift']));
  });
});

describe('getScopedSiblings', () => {
  it('finds numpy siblings of np_array (np_asarray + py_stdlib_abs)', () => {
    const sibs = getScopedSiblings('np_array', graph);
    const numpyKey = scopeKey({ language: 'python', surface: 'library', library: 'numpy' });
    expect(sibs.get(numpyKey)).toEqual(new Set(['np_asarray', 'py_stdlib_abs']));
  });

  it('finds pandas siblings of pd_merge', () => {
    const sibs = getScopedSiblings('pd_merge', graph);
    const pandasKey = scopeKey({ language: 'python', surface: 'library', library: 'pandas' });
    expect(sibs.get(pandasKey)).toEqual(new Set(['pd_join']));
  });

  it('py_stdlib_abs has BOTH stdlib and numpy siblings, not crossed', () => {
    const sibs = getScopedSiblings('py_stdlib_abs', graph);
    const stdlibKey = scopeKey({ language: 'python', surface: 'stdlib' });
    const numpyKey = scopeKey({ language: 'python', surface: 'library', library: 'numpy' });
    // No other stdlib concepts in this fixture, so stdlib siblings is empty.
    expect(sibs.get(stdlibKey)).toEqual(new Set());
    // In numpy: np_array and np_asarray.
    expect(sibs.get(numpyKey)).toEqual(new Set(['np_array', 'np_asarray']));
  });

  it('returns empty for an unknown concept', () => {
    const sibs = getScopedSiblings('nonexistent', graph);
    expect(sibs.size).toBe(0);
  });
});

describe('buildSiblingIndex', () => {
  it('produces the same result as per-concept getScopedSiblings, in one pass', () => {
    const index = buildSiblingIndex(graph);
    for (const conceptId of Object.keys(graph.concepts)) {
      const single = getScopedSiblings(conceptId, graph);
      const fromIndex = index.get(conceptId);
      expect(fromIndex).toBeDefined();
      expect(fromIndex?.size).toBe(single.size);
      for (const [sk, sibs] of single) {
        expect(fromIndex?.get(sk)).toEqual(sibs);
      }
    }
  });
});

describe('findCollisions', () => {
  it('returns empty when every concept has a unique display in every scope', () => {
    const translations = {
      np_array: { display: 'tableau' },
      np_asarray: { display: 'comme_tableau' },
      py_stdlib_abs: { display: 'valeur_absolue' },
      pd_merge: { display: 'fusionner' },
      pd_join: { display: 'joindre' },
      conditional_branch: { display: 'si' },
    };
    expect(findCollisions(translations, graph)).toEqual([]);
  });

  it('flags two distinct concepts in pandas that collapse (merge + join → "verbinden")', () => {
    const translations = {
      pd_merge: { display: 'verbinden' },
      pd_join: { display: 'verbinden' },
    };
    const collisions = findCollisions(translations, graph);
    expect(collisions).toHaveLength(1);
    expect(collisions[0]?.display).toBe('verbinden');
    expect(collisions[0]?.scope).toEqual({
      language: 'python',
      surface: 'library',
      library: 'pandas',
    });
    expect(collisions[0]?.conceptIds).toEqual(['pd_join', 'pd_merge']);
  });

  it('does NOT flag a within-concept alias as a collision (numpy.abs + numpy.absolute)', () => {
    // py_stdlib_abs has BOTH numpy:abs and numpy:absolute as members. The
    // single concept's display lands at "betrag" — even though the numpy
    // scope sees two canonicals with that display, they're the same
    // concept, so this is an alias, not a collision.
    const translations = {
      py_stdlib_abs: { display: 'betrag' },
    };
    expect(findCollisions(translations, graph)).toEqual([]);
  });

  it('reports collisions per scope when a display collapses in two scopes', () => {
    // If py_stdlib_abs and (a hypothetical) np_array both translated to "wert"
    // in German, that collision exists ONLY in the numpy scope (since
    // np_array does not live in stdlib).
    const translations = {
      py_stdlib_abs: { display: 'wert' },
      np_array: { display: 'wert' },
    };
    const collisions = findCollisions(translations, graph);
    expect(collisions).toHaveLength(1);
    expect(collisions[0]?.scope.library).toBe('numpy');
  });

  it('reports cross-language collisions when concepts share a same-shape scope', () => {
    // conditional_branch lives in python:keywords, kotlin:keywords, swift:keywords.
    // If we add another concept whose member is python:keywords:elif also
    // translated to "wenn", that collides ONLY in python:keywords.
    const localGraph: ConceptGraph = {
      version: '0.1.0',
      concepts: {
        ...graph.concepts,
        elif_branch: {
          description: 'A secondary branch after if.',
          members: ['python:keywords:elif'],
        },
      },
    };
    const translations = {
      conditional_branch: { display: 'wenn' },
      elif_branch: { display: 'wenn' },
    };
    const collisions = findCollisions(translations, localGraph);
    expect(collisions).toHaveLength(1);
    expect(collisions[0]?.scope).toEqual({ language: 'python', surface: 'keywords' });
  });

  it('orders collisions deterministically by scope, then display', () => {
    const localGraph: ConceptGraph = {
      version: '0.1.0',
      concepts: {
        ...graph.concepts,
        elif_branch: {
          description: 'A secondary branch after if.',
          members: ['python:keywords:elif'],
        },
      },
    };
    const translations = {
      conditional_branch: { display: 'aa' },
      elif_branch: { display: 'aa' },
      pd_merge: { display: 'zz' },
      pd_join: { display: 'zz' },
    };
    const collisions = findCollisions(translations, localGraph);
    expect(collisions).toHaveLength(2);
    // python|keywords| < python|library|pandas alphabetically.
    expect(collisions[0]?.scope.surface).toBe('keywords');
    expect(collisions[1]?.scope.surface).toBe('library');
  });
});

describe('buildScopedGlossary', () => {
  it('groups translations by scope', () => {
    const translations = {
      np_array: { display: 'tableau' },
      np_asarray: { display: 'comme_tableau' },
      pd_merge: { display: 'fusionner' },
    };
    const glossary = buildScopedGlossary(translations, graph);
    const numpyKey = scopeKey({ language: 'python', surface: 'library', library: 'numpy' });
    const pandasKey = scopeKey({ language: 'python', surface: 'library', library: 'pandas' });
    expect(glossary.get(numpyKey)).toEqual([
      { conceptId: 'np_array', display: 'tableau' },
      { conceptId: 'np_asarray', display: 'comme_tableau' },
    ]);
    expect(glossary.get(pandasKey)).toEqual([
      { conceptId: 'pd_merge', display: 'fusionner' },
    ]);
  });

  it('lists a concept under EVERY scope it inhabits (stdlib + numpy for py_stdlib_abs)', () => {
    const translations = { py_stdlib_abs: { display: 'betrag' } };
    const glossary = buildScopedGlossary(translations, graph);
    const stdlibKey = scopeKey({ language: 'python', surface: 'stdlib' });
    const numpyKey = scopeKey({ language: 'python', surface: 'library', library: 'numpy' });
    expect(glossary.get(stdlibKey)?.[0]?.display).toBe('betrag');
    expect(glossary.get(numpyKey)?.[0]?.display).toBe('betrag');
  });
});

describe('formatScope', () => {
  it('renders non-library scopes with two segments', () => {
    expect(formatScope({ language: 'python', surface: 'stdlib' })).toBe('python:stdlib');
  });
  it('renders library scopes with three segments', () => {
    expect(
      formatScope({ language: 'python', surface: 'library', library: 'numpy' }),
    ).toBe('python:library:numpy');
  });
});
