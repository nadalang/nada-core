# NADA core

NADA returns display spans that show translated programming vocabulary over canonical source. An editor can draw those spans while the saved program keeps its usual syntax and toolchain.

## Try it locally

Use Node.js 22.24.0 and run:

```sh
npm ci --ignore-scripts
npm run build
node examples/project.mjs
npm test
```

The example shows two JavaScript terms using a small German fixture. It runs offline after dependencies install. The engine includes npm parser dependencies for JavaScript, TypeScript, TSX, Python, HTML and CSS. Coverage depends on the grammar and mappings the caller loads. The release includes the bundled example and the mapping schemas. Extended word lists, nested-language data, numeral tables and identifier research tables are outside this source snapshot. Text without a mapping stays canonical.

See [examples/project.mjs](examples/project.mjs) for the full input and output. The [mapping schema generator](scripts/generate-json-schema.ts) writes JSON Schemas into `dist`. Integrations can supply their own mappings and parser assets. Check reverse lookup ambiguity before changing any source.

## Contribute

Report a reproducible issue or suggest an integration using [CONTRIBUTING.md](CONTRIBUTING.md). For translation reports, include the locale, language, canonical term and the exact mapping input. For funding, classroom trials and partnerships, contact [chris@nadalang.org](mailto:chris@nadalang.org). See [SECURITY.md](SECURITY.md) for private security reports.

## License

The engine is licensed under [MPL-2.0](LICENSE). Dependency notices accompany the source. Your programs can keep their existing licenses. The example's mappings are part of the licensed example code.
