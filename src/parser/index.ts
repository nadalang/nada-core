import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Language, Parser } from 'web-tree-sitter';
import { hasGuest, embeddedGuests } from '../embedding/registry.js';
import type { ProgLang } from '../schema/mapping.js';
import extraKeywords from './extra-keywords.json' with { type: 'json' };

// Keyword sets for the languages classified via their extracted keyword surface — i.e. the `default:`
// branch of isKeywordNodeType() (java, go, rust, …). Web-core langs (python/js/ts/sql/html/css/…) have
// bespoke classifiers above and never read this. tree-sitter emits reserved words as anonymous nodes whose
// type IS the keyword text, so "node type is in the keyword set" is a sound, generic classifier; the lookup
// stays dictionary-gated downstream, so only words actually in the brain render.
//
// extra-keywords.json is GENERATED from the pipeline extraction — DO NOT hand-edit it. Single source of
// truth: foundation/pipeline/1-languages/extracted/<lang>/surface.json, merged by scripts/gen-keywords.mjs
// (run automatically by `npm run build`). This is what kills the old hand-copied-subset drift.
const EXTRA_KW: Record<string, Set<string>> = Object.fromEntries(
  Object.entries(extraKeywords as Record<string, string[]>).map(([k, v]) => [k, new Set(v)]),
);

export type TokenKind =
  | 'keyword'
  | 'identifier'
  /**
   * An identifier in callee position — e.g. `print` in `print("hi")`. Treated
   * separately from plain identifiers because it's the right candidate for
   * stdlib-surface projection lookups. Only emitted for *bare-identifier*
   * callees (not attribute accesses like `os.path.join`); the latter remains
   * a plain `identifier` until we have name resolution.
   */
  | 'stdlib_callee'
  | 'string'
  | 'number'
  | 'comment'
  | 'other';

/**
 * A coarse visual category for the editor overlay, derived from the tree-sitter node type — so a
 * localized token can be painted like the token it replaced (HTML tag vs attribute vs CSS property
 * vs keyword …) instead of one flat colour. Mapped to the active theme's textmate scope colours by
 * the editor extension.
 */
export type TokenScope =
  | 'keyword'
  | 'function'
  | 'type'
  | 'tag'
  | 'attribute'
  | 'property'
  | 'value'
  | 'string'
  | 'number';

export interface Position {
  line: number;
  column: number;
}

export interface Token {
  kind: TokenKind;
  text: string;
  start: Position;
  end: Position;
  /**
   * The guest language this token belongs to, when it came from an embedded block (the JS inside an
   * HTML `<script>`, the CSS inside `<style>`). Undefined for host-language tokens. The projection
   * layer looks a token up under THIS language, not the file's — so embedded JS resolves against the
   * `javascript` surface (the same one a standalone `.js` uses), not the host `html` surface. Without
   * it, `<script>` JS only matched whatever vocab was duplicated into the host surface.
   */
  language?: ProgLang;
  /**
   * Visual category for the editor overlay's per-token colouring (see {@link TokenScope}). Optional:
   * when absent the renderer falls back to the surface colour (keyword / function).
   */
  scope?: TokenScope;
  /**
   * True when this token is a BARE-identifier callee whose name the user DECLARES in this file (a
   * function/variable/class/parameter the author coined). It collides with stdlib vocab but is the
   * user's own code, so the projection leaves it English unless `userCode` localization is opted in.
   * Member calls (`lib.add()`) are never flagged — so a user's `add()` and a library's `.add()` in the
   * same file are handled differently. Set only when name resolution identifies the collision.
   */
  userBinding?: boolean;
}

const grammars = new Map<ProgLang, Language>();
let initialized = false;

function locateWasm(packageName: string, file: string): string {
  // Resolve from this package outward. A published package or standalone checkout has no
  // pnpm-workspace.yaml; package-local dependencies and vendored grammars must work there too.
  let current = dirname(fileURLToPath(import.meta.url));
  while (true) {
    const candidates = [
      join(current, 'node_modules', packageName, file),
      join(current, 'vendor-wasm', file),
      // Retain compatibility with the earlier workspace layout.
      join(current, 'packages', 'nada-core', 'node_modules', packageName, file),
      join(current, 'packages', 'nada-core', 'vendor-wasm', file),
    ];
    for (const candidate of candidates) {
      if (existsSync(candidate)) return candidate;
    }
    const pnpmDir = join(current, 'node_modules', '.pnpm');
    if (existsSync(pnpmDir)) {
      for (const entry of readdirSync(pnpmDir).sort()) {
        if (!entry.startsWith(`${packageName}@`)) continue;
        const candidate = join(pnpmDir, entry, 'node_modules', packageName, file);
        if (existsSync(candidate)) return candidate;
      }
    }
    const parent = dirname(current);
    if (parent === current) break;
    current = parent;
  }
  throw new Error(`Could not locate ${packageName}/${file}. Install the package dependencies or provide wasmDir/loadWasm to initParsers().`);
}

export interface InitOptions {
  /**
   * Optional override for where WASM files live. When set, this directory is
   * searched first for each grammar's WASM. The VS Code extension passes
   * its extension dist/ here because the workspace-walking fallback doesn't
   * work in a packaged extension.
   */
  wasmDir?: string;
  /**
   * Web override. Given a WASM file name (e.g. `web-tree-sitter.wasm`,
   * `tree-sitter-python.wasm`), return either its bytes (a `Uint8Array`) or a
   * URL string. When provided, this is used for BOTH the web-tree-sitter
   * runtime and every grammar INSTEAD of the Node filesystem — so `@nada/core`
   * runs in a browser / web-extension host where `node:fs` is unavailable.
   * The fs path (`wasmDir`/workspace walk) is used only when this is absent,
   * so existing Node/desktop callers are unaffected.
   */
  loadWasm?: (file: string) => Promise<Uint8Array | string> | Uint8Array | string;
}

function resolveWasm(packageName: string, file: string, override: string | undefined): string {
  if (override !== undefined) {
    const direct = join(override, file);
    if (existsSync(direct)) return direct;
  }
  return locateWasm(packageName, file);
}

/**
 * Each grammar's WASM file lives in a different npm package (or in our
 * vendor-wasm/ directory for the three we had to build ourselves). The
 * file *name* is what `Language.load()` receives; pkgName is where to find
 * it via node_modules.
 */
const GRAMMARS: Record<ProgLang, { pkgName: string; wasmFile: string } | null> = {
  python: { pkgName: 'tree-sitter-python', wasmFile: 'tree-sitter-python.wasm' },
  html: { pkgName: 'tree-sitter-html', wasmFile: 'tree-sitter-html.wasm' },
  css: { pkgName: 'tree-sitter-css', wasmFile: 'tree-sitter-css.wasm' },
  kotlin: { pkgName: 'tree-sitter-kotlin', wasmFile: 'tree-sitter-kotlin.wasm' },
  swift: { pkgName: 'tree-sitter-swift', wasmFile: 'tree-sitter-swift.wasm' },
  sql: { pkgName: 'tree-sitter-sql', wasmFile: 'tree-sitter-sql.wasm' },
  javascript: { pkgName: 'tree-sitter-javascript', wasmFile: 'tree-sitter-javascript.wasm' },
  typescript: { pkgName: 'tree-sitter-typescript', wasmFile: 'tree-sitter-typescript.wasm' },
  // TSX needs its OWN grammar: the plain `typescript` grammar can't parse JSX. (We can't reuse the
  // tsx grammar for .ts because tsx reads `<T>x` as a JSX element where .ts means a type cast.)
  tsx: { pkgName: 'tree-sitter-typescript', wasmFile: 'tree-sitter-tsx.wasm' },
  // Localized via their extracted keyword surface + a prebuilt tree-sitter wasm,
  // vendored into vendor-wasm/ from the individual npm grammar packages (recent
  // releases whose wasm is ABI-compatible with web-tree-sitter 0.26; the old
  // tree-sitter-wasms bundle was built against an incompatible ABI and silently
  // failed to load). Keyword classification is generic (EXTRA_KW).
  java: { pkgName: 'tree-sitter-java', wasmFile: 'tree-sitter-java.wasm' },
  csharp: { pkgName: 'tree-sitter-c-sharp', wasmFile: 'tree-sitter-csharp.wasm' },
  go: { pkgName: 'tree-sitter-go', wasmFile: 'tree-sitter-go.wasm' },
  rust: { pkgName: 'tree-sitter-rust', wasmFile: 'tree-sitter-rust.wasm' },
  ruby: { pkgName: 'tree-sitter-ruby', wasmFile: 'tree-sitter-ruby.wasm' },
  php: { pkgName: 'tree-sitter-php', wasmFile: 'tree-sitter-php.wasm' },
  cpp: { pkgName: 'tree-sitter-cpp', wasmFile: 'tree-sitter-cpp.wasm' },
  bash: { pkgName: 'tree-sitter-bash', wasmFile: 'tree-sitter-bash.wasm' },
  elixir: { pkgName: 'tree-sitter-elixir', wasmFile: 'tree-sitter-elixir.wasm' },
  // Web-core surfaces — wasm built via 4-editor/build-grammar.sh into vendor-wasm/.
  json: { pkgName: 'tree-sitter-json', wasmFile: 'tree-sitter-json.wasm' },
  xml: { pkgName: 'tree-sitter-xml', wasmFile: 'tree-sitter-xml.wasm' },
  xpath: { pkgName: 'tree-sitter-xpath', wasmFile: 'tree-sitter-xpath.wasm' },
  wgsl: { pkgName: 'tree-sitter-wgsl', wasmFile: 'tree-sitter-wgsl.wasm' },
  glsl: { pkgName: 'tree-sitter-glsl', wasmFile: 'tree-sitter-glsl.wasm' },
  svg: { pkgName: 'tree-sitter-xml', wasmFile: 'tree-sitter-xml.wasm' }, // SVG is XML — reuse grammar
  xslt: { pkgName: 'tree-sitter-xml', wasmFile: 'tree-sitter-xml.wasm' }, // XSLT is an XML application
  mathml: { pkgName: 'tree-sitter-xml', wasmFile: 'tree-sitter-xml.wasm' }, // MathML is an XML application
  webvtt: { pkgName: 'tree-sitter-webvtt', wasmFile: 'tree-sitter-webvtt.wasm' },
  wasm: { pkgName: 'tree-sitter-wat', wasmFile: 'tree-sitter-wasm.wasm' }, // WAT text format
  regex: { pkgName: 'tree-sitter-regex', wasmFile: 'tree-sitter-regex.wasm' },
  // Smart contracts (EVM) — vendored wasm, ABI-checked: loads cleanly on web-tree-sitter 0.26.
  // Keywords via EXTRA_KW (anonymous reserved-word nodes); numbered types via pattern in classify().
  solidity: { pkgName: 'tree-sitter-solidity', wasmFile: 'tree-sitter-solidity.wasm' },
  // Batch onboarding 2026-06-28 — vendored wasm (ABI-checked, all 18 load + parse on web-tree-sitter 0.26);
  // keyword classification generic via EXTRA_KW (now generated from EVERY token field per language);
  // localizations piggyback the shared morpheme base (no new translation).
  lua: { pkgName: 'tree-sitter-lua', wasmFile: 'tree-sitter-lua.wasm' },
  c: { pkgName: 'tree-sitter-c', wasmFile: 'tree-sitter-c.wasm' },
  r: { pkgName: 'tree-sitter-r', wasmFile: 'tree-sitter-r.wasm' },
  julia: { pkgName: 'tree-sitter-julia', wasmFile: 'tree-sitter-julia.wasm' },
  fsharp: { pkgName: 'tree-sitter-fsharp', wasmFile: 'tree-sitter-fsharp.wasm' },
  clojure: { pkgName: 'tree-sitter-clojure', wasmFile: 'tree-sitter-clojure.wasm' },
  perl: { pkgName: 'tree-sitter-perl', wasmFile: 'tree-sitter-perl.wasm' },
  powershell: { pkgName: 'tree-sitter-powershell', wasmFile: 'tree-sitter-powershell.wasm' },
  groovy: { pkgName: 'tree-sitter-groovy', wasmFile: 'tree-sitter-groovy.wasm' },
  tcl: { pkgName: 'tree-sitter-tcl', wasmFile: 'tree-sitter-tcl.wasm' },
  ada: { pkgName: 'tree-sitter-ada', wasmFile: 'tree-sitter-ada.wasm' },
  scala: { pkgName: 'tree-sitter-scala', wasmFile: 'tree-sitter-scala.wasm' },
  zig: { pkgName: 'tree-sitter-zig', wasmFile: 'tree-sitter-zig.wasm' },
  crystal: { pkgName: 'tree-sitter-crystal', wasmFile: 'tree-sitter-crystal.wasm' },
  gleam: { pkgName: 'tree-sitter-gleam', wasmFile: 'tree-sitter-gleam.wasm' },
  haskell: { pkgName: 'tree-sitter-haskell', wasmFile: 'tree-sitter-haskell.wasm' },
  ocaml: { pkgName: 'tree-sitter-ocaml', wasmFile: 'tree-sitter-ocaml.wasm' },
  erlang: { pkgName: 'tree-sitter-erlang', wasmFile: 'tree-sitter-erlang.wasm' },
  // Batch 2 (2026-06-28) — probe-confirmed load + anonymous keyword nodes on web-tree-sitter 0.26.
  awk: { pkgName: 'tree-sitter-awk', wasmFile: 'tree-sitter-awk.wasm' },
  d: { pkgName: 'tree-sitter-d', wasmFile: 'tree-sitter-d.wasm' },
  dart: { pkgName: 'tree-sitter-dart', wasmFile: 'tree-sitter-dart.wasm' },
  emacs_lisp: { pkgName: 'tree-sitter-elisp', wasmFile: 'tree-sitter-emacs_lisp.wasm' },
  gdscript: { pkgName: 'tree-sitter-gdscript', wasmFile: 'tree-sitter-gdscript.wasm' },
  graphql: { pkgName: 'tree-sitter-graphql', wasmFile: 'tree-sitter-graphql.wasm' },
  hare: { pkgName: 'tree-sitter-hare', wasmFile: 'tree-sitter-hare.wasm' },
  hcl: { pkgName: 'tree-sitter-hcl', wasmFile: 'tree-sitter-hcl.wasm' },
  lean: { pkgName: 'tree-sitter-lean', wasmFile: 'tree-sitter-lean.wasm' },
  liquid: { pkgName: 'tree-sitter-liquid', wasmFile: 'tree-sitter-liquid.wasm' },
  odin: { pkgName: 'tree-sitter-odin', wasmFile: 'tree-sitter-odin.wasm' },
  protobuf: { pkgName: 'tree-sitter-proto', wasmFile: 'tree-sitter-protobuf.wasm' },
  roc: { pkgName: 'tree-sitter-roc', wasmFile: 'tree-sitter-roc.wasm' },
  smalltalk: { pkgName: 'tree-sitter-smalltalk', wasmFile: 'tree-sitter-smalltalk.wasm' },
  verilog: { pkgName: 'tree-sitter-verilog', wasmFile: 'tree-sitter-verilog.wasm' },
  vhdl: { pkgName: 'tree-sitter-vhdl', wasmFile: 'tree-sitter-vhdl.wasm' },
  // NOTE: more prospective grammars remain vendored in vendor-wasm/ but unregistered — registering each
  // needs a matching PROG_LANGS member + extracted keyword surface (auto via gen-keywords.mjs) + (for
  // color) a tmLanguage. Onboard as a deliberate, tested pass (see ADDING-A-LANGUAGE.md).
};

/**
 * Per-language classifier — given a tree-sitter node type, decide whether
 * it's a token we should consider for translation. Each grammar has its
 * own conventions:
 *
 *   - Python:  keywords are the lowercase-spelled node types (`if`, `def`,
 *              `true`, etc.). True/False/None come through as `true`/`false`
 *              /`none` per the grammar's literal-node naming.
 *   - Kotlin / Swift: keywords are the spelled-out tokens (`fun`, `val`,
 *              `if`, `func`, `let`, etc.).
 *   - SQL:     keywords are prefixed `keyword_*` (e.g. `keyword_select`).
 *   - HTML:    no traditional "keywords" — we translate `tag_name` (`<div>`,
 *              `<p>`, etc.) which is what our concept graph models for HTML.
 *   - CSS:     we translate `property_name` (`color`, `width`, etc.).
 */
function isKeywordNodeType(language: ProgLang, nodeType: string): boolean {
  switch (language) {
    case 'python':
      return PYTHON_KEYWORD_TYPES.has(nodeType);
    case 'kotlin':
      return KOTLIN_KEYWORD_TYPES.has(nodeType);
    case 'swift':
      return SWIFT_KEYWORD_TYPES.has(nodeType);
    case 'javascript':
    case 'typescript':
    case 'tsx':
      return JS_KEYWORD_TYPES.has(nodeType);
    case 'sql':
      return nodeType.startsWith('keyword_');
    case 'html':
      // Tag names (<div>, <a>) AND attribute names (href, id, class, lang, charset, target, rel…).
      // Both live in the html keyword surface; the lookup is dictionary-gated, so standard attributes
      // localize while author-coined ones (data-*, custom attrs) stay English automatically.
      return nodeType === 'tag_name' || nodeType === 'attribute_name';
    case 'css':
      // property_name = `color`; tag_name = a type selector (`div`, `body`) OR a pseudo-element
      // name (`::before`); function_name = `rgb`/`calc`/`var`; from/to = @keyframes selectors.
      return (
        nodeType === 'property_name' ||
        nodeType === 'tag_name' ||
        nodeType === 'function_name' ||
        nodeType === 'from' ||
        nodeType === 'to'
      );
    default:
      // Generic: a reserved word from the language's extracted keyword surface.
      return EXTRA_KW[language]?.has(nodeType) ?? false;
  }
}

function classify(language: ProgLang, nodeType: string): TokenKind {
  if (isKeywordNodeType(language, nodeType)) return 'keyword';
  // JS/TS member access (`a.method`, `obj.prop`) and TS built-in types (`: string`) are looked
  // up against the stdlib surface. The lookup is dictionary-gated, so only KNOWN API/type names
  // localize — names you coined aren't in the dictionary and stay English automatically.
  if (language === 'javascript' || language === 'typescript' || language === 'tsx') {
    if (nodeType === 'property_identifier' || nodeType === 'predefined_type') return 'stdlib_callee';
  }
  // CSS value keywords (`display: flex`) and HTML attribute values (`type="text"`). Looked up
  // against the keywords surface — dictionary-gated, so only known words localize; a font name,
  // URL, or user-chosen id/class isn't in the dictionary and stays English.
  if (language === 'css' && nodeType === 'plain_value') return 'keyword';
  // CSS at-rule keywords (`@media`, `@keyframes`, `@import`) are anonymous leaves whose node type
  // IS the literal text, e.g. `@media`. Look them up (with the `@` sigil) against the keywords map.
  if (language === 'css' && nodeType.startsWith('@')) return 'keyword';
  if (language === 'html' && nodeType === 'attribute_value') return 'keyword';
  // JSON: the only localizable tokens are the value literals true/false/null (keys + string/number
  // values are author data → kept). tree-sitter-json names these node types literally.
  if (language === 'json' && (nodeType === 'true' || nodeType === 'false' || nodeType === 'null'))
    return 'keyword';
  // SVG (parsed with the XML grammar): element + attribute NAMES are `Name` nodes. Dictionary-gated
  // lookup against the svg vocab — standard names (rect, circle, fill, stroke…) localize; user-coined
  // ids/classes are `AttValue` (not `Name`), so they stay English.
  if (language === 'svg' && nodeType === 'Name') return 'keyword';
  // XPath: axis names (`child`, `descendant-or-self`), node-type tests (`node`, `comment`, `text`)
  // and word operators (`or`, `mod`) are leaf nodes whose type IS the keyword; function names
  // (`count`, `substring-before`, `normalize-space`) arrive as `identifier`. All looked up
  // (dictionary-gated) against the xpath keywords surface, so xpath vocab localizes while element
  // names you query (`book`) stay English. Only un-padded lowercase-alpha(+hyphen) types match:
  // the grammar emits ` and ` WITH surrounding spaces, which we skip so we never eat the whitespace.
  if (language === 'xpath') {
    if (nodeType === 'identifier') return 'keyword';
    if (/^[a-z][a-z-]*$/.test(nodeType)) return 'keyword';
  }
  // XML: element/attribute NAMES (`Name`), prolog pseudo-attrs (`encoding`, `standalone`),
  // enumerated literals (`yes`/`no`) and DTD keywords (`ANY`/`EMPTY`/`ENTITY`/`SYSTEM`, emitted as
  // ALL-CAPS node types) route to the keywords surface. Dictionary-gated: standard XML/DTD vocab
  // localizes; author-chosen tag/attribute names (`catalog`, `product`) and attribute VALUES
  // (`AttValue`, e.g. inStock="yes") are data and stay English.
  // XML + its applications (XSLT, MathML reuse the XML grammar): element/attribute NAMES are `Name`
  // nodes; DTD keywords are ALL-CAPS; prolog pseudo-attrs are lowercase. Dictionary-gated, so each
  // surface localizes only its own vocab (xsl:template→modèle, <mfrac> attrs…) and author names stay.
  if (language === 'xml' || language === 'xslt' || language === 'mathml') {
    if (nodeType === 'Name') return 'keyword';
    if (/^[A-Z]+$/.test(nodeType)) return 'keyword';
    if (/^[a-z]+$/.test(nodeType)) return 'keyword';
  }
  // WGSL/GLSL shaders: control/decl keywords, qualifiers, and built-in type names are anonymous
  // token nodes whose type IS the literal text (fn, let, if, uniform, vec3, texture_2d, …). All
  // dictionary-gated against the wgsl/glsl keyword surface — so real shader vocab localizes while
  // user-coined identifiers (parsed as `identifier`/`type_identifier`) stay English.
  // WebVTT: block keywords (STYLE/NOTE/REGION), cue setting names/values, and region attrs are
  // distinct token nodes. Dictionary-gated. The WEBVTT signature node (`webvtt_keyword`) is left out
  // so the magic header stays verbatim; cue payload + ::cue CSS are handled elsewhere.
  if (language === 'webvtt') {
    if (
      nodeType === 'style_keyword' || nodeType === 'region_keyword' || nodeType === 'note_keyword' ||
      nodeType === 'cue_setting_name' || nodeType === 'cue_setting_value' ||
      nodeType === 'id_attribute' || nodeType === 'scroll_attribute'
    )
      return 'keyword';
  }
  // WAT structure keywords (module, func, param, result, memory, global, mut, export, import, …) are
  // anonymous token nodes whose type IS the keyword. Instructions (op_* / pat* — dotted local.get,
  // i32.add) are split + localized per-segment in the walk; numeric types (num_type_i32) and
  // literals (dec_nat) are excluded so abbreviations stay verbatim. Dictionary-gated.
  if (language === 'wasm') {
    if (
      /^[a-z][a-z0-9_]*$/.test(nodeType) &&
      !nodeType.startsWith('op_') &&
      !nodeType.startsWith('pat') &&
      !nodeType.startsWith('num_type') &&
      !nodeType.startsWith('dec_') &&
      !nodeType.startsWith('hex_') &&
      nodeType !== 'identifier' &&
      nodeType !== 'comment'
    )
      return 'keyword';
  }
  // Regex: ONLY POSIX bracket class names ([[:digit:]]) localize. group_name is author-coined.
  if (language === 'regex' && nodeType === 'posix_class_name') return 'keyword';
  if (language === 'wgsl' || language === 'glsl') {
    if (/^[a-z][a-zA-Z0-9_]*$/.test(nodeType)) return 'keyword';
    // GLSL basic types come through generic nodes; localize the token text, dict-gated.
    if (language === 'glsl' && (nodeType === 'primitive_type' || nodeType === 'type_identifier'))
      return 'keyword';
  }
  // Solidity: bare elementary types (`address`, `bool`, `bytes`, `uint`) hit EXTRA_KW; the numbered
  // generative families (`uint256`, `int8`, `bytes32`, `fixed128x18`) are anonymous nodes whose type
  // IS the text — match by pattern. Dictionary-gated against the solidity keyword surface.
  if (language === 'solidity' && /^(u?int|u?fixed|bytes)\d/.test(nodeType)) return 'keyword';
  if (nodeType === 'identifier' || nodeType === 'simple_identifier') return 'identifier';
  if (nodeType === 'string' || nodeType.startsWith('string_') || nodeType === 'literal')
    return 'string';
  if (
    nodeType === 'integer' ||
    nodeType === 'float' ||
    nodeType === 'integer_literal' ||
    nodeType === 'real_literal'
  ) {
    return 'number';
  }
  if (nodeType === 'comment' || nodeType === 'line_comment' || nodeType === 'block_comment') {
    return 'comment';
  }
  return 'other';
}

/**
 * Per-language tree-sitter node types that represent a function call. The
 * walker uses this to decide whether to look for a callee child. Bare
 * identifiers in callee position get reclassified `identifier → stdlib_callee`
 * so the projection layer can route them through the stdlib mapping surface.
 *
 * Markup/styling/query languages (HTML/CSS/SQL/Bash) have no analog and are
 * intentionally absent.
 */
const CALL_NODE_TYPES: Partial<Record<ProgLang, string[]>> = {
  python: ['call'],
  kotlin: ['call_expression'],
  swift: ['call_expression'],
  javascript: ['call_expression'],
  typescript: ['call_expression'],
  tsx: ['call_expression'],
  java: ['method_invocation'],
  csharp: ['invocation_expression'],
  go: ['call_expression'],
  rust: ['call_expression'],
  ruby: ['call'],
  php: ['function_call_expression'],
  cpp: ['call_expression'],
  solidity: ['call_expression'],
};

/** Node types that can legitimately appear as a call's `function`/callee
 *  child and that ARE bare identifiers (single name, no dotting). Anything
 *  else — attribute access, subscript, generic-call — yields plain
 *  identifiers in this stage and is reclassified later when we have proper
 *  name resolution (Phase 5+). */
// Visual colour category for a token, from its tree-sitter node type. Lets the editor overlay paint
// the localized word like the word it replaced (HTML tag vs attribute vs CSS property vs keyword)
// instead of one flat keyword colour. Defaults to 'keyword' — the safe, pre-existing behaviour.
function scopeFor(language: ProgLang, nodeType: string): TokenScope {
  if (nodeType === 'tag_name') return 'tag';
  if (nodeType === 'attribute_name') return 'attribute';
  if (nodeType === 'attribute_value') return 'value';
  if (language === 'css') {
    if (nodeType === 'property_name') return 'property';
    if (nodeType === 'plain_value') return 'value';
    if (nodeType === 'function_name') return 'function';
  }
  if (language === 'json' && (nodeType === 'true' || nodeType === 'false' || nodeType === 'null')) return 'value';
  if (nodeType === 'predefined_type' || nodeType === 'type_identifier' || nodeType === 'primitive_type') return 'type';
  return 'keyword';
}

function isBareIdentifierNodeType(nodeType: string): boolean {
  return nodeType === 'identifier' || nodeType === 'simple_identifier';
}

// JS/TS keywords are anonymous token nodes whose type IS the literal keyword (like Python).
const JS_KEYWORD_TYPES = new Set([
  'function', 'const', 'let', 'var', 'if', 'else', 'for', 'while', 'do', 'return',
  'class', 'extends', 'new', 'this', 'super', 'typeof', 'instanceof', 'in', 'of',
  'switch', 'case', 'default', 'break', 'continue', 'try', 'catch', 'finally', 'throw',
  'async', 'await', 'yield', 'import', 'export', 'from', 'as', 'delete', 'void', 'with',
  'static', 'get', 'set', 'debugger',
  // value-literal keywords
  'true', 'false', 'null', 'undefined',
  // TypeScript
  'interface', 'type', 'enum', 'namespace', 'declare', 'implements', 'readonly',
  'public', 'private', 'protected', 'abstract', 'keyof', 'infer', 'is', 'satisfies', 'override',
]);

// HTML attributes whose values are an enumerated KEYWORD set (so the value is a canonical term we
// can localize) — as opposed to free-text/author content (alt, title, placeholder, id, class, href,
// value, …) which must stay English. Allowlist on purpose: anything not here keeps English, so a
// forgotten enum attribute is a harmless miss, never a content mistranslation. Values still only
// localize when the dictionary actually has the word (e.g. type="text"→texte, but type="tel"→tel).
const ENUM_ATTRS = new Set([
  'type', 'method', 'target', 'rel', 'dir', 'scope', 'wrap', 'autocomplete', 'enctype',
  'formmethod', 'formenctype', 'formtarget', 'crossorigin', 'decoding', 'loading', 'fetchpriority',
  'referrerpolicy', 'contenteditable', 'draggable', 'spellcheck', 'translate', 'autocapitalize',
  'inputmode', 'enterkeyhint', 'kind', 'preload', 'shape', 'capture', 'as', 'role', 'popover',
]);

// JS/TS DOM APIs whose first string argument embeds markup (Gap #2). Two shapes:
//  • SELECTOR APIs take a full CSS selector — re-tokenize it with the CSS grammar so every
//    tag/pseudo term inside (`.card div:hover`) localizes, while user-coined `.card`/`#id` don't.
//  • TAG APIs take a single bare tag name (`'div'`, `'button'`) — a lone word has no selector
//    syntax to parse, so we look it up directly as a tag (keyword).
const DOM_SELECTOR_APIS = new Set(['querySelector', 'querySelectorAll', 'closest', 'matches']);
const DOM_TAG_APIS = new Set(['createElement', 'createElementNS', 'getElementsByTagName']);

// <script> type values → which guest surface the body is. Absent/JS types ⇒ javascript;
// JSON data-block types ⇒ json (per the embedding graph's html→json edge, importmap incl.).
// Anything else (text/template, x-tmpl, …) is left English. Mirrors embedding.json's html edges.
const JS_SCRIPT_TYPES = new Set([
  '', 'text/javascript', 'application/javascript', 'text/ecmascript',
  'application/ecmascript', 'module', 'text/babel', 'text/jsx',
]);
const JSON_SCRIPT_TYPES = new Set([
  'application/json', 'application/ld+json', 'importmap', 'speculationrules',
]);

/** Read the lowercased `type` attribute of an HTML <script>/<style> element node (or '' if absent). */
function elementTypeAttr(el: import('web-tree-sitter').Node): string {
  for (let i = 0; i < el.childCount; i++) {
    const tag = el.child(i);
    if (tag === null || (tag.type !== 'start_tag' && tag.type !== 'self_closing_tag')) continue;
    for (let j = 0; j < tag.childCount; j++) {
      const attr = tag.child(j);
      if (attr === null || attr.type !== 'attribute') continue;
      const nameNode = attr.namedChild(0);
      if (nameNode?.type === 'attribute_name' && nameNode.text.toLowerCase() === 'type') {
        const valNode = attr.namedChild(1);
        const raw =
          valNode?.type === 'quoted_attribute_value'
            ? (valNode.namedChild(0)?.text ?? '')
            : (valNode?.text ?? '');
        return raw.trim().toLowerCase();
      }
    }
  }
  return '';
}

/**
 * For an HTML `raw_text` leaf (the body of <style>/<script>), decide which guest surface to
 * re-tokenize it as — gated by the embedding graph (`hasGuest('html', …)`). Returns null to leave
 * the body untouched (English). This is the data-driven replacement for the old hardcoded <style>
 * branch; adding/removing an html→guest edge in embedding.json flips it on/off.
 */
function htmlEmbeddedGuest(rawText: import('web-tree-sitter').Node): ProgLang | null {
  const parent = rawText.parent;
  if (parent === null) return null;
  if (parent.type === 'style_element' || parent.type === 'style') {
    return hasGuest('html', 'css') ? 'css' : null;
  }
  if (parent.type === 'script_element' || parent.type === 'script') {
    const t = elementTypeAttr(parent);
    if (JS_SCRIPT_TYPES.has(t)) return hasGuest('html', 'javascript') ? 'javascript' : null;
    if (JSON_SCRIPT_TYPES.has(t)) return hasGuest('html', 'json') ? 'json' : null;
    return null; // unknown script type (template, etc.) — leave English
  }
  return null;
}

const PYTHON_KEYWORD_TYPES = new Set([
  'and',
  'as',
  'assert',
  'async',
  'await',
  'break',
  'class',
  'continue',
  'def',
  'del',
  'elif',
  'else',
  'except',
  'false',
  'finally',
  'for',
  'from',
  'global',
  'if',
  'import',
  'in',
  'is',
  'lambda',
  'none',
  'nonlocal',
  'not',
  'or',
  'pass',
  'raise',
  'return',
  'true',
  'try',
  'while',
  'with',
  'yield',
]);

const KOTLIN_KEYWORD_TYPES = new Set([
  'abstract',
  'annotation',
  'as',
  'as?',
  'break',
  'by',
  'catch',
  'class',
  'companion',
  'const',
  'constructor',
  'continue',
  'data',
  'do',
  'else',
  'enum',
  'expect',
  'external',
  'false',
  'final',
  'finally',
  'for',
  'fun',
  'get',
  'if',
  'import',
  'in',
  'infix',
  'init',
  'inline',
  'inner',
  'interface',
  'internal',
  'is',
  'lateinit',
  'noinline',
  'null',
  'object',
  'open',
  'operator',
  'out',
  'override',
  'package',
  'private',
  'property_modifier',
  'protected',
  'public',
  'reified',
  'return',
  'sealed',
  'set',
  'super',
  'suspend',
  'tailrec',
  'this',
  'throw',
  'true',
  'try',
  'typealias',
  'typeof',
  'val',
  'value',
  'var',
  'vararg',
  'when',
  'where',
  'while',
]);

const SWIFT_KEYWORD_TYPES = new Set([
  'as',
  'associatedtype',
  'async',
  'await',
  'break',
  'case',
  'catch',
  'class',
  'continue',
  'default',
  'defer',
  'deinit',
  'do',
  'else',
  'enum',
  'extension',
  'fallthrough',
  'false',
  'fileprivate',
  'final',
  'for',
  'func',
  'guard',
  'if',
  'import',
  'in',
  'indirect',
  'init',
  'inout',
  'internal',
  'is',
  'lazy',
  'let',
  'mutating',
  'nil',
  'nonisolated',
  'nonmutating',
  'open',
  'operator',
  'override',
  'package',
  'postfix',
  'precedence',
  'prefix',
  'private',
  'protocol',
  'public',
  'repeat',
  'rethrows',
  'return',
  'self',
  'static',
  'struct',
  'subscript',
  'super',
  'switch',
  'throw',
  'throws',
  'true',
  'try',
  'typealias',
  'unowned',
  'var',
  'weak',
  'where',
  'while',
  'willSet',
  'didSet',
]);

/**
 * The text emitted for SQL keyword nodes is what was actually in the source
 * (e.g., `SELECT`, `select`, or `Select`). The concept graph uses the
 * uppercase canonical form (`SELECT`). Our projection layer looks up by the
 * exact text we emit, so we normalize SQL keyword tokens to uppercase to
 * match the concept graph's expectation.
 */
function normalizeText(language: ProgLang, kind: TokenKind, text: string): string {
  // SQL canonicals are uppercase by convention (SELECT, FROM, AND, NULL).
  // Source files can use any case; we normalize to uppercase so the lookup
  // hits the mapping.
  if (language === 'sql' && kind === 'keyword') return text.toUpperCase();
  // HTML element names are conventionally lowercase. The grammar emits
  // whatever's in the source — normalize so `<DIV>` and `<div>` both
  // look up as `div`.
  if (language === 'html' && kind === 'keyword') return text.toLowerCase();
  return text;
}

// Stored from initParsers so grammars load LAZILY (per opened language) instead of all up front.
// Eager-loading every registered grammar (~26 wasms, ~31 MB to fetch AND WebAssembly-compile) was the
// dominant web-startup cost; ensureGrammar fetches each on first use. See ensureGrammar.
let grammarLoad: InitOptions['loadWasm'];
let grammarWasmDir: string | undefined;

export async function initParsers(options: InitOptions = {}): Promise<void> {
  if (initialized) return;
  grammarLoad = options.loadWasm;
  grammarWasmDir = options.wasmDir;
  const load = options.loadWasm;
  if (load) {
    // Web path: hand web-tree-sitter the runtime WASM as bytes (or a URL) — no filesystem.
    const runtime = await load('web-tree-sitter.wasm');
    await Parser.init(
      typeof runtime === 'string'
        ? { locateFile: () => runtime }
        : { wasmBinary: runtime },
    );
  } else {
    // Node/desktop path: resolve the runtime WASM from disk (wasmDir / workspace walk).
    await Parser.init({
      locateFile(name: string): string {
        if (name === 'web-tree-sitter.wasm' || name === 'tree-sitter.wasm') {
          return resolveWasm('web-tree-sitter', name, options.wasmDir);
        }
        return name;
      },
    });
  }
  // Grammars are NOT loaded here — ensureGrammar fetches each on first use (plus its embedded guests),
  // so activation only readies the runtime (~200 KB) instead of blocking on ~31 MB of grammar wasm.
  initialized = true;
}

/**
 * Lazily load + cache one language's grammar, plus the grammars of any languages it can EMBED
 * (html → css/javascript/json, js → css/html …) — embedded-region re-tokenization is synchronous and
 * needs those present. Returns undefined when the language has no registered grammar or it fails to load
 * (caller fails to canonical). Replaces the old eager "load all grammars at startup" loop.
 */
async function ensureGrammar(language: ProgLang): Promise<Language | undefined> {
  const existing = grammars.get(language);
  if (existing !== undefined) return existing;
  const info = GRAMMARS[language];
  if (info == null) return undefined;
  let grammar: Language | undefined;
  try {
    // Web: fetch the grammar bytes/URL via the caller's loader. Node: resolve from disk.
    const wasm = grammarLoad
      ? await grammarLoad(info.wasmFile)
      : resolveWasm(info.pkgName, info.wasmFile, grammarWasmDir);
    grammar = await Language.load(wasm);
    grammars.set(language, grammar);
  } catch (err) {
    // A missing or ABI-incompatible grammar must NOT brick others — skip it and warn (fail to canonical).
    console.warn(`[nada] grammar load skipped for "${language}": ${(err as Error)?.message ?? err}`);
    return undefined;
  }
  for (const edge of embeddedGuests(language)) {
    if (edge.guest && edge.guest !== '*' && !grammars.has(edge.guest as ProgLang)) {
      await ensureGrammar(edge.guest as ProgLang);
    }
  }
  return grammar;
}

/**
 * Tokenize a substring with a different (already-loaded) grammar and offset the
 * positions back into the host document. Used for embedded languages — e.g. CSS
 * inside an HTML <style> element. Synchronous: assumes grammars are initialized.
 */
function tokenizeEmbedded(
  language: ProgLang,
  source: string,
  baseRow: number,
  baseCol: number,
): Token[] {
  const grammar = grammars.get(language);
  if (grammar === undefined) return [];
  const parser = new Parser();
  parser.setLanguage(grammar);
  const tree = parser.parse(source);
  if (tree === null) return [];
  const out: Token[] = [];
  function visit(node: import('web-tree-sitter').Node): void {
    if (node.childCount === 0) {
      let kind = classify(language, node.type);
      // mirror the host-walk pseudo-class gate so `:hover` localizes in embedded CSS too
      if (
        language === 'css' &&
        node.type === 'identifier' &&
        node.parent?.type === 'class_name' &&
        node.parent.parent?.type === 'pseudo_class_selector'
      ) {
        kind = 'keyword';
      }
      const sr = node.startPosition.row;
      const sc = node.startPosition.column;
      const er = node.endPosition.row;
      const ec = node.endPosition.column;
      out.push({
        kind,
        text: normalizeText(language, kind, node.text),
        start: { line: baseRow + sr, column: sr === 0 ? baseCol + sc : sc },
        end: { line: baseRow + er, column: er === 0 ? baseCol + ec : ec },
        scope: kind === 'stdlib_callee' ? 'function' : scopeFor(language, node.type),
      });
      return;
    }
    for (let i = 0; i < node.childCount; i++) {
      const c = node.child(i);
      if (c !== null) visit(c);
    }
  }
  visit(tree.rootNode);
  return out;
}

/**
 * Names the user DECLARES in this file — function/class/method declarations, variable declarators, and
 * parameters — i.e. the author's own code. Used to tell user code apart from the language/stdlib: a
 * bare-identifier call to one of these is the user's own (left English by default), not a builtin.
 * Imports are intentionally NOT collected — an imported name is third-party and stays localizable.
 * Heuristic but grammar-generic: tree-sitter declaration nodes consistently expose the coined name as
 * their `name` field, and parameter bindings sit under a `*parameter*` node.
 */
function collectUserBindings(root: import('web-tree-sitter').Node): Set<string> {
  const names = new Set<string>();
  const stack: Array<import('web-tree-sitter').Node> = [root];
  while (stack.length > 0) {
    const n = stack.pop();
    if (n === undefined) break;
    const t = n.type;
    if (/declarat|declarator|definition/.test(t)) {
      const nameNode = n.childForFieldName('name');
      if (nameNode !== null && isBareIdentifierNodeType(nameNode.type)) names.add(nameNode.text);
    } else if (isBareIdentifierNodeType(t) && n.parent !== null && /parameter/.test(n.parent.type)) {
      names.add(n.text);
    }
    for (let i = 0; i < n.childCount; i++) {
      const c = n.child(i);
      if (c !== null) stack.push(c);
    }
  }
  return names;
}

export async function tokenize(language: ProgLang, source: string): Promise<Token[]> {
  if (!initialized) {
    await initParsers();
  }
  const grammar = await ensureGrammar(language);
  if (grammar === undefined) {
    // Fail to canonical: a language whose grammar didn't load (missing/ABI-skewed wasm) just shows
    // English — never throw, or it would brick the editor on that file type.
    return [];
  }
  const parser = new Parser();
  parser.setLanguage(grammar);
  const tree = parser.parse(source);
  if (tree === null) {
    return []; // fail to canonical on parse failure
  }
  const tokens: Token[] = [];
  const callNodeTypes = new Set(CALL_NODE_TYPES[language] ?? []);
  // Node ids of string fragments we've already re-tokenized as embedded CSS (DOM selector APIs),
  // so the leaf walker doesn't also emit them as plain string literals (avoids overlap).
  const skipIds = new Set<number>();
  // Names the author declares in THIS file — so a bare call to one of them is left English by default
  // (the user's own code), while a member call (lib.add()) still localizes.
  const userBindings = collectUserBindings(tree.rootNode);

  function walk(node: import('web-tree-sitter').Node, calleeNodeId: number | null = null): void {
    if (skipIds.has((node as unknown as { id: number }).id)) return;
    // Embedded surfaces in HTML: a <style>/<script> body is a single `raw_text` leaf. Ask the
    // embedding graph which guest surface it is (css for <style>; javascript/json for <script> by
    // its type attr) and re-tokenize with that grammar, offsetting positions back into the host.
    // Graph-driven: html→css/javascript/json edges in embedding.json switch each handoff on/off.
    if (language === 'html' && node.type === 'raw_text') {
      const guest = htmlEmbeddedGuest(node);
      if (guest !== null) {
        const base = node.startPosition;
        // Stamp the guest language so the projection looks these tokens up under THEIR surface
        // (javascript/css/json), not the host html surface. This is the one place that fixes the
        // "embedded JS doesn't localize like standalone JS" split. NOTE: only the host→guest handoff
        // is stamped — the JS→CSS selector re-tokenization (createElement('div')) below is left
        // unstamped on purpose, so it keeps resolving against the JS surface's injected web vocab.
        for (const t of tokenizeEmbedded(guest, node.text, base.row, base.column)) {
          tokens.push({ ...t, language: guest });
        }
        return;
      }
    }
    // TS built-in types (`: string`, `: number`): the leaf token type IS `string`, which would
    // collide with the string-literal classifier — so emit the whole `predefined_type` node here.
    if (
      (language === 'typescript' || language === 'javascript' || language === 'tsx') &&
      node.type === 'predefined_type'
    ) {
      tokens.push({
        kind: 'stdlib_callee',
        text: node.text,
        start: { line: node.startPosition.row, column: node.startPosition.column },
        end: { line: node.endPosition.row, column: node.endPosition.column },
        scope: 'type',
      });
      return;
    }
    // WAT dotted instructions (local.get, i32.add, memory.grow): one leaf whose text is a dotted
    // mnemonic. Split on '.' and emit a keyword token per alphabetic segment so each localizes
    // independently (local→local, get→obtenir, add→ajouter) — the type prefix (i32/f64) is dict-gated
    // and stays verbatim. This is the dedicated handler WAT needs (the generic path mangles dots).
    if (
      language === 'wasm' &&
      node.childCount === 0 &&
      /^[a-z][a-z0-9_]*(\.[a-z][a-z0-9_]*)+$/.test(node.text) &&
      node.startPosition.row === node.endPosition.row
    ) {
      let col = node.startPosition.column;
      for (const seg of node.text.split('.')) {
        tokens.push({
          kind: 'keyword',
          text: seg,
          start: { line: node.startPosition.row, column: col },
          end: { line: node.startPosition.row, column: col + seg.length },
          scope: 'keyword',
        });
        col += seg.length + 1; // + the '.'
      }
      return;
    }
    // XSLT/MathML namespaced names: the XML grammar keeps the prefix (`xsl:template`), but our vocab
    // is local-names (`template`). Emit a keyword token for JUST the local part — offset past the
    // `prefix:` — so the `xsl:` prefix stays verbatim and only `template`→`modèle` is decorated.
    if (
      (language === 'xslt' || language === 'mathml') &&
      node.type === 'Name' &&
      node.text.includes(':')
    ) {
      const colon = node.text.indexOf(':');
      const local = node.text.slice(colon + 1);
      if (local.length > 0 && node.startPosition.row === node.endPosition.row) {
        tokens.push({
          kind: 'keyword',
          text: local,
          start: { line: node.startPosition.row, column: node.startPosition.column + colon + 1 },
          end: { line: node.endPosition.row, column: node.endPosition.column },
          scope: 'tag',
        });
        return;
      }
    }
    if (node.childCount === 0) {
      let kind = classify(language, node.type);
      let userBinding = false;
      // HTML attribute values: classify() optimistically marked this a keyword. Keep it ONLY if the
      // owning attribute is enumerated (type/method/target/…); for free-text attributes the value is
      // author content → downgrade to `other` so it stays English.
      if (language === 'html' && node.type === 'attribute_value') {
        const attr =
          node.parent?.type === 'quoted_attribute_value' ? node.parent.parent : node.parent;
        const nameNode = attr?.namedChild(0) ?? null;
        const attrName =
          nameNode?.type === 'attribute_name' ? nameNode.text.toLowerCase() : '';
        if (!ENUM_ATTRS.has(attrName)) kind = 'other';
      }
      // CSS pseudo-class name (`:hover`, `:focus`): the leaf is an `identifier` under
      // `class_name` under `pseudo_class_selector`. A normal `.card` class selector is also
      // identifier>class_name but under `class_selector` — so gate on the pseudo parent to
      // localize `:hover` (a CSS term) without touching `.card` (a user-coined class name).
      if (
        language === 'css' &&
        node.type === 'identifier' &&
        node.parent?.type === 'class_name' &&
        node.parent.parent?.type === 'pseudo_class_selector'
      ) {
        kind = 'keyword';
      }
      // JSX element tag names (`<div>`, `<button>`, `</span>`): the tag name is an `identifier`
      // child directly under a jsx opening/closing/self-closing element. Route it to the keyword
      // surface so it localizes against the HTML-tag vocab carried in the js/ts keyword bundle
      // (`div`→…), exactly like a standalone HTML tag. Dictionary-gated, so React COMPONENT tags
      // (`<App>`, `<Button>` — capitalized, not HTML vocab) simply stay English. Attribute names
      // live under `jsx_attribute` (not a direct element child) so they're untouched here.
      if (
        (language === 'javascript' || language === 'typescript' || language === 'tsx') &&
        node.type === 'identifier' &&
        (node.parent?.type === 'jsx_opening_element' ||
          node.parent?.type === 'jsx_closing_element' ||
          node.parent?.type === 'jsx_self_closing_element')
      ) {
        kind = 'keyword';
      }
      // Promote bare-identifier callees to `stdlib_callee` so the projection
      // layer can route them through the stdlib surface lookup. We compare
      // by tree-sitter's stable per-tree node id rather than by JS object
      // identity, since web-tree-sitter returns fresh wrapper objects on
      // each child accessor call.
      if (
        kind === 'identifier' &&
        calleeNodeId !== null &&
        (node as unknown as { id: number }).id === calleeNodeId
      ) {
        kind = 'stdlib_callee';
        // A bare call to a name the author declared in this file is the user's own code — flag it so
        // the projection leaves it English by default. Member calls (lib.add()) are never bare-callees,
        // so they keep localizing. This is what tells a user's `add()` from a library's `.add()`.
        if (userBindings.has(node.text)) userBinding = true;
      }
      tokens.push({
        kind,
        text: normalizeText(language, kind, node.text),
        start: { line: node.startPosition.row, column: node.startPosition.column },
        end: { line: node.endPosition.row, column: node.endPosition.column },
        scope: kind === 'stdlib_callee' ? 'function' : scopeFor(language, node.type),
        ...(userBinding ? { userBinding: true } : {}),
      });
      return;
    }

    // When entering a call expression, pin the callee identifier's id (if
    // any) so the descendant walker can match it. Attribute / subscript /
    // generic-call callees leave callee unset — they stay plain identifiers
    // until we have name resolution (Phase 5+).
    let nextCalleeId = calleeNodeId;
    if (callNodeTypes.has(node.type)) {
      const fn = node.childForFieldName('function') ?? node.childForFieldName('method') ?? null;
      if (fn !== null && isBareIdentifierNodeType(fn.type)) {
        nextCalleeId = (fn as unknown as { id: number }).id;
      }
      // Gap #2 — DOM selector/tag APIs: re-tokenize the first string argument as CSS so the
      // embedded tag/selector (`createElement('div')`, `querySelector('.card div:hover')`) localizes.
      if (
        (language === 'javascript' || language === 'typescript' || language === 'tsx') &&
        fn !== null
      ) {
        const mname =
          fn.type === 'member_expression'
            ? (fn.childForFieldName('property')?.text ?? '')
            : fn.type === 'identifier'
              ? fn.text
              : '';
        // Gate on the embedding graph: js→css (selector subgrammar) / js→html (tag vocab-lookup).
        // `language` is js or ts; the graph closure resolves both (ts ⊃ js) to the same guests.
        const isSelector = DOM_SELECTOR_APIS.has(mname) && hasGuest(language, 'css');
        const isTag = DOM_TAG_APIS.has(mname) && hasGuest(language, 'html');
        if (isSelector || isTag) {
          const argsN = node.childForFieldName('arguments');
          const firstArg = argsN?.namedChild(0) ?? null;
          if (firstArg?.type === 'string') {
            let frag: import('web-tree-sitter').Node | null = null;
            for (let i = 0; i < firstArg.namedChildCount; i++) {
              const c = firstArg.namedChild(i);
              if (c?.type === 'string_fragment') {
                frag = c;
                break;
              }
            }
            if (frag !== null) {
              const base = frag.startPosition;
              if (isTag) {
                // a single bare tag name → look up directly as a keyword (HTML tag)
                tokens.push({
                  kind: 'keyword',
                  text: frag.text,
                  start: { line: base.row, column: base.column },
                  end: { line: frag.endPosition.row, column: frag.endPosition.column },
                  scope: 'tag',
                });
              } else {
                for (const t of tokenizeEmbedded('css', frag.text, base.row, base.column)) {
                  tokens.push(t);
                }
              }
              skipIds.add((frag as unknown as { id: number }).id);
            }
          }
        }
      }
    }
    for (let i = 0; i < node.childCount; i++) {
      const child = node.child(i);
      if (child !== null) walk(child, nextCalleeId);
    }
  }

  walk(tree.rootNode);
  parser.delete();
  return tokens;
}

/** Languages this parser knows how to tokenize. */
export function supportedLanguages(): ProgLang[] {
  return Object.entries(GRAMMARS)
    .filter(([, info]) => info !== null)
    .map(([lang]) => lang as ProgLang);
}

export type { ProgLang };
