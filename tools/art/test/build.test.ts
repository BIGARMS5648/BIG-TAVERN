import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import sharp from 'sharp';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildAll } from '../src/intake/build';

const root = mkdtempSync(join(tmpdir(), 'art-build-'));
afterAll(() => rmSync(root, { recursive: true, force: true }));

const CARD = 'ChatGPT Image 2026년 12월 12일 오후 03_12_45.png';
const HERO = 'ChatGPT Image 2026년 12월 12일 오후 03_13_10.png';
const FRAME = 'ChatGPT Image 2026년 12월 12일 오후 03_14_00.png';
const BAD_FRAME = 'ChatGPT Image 2026년 12월 12일 오후 03_15_00.png';
const SHEET = 'ChatGPT Image 2026년 12월 12일 오후 03_16_00.png';
const BACK = 'ChatGPT Image 2026년 12월 12일 오후 03_17_00.png';
const BOARD = 'ChatGPT Image 2026년 12월 12일 오후 03_18_00.png';

async function paint(w: number, h: number, px: (x: number, y: number) => [number, number, number]): Promise<Buffer> {
  const raw = Buffer.alloc(w * h * 3);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) raw.set(px(x, y), (y * w + x) * 3);
  return sharp(raw, { raw: { width: w, height: h, channels: 3 } }).png().toBuffer();
}
const gradient = (w: number, h: number) => paint(w, h, (x, y) => [(x * 255) / w, (y * 255) / h, 90]);
const MAG: [number, number, number] = [250, 8, 246];

function dir(name: string): string {
  const d = join(root, name);
  mkdirSync(d, { recursive: true });
  return d;
}

describe('buildAll', () => {
  const uploads = dir('uploads');
  const mapping = {
    [CARD]: 'mc-wandering-inventor',
    [HERO]: 'hero-machine',
    [FRAME]: 'frame-minion',
    [BAD_FRAME]: 'frame-spell',
    [SHEET]: 'sheet-gems',
    [BACK]: 'card-back',
    [BOARD]: 'board',
  };
  beforeAll(async () => {
    writeFileSync(join(uploads, CARD), await gradient(1536, 1024));
    writeFileSync(join(uploads, HERO), await gradient(1024, 1024));
    writeFileSync(join(uploads, FRAME), await paint(1024, 1536, (x, y) => (x >= 100 && x < 924 && y >= 160 && y < 860 ? MAG : [40, 30, 28])));
    writeFileSync(join(uploads, BAD_FRAME), await paint(1024, 1536, () => [40, 30, 28]));
    writeFileSync(join(uploads, SHEET), await paint(1536, 1024, (x, y) => ([300, 700, 1100].some((cx) => Math.hypot(x - cx, y - 500) < 100) ? [128, 128, 128] : MAG)));
    writeFileSync(join(uploads, BACK), await gradient(1024, 1536));
    writeFileSync(join(uploads, BOARD), await gradient(3000, 2000));
  });

  it('builds cards, frames and sheets and merges the manifest', async () => {
    const out = dir('out-all');
    const r = await buildAll(uploads, mapping, out);
    expect(r.problems.sort()).toEqual(['조각 수가 맞지 않음: sheet-gems (3/4)', '창을 찾지 못함: frame-spell']);
    expect(await sharp(join(out, 'cards/mc-wandering-inventor.webp')).metadata()).toMatchObject({ width: 720, height: 480, format: 'webp' });
    expect(await sharp(join(out, 'cards/hero-machine.webp')).metadata()).toMatchObject({ width: 512, height: 512, format: 'webp' });
    expect(await sharp(join(out, 'ui/card-back.webp')).metadata()).toMatchObject({ width: 1024, height: 1536, format: 'webp' });
    expect(await sharp(join(out, 'ui/board.webp')).metadata()).toMatchObject({ width: 1920, height: 1280, format: 'webp' });
    const frame = await sharp(join(out, 'ui/frame-minion.png')).metadata();
    expect(frame).toMatchObject({ width: 1024, height: 1536, format: 'png', hasAlpha: true });
    const m = JSON.parse(readFileSync(join(out, 'manifest.json'), 'utf8'));
    expect(m.cards['mc-wandering-inventor']).toEqual({ file: 'cards/mc-wandering-inventor.webp' });
    expect(m.images).toEqual({
      'card-back': { file: 'ui/card-back.webp', width: 1024, height: 1536 },
      board: { file: 'ui/board.webp', width: 1920, height: 1280 },
    });
    expect(m.pieces['card-back']).toBeUndefined();
    expect(m.frames['frame-minion']).toMatchObject({ file: 'ui/frame-minion.png', width: 1024, height: 1536 });
    expect(m.frames['frame-minion'].windows[0]).toEqual({ x: 100, y: 160, w: 824, h: 700 });
    expect(existsSync(join(out, 'ui/frame-spell.png'))).toBe(false);
    expect(existsSync(join(out, 'ui/gem-common.png'))).toBe(false);
  });

  it('splits a sheet with the right piece count into named pngs with padding', async () => {
    const out = dir('out-sheet');
    const d = dir('uploads-sheet');
    writeFileSync(join(d, SHEET), await paint(1536, 1024, (x, y) => ([200, 500, 800, 1100].some((cx) => Math.hypot(x - cx, y - 500) < 100) ? [128, 128, 128] : MAG)));
    const r = await buildAll(d, { [SHEET]: 'sheet-gems' }, out);
    expect(r.problems).toEqual([]);
    for (const n of ['gem-common', 'gem-rare', 'gem-epic', 'gem-legendary']) expect(existsSync(join(out, `ui/${n}.png`))).toBe(true);
    const m = JSON.parse(readFileSync(join(out, 'manifest.json'), 'utf8'));
    expect(m.pieces['gem-common']).toEqual({ file: 'ui/gem-common.png', width: 207, height: 207 });
  });

  it('writes nothing without uploads, and every run rebuilds the manifest from its own results', async () => {
    const out = dir('out-merge');
    const empty = dir('uploads-empty');
    expect((await buildAll(empty, {}, out)).written).toEqual([]);
    expect(existsSync(join(out, 'manifest.json'))).toBe(false);
    const d = dir('uploads-m1');
    writeFileSync(join(d, CARD), await gradient(1536, 1024));
    writeFileSync(join(d, HERO), await gradient(1024, 1024));
    await buildAll(d, { [CARD]: 'mc-wandering-inventor', [HERO]: 'hero-machine' }, out);
    const m = JSON.parse(readFileSync(join(out, 'manifest.json'), 'utf8'));
    expect(Object.keys(m.cards).sort()).toEqual(['hero-machine', 'mc-wandering-inventor']);
  });

  it('removes results of a corrected mapping but never files the manifest did not list (I4)', async () => {
    const out = dir('out-stale');
    const d = dir('uploads-stale');
    writeFileSync(join(d, CARD), await gradient(1536, 1024));
    mkdirSync(join(out, 'game-extra'), { recursive: true });
    writeFileSync(join(out, 'frame-layout.json'), '{}');
    await buildAll(d, { [CARD]: 'mc-cog-bomb' }, out);
    expect(existsSync(join(out, 'cards/mc-cog-bomb.webp'))).toBe(true);
    const r = await buildAll(d, { [CARD]: 'mc-little-boiler' }, out);
    expect(r.removed).toEqual(['mc-cog-bomb']);
    expect(existsSync(join(out, 'cards/mc-cog-bomb.webp'))).toBe(false);
    expect(existsSync(join(out, 'cards/mc-little-boiler.webp'))).toBe(true);
    expect(existsSync(join(out, 'frame-layout.json'))).toBe(true);
    const m = JSON.parse(readFileSync(join(out, 'manifest.json'), 'utf8'));
    expect(Object.keys(m.cards)).toEqual(['mc-little-boiler']);
  });

  it('does not enlarge a board smaller than 1920 wide (M-b)', async () => {
    const out = dir('out-board');
    const d = dir('uploads-board');
    writeFileSync(join(d, BOARD), await gradient(1536, 1024));
    await buildAll(d, { [BOARD]: 'board' }, out);
    expect(await sharp(join(out, 'ui/board.webp')).metadata()).toMatchObject({ width: 1536, height: 1024 });
  });

  it('builds only ids from the UI table as frames (M-c)', async () => {
    const out = dir('out-typo');
    const d = dir('uploads-typo');
    writeFileSync(join(d, FRAME), await paint(1024, 1536, (x, y) => (x >= 100 && x < 924 && y >= 160 && y < 860 ? MAG : [40, 30, 28])));
    const r = await buildAll(d, { [FRAME]: 'frame-minon' }, out);
    expect(r.written).toEqual([]);
    expect(existsSync(join(out, 'ui/frame-minon.png'))).toBe(false);
  });

  it('builds files in a subfolder and reports a sheet border (I1, I6)', async () => {
    const out = dir('out-nested');
    const d = dir('uploads-nested');
    mkdirSync(join(d, 'folder'), { recursive: true });
    const f = `folder/${SHEET}`;
    writeFileSync(join(d, f), await paint(1536, 1024, (x, y) => {
      if (x < 12 || y < 12 || x >= 1524 || y >= 1012) return [90, 70, 60];
      return [200, 500, 800, 1100].some((cx) => Math.hypot(x - cx, y - 500) < 100) ? [128, 128, 128] : MAG;
    }));
    const r = await buildAll(d, { [f]: 'sheet-gems' }, out);
    expect(r.problems).toEqual([]);
    expect(r.notices).toEqual(['테두리 무시: sheet-gems']);
    expect(existsSync(join(out, 'ui/gem-epic.png'))).toBe(true);
  });
});
