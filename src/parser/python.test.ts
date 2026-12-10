import { beforeAll, describe, expect, it } from 'vitest';
import { initParsers, tokenize } from './index.js';

beforeAll(async () => {
  await initParsers();
});

describe('tokenize(python)', () => {
  it('identifies keyword tokens with positions', async () => {
    const tokens = await tokenize('python', 'if x > 5:\n    return x\n');
    const keywords = tokens.filter((t) => t.kind === 'keyword');
    expect(keywords.map((k) => k.text)).toEqual(['if', 'return']);
    expect(keywords[0]).toMatchObject({
      text: 'if',
      start: { line: 0, column: 0 },
      end: { line: 0, column: 2 },
    });
  });

  it('does NOT misclassify identifiers that happen to spell keywords in non-keyword positions', async () => {
    // The "if" inside a string literal must not be flagged as a keyword.
    const tokens = await tokenize('python', 'class_name = "if"\n');
    const keywords = tokens.filter((t) => t.kind === 'keyword');
    expect(keywords).toEqual([]);
  });

  it('identifies the def keyword in a function definition', async () => {
    const tokens = await tokenize('python', 'def hello(name):\n    return name\n');
    const keywordTexts = tokens.filter((t) => t.kind === 'keyword').map((t) => t.text);
    expect(keywordTexts).toEqual(['def', 'return']);
  });

  it('identifies all keywords in a control-flow example', async () => {
    const src =
      'for item in items:\n    if item is None:\n        continue\n    else:\n        pass\n';
    const tokens = await tokenize('python', src);
    const keywordTexts = tokens.filter((t) => t.kind === 'keyword').map((t) => t.text);
    expect(keywordTexts).toEqual(['for', 'in', 'if', 'is', 'None', 'continue', 'else', 'pass']);
  });

  it('handles None/True/False as keywords (Python treats them as such)', async () => {
    const tokens = await tokenize('python', 'x = True or False or None\n');
    const keywordTexts = tokens.filter((t) => t.kind === 'keyword').map((t) => t.text);
    expect(keywordTexts).toEqual(['True', 'or', 'False', 'or', 'None']);
  });

  it('classifies bare-identifier callees as stdlib_callee', async () => {
    const tokens = await tokenize('python', 'print(len(items))\n');
    const callees = tokens.filter((t) => t.kind === 'stdlib_callee').map((t) => t.text);
    expect(callees).toEqual(['print', 'len']);
  });

  it('does NOT classify dotted/attribute callees as stdlib_callee', async () => {
    // `os.path.join(...)` — the callee is an attribute access, not a bare
    // identifier. The leaf identifiers (`os`, `path`, `join`) are all plain
    // identifiers, never stdlib_callee. Name resolution lands in Phase 5+.
    const tokens = await tokenize('python', 'os.path.join(a, b)\n');
    const callees = tokens.filter((t) => t.kind === 'stdlib_callee').map((t) => t.text);
    expect(callees).toEqual([]);
  });

  it('does NOT misclassify an identifier in argument position as a callee', async () => {
    // In `print(x)`, `print` is the callee but `x` is just an arg. Both are
    // identifiers in source; only `print` gets reclassified.
    const tokens = await tokenize('python', 'print(x)\n');
    const callees = tokens.filter((t) => t.kind === 'stdlib_callee').map((t) => t.text);
    expect(callees).toEqual(['print']);
    const identifiers = tokens.filter((t) => t.kind === 'identifier').map((t) => t.text);
    expect(identifiers).toContain('x');
  });
});
