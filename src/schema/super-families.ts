import { z } from 'zod';

/**
 * The top-level taxonomic categories of programming-language concepts.
 *
 * Every concept in the graph belongs to ONE super-family. The 20 families
 * partition the conceptual surface a programming-literate person ever
 * needs to think about — from `Lexical` (whitespace, identifiers) to
 * `Foreign Interface` (FFI, WASM bindings).
 *
 * Authoritative source: `concepts/super-families.json` at the repo root.
 * Defined as a separate top-level file rather than baked into the schema
 * so it's editable by stewards without code changes — and so the
 * dashboard can render it directly.
 */

const SuperFamilyIdSchema = z.string().regex(/^[a-z][a-z0-9_]*$/, {
  message: 'super-family id must be lowercase snake_case starting with a letter',
});

export const SuperFamilyEntrySchema = z.object({
  /** Human-readable display name (e.g. "Control Flow"). */
  name: z.string().min(1),
  /** One-paragraph definition of what the family encompasses. */
  description: z.string().min(20),
  /**
   * Why this family is a distinct first-class category, including the
   * tension it resolves between related categories. Helps stewards reason
   * about edge cases.
   */
  rationale: z.string().min(20),
  /**
   * 3-6 example concept ids that clearly belong to this family. These
   * anchor the family for the LLM clusterer and for human reviewers.
   */
  examples: z.array(z.string().min(1)).min(1),
});

export type SuperFamilyEntry = z.infer<typeof SuperFamilyEntrySchema>;

export const SuperFamiliesFileSchema = z
  .object({
    $schema: z.string().optional(),
    version: z.string().regex(/^\d+\.\d+\.\d+/, { message: 'version must be semver' }),
    super_families: z.record(SuperFamilyIdSchema, SuperFamilyEntrySchema),
  })
  .superRefine((file, ctx) => {
    // Family names must be unique.
    const seen = new Map<string, string>();
    for (const [id, entry] of Object.entries(file.super_families)) {
      const norm = entry.name.toLowerCase();
      const existing = seen.get(norm);
      if (existing !== undefined) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['super_families', id, 'name'],
          message: `name "${entry.name}" already used by super-family "${existing}"`,
        });
      }
      seen.set(norm, id);
    }
  });

export type SuperFamiliesFile = z.infer<typeof SuperFamiliesFileSchema>;

export function parseSuperFamilies(input: unknown): SuperFamiliesFile {
  return SuperFamiliesFileSchema.parse(input);
}

/** Convenience: list of valid super-family ids the concept-graph may reference. */
export function superFamilyIds(file: SuperFamiliesFile): string[] {
  return Object.keys(file.super_families);
}
