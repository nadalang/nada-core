import { describe, expect, it } from 'vitest';
import {
  type AnchorMatch,
  checkTerminologyDrift,
  findApplicableAnchors,
  honorsAnchor,
} from './glossary.js';
import { type GlossaryFile, parseGlossary } from './schema/glossary.js';

const fr: GlossaryFile = {
  locale: 'fr',
  version: '0.1.0',
  anchors: {
    state: {
      english_anchor: 'state',
      target_base: 'état',
      triggers: ['state', 'stateful', 'stateless'],
      source: 'manual',
    },
    iterate: {
      english_anchor: 'iterate',
      target_base: 'itér',
      triggers: ['iterate', 'iteration', 'loop', 'loops'],
      source: 'manual',
    },
    branch: {
      english_anchor: 'branch',
      target_base: 'branche',
      triggers: ['branch', 'branches', 'conditional'],
      source: 'manual',
    },
  },
};

describe('parseGlossary', () => {
  it('accepts a well-formed glossary file', () => {
    expect(() => parseGlossary(fr)).not.toThrow();
  });

  it('rejects an anchor id that is not snake_case', () => {
    expect(() =>
      parseGlossary({ ...fr, anchors: { ...fr.anchors, BadId: fr.anchors.state } }),
    ).toThrow(/snake_case/);
  });

  it('rejects two anchors that map to the same target_base', () => {
    // état already taken by `state`; adding another anchor mapping to état must fail.
    expect(() =>
      parseGlossary({
        ...fr,
        anchors: {
          ...fr.anchors,
          condition_holds: {
            english_anchor: 'condition_holds',
            target_base: 'état',
            triggers: ['condition'],
            source: 'manual',
          },
        },
      }),
    ).toThrow(/target_base .*état.* is already used/);
  });

  it('rejects two anchors with the same english_anchor', () => {
    expect(() =>
      parseGlossary({
        ...fr,
        anchors: {
          ...fr.anchors,
          state_dup: {
            english_anchor: 'state',
            target_base: 'condition',
            triggers: ['state'],
            source: 'manual',
          },
        },
      }),
    ).toThrow(/english_anchor .*state.* already declared/);
  });

  it('requires at least one trigger', () => {
    expect(() =>
      parseGlossary({
        ...fr,
        anchors: {
          empty: {
            english_anchor: 'empty',
            target_base: 'vide',
            triggers: [],
            source: 'manual',
          } as never, // bypass TS to test the runtime guard
        },
      }),
    ).toThrow();
  });

  it('confidence must be in [0, 1] when present', () => {
    expect(() =>
      parseGlossary({
        ...fr,
        anchors: {
          state2: {
            english_anchor: 'state2',
            target_base: 'condition',
            triggers: ['state'],
            confidence: 1.5,
            source: 'manual',
          },
        },
      }),
    ).toThrow();
  });
});

describe('findApplicableAnchors', () => {
  it('matches a trigger appearing in the description', () => {
    const matches = findApplicableAnchors(
      { description: 'The state of a UI component.' },
      fr,
    );
    expect(matches).toHaveLength(1);
    expect(matches[0]?.anchorId).toBe('state');
    expect(matches[0]?.matchedTriggers).toContain('state');
  });

  it('matches a trigger appearing in the intent', () => {
    const matches = findApplicableAnchors(
      { description: 'A reactive container.', intent: 'holds state for a component' },
      fr,
    );
    expect(matches.find((m) => m.anchorId === 'state')).toBeDefined();
  });

  it('is case-insensitive', () => {
    const matches = findApplicableAnchors(
      { description: 'BRANCH that runs when the condition holds.' },
      fr,
    );
    expect(matches.find((m) => m.anchorId === 'branch')).toBeDefined();
  });

  it('returns multiple anchors when triggers from different anchors fire', () => {
    const matches = findApplicableAnchors(
      { description: 'A loop that mutates state.' },
      fr,
    );
    const ids = new Set(matches.map((m) => m.anchorId));
    expect(ids.has('state')).toBe(true);
    expect(ids.has('iterate')).toBe(true);
  });

  it('returns an empty list when no triggers fire', () => {
    const matches = findApplicableAnchors(
      { description: 'A widget that draws to the screen.' },
      fr,
    );
    expect(matches).toEqual([]);
  });
});

describe('honorsAnchor', () => {
  it('returns true when the display contains the base as a substring', () => {
    expect(honorsAnchor('état', fr.anchors.state as never)).toBe(true);
    expect(honorsAnchor('étatHolder', fr.anchors.state as never)).toBe(true);
  });

  it('is case-insensitive', () => {
    expect(honorsAnchor('ÉTAT', fr.anchors.state as never)).toBe(true);
  });

  it('matches a stem against a derived form', () => {
    // base "itér" matches "itérer" and "itération"
    expect(honorsAnchor('itérer', fr.anchors.iterate as never)).toBe(true);
    expect(honorsAnchor('itération', fr.anchors.iterate as never)).toBe(true);
  });

  it('returns false when the display does not contain the base', () => {
    expect(honorsAnchor('statut', fr.anchors.state as never)).toBe(false);
  });
});

describe('checkTerminologyDrift', () => {
  it('reports zero violations when the display honors every applicable anchor', () => {
    const matches: AnchorMatch[] = [
      { anchorId: 'state', anchor: fr.anchors.state as never, matchedTriggers: ['state'] },
    ];
    const report = checkTerminologyDrift('étatHolder', matches);
    expect(report.violatedAnchors).toHaveLength(0);
    expect(report.conformantAnchors).toHaveLength(1);
  });

  it('reports the offending anchor when the display drifts', () => {
    const matches: AnchorMatch[] = [
      { anchorId: 'state', anchor: fr.anchors.state as never, matchedTriggers: ['state'] },
    ];
    const report = checkTerminologyDrift('statut', matches);
    expect(report.violatedAnchors).toHaveLength(1);
    expect(report.violatedAnchors[0]?.anchorId).toBe('state');
  });

  it('handles partial conformance — honors one anchor but drifts on another', () => {
    const matches: AnchorMatch[] = [
      { anchorId: 'state', anchor: fr.anchors.state as never, matchedTriggers: ['state'] },
      {
        anchorId: 'iterate',
        anchor: fr.anchors.iterate as never,
        matchedTriggers: ['iterate'],
      },
    ];
    // honors state ("étatItérer" contains état) but drifts on iterate (no itér).
    const report = checkTerminologyDrift('étatBoucle', matches);
    expect(report.conformantAnchors.map((m) => m.anchorId)).toEqual(['state']);
    expect(report.violatedAnchors.map((m) => m.anchorId)).toEqual(['iterate']);
  });
});
