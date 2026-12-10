import assert from 'node:assert/strict';
import { createRegistry, initParsers, projectSource } from '../dist/index.js';

// A small hand-written fixture demonstrates the API without downloading a corpus.
// This example is not a claim about the coverage or quality of the full dataset.
const registry = createRegistry([{
  language: 'javascript', locale: 'de', surface: 'keywords',
  source: 'manual', version: '0.1.0',
  entries: { if: { display: 'wenn' }, return: { display: 'zurück' } },
}]);
const source = 'if (ready) return value;\n';
await initParsers();
const projection = await projectSource('javascript', source, 'de', registry);
assert.deepEqual(projection.spans.map(({ canonical, display }) => [canonical, display]), [
  ['if', 'wenn'], ['return', 'zurück'],
]);
assert.equal(source, 'if (ready) return value;\n');
console.log(projection.spans.map(({ canonical, display }) => `${canonical} -> ${display}`).join('\n'));
