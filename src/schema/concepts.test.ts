import { describe, expect, it } from 'vitest';
import { parseConceptGraph, parseConceptTranslations, parseMember } from './concepts.js';

const validGraph = {
  version: '0.1.0',
  concepts: {
    conditional_branch: {
      description: 'Begins a conditional branch — executes a block when a condition is true.',
      members: ['python:if', 'javascript:if', 'kotlin:if', 'swift:if'],
    },
    function_declaration: {
      description: 'Introduces a function definition.',
      members: ['python:def', 'javascript:function', 'kotlin:fun', 'swift:func'],
    },
  },
};

describe('parseConceptGraph', () => {
  it('accepts a well-formed graph', () => {
    const g = parseConceptGraph(validGraph);
    expect(Object.keys(g.concepts)).toHaveLength(2);
    expect(g.concepts.conditional_branch?.members).toContain('python:if');
  });

  it('rejects a concept id that is not snake_case', () => {
    expect(() =>
      parseConceptGraph({
        ...validGraph,
        concepts: {
          ...validGraph.concepts,
          ConditionalBranch: {
            description: 'wrong case',
            members: ['python:if'],
          },
        },
      }),
    ).toThrow(/snake_case/);
  });

  it('rejects a member referencing an unknown programming language', () => {
    expect(() =>
      parseConceptGraph({
        ...validGraph,
        concepts: {
          test: {
            description: 'unknown language',
            members: ['cobol:if'],
          },
        },
      }),
    ).toThrow(/supported language|member must be/);
  });

  it('rejects a malformed member without colon', () => {
    expect(() =>
      parseConceptGraph({
        ...validGraph,
        concepts: {
          test: {
            description: 'no colon',
            members: ['pythonif'],
          },
        },
      }),
    ).toThrow();
  });

  it('rejects when the same member belongs to two concepts (exclusivity)', () => {
    expect(() =>
      parseConceptGraph({
        version: '0.1.0',
        concepts: {
          concept_a: {
            description: 'first concept claiming python:if',
            members: ['python:if'],
          },
          concept_b: {
            description: 'second concept also claiming python:if',
            members: ['python:if'],
          },
        },
      }),
    ).toThrow(/exclusive/);
  });

  it('rejects an empty concepts object', () => {
    expect(() => parseConceptGraph({ version: '0.1.0', concepts: {} })).toThrow(/non-empty/);
  });
});

const validTranslations = {
  locale: 'de',
  version: '0.1.0',
  source: 'manual' as const,
  translations: {
    conditional_branch: { display: 'wenn' },
    function_declaration: { display: 'funktion' },
  },
};

describe('parseConceptTranslations', () => {
  it('accepts a well-formed translations file', () => {
    const t = parseConceptTranslations(validTranslations);
    expect(t.locale).toBe('de');
    expect(t.translations.conditional_branch?.display).toBe('wenn');
  });

  it('allows two concepts to share a display (bijectivity is enforced at derive time per programming language, not at concept-translation level)', () => {
    const t = parseConceptTranslations({
      ...validTranslations,
      translations: {
        with_block: { display: 'mit' },
        sql_cte: { display: 'mit' },
      },
    });
    expect(t.translations.with_block?.display).toBe('mit');
    expect(t.translations.sql_cte?.display).toBe('mit');
  });

  it('rejects invalid locale tags', () => {
    expect(() => parseConceptTranslations({ ...validTranslations, locale: 'NOT_VALID' })).toThrow(
      /locale/i,
    );
  });

  it('accepts pipeline source with confidence', () => {
    const t = parseConceptTranslations({
      ...validTranslations,
      source: 'pipeline' as const,
      confidence: 0.93,
    });
    expect(t.confidence).toBe(0.93);
  });
});

describe('parseConceptGraph — super_family / primitive / parent / composes', () => {
  it('accepts concepts tagged with super_family', () => {
    expect(() =>
      parseConceptGraph({
        ...validGraph,
        concepts: {
          ...validGraph.concepts,
          conditional_branch: {
            ...validGraph.concepts.conditional_branch,
            super_family: 'control_flow',
            primitive: true,
          },
        },
      }),
    ).not.toThrow();
  });

  it('accepts parent + composes references to existing concepts', () => {
    expect(() =>
      parseConceptGraph({
        ...validGraph,
        concepts: {
          conditional_branch: validGraph.concepts.conditional_branch,
          function_declaration: validGraph.concepts.function_declaration,
          conditional_else_if: {
            description: 'A chained conditional branch.',
            members: ['python:keywords:elif'],
            parent: 'conditional_branch',
          },
        },
      }),
    ).not.toThrow();
  });

  it('rejects parent pointing to a non-existent concept', () => {
    expect(() =>
      parseConceptGraph({
        ...validGraph,
        concepts: {
          ...validGraph.concepts,
          orphan: {
            description: 'Orphaned concept with bogus parent.',
            members: ['python:nothing'],
            parent: 'does_not_exist',
          },
        },
      }),
    ).toThrow(/parent .*does_not_exist.* does not exist/);
  });

  it('rejects self-parent', () => {
    expect(() =>
      parseConceptGraph({
        ...validGraph,
        concepts: {
          ...validGraph.concepts,
          self_parent: {
            description: 'Concept that points at itself.',
            members: ['python:none'],
            parent: 'self_parent',
          },
        },
      }),
    ).toThrow(/cannot be its own parent/);
  });

  it('rejects parent-chain cycles (A → B → A)', () => {
    expect(() =>
      parseConceptGraph({
        ...validGraph,
        concepts: {
          a_concept: {
            description: 'First concept of a parent cycle.',
            members: ['python:a'],
            parent: 'b_concept',
          },
          b_concept: {
            description: 'Second concept of a parent cycle.',
            members: ['python:b'],
            parent: 'a_concept',
          },
        },
      }),
    ).toThrow(/cycle/);
  });

  it('rejects composes target that does not exist', () => {
    expect(() =>
      parseConceptGraph({
        ...validGraph,
        concepts: {
          ...validGraph.concepts,
          parent_concept: {
            description: 'References a non-existent child.',
            members: ['python:p'],
            composes: ['nope'],
          },
        },
      }),
    ).toThrow(/composes target .*nope.* does not exist/);
  });

  it('rejects composes referencing self', () => {
    expect(() =>
      parseConceptGraph({
        ...validGraph,
        concepts: {
          ...validGraph.concepts,
          self_compose: {
            description: 'Concept that composes itself.',
            members: ['python:s'],
            composes: ['self_compose'],
          },
        },
      }),
    ).toThrow(/cannot compose itself/);
  });
});

describe('parseMember', () => {
  it('accepts legacy two-segment form with implicit keywords surface', () => {
    expect(parseMember('python:if')).toEqual({
      language: 'python',
      surface: 'keywords',
      canonical: 'if',
      path: ['if'],
    });
    expect(parseMember('javascript:Array.from')).toEqual({
      language: 'javascript',
      surface: 'keywords',
      canonical: 'Array.from',
      path: ['Array', 'from'],
    });
  });

  it('accepts three-segment form with explicit surface', () => {
    expect(parseMember('python:keywords:if')).toEqual({
      language: 'python',
      surface: 'keywords',
      canonical: 'if',
      path: ['if'],
    });
    expect(parseMember('python:stdlib:print')).toEqual({
      language: 'python',
      surface: 'stdlib',
      canonical: 'print',
      path: ['print'],
    });
    expect(parseMember('python:errors:ValueError')).toEqual({
      language: 'python',
      surface: 'errors',
      canonical: 'ValueError',
      path: ['ValueError'],
    });
  });

  it('accepts four-segment library form', () => {
    expect(parseMember('python:library:matplotlib:scatter')).toEqual({
      language: 'python',
      surface: 'library',
      library: 'matplotlib',
      canonical: 'scatter',
      path: ['scatter'],
    });
    expect(parseMember('python:library:seaborn:scatterplot')).toEqual({
      language: 'python',
      surface: 'library',
      library: 'seaborn',
      canonical: 'scatterplot',
      path: ['scatterplot'],
    });
    expect(parseMember('javascript:library:react:useState')).toEqual({
      language: 'javascript',
      surface: 'library',
      library: 'react',
      canonical: 'useState',
      path: ['useState'],
    });
  });

  // === New structural canonicals (post-refactor) ===

  it('parses a dotted library canonical (class.method) into its path', () => {
    expect(parseMember('python:library:numpy:ndarray.reshape')).toEqual({
      language: 'python',
      surface: 'library',
      library: 'numpy',
      canonical: 'ndarray.reshape',
      path: ['ndarray', 'reshape'],
    });
  });

  it('parses a triple-dotted canonical (submodule.class.method) into three path segments', () => {
    expect(parseMember('python:library:matplotlib:pyplot.Axes.scatter')).toEqual({
      language: 'python',
      surface: 'library',
      library: 'matplotlib',
      canonical: 'pyplot.Axes.scatter',
      path: ['pyplot', 'Axes', 'scatter'],
    });
  });

  it('rejects malformed canonical: leading dot', () => {
    expect(() => parseMember('python:library:numpy:.reshape')).toThrow(/canonical/);
  });

  it('rejects malformed canonical: trailing dot', () => {
    expect(() => parseMember('python:library:numpy:reshape.')).toThrow(/canonical/);
  });

  it('rejects malformed canonical: consecutive dots', () => {
    expect(() => parseMember('python:library:numpy:ndarray..reshape')).toThrow(/canonical/);
  });

  it('rejects malformed canonical: digit-starting segment', () => {
    expect(() => parseMember('python:library:numpy:0array')).toThrow(/canonical/);
  });

  it('accepts CSS-style hyphenated canonicals (align-items, justify-content)', () => {
    expect(parseMember('css:keywords:align-items')).toEqual({
      language: 'css',
      surface: 'keywords',
      canonical: 'align-items',
      path: ['align-items'],
    });
    expect(parseMember('css:keywords:flex-direction')).toEqual({
      language: 'css',
      surface: 'keywords',
      canonical: 'flex-direction',
      path: ['flex-direction'],
    });
  });

  it('rejects canonical segment that starts with a hyphen', () => {
    expect(() => parseMember('css:keywords:-foo')).toThrow(/canonical/);
  });

  it('rejects canonical segment that ends with a hyphen', () => {
    expect(() => parseMember('css:keywords:foo-')).toThrow(/canonical/);
  });

  it('throws on malformed input', () => {
    expect(() => parseMember('pythonif')).toThrow();
    expect(() => parseMember('python::if')).toThrow();
    expect(() => parseMember('python:bogus:if')).toThrow();
    // 3-segment must not use 'library' surface — library uses 4-segment form
    expect(() => parseMember('python:library:something')).toThrow();
    // 4-segment must use 'library' surface
    expect(() => parseMember('python:keywords:matplotlib:scatter')).toThrow();
    // library name validation
    expect(() => parseMember('python:library:Bad-Name:scatter')).toThrow();
    expect(() => parseMember('python:library::scatter')).toThrow();
    // Note: parseMember doesn't validate the language is in PROG_LANGS — the
    // ConceptGraphSchema does that at parse time, and parseMember is used on
    // already-validated inputs internally. So `cobol:library:foo:bar` parses
    // structurally OK at this layer; the schema would reject it earlier.
  });
});
