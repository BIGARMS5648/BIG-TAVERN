import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { PASTE_FILES } from './files';
import { renderPasteFile } from './paste';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..');

function prompts(): void {
  const dir = join(ROOT, 'art-prompts');
  mkdirSync(dir, { recursive: true });
  for (const f of PASTE_FILES) writeFileSync(join(dir, f.file), renderPasteFile(f));
  console.log(`${PASTE_FILES.length} files written`);
}

const commands: Record<string, () => void> = { prompts };
const name = process.argv[2] ?? '';
const run = commands[name];
if (!run) {
  console.error(`usage: pnpm art <${Object.keys(commands).join('|')}>`);
  process.exit(1);
}
run();
