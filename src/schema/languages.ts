import { z } from 'zod';

/**
 * Language and vocabulary-surface metadata from the pipeline inventory.
 *
 * **Two registry tiers**:
 *
 *   1. `PROG_LANGS` (in mapping.ts) — the closed set of languages this
 *      project has a tree-sitter parser for. Used wherever we need to
 *      tokenize / parse source. Registration does not establish translation coverage.
 *
 *   2. `languages.json` (this schema) — the broader inventory of every
 *      language the ontology is aware of, including ones we don't yet
 *      parse. It also includes embedded DSLs, dialects and runtime API surfaces.
 *      Each entry has a `status`:
 *
 *        - `shipped`: has at least one concept member in the graph
 *        - `extracted`: source vocabulary is recorded; translation is a separate step
 *        - `scaffolded`: declared but no members yet; extractor planned
 *        - `planned`: declared, queued for interrogation pipeline
 *
 * The `kind` field generalizes the original host/ecosystem split:
 *
 *   - `host`: imperative/functional/LISP — defines its own primitives
 *   - `ecosystem`: built on a parent host (TypeScript on JavaScript,
 *     Kotlin on Java); inherits parent's primitives
 *   - `dsl`: domain-specific, narrow concept range (SQL, GraphQL, Regex)
 *   - `markup`: declarative document / data shape (HTML, JSON, YAML)
 *   - `infrastructure`: build/deploy/config files (Dockerfile, Terraform)
 *   - `hardware`: hardware description (VHDL, Verilog)
 *   - `assembly`: low-level machine languages
 *
 * Why this matters: when Tailwind is added, the contributor declares
 * Tailwind as ecosystem:parent=css. Principle is that Tailwind canonicals
 * map to EXISTING CSS concepts wherever meaning is shared. Only genuinely
 * novel concepts get fresh concept ids.
 */

const LanguageIdSchema = z.string().regex(/^[a-z0-9][a-z0-9_]*$/, {
  message: 'language id must use lowercase letters, digits and underscores',
});

const LanguageKindSchema = z.enum([
  'host',
  'ecosystem',
  'dsl',
  'markup',
  'template',
  'infrastructure',
  'hardware',
  'assembly',
  'platform',
  'dialect',
  'templating',
  'embedded-dsl',
  'diagram-dsl',
  'data-format',
  'pygments-language',
  'horizon-language',
]);

const LanguageStatusSchema = z.enum(['shipped', 'extracted', 'scaffolded', 'planned']);

const LanguageEntrySchema = z
  .object({
    kind: LanguageKindSchema,
    /**
     * Required when kind is 'ecosystem'. The parent language whose concepts
     * this ecosystem inherits/shares.
     */
    parent: LanguageIdSchema.optional(),
    displayName: z.string().min(1),
    /** Human-readable family the language belongs to ("Imperative mainstream",
     *  "LISP family", "Functional", etc.). Used by the dashboard to group. */
    family: z.string().optional(),
    /**
     * Project status. Defaults to 'planned' when omitted — i.e. we know
     * about the language but haven't started its interrogation.
     */
    status: LanguageStatusSchema.optional(),
    rationale: z.string().optional(),
  })
  // Preserve provenance and inventory annotations maintained by the pipeline.
  .passthrough()
  .superRefine((entry, ctx) => {
    // `ecosystem` always requires parent. `template` and `dsl` MAY declare
    // a parent when the templating/DSL surface embeds a host language's
    // expressions (JSX wraps JS; Liquid embeds Liquid filters but no host;
    // ERB wraps Ruby). Other kinds must not declare a parent.
    if (entry.kind === 'ecosystem' && entry.parent === undefined) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['parent'],
        message: 'ecosystem languages must declare a parent',
      });
    }
    const parentAllowedKinds = new Set([
      'ecosystem', 'template', 'templating', 'dsl', 'platform', 'dialect', 'infrastructure',
    ]);
    if (!parentAllowedKinds.has(entry.kind) && entry.parent !== undefined) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['parent'],
        message: `${entry.kind} languages must not declare a parent`,
      });
    }
  });

export type LanguageEntry = z.infer<typeof LanguageEntrySchema>;
export type LanguageKind = z.infer<typeof LanguageKindSchema>;
export type LanguageStatus = z.infer<typeof LanguageStatusSchema>;

export const LanguagesSchema = z
  .object({
    $schema: z.string().optional(),
    version: z.string().regex(/^\d+\.\d+\.\d+/),
    languages: z.record(LanguageIdSchema, LanguageEntrySchema),
    principle: z.string().optional(),
  })
  .passthrough()
  .superRefine((file, ctx) => {
    // Every declared parent must exist, including dialects and platform surfaces.
    for (const [id, entry] of Object.entries(file.languages)) {
      if (entry.parent !== undefined) {
        if (file.languages[entry.parent] === undefined) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            path: ['languages', id, 'parent'],
            message: `parent "${entry.parent}" is not declared in this file`,
          });
        }
        const visited = new Set([id]);
        let parent: string | undefined = entry.parent;
        while (parent !== undefined && file.languages[parent] !== undefined) {
          if (visited.has(parent)) {
            ctx.addIssue({
              code: z.ZodIssueCode.custom,
              path: ['languages', id, 'parent'],
              message: 'parent relationships must not contain a cycle',
            });
            break;
          }
          visited.add(parent);
          parent = file.languages[parent]?.parent;
        }
      }
    }
  });

export type LanguagesFile = z.infer<typeof LanguagesSchema>;

export function parseLanguages(input: unknown): LanguagesFile {
  return LanguagesSchema.parse(input);
}

/**
 * Derive the status of a language entry — explicit if set, otherwise
 * 'planned' (we know about it but haven't started interrogation).
 */
export function languageStatus(entry: LanguageEntry): LanguageStatus {
  return entry.status ?? 'planned';
}
