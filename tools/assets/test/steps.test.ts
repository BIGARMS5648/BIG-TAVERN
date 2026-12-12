import { describe, expect, it } from 'vitest';
import type { Document } from '@gltf-transform/core';
import { makeSampleDocument } from './fixtures/make-sample.js';
import { hideParts } from '../src/hide.js';
import { buildClips } from '../src/clips.js';
import { lockRootTranslation } from '../src/lock-root.js';
import { bindPoseBounds, normaliseUnit } from '../src/normalise.js';
import { HEIGHTS } from '../src/config.js';
import { countTriangles, simplifyToBudget } from '../src/simplify.js';
import { processTextures } from '../src/textures.js';
import { checkBudget } from '../src/budget.js';
import { dropExtraScenes } from '../src/read.js';

const STD = { idle: 'Run', move: 'Run', attack: 'Take 001', death: 'Take 001' };

function anim(doc: Document, name: string) {
  const a = doc.getRoot().listAnimations().find((x) => x.getName() === name);
  if (!a) throw new Error(`no animation ${name}`);
  return a;
}

function duration(doc: Document, name: string): number {
  let d = 0;
  for (const s of anim(doc, name).listSamplers()) {
    const t = s.getInput()!;
    d = Math.max(d, t.getScalar(t.getCount() - 1));
  }
  return d;
}

function channel(doc: Document, clip: string, node: string, path: string) {
  const c = anim(doc, clip).listChannels().find((x) => x.getTargetNode()?.getName() === node && x.getTargetPath() === path);
  if (!c) throw new Error(`no channel ${node}.${path} in ${clip}`);
  return c.getSampler()!;
}

describe('dropExtraScenes', () => {
  it('keeps only the default scene and removes cameras', async () => {
    const doc = await makeSampleDocument();
    dropExtraScenes(doc);
    expect(doc.getRoot().listScenes()).toHaveLength(1);
    expect(doc.getRoot().listCameras()).toHaveLength(0);
  });
});

describe('hideParts', () => {
  it('removes the node named display_base and its mesh', async () => {
    const doc = await makeSampleDocument();
    hideParts(doc, ['DISPLAY_BASE']);
    expect(doc.getRoot().listNodes().some((n) => n.getName() === 'display_base')).toBe(false);
    expect(doc.getRoot().listMeshes().some((m) => m.getName() === 'base_mesh')).toBe(false);
    expect(doc.getRoot().listMeshes().some((m) => m.getName() === 'Body')).toBe(true);
  });

  it('removes primitives by material name', async () => {
    const doc = await makeSampleDocument();
    hideParts(doc, ['base_mat']);
    expect(doc.getRoot().listMeshes().some((m) => m.getName() === 'base_mesh')).toBe(false);
    expect(doc.getRoot().listMeshes().some((m) => m.getName() === 'Body')).toBe(true);
  });

  it('is a no-op without patterns', async () => {
    const doc = await makeSampleDocument();
    const before = doc.getRoot().listNodes().length;
    hideParts(doc, []);
    expect(doc.getRoot().listNodes()).toHaveLength(before);
  });
});

describe('buildClips', () => {
  it('renames a take to the standard name and removes unmapped takes', async () => {
    const doc = await makeSampleDocument();
    buildClips(doc, { idle: 'Run', move: 'Run', attack: 'Take 001', death: 'Take 001' });
    const names = doc.getRoot().listAnimations().map((a) => a.getName()).sort();
    expect(names).toEqual(['attack', 'death', 'idle', 'move']);
    expect(duration(doc, 'attack')).toBeCloseTo(4, 6);
    expect(duration(doc, 'idle')).toBeCloseTo(1, 6);
  });

  it('removes takes that are not mapped', async () => {
    const doc = await makeSampleDocument();
    buildClips(doc, { idle: 'Run' });
    expect(doc.getRoot().listAnimations().map((a) => a.getName())).toEqual(['idle']);
  });

  it('cuts a range: duration = end - start, keys shifted, boundaries interpolated', async () => {
    const doc = await makeSampleDocument();
    buildClips(doc, { attack: { take: 'Take 001', start: 0.5, end: 2.5 } });
    expect(duration(doc, 'attack')).toBeCloseTo(2, 6);
    const s = channel(doc, 'attack', 'Hips', 'translation');
    const t = s.getInput()!;
    expect(Array.from(t.getArray()!)).toEqual([0, 0.5, 1.5, 2].map((x) => expect.closeTo(x, 6)));
    const v = s.getOutput()!;
    // Hips X is 1.5 + t, so at source t = 0.5 / 1 / 2 / 2.5 it is 2.0 / 2.5 / 3.5 / 4.0.
    expect(v.getElement(0, [0, 0, 0])[0]).toBeCloseTo(2.0, 6);
    expect(v.getElement(1, [0, 0, 0])[0]).toBeCloseTo(2.5, 6);
    expect(v.getElement(2, [0, 0, 0])[0]).toBeCloseTo(3.5, 6);
    expect(v.getElement(3, [0, 0, 0])[0]).toBeCloseTo(4.0, 6);
  });

  it('interpolates rotations along the shortest arc (normalised)', async () => {
    const doc = await makeSampleDocument();
    buildClips(doc, { attack: { take: 'Take 001', start: 0.5, end: 1.5 } });
    const q = channel(doc, 'attack', 'Spine', 'rotation').getOutput()!.getElement(0, [0, 0, 0, 0]);
    expect(Math.hypot(...q)).toBeCloseTo(1, 5);
    // angle at t = 0.5 is (0.5 / 4) * 90 degrees
    expect(2 * Math.asin(q[0] ?? 0)).toBeCloseTo((0.5 / 4) * (Math.PI / 2), 5);
  });

  it('keeps STEP interpolation: the held value is the previous key', async () => {
    const doc = await makeSampleDocument();
    buildClips(doc, { attack: { take: 'Run', start: 0.25, end: 0.75 } });
    const s = channel(doc, 'attack', 'Spine', 'scale');
    expect(s.getInterpolation()).toBe('STEP');
    const v = s.getOutput()!;
    expect(v.getElement(0, [0, 0, 0])[0]).toBe(1);
    expect(v.getElement(v.getCount() - 1, [0, 0, 0])[0]).toBe(2);
  });

  it('turns CUBICSPLINE channels into LINEAR samples at 30 fps', async () => {
    const doc = await makeSampleDocument();
    const s = channel(doc, 'Run', 'Hips', 'translation');
    // Rebuild as a cubic spline: (in-tangent, value, out-tangent) per key, zero tangents.
    const out = s.getOutput()!;
    const src = out.getArray()!;
    const cubic = new Float32Array(9 * 3);
    for (let k = 0; k < 3; k++) cubic.set(src.slice(k * 3, k * 3 + 3), k * 9 + 3);
    out.setArray(cubic);
    s.setInterpolation('CUBICSPLINE');
    buildClips(doc, { idle: 'Run' });
    const ns = channel(doc, 'idle', 'Hips', 'translation');
    expect(ns.getInterpolation()).toBe('LINEAR');
    expect(ns.getInput()!.getCount()).toBe(31);
    expect(ns.getOutput()!.getCount()).toBe(31);
  });

  it('throws a clear error for a missing take or a range outside the take', async () => {
    const doc = await makeSampleDocument();
    expect(() => buildClips(doc, { idle: 'Nope' })).toThrow(/take "Nope"/);
    const doc2 = await makeSampleDocument();
    expect(() => buildClips(doc2, { idle: { take: 'Run', start: 0, end: 5 } })).toThrow(/outside/);
  });

  it('does not share animation data between clips built from the same take', async () => {
    const doc = await makeSampleDocument();
    buildClips(doc, STD);
    const a = channel(doc, 'idle', 'Hips', 'translation').getOutput();
    const b = channel(doc, 'move', 'Hips', 'translation').getOutput();
    expect(a).not.toBe(b);
  });
});

describe('lockRootTranslation', () => {
  it('pins root X/Z to the first key and keeps Y', async () => {
    const doc = await makeSampleDocument();
    buildClips(doc, { attack: 'Take 001', idle: 'Run' });
    lockRootTranslation(doc, ['attack']);
    const out = channel(doc, 'attack', 'Hips', 'translation').getOutput()!;
    for (let k = 0; k < out.getCount(); k++) {
      const [x, y, z] = out.getElement(k, [0, 0, 0]);
      expect(x).toBeCloseTo(1.5, 6);
      expect(z).toBeCloseTo(-2.5, 6);
      expect(y).toBeCloseTo([0.5, 0.75, 0.5, 0.75, 0.5][k] ?? NaN, 6);
    }
    // the unlocked clip keeps its motion
    const idle = channel(doc, 'idle', 'Hips', 'translation').getOutput()!;
    expect(idle.getElement(1, [0, 0, 0])[1]).toBeCloseTo(0.7, 6);
  });

  it('honours an explicit rootJoint and fails clearly when it has no translation channel', async () => {
    const doc = await makeSampleDocument();
    buildClips(doc, { attack: 'Take 001' });
    expect(() => lockRootTranslation(doc, ['attack'], 'Spine')).toThrow(/Spine/);
    expect(() => lockRootTranslation(doc, ['attack'], 'Hips')).not.toThrow();
  });
});

describe('normaliseUnit', () => {
  it('computes bind-pose bounds from the skinned vertices, ignoring the mesh node transform', async () => {
    const doc = await makeSampleDocument();
    hideParts(doc, ['display_base']);
    const b = bindPoseBounds(doc);
    expect(b.min).toEqual([1, 0.5, -3].map((x) => expect.closeTo(x, 5)));
    expect(b.max).toEqual([2, 2.5, -2].map((x) => expect.closeTo(x, 5)));
  });

  it.each(['small', 'normal', 'large', 'huge'] as const)('puts the %s model on the ground, centred, at its height', async (cls) => {
    const doc = await makeSampleDocument();
    hideParts(doc, ['display_base']);
    normaliseUnit(doc, { heightClass: cls, face: 0 });
    const b = bindPoseBounds(doc);
    expect(b.min[1]).toBeCloseTo(0, 3);
    expect(b.max[1] - b.min[1]).toBeCloseTo(HEIGHTS[cls], 3);
    expect((b.min[0] + b.max[0]) / 2).toBeCloseTo(0, 3);
    expect((b.min[2] + b.max[2]) / 2).toBeCloseTo(0, 3);
    expect(doc.getRoot().getDefaultScene()!.listChildren().map((n) => n.getName())).toEqual(['unit']);
  });

  it('face: 180 turns forward (+Z) to -Z, and keeps the model centred', async () => {
    const doc = await makeSampleDocument();
    hideParts(doc, ['display_base']);
    normaliseUnit(doc, { heightClass: 'normal', face: 180 });
    const unit = doc.getRoot().listNodes().find((n) => n.getName() === 'unit')!;
    const fwd = rotate(unit.getRotation(), [0, 0, 1]);
    expect(fwd[0]).toBeCloseTo(0, 6);
    expect(fwd[2]).toBeCloseTo(-1, 6);
    const b = bindPoseBounds(doc);
    expect((b.min[0] + b.max[0]) / 2).toBeCloseTo(0, 3);
    expect((b.min[2] + b.max[2]) / 2).toBeCloseTo(0, 3);
    expect(b.min[1]).toBeCloseTo(0, 3);
  });

  it('face: 0 leaves forward at +Z', async () => {
    const doc = await makeSampleDocument();
    hideParts(doc, ['display_base']);
    normaliseUnit(doc, { heightClass: 'normal', face: 0 });
    const unit = doc.getRoot().listNodes().find((n) => n.getName() === 'unit')!;
    expect(rotate(unit.getRotation(), [0, 0, 1])[2]).toBeCloseTo(1, 6);
  });
});

function rotate(q: number[], v: [number, number, number]): number[] {
  const [x = 0, y = 0, z = 0, w = 1] = q;
  // v' = v + 2w (u x v) + 2 u x (u x v)
  const [vx, vy, vz] = v;
  const cx = y * vz - z * vy;
  const cy = z * vx - x * vz;
  const cz = x * vy - y * vx;
  const dx = y * cz - z * cy;
  const dy = z * cx - x * cz;
  const dz = x * cy - y * cx;
  return [vx + 2 * (w * cx + dx), vy + 2 * (w * cy + dy), vz + 2 * (w * cz + dz)];
}

describe('simplifyToBudget', () => {
  it('leaves a model under budget alone', async () => {
    const doc = await makeSampleDocument();
    const r = await simplifyToBudget(doc, 15000);
    expect(r.simplified).toBe(false);
    expect(countTriangles(doc)).toBe(12 + 1);
  });

  it('brings 20k triangles under 15k and keeps the skin attributes', async () => {
    const { NodeIO } = await import('@gltf-transform/core');
    const doc = await new NodeIO().read(new URL('./fixtures/big.glb', import.meta.url).pathname);
    expect(countTriangles(doc)).toBe(20001); // 20,000 skinned + the 1-triangle display base
    const r = await simplifyToBudget(doc, 15000);
    expect(r.simplified).toBe(true);
    expect(countTriangles(doc)).toBeLessThanOrEqual(15000);
    expect(r.ratio).toBeLessThan(1);
    const prim = doc.getRoot().listMeshes()[0]!.listPrimitives()[0]!;
    expect(prim.getAttribute('JOINTS_0')).not.toBeNull();
    expect(prim.getAttribute('WEIGHTS_0')).not.toBeNull();
    expect(doc.getRoot().listSkins()).toHaveLength(1);
  });
});

describe('processTextures', () => {
  it('resizes 2048 x 512 to 1024 x 256 and re-encodes as WebP', async () => {
    const doc = await makeSampleDocument();
    await processTextures(doc, 1024);
    const tex = doc.getRoot().listTextures()[0]!;
    expect(tex.getMimeType()).toBe('image/webp');
    expect(tex.getSize()).toEqual([1024, 256]);
    expect(doc.getRoot().listExtensionsUsed().map((e) => e.extensionName)).toContain('EXT_texture_webp');
  });

  it('does not enlarge small textures', async () => {
    const doc = await makeSampleDocument({ texture: { width: 64, height: 32 } });
    await processTextures(doc, 1024);
    expect(doc.getRoot().listTextures()[0]!.getSize()).toEqual([64, 32]);
  });
});

const CLIPS_OK = ['idle', 'move', 'attack', 'death'].map((name) => ({ name, duration: 1 }));
const CLIPS_IDLE_ZERO = CLIPS_OK.map((c) => (c.name === 'idle' ? { ...c, duration: 0 } : c));

describe('checkBudget', () => {
  it('names every breach in one list', () => {
    const limits = { maxTris: 100, maxTextureSize: 512, maxBytes: 1000 };
    const breaches = checkBudget(
      { tris: 200, bytes: 5000, textures: [{ w: 1024, h: 256, mime: 'image/webp' }], clips: CLIPS_IDLE_ZERO },
      limits,
    );
    expect(breaches).toHaveLength(4);
    expect(breaches.join('\n')).toMatch(/200 triangles/);
    expect(breaches.join('\n')).toMatch(/5000 bytes/);
    expect(breaches.join('\n')).toMatch(/1024 x 256/);
    expect(breaches.join('\n')).toMatch(/idle/);
  });

  it('reports a missing required clip', () => {
    const limits = { maxTris: 100, maxTextureSize: 512, maxBytes: 1000 };
    const breaches = checkBudget({ tris: 1, bytes: 1, textures: [], clips: CLIPS_OK.filter((c) => c.name !== 'death') }, limits);
    expect(breaches).toHaveLength(1);
    expect(breaches[0]).toMatch(/death/);
  });

  it('passes a model inside the limits', () => {
    const limits = { maxTris: 100, maxTextureSize: 512, maxBytes: 1000 };
    expect(checkBudget({ tris: 100, bytes: 1000, textures: [], clips: CLIPS_OK }, limits)).toEqual([]);
  });
});
