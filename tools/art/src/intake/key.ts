import sharp from 'sharp';

export interface Rect { x: number; y: number; w: number; h: number }

const KEY_NEAR = 60;
const KEY_FAR = 120;
const SPILL = 60;
const SOLID = 128;

/** Turns magenta (#FF00FF, with noise and soft edges) into transparency. Never paints: only alpha and despill of edge pixels. */
export async function keyMagenta(input: Buffer): Promise<{ png: Buffer; width: number; height: number; alpha: Uint8Array }> {
  const { data, info } = await sharp(input).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const { width, height } = info;
  const alpha = new Uint8Array(width * height);
  for (let i = 0; i < alpha.length; i++) {
    const o = i * 4;
    const r = data[o]!;
    const g = data[o + 1]!;
    const b = data[o + 2]!;
    const d = Math.hypot(255 - r, g, 255 - b);
    const a = d <= KEY_NEAR ? 0 : d >= KEY_FAR ? 255 : Math.round(((d - KEY_NEAR) / (KEY_FAR - KEY_NEAR)) * 255);
    alpha[i] = a;
    data[o + 3] = a;
    if (a < 255) {
      data[o] = Math.min(r, g + SPILL);
      data[o + 2] = Math.min(b, g + SPILL);
    }
  }
  const png = await sharp(data, { raw: { width, height, channels: 4 } }).png().toBuffer();
  return { png, width, height, alpha };
}

interface Region extends Rect { area: number; touchesEdge: boolean }

/** Connected regions of pixels where `want(alpha)` holds (iterative flood fill). */
function regions(alpha: Uint8Array, width: number, height: number, want: (a: number) => boolean, eight: boolean): Region[] {
  const seen = new Uint8Array(width * height);
  const stack = new Int32Array(width * height);
  const out: Region[] = [];
  for (let start = 0; start < alpha.length; start++) {
    if (seen[start] || !want(alpha[start]!)) continue;
    let sp = 0;
    stack[sp++] = start;
    seen[start] = 1;
    let minX = width, minY = height, maxX = 0, maxY = 0, area = 0;
    while (sp > 0) {
      const p = stack[--sp]!;
      const x = p % width;
      const y = (p - x) / width;
      area++;
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          if ((dx === 0 && dy === 0) || (!eight && dx !== 0 && dy !== 0)) continue;
          const nx = x + dx;
          const ny = y + dy;
          if (nx < 0 || ny < 0 || nx >= width || ny >= height) continue;
          const n = ny * width + nx;
          if (seen[n] || !want(alpha[n]!)) continue;
          seen[n] = 1;
          stack[sp++] = n;
        }
      }
    }
    out.push({ x: minX, y: minY, w: maxX - minX + 1, h: maxY - minY + 1, area, touchesEdge: minX === 0 || minY === 0 || maxX === width - 1 || maxY === height - 1 });
  }
  return out;
}

const rect = ({ x, y, w, h }: Region): Rect => ({ x, y, w, h });

/** Transparent regions not touching the image edge and at least `minAreaRatio` of the image, largest first. */
export function findWindows(alpha: Uint8Array, width: number, height: number, minAreaRatio = 0.01): Rect[] {
  return regions(alpha, width, height, (a) => a < SOLID, false)
    .filter((r) => !r.touchesEdge && r.area >= minAreaRatio * width * height)
    .sort((a, b) => b.area - a.area)
    .map(rect);
}

/** Opaque regions of at least 0.2% of the image: rows top to bottom (a row ends where vertical spans stop overlapping), left to right inside a row. */
export function findPieces(alpha: Uint8Array, width: number, height: number): Rect[] {
  const found = regions(alpha, width, height, (a) => a >= SOLID, true)
    .filter((r) => r.area >= 0.002 * width * height)
    .sort((a, b) => a.y - b.y);
  const rows: Region[][] = [];
  let rowEnd = -1;
  for (const r of found) {
    if (rows.length && r.y < rowEnd) {
      rows[rows.length - 1]!.push(r);
      rowEnd = Math.max(rowEnd, r.y + r.h);
    } else {
      rows.push([r]);
      rowEnd = r.y + r.h;
    }
  }
  return rows.flatMap((row) => row.sort((a, b) => a.x - b.x)).map(rect);
}
