import { describe, expect, it } from 'vitest';
import { deriveMappings, sortedEntries } from './derive.js';
import type { ConceptGraph, ConceptTranslations } from './schema/concepts.js';

const graph: ConceptGraph = {
  version: '0.1.0',
  concepts: {
    conditional_branch: {
      description: 'Begins a conditional branch.',
      members: ['python:if', 'javascript:if', 'kotlin:if'],
    },
    function_declaration: {
      description: 'Introduces a function definition.',
      members: ['python:def', 'javascript:function', 'kotlin:fun'],
    },
    loop_iterate: {
      description: 'Iterates over a collection or range.',
      members: ['python:for', 'javascript:for', 'kotlin:for'],
    },
  },
};

const deTranslations: ConceptTranslations = {
  locale: 'de',
  version: '0.1.0',
  source: 'manual',
  translations: {
    conditional_branch: { display: 'wenn' },
    function_declaration: { display: 'funktion' },
    loop_iterate: { display: 'für' },
  },
};

describe('deriveMappings', () => {
  it('produces one MappingFile per programming language', () => {
    const result = deriveMappings(graph, deTranslations);
    const langs = result.mappings.map((m) => m.language).sort();
    expect(langs).toEqual(['javascript', 'kotlin', 'python']);
  });

  it('joins concept-graph members with translations to produce canonical → display', () => {
    const result = deriveMappings(graph, deTranslations);
    const python = result.mappings.find((m) => m.language === 'python');
    expect(python?.entries.if?.display).toBe('wenn');
    expect(python?.entries.def?.display).toBe('funktion');
    expect(python?.entries.for?.display).toBe('für');
  });

  it('one concept translates to the same display across all member languages', () => {
    const result = deriveMappings(graph, deTranslations);
    const py = result.mappings.find((m) => m.language === 'python');
    const js = result.mappings.find((m) => m.language === 'javascript');
    const kt = result.mappings.find((m) => m.language === 'kotlin');
    expect(py?.entries.if?.display).toBe('wenn');
    expect(js?.entries.if?.display).toBe('wenn');
    expect(kt?.entries.if?.display).toBe('wenn');
  });

  it('different canonicals for the same concept all map to the same display', () => {
    // Python `def`, JavaScript `function`, Kotlin `fun` all map to `funktion`.
    const result = deriveMappings(graph, deTranslations);
    const py = result.mappings.find((m) => m.language === 'python');
    const js = result.mappings.find((m) => m.language === 'javascript');
    const kt = result.mappings.find((m) => m.language === 'kotlin');
    expect(py?.entries.def?.display).toBe('funktion');
    expect(js?.entries.function?.display).toBe('funktion');
    expect(kt?.entries.fun?.display).toBe('funktion');
  });

  it('records derivedFromConcepts so the lineage is traceable', () => {
    const result = deriveMappings(graph, deTranslations);
    const python = result.mappings.find((m) => m.language === 'python');
    expect(python?.derivedFromConcepts.if).toBe('conditional_branch');
    expect(python?.derivedFromConcepts.def).toBe('function_declaration');
  });

  it('marks source as pipeline (derived, not hand-authored)', () => {
    const result = deriveMappings(graph, deTranslations);
    for (const m of result.mappings) {
      expect(m.source).toBe('pipeline');
    }
  });

  it('reports untranslated members when a concept lacks a translation for this locale', () => {
    const partial: ConceptTranslations = {
      locale: 'de',
      version: '0.1.0',
      source: 'manual',
      translations: {
        conditional_branch: { display: 'wenn' },
        // function_declaration intentionally missing — fail to canonical
      },
    };
    const result = deriveMappings(
      {
        version: '0.1.0',
        concepts: {
          conditional_branch: graph.concepts.conditional_branch as ConceptGraph['concepts'][string],
          function_declaration: graph.concepts
            .function_declaration as ConceptGraph['concepts'][string],
        },
      },
      partial,
    );
    expect(result.untranslatedMembers.sort()).toEqual([
      'javascript:function',
      'kotlin:fun',
      'python:def',
    ]);
    // The derived mapping must NOT include the untranslated members.
    const python = result.mappings.find((m) => m.language === 'python');
    expect(python?.entries.def).toBeUndefined();
    expect(python?.entries.if?.display).toBe('wenn');
  });

  it('is a pure function — same inputs produce identical outputs', () => {
    const a = deriveMappings(graph, deTranslations);
    const b = deriveMappings(graph, deTranslations);
    expect(JSON.stringify(a)).toBe(JSON.stringify(b));
  });

  it('routes library members to per-library mapping files', () => {
    const libGraph = {
      version: '0.1.0',
      concepts: {
        scatter_plot: {
          description: 'Plot 2D points as discrete markers.',
          members: ['python:library:matplotlib:scatter', 'python:library:seaborn:scatterplot'],
        },
      },
    };
    const libTranslations = {
      locale: 'fr',
      version: '0.1.0',
      source: 'manual' as const,
      translations: {
        scatter_plot: { display: 'nuage_de_points' },
      },
    };
    const result = deriveMappings(libGraph, libTranslations);
    // Two mappings: one per library
    expect(result.mappings).toHaveLength(2);
    const byLib = new Map(result.mappings.map((m) => [m.library, m]));
    const mplFile = byLib.get('matplotlib');
    const seaFile = byLib.get('seaborn');
    expect(mplFile).toBeDefined();
    expect(mplFile?.surface).toBe('library');
    expect(mplFile?.entries.scatter?.display).toBe('nuage_de_points');
    expect(seaFile?.entries.scatterplot?.display).toBe('nuage_de_points');
    // Both rendered to the same display string — concept-membership inheritance
    // in action. They're bijective WITHIN each library separately because
    // matplotlib has only `scatter` and seaborn has only `scatterplot`.
  });

  it('allows the same display across different libraries (bijectivity is per-library)', () => {
    const libGraph = {
      version: '0.1.0',
      concepts: {
        bar_plot: {
          description: 'Plot a bar chart.',
          members: ['python:library:matplotlib:bar', 'python:library:plotly:bar'],
        },
      },
    };
    const libTranslations = {
      locale: 'fr',
      version: '0.1.0',
      source: 'manual' as const,
      translations: { bar_plot: { display: 'barres' } },
    };
    // Should NOT throw — `barres` appears in both matplotlib and plotly, but
    // they're in independent bijectivity scopes.
    expect(() => deriveMappings(libGraph, libTranslations)).not.toThrow();
  });

  it('allows same display for aliased canonicals within one library (same concept)', () => {
    // numpy.abs and numpy.absolute are aliases — same function. They live in
    // the SAME concept and inherit the same display. The bijectivity check
    // must allow this; only cross-concept display collisions are violations.
    const aliasGraph = {
      version: '0.1.0',
      concepts: {
        absolute_value: {
          description: 'Return the absolute value of the argument.',
          members: ['python:library:numpy:abs', 'python:library:numpy:absolute'],
        },
      },
    };
    const aliasTranslations = {
      locale: 'de',
      version: '0.1.0',
      source: 'manual' as const,
      translations: { absolute_value: { display: 'betrag' } },
    };
    expect(() => deriveMappings(aliasGraph, aliasTranslations)).not.toThrow();
    const result = deriveMappings(aliasGraph, aliasTranslations);
    const numpy = result.mappings.find((m) => m.library === 'numpy');
    expect(numpy?.entries.abs?.display).toBe('betrag');
    expect(numpy?.entries.absolute?.display).toBe('betrag');
  });

  it('still rejects same display for distinct concepts within one library', () => {
    // Two unrelated numpy functions that somehow translated to the same word
    // — that's a real ambiguity (round-tripping the editor can't tell which
    // concept the user means). Bijectivity must still catch this.
    const collisionGraph = {
      version: '0.1.0',
      concepts: {
        round_func: {
          description: 'Round to nearest integer.',
          members: ['python:library:numpy:round'],
        },
        truncate_func: {
          description: 'Truncate toward zero.',
          members: ['python:library:numpy:trunc'],
        },
      },
    };
    const collisionTrs = {
      locale: 'de',
      version: '0.1.0',
      source: 'manual' as const,
      translations: {
        round_func: { display: 'runden' },
        truncate_func: { display: 'runden' },
      },
    };
    expect(() => deriveMappings(collisionGraph, collisionTrs)).toThrow(
      /display "runden" maps to both/,
    );
  });
});

describe('sortedEntries', () => {
  it('returns entries sorted alphabetically by key', () => {
    const sorted = sortedEntries({ z: 1, a: 2, m: 3 });
    expect(Object.keys(sorted)).toEqual(['a', 'm', 'z']);
  });
});
