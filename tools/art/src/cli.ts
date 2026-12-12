import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { PASTE_FILES, UI_IMAGES } from './files';
import { checkUploads, proposeMapping, type CheckReport, type Mapping } from './intake/check';
import { pullInbox } from './intake/pull';
import { expectedImages, renderPasteFile } from './paste';
import type { ExpectedImage } from './types';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..');

function prompts(): void {
  const dir = join(ROOT, 'art-prompts');
  mkdirSync(dir, { recursive: true });
  for (const f of PASTE_FILES) writeFileSync(join(dir, f.file), renderPasteFile(f));
  console.log(`${PASTE_FILES.length} files written`);
}

function loadMapping(): Mapping {
  return JSON.parse(readFileSync(join(ROOT, 'tools', 'art', 'mapping.json'), 'utf8')) as Mapping;
}

function pull(): void {
  console.log(`가져옴: ${pullInbox(ROOT)}`);
}

function printReport(r: CheckReport): void {
  console.log(`배정 ${r.assigned.length} / 미배정 ${r.unassigned.length} / 아직 없음 ${r.missing.length} / 비율 틀림 ${r.wrongAspect.length} / 작음 ${r.tooSmall.length} / 중복 ${r.duplicates.length} / 못 읽음 ${r.unreadable.length}`);
  const group = (title: string, lines: string[]) => {
    if (lines.length) console.log(`\n${title}\n${lines.map((l) => `  ${l}`).join('\n')}`);
  };
  group('미배정', r.unassigned);
  group('아직 없음', r.missing);
  group('비율 틀림', r.wrongAspect.map((w) => `${w.id} <- ${w.file} (${w.ratio.toFixed(3)})`));
  group('작음', r.tooSmall.map((t) => `${t.id} <- ${t.file}`));
  group('중복', r.duplicates.map(([a, b]) => `${a} == ${b}`));
  group('못 읽음', r.unreadable);
}

async function check(): Promise<void> {
  printReport(await checkUploads(pullInbox(ROOT), loadMapping()));
}

async function propose(file?: string): Promise<void> {
  const images: ExpectedImage[] | undefined = file === '01-frames.md' ? UI_IMAGES : PASTE_FILES.find((f) => f.file === file) && expectedImages(PASTE_FILES.find((f) => f.file === file)!);
  if (!images) {
    console.error('usage: pnpm art propose <01-frames.md|02-machine.md|03-tavern.md>');
    process.exit(1);
  }
  const proposal = proposeMapping(await checkUploads(pullInbox(ROOT), loadMapping()), images);
  const pairs = Object.entries(proposal);
  for (const [upload, id] of pairs) console.log(`${upload} -> ${id}`);
  console.log(`${pairs.length}쌍 제안 (mapping.json에는 그림을 눈으로 본 뒤 손으로 옮긴다)`);
  writeFileSync(join(ROOT, '.art-inbox', 'proposed.json'), `${JSON.stringify(proposal, null, 2)}\n`);
}

const commands: Record<string, (arg?: string) => void | Promise<void>> = { prompts, pull, check, propose };
const name = process.argv[2] ?? '';
const run = commands[name];
if (!run) {
  console.error(`usage: pnpm art <${Object.keys(commands).join('|')}>`);
  process.exit(1);
}
await run(process.argv[3]);
