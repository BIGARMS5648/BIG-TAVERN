import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import type { Document } from '@gltf-transform/core';
import { makeSampleDocument } from './fixtures/make-sample.js';
import { hideParts } from '../src/hide.js';
import { bindPoseBounds, normaliseUnit, posedBounds } from '../src/normalise.js';
import { synthClips } from '../src/synth.js';
import type { ClipName, ClipSource } from '../src/manifest.js';

/** The sample model normalised to the 'normal' class: 1.15 tall, centred, on the floor. */
async function unitDoc(): Promise<Document> {
  const doc = await makeSampleDocument();
  normaliseUnit(doc, { heightClass: 'normal', face: 0 });
  return doc;
}

const attack = (spec: Record<string, unknown> = {}): ClipSource => ({ synth: { kind: 'attack', ...spec } }) as ClipSource;
const death = (spec: Record<string, unknown> = {}): ClipSource => ({ synth: { kind: 'death', ...spec } }) as ClipSource;

async function made(clips: Partial<Record<ClipName, ClipSource>>): Promise<Document> {
  const doc = await unitDoc();
  synthClips(doc, clips);
  return doc;
}

function clip(doc: Document, name: string) {
  const a = doc.getRoot().listAnimations().find((x) => x.getName() === name);
  if (!a) throw new Error(`no animation ${name}`);
  return a;
}

type Pose = { pos: THREE.Vector3; quat: THREE.Quaternion };

/** The motion node's pose at time t, interpolated like a viewer would (LINEAR, slerp). */
function poseAt(doc: Document, name: string, t: number): Pose {
  const pose: Pose = { pos: new THREE.Vector3(), quat: new THREE.Quaternion() };
  for (const c of clip(doc, name).listChannels()) {
    const times = c.getSampler()!.getInput()!;
    const out = c.getSampler()!.getOutput()!;
    let i = 0;
    while (i < times.getCount() - 2 && times.getScalar(i + 1) <= t) i++;
    const t0 = times.getScalar(i);
    const t1 = times.getScalar(i + 1);
    const s = Math.min(1, Math.max(0, (t - t0) / (t1 - t0)));
    const a = out.getElement(i, new Array<number>(out.getElementSize()).fill(0));
    const b = out.getElement(i + 1, new Array<number>(out.getElementSize()).fill(0));
    if (c.getTargetPath() === 'translation') pose.pos.fromArray(a).lerp(new THREE.Vector3().fromArray(b), s);
    else pose.quat.fromArray(a).slerp(new THREE.Quaternion().fromArray(b), s);
  }
  return pose;
}

function duration(doc: Document, name: string): number {
  const times = clip(doc, name).listSamplers()[0]!.getInput()!;
  return times.getScalar(times.getCount() - 1);
}

/** All key times of a clip. */
function keyTimes(doc: Document, name: string): number[] {
  const times = clip(doc, name).listSamplers()[0]!.getInput()!;
  return Array.from({ length: times.getCount() }, (_, i) => times.getScalar(i));
}

/** The 8 corners of the unit's rest bounds moved by a pose. */
function corners(doc: Document, pose: Pose, b = bindPoseBounds(doc)): THREE.Vector3[] {
  const m = new THREE.Matrix4().compose(pose.pos, pose.quat, new THREE.Vector3(1, 1, 1));
  const out: THREE.Vector3[] = [];
  for (const x of [b.min[0], b.max[0]]) for (const y of [b.min[1], b.max[1]]) for (const z of [b.min[2], b.max[2]]) out.push(new THREE.Vector3(x, y, z).applyMatrix4(m));
  return out;
}
const minY = (doc: Document, pose: Pose): number => Math.min(...corners(doc, pose).map((p) => p.y));
const deg = (d: number): number => (d * Math.PI) / 180;

describe('synthClips: the motion node', () => {
  it('inserts `motion` between the scene and `unit`, at identity', async () => {
    const doc = await made({ attack: attack() });
    const scene = doc.getRoot().listScenes()[0]!;
    expect(scene.listChildren().map((n) => n.getName())).toEqual(['motion']);
    const motion = scene.listChildren()[0]!;
    expect(motion.listChildren().map((n) => n.getName())).toEqual(['unit']);
    expect(motion.getTranslation()).toEqual([0, 0, 0]);
    expect(motion.getRotation()).toEqual([0, 0, 0, 1]);
    expect(motion.getScale()).toEqual([1, 1, 1]);
  });

  it('leaves the document alone when no clip is synthesized', async () => {
    const doc = await unitDoc();
    const log = synthClips(doc, { idle: 'Run', attack: 'Take 001' });
    expect(doc.getRoot().listScenes()[0]!.listChildren().map((n) => n.getName())).toEqual(['unit']);
    expect(log).toBe('');
  });

  it('animates only the motion node, with translation and rotation tracks', async () => {
    const doc = await made({ attack: attack(), death: death() });
    for (const name of ['attack', 'death']) {
      const channels = clip(doc, name).listChannels();
      expect(channels.map((c) => `${c.getTargetNode()!.getName()}.${c.getTargetPath()}`).sort()).toEqual(['motion.rotation', 'motion.translation']);
      for (const c of channels) expect(Array.from(c.getSampler()!.getOutput()!.getArray()!).every(Number.isFinite)).toBe(true);
    }
  });

  it('describes the made clips in its step text, marked as code-made', async () => {
    const doc = await unitDoc();
    const log = synthClips(doc, { attack: attack(), death: death({ flip: true }) });
    expect(log).toMatch(/^synth: /);
    expect(log).toMatch(/code-made/);
    expect(log).toMatch(/attack/);
    expect(log).toMatch(/death/);
    expect(log).toMatch(/no bone animation/);
  });
});

describe('synthClips: attack', () => {
  it('with defaults: rest at 0, windup at 0.22, lunge at 0.38, rest at 0.7', async () => {
    const doc = await made({ attack: attack() });
    expect(duration(doc, 'attack')).toBeCloseTo(0.7, 6);
    const at = (t: number) => poseAt(doc, 'attack', t);
    const pitch = (q: THREE.Quaternion) => (new THREE.Euler().setFromQuaternion(q, 'XYZ').x * 180) / Math.PI;
    expect(at(0).pos.toArray()).toEqual([0, 0, 0]);
    expect(at(0).quat.w).toBeCloseTo(1, 6);
    expect(at(0.22).pos.z).toBeCloseTo(-0.08, 5);
    expect(pitch(at(0.22).quat)).toBeCloseTo(-6, 3);
    expect(at(0.38).pos.z).toBeCloseTo(0.3, 5);
    expect(pitch(at(0.38).quat)).toBeCloseTo(10, 3);
    expect(at(0.7).pos.length()).toBeCloseTo(0, 6);
    expect(at(0.7).quat.w).toBeCloseTo(1, 6);
  });

  it('moves only along Z and pitches only about X (pivot at the base centre)', async () => {
    const doc = await made({ attack: attack() });
    for (const t of keyTimes(doc, 'attack')) {
      const p = poseAt(doc, 'attack', t);
      expect(p.pos.x).toBeCloseTo(0, 6);
      expect(p.pos.y).toBeCloseTo(0, 6);
      expect(p.quat.y).toBeCloseTo(0, 6);
      expect(p.quat.z).toBeCloseTo(0, 6);
    }
  });

  it('is eased with smoothstep between keys and sampled at 30 fps plus the key times', async () => {
    const doc = await made({ attack: attack() });
    const times = keyTimes(doc, 'attack');
    for (const k of [0, 0.22, 0.38, 0.7]) expect(times.some((t) => Math.abs(t - k) < 1e-5)).toBe(true);
    for (let f = 0; f * 1000 < 0.7 * 30000; f++) expect(times.some((t) => Math.abs(t - f / 30) < 1e-5)).toBe(true);
    // halfway between rest and windup the value is halfway (smoothstep(0.5) = 0.5); a quarter of the way it is 0.15625
    expect(poseAt(doc, 'attack', 0.11).pos.z).toBeCloseTo(-0.04, 4);
    // 0.3 s is frame 9: halfway from the windup key (0.22 s, z -0.08) to the lunge key (0.38 s, z 0.3), so smoothstep gives their mean
    expect(times.some((t) => Math.abs(t - 0.3) < 1e-5)).toBe(true);
    expect(poseAt(doc, 'attack', 0.3).pos.z).toBeCloseTo((-0.08 + 0.3) / 2, 4);
    for (let i = 1; i < times.length; i++) expect(times[i]!).toBeGreaterThan(times[i - 1]!);
  });

  it('uses the given dur, times, distances and pitches, and works on attack2..attack9', async () => {
    const spec = { dur: 0.9, windup: { t: 0.3, back: 0.2, pitchDeg: -12 }, lunge: { t: 0.5, fwd: 0.5, pitchDeg: 14 } };
    const doc = await made({ attack: attack(spec), attack9: attack({ lunge: { t: 0.34, pitchDeg: 14 } }) });
    expect(duration(doc, 'attack')).toBeCloseTo(0.9, 6);
    expect(poseAt(doc, 'attack', 0.3).pos.z).toBeCloseTo(-0.2, 5);
    expect(poseAt(doc, 'attack', 0.5).pos.z).toBeCloseTo(0.5, 5);
    expect(new THREE.Euler().setFromQuaternion(poseAt(doc, 'attack', 0.5).quat).x).toBeCloseTo(deg(14), 4);
    expect(duration(doc, 'attack9')).toBeCloseTo(0.7, 6);
    expect(poseAt(doc, 'attack9', 0.34).pos.z).toBeCloseTo(0.3, 5);
    expect(poseAt(doc, 'attack9', 0.22).pos.z).toBeCloseTo(-0.08, 5);
  });

  it('refuses a spec that is out of range (the manifest check is not the only guard)', async () => {
    const doc = await unitDoc();
    expect(() => synthClips(doc, { attack: attack({ windup: { t: 0.5 }, lunge: { t: 0.4 } }) })).toThrow(/windup/);
    expect(() => synthClips(doc, { attack: death() })).toThrow(/attack/);
  });
});

describe('synthClips: death', () => {
  it('rests on the floor at the end and never goes below it, at any sampled frame', async () => {
    const doc = await made({ death: death() });
    expect(duration(doc, 'death')).toBeCloseTo(0.9, 6);
    const times = keyTimes(doc, 'death');
    expect(times.length).toBeGreaterThan(20);
    for (const t of times) expect(minY(doc, poseAt(doc, 'death', t))).toBeGreaterThan(-1e-4);
    expect(Math.abs(minY(doc, poseAt(doc, 'death', 0.9)))).toBeLessThan(0.01);
    expect(poseAt(doc, 'death', 0).pos.length()).toBeLessThan(1e-5);
    expect(poseAt(doc, 'death', 0).quat.w).toBeCloseTo(1, 6);
  });

  it('rolls about the forward axis around the bounds centre: the body stays on its tile', async () => {
    const doc = await made({ death: death() });
    const b = bindPoseBounds(doc);
    const cx = (b.min[0] + b.max[0]) / 2;
    const cz = (b.min[2] + b.max[2]) / 2;
    for (const t of keyTimes(doc, 'death')) {
      const pts = corners(doc, poseAt(doc, 'death', t));
      const mx = (Math.min(...pts.map((p) => p.x)) + Math.max(...pts.map((p) => p.x))) / 2;
      const mz = (Math.min(...pts.map((p) => p.z)) + Math.max(...pts.map((p) => p.z))) / 2;
      expect(Math.abs(mz - cz)).toBeLessThan(1e-4);
      // a 0.575 wide, 1.15 tall box lying down is 1.15 wide: its centre stays within a hair of the tile centre
      expect(Math.abs(mx - cx)).toBeLessThan(0.05);
    }
    const end = poseAt(doc, 'death', 0.9);
    const up = new THREE.Vector3(0, 1, 0).applyQuaternion(end.quat);
    expect(Math.abs(up.z)).toBeLessThan(1e-5);
    expect((Math.atan2(Math.hypot(up.x, up.z), up.y) * 180) / Math.PI).toBeCloseTo(85, 2);
  });

  it('falls toward the chosen side: right is the unit\'s -X, left is +X', async () => {
    const topX = async (side: 'left' | 'right') => {
      const doc = await made({ death: death({ side }) });
      return new THREE.Vector3(0, 1, 0).applyQuaternion(poseAt(doc, 'death', 0.9).quat).x;
    };
    expect(await topX('right')).toBeLessThan(-0.9);
    expect(await topX('left')).toBeGreaterThan(0.9);
    const doc = await made({ death: death() });
    expect(new THREE.Vector3(0, 1, 0).applyQuaternion(poseAt(doc, 'death', 0.9).quat).x).toBeLessThan(-0.9); // default: right
  });

  it('uses rollDeg and dur', async () => {
    const doc = await made({ death: death({ rollDeg: 60, dur: 1.2 }) });
    expect(duration(doc, 'death')).toBeCloseTo(1.2, 6);
    const up = new THREE.Vector3(0, 1, 0).applyQuaternion(poseAt(doc, 'death', 1.2).quat);
    expect((Math.atan2(Math.hypot(up.x, up.z), up.y) * 180) / Math.PI).toBeCloseTo(60, 2);
    expect(Math.abs(minY(doc, poseAt(doc, 'death', 1.2)))).toBeLessThan(0.01);
  });

  it('uses ease-out: the first half covers most of the roll', async () => {
    const doc = await made({ death: death() });
    const angle = (t: number) => 2 * Math.acos(Math.abs(poseAt(doc, 'death', t).quat.w));
    expect(angle(0.45)).toBeCloseTo(deg(85) * 0.875, 2);
  });

  it('flip lands on its back: the up axis ends pointing down, and the end rests on the floor', async () => {
    const doc = await made({ death: death({ flip: true }) });
    const end = poseAt(doc, 'death', 0.9);
    const up = new THREE.Vector3(0, 1, 0).applyQuaternion(end.quat);
    expect(up.y).toBeLessThan(-0.999);
    expect(Math.abs(minY(doc, end))).toBeLessThan(0.01);
    for (const t of keyTimes(doc, 'death')) expect(minY(doc, poseAt(doc, 'death', t))).toBeGreaterThan(-1e-4);
  });

  it('flip with liftFrac rises by liftFrac x height at mid-time, then lands', async () => {
    const doc = await made({ death: death({ flip: true, liftFrac: 0.4 }) });
    const height = 1.15;
    expect(minY(doc, poseAt(doc, 'death', 0.45))).toBeCloseTo(0.4 * height, 3);
    expect(Math.abs(minY(doc, poseAt(doc, 'death', 0.9)))).toBeLessThan(0.01);
    for (const t of keyTimes(doc, 'death')) expect(minY(doc, poseAt(doc, 'death', t))).toBeGreaterThan(-1e-4);
    const flat = await made({ death: death({ flip: true }) });
    expect(minY(flat, poseAt(flat, 'death', 0.45))).toBeLessThan(0.01);
  });

  it('uses the bind-pose bounds the normalise step works from', async () => {
    // The sample has extra parts (a base), so its bounds are wider than tall-and-thin: lying down at 90 degrees
    // the body is as high as its bind-pose bounds are wide, resting exactly on the floor.
    const doc = await makeSampleDocument();
    normaliseUnit(doc, { heightClass: 'large', face: 0 });
    const b = bindPoseBounds(doc);
    synthClips(doc, { death: death({ rollDeg: 90 }) });
    const pts = corners(doc, poseAt(doc, 'death', 0.9));
    expect(Math.min(...pts.map((p) => p.y))).toBeCloseTo(0, 3);
    expect(Math.max(...pts.map((p) => p.y))).toBeCloseTo(b.max[0] - b.min[0], 3);
  });

  it('rests the death on the floor in the idle pose when the idle clip changes the size', async () => {
    const doc = await makeSampleDocument();
    hideParts(doc, ['display_base']);
    const hips = doc.getRoot().listNodes().find((n) => n.getName() === 'Hips')!;
    const buffer = doc.getRoot().listBuffers()[0]!;
    const acc = (type: 'SCALAR' | 'VEC3', a: number[]) => doc.createAccessor().setType(type).setArray(new Float32Array(a)).setBuffer(buffer);
    const sampler = doc.createAnimationSampler().setInterpolation('LINEAR').setInput(acc('SCALAR', [0, 1])).setOutput(acc('VEC3', [2, 2, 2, 2, 2, 2]));
    doc.createAnimation('idle').addSampler(sampler).addChannel(doc.createAnimationChannel().setTargetNode(hips).setTargetPath('scale').setSampler(sampler));
    normaliseUnit(doc, { heightClass: 'large', face: 0 });
    const b = posedBounds(doc, 'idle', 0);
    synthClips(doc, { death: death({ rollDeg: 90 }) });
    const pts = corners(doc, poseAt(doc, 'death', 0.9), b);
    expect(Math.min(...pts.map((p) => p.y))).toBeCloseTo(0, 3);
    expect(Math.max(...pts.map((p) => p.y))).toBeCloseTo(b.max[0] - b.min[0], 3);
  });
});
