import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { VERSION, SCHEMA_VERSION, COMPOSER_VERSION } from './version.js';
import { createRegistry } from './registry.js';

describe('version and artifact compatibility', () => {
  it('keeps the SDK version identical to package metadata', () => {
    const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
    expect(VERSION).toBe(pkg.version);
  });
  it('accepts supported, declared artifact requirements', () => {
    expect(() => createRegistry({ brain: { version: '1.1.0-alpha.8', schemaVersion: SCHEMA_VERSION, requires: { schema: '1.x', engine: '>=0.1.0', composer: COMPOSER_VERSION } }, files: [] })).not.toThrow();
  });
  it('rejects incompatible, unknown and malformed requirements', () => {
    for (const requires of [{ engine: '>=99.0.0' }, { schema: '2.x' }, { composer: 'invalid' }, { unknown: '*' }]) {
      expect(() => createRegistry({ brain: { version: '1.0.0', requires }, files: [] })).toThrow(/requirement/);
    }
    expect(() => createRegistry({ brain: { version: '1.0.0', schemaVersion: '2.0.0' }, files: [] })).toThrow(/schema/);
  });
});
