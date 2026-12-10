import semver from 'semver';
import { VERSION, SCHEMA_VERSION, COMPOSER_VERSION } from './version.js';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import {
  type MappingFile,
  type ProgLang,
  type Surface,
  parseMappingFile,
} from './schema/mapping.js';

export interface MappingRegistry {
  /** The Brain Release this registry was built from (version + contentHash), or null if loaded from a tree. */
  readonly brain: BrainRelease | null;
  /**
   * Returns the display string for a canonical token, or undefined if no
   * mapping exists for (language, locale, surface, canonical[, library]).
   *
   * For library surfaces the `library` arg is required; for other surfaces
   * pass `undefined` (the default).
   *
   * Returning undefined is the fail-to-canonical signal: the caller must
   * leave the token in its canonical form rather than emit anything.
   */
  lookup(
    language: ProgLang,
    locale: string,
    surface: Surface,
    canonical: string,
    library?: string,
  ): string | undefined;

  /**
   * Returns the FULL (non-abbreviated) localized form for a canonical token when the brain records
   * one (i.e. when `display` is a clip — e.g. `srt` → `sous-routine`), else undefined. Same key
   * shape as `lookup`. Used by the "full-form" annotation slot to show the expanded same-language
   * word above an abbreviation.
   */
  lookupFull(
    language: ProgLang,
    locale: string,
    surface: Surface,
    canonical: string,
    library?: string,
  ): string | undefined;

  /**
   * Returns the canonical key for a localized display string (reverse direction).
   * Returns undefined for missing or ambiguous displays.
   * Used by the bidirectional editing path. For library surfaces, pass the
   * library name; otherwise leave undefined.
   */
  reverseLookup(
    language: ProgLang,
    locale: string,
    surface: Surface,
    display: string,
    library?: string,
  ): string | undefined;

  /** Whether a display has multiple canonical meanings within this exact scope. */
  isAmbiguous(
    language: ProgLang,
    locale: string,
    surface: Surface,
    display: string,
    library?: string,
  ): boolean;

  /** Lists every locale that has at least one mapping file in the registry. */
  locales(language: ProgLang): string[];

  /** Lists every library that has a mapping file for the given (language, locale). */
  libraries(language: ProgLang, locale: string): string[];
}

/** The Brain Release stamp the producer writes at the top of mappings.json (see PRINCIPLES.md "the brain"). */
export interface BrainRelease {
  version: string;
  generatedAt?: string;
  contentHash?: string;
  schemaVersion?: string;
  pipelineVersion?: string;
  requires?: Record<string, string>;
  languages?: number;
  locales?: number;
  entries?: number;
}
interface BundledMappings {
  brain?: BrainRelease;
  files: MappingFile[];
}

// Vocabulary aliases: a grammar-only ProgLang reuses another language's mapping bundles instead of
// shipping its own. `tsx` (TypeScript+JSX) renders identically to `typescript` — same keywords, same
// stdlib — so it looks up the typescript surface. This keeps the compiled brain free of duplicate
// tsx bundles (the .tsx grammar is a parsing concern, not a vocabulary one).
const VOCAB_ALIAS: Partial<Record<ProgLang, ProgLang>> = { tsx: 'typescript' };
function vocab(language: ProgLang): ProgLang {
  return VOCAB_ALIAS[language] ?? language;
}

function key(language: ProgLang, locale: string, surface: Surface, library?: string): string {
  language = vocab(language);
  return library !== undefined
    ? `${language}|${locale}|${surface}|${library}`
    : `${language}|${locale}|${surface}`;
}

export function createRegistry(input: BundledMappings | MappingFile[]): MappingRegistry {
  const files = Array.isArray(input) ? input : input.files;
  const brain: BrainRelease | null = Array.isArray(input) ? null : (input.brain ?? null);
  if (brain?.schemaVersion && (!semver.valid(brain.schemaVersion) || semver.major(brain.schemaVersion) !== semver.major(SCHEMA_VERSION))) {
    throw new Error(`Unsupported mapping schema: ${brain.schemaVersion}`);
  }
  const implemented: Record<string, string> = { schema: SCHEMA_VERSION, engine: VERSION, composer: COMPOSER_VERSION };
  for (const [component, range] of Object.entries(brain?.requires ?? {})) {
    const version = implemented[component];
    if (!version || typeof range !== 'string' || !semver.validRange(range) || !semver.satisfies(version, range)) {
      throw new Error(`Incompatible mapping requirement: ${component} ${range}`);
    }
  }

  const forward = new Map<string, Map<string, string>>();
  const reverse = new Map<string, Map<string, string>>();
  const ambiguousByScope = new Map<string, Set<string>>();
  const fullForms = new Map<string, Map<string, string>>(); // key → (canonical → full localized word)
  const localesByLang = new Map<ProgLang, Set<string>>();
  const librariesByLangLocale = new Map<string, Set<string>>(); // `${lang}|${locale}` → libraries

  for (const file of files) {
    const k = key(file.language, file.locale, file.surface, file.library);
    let f = forward.get(k);
    if (f === undefined) {
      f = new Map();
      forward.set(k, f);
    }
    for (const [canonical, entry] of Object.entries(file.entries)) {
      f.set(canonical, entry.display);
      if (entry.full !== undefined) {
        let fl = fullForms.get(k);
        if (fl === undefined) {
          fl = new Map();
          fullForms.set(k, fl);
        }
        fl.set(canonical, entry.full);
      } else {
        fullForms.get(k)?.delete(canonical);
      }
    }
    const language = vocab(file.language);
    let langLocales = localesByLang.get(language);
    if (langLocales === undefined) {
      langLocales = new Set();
      localesByLang.set(language, langLocales);
    }
    langLocales.add(file.locale);
    if (file.surface === 'library' && file.library !== undefined) {
      const llKey = `${language}|${file.locale}`;
      let libs = librariesByLangLocale.get(llKey);
      if (libs === undefined) {
        libs = new Set();
        librariesByLangLocale.set(llKey, libs);
      }
      libs.add(file.library);
    }
  }

  // Build reverse maps from the final forward maps. Multiple files may replace a canonical
  // term, and an earlier display must not remain as a stale reverse alias. A shared display
  // has no single inverse; refusing it prevents load order from changing source code.
  for (const [k, entries] of forward) {
    const inverse = new Map<string, string>();
    const ambiguous = new Set<string>();
    for (const [canonical, display] of entries) {
      if (inverse.has(display) && inverse.get(display) !== canonical) ambiguous.add(display);
      inverse.set(display, canonical);
    }
    for (const display of ambiguous) inverse.delete(display);
    reverse.set(k, inverse);
    ambiguousByScope.set(k, ambiguous);
  }

  return {
    brain,
    lookup(language, locale, surface, canonical, library) {
      return forward.get(key(language, locale, surface, library))?.get(canonical);
    },
    lookupFull(language, locale, surface, canonical, library) {
      return fullForms.get(key(language, locale, surface, library))?.get(canonical);
    },
    reverseLookup(language, locale, surface, display, library) {
      return reverse.get(key(language, locale, surface, library))?.get(display);
    },
    isAmbiguous(language, locale, surface, display, library) {
      return ambiguousByScope.get(key(language, locale, surface, library))?.has(display) ?? false;
    },
    locales(language) {
      return Array.from(localesByLang.get(vocab(language)) ?? []).sort();
    },
    libraries(language, locale) {
      return Array.from(librariesByLangLocale.get(`${vocab(language)}|${locale}`) ?? []).sort();
    },
  };
}

/**
 * Loads every mapping file under a directory tree. The directory layout is:
 *
 *     <root>/<language>/<surface>/<locale>.json                 (non-library)
 *     <root>/<language>/library/<library>/<locale>.json         (library)
 *
 * Each file is validated against the schema. Throws on the first invalid file.
 */
export function loadRegistryFromDisk(root: string): MappingRegistry {
  const files: MappingFile[] = [];
  for (const lang of readdirSync(root, { withFileTypes: true })) {
    if (!lang.isDirectory()) continue;
    const langDir = join(root, lang.name);
    for (const surface of readdirSync(langDir, { withFileTypes: true })) {
      if (!surface.isDirectory()) continue;
      const surfaceDir = join(langDir, surface.name);
      if (surface.name === 'library') {
        // Library directory has one more nesting level: per-library subdir.
        for (const library of readdirSync(surfaceDir, { withFileTypes: true })) {
          if (!library.isDirectory()) continue;
          const libDir = join(surfaceDir, library.name);
          for (const file of readdirSync(libDir)) {
            if (!file.endsWith('.json')) continue;
            const raw = JSON.parse(readFileSync(join(libDir, file), 'utf-8'));
            files.push(parseMappingFile(raw));
          }
        }
      } else {
        for (const file of readdirSync(surfaceDir)) {
          if (!file.endsWith('.json')) continue;
          const raw = JSON.parse(readFileSync(join(surfaceDir, file), 'utf-8'));
          files.push(parseMappingFile(raw));
        }
      }
    }
  }
  return createRegistry(files);
}
