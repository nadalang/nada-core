import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';
import { LibrariesFileSchema } from '../src/schema/libraries.js';
import { MappingFileSchema } from '../src/schema/mapping.js';
import { LanguagesSchema } from '../src/schema/languages.js';

const here = dirname(fileURLToPath(import.meta.url));
const mappingsOut = join(here, '..', 'dist', 'mapping.schema.json');
const librariesOut = join(here, '..', 'dist', 'libraries.schema.json');
const languagesOut = join(here, '..', 'dist', 'languages.schema.json');

mkdirSync(dirname(mappingsOut), { recursive: true });
writeFileSync(
  mappingsOut,
  `${JSON.stringify(z.toJSONSchema(MappingFileSchema), null, 2)}\n`,
);
console.log(`wrote ${mappingsOut}`);

mkdirSync(dirname(librariesOut), { recursive: true });
writeFileSync(
  librariesOut,
  `${JSON.stringify(z.toJSONSchema(LibrariesFileSchema), null, 2)}\n`,
);
console.log(`wrote ${librariesOut}`);

writeFileSync(
  languagesOut,
  `${JSON.stringify(z.toJSONSchema(LanguagesSchema), null, 2)}\n`,
);
console.log(`wrote ${languagesOut}`);
