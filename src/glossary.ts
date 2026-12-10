import type { GlossaryAnchor, GlossaryFile } from './schema/glossary.js';

/**
 * Functions for matching concepts against a locale's glossary and checking
 * terminology drift on candidate displays.
 *
 * The model is intentionally simple: anchors fire when a case-insensitive
 * trigger substring appears in the concept's English description or intent.
 * That keeps the rule auditable — a steward can read the description and
 * predict which anchors will fire without consulting the LLM.
 *
 * A richer model (semantic embedding over the description, dependency
 * parsing, etc.) is a possible follow-up, but the substring rule plus
 * curated trigger lists has been adequate for similar terminology projects
 * (eg the Unicode CLDR's collation guidelines) and is far easier to debug.
 */

export interface AnchorMatch {
  anchorId: string;
  anchor: GlossaryAnchor;
  /** Which triggers fired — useful for the steward when debugging false matches. */
  matchedTriggers: string[];
}

/**
 * Find every anchor whose triggers fire on the concept's description and/or
 * intent. Returns matches in the order anchors were declared in the glossary
 * file (which Object.entries preserves in modern JS), so per-locale steward
 * ordering carries through to the prompt.
 */
export function findApplicableAnchors(
  conceptText: { description: string; intent?: string },
  glossary: GlossaryFile,
): AnchorMatch[] {
  const haystack = `${conceptText.description}\n${conceptText.intent ?? ''}`.toLowerCase();
  const matches: AnchorMatch[] = [];
  for (const [anchorId, anchor] of Object.entries(glossary.anchors)) {
    const matchedTriggers: string[] = [];
    for (const trigger of anchor.triggers) {
      const norm = trigger.toLowerCase();
      if (haystack.includes(norm)) matchedTriggers.push(trigger);
    }
    if (matchedTriggers.length > 0) {
      matches.push({ anchorId, anchor, matchedTriggers });
    }
  }
  return matches;
}

/**
 * Check whether a candidate display honors an anchor — i.e. contains the
 * anchor's target_base as a case-insensitive substring.
 *
 * Substring is intentional: the base may be a stem ("itér") and the
 * display may be a derived form ("itérer", "itération"), or the display
 * may be a compound ("zustandHalter" honoring "zustand").
 */
export function honorsAnchor(display: string, anchor: GlossaryAnchor): boolean {
  return display.toLowerCase().includes(anchor.target_base.toLowerCase());
}

/**
 * Compute the per-concept terminology-drift verdict.
 *
 * A drift exists when at least one anchor fires for the concept but the
 * candidate display does NOT honor it. The returned violations name the
 * offending anchors so a downstream repair pass can re-prompt the LLM
 * with the anchor explicit.
 */
export interface TerminologyDriftReport {
  conformantAnchors: AnchorMatch[];
  violatedAnchors: AnchorMatch[];
}

export function checkTerminologyDrift(
  display: string,
  matches: AnchorMatch[],
): TerminologyDriftReport {
  const conformant: AnchorMatch[] = [];
  const violated: AnchorMatch[] = [];
  for (const match of matches) {
    if (honorsAnchor(display, match.anchor)) conformant.push(match);
    else violated.push(match);
  }
  return { conformantAnchors: conformant, violatedAnchors: violated };
}
