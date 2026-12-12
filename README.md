# nada-core

**Parse-aware programming vocabulary projection over canonical source files.**

`nada-core` is the standalone, deterministic TypeScript/Node.js projection engine at the heart of **[NADA](https://nadalang.org)**. Given canonical source code (for example standard JavaScript or Python) and a localization mapping artifact, it parses the file with Tree-sitter and returns exact positioned display spans so an editor can show programming vocabulary in another human language while leaving the saved source file 100% untouched and compatible with existing compilers, linters, and Git.

```js
// Canonical source saved on disk:
if (ready) {
  return value;
}

// Projected display spans returned by nada-core (German fixture):
// "if"     -> "wenn"
// "return" -> "zurück"
```

- **Project home & interactive coverage wall:** [nadalang.org](https://nadalang.org)
- **Live free browser IDE:** [web.nada.build](https://web.nada.build) ([nada.build](https://nada.build))
- **Practical web development curriculum:** [nadalang.org/curriculum](https://nadalang.org/curriculum)
- **Concept clusters (concept clusters):** [nadalang.org/atlas/clusters](https://nadalang.org/atlas/clusters)

---

## What is it for, and is it for me?

`nada-core` is built for:
- **Developers & editor builders** embedding localized vocabulary views into VS Code, Zed, Neovim, browser playgrounds, or teaching platforms without forking any programming language.
- **CS educators & curriculum designers** building native-language learning environments where students still produce standard, runnable code.
- **Linguists & native-language reviewers** inspecting deterministic projection, reverse lookup, and ambiguity checks (`isAmbiguous`) without guessing.
- **Learners** who want to inspect how NADA works under the hood or run the live browser IDE at [web.nada.build](https://web.nada.build).

---

## How do I use it? (Quick start in under 2 minutes)

Requires **Node.js 22.24 or newer** (see `.nvmrc`) and `npm`. Dependency installation requires registry access. The built example runs locally with a small fixture:

```sh
git clone https://github.com/nadalang/nada-core.git
cd nada-core
npm ci --ignore-scripts
npm run build
node examples/project.mjs
```

The offline example runs a small German JavaScript fixture and prints `if -> wenn` and `return -> zurück`.

### Programmatic API

```js
import { createRegistry, initParsers, projectSource } from './dist/index.js';

await initParsers();
const registry = createRegistry(mappingFiles);
const { spans } = await projectSource('javascript', source, 'de', registry);
```

`mappingFiles` is an array of mapping objects matching `dist/mapping.schema.json` (each specifies code language, locale, vocabulary surface, version, provenance, and entries). See [examples/project.mjs](examples/project.mjs) for a complete runnable script.

---

## How do I test it?

```sh
npm ci --ignore-scripts
npm run build
npm test
```

- Runs the standalone Vitest unit suite covering JavaScript, TypeScript, TSX, Python, HTML, and CSS tokenization, span projection, reverse-lookup ambiguity refusal (`isAmbiguous`), and source-byte preservation.
- The optional external legacy-corpus test suite is skipped automatically unless `NADA_MAPPINGS_DIR` is set.

---

## Behavior and honest limits

- **Canonical preservation:** Missing vocabulary stays in its canonical form. Strings and comments are untouched by the normal keyword projection path.
- **Explicit ambiguity safety:** Reverse lookup refuses to guess when a localized display maps to multiple canonical tokens in the same scope. Call `isAmbiguous` to distinguish ambiguity from a missing entry.
- **Bundled grammars:** npm dependencies supply JavaScript, TypeScript, TSX, Python, HTML, and CSS grammars. Additional grammars require their own verified WASM assets and upstream notices (`initParsers({ wasmDir })` or `loadWasm` in browser builds).
- **Coverage and review:** Inspect [the generated language-pair explorer](https://nadalang.org/#languages). Stored mappings, pipeline measurements, native review and tested editor integration are separate measures.

---

## How do I learn programming with NADA?

If you are learning to code in your native language:
1. Open the free browser IDE at **[web.nada.build](https://web.nada.build)** and pick your language.
2. Read the practical full-stack web development curriculum at **[nadalang.org/curriculum](https://nadalang.org/curriculum)** (created by Christopher Shelley from 2,000+ lessons taught, covering HTML, Flexbox CSS, JavaScript, Node.js servers, APIs, SQL, React, and Git, and actively being localized with NADA).

---

## How do I fork and contribute?

1. Click **Fork** on GitHub and clone your fork.
2. Run `npm ci --ignore-scripts && npm run build && npm test`.
3. Create a branch, add a regression test for your fix or feature, and open a Pull Request.

See **[CONTRIBUTING.md](CONTRIBUTING.md)** for dedicated guides for:
- **Teachers** (running small consented classroom pilots)
- **Curriculum designers** (refining and localizing starter exercises)
- **Professional programmers** (Tree-sitter projection edge cases, grammar provenance, editor adapters)
- **Professional linguists & translators** (reviewing collision-firewall concept clusters at [nadalang.org/atlas/clusters](https://nadalang.org/atlas/clusters))

---

## License & contact

- Original engine code in this repository is licensed under **[MPL-2.0](LICENSE)**.
- Third-party parser dependencies retain their own licenses (see notices in the repository).
- In the wider NADA project, localization data and explanatory prose use **CC-BY-4.0**, the translation pipeline uses **AGPL-3.0-or-later**, and websites/helper tools use **MIT**.
- Maintained by **Christopher Shelley** ([chris@nadalang.org](mailto:chris@nadalang.org)). For sponsorships, classroom pilots, or partnerships, see [nadalang.org/funding](https://nadalang.org/funding).
