import { z } from 'zod';
import { PROG_LANGS, SURFACES } from './mapping.js';

/**
 * The concept-graph maps each abstract concept (the *meaning* of a token —
 * "conditional branch", "function declaration", "iterate") to its concrete
 * canonical members across programming languages.
 *
 * A `member` is one of three shapes:
 *   - Legacy two-segment: `<language>:<canonical>` — implicit surface=keywords.
 *   - Three-segment:      `<language>:<surface>:<canonical>` for keywords / stdlib / errors.
 *   - Four-segment:       `<language>:library:<library>:<canonical>` for library symbols.
 *
 * Examples:
 *   conditional_branch → python:keywords:if, kotlin:keywords:if, swift:keywords:if
 *   print_to_stdout    → python:stdlib:print, javascript:stdlib:console.log, ruby:stdlib:puts
 *   scatter_plot       → python:library:matplotlib:scatter, python:library:seaborn:scatterplot
 *
 * The `canonical` segment may contain dots, in which case it represents a
 * dotted path inside the (library / module / class) — e.g.
 *   array_reshape    → python:library:numpy:ndarray.reshape
 *   dataframe_merge  → python:library:pandas:DataFrame.merge
 *   plot_subplots    → python:library:matplotlib:pyplot.subplots
 * The path lets the IDE walk the object graph and offer autocompletion in
 * the target locale.
 *
 * Membership is exclusive: each (language, surface, library?, canonical) tuple
 * belongs to at most one concept. This is what makes reverse-mapping deterministic
 * — given a localized display and a (language, surface, library?) context, the
 * lookup `display → concept → member-for-that-context → canonical` has exactly
 * one answer.
 */

const ConceptIdSchema = z.string().regex(/^[a-z][a-z0-9_]*$/, {
  message: 'concept id must be lowercase snake_case starting with a letter',
});

// Library names are validated lightly here (4-seg member shape); the full
// LibraryNameSchema in mapping.ts enforces the same regex on standalone fields.
const LIBRARY_NAME_RE = /^[a-z][a-z0-9._-]*$/;

/**
 * Canonical syntax: dotted path of identifier-ish segments. A segment
 * starts with a letter or underscore, then alphanumeric / underscore /
 * hyphen. Hyphens are allowed because CSS canonicals like `align-items`
 * and `justify-content` are in heavy use. Examples that pass: `array`,
 * `ndarray.reshape`, `DataFrame.merge`, `pyplot.subplots`, `align-items`,
 * `flex-direction`. Examples that fail: `.foo`, `foo.`, `foo..bar`,
 * `0foo`, `foo bar` (whitespace), `-foo` (segment starts with hyphen),
 * `foo-` (segment ends with hyphen).
 */
const CANONICAL_SEGMENT_RE = /^[a-zA-Z_](?:[a-zA-Z0-9_-]*[a-zA-Z0-9_])?$/;
const CANONICAL_RE = new RegExp(
  `^${CANONICAL_SEGMENT_RE.source.slice(1, -1)}(?:\\.${CANONICAL_SEGMENT_RE.source.slice(1, -1)})*$`,
);

const MemberSchema = z.string().refine(
  (s) => {
    const parts = s.split(':');
    if (parts.length === 2) {
      // Legacy two-segment form: <language>:<canonical>. Implicit surface "keywords".
      const [lang, canonical] = parts;
      if (lang === undefined || canonical === undefined) return false;
      if (lang.length === 0 || canonical.length === 0) return false;
      if (!(PROG_LANGS as readonly string[]).includes(lang)) return false;
      return CANONICAL_RE.test(canonical);
    }
    if (parts.length === 3) {
      // <language>:<surface>:<canonical> — surface must NOT be 'library' here
      // (library uses the 4-segment form).
      const [lang, surface, canonical] = parts;
      if (lang === undefined || surface === undefined || canonical === undefined) return false;
      if (lang.length === 0 || surface.length === 0 || canonical.length === 0) return false;
      if (!(PROG_LANGS as readonly string[]).includes(lang)) return false;
      if (!(SURFACES as readonly string[]).includes(surface)) return false;
      if (surface === 'library') return false;
      return CANONICAL_RE.test(canonical);
    }
    if (parts.length === 4) {
      // <language>:library:<library>:<canonical>
      const [lang, surface, library, canonical] = parts;
      if (
        lang === undefined ||
        surface === undefined ||
        library === undefined ||
        canonical === undefined
      ) {
        return false;
      }
      if (lang.length === 0 || library.length === 0 || canonical.length === 0) return false;
      if (!(PROG_LANGS as readonly string[]).includes(lang)) return false;
      if (surface !== 'library') return false;
      if (!LIBRARY_NAME_RE.test(library)) return false;
      return CANONICAL_RE.test(canonical);
    }
    return false;
  },
  {
    message:
      'member must be "<language>:<canonical>" (legacy, implies surface=keywords), "<language>:<surface>:<canonical>" with surface ∈ {keywords, stdlib, errors}, or "<language>:library:<library>:<canonical>" — canonical is an identifier or dotted identifier path (e.g. "ndarray.reshape")',
  },
);

const ConceptSchema = z.object({
  /**
   * A human description of the concept, in English. Says what the keyword
   * *means* in the source ecosystem — useful for code review and contributor
   * onboarding. Not authoritative for translation.
   */
  description: z.string().min(10),
  /**
   * The semantic ROLE the concept plays in code, written language-neutrally.
   * This is what a translator should be translating, not the English `if` /
   * `def` / `class`. Examples:
   *   - conditional_branch.intent: "introduces a code path taken only when a
   *     condition holds"
   *   - function_declaration.intent: "names a reusable block of code that
   *     accepts inputs and may return a value"
   *   - null_value.intent: "the absence-of-value literal"
   *
   * Optional during the bootstrap phase — older concepts may lack it. The
   * concept-generator prompt instructs LLM and human translators alike to
   * prefer translating the intent over the canonical English token. Concepts
   * with no intent fall back to `description`.
   */
  intent: z.string().min(10).optional(),
  members: z.array(MemberSchema).min(1),
  /**
   * The top-level taxonomic family this concept belongs to. Must be one of
   * the ids declared in `concepts/super-families.json`. Lets the ontology
   * be browsed by category and lets the interrogator scope its prompts.
   * Optional during migration — concepts predating the super-family system
   * are tagged in batches.
   */
  super_family: z
    .string()
    .regex(/^[a-z][a-z0-9_]*$/, {
      message: 'super_family must be a lowercase snake_case id from super-families.json',
    })
    .optional(),
  /**
   * Marks this as a foundational primitive of the ontology. Primitives are
   * the atoms the rest of the ontology composes from — distinct from
   * derived/specialized concepts. When true, the concept must have a
   * member in at least one host-class language (Python, C, etc.).
   */
  primitive: z.boolean().optional(),
  /**
   * is-a parent. If set, this concept is a specialization of `parent`.
   * Example: `conditional_else_if` has parent `conditional_branch`.
   * Cycles are rejected at parse time.
   */
  parent: z.string().regex(/^[a-z][a-z0-9_]*$/).optional(),
  /**
   * Concepts this one is composed of. Example: `function_declaration` may
   * compose `parameter_list`, `return_type`, `function_body`. Used for the
   * dashboard tree view and for the interrogator's "decompose into
   * primitives" check.
   */
  composes: z
    .array(z.string().regex(/^[a-z][a-z0-9_]*$/))
    .optional(),
});

export const ConceptGraphSchema = z
  .object({
    $schema: z.string().optional(),
    version: z.string().regex(/^\d+\.\d+\.\d+/, { message: 'version must be semver' }),
    concepts: z
      .record(ConceptIdSchema, ConceptSchema)
      .refine((concepts) => Object.keys(concepts).length > 0, {
        message: 'concepts must be non-empty',
      }),
  })
  .superRefine((file, ctx) => {
    // Membership is exclusive: each (language, surface, library?, canonical)
    // appears in at most one concept. Members are normalized to a canonical
    // string for the exclusivity check so that `python:if` and
    // `python:keywords:if` collide as expected, and so library members are
    // namespaced by their library (matplotlib:scatter ≠ plotly:scatter even
    // though both share the canonical 'scatter').
    const seen = new Map<string, string>();
    for (const [conceptId, concept] of Object.entries(file.concepts)) {
      for (const member of concept.members) {
        const parts = member.split(':');
        // 2-seg legacy → 3-seg canonical form
        const normalized = parts.length === 2 ? `${parts[0]}:keywords:${parts[1]}` : member;
        const existing = seen.get(normalized);
        if (existing !== undefined && existing !== conceptId) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            path: ['concepts', conceptId, 'members'],
            message: `member "${member}" also belongs to concept "${existing}" — membership must be exclusive`,
          });
        }
        seen.set(normalized, conceptId);
      }
    }
    // parent and composes references must point to existing concepts.
    for (const [conceptId, concept] of Object.entries(file.concepts)) {
      if (concept.parent !== undefined) {
        if (concept.parent === conceptId) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            path: ['concepts', conceptId, 'parent'],
            message: `concept "${conceptId}" cannot be its own parent`,
          });
        } else if (file.concepts[concept.parent] === undefined) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            path: ['concepts', conceptId, 'parent'],
            message: `parent "${concept.parent}" does not exist in the graph`,
          });
        }
      }
      if (concept.composes !== undefined) {
        for (const child of concept.composes) {
          if (child === conceptId) {
            ctx.addIssue({
              code: z.ZodIssueCode.custom,
              path: ['concepts', conceptId, 'composes'],
              message: `concept "${conceptId}" cannot compose itself`,
            });
          } else if (file.concepts[child] === undefined) {
            ctx.addIssue({
              code: z.ZodIssueCode.custom,
              path: ['concepts', conceptId, 'composes'],
              message: `composes target "${child}" does not exist in the graph`,
            });
          }
        }
      }
    }
    // Detect parent-chain cycles.
    for (const [conceptId, concept] of Object.entries(file.concepts)) {
      if (concept.parent === undefined) continue;
      const seenChain = new Set<string>([conceptId]);
      let current: string | undefined = concept.parent;
      while (current !== undefined) {
        if (seenChain.has(current)) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            path: ['concepts', conceptId, 'parent'],
            message: `parent chain from "${conceptId}" forms a cycle through "${current}"`,
          });
          break;
        }
        seenChain.add(current);
        current = file.concepts[current]?.parent;
      }
    }
  });

export type ConceptGraph = z.infer<typeof ConceptGraphSchema>;

export function parseConceptGraph(input: unknown): ConceptGraph {
  return ConceptGraphSchema.parse(input);
}

/**
 * Concept translations: one file per locale, mapping concept id → display string.
 * Bijectivity is enforced *within a locale*: no two concepts may translate to
 * the same display string in the same locale.
 */

const ConceptTranslationEntrySchema = z.object({
  display: z.string().min(1),
  notes: z.string().optional(),
  alternates: z.array(z.string().min(1)).optional(),
});

export type ConceptTranslationEntry = z.infer<typeof ConceptTranslationEntrySchema>;

export const ConceptTranslationsSchema = z.object({
  $schema: z.string().optional(),
  locale: z.string().regex(/^[a-z]{2,3}(-[A-Z][a-z]{3})?(-[A-Z]{2})?$/, {
    message: 'locale must be a valid BCP-47 tag',
  }),
  version: z.string().regex(/^\d+\.\d+\.\d+/, { message: 'version must be semver' }),
  source: z.enum(['manual', 'pipeline', 'maintainer', 'backfilled']),
  confidence: z.number().min(0).max(1).optional(),
  reviewedBy: z.array(z.string().min(1)).optional(),
  translations: z
    .record(ConceptIdSchema, ConceptTranslationEntrySchema)
    .refine((t) => Object.keys(t).length > 0, { message: 'translations must be non-empty' }),
});
// Note: two concepts CAN share a display in concept-translations — bijectivity
// is enforced per-programming-language at derive time, where it actually
// matters for reverse-mapping (display → canonical within one source file).

export type ConceptTranslations = z.infer<typeof ConceptTranslationsSchema>;

export function parseConceptTranslations(input: unknown): ConceptTranslations {
  return ConceptTranslationsSchema.parse(input);
}

/**
 * Helper: parse a member string in one of three forms:
 *   - `<language>:<canonical>` (legacy; surface defaults to `keywords`)
 *   - `<language>:<surface>:<canonical>` (for keywords/stdlib/errors)
 *   - `<language>:library:<library>:<canonical>` (for library symbols)
 *
 * Returns `{ language, surface, library?, canonical, path }`. The surface is
 * one of `'keywords' | 'stdlib' | 'errors' | 'library'`. `library` is only
 * present (and required) when surface === 'library'. Two-segment input is
 * normalized to surface=`keywords` for backward compatibility — see
 * docs/designs/stdlib-coverage.md and docs/designs/library-coverage.md.
 *
 * `path` is the dotted canonical split into segments — `ndarray.reshape`
 * → `['ndarray', 'reshape']`, plain `array` → `['array']`. Useful for
 * walking the (module / class / method) tree without re-splitting.
 */
export function parseMember(member: string): {
  language: string;
  surface: 'keywords' | 'stdlib' | 'errors' | 'library';
  library?: string;
  canonical: string;
  path: string[];
} {
  const parts = member.split(':');
  if (parts.length === 2) {
    const [language, canonical] = parts;
    if (
      language === undefined ||
      canonical === undefined ||
      language.length === 0 ||
      canonical.length === 0
    ) {
      throw new Error(`malformed member: ${member}`);
    }
    if (!CANONICAL_RE.test(canonical)) {
      throw new Error(
        `malformed member ${member}: canonical "${canonical}" must match dotted-identifier shape ${CANONICAL_RE}`,
      );
    }
    return { language, surface: 'keywords', canonical, path: canonical.split('.') };
  }
  if (parts.length === 3) {
    const [language, surface, canonical] = parts;
    if (
      language === undefined ||
      surface === undefined ||
      canonical === undefined ||
      language.length === 0 ||
      surface.length === 0 ||
      canonical.length === 0
    ) {
      throw new Error(`malformed member: ${member}`);
    }
    if (surface !== 'keywords' && surface !== 'stdlib' && surface !== 'errors') {
      throw new Error(
        `malformed member ${member}: surface in 3-segment form must be one of keywords/stdlib/errors, got "${surface}" (library members use the 4-segment form)`,
      );
    }
    if (!CANONICAL_RE.test(canonical)) {
      throw new Error(
        `malformed member ${member}: canonical "${canonical}" must match dotted-identifier shape ${CANONICAL_RE}`,
      );
    }
    return { language, surface, canonical, path: canonical.split('.') };
  }
  if (parts.length === 4) {
    const [language, surface, library, canonical] = parts;
    if (
      language === undefined ||
      surface === undefined ||
      library === undefined ||
      canonical === undefined ||
      language.length === 0 ||
      library.length === 0 ||
      canonical.length === 0
    ) {
      throw new Error(`malformed member: ${member}`);
    }
    if (surface !== 'library') {
      throw new Error(
        `malformed member ${member}: 4-segment form is reserved for library members, got surface="${surface}"`,
      );
    }
    if (!LIBRARY_NAME_RE.test(library)) {
      throw new Error(
        `malformed member ${member}: library name "${library}" must match /^[a-z][a-z0-9._-]*$/`,
      );
    }
    if (!CANONICAL_RE.test(canonical)) {
      throw new Error(
        `malformed member ${member}: canonical "${canonical}" must match dotted-identifier shape ${CANONICAL_RE}`,
      );
    }
    return {
      language,
      surface: 'library',
      library,
      canonical,
      path: canonical.split('.'),
    };
  }
  throw new Error(`malformed member: ${member}`);
}
