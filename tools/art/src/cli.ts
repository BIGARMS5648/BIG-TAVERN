import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { PASTE_FILES, UI_IMAGES } from './files';
import { buildAll } from './intake/build';
import { checkUploads, proposeDetailed, type CheckReport, type Mapping } from './intake/check';
import { uploadTime } from './intake/order';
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

const untimed = (r: CheckReport) => r.unassigned.filter((f) => uploadTime(f) === null);

function printReport(r: CheckReport): void {
  console.log(`배정 ${r.assigned.length} / 미배정 ${r.unassigned.length} / 아직 없음 ${r.missing.length} / 비율 틀림 ${r.wrongAspect.length} / 작음 ${r.tooSmall.length} / 중복 ${r.duplicates.length} / 비슷함 ${r.similar.length} / 못 읽음 ${r.unreadable.length} / 매핑 문제 ${r.mappingProblems.length}`);
  const group = (title: string, lines: string[]) => {
    if (lines.length) console.log(`\n${title}\n${lines.map((l) => `  ${l}`).join('\n')}`);
  };
  group('미배정', r.unassigned);
  group('아직 없음', r.missing);
  group('비율 틀림', r.wrongAspect.map((w) => `${w.id} <- ${w.file} (${w.ratio.toFixed(3)})`));
  group('작음', r.tooSmall.map((t) => `${t.id} <- ${t.file}`));
  group('중복', r.duplicates.map(([a, b]) => `${a} == ${b}`));
  group('비슷함(눈으로 확인)', r.similar.map(([a, b]) => `${a} ~ ${b}`));
  group('못 읽음', r.unreadable);
  group('시각 없는 파일 (제안에서 제외됨)', untimed(r));
  group('매핑 문제', r.mappingProblems);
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
  const report = await checkUploads(pullInbox(ROOT), loadMapping());
  const { mapping: proposal, skippedShape } = proposeDetailed(report, images);
  const pairs = Object.entries(proposal);
  for (const [upload, id] of pairs) console.log(`${upload} -> ${id}`);
  const skipped = untimed(report);
  if (skipped.length) console.log(`시각 없는 파일 ${skipped.length}개는 제안에서 뺌: ${skipped.join(', ')}`);
  if (skippedShape.length) console.log(`모양이 이 파일의 그림과 달라 제안에서 뺌 ${skippedShape.length}개: ${skippedShape.join(', ')}`);
  console.log(`${pairs.length}쌍 제안 (mapping.json에는 그림을 눈으로 본 뒤 손으로 옮긴다)`);
  writeFileSync(join(ROOT, '.art-inbox', 'proposed.json'), `${JSON.stringify(proposal, null, 2)}\n`);
}

async function build(): Promise<void> {
  const dir = pullInbox(ROOT);
  const mapping = loadMapping();
  printReport(await checkUploads(dir, mapping));
  const r = await buildAll(dir, mapping, join(ROOT, 'assets', 'game'));
  for (const id of r.removed) console.log(`이전 결과 지움: ${id}`);
  for (const n of r.notices) console.log(n);
  console.log(r.written.length ? `\n만든 파일 ${r.written.length}개\n${r.written.map((f) => `  ${f}`).join('\n')}` : '\n만든 파일 없음 (배정된 그림이 없음)');
  if (r.problems.length) console.log(`\n문제 ${r.problems.length}개\n${r.problems.map((p) => `  ${p}`).join('\n')}`);
}

const commands: Record<string, (arg?: string) => void | Promise<void>> = { prompts, pull, check, propose, build };
const name = process.argv[2] ?? '';
const run = commands[name];
if (!run) {
  console.error(`usage: pnpm art <${Object.keys(commands).join('|')}>`);
  process.exit(1);
}
try {
  await run(process.argv[3]);
} catch (e) {
  const err = e as { stderr?: Buffer; message?: string };
  const detail = (err.stderr?.toString() || err.message || String(e)).trim().split('\n')[0];
  console.error(`오류: ${detail}`);
  process.exit(1);
}
