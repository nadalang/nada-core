export interface LocaleRule { order: string; linker: string; sep: string; ops: string[]; needsFst: boolean; fst: string; }
export const COMPOSE_DATA_VERSION = "none";
export const RULES: Record<string, LocaleRule> = {};
export const OVERRIDES: Record<string, Record<string, string>> = {};
export const ALIASES: Record<string, string> = {};
export const DIVERGENT_ROWS: string[] = [];
