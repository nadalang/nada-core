import { describe, expect, it } from 'vitest';
import { backfillConceptTranslations } from './backfill.js';
import type { ConceptGraph } from './schema/concepts.js';
import type { MappingFile } from './schema/mapping.js';

const graph: ConceptGraph = {
  version: '0.1.0',
  concepts: {
    conditional_branch: {
      description: 'Begins a conditional branch.',
      members: ['python:if', 'kotlin:if', 'swift:if'],
    },
    function_declaration: {
      description: 'Introduces a function definition.',
      members: ['python:def', 'kotlin:fun', 'swift:func'],
    },
    boolean_true: {
      description: 'The boolean literal for true.',
      members: ['python:True', 'kotlin:true', 'swift:true'],
    },
  },
};

const baseFile = {
  $schema: '../../schema.json',
  surface: 'keywords' as const,
  version: '0.1.0',
  source: 'manual' as const,
};

describe('backfillConceptTranslations', () => {
  it('produces a translation when all members agree', () => {
    const python: MappingFile = {
      ...baseFile,
      language: 'python',
      locale: 'de',
      entries: { if: { display: 'wenn' }, def: { display: 'funktion' } },
    };
    const kotlin: MappingFile = {
      ...baseFile,
      language: 'kotlin',
      locale: 'de',
      entries: { if: { display: 'wenn' }, fun: { display: 'funktion' } },
    };
    const result = backfillConceptTranslations(graph, 'de', [python, kotlin]);
    expect(result.translations.translations.conditional_branch?.display).toBe('wenn');
    expect(result.translations.translations.function_declaration?.display).toBe('funktion');
    expect(result.conflicts).toEqual([]);
  });

  it('records conflicts when members disagree and resolves by frequency', () => {
    const python: MappingFile = {
      ...baseFile,
      language: 'python',
      locale: 'de',
      entries: { if: { display: 'wenn' } },
    };
    const kotlin: MappingFile = {
      ...baseFile,
      language: 'kotlin',
      locale: 'de',
      entries: { if: { display: 'wenn' } },
    };
    const swift: MappingFile = {
      ...baseFile,
      language: 'swift',
      locale: 'de',
      entries: { if: { display: 'falls' } }, // disagrees
    };
    const result = backfillConceptTranslations(graph, 'de', [python, kotlin, swift]);
    expect(result.translations.translations.conditional_branch?.display).toBe('wenn'); // majority wins
    expect(result.conflicts).toHaveLength(1);
    expect(result.conflicts[0]?.concept).toBe('conditional_branch');
    expect(result.conflicts[0]?.displaysByMember).toEqual({
      'python:if': 'wenn',
      'kotlin:if': 'wenn',
      'swift:if': 'falls',
    });
  });

  it('lists missing translations for concepts no member covered', () => {
    const python: MappingFile = {
      ...baseFile,
      language: 'python',
      locale: 'de',
      entries: { if: { display: 'wenn' } },
    };
    const result = backfillConceptTranslations(graph, 'de', [python]);
    expect(result.missingFromBackfill).toContain('function_declaration');
    expect(result.missingFromBackfill).toContain('boolean_true');
    expect(result.translations.translations.conditional_branch?.display).toBe('wenn');
  });

  it('keeps both concepts even when their displays collide — bijectivity is enforced per-language at derive time', () => {
    // If `boolean_true` and `conditional_branch` somehow both backfill to "ja",
    // both translations are kept. The derive step will detect the collision
    // when it produces a language-specific mapping if two canonicals in the
    // same language land on the same display.
    const python: MappingFile = {
      ...baseFile,
      language: 'python',
      locale: 'xx',
      entries: { if: { display: 'ja' }, True: { display: 'ja' } },
    };
    const result = backfillConceptTranslations(graph, 'xx', [python]);
    expect(result.translations.translations.boolean_true?.display).toBe('ja');
    expect(result.translations.translations.conditional_branch?.display).toBe('ja');
    // Both concepts are present — the violation will surface in derive.
  });

  it('only considers mappings for the requested locale', () => {
    const pythonDe: MappingFile = {
      ...baseFile,
      language: 'python',
      locale: 'de',
      entries: { if: { display: 'wenn' } },
    };
    const pythonFr: MappingFile = {
      ...baseFile,
      language: 'python',
      locale: 'fr',
      entries: { if: { display: 'si' } },
    };
    const result = backfillConceptTranslations(graph, 'de', [pythonDe, pythonFr]);
    expect(result.translations.translations.conditional_branch?.display).toBe('wenn');
    expect(result.translations.locale).toBe('de');
  });
});
