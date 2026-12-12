import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import sharp from 'sharp';
import { PASTE_FILES, UI_IMAGES } from '../files';
import { expectedImages } from '../paste';
import { checkUploads, type Mapping } from './check';
import { findWindows, keyMagenta, splitSheet, type Rect } from './key';

export interface BuildResult {
  written: string[];
  problems: string[];
  /** Ids whose earlier output this run no longer produced (files deleted). */
  removed: string[];
  /** Things done on purpose that the owner should know (e.g. a border ignored). */
  notices: string[];
}

export interface Manifest {
  cards: Record<string, { file: string }>;
  frames: Record<string, { file: string; width: number; height: number; windows: Rect[] }>;
  /** Whole images used as they are (card back, board). */
  images: Record<string, { file: string; width: number; height: number }>;
  /** Pieces cut from the UI sheets. */
  pieces: Record<string, { file: string; width: number; height: number }>;
}

const SHEETS: Record<string, string[]> = {
  'sheet-gems': ['gem-common', 'gem-rare', 'gem-epic', 'gem-legendary'],
  'sheet-marks': ['mark-machine', 'mark-tavern', 'mark-undead', 'mark-beast', 'mark-arcane', 'mark-rogue', 'mark-neutral'],
  'sheet-buttons': ['button-end-turn', 'button-ability', 'button-menu'],
  'sheet-hud': ['coin', 'coin-spent', 'borrow-tally', 'hourglass', 'armor'],
};
const PIECE_PAD = 4;

const SQUARE_IDS = new Set(PASTE_FILES.flatMap(expectedImages).filter((e) => e.aspect === '1:1').map((e) => e.id));
const CARD_IDS = new Set(PASTE_FILES.flatMap(expectedImages).map((e) => e.id));
const UI_IDS = new Set(UI_IMAGES.map((e) => e.id));

const emptyManifest = (): Manifest => ({ cards: {}, frames: {}, images: {}, pieces: {} });

/** Files the earlier manifest listed, by id (a corrupt or missing manifest lists nothing). */
function previousFiles(path: string): Map<string, string> {
  const out = new Map<string, string>();
  if (!existsSync(path)) return out;
  try {
    const old = JSON.parse(readFileSync(path, 'utf8')) as Partial<Record<keyof Manifest, Record<string, { file?: unknown }>>>;
    for (const section of [old.cards, old.frames, old.images, old.pieces]) {
      for (const [id, e] of Object.entries(section ?? {})) if (typeof e?.file === 'string') out.set(id, e.file);
    }
  } catch {
    // unreadable manifest: nothing to clean up
  }
  return out;
}

function write(outDir: string, rel: string, data: Buffer, result: BuildResult): void {
  const path = join(outDir, rel);
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, data);
  result.written.push(rel);
}

/** Square ids become 512x512; the rest keep the whole 3:2 image at 720x480 (the client crops to the frame's measured window). */
async function buildCard(src: string, id: string, outDir: string, m: Manifest, result: BuildResult): Promise<void> {
  const [w, h] = SQUARE_IDS.has(id) ? [512, 512] : [720, 480];
  const webp = await sharp(src).resize(w, h, { fit: 'cover' }).webp({ quality: 82 }).toBuffer();
  const file = `cards/${id}.webp`;
  write(outDir, file, webp, result);
  m.cards[id] = { file };
}

async function buildFrame(src: string, id: string, outDir: string, m: Manifest, result: BuildResult): Promise<void> {
  const k = await keyMagenta(readFileSync(src));
  const windows = findWindows(k.alpha, k.width, k.height);
  if (!windows.length) {
    result.problems.push(`창을 찾지 못함: ${id}`);
    return;
  }
  const file = `ui/${id}.png`;
  write(outDir, file, k.png, result);
  m.frames[id] = { file, width: k.width, height: k.height, windows };
}

async function buildSheet(src: string, id: string, outDir: string, m: Manifest, result: BuildResult): Promise<void> {
  const names = SHEETS[id]!;
  const k = await keyMagenta(readFileSync(src));
  const { pieces, ignoredEdge } = splitSheet(k.alpha, k.width, k.height);
  if (ignoredEdge) result.notices.push(`테두리 무시: ${id}`);
  if (pieces.length !== names.length) {
    result.problems.push(`조각 수가 맞지 않음: ${id} (${pieces.length}/${names.length})`);
    return;
  }
  for (const [i, p] of pieces.entries()) {
    const left = Math.max(0, p.x - PIECE_PAD);
    const top = Math.max(0, p.y - PIECE_PAD);
    const width = Math.min(k.width, p.x + p.w + PIECE_PAD) - left;
    const height = Math.min(k.height, p.y + p.h + PIECE_PAD) - top;
    const png = await sharp(k.png).extract({ left, top, width, height }).png().toBuffer();
    const file = `ui/${names[i]!}.png`;
    write(outDir, file, png, result);
    m.pieces[names[i]!] = { file, width, height };
  }
}

async function buildPlain(src: string, id: string, outDir: string, m: Manifest, result: BuildResult): Promise<void> {
  const img = id === 'card-back'
    ? sharp(src).resize(1024, 1536, { fit: 'cover' })
    : sharp(src).resize(1920, undefined, { fit: 'inside', withoutEnlargement: true });
  const { data, info } = await img.webp({ quality: id === 'card-back' ? 90 : 85 }).toBuffer({ resolveWithObject: true });
  const file = `ui/${id}.webp`;
  write(outDir, file, data, result);
  m.images[id] = { file, width: info.width, height: info.height };
}

/** Builds every assigned image by its id and writes <outDir>/manifest.json fresh from this run; earlier outputs it no longer produces are deleted. */
export async function buildAll(dir: string, mapping: Mapping, outDir: string): Promise<BuildResult> {
  const report = await checkUploads(dir, mapping);
  const result: BuildResult = { written: [], problems: [], removed: [], notices: [] };
  const manifestPath = join(outDir, 'manifest.json');
  const manifest = emptyManifest();
  const before = previousFiles(manifestPath);
  const byId = new Map<string, string[]>();
  for (const a of report.assigned) byId.set(a.id, [...(byId.get(a.id) ?? []), a.file]);
  for (const [id, files] of byId) {
    if (files.length > 1) {
      result.problems.push(`한 id를 여러 파일이 가리켜 건너뜀: ${id} <- ${files.join(', ')}`);
      continue;
    }
    const src = join(dir, files[0]!);
    try {
      if (CARD_IDS.has(id)) await buildCard(src, id, outDir, manifest, result);
      else if (UI_IDS.has(id) && (id.startsWith('frame-') || id === 'hero-frame')) await buildFrame(src, id, outDir, manifest, result);
      else if (id in SHEETS) await buildSheet(src, id, outDir, manifest, result);
      else if (id === 'card-back' || id === 'board') await buildPlain(src, id, outDir, manifest, result);
      else if (UI_IDS.has(id)) result.problems.push(`만드는 법을 모름: ${id}`);
    } catch (e) {
      result.problems.push(`만들지 못함: ${id} (${(e as Error).message})`);
    }
  }
  const now = new Set(result.written);
  for (const [id, file] of before) {
    if (now.has(file) || !/^(cards|ui)\//.test(file) || file.includes('..')) continue;
    rmSync(join(outDir, file), { force: true });
    result.removed.push(id);
  }
  if (result.written.length || result.removed.length) {
    mkdirSync(outDir, { recursive: true });
    writeFileSync(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`);
  }
  return result;
}
