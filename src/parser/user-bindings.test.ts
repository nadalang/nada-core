import { beforeAll, describe, expect, it } from 'vitest';
import { initParsers, tokenize } from './index.js';

beforeAll(async () => {
  await initParsers();
});

// Name resolution (Phase 5): tell the author's OWN code apart from the language/stdlib so it isn't
// localized by default. A bare call to a name the user declared is flagged `userBinding`; a member
// call (lib.add()) never is — so a user's `add()` and a library's `.add()` in one file differ.
describe('user-binding resolution (javascript)', () => {
  it('flags a bare call to a user-declared function', async () => {
    const tokens = await tokenize('javascript', 'function add(x){ return x; }\nadd(1);\n');
    const callees = tokens.filter((t) => t.kind === 'stdlib_callee' && t.text === 'add');
    expect(callees.length).toBe(1);
    expect(callees[0].userBinding).toBe(true);
  });

  it('does NOT flag a bare call to a name the user did not declare', async () => {
    const tokens = await tokenize('javascript', 'print(1);\n');
    const callee = tokens.find((t) => t.kind === 'stdlib_callee' && t.text === 'print');
    expect(callee).toBeDefined();
    expect(callee?.userBinding).toBeUndefined();
  });

  it('distinguishes a user add() from a library .add() in the SAME file', async () => {
    const src = 'function add(x){ return x; }\nadd(1);\nconst s = new Set();\ns.add(2);\n';
    const tokens = await tokenize('javascript', src);
    const adds = tokens.filter((t) => t.text === 'add' && t.kind === 'stdlib_callee');
    expect(adds.filter((t) => t.userBinding === true).length).toBe(1); // the user's own add()
    expect(adds.filter((t) => t.userBinding !== true).length).toBe(1); // the Set's .add() — localizes
  });

  it('flags a function stored in a const (variable_declarator binding)', async () => {
    const tokens = await tokenize('javascript', 'const greet = () => {};\ngreet();\n');
    const callee = tokens.find((t) => t.kind === 'stdlib_callee' && t.text === 'greet');
    expect(callee?.userBinding).toBe(true);
  });

  it('does NOT flag an imported name (third-party stays localizable)', async () => {
    const tokens = await tokenize('javascript', "import { add } from 'x';\nadd(1);\n");
    const callee = tokens.find((t) => t.kind === 'stdlib_callee' && t.text === 'add');
    expect(callee).toBeDefined();
    expect(callee?.userBinding).toBeUndefined();
  });
});
