// Skylark Courier — make.fun entry packager.
//
// Copies game/ and screenshots/ into the output directory (the
// MAKEFUN_OUTPUT_DIR environment variable, or /output by default) and
// writes dossier.json with the kit's buildDossier, using exactly the
// caps from the bounty. The previous output subtrees are removed
// first, so two runs from the same tree produce identical results.
// Node 22 standard library only; erasable TypeScript, so
// `node main.ts` runs it with no build step.

import { cpSync, existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildDossier } from './vendor/makefun-game.ts';

const here = dirname(fileURLToPath(import.meta.url));
const out = process.env.MAKEFUN_OUTPUT_DIR || '/output';

mkdirSync(out, { recursive: true });

for (const part of ['game', 'screenshots']) {
  const from = join(here, part);
  const to = join(out, part);
  if (!existsSync(from)) {
    throw new Error(`missing ${part}/ next to main.ts`);
  }
  rmSync(to, { recursive: true, force: true });
  cpSync(from, to, { recursive: true });
}

const dossier = buildDossier(out, {
  text_max_bytes: 163840,
  screenshots: { max: 4, max_bytes: 262144 },
  game_max_files: 993,
  game_max_bytes: 50331648,
  game_path_max_bytes: 1000,
});
writeFileSync(join(out, 'dossier.json'), dossier);
console.log(`packed game/ + screenshots/ -> ${out} (dossier.json ${dossier.length} bytes)`);
