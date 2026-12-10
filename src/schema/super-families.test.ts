import { describe, expect, it } from 'vitest';
import { parseSuperFamilies, superFamilyIds } from './super-families.js';

const valid = {
  version: '0.1.0',
  super_families: {
    control_flow: {
      name: 'Control Flow',
      description: 'How execution moves through code. Conditionals, loops, jumps, defers.',
      rationale: 'The single most universal family — every language has if, for, break, return.',
      examples: ['conditional_branch', 'loop_iterate', 'break_loop'],
    },
    function: {
      name: 'Function',
      description: 'Named or anonymous routines. Declaration, application, parameters, returns.',
      rationale: 'Functions are the universal unit of abstraction.',
      examples: ['function_declaration', 'function_anonymous'],
    },
  },
};

describe('parseSuperFamilies', () => {
  it('accepts a well-formed file', () => {
    expect(() => parseSuperFamilies(valid)).not.toThrow();
  });

  it('rejects an id that is not snake_case', () => {
    expect(() =>
      parseSuperFamilies({
        ...valid,
        super_families: {
          ...valid.super_families,
          BadId: valid.super_families.control_flow,
        },
      }),
    ).toThrow(/snake_case/);
  });

  it('rejects two families sharing a name', () => {
    expect(() =>
      parseSuperFamilies({
        ...valid,
        super_families: {
          ...valid.super_families,
          control_flow_dup: {
            name: 'Control Flow', // collides with `control_flow`
            description: 'A duplicate.',
            rationale: 'Should fail.',
            examples: ['dup'],
          },
        },
      }),
    ).toThrow(/already used/);
  });

  it('requires at least one example per family', () => {
    expect(() =>
      parseSuperFamilies({
        ...valid,
        super_families: {
          empty: {
            name: 'Empty',
            description: 'No examples should fail.',
            rationale: 'Examples anchor the family.',
            examples: [],
          },
        },
      }),
    ).toThrow();
  });
});

describe('superFamilyIds', () => {
  it('returns every declared family id', () => {
    const ids = superFamilyIds(parseSuperFamilies(valid));
    expect(ids).toContain('control_flow');
    expect(ids).toContain('function');
  });
});
