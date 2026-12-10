import { describe, expect, it } from 'vitest';
import { parseLanguages } from './languages.js';

describe('parseLanguages', () => {
  it('accepts a host-only declaration', () => {
    const parsed = parseLanguages({
      version: '0.1.0',
      languages: {
        python: { kind: 'host', displayName: 'Python' },
      },
    });
    expect(parsed.languages.python?.kind).toBe('host');
  });

  it('accepts a digit-leading inventory id such as 1c_enterprise', () => {
    const parsed = parseLanguages({ version: '0.1.0', languages: {
      '1c_enterprise': { kind: 'pygments-language', displayName: '1C:Enterprise', status: 'extracted' },
    } });
    expect(parsed.languages['1c_enterprise']?.status).toBe('extracted');
  });

  it('accepts an ecosystem with a valid parent', () => {
    const parsed = parseLanguages({
      version: '0.1.0',
      languages: {
        javascript: { kind: 'host', displayName: 'JavaScript' },
        typescript: {
          kind: 'ecosystem',
          parent: 'javascript',
          displayName: 'TypeScript',
        },
      },
    });
    expect(parsed.languages.typescript?.parent).toBe('javascript');
  });

  it('rejects an ecosystem without a parent', () => {
    expect(() =>
      parseLanguages({
        version: '0.1.0',
        languages: {
          typescript: { kind: 'ecosystem', displayName: 'TypeScript' },
        },
      }),
    ).toThrow(/parent/);
  });

  it('rejects a host that declares a parent', () => {
    expect(() =>
      parseLanguages({
        version: '0.1.0',
        languages: {
          python: { kind: 'host', parent: 'java', displayName: 'Python' },
        },
      }),
    ).toThrow(/must not declare a parent/);
  });

  it('preserves extracted surface metadata without claiming shipped translations', () => {
    const parsed = parseLanguages({
      version: '0.4.0',
      surface_model: 'Language cores and their API surfaces',
      languages: {
        javascript: { kind: 'host', displayName: 'JavaScript' },
        node: { kind: 'platform', parent: 'javascript', displayName: 'Node.js', status: 'extracted', note: 'Runtime APIs' },
        sqlite: { kind: 'dialect', parent: 'sql', displayName: 'SQLite' },
        sql: { kind: 'dsl', displayName: 'SQL' },
        django: { kind: 'templating', parent: 'python', displayName: 'Django templates' },
        python: { kind: 'host', displayName: 'Python' },
        embedded: { kind: 'embedded-dsl', displayName: 'Embedded syntax' },
        horizon: { kind: 'horizon-language', displayName: 'Future target', status: 'planned' },
      },
    });
    expect(parsed.languages.node?.status).toBe('extracted');
    expect(parsed.languages.node?.note).toBe('Runtime APIs');
    expect(parsed.surface_model).toBe('Language cores and their API surfaces');
  });

  it('rejects missing parents for dialects as well as ecosystems', () => {
    expect(() => parseLanguages({ version: '0.1.0', languages: {
      sqlite: { kind: 'dialect', parent: 'sql', displayName: 'SQLite' },
    } })).toThrow(/not declared/);
  });

  it('rejects cyclic parent relationships', () => {
    expect(() => parseLanguages({ version: '0.1.0', languages: {
      one: { kind: 'ecosystem', parent: 'two', displayName: 'One' },
      two: { kind: 'ecosystem', parent: 'one', displayName: 'Two' },
    } })).toThrow(/cycle/);
  });
});
