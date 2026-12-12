import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { buildUnit } from '../src/build.js';
import { createIO } from '../src/io.js';
import { bindPoseBounds, posedBounds } from '../src/normalise.js';
import type { Bounds } from '../src/normalise.js';
import { DEFAULT_LIMITS } from '../src/config.js';
import { validateManifest } from '../src/manifest.js';
import type { ClipLibraryEntry, UnitEntry } from '../src/manifest.js';
import { createLibraryCache } from '../src/library.js';
import { NodeIO } from '@gltf-transform/core';
import { randomBytes } from 'node:crypto';
import sharp from 'sharp';

const FIX = new URL('./fixtures/', import.meta.url).pathname;
let root: string;

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'assets-test-'));
  mkdirSync(join(root, 'assets/source'), { recursive: true });
  copyFileSync(`${FIX}sample.glb`, join(root, 'assets/source/sample.glb'));
  copyFileSync(`${FIX}big.glb`, join(root, 'assets/source/big.glb'));
  copyFileSync(`${FIX}library.glb`, join(root, 'assets/source/library.glb'));
  copyFileSync(`${FIX}humanoid.glb`, join(root, 'assets/source/humanoid.glb'));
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

const LIBRARY: ClipLibraryEntry = {
  id: 'lib',
  kind: 'clipLibrary',
  title: 'Test library',
  source: { url: 'https://example.org/lib', author: 'Test', licence: 'CC0-1.0', licenceQuote: 'CC0', retrieved: '2026-12-12' },
  file: 'assets/source/library.glb',
  rig: { family: 'rigify' },
};

function retargetEntry(over: Partial<UnitEntry> = {}): UnitEntry {
  const rt = (seq: string[], mirror?: boolean) => ({ retarget: { lib: 'lib', seq, ...(mirror ? { mirror } : {}) } });
  return entry({
    id: 'humanoid',
    file: 'assets/source/humanoid.glb',
    hide: [],
    clips: { idle: rt(['Raise']), move: rt(['Swing']), attack: rt(['Raise'], true), death: rt(['Fall']), hit: 'Take 001' },
    rig: { family: 'humanik', attach: { Gear_joint_22: 'upperChest' } },
    lockRoot: ['death'],
    ...over,
  });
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

  it('fits the byte budget by stepping textures down, and lists the steps in the report', async () => {
    // The sample with its texture replaced by 1024 x 1024 noise (incompressible), a normal map of other noise and an occlusion map.
    const io = new NodeIO();
    const doc = await io.read(join(root, 'assets/source/sample.glb'));
    const noise = async () => new Uint8Array(await sharp(randomBytes(1024 * 1024 * 3), { raw: { width: 1024, height: 1024, channels: 3 } }).png().toBuffer());
    const mat = doc.getRoot().listMaterials().find((m) => m.getName() === 'body_mat')!;
    mat.getBaseColorTexture()!.setImage(await noise());
    mat.setNormalTexture(doc.createTexture('n').setImage(await noise()).setMimeType('image/png'));
    mat.setOcclusionTexture(doc.createTexture('ao').setImage(await noise()).setMimeType('image/png'));
    await io.write(join(root, 'assets/source/noisy.glb'), doc);
    const e = entry({ id: 'noisy', file: 'assets/source/noisy.glb' });
    const big = await buildUnit(e, { root });
    const limits = { ...DEFAULT_LIMITS, maxBytes: Math.round(big.bytes * 0.6) };
    const r = await buildUnit(e, { root, limits });
    expect(r.bytes).toBeLessThanOrEqual(limits.maxBytes);
    expect(r.steps.join('\n')).toMatch(/texture slots: dropped .*1 occlusion/);
    expect(r.steps.filter((s) => s.startsWith('fit bytes:')).length).toBeGreaterThanOrEqual(1);
    expect(r.textures).toHaveLength(2);
    expect(r.bytes).toBe(readFileSync(join(root, 'assets/units/noisy.glb')).length);
    const tight = { ...DEFAULT_LIMITS, maxBytes: 1000 };
    await expect(buildUnit(e, { root, limits: tight })).rejects.toThrow(/\d+ bytes exceed the limit of 1000/);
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

  it('builds retarget clips from a clip library next to the model\'s own takes', async () => {
    const e = retargetEntry();
    expect(() => validateManifest({ version: 1, assets: [LIBRARY, e] })).not.toThrow();
    const r = await buildUnit(e, { root, libraries: createLibraryCache(root, [LIBRARY]) });
    expect(r.clips.map((c) => c.name)).toEqual(['attack', 'death', 'hit', 'idle', 'move']);
    expect(r.clips.find((c) => c.name === 'idle')?.duration).toBeCloseTo(1, 5);
    expect(r.clips.find((c) => c.name === 'hit')?.duration).toBeCloseTo(1, 5);
    expect(r.steps.join('\n')).toMatch(/retarget: 4 clip\(s\)/);
    expect(r.steps.join('\n')).toMatch(/lockRoot: pinned X\/Z of root joint "Character1_Hips_01"/);
    const doc = await readOut('humanoid');
    expect(doc.getRoot().listAnimations().map((a) => a.getName()).sort()).toEqual(['attack', 'death', 'hit', 'idle', 'move']);
    expect(doc.getRoot().listNodes().find((n) => n.getName() === 'Gear_joint_22')?.getParentNode()?.getName()).toBe('Character1_Spine2_021');
    const b = posedBounds(doc, 'idle', 0);
    expect(b.max[1] - b.min[1]).toBeCloseTo(1.15, 2);
    expect(b.min[1]).toBeCloseTo(0, 3);
    expect(r.steps.join('\n')).toMatch(/from the idle pose/);
  });

  it('builds retarget output byte-identically twice', async () => {
    await buildUnit(retargetEntry(), { root, libraries: createLibraryCache(root, [LIBRARY]) });
    const a = readFileSync(join(root, 'assets/units/humanoid.glb'));
    rmSync(join(root, 'assets/units'), { recursive: true });
    await buildUnit(retargetEntry(), { root, libraries: createLibraryCache(root, [LIBRARY]) });
    expect(Buffer.compare(a, readFileSync(join(root, 'assets/units/humanoid.glb')))).toBe(0);
  });

  it('fails clearly when retarget clips have no libraries to read', async () => {
    await expect(buildUnit(retargetEntry(), { root })).rejects.toThrow(/humanoid.*clip libraries/s);
    await expect(buildUnit(retargetEntry(), { root, libraries: createLibraryCache(root, []) })).rejects.toThrow(/"lib"/);
  });

  it('fails clearly when the source file is missing', async () => {
    await expect(buildUnit(entry({ file: 'assets/source/none.glb' }), { root })).rejects.toThrow(/none\.glb/);
  });

  it('records the simplify ratio only when it simplified', async () => {
    const r = await buildUnit(entry(), { root });
    expect(r.steps.join('\n')).toMatch(/simplify: within budget/);
  });
});

describe('buildUnit: code-made clips', () => {
  const synthEntry = (over: Partial<UnitEntry> = {}): UnitEntry =>
    entry({
      clips: { idle: 'Run', move: 'Run', attack: { synth: { kind: 'attack', lunge: { pitchDeg: 14, t: 0.34 } } }, death: { synth: { kind: 'death', flip: true, liftFrac: 0.4 } } },
      ...over,
    });

  it('builds attack and death in code, marks them in the report and names them in the steps', async () => {
    const e = synthEntry();
    expect(() => validateManifest({ version: 1, assets: [e] })).not.toThrow();
    const r = await buildUnit(e, { root });
    expect(r.clips).toEqual([
      { name: 'attack', duration: 0.7, synth: true },
      { name: 'death', duration: 0.9, synth: true },
      { name: 'idle', duration: expect.any(Number) as number },
      { name: 'move', duration: expect.any(Number) as number },
    ]);
    const stepText = r.steps.find((x) => x.startsWith('synth:'))!;
    expect(stepText).toMatch(/code-made/);
    expect(stepText).toMatch(/attack/);
    expect(stepText).toMatch(/death/);
    const stepOrder = r.steps.map((x) => x.split(':')[0]);
    expect(stepOrder.indexOf('synth')).toBeGreaterThan(stepOrder.indexOf('normalise'));
    expect(stepOrder.indexOf('synth')).toBeLessThan(stepOrder.indexOf('simplify'));
    const report = JSON.parse(readFileSync(join(root, 'assets/build-report.json'), 'utf8')) as Record<string, { clips: { name: string; synth?: boolean }[] }>;
    expect(report.sample!.clips.filter((c) => c.synth).map((c) => c.name)).toEqual(['attack', 'death']);
  });

  it('writes the motion node above unit, moved by the synthesized clips only; their bones hold still', async () => {
    await buildUnit(synthEntry(), { root });
    const doc = await readOut('sample');
    const motion = doc.getRoot().listNodes().find((n) => n.getName() === 'motion')!;
    expect(motion.getParentNode()).toBeNull();
    expect(motion.listChildren().map((n) => n.getName())).toEqual(['unit']);
    const joints = new Set(doc.getRoot().listSkins().flatMap((s) => s.listJoints()));
    for (const name of ['attack', 'death']) {
      const a = doc.getRoot().listAnimations().find((x) => x.getName() === name)!;
      expect(a.listChannels().filter((c) => c.getTargetNode() === motion).map((c) => c.getTargetPath()).sort()).toEqual(['rotation', 'translation']);
      // every other channel holds a joint at one value (the idle pose): two keys, the same value
      for (const c of a.listChannels().filter((ch) => ch.getTargetNode() !== motion)) {
        expect(joints.has(c.getTargetNode()!)).toBe(true);
        const out = c.getSampler()!.getOutput()!;
        expect(out.getCount()).toBe(2);
        const size = out.getElementSize();
        expect(out.getElement(1, new Array<number>(size).fill(0))).toEqual(out.getElement(0, new Array<number>(size).fill(0)));
      }
    }
    const idle = doc.getRoot().listAnimations().find((x) => x.getName() === 'idle')!;
    expect(idle.listChannels().some((c) => c.getTargetNode() === motion)).toBe(false);
  });

  it('lockDrift leaves a code-made death alone (its bones only hold the idle pose)', async () => {
    const r = await buildUnit(synthEntry({ lockDrift: ['death'] }), { root });
    expect(r.steps.find((x) => x.startsWith('lockDrift:'))).toMatch(/nothing to pin/);
  });

  it('adds no motion node and no synth marks to a unit without code-made clips', async () => {
    const r = await buildUnit(entry(), { root });
    expect((await readOut('sample')).getRoot().listNodes().map((n) => n.getName())).not.toContain('motion');
    expect(r.clips.some((c) => 'synth' in c)).toBe(false);
    expect(r.steps.some((x) => x.startsWith('synth:'))).toBe(false);
  });

  it('builds byte-identically twice', async () => {
    await buildUnit(synthEntry(), { root });
    const a = readFileSync(join(root, 'assets/units/sample.glb'));
    const ra = readFileSync(join(root, 'assets/build-report.json'), 'utf8');
    rmSync(join(root, 'assets/units'), { recursive: true });
    await buildUnit(synthEntry(), { root });
    expect(Buffer.compare(a, readFileSync(join(root, 'assets/units/sample.glb')))).toBe(0);
    expect(readFileSync(join(root, 'assets/build-report.json'), 'utf8')).toBe(ra);
  });
});

describe('buildUnit: recolour, ground and lockDrift', () => {
  const ramp = { dark: [0.1, 0.05, 0.05], light: [0.9, 0.5, 0.2] } as const;

  it('recolours before the textures step and names the material', async () => {
    const r = await buildUnit(entry({ recolour: [{ material: 'BODY', dark: [...ramp.dark], light: [...ramp.light] }] }), { root });
    const names = r.steps.map((x) => x.split(':')[0]);
    expect(names.indexOf('recolour')).toBeGreaterThan(names.indexOf('clips'));
    expect(names.indexOf('recolour')).toBeLessThan(names.indexOf('textures'));
    expect(r.steps.find((x) => x.startsWith('recolour:'))).toContain('body_mat');
    // the sample texture has blue 128 everywhere; recoloured, blue lies on the ramp between 0.05 and 0.2 (13..51)
    const px = await sharp((await readOut('sample')).getRoot().listTextures()[0]!.getImage()!).removeAlpha().raw().toBuffer();
    const blues = Array.from(px).filter((_, i) => i % 3 === 2);
    expect(blues.reduce((m, v) => Math.max(m, v), 0)).toBeLessThan(70);
  });

  it('fails the build when a recolour pattern matches no material', async () => {
    await expect(buildUnit(entry({ recolour: [{ material: 'boots', dark: [0, 0, 0], light: [1, 1, 1] }] }), { root })).rejects.toThrow(/"boots".*no material/s);
  });

  it('grounds every clip by default and says so, and ground: [] turns it off', async () => {
    const on = await buildUnit(entry(), { root });
    const step = on.steps.find((x) => x.startsWith('ground:'))!;
    expect(step).toMatch(/idle \+0\.000/);
    expect(step).toMatch(/death \+0\.000/);
    const names = on.steps.map((x) => x.split(':')[0]);
    expect(names.indexOf('ground')).toBeGreaterThan(names.indexOf('simplify'));
    expect(names.indexOf('ground')).toBeLessThan(names.indexOf('textures'));
    const off = await buildUnit(entry({ ground: [] }), { root });
    expect(off.steps.some((x) => x.startsWith('ground:'))).toBe(false);
  });

  it('lockDrift keeps the root joint over its tile in the listed clips only', async () => {
    const r = await buildUnit(entry({ lockDrift: ['death'] }), { root });
    expect(r.steps.find((x) => x.startsWith('lockDrift:'))).toMatch(/Hips.*death/);
    const doc = await readOut('sample');
    const hips = doc.getRoot().listNodes().find((n) => n.getName() === 'Hips')!;
    const xs = (clip: string): number[] => {
      const out = doc.getRoot().listAnimations().find((a) => a.getName() === clip)!.listChannels().find((c) => c.getTargetNode() === hips && c.getTargetPath() === 'translation')!.getSampler()!.getOutput()!;
      return Array.from({ length: out.getCount() }, (_, i) => out.getElement(i, [0, 0, 0])[0]!);
    };
    expect(Math.max(...xs('death')) - Math.min(...xs('death'))).toBeLessThan(1e-4);
    expect(Math.max(...xs('attack')) - Math.min(...xs('attack'))).toBeGreaterThan(0.1); // attack = Take 001 range, still travels
  });
});

describe('buildUnit: settle, recentre and groundIgnore', () => {
  /** The sample plus a take "Float" whose Hips (and so the whole body) rise 0.3 file units (0.1725 world) by its end. */
  async function floatSource(): Promise<void> {
    const io = new NodeIO();
    const doc = await io.read(join(root, 'assets/source/sample.glb'));
    const hips = doc.getRoot().listNodes().find((n) => n.getName() === 'Hips')!;
    const buffer = doc.getRoot().listBuffers()[0]!;
    const input = doc.createAccessor().setType('SCALAR').setArray(new Float32Array([0, 0.5, 1])).setBuffer(buffer);
    const output = doc.createAccessor().setType('VEC3').setArray(new Float32Array([1.5, 0.5, -2.5, 1.5, 0.9, -2.5, 1.5, 0.8, -2.5])).setBuffer(buffer);
    const sampler = doc.createAnimationSampler().setInterpolation('LINEAR').setInput(input).setOutput(output);
    doc.createAnimation('Float').addSampler(sampler).addChannel(doc.createAnimationChannel().setTargetNode(hips).setTargetPath('translation').setSampler(sampler));
    await io.write(join(root, 'assets/source/float.glb'), doc);
  }
  const floatEntry = (over: Partial<UnitEntry> = {}): UnitEntry => entry({ file: 'assets/source/float.glb', clips: { idle: 'Run', move: 'Run', attack: 'Take 001', death: 'Float' }, ...over });
  const endOf = (doc: Awaited<ReturnType<typeof readOut>>, name: string): Bounds => {
    const input = doc.getRoot().listAnimations().find((a) => a.getName() === name)!.listSamplers()[0]!.getInput()!;
    return posedBounds(doc, name, input.getScalar(input.getCount() - 1));
  };

  it('settles the death by default, after ground; settle: [] leaves it where ground left it', async () => {
    await floatSource();
    const on = await buildUnit(floatEntry(), { root });
    expect(on.steps.find((x) => x.startsWith('settle:'))).toMatch(/death 0\.17\d/);
    const names = on.steps.map((x) => x.split(':')[0]);
    expect(names.indexOf('settle')).toBeGreaterThan(names.indexOf('ground'));
    expect(names.indexOf('settle')).toBeLessThan(names.indexOf('textures'));
    expect(Math.abs(endOf(await readOut('sample'), 'death').min[1])).toBeLessThanOrEqual(0.002);
    const off = await buildUnit(floatEntry({ settle: [] }), { root });
    expect(off.steps.some((x) => x.startsWith('settle:'))).toBe(false);
    expect(endOf(await readOut('sample'), 'death').min[1]).toBeCloseTo(0.1725, 3);
  });

  it('recentres the listed clips after lockDrift and simplify, before ground', async () => {
    const r = await buildUnit(entry({ recentre: ['death'], lockDrift: ['attack'] }), { root });
    expect(r.steps.find((x) => x.startsWith('recentre:'))).toMatch(/death x -\d/);
    const names = r.steps.map((x) => x.split(':')[0]);
    expect(names.indexOf('recentre')).toBeGreaterThan(names.indexOf('lockDrift'));
    expect(names.indexOf('recentre')).toBeGreaterThan(names.indexOf('simplify'));
    expect(names.indexOf('recentre')).toBeLessThan(names.indexOf('ground'));
    const end = endOf(await readOut('sample'), 'death');
    expect(Math.abs((end.min[0] + end.max[0]) / 2)).toBeLessThanOrEqual(0.002);
    expect(Math.abs((end.min[2] + end.max[2]) / 2)).toBeLessThanOrEqual(0.002);
    expect((await buildUnit(entry(), { root })).steps.some((x) => x.startsWith('recentre:'))).toBe(false);
  });

  it('leaves groundIgnore parts out of ground and settle, and fails naming an unknown one', async () => {
    // the display base (not hidden here) sits 1.5 file units below the body's feet
    await floatSource();
    const r = await buildUnit(floatEntry({ hide: [], groundIgnore: ['base_mesh'] }), { root });
    expect(r.steps.find((x) => x.startsWith('ground:'))).toContain('"base_mesh"');
    expect(r.steps.find((x) => x.startsWith('settle:'))).toContain('"base_mesh"');
    await expect(buildUnit(entry({ groundIgnore: ['Nope'] }), { root })).rejects.toThrow(/groundIgnore.*"Nope"/);
  });
});

describe('createLibraryCache', () => {
  it('reads each library once per run and hands out the same document', async () => {
    const cache = createLibraryCache(root, [LIBRARY]);
    const a = await cache.get('lib');
    rmSync(join(root, 'assets/source/library.glb'));
    const b = await cache.get('lib');
    expect(b).toBe(a);
    expect(a.doc.getRoot().listAnimations().map((x) => x.getName())).toContain('Raise');
    expect(a.rig).toEqual({ family: 'rigify' });
  });

  it('names an unknown library id and a missing library file', async () => {
    await expect(createLibraryCache(root, [LIBRARY]).get('nope')).rejects.toThrow(/"nope"/);
    rmSync(join(root, 'assets/source/library.glb'));
    await expect(createLibraryCache(root, [LIBRARY]).get('lib')).rejects.toThrow(/library\.glb/);
  });
});
