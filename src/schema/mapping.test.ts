import { describe, expect, it } from 'vitest';
import { parseMappingFile } from './mapping.js';

const valid = {
  $schema: '../../schema.json',
  language: 'python',
  locale: 'de',
  surface: 'keywords',
  version: '0.1.0',
  source: 'manual',
  entries: {
    if: { display: 'wenn' },
    else: { display: 'sonst' },
  },
};

describe('parseMappingFile', () => {
  it('accepts a well-formed mapping file', () => {
    const result = parseMappingFile(valid);
    expect(result.locale).toBe('de');
    expect(result.entries.if?.display).toBe('wenn');
  });

  it('rejects a file missing the language field', () => {
    const { language: _unused, ...rest } = valid;
    expect(() => parseMappingFile(rest)).toThrow(/language/i);
  });

  it('rejects an unknown surface', () => {
    expect(() => parseMappingFile({ ...valid, surface: 'macros' })).toThrow(/surface/i);
  });

  it('rejects an unknown programming language', () => {
    expect(() => parseMappingFile({ ...valid, language: 'cobol' })).toThrow(/language/i);
  });

  it('rejects entries whose display strings collide within the file', () => {
    const collide = {
      ...valid,
      entries: {
        if: { display: 'wenn' },
        when: { display: 'wenn' }, // not a real Python keyword but tests bijectivity
      },
    };
    expect(() => parseMappingFile(collide)).toThrow(/duplicate display/i);
  });

  it('rejects locales not matching BCP-47 shape', () => {
    expect(() => parseMappingFile({ ...valid, locale: 'NOT_A_LOCALE!' })).toThrow(/locale/i);
  });

  it('requires non-empty entries', () => {
    expect(() => parseMappingFile({ ...valid, entries: {} })).toThrow(/entries/i);
  });

  it('accepts optional confidence and reviewedBy for pipeline source', () => {
    const piped = {
      ...valid,
      source: 'pipeline',
      confidence: 0.93,
      reviewedBy: ['@steward-de'],
    };
    const result = parseMappingFile(piped);
    expect(result.confidence).toBe(0.93);
    expect(result.reviewedBy).toEqual(['@steward-de']);
  });
});
