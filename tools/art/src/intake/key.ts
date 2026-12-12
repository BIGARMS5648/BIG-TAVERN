import sharp from 'sharp';

export interface Rect { x: number; y: number; w: number; h: number }

const KEY_NEAR = 60;
const KEY_FAR = 120;
const SPILL = 60;
const SOLID = 128;

/** A magenta-ish region is keyed only if it touches the image edge or holds a core of near-exact key colour. */
const CORE_DISTANCE = 40;
const CORE_MIN_PIXELS = 8;

/**
 * Turns magenta (#FF00FF, with noise and soft edges) into transparency. Never paints: only alpha and despill of edge pixels.
 * Candidate pixels (distance < KEY_FAR) are grouped into connected regions; a region is keyed only when it touches the image
 * edge or contains a core of at least CORE_MIN_PIXELS pixels within CORE_DISTANCE of the key. CORE_DISTANCE 40 sits above the
 * worst noise seen (+-20 per channel gives <= 35) and below real violet/pink art (vivid violet 97, pink light 98, hot pink 65),
 * so enclosed violet or pink parts of a gem stay opaque and unspilled while pure-magenta frame windows still key.
 */
export async function keyMagenta(input: Buffer): Promise<{ png: Buffer; width: number; height: number; alpha: Uint8Array }> {
  const { data, info } = await sharp(input).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const { width, height } = info;
  const n = width * height;
  const dist = new Float32Array(n);
  const candidate = new Uint8Array(n);
  for (let i = 0; i < n; i++) {
    const o = i * 4;
    dist[i] = Math.hypot(255 - data[o]!, data[o + 1]!, 255 - data[o + 2]!);
    candidate[i] = dist[i]! < KEY_FAR ? 1 : 0;
  }
  const labels = new Int32Array(n);
  const found = regions(candidate, width, height, (a) => a === 1, false, labels);
  const core = new Int32Array(found.length);
  for (let i = 0; i < n; i++) if (labels[i] && dist[i]! < CORE_DISTANCE) core[labels[i]! - 1]!++;
  const keyed = found.map((r, k) => r.touchesEdge || core[k]! >= CORE_MIN_PIXELS);

  const alpha = new Uint8Array(n).fill(255);
  for (let i = 0; i < n; i++) {
    if (!labels[i] || !keyed[labels[i]! - 1]) continue;
    const d = dist[i]!;
    const a = d <= KEY_NEAR ? 0 : Math.round(((d - KEY_NEAR) / (KEY_FAR - KEY_NEAR)) * 255);
    alpha[i] = a;
    const o = i * 4;
    data[o + 3] = a;
    if (a < 255) {
      data[o] = Math.min(data[o]!, data[o + 1]! + SPILL);
      data[o + 2] = Math.min(data[o + 2]!, data[o + 1]! + SPILL);
    }
  }
  const png = await sharp(data, { raw: { width, height, channels: 4 } }).png().toBuffer();
  return { png, width, height, alpha };
}

interface Region extends Rect { area: number; touchesEdge: boolean }

/** Connected regions of pixels where `want(alpha)` holds (iterative flood fill); `labelOut` receives each pixel's region number (1-based). */
function regions(alpha: Uint8Array, width: number, height: number, want: (a: number) => boolean, eight: boolean, labelOut?: Int32Array): Region[] {
  const seen = new Uint8Array(width * height);
  const stack = new Int32Array(width * height);
  const out: Region[] = [];
  for (let start = 0; start < alpha.length; start++) {
    if (seen[start] || !want(alpha[start]!)) continue;
    let sp = 0;
    stack[sp++] = start;
    seen[start] = 1;
    const label = out.length + 1;
    let minX = width, minY = height, maxX = 0, maxY = 0, area = 0;
    while (sp > 0) {
      const p = stack[--sp]!;
      const x = p % width;
      const y = (p - x) / width;
      area++;
      if (labelOut) labelOut[p] = label;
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

/** Transparent regions not touching the image edge and at least `minAreaRatio` of the image, largest first; a region whose box holds another window (magenta outside a frame) is dropped. */
export function findWindows(alpha: Uint8Array, width: number, height: number, minAreaRatio = 0.01): Rect[] {
  const found = regions(alpha, width, height, (a) => a < SOLID, false)
    .filter((r) => !r.touchesEdge && r.area >= minAreaRatio * width * height);
  const inside = (o: Region, w: Region) => o !== w && o.x >= w.x && o.y >= w.y && o.x + o.w <= w.x + w.w && o.y + o.h <= w.y + w.h;
  return found
    .filter((w) => !found.some((o) => inside(o, w)))
    .sort((a, b) => b.area - a.area)
    .map(rect);
}

/**
 * Opaque regions of at least 0.2% of the image: rows top to bottom (a row ends where vertical spans stop overlapping), left to right inside a row.
 * Opaque regions touching the image edge (a border painted around a sheet) are dropped and counted in `ignoredEdge`.
 */
export function splitSheet(alpha: Uint8Array, width: number, height: number): { pieces: Rect[]; ignoredEdge: number } {
  const all = regions(alpha, width, height, (a) => a >= SOLID, true).filter((r) => r.area >= 0.002 * width * height);
  const found = all.filter((r) => !r.touchesEdge).sort((a, b) => a.y - b.y);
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
  return { pieces: rows.flatMap((row) => row.sort((a, b) => a.x - b.x)).map(rect), ignoredEdge: all.length - found.length };
}

export const findPieces = (alpha: Uint8Array, width: number, height: number): Rect[] => splitSheet(alpha, width, height).pieces;
