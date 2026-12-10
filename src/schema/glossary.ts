import { z } from 'zod';

/**
 * Per-locale **terminology authority** file (`glossary/<locale>.json`).
 *
 * The unit of universality. Each entry captures an *English semantic
 * anchor* — an abstract notion the translator may encounter many times
 * across the concept-graph — and binds it to a single target-locale
 * **base word** that every concept honoring this notion must use.
 *
 * Without this layer, two unrelated concepts that both describe "state"
 * in their English description (one in React, one in Redux, one in a
 * Vue analog, etc.) may each get translated to a different French word —
 * "état", "statut", "condition" — multiplying the cognitive tax we set
 * out to remove. With this layer, "state" → "état" once, authoritatively,
 * and every concept whose description trips a "state" trigger MUST use
 * "état" as the base of its display or fail to canonical.
 *
 * This is one rule above the concept-graph: concepts cluster by
 * exact-meaning (clusterer's job); anchors cluster by semantic-family
 * (this file's job). Both invariants compose.
 *
 * Example:
 *   {
 *     "locale": "fr",
 *     "anchors": {
 *       "state": {
 *         "english_anchor": "state",
 *         "target_base": "état",
 *         "triggers": ["state", "stateful", "stateless"],
 *         "notes": "Includes UI state, persistent state, and machine state.",
 *         "source": "manual"
 *       },
 *       "iterate": {
 *         "english_anchor": "iterate",
 *         "target_base": "itérer",
 *         "triggers": ["iterate", "iteration", "loop", "loops"]
 *       }
 *     }
 *   }
 */

const AnchorIdSchema = z.string().regex(/^[a-z][a-z0-9_]*$/, {
  message: 'anchor id must be lowercase snake_case starting with a letter',
});

const LocaleSchema = z.string().regex(/^[a-z]{2,3}(-[A-Z][a-z]{3})?(-[A-Z]{2})?$/, {
  message: 'locale must be a valid BCP-47 tag (e.g. "de", "pt-BR", "zh-Hans-CN")',
});

const AnchorEntrySchema = z.object({
  /**
   * The English semantic notion — a single lowercase word or short phrase
   * that names what the anchor is about ("state", "iterate", "branch").
   * This is the *meaning*, not any one programming language's token.
   */
  english_anchor: z.string().min(1),
  /**
   * The authoritative target-locale base word that any display honoring
   * this anchor must contain. May be a single word ("état") or a short
   * stem ("itér" — allowing "itérer", "itération", "itérable"). The
   * conformance check is a case-insensitive substring match against the
   * candidate display.
   */
  target_base: z.string().min(1),
  /**
   * Case-insensitive English trigger substrings. When ANY of these appear
   * in a concept's description or intent, the anchor fires for that
   * concept. Keep the list narrow — broad triggers cause false matches
   * that pull unrelated concepts toward this anchor's base.
   */
  triggers: z.array(z.string().min(1)).min(1),
  /**
   * Free-text notes for the steward. Why this base was chosen, what
   * alternatives were considered, edge cases.
   */
  notes: z.string().optional(),
  /**
   * 0..1 confidence. A low confidence anchor still fires the trigger but
   * the critic should be allowed to override on a case-by-case basis.
   */
  confidence: z.number().min(0).max(1).optional(),
  /**
   * Provenance. `manual` = hand-authored by a steward. `pipeline` =
   * proposed by the bootstrap extractor and not yet vetted. `maintainer`
   * = adjusted post-bootstrap by a maintainer.
   */
  source: z.enum(['manual', 'pipeline', 'maintainer']),
});

export type GlossaryAnchor = z.infer<typeof AnchorEntrySchema>;

export const GlossaryFileSchema = z
  .object({
    $schema: z.string().optional(),
    locale: LocaleSchema,
    version: z.string().regex(/^\d+\.\d+\.\d+/, { message: 'version must be semver' }),
    anchors: z.record(AnchorIdSchema, AnchorEntrySchema).refine(
      (anchors) => Object.keys(anchors).length >= 0,
      { message: 'anchors must be an object' },
    ),
  })
  .superRefine((file, ctx) => {
    // Bijectivity: each target_base must be used by at most one anchor.
    // Two anchors mapping to the same base would force two different
    // English semantic families onto the same locale word — defeating
    // the universality purpose.
    const baseToAnchor = new Map<string, string>();
    for (const [anchorId, entry] of Object.entries(file.anchors)) {
      const norm = entry.target_base.toLowerCase();
      const existing = baseToAnchor.get(norm);
      if (existing !== undefined) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['anchors', anchorId, 'target_base'],
          message: `target_base "${entry.target_base}" is already used by anchor "${existing}" — each base must belong to exactly one anchor`,
        });
      }
      baseToAnchor.set(norm, anchorId);
    }
    // Distinctness on the English side too: two anchors with the same
    // english_anchor would be redundant (or worse, in conflict).
    const englishToAnchor = new Map<string, string>();
    for (const [anchorId, entry] of Object.entries(file.anchors)) {
      const norm = entry.english_anchor.toLowerCase();
      const existing = englishToAnchor.get(norm);
      if (existing !== undefined) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['anchors', anchorId, 'english_anchor'],
          message: `english_anchor "${entry.english_anchor}" already declared by anchor "${existing}" — merge them or differentiate`,
        });
      }
      englishToAnchor.set(norm, anchorId);
    }
  });

export type GlossaryFile = z.infer<typeof GlossaryFileSchema>;

export function parseGlossary(input: unknown): GlossaryFile {
  return GlossaryFileSchema.parse(input);
}
