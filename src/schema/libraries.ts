import { z } from 'zod';
import { LibraryNameSchema, PROG_LANGS } from './mapping.js';

/**
 * The libraries manifest declares each library the factory knows about, its
 * ecosystem (matching a ProgLang), its dependency closure, its primary parent,
 * and (optionally) its conceptual siblings — libraries whose API surface it
 * mimics even though it doesn't formally depend on them.
 *
 * See docs/designs/library-coverage.md for the architectural rationale.
 *
 * The clusterer uses this manifest to:
 *   1. Decide topological onboarding order (dependency leaves first).
 *   2. Bias toward joining the primary_parent's existing concepts when a
 *      child library is being investigated.
 *   3. Pull conceptual_siblings' concepts into the candidate set so that, e.g.,
 *      plotext's API-mimic relationship to matplotlib is recognized even
 *      though plotext doesn't import matplotlib.
 *   4. Apply traffic-tier gating (high-traffic libraries always require
 *      steward review even on high-confidence translations).
 */

const RegistrySchema = z.enum([
  'pypi',
  'npm',
  'maven',
  'nuget',
  'rubygems',
  'packagist',
  'crates_io',
  'pkg_go_dev',
  'vcpkg',
  'hex',
]);

export const LibraryEntrySchema = z.object({
  /** Which programming-language ecosystem this library targets. */
  ecosystem: z.enum(PROG_LANGS),
  /** The package registry the library lives on. Determines extractor strategy. */
  registry: RegistrySchema,
  /**
   * Full dependency closure (transitive). Authoritative source is the
   * package metadata (pip show / npm ls / pom.xml / etc.) — refresh at
   * drift-detection cycles. Used for topological ordering.
   */
  depends_on: z.array(LibraryNameSchema),
  /**
   * The single dependency the clusterer should bias toward most strongly
   * when looking for `join` candidates. For libraries that wrap or extend
   * one specific parent (seaborn → matplotlib), this is the obvious choice.
   * For leaf libraries (numpy has nothing above it in the Python stack),
   * null.
   */
  primary_parent: LibraryNameSchema.nullable(),
  /**
   * Libraries this one *mimics* even without depending on them. plotext
   * mimics matplotlib's API but doesn't import matplotlib; declaring the
   * conceptual sibling here lets the clusterer pull matplotlib's concepts
   * into the candidate set so plotext's `plot` joins matplotlib's `plot`
   * concept instead of becoming an isolated `plotext_plot`.
   *
   * Optional; default empty.
   */
  conceptual_siblings: z.array(LibraryNameSchema).optional(),
  /**
   * Version pin to a major-version family. Extractor records the exact
   * resolved version in its output for drift detection.
   */
  version_pin: z.string().min(1),
  /**
   * Traffic tier — drives the gate's auto-merge eligibility. High-traffic
   * libraries always require steward review even on high-confidence
   * translations; low-traffic libraries can auto-merge.
   */
  traffic_tier: z.enum(['high', 'medium', 'low']),
  /** Optional human-readable display name. Defaults to the registry key. */
  display_name: z.string().min(1).optional(),
  /** Optional library homepage / docs URL. */
  upstream_url: z.string().url().optional(),
});

export type LibraryEntry = z.infer<typeof LibraryEntrySchema>;

export const LibrariesFileSchema = z
  .object({
    $schema: z.string().optional(),
    version: z.string().regex(/^\d+\.\d+\.\d+/, { message: 'version must be semver' }),
    libraries: z
      .record(LibraryNameSchema, LibraryEntrySchema)
      .refine((libs) => Object.keys(libs).length > 0, { message: 'libraries must be non-empty' }),
    principle: z.string().min(20),
  })
  .superRefine((file, ctx) => {
    // Every entry's depends_on, primary_parent, and conceptual_siblings must
    // reference another declared library. Catches typos and missing entries
    // before runtime.
    const known = new Set(Object.keys(file.libraries));
    for (const [name, entry] of Object.entries(file.libraries)) {
      for (const dep of entry.depends_on) {
        if (!known.has(dep)) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            path: ['libraries', name, 'depends_on'],
            message: `unknown dependency "${dep}" — every depends_on entry must reference a declared library`,
          });
        }
      }
      if (entry.primary_parent !== null && !known.has(entry.primary_parent)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['libraries', name, 'primary_parent'],
          message: `unknown primary_parent "${entry.primary_parent}" — must be a declared library or null`,
        });
      }
      for (const sib of entry.conceptual_siblings ?? []) {
        if (!known.has(sib)) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            path: ['libraries', name, 'conceptual_siblings'],
            message: `unknown conceptual sibling "${sib}" — must be a declared library`,
          });
        }
      }
    }
  });

export type LibrariesFile = z.infer<typeof LibrariesFileSchema>;

export function parseLibraries(input: unknown): LibrariesFile {
  return LibrariesFileSchema.parse(input);
}

/**
 * Compute the topological onboarding order for a set of target libraries:
 * dependency leaves first, then libraries that depend on them, etc.
 *
 * If a target has dependencies not yet declared in the manifest, they are
 * silently elided from the result (callers should reject undeclared deps
 * earlier via parseLibraries' superRefine). Cycles throw.
 */
export function topologicalLibraryOrder(
  libraries: LibrariesFile['libraries'],
  targets: string[],
): string[] {
  const visited = new Set<string>();
  const onPath = new Set<string>();
  const order: string[] = [];

  function visit(name: string): void {
    if (visited.has(name)) return;
    if (onPath.has(name)) {
      throw new Error(`cyclic dependency detected through library "${name}"`);
    }
    const entry = libraries[name];
    if (entry === undefined) return; // dependency outside the closure
    onPath.add(name);
    for (const dep of entry.depends_on) visit(dep);
    onPath.delete(name);
    visited.add(name);
    order.push(name);
  }

  for (const t of targets) visit(t);
  return order;
}
