import { describe, expect, it } from 'vitest';
import { getLanguageProfile, getLanguagesPerConcept } from './language-profile.js';
import type { ConceptGraph } from './schema/concepts.js';

const graph: ConceptGraph = {
  version: '0.1.0',
  concepts: {
    conditional_branch: {
      description: 'Begins a conditional branch.',
      members: ['python:keywords:if', 'kotlin:keywords:if', 'swift:keywords:if'],
      super_family: 'control_flow',
    },
    function_declaration: {
      description: 'Introduces a function definition.',
      members: ['python:keywords:def', 'kotlin:keywords:fun'],
      super_family: 'function',
    },
    loop_iterate: {
      description: 'Iterates over a sequence.',
      members: ['python:keywords:for'],
      super_family: 'control_flow',
    },
    pattern_match: {
      description: 'Match on shape of a value.',
      members: ['rust:keywords:match'],
      super_family: 'pattern_matching',
    },
  },
};

describe('getLanguageProfile', () => {
  it('classifies concepts as contributed when the language has a member', () => {
    const profile = getLanguageProfile('python', graph);
    expect(profile.contributed).toEqual(new Set(['conditional_branch', 'function_declaration', 'loop_iterate']));
  });

  it('puts concepts the language has no member in AND no interrogation result into unknown', () => {
    const profile = getLanguageProfile('python', graph);
    expect(profile.unknown).toEqual(new Set(['pattern_match']));
    expect(profile.absent.size).toBe(0);
  });

  it('records absent verdicts from interrogation', () => {
    const profile = getLanguageProfile('kotlin', graph, {
      interrogation: {
        reverse_pass: {
          results: {
            loop_iterate: { verdict: 'absent' },
          },
        },
      },
    });
    expect(profile.absent.has('loop_iterate')).toBe(true);
    expect(profile.unknown.has('loop_iterate')).toBe(false);
  });

  it('promotes interrogation-present-but-no-member-yet to contributed (pending member apply)', () => {
    const profile = getLanguageProfile('rust', graph, {
      interrogation: {
        reverse_pass: {
          results: {
            conditional_branch: { verdict: 'present' },
          },
        },
      },
    });
    expect(profile.contributed.has('conditional_branch')).toBe(true);
  });

  it('rolls up super-family coverage', () => {
    const profile = getLanguageProfile('python', graph);
    expect(profile.superFamilyCoverage.get('control_flow')).toEqual({ contributed: 2, total: 2 });
    expect(profile.superFamilyCoverage.get('function')).toEqual({ contributed: 1, total: 1 });
    expect(profile.superFamilyCoverage.get('pattern_matching')).toEqual({ contributed: 0, total: 1 });
  });

  it('handles a fully-planned language (empty contributed, all unknown)', () => {
    const profile = getLanguageProfile('haskell', graph, { status: 'planned' });
    expect(profile.contributed.size).toBe(0);
    expect(profile.absent.size).toBe(0);
    expect(profile.unknown.size).toBe(profile.totalConcepts);
    expect(profile.status).toBe('planned');
  });

  it('contributed + absent + unknown partitions the concept set exactly', () => {
    const profile = getLanguageProfile('kotlin', graph, {
      interrogation: { reverse_pass: { results: { pattern_match: { verdict: 'absent' } } } },
    });
    const total = profile.contributed.size + profile.absent.size + profile.unknown.size;
    expect(total).toBe(profile.totalConcepts);
    // No overlap.
    const all = new Set<string>();
    for (const id of profile.contributed) all.add(id);
    for (const id of profile.absent) all.add(id);
    for (const id of profile.unknown) all.add(id);
    expect(all.size).toBe(profile.totalConcepts);
  });
});

describe('getLanguagesPerConcept', () => {
  it('inverts the graph: each concept → set of contributing languages', () => {
    const per = getLanguagesPerConcept(graph);
    expect(per.get('conditional_branch')).toEqual(new Set(['python', 'kotlin', 'swift']));
    expect(per.get('pattern_match')).toEqual(new Set(['rust']));
  });
});
