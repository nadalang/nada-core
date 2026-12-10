import { z } from 'zod';

export const PROG_LANGS = [
  // Programming languages (the original 10)
  'python',
  'javascript',
  'typescript',
  // TSX = TypeScript + JSX. A GRAMMAR-only variant: it parses .tsx (the plain `typescript` grammar
  // errors on JSX, and we can't swap it because .ts needs `<T>` cast disambiguation). For VOCABULARY
  // it aliases `typescript` in the registry (createRegistry), so no separate brain/bundles are emitted.
  'tsx',
  'java',
  'csharp',
  'go',
  'rust',
  'ruby',
  'php',
  'cpp',
  // Markup, styling, query, shell — not classical "programming" languages
  // but core to the day-to-day surface every developer touches.
  'html',
  'css',
  'sql',
  'bash',
  // Modern JVM/Apple-platform languages added in the latest expansion.
  'kotlin',
  'swift',
  // Functional / BEAM-platform languages added as part of the clusterer
  // smoke test (2026-05-28). Adding a language to PROG_LANGS is the first
  // step of the factory's per-language onboarding contract; everything
  // downstream (extractors, propose, derive, registry) is generic.
  'elixir',
  // Web-core surface build-out (2026-06-10): the in/around-browser languages so the overlay
  // renders all 16 web-core surfaces, not just HTML/CSS/JS/TS/SQL.
  'svg',
  'xml',
  'xslt',
  'xpath',
  'json',
  // 'wasm' is the WAT TEXT format (.wat) — the human-readable surface we localize. The .wasm
  // BINARY is NOT a localized surface (loaded at runtime). Id kept as 'wasm' for stability; the
  // user-facing display name (see nada-vscode extension.ts PROG_LANG_DISPLAY) reads "WebAssembly Text (WAT)".
  'wasm',
  'regex',
  'mathml',
  'wgsl',
  'glsl',
  'webvtt',
  // Smart-contract language — onboarded 2026-06-28 (Solidity, EVM). Grammar vendored
  // (vendor-wasm/tree-sitter-solidity.wasm, ABI-checked on web-tree-sitter 0.26); keyword surface in
  // extra-keywords.json (108 reserved words); numbered type families (uintN/intN/bytesN) by pattern.
  'solidity',
  // Batch onboarding 2026-06-28 — piggyback the shared morpheme base (grammars vendored + ABI-checked on
  // web-tree-sitter 0.26, all load; keyword surfaces in extra-keywords.json). No new translation. Built-in
  // VS Code langs (lua/c/r/julia/fsharp/clojure/perl/powershell/groovy) ride native recognition; the
  // non-built-ins (tcl/ada/scala/zig/crystal/gleam/haskell/ocaml/erlang) get contributes.languages.
  'lua', 'c', 'r', 'julia', 'fsharp', 'clojure', 'perl', 'powershell', 'groovy',
  'tcl', 'ada', 'scala', 'zig', 'crystal', 'gleam', 'haskell', 'ocaml', 'erlang',
  // Batch 2 (2026-06-28) — more grammar-ready langs (probe-confirmed: load + emit anonymous keyword nodes).
  'awk', 'd', 'dart', 'emacs_lisp', 'gdscript', 'graphql', 'hare', 'hcl',
  'lean', 'liquid', 'odin', 'protobuf', 'roc', 'smalltalk', 'verilog', 'vhdl',
] as const;

export type ProgLang = (typeof PROG_LANGS)[number];

export const SURFACES = ['keywords', 'stdlib', 'errors', 'library'] as const;
export type Surface = (typeof SURFACES)[number];

// `projection` identifies derived script variants. It does not imply human review.
export const SOURCES = ['manual', 'pipeline', 'maintainer', 'projection'] as const;

/**
 * Library names use the same regex as canonical English identifiers: must
 * start with a letter, lowercase + digits + underscore + hyphen + dot allowed.
 * Mirrors PyPI/npm conventions (lodash, react-dom, scikit-learn, urllib3).
 */
export const LibraryNameSchema = z.string().regex(/^[a-z][a-z0-9._-]*$/, {
  message: 'library name must be lowercase, letter-start, with [a-z0-9._-]',
});

const LocaleSchema = z.string().regex(/^[a-z]{2,3}(-[A-Z][a-z]{3})?(-[A-Z]{2})?$/, {
  message: 'locale must be a valid BCP-47 tag (e.g. "de", "pt-BR", "zh-Hans-CN")',
});

const EntrySchema = z.object({
  display: z.string().min(1),
  notes: z.string().optional(),
  alternates: z.array(z.string().min(1)).optional(),
  // Term-expansion provenance (optional, additive — see docs/designs/term-expansion-hover.md).
  // When `display` is a CLIP (e.g. "srt" for French sous-routine), these let a renderer show the
  // full hover map: localized clip -> full localized word -> English canonical -> meaning. Absent
  // on flat single-display entries; the hover degrades gracefully when they are not present.
  full: z.string().min(1).optional(), // full localized word, when `display` is a clip
  ladder: z.array(z.string().min(1)).optional(), // brevity ladder in this locale, longest -> shortest
  concept: z.string().min(1).optional(), // concept id -> English full word + gloss (one per concept)
  gloss: z.string().min(1).optional(), // localized one-line meaning
});

export type MappingEntry = z.infer<typeof EntrySchema>;

/**
 * Where this branch's terms were pulled from, and how to deep-link a single leaf upstream.
 *
 * BRANCH-LEVEL (one per language·surface·library), NOT per leaf — the corpus a trunk was scraped
 * from and its doc-URL shape are invariants of the trunk, so they live once on the file, and the
 * leaf only supplies its canonical token to fill the template. Written at extraction time by the
 * deterministic scraper that already knows the corpus (js→MDN, py→docs.python.org, …), so the IDE
 * hover AND the docs site read ONE provenance instead of each hardcoding its own upstream table.
 *
 * Additive + `.optional()`: every existing mapping file still validates and the registry / extension
 * / IDE are untouched (they never read it). Consumers that want a deep link prefer
 * `origin.docUrlTemplate` (filling `{canonical}`) and fall back to their own resolver when absent.
 */
export const OriginSchema = z.object({
  /** Human-facing corpus name — becomes the link's `source` label. "MDN", "docs.python.org", "cppreference", "PyPI:numpy". */
  corpus: z.string().min(1),
  /** Root URL the terms were scraped from (traceability back to the source corpus). */
  corpusUrl: z.string().url().optional(),
  /** Deep-link template; `{canonical}` is replaced by the leaf's English token. ".../Web/CSS/{canonical}". */
  docUrlTemplate: z.string().optional(),
  /** Precision of the template: exact symbol, a section/root reference, or a scoped search. */
  docLinkKind: z.enum(['deep', 'reference', 'search']).optional(),
  /** The script + version that pulled it, e.g. "scrape-mdn-css@1.4.0". */
  extractor: z.string().optional(),
  /** ISO date of the extraction. */
  extractedAt: z.string().optional(),
});

export type Origin = z.infer<typeof OriginSchema>;

export const MappingFileSchema = z
  .object({
    $schema: z.string().optional(),
    language: z.enum(PROG_LANGS, { error: 'unknown programming language' }),
    locale: LocaleSchema,
    surface: z.enum(SURFACES, { error: 'unknown surface' }),
    /**
     * Required when surface === 'library'. Identifies which library this
     * mapping file covers. Absent for keyword/stdlib/errors surfaces.
     */
    library: LibraryNameSchema.optional(),
    version: z.string().regex(/^\d+\.\d+\.\d+/, { message: 'version must be semver' }),
    source: z.enum(SOURCES),
    confidence: z.number().min(0).max(1).optional(),
    reviewedBy: z.array(z.string().min(1)).optional(),
    /**
     * Branch-level corpus provenance + upstream deep-link template (see OriginSchema). One per
     * language·surface·library, written by the extractor. Optional/additive — absent on hand-authored
     * files and on the current brain until the pipeline backfills it.
     */
    origin: OriginSchema.optional(),
    entries: z
      .record(z.string().min(1), EntrySchema)
      .refine((entries) => Object.keys(entries).length > 0, {
        message: 'entries must be non-empty',
      }),
    /**
     * Concept ids each entry was derived from (present in pipeline-derived
     * mapping files, absent in hand-authored ones). When present, the
     * bijectivity check allows two canonicals to share a display IF they
     * come from the same concept — that's an alias (numpy.abs +
     * numpy.absolute, plotext.hline + plotext.horizontal_line).
     */
    derivedFromConcepts: z.record(z.string().min(1), z.string().min(1)).optional(),
  })
  .superRefine((file, ctx) => {
    // Surface=library REQUIRES library to be set; other surfaces require it absent.
    if (file.surface === 'library' && file.library === undefined) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['library'],
        message: 'mapping files with surface="library" must specify a library name',
      });
    }
    if (file.surface !== 'library' && file.library !== undefined) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['library'],
        message: `mapping files with surface="${file.surface}" must not specify a library name`,
      });
    }
    // Bijectivity within the file (which is already scoped per language, surface,
    // library, locale by virtue of the directory layout + these fields).
    // Exception: two canonicals derived from the SAME concept are intentional
    // aliases and may share a display.
    const seen = new Map<string, string>();
    for (const [canonical, entry] of Object.entries(file.entries)) {
      const existing = seen.get(entry.display);
      if (existing !== undefined) {
        const sameConcept =
          file.derivedFromConcepts !== undefined &&
          file.derivedFromConcepts[existing] !== undefined &&
          file.derivedFromConcepts[existing] === file.derivedFromConcepts[canonical];
        if (!sameConcept) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            path: ['entries', canonical],
            message: `duplicate display string "${entry.display}" (also used by "${existing}")`,
          });
        }
      }
      seen.set(entry.display, canonical);
    }
  });

export type MappingFile = z.infer<typeof MappingFileSchema>;

export function parseMappingFile(input: unknown): MappingFile {
  return MappingFileSchema.parse(input);
}
