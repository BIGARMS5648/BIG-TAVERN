import sharp from 'sharp';
import { beforeAll, describe, expect, it } from 'vitest';
import { findPieces, findWindows, keyMagenta, splitSheet } from '../src/intake/key';

let seed = 7;
const rnd = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 2 ** 32);

/** Builds a raw RGB image from a per-pixel function. */
async function draw(w: number, h: number, px: (x: number, y: number) => [number, number, number]): Promise<Buffer> {
  const raw = Buffer.alloc(w * h * 3);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) raw.set(px(x, y), (y * w + x) * 3);
  return sharp(raw, { raw: { width: w, height: h, channels: 3 } }).png().toBuffer();
}

const clamp = (v: number) => Math.max(0, Math.min(255, Math.round(v)));
/** Magenta with +-20 noise per channel. */
const noisyMagenta = (): [number, number, number] => [clamp(255 - rnd() * 20), clamp(rnd() * 20), clamp(255 - rnd() * 20)];
const DARK: [number, number, number] = [40, 30, 28];

/** Soft edge: magenta fades into dark over 4 px at the rectangle boundary. */
function windowPixel(x: number, y: number, r: { x0: number; y0: number; x1: number; y1: number }): [number, number, number] {
  const inside = Math.min(x - r.x0, r.x1 - 1 - x, y - r.y0, r.y1 - 1 - y);
  if (inside < 0) return DARK;
  const t = Math.min(1, inside / 4);
  const m = noisyMagenta();
  return [clamp(DARK[0] + (m[0] - DARK[0]) * t), clamp(DARK[1] + (m[1] - DARK[1]) * t), clamp(DARK[2] + (m[2] - DARK[2]) * t)];
}

const WIN = { x0: 100, y0: 160, x1: 924, y1: 860 };
let noisyFrame: Buffer;
let edgeFrame: Buffer;
let sheet: Buffer;

beforeAll(async () => {
  noisyFrame = await draw(1024, 1536, (x, y) => windowPixel(x, y, WIN));
  edgeFrame = await draw(1024, 1536, (x, y) => {
    if (y < 30) return noisyMagenta();
    if (x >= 10 && x < 15 && y >= 300 && y < 305) return noisyMagenta();
    return windowPixel(x, y, WIN);
  });
  sheet = await draw(1536, 1024, (x, y) => {
    for (const cx of [250, 600, 950, 1300]) if (Math.hypot(x - cx, y - 500) < 100) return [128, 128, 128];
    return noisyMagenta();
  });
});

describe('keyMagenta and findWindows', () => {
  it('keys noisy magenta and finds the art window', async () => {
    const k = await keyMagenta(noisyFrame);
    const [w] = findWindows(k.alpha, k.width, k.height);
    expect(w).toBeDefined();
    expect(Math.abs(w!.x - 100)).toBeLessThanOrEqual(3);
    expect(Math.abs(w!.w - 824)).toBeLessThanOrEqual(6);
    expect(Math.abs(w!.y - 160)).toBeLessThanOrEqual(3);
    expect(Math.abs(w!.h - 700)).toBeLessThanOrEqual(6);
  });

  it('writes a transparent PNG and despills soft-edge pixels', async () => {
    const k = await keyMagenta(noisyFrame);
    const { data } = await sharp(k.png).raw().toBuffer({ resolveWithObject: true });
    const at = (x: number, y: number) => (y * k.width + x) * 4;
    expect(data[at(500, 500) + 3]).toBe(0);
    expect(data[at(20, 20) + 3]).toBe(255);
    for (let i = 0; i < k.alpha.length; i++) {
      if (k.alpha[i]! < 255) {
        expect(data[i * 4]!).toBeLessThanOrEqual(data[i * 4 + 1]! + 60);
        expect(data[i * 4 + 2]!).toBeLessThanOrEqual(data[i * 4 + 1]! + 60);
      }
    }
  });

  it('ignores magenta touching the image edge and specks', async () => {
    const k = await keyMagenta(edgeFrame);
    const found = findWindows(k.alpha, k.width, k.height);
    expect(found).toHaveLength(1);
    expect(Math.abs(found[0]!.w - 824)).toBeLessThanOrEqual(6);
  });

  it('finds no window in an image without magenta', async () => {
    const k = await keyMagenta(await draw(200, 300, () => DARK));
    expect(findWindows(k.alpha, k.width, k.height)).toEqual([]);
  });
});

describe('findPieces', () => {
  it('splits a sheet into pieces in reading order', async () => {
    const k = await keyMagenta(sheet);
    const pieces = findPieces(k.alpha, k.width, k.height);
    expect(pieces).toHaveLength(4);
    expect(pieces.map((p) => p.x)).toEqual([...pieces.map((p) => p.x)].sort((a, b) => a - b));
    expect(Math.abs(pieces[0]!.w - 200)).toBeLessThanOrEqual(4);
  });

  it('orders rows top to bottom, then left to right', () => {
    const w = 400;
    const h = 400;
    const alpha = new Uint8Array(w * h);
    const box = (x: number, y: number) => { for (let j = y; j < y + 40; j++) for (let i = x; i < x + 40; i++) alpha[j * w + i] = 255; };
    box(300, 20); box(50, 30); box(200, 250); box(40, 260);
    const p = findPieces(alpha, w, h);
    expect(p.map((r) => [r.x, r.y])).toEqual([[50, 30], [300, 20], [40, 260], [200, 250]]);
  });
});

describe('keying keeps violet and pink parts (I5)', () => {
  const VIOLET: [number, number, number] = [170, 40, 230];
  const PINK: [number, number, number] = [240, 90, 220];
  const INK: [number, number, number] = [20, 14, 24];
  /** Violet gem with an ink outline and a pink highlight, on a noisy magenta sheet. */
  const gem = (x: number, y: number): [number, number, number] => {
    const d = Math.hypot(x - 300, y - 300);
    if (d < 70) return Math.hypot(x - 280, y - 280) < 15 ? PINK : VIOLET;
    if (d < 78) return INK;
    return noisyMagenta();
  };

  it('leaves an enclosed violet gem and its pink highlight opaque and unspilled', async () => {
    const k = await keyMagenta(await draw(600, 600, gem));
    const { data } = await sharp(k.png).raw().toBuffer({ resolveWithObject: true });
    const at = (x: number, y: number) => (y * k.width + x) * 4;
    expect([...data.subarray(at(320, 320), at(320, 320) + 4)]).toEqual([...VIOLET, 255]);
    expect([...data.subarray(at(280, 280), at(280, 280) + 4)]).toEqual([...PINK, 255]);
    expect(data[at(10, 10) + 3]).toBe(0);
    expect(findPieces(k.alpha, k.width, k.height)).toHaveLength(1);
  });

  it('still keys a pure magenta window enclosed by a frame', async () => {
    const k = await keyMagenta(noisyFrame);
    expect(k.alpha[500 * k.width + 500]).toBe(0);
  });
});

describe('border around a sheet and nested windows (I6)', () => {
  it('ignores an opaque region touching the edge and reports it', async () => {
    const BORDER: [number, number, number] = [90, 70, 60];
    const img = await draw(1536, 1024, (x, y) => {
      if (x < 12 || y < 12 || x >= 1524 || y >= 1012) return BORDER;
      for (const cx of [250, 600, 950, 1300]) if (Math.hypot(x - cx, y - 500) < 100) return [128, 128, 128];
      return noisyMagenta();
    });
    const k = await keyMagenta(img);
    const s = splitSheet(k.alpha, k.width, k.height);
    expect(s.pieces).toHaveLength(4);
    expect(s.ignoredEdge).toBe(1);
    expect(findPieces(k.alpha, k.width, k.height)).toHaveLength(4);
  });

  it('drops a window that contains another window', async () => {
    const k = await keyMagenta(await draw(1024, 1024, (x, y) => {
      const inner = x >= 400 && x < 600 && y >= 400 && y < 600;
      const outer = x >= 100 && x < 924 && y >= 100 && y < 924;
      const ring = x >= 300 && x < 700 && y >= 300 && y < 700;
      return inner ? noisyMagenta() : ring ? DARK : outer ? noisyMagenta() : DARK;
    }));
    const w = findWindows(k.alpha, k.width, k.height);
    expect(w).toEqual([{ x: 400, y: 400, w: 200, h: 200 }]);
  });
});
