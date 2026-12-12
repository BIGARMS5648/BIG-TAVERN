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
    expect(await sharp(join(out, 'cards/mc-wandering-inventor.webp')).metadata()).toMatchObject({ width: 640, height: 480, format: 'webp' });
    expect(await sharp(join(out, 'cards/hero-machine.webp')).metadata()).toMatchObject({ width: 512, height: 512, format: 'webp' });
    expect(await sharp(join(out, 'ui/card-back.webp')).metadata()).toMatchObject({ width: 1024, height: 1536, format: 'webp' });
    expect(await sharp(join(out, 'ui/board.webp')).metadata()).toMatchObject({ width: 1920, height: 1280, format: 'webp' });
    const frame = await sharp(join(out, 'ui/frame-minion.png')).metadata();
    expect(frame).toMatchObject({ width: 1024, height: 1536, format: 'png', hasAlpha: true });
    const m = JSON.parse(readFileSync(join(out, 'manifest.json'), 'utf8'));
    expect(m.cards['mc-wandering-inventor']).toEqual({ file: 'cards/mc-wandering-inventor.webp' });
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

  it('merges into an existing manifest across runs and writes nothing without uploads', async () => {
    const out = dir('out-merge');
    const empty = dir('uploads-empty');
    expect((await buildAll(empty, {}, out)).written).toEqual([]);
    expect(existsSync(join(out, 'manifest.json'))).toBe(false);
    const d1 = dir('uploads-m1');
    writeFileSync(join(d1, CARD), await gradient(1536, 1024));
    await buildAll(d1, { [CARD]: 'mc-wandering-inventor' }, out);
    const d2 = dir('uploads-m2');
    writeFileSync(join(d2, HERO), await gradient(1024, 1024));
    await buildAll(d2, { [HERO]: 'hero-machine' }, out);
    const m = JSON.parse(readFileSync(join(out, 'manifest.json'), 'utf8'));
    expect(Object.keys(m.cards).sort()).toEqual(['hero-machine', 'mc-wandering-inventor']);
  });
});
