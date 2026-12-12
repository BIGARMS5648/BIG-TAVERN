import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import sharp from 'sharp';
import { PASTE_FILES, UI_IMAGES } from '../files';
import { expectedImages } from '../paste';
import { checkUploads, type Mapping } from './check';
import { findPieces, findWindows, keyMagenta, type Rect } from './key';

export interface BuildResult { written: string[]; problems: string[] }

export interface Manifest {
  cards: Record<string, { file: string }>;
  frames: Record<string, { file: string; width: number; height: number; windows: Rect[] }>;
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

function readManifest(path: string): Manifest {
  const empty: Manifest = { cards: {}, frames: {}, pieces: {} };
  if (!existsSync(path)) return empty;
  return { ...empty, ...(JSON.parse(readFileSync(path, 'utf8')) as Partial<Manifest>) };
}

function write(outDir: string, rel: string, data: Buffer, result: BuildResult): void {
  const path = join(outDir, rel);
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, data);
  result.written.push(rel);
}

async function buildCard(src: string, id: string, outDir: string, m: Manifest, result: BuildResult): Promise<void> {
  const meta = await sharp(src).metadata();
  const w = meta.width!;
  const h = meta.height!;
  let box: Rect;
  let size: [number, number];
  if (SQUARE_IDS.has(id)) {
    const side = Math.min(w, h);
    box = { x: Math.floor((w - side) / 2), y: Math.floor((h - side) / 2), w: side, h: side };
    size = [512, 512];
  } else {
    const cropW = Math.min(w, Math.round((h * 4) / 3));
    const cropH = Math.min(h, Math.round((w * 3) / 4));
    box = { x: Math.floor((w - cropW) / 2), y: Math.floor((h - cropH) / 2), w: cropW, h: cropH };
    size = [640, 480];
  }
  const webp = await sharp(src).extract({ left: box.x, top: box.y, width: box.w, height: box.h }).resize(size[0], size[1]).webp({ quality: 82 }).toBuffer();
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
  const pieces = findPieces(k.alpha, k.width, k.height);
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
  const [width, height, quality] = id === 'card-back' ? [1024, 1536, 90] : [1920, 0, 85];
  const img = sharp(src).resize(width, height || undefined, { fit: id === 'card-back' ? 'cover' : 'inside' });
  const { data, info } = await img.webp({ quality }).toBuffer({ resolveWithObject: true });
  const file = `ui/${id}.webp`;
  write(outDir, file, data, result);
  m.pieces[id] = { file, width: info.width, height: info.height };
}

/** Builds every assigned image by its id; entries merge into <outDir>/manifest.json. */
export async function buildAll(dir: string, mapping: Mapping, outDir: string): Promise<BuildResult> {
  const report = await checkUploads(dir, mapping);
  const result: BuildResult = { written: [], problems: [] };
  const manifestPath = join(outDir, 'manifest.json');
  const manifest = readManifest(manifestPath);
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
      else if (id.startsWith('frame-') || id === 'hero-frame') await buildFrame(src, id, outDir, manifest, result);
      else if (id in SHEETS) await buildSheet(src, id, outDir, manifest, result);
      else if (id === 'card-back' || id === 'board') await buildPlain(src, id, outDir, manifest, result);
      else if (UI_IDS.has(id)) result.problems.push(`만드는 법을 모름: ${id}`);
    } catch (e) {
      result.problems.push(`만들지 못함: ${id} (${(e as Error).message})`);
    }
  }
  if (result.written.length) {
    mkdirSync(outDir, { recursive: true });
    writeFileSync(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`);
  }
  return result;
}
