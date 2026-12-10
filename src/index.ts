export { VERSION, SCHEMA_VERSION, COMPOSER_VERSION } from './version.js';

export {
  LibraryNameSchema,
  PROG_LANGS,
  SURFACES,
  parseMappingFile,
  type MappingEntry,
  type MappingFile,
  type ProgLang,
  type Surface,
} from './schema/mapping.js';

export {
  initParsers,
  tokenize,
  type Position,
  type Token,
  type TokenKind,
} from './parser/index.js';

export { projectSource, type Projection, type ProjectionSpan, type ProjectionOptions } from './project.js';

export { createRegistry, loadRegistryFromDisk, type MappingRegistry } from './registry.js';

export {
  embeddedGuests,
  hasGuest,
  edgeFor,
  embeddingHosts,
  type EmbeddingEdge,
  type EmbeddingMechanism,
} from './embedding/registry.js';

export {
  parseConceptGraph,
  parseConceptTranslations,
  parseMember,
  type ConceptGraph,
  type ConceptTranslations,
  type ConceptTranslationEntry,
} from './schema/concepts.js';

export { deriveMappings, sortedEntries, type DerivedMappingFile } from './derive.js';

export {
  backfillConceptTranslations,
  type BackfillConflict,
  type BackfillResult,
} from './backfill.js';

export {
  isolateForBidi,
  textDirection,
  BIDI_ISOLATE_FIRST_STRONG,
  BIDI_POP_DIRECTIONAL_ISOLATE,
  type TextDirection,
} from './locale-meta.js';

export {
  renderNumeral,
  canonicalizeNumeral,
  numeralSystem,
  NUMERAL_SYSTEMS,
  NUMERALS_DATA_VERSION,
} from './locale-numerals.js';

export {
  languageStatus,
  parseLanguages,
  type LanguageEntry,
  type LanguageKind,
  type LanguageStatus,
  type LanguagesFile,
} from './schema/languages.js';

export {
  getLanguageProfile,
  getLanguagesPerConcept,
  type InterrogationLike,
  type LanguageProfile,
} from './language-profile.js';

export {
  parseLibraries,
  topologicalLibraryOrder,
  type LibrariesFile,
  type LibraryEntry,
} from './schema/libraries.js';

export {
  parseSuperFamilies,
  superFamilyIds,
  type SuperFamiliesFile,
  type SuperFamilyEntry,
} from './schema/super-families.js';

export {
  buildScopedGlossary,
  buildSiblingIndex,
  findCollisions,
  formatScope,
  getConceptScopes,
  getScopedSiblings,
  parseScopeKey,
  scopeKey,
  type Scope,
  type ScopeCollision,
  type ScopeKey,
} from './scope.js';

export {
  parseGlossary,
  type GlossaryAnchor,
  type GlossaryFile,
} from './schema/glossary.js';

export {
  checkTerminologyDrift,
  findApplicableAnchors,
  honorsAnchor,
  type AnchorMatch,
  type TerminologyDriftReport,
} from './glossary.js';

export {
  composeIdentifier,
  resolveLocale,
  splitIdentifier,
  supportedLocales,
  COMPOSE_DATA_VERSION,
  type ComposeResult,
  type ComposeTier,
  type LocaleRule,
} from './compose/index.js';
