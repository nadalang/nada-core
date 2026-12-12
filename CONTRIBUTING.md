# Contributing to nada-core (and NADA)

Start with [README.md](README.md) and [LICENSE](LICENSE). Before starting a large change, open an issue or email [chris@nadalang.org](mailto:chris@nadalang.org) to confirm scope.

## How to fork, build, and test

```sh
git clone https://github.com/<your-fork>/nada-core.git
cd nada-core
npm ci --ignore-scripts
npm run build
npm test
node examples/project.mjs
```

Create a focused branch, add regression tests for any behavior change, verify `npm run build && npm test` pass cleanly, and open a Pull Request.

## Role-based ways to help

- **Professional programmers:** Fix Tree-sitter projection edge cases, verify upstream grammar licenses and reproducible build recipes, improve reverse-lookup/Unicode/RTL handling, or build adapters for editors (VS Code, Zed, Neovim, CodeMirror, Monaco).
- **Professional linguists & translators:** Review collision-firewall concept clusters at [nadalang.org/atlas/clusters](https://nadalang.org/atlas/clusters) and open a Translation Review issue with the artifact version/hash, code language, locale/script, canonical term, current display, proposed wording, and sibling collision checks.
- **Teachers:** Run a small consented classroom pilot using [web.nada.build](https://web.nada.build) or `nada-core` and report which localized terms clarify concepts vs. cause confusion.
- **Curriculum designers:** Help refine and localize the practical full-stack web development curriculum at [nadalang.org/curriculum](https://nadalang.org/curriculum).

## Rules for safe contributions

- Keep canonical source files untouched; never introduce silent ambiguous reverse lookups.
- Strip credentials, private keys, and student or personal data from all logs and examples.
- Label model-generated draft translations honestly until qualified human review supplies new evidence.
- Retain upstream notices and third-party licenses. Contributions use the existing license of the modified files (MPL-2.0 for original engine code). No CLA is required.

Maintainer: Christopher Shelley ([chris@nadalang.org](mailto:chris@nadalang.org)).
