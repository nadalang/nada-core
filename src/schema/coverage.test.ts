import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { parseMappingFile } from './mapping.js';

// Optional validation of a separately supplied legacy per-file mapping corpus.
// The production compiled corpus is audited by the pipeline's translate/audit.py.
const mappingsRoot = process.env.NADA_MAPPINGS_DIR;
const corpusDescribe = describe.skipIf(!mappingsRoot);

const PYTHON_KEYWORDS = [
  'False',
  'None',
  'True',
  'and',
  'as',
  'assert',
  'async',
  'await',
  'break',
  'class',
  'continue',
  'def',
  'del',
  'elif',
  'else',
  'except',
  'finally',
  'for',
  'from',
  'global',
  'if',
  'import',
  'in',
  'is',
  'lambda',
  'nonlocal',
  'not',
  'or',
  'pass',
  'raise',
  'return',
  'try',
  'while',
  'with',
  'yield',
] as const;

function discoverKeywordMappings(language: string): Array<{ locale: string; path: string }> {
  const dir = join(mappingsRoot!, language, 'keywords');
  return readdirSync(dir)
    .filter((f) => f.endsWith('.json'))
    .map((f) => ({ locale: f.replace(/\.json$/, ''), path: join(dir, f) }));
}

function discoverLanguages(): string[] {
  return readdirSync(mappingsRoot!)
    .filter((name) => {
      const full = join(mappingsRoot!, name);
      try {
        return statSync(full).isDirectory();
      } catch {
        return false;
      }
    })
    .filter((name) => {
      try {
        return statSync(join(mappingsRoot!, name, 'keywords')).isDirectory();
      } catch {
        return false;
      }
    })
    .sort();
}

corpusDescribe('External Python keyword mapping corpus (NADA_MAPPINGS_DIR)', () => {
  const mappings = mappingsRoot ? discoverKeywordMappings('python') : [];

  it('has at least 8 locales', () => {
    expect(mappings.length).toBeGreaterThanOrEqual(8);
  });

  for (const { locale, path } of mappings) {
    it(`${locale}: schema is valid`, () => {
      const raw = JSON.parse(readFileSync(path, 'utf-8'));
      expect(() => parseMappingFile(raw)).not.toThrow();
    });

    it(`${locale}: covers all 35 Python keywords`, () => {
      const raw = JSON.parse(readFileSync(path, 'utf-8'));
      const parsed = parseMappingFile(raw);
      const keys = Object.keys(parsed.entries).sort();
      const expected = [...PYTHON_KEYWORDS].sort();
      expect(keys).toEqual(expected);
    });

    it(`${locale}: declares language python and surface keywords`, () => {
      const raw = JSON.parse(readFileSync(path, 'utf-8'));
      const parsed = parseMappingFile(raw);
      expect(parsed.language).toBe('python');
      expect(parsed.surface).toBe('keywords');
      expect(parsed.locale).toBe(locale);
    });
  }
});

corpusDescribe('External language keyword mapping corpus (NADA_MAPPINGS_DIR)', () => {
  const languages = mappingsRoot ? discoverLanguages() : [];

  for (const language of languages) {
    describe(`${language}`, () => {
      const mappings = discoverKeywordMappings(language);

      it('has at least one locale', () => {
        expect(mappings.length).toBeGreaterThan(0);
      });

      for (const { locale, path } of mappings) {
        it(`${locale}: schema is valid`, () => {
          const raw = JSON.parse(readFileSync(path, 'utf-8'));
          expect(() => parseMappingFile(raw)).not.toThrow();
        });

        it(`${locale}: display strings are bijective (no duplicates)`, () => {
          const raw = JSON.parse(readFileSync(path, 'utf-8'));
          const parsed = parseMappingFile(raw);
          const displays = Object.values(parsed.entries).map((e) => e.display);
          const unique = new Set(displays);
          expect(unique.size).toBe(displays.length);
        });

        it(`${locale}: declares language ${language} and matching locale`, () => {
          const raw = JSON.parse(readFileSync(path, 'utf-8'));
          const parsed = parseMappingFile(raw);
          expect(parsed.language).toBe(language);
          expect(parsed.locale).toBe(locale);
        });
      }
    });
  }
});
