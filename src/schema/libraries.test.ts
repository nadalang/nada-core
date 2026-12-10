import { describe, expect, it } from 'vitest';
import { parseLibraries, topologicalLibraryOrder } from './libraries.js';

const validManifest = {
  version: '0.1.0',
  principle:
    'When adding a library, declare its dependency closure, primary parent, and conceptual siblings so the clusterer can inherit upstream concepts.',
  libraries: {
    numpy: {
      ecosystem: 'python',
      registry: 'pypi',
      depends_on: [],
      primary_parent: null,
      version_pin: '2.x',
      traffic_tier: 'high',
    },
    pandas: {
      ecosystem: 'python',
      registry: 'pypi',
      depends_on: ['numpy'],
      primary_parent: 'numpy',
      version_pin: '2.x',
      traffic_tier: 'high',
    },
    matplotlib: {
      ecosystem: 'python',
      registry: 'pypi',
      depends_on: ['numpy'],
      primary_parent: 'numpy',
      version_pin: '3.x',
      traffic_tier: 'high',
    },
    seaborn: {
      ecosystem: 'python',
      registry: 'pypi',
      depends_on: ['matplotlib', 'numpy', 'pandas'],
      primary_parent: 'matplotlib',
      version_pin: '0.13.x',
      traffic_tier: 'high',
    },
    plotext: {
      ecosystem: 'python',
      registry: 'pypi',
      depends_on: ['numpy'],
      primary_parent: 'numpy',
      conceptual_siblings: ['matplotlib'],
      version_pin: '5.x',
      traffic_tier: 'medium',
    },
  },
};

describe('parseLibraries', () => {
  it('accepts a well-formed manifest', () => {
    const parsed = parseLibraries(validManifest);
    expect(Object.keys(parsed.libraries)).toEqual([
      'numpy',
      'pandas',
      'matplotlib',
      'seaborn',
      'plotext',
    ]);
    expect(parsed.libraries.seaborn?.primary_parent).toBe('matplotlib');
    expect(parsed.libraries.plotext?.conceptual_siblings).toEqual(['matplotlib']);
  });

  it('rejects unknown depends_on entries', () => {
    const bad = {
      ...validManifest,
      libraries: {
        ...validManifest.libraries,
        seaborn: {
          ...validManifest.libraries.seaborn,
          depends_on: ['matplotlib', 'numpy', 'pandas', 'libnotexist'],
        },
      },
    };
    expect(() => parseLibraries(bad)).toThrow(/libnotexist/);
  });

  it('rejects unknown primary_parent', () => {
    const bad = {
      ...validManifest,
      libraries: {
        ...validManifest.libraries,
        seaborn: {
          ...validManifest.libraries.seaborn,
          primary_parent: 'ghost',
        },
      },
    };
    expect(() => parseLibraries(bad)).toThrow(/ghost/);
  });

  it('rejects unknown conceptual_siblings', () => {
    const bad = {
      ...validManifest,
      libraries: {
        ...validManifest.libraries,
        plotext: {
          ...validManifest.libraries.plotext,
          conceptual_siblings: ['matplotlib', 'phantomlib'],
        },
      },
    };
    expect(() => parseLibraries(bad)).toThrow(/phantomlib/);
  });

  it('rejects invalid library names', () => {
    const bad = {
      ...validManifest,
      libraries: {
        ...validManifest.libraries,
        BadName: {
          ecosystem: 'python',
          registry: 'pypi',
          depends_on: [],
          primary_parent: null,
          version_pin: '1.x',
          traffic_tier: 'low',
        },
      },
    };
    expect(() => parseLibraries(bad)).toThrow();
  });

  it('accepts null primary_parent for leaf libraries', () => {
    const parsed = parseLibraries(validManifest);
    expect(parsed.libraries.numpy?.primary_parent).toBeNull();
  });
});

describe('topologicalLibraryOrder', () => {
  it('orders dependencies before dependents (leaves first)', () => {
    const { libraries } = parseLibraries(validManifest);
    const order = topologicalLibraryOrder(libraries, ['seaborn']);
    // numpy must come before pandas, matplotlib must come before seaborn, etc.
    expect(order.indexOf('numpy')).toBeLessThan(order.indexOf('pandas'));
    expect(order.indexOf('numpy')).toBeLessThan(order.indexOf('matplotlib'));
    expect(order.indexOf('matplotlib')).toBeLessThan(order.indexOf('seaborn'));
    expect(order.indexOf('pandas')).toBeLessThan(order.indexOf('seaborn'));
    expect(order[order.length - 1]).toBe('seaborn');
  });

  it('starts from numpy when given numpy (leaf case)', () => {
    const { libraries } = parseLibraries(validManifest);
    const order = topologicalLibraryOrder(libraries, ['numpy']);
    expect(order).toEqual(['numpy']);
  });

  it('handles plotext + seaborn together — dedupes shared ancestors', () => {
    const { libraries } = parseLibraries(validManifest);
    const order = topologicalLibraryOrder(libraries, ['plotext', 'seaborn']);
    // Both depend on numpy — numpy should only appear once.
    const numpyCount = order.filter((l) => l === 'numpy').length;
    expect(numpyCount).toBe(1);
    expect(order).toContain('plotext');
    expect(order).toContain('seaborn');
  });

  it('throws on cyclic dependencies', () => {
    const cyclic = {
      ...validManifest,
      libraries: {
        a: {
          ecosystem: 'python',
          registry: 'pypi',
          depends_on: ['b'],
          primary_parent: null,
          version_pin: '1.x',
          traffic_tier: 'low',
        },
        b: {
          ecosystem: 'python',
          registry: 'pypi',
          depends_on: ['a'],
          primary_parent: null,
          version_pin: '1.x',
          traffic_tier: 'low',
        },
      },
    };
    const { libraries } = parseLibraries(cyclic);
    expect(() => topologicalLibraryOrder(libraries, ['a'])).toThrow(/cyclic/);
  });
});
