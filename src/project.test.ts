import { beforeAll, describe, expect, it } from 'vitest';
import { initParsers } from './parser/index.js';
import { projectSource } from './project.js';
import { createRegistry } from './registry.js';
import type { MappingFile } from './schema/mapping.js';

beforeAll(async () => {
  await initParsers();
});

const dePython: MappingFile = {
  $schema: '../../schema.json',
  language: 'python',
  locale: 'de',
  surface: 'keywords',
  version: '0.1.0',
  source: 'manual',
  entries: {
    if: { display: 'wenn' },
    else: { display: 'sonst' },
    for: { display: 'für' },
    in: { display: 'in' },
    return: { display: 'zurück' },
    def: { display: 'funktion' },
  },
};

const registry = createRegistry([dePython]);

describe('projectSource', () => {
  it('emits a span for each mapped keyword', async () => {
    const projection = await projectSource('python', 'if x > 5:\n    return x\n', 'de', registry);
    expect(projection.spans.map((s) => ({ canonical: s.canonical, display: s.display }))).toEqual([
      { canonical: 'if', display: 'wenn' },
      { canonical: 'return', display: 'zurück' },
    ]);
  });

  it('fails to canonical: missing locale produces zero spans (not an error)', async () => {
    const projection = await projectSource('python', 'if x > 5: pass\n', 'jp', registry);
    expect(projection.spans).toEqual([]);
  });

  it('fails to canonical: missing mapping for a single keyword is silently skipped', async () => {
    // The "de" mapping above has no entry for "pass" — that token should not appear in spans.
    const projection = await projectSource('python', 'if x > 5: pass\n', 'de', registry);
    expect(projection.spans.map((s) => s.canonical)).toEqual(['if']);
  });

  it('does not project keywords that appear inside string literals', async () => {
    const projection = await projectSource('python', 'msg = "if not else"\n', 'de', registry);
    expect(projection.spans).toEqual([]);
  });

  it('records accurate positions for each span', async () => {
    const projection = await projectSource('python', '    if x:\n', 'de', registry);
    expect(projection.spans[0]).toMatchObject({
      canonical: 'if',
      display: 'wenn',
      start: { line: 0, column: 4 },
      end: { line: 0, column: 6 },
    });
  });

  it('projects every mapped keyword in a control-flow example', async () => {
    const src = 'for item in items:\n    if item:\n        return item\n';
    const projection = await projectSource('python', src, 'de', registry);
    expect(projection.spans.map((s) => `${s.canonical}->${s.display}`)).toEqual([
      'for->für',
      'in->in',
      'if->wenn',
      'return->zurück',
    ]);
  });
});
