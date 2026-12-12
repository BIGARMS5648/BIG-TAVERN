import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { buildUnit } from '../src/build.js';
import { createIO } from '../src/io.js';
import { bindPoseBounds } from '../src/normalise.js';
import { DEFAULT_LIMITS } from '../src/config.js';
import { validateManifest } from '../src/manifest.js';
import type { UnitEntry } from '../src/manifest.js';

const FIX = new URL('./fixtures/', import.meta.url).pathname;
let root: string;

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'assets-test-'));
  mkdirSync(join(root, 'assets/source'), { recursive: true });
  copyFileSync(`${FIX}sample.glb`, join(root, 'assets/source/sample.glb'));
  copyFileSync(`${FIX}big.glb`, join(root, 'assets/source/big.glb'));
});
afterEach(() => rmSync(root, { recursive: true, force: true }));

function entry(over: Partial<UnitEntry> = {}): UnitEntry {
  return {
    id: 'sample',
    kind: 'unit',
    title: 'Sample',
    source: { url: 'https://example.org/sample', author: 'Test', licence: 'CC0-1.0', licenceQuote: 'CC0', retrieved: '2026-12-12' },
    file: 'assets/source/sample.glb',
    heightClass: 'normal',
    hide: ['display_base'],
    clips: { idle: 'Run', move: 'Run', attack: { take: 'Take 001', start: 0.5, end: 2.5 }, death: 'Take 001' },
    usedBy: [],
    ...over,
  };
}

async function readOut(id: string) {
  return (await createIO()).read(join(root, 'assets/units', `${id}.glb`));
}

describe('buildUnit', () => {
  it('builds the sample: hidden base gone, clips renamed, unit root, textures WebP 1024 x 256', async () => {
    const e = entry();
    expect(() => validateManifest({ version: 1, assets: [e] })).not.toThrow();
    const r = await buildUnit(e, { root });
    expect(existsSync(join(root, 'assets/units/sample.glb'))).toBe(true);
    const doc = await readOut('sample');
    const names = doc.getRoot().listNodes().map((n) => n.getName());
    expect(names).toContain('unit');
    expect(names).not.toContain('display_base');
    expect(doc.getRoot().listAnimations().map((a) => a.getName()).sort()).toEqual(['attack', 'death', 'idle', 'move']);
    expect(r.textures).toEqual([{ w: 1024, h: 256, mime: 'image/webp' }]);
    expect(r.clips.map((c) => c.name)).toEqual(['attack', 'death', 'idle', 'move']);
    expect(r.clips.find((c) => c.name === 'attack')?.duration).toBeCloseTo(2, 5);
    expect(r.tris).toBe(12);
    expect(r.bytes).toBe(readFileSync(join(root, 'assets/units/sample.glb')).length);
    expect(r.sourceSha256).toMatch(/^[0-9a-f]{64}$/);
    expect(r.steps.length).toBeGreaterThanOrEqual(7);
    expect(doc.getRoot().listExtensionsUsed().map((x) => x.extensionName)).toEqual(
      expect.arrayContaining(['EXT_meshopt_compression', 'EXT_texture_webp']),
    );
  });

  it('keeps the skin and stays normalised after compression', async () => {
    await buildUnit(entry(), { root });
    const doc = await readOut('sample');
    expect(doc.getRoot().listSkins()).toHaveLength(1);
    const prim = doc.getRoot().listMeshes()[0]!.listPrimitives()[0]!;
    expect(prim.getAttribute('JOINTS_0')).not.toBeNull();
    const b = bindPoseBounds(doc);
    expect(b.min[1]).toBeCloseTo(0, 2);
    expect(b.max[1]).toBeCloseTo(1.15, 2);
  });

  it('applies lockRoot to the listed clips', async () => {
    await buildUnit(entry({ lockRoot: ['death'] }), { root });
    const doc = await readOut('sample');
    const death = doc.getRoot().listAnimations().find((a) => a.getName() === 'death')!;
    const ch = death.listChannels().find((c) => c.getTargetPath() === 'translation')!;
    const out = ch.getSampler()!.getOutput()!;
    const first = out.getElement(0, [0, 0, 0]);
    for (let k = 1; k < out.getCount(); k++) {
      const v = out.getElement(k, [0, 0, 0]);
      expect(v[0]).toBeCloseTo(first[0]!, 4);
      expect(v[2]).toBeCloseTo(first[2]!, 4);
    }
  });

  it('simplifies a 20k-triangle model under the 15k budget', async () => {
    const r = await buildUnit(entry({ id: 'big', file: 'assets/source/big.glb' }), { root });
    expect(r.tris).toBeLessThanOrEqual(15000);
    expect(r.steps.join('\n')).toMatch(/simplify: .*ratio/);
  });

  it('is deterministic: same source and entry give byte-identical output and report', async () => {
    await buildUnit(entry(), { root });
    const a = readFileSync(join(root, 'assets/units/sample.glb'));
    const ra = readFileSync(join(root, 'assets/build-report.json'), 'utf8');
    rmSync(join(root, 'assets/units'), { recursive: true });
    await buildUnit(entry(), { root });
    const b = readFileSync(join(root, 'assets/units/sample.glb'));
    expect(Buffer.compare(a, b)).toBe(0);
    expect(readFileSync(join(root, 'assets/build-report.json'), 'utf8')).toBe(ra);
  });

  it('keeps one report entry per id with sorted keys', async () => {
    await buildUnit(entry({ id: 'zeta' }), { root });
    await buildUnit(entry({ id: 'alpha' }), { root });
    const text = readFileSync(join(root, 'assets/build-report.json'), 'utf8');
    const json = JSON.parse(text) as Record<string, Record<string, unknown>>;
    expect(Object.keys(json)).toEqual(['alpha', 'zeta']);
    expect(Object.keys(json.alpha!)).toEqual(['bytes', 'clips', 'sourceSha256', 'steps', 'textures', 'tris']);
    expect(text.endsWith('\n')).toBe(true);
  });

  it('fails with one error naming every breach and writes nothing', async () => {
    const limits = { ...DEFAULT_LIMITS, maxBytes: 100 };
    await expect(buildUnit(entry(), { root, limits })).rejects.toThrow(/sample[\s\S]*bytes exceed the limit of 100/);
    expect(existsSync(join(root, 'assets/units/sample.glb'))).toBe(false);
    expect(existsSync(join(root, 'assets/build-report.json'))).toBe(false);
  });

  it('names several breaches at once: bytes and a missing required clip', async () => {
    // Triangle and texture breaches cannot happen in a build: the simplifier always reaches the
    // triangle budget and every texture is resized to the size limit first (checkBudget's own
    // tests cover those messages). A clip of zero length cannot be built either, so this combines
    // a byte breach with a missing required clip.
    const limits = { ...DEFAULT_LIMITS, maxBytes: 100 };
    const e = entry({ clips: { idle: 'Run', move: 'Run', attack: 'Take 001' } });
    const err = await buildUnit(e, { root, limits }).catch((x: Error) => x);
    expect((err as Error).message).toMatch(/bytes exceed/);
    expect((err as Error).message).toMatch(/required clip "death" is missing/);
  });

  it('fails clearly when the source file is missing', async () => {
    await expect(buildUnit(entry({ file: 'assets/source/none.glb' }), { root })).rejects.toThrow(/none\.glb/);
  });

  it('records the simplify ratio only when it simplified', async () => {
    const r = await buildUnit(entry(), { root });
    expect(r.steps.join('\n')).toMatch(/simplify: within budget/);
  });
});
