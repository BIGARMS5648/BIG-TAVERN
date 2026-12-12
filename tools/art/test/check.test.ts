import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import sharp from 'sharp';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { checkUploads, proposeDetailed, proposeMapping } from '../src/intake/check';

const A = 'ChatGPT Image 2026년 12월 12일 오후 12_01_00.png';
const B = 'ChatGPT Image 2026년 12월 12일 오후 12_02_00.png';
const C = 'ChatGPT Image 2026년 12월 12일 오후 12_03_00.png';
const S = 'ChatGPT Image 2026년 12월 12일 오후 12_04_00.png';

/** Smooth seeded pattern: low-frequency noise scaled up, so it survives re-encoding. */
async function pattern(seed: number, width: number, height: number): Promise<ReturnType<typeof sharp>> {
  let s = seed;
  const rnd = () => ((s = (s * 1664525 + 1013904223) >>> 0) / 2 ** 32);
  const raw = Buffer.alloc(16 * 12 * 3);
  for (let i = 0; i < raw.length; i++) raw[i] = Math.floor(rnd() * 256);
  const small = await sharp(raw, { raw: { width: 16, height: 12, channels: 3 } }).png().toBuffer();
  return sharp(small).resize(width, height, { kernel: 'cubic' });
}

const dir = mkdtempSync(join(tmpdir(), 'art-check-'));
afterAll(() => rmSync(dir, { recursive: true, force: true }));

beforeAll(async () => {
  await (await pattern(1, 1536, 1024)).png().toFile(join(dir, A));
  const b = await (await pattern(2, 1536, 1024)).png().toBuffer();
  await sharp(b).toFile(join(dir, B));
  writeFileSync(join(dir, C), await sharp(b).jpeg({ quality: 80 }).toBuffer());
  await (await pattern(3, 1024, 1024)).png().toFile(join(dir, S));
  await (await pattern(4, 1536, 1024)).png().toFile(join(dir, 'tok-cog.png'));
  await (await pattern(5, 600, 400)).png().toFile(join(dir, 'tiny.png'));
  writeFileSync(join(dir, 'broken.png'), Buffer.from('not an image at all'));
  writeFileSync(join(dir, 'README.md'), '# uploads');
});

describe('checkUploads', () => {
  it('assigns by mapping and exact name, and reports the rest', async () => {
    const r = await checkUploads(dir, { 'tiny.png': 'mc-auto-toolbox', [S]: 'mc-cog-bomb' });
    expect(r.assigned.map((a) => a.id).sort()).toEqual(['mc-auto-toolbox', 'mc-cog-bomb', 'tok-cog']);
    expect(r.unassigned).toEqual([A, B, C]);
    expect(r.wrongAspect.map((w) => w.id)).toEqual(['mc-cog-bomb']);
    expect(r.tooSmall.map((t) => t.id)).toEqual(['mc-auto-toolbox']);
    expect(r.duplicates).toEqual([[B, C]]);
    expect(r.unreadable).toEqual(['broken.png']);
    expect(r.mappingProblems).toEqual([]);
  });
  it('lists expected images with no file as missing and ignores README.md', async () => {
    const r = await checkUploads(dir, {});
    expect(r.missing).not.toContain('tok-cog');
    expect(r.missing).toContain('mc-cog-bomb');
    expect(r.missing).toContain('board');
    expect(r.unreadable).not.toContain('README.md');
  });
  it('reports nothing for an empty upload folder', async () => {
    const empty = mkdtempSync(join(tmpdir(), 'art-empty-'));
    const r = await checkUploads(empty, {});
    rmSync(empty, { recursive: true });
    expect(r.assigned).toEqual([]);
    expect(r.unassigned).toEqual([]);
    expect(r.missing.length).toBeGreaterThan(60);
  });
});

describe('proposeMapping', () => {
  it('proposes pairs in order, skipping the later duplicate and the wrong-shaped square', async () => {
    const r = await checkUploads(dir, {});
    expect(proposeMapping(r, [{ id: 'p1', aspect: '3:2' }, { id: 'p2', aspect: '3:2' }, { id: 'p3', aspect: '3:2' }]))
      .toEqual({ [A]: 'p1', [B]: 'p2' });
  });
});

describe('mapping problems', () => {
  it('reports an unknown id, a shared id and a missing file', async () => {
    const r = await checkUploads(dir, { [A]: 'not-an-image', [B]: 'tok-cog', 'gone.png': 'board' });
    expect(r.mappingProblems).toHaveLength(3);
    expect(r.mappingProblems.join('\n')).toContain('기대 목록에 없음: ' + A);
    expect(r.mappingProblems.join('\n')).toContain('여러 파일이 가리킴: tok-cog <- ' + B);
    expect(r.mappingProblems.join('\n')).toContain('uploads에 없음: gone.png');
  });
  it('still flags the aspect of a file mapped twice or to a known id', async () => {
    const r = await checkUploads(dir, { [S]: 'board' });
    expect(r.wrongAspect.map((w) => w.id)).toEqual(['board']);
  });
});

describe('proposeMapping without times', () => {
  it('leaves names without a time out of the proposal', async () => {
    const r = await checkUploads(dir, {});
    const p = proposeMapping(r, Array.from({ length: 8 }, (_, i) => ({ id: `q${i}`, aspect: '3:2' as const })));
    expect(Object.keys(p)).toEqual([A, B]);
  });
});

describe('other formats', () => {
  it('assigns and checks real .jpg and .webp files by exact id', async () => {
    const d = mkdtempSync(join(tmpdir(), 'art-fmt-'));
    await (await pattern(7, 1536, 1024)).jpeg().toFile(join(d, 'board.jpg'));
    await (await pattern(8, 1024, 1536)).webp().toFile(join(d, 'card-back.webp'));
    await (await pattern(9, 1024, 1024)).webp().toFile(join(d, 'frame-minion.webp'));
    const r = await checkUploads(d, {});
    rmSync(d, { recursive: true });
    expect(r.assigned.map((a) => a.id).sort()).toEqual(['board', 'card-back', 'frame-minion']);
    expect(r.wrongAspect.map((w) => w.id)).toEqual(['frame-minion']);
    expect(r.unreadable).toEqual([]);
  });
});

/** A layout (dark frame, bright window, ruled lines) with an optional small detail that differs. */
async function layout(detail: boolean, w = 1024, h = 1536): Promise<Buffer> {
  const raw = Buffer.alloc(w * h * 3);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const inWin = x > w * 0.12 && x < w * 0.88 && y > h * 0.1 && y < h * 0.55;
      let v = inWin ? 200 : Math.round(90 + 50 * Math.sin(y / 40));
      if (detail && x > w * 0.5 && x < w * 0.75 && y > h * 0.62 && y < h * 0.82) v = 235;
      raw.fill(v, (y * w + x) * 3, (y * w + x) * 3 + 3);
    }
  }
  return sharp(raw, { raw: { width: w, height: h, channels: 3 } }).png().toBuffer();
}

describe('similar frames are not duplicates (I2)', () => {
  it('reports a same-layout pair as similar, a re-encode as duplicate', async () => {
    const d = mkdtempSync(join(tmpdir(), 'art-sim-'));
    const base = await layout(false);
    writeFileSync(join(d, 'ChatGPT Image 2026년 12월 12일 오후 01_01_00.png'), base);
    writeFileSync(join(d, 'ChatGPT Image 2026년 12월 12일 오후 01_02_00.png'), await layout(true));
    writeFileSync(join(d, 'ChatGPT Image 2026년 12월 12일 오후 01_03_00.png'), await sharp(base).jpeg({ quality: 80 }).toBuffer());
    const r = await checkUploads(d, {});
    rmSync(d, { recursive: true });
    const n = (m: number) => `ChatGPT Image 2026년 12월 12일 오후 01_0${m}_00.png`;
    expect(r.duplicates).toEqual([[n(1), n(3)]]);
    expect(r.similar).toEqual([[n(1), n(2)], [n(2), n(3)]]);
    const p = proposeMapping(r, [{ id: 'a', aspect: '2:3' }, { id: 'b', aspect: '2:3' }]);
    expect(p).toEqual({ [n(1)]: 'a', [n(2)]: 'b' });
  });
});

describe('re-uploaded copy of an assigned image (I3)', () => {
  it('drops the unassigned copy even when it sorts first', async () => {
    const d = mkdtempSync(join(tmpdir(), 'art-redo-'));
    const orig = 'ChatGPT Image 2026년 12월 12일 오후 01_05_00.png';
    const copy = 'ChatGPT Image 2026년 12월 12일 오후 01_05_00 (1).png';
    const next = 'ChatGPT Image 2026년 12월 12일 오후 01_06_00.png';
    const base = await layout(false, 1536, 1024);
    writeFileSync(join(d, orig), base);
    writeFileSync(join(d, copy), base);
    writeFileSync(join(d, next), await (await pattern(11, 1536, 1024)).png().toBuffer());
    const r = await checkUploads(d, { [orig]: 'mc-cog-bomb' });
    rmSync(d, { recursive: true });
    expect(r.duplicates).toHaveLength(1);
    expect(proposeMapping(r, [{ id: 'mc-cog-bomb', aspect: '3:2' }, { id: 'x1', aspect: '3:2' }, { id: 'x2', aspect: '3:2' }]))
      .toEqual({ [next]: 'x1' });
  });
});

describe('subfolders (I1)', () => {
  it('reads uploads recursively and names files by their relative path', async () => {
    const d = mkdtempSync(join(tmpdir(), 'art-nest-'));
    mkdirSync(join(d, 'batch1', 'deep'), { recursive: true });
    const f = 'batch1/ChatGPT Image 2026년 12월 12일 오후 02_01_00.png';
    const g = 'batch1/deep/ChatGPT Image 2026년 12월 12일 오전 11_01_00.png';
    await (await pattern(21, 1536, 1024)).png().toFile(join(d, f));
    await (await pattern(22, 1536, 1024)).png().toFile(join(d, g));
    await (await pattern(23, 1536, 1024)).png().toFile(join(d, 'batch1', 'board.png'));
    writeFileSync(join(d, 'batch1', 'README.md'), 'x');
    const r = await checkUploads(d, { [g]: 'mc-cog-bomb' });
    rmSync(d, { recursive: true });
    expect(r.assigned.map((a) => a.file).sort()).toEqual([g, 'batch1/board.png'].sort());
    expect(r.unassigned).toEqual([f]);
    expect(r.mappingProblems).toEqual([]);
    expect(proposeMapping(r, [{ id: 'q', aspect: '3:2' }])).toEqual({ [f]: 'q' });
  });
});

describe('shape filter in proposals (M-o)', () => {
  it('skips uploads whose aspect no expected image of the file has, and lists them', async () => {
    const d = mkdtempSync(join(tmpdir(), 'art-shape-'));
    const t = (m: number) => `ChatGPT Image 2026년 12월 12일 오후 03_0${m}_00.png`;
    await (await pattern(31, 1024, 1536)).png().toFile(join(d, t(1)));
    await (await pattern(32, 1536, 1024)).png().toFile(join(d, t(2)));
    await (await pattern(33, 1024, 1024)).png().toFile(join(d, t(3)));
    const r = await checkUploads(d, {});
    rmSync(d, { recursive: true });
    const out = proposeDetailed(r, [{ id: 'c1', aspect: '3:2' }, { id: 'h1', aspect: '1:1' }]);
    expect(out.mapping).toEqual({ [t(2)]: 'c1', [t(3)]: 'h1' });
    expect(out.skippedShape).toEqual([t(1)]);
  });
});
