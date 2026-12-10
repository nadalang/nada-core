import { describe, expect, it } from 'vitest';
import { createRegistry } from './registry.js';
import type { MappingFile } from './schema/mapping.js';

const mapping = (entries: MappingFile['entries']): MappingFile => ({
  language: 'python', locale: 'de', surface: 'keywords', version: '0.1.0', source: 'manual', entries,
});

describe('reverse mapping safety', () => {
  it('refuses a shared display instead of choosing the last canonical term', () => {
    const registry = createRegistry([mapping({ first: { display: 'gleich' }, second: { display: 'gleich' } })]);
    expect(registry.reverseLookup('python', 'de', 'keywords', 'gleich')).toBeUndefined();
    expect(registry.isAmbiguous('python', 'de', 'keywords', 'gleich')).toBe(true);
    expect(registry.lookup('python', 'de', 'keywords', 'first')).toBe('gleich');
  });

  it('keeps a display ambiguous when a third canonical term shares it', () => {
    const registry = createRegistry([mapping({ first: { display: 'gleich' }, second: { display: 'gleich' }, third: { display: 'gleich' } })]);
    expect(registry.reverseLookup('python', 'de', 'keywords', 'gleich')).toBeUndefined();
  });

  it('removes stale reverse aliases after a later file changes the forward mapping', () => {
    const registry = createRegistry([mapping({ if: { display: 'alt' } }), mapping({ if: { display: 'wenn' } })]);
    expect(registry.reverseLookup('python', 'de', 'keywords', 'alt')).toBeUndefined();
    expect(registry.reverseLookup('python', 'de', 'keywords', 'wenn')).toBe('if');
  });

  it('keeps unrelated scopes independent', () => {
    const registry = createRegistry([
      mapping({ if: { display: 'gleich' }, else: { display: 'gleich' } }),
      { ...mapping({ return: { display: 'gleich' } }), locale: 'fr' },
    ]);
    expect(registry.reverseLookup('python', 'fr', 'keywords', 'gleich')).toBe('return');
    expect(registry.isAmbiguous('python', 'fr', 'keywords', 'gleich')).toBe(false);
  });

  it('removes a stale full form when an override no longer supplies one', () => {
    const registry = createRegistry([
      mapping({ if: { display: 'alt', full: 'alte Form' } }),
      mapping({ if: { display: 'wenn' } }),
    ]);
    expect(registry.lookupFull('python', 'de', 'keywords', 'if')).toBeUndefined();
  });
});
