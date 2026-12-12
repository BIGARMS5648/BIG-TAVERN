import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import type { Document, Node } from '@gltf-transform/core';
import { makeSampleDocument } from './fixtures/make-sample.js';
import { lockDrift, lockRootTranslation } from '../src/lock-root.js';
import { normaliseUnit, posedWorlds } from '../src/normalise.js';
import { synthClips } from '../src/synth.js';
import type { ClipName, ClipSource } from '../src/manifest.js';

const named = (doc: Document, name: string): Node => doc.getRoot().listNodes().find((n) => n.getName() === name)!;

/**
 * The sample with its armature turned -90 degrees about X, as a Z-up export is: the Hips' local
 * z is the board's up and its local y is the board's -z (a horizontal axis).
 */
async function zUpDoc(): Promise<{ doc: Document; hips: Node }> {
  const doc = await makeSampleDocument();
  const half = -Math.PI / 4;
  named(doc, 'Armature').setRotation([Math.sin(half), 0, 0, Math.cos(half)]);
  return { doc, hips: named(doc, 'Hips') };
}

const KEYS = [0, 0.25, 0.5, 0.75, 1];

/**
 * Adds clip `name` moving the Hips, in the board frame, `fwd * u^2` forward (+z) and `down * u`
 * down at u = t, with a sideways wobble in x; keys are written in the Hips' local frame.
 */
function addBoardMove(doc: Document, hips: Node, name: string, fwd: number, down: number): void {
  const parent = new THREE.Matrix4().fromArray(hips.getParentNode()!.getWorldMatrix());
  const toLocal = parent.clone().invert();
  const start = new THREE.Vector3(...hips.getTranslation()).applyMatrix4(parent);
  const values: number[] = [];
  for (const u of KEYS) {
    const world = start.clone().add(new THREE.Vector3(0.1 * Math.sin(u * 3), -down * u, fwd * u * u));
    values.push(...world.applyMatrix4(toLocal).toArray());
  }
  const buffer = doc.getRoot().listBuffers()[0]!;
  const input = doc.createAccessor().setType('SCALAR').setArray(new Float32Array(KEYS)).setBuffer(buffer);
  const output = doc.createAccessor().setType('VEC3').setArray(new Float32Array(values)).setBuffer(buffer);
  const sampler = doc.createAnimationSampler().setInterpolation('LINEAR').setInput(input).setOutput(output);
  doc.createAnimation(name).addSampler(sampler).addChannel(doc.createAnimationChannel().setTargetNode(hips).setTargetPath('translation').setSampler(sampler));
}

/** The Hips' board-frame position at time t of the clip. */
function boardAt(doc: Document, clip: string, hips: Node, t: number): [number, number, number] {
  const m = posedWorlds(doc, clip, t)(hips);
  return [m[12]!, m[13]!, m[14]!];
}

function expectPinnedInBoard(doc: Document, clip: string, hips: Node, drop: number): void {
  const first = boardAt(doc, clip, hips, 0);
  for (const t of [...KEYS, 0.1, 0.6, 0.9]) {
    const p = boardAt(doc, clip, hips, t);
    expect(Math.abs(p[0] - first[0]), `x at ${t}`).toBeLessThan(1e-6);
    expect(Math.abs(p[2] - first[2]), `z at ${t}`).toBeLessThan(1e-6);
  }
  expect(boardAt(doc, clip, hips, 1)[1] - first[1]).toBeCloseTo(-drop, 6);
}

describe('lockDrift and lockRoot pin travel in the board frame', () => {
  it('lockDrift: a Z-up parent keeps the board-frame x/z of the root joint and its drop', async () => {
    const { doc, hips } = await zUpDoc();
    addBoardMove(doc, hips, 'death', 0.6, 0.3);
    // the fixture does travel 0.6 forward in the board frame before the pin
    expect(boardAt(doc, 'death', hips, 1)[2] - boardAt(doc, 'death', hips, 0)[2]).toBeCloseTo(0.6, 5);
    lockDrift(doc, ['death']);
    expectPinnedInBoard(doc, 'death', hips, 0.3);
  });

  it('lockRoot: a Z-up parent keeps the board-frame x/z of the root joint and its drop', async () => {
    const { doc, hips } = await zUpDoc();
    addBoardMove(doc, hips, 'move', 0.6, 0.3);
    lockRootTranslation(doc, ['move']);
    expectPinnedInBoard(doc, 'move', hips, 0.3);
  });

  it('with an identity parent, writes exactly the first key x/z and each key own y (as before)', async () => {
    const doc = await makeSampleDocument();
    const hips = named(doc, 'Hips');
    const out = doc.getRoot().listAnimations().find((a) => a.getName() === 'Take 001')!.listChannels().find((c) => c.getTargetNode() === hips && c.getTargetPath() === 'translation')!.getSampler()!.getOutput()!;
    const before = Array.from(out.getArray() as Float32Array);
    const expected = new Float32Array(before.length);
    for (let k = 0; k < before.length / 3; k++) expected.set([before[0]!, before[k * 3 + 1]!, before[2]!], k * 3);
    lockDrift(doc, ['Take 001']);
    expect(Buffer.compare(Buffer.from((out.getArray() as Float32Array).buffer), Buffer.from(expected.buffer))).toBe(0);
  });
});

describe('lockDrift and code-made clips', () => {
  /**
   * The sample with a skin joint "Root" above the Hips that never translates in its own clips,
   * Run renamed idle and Take 001 renamed death (the Hips travel in it), normalised, and a
   * code-made attack, whose bones hold the idle pose (a constant translation on every joint).
   */
  async function rootedDoc(): Promise<{ doc: Document; hips: Node }> {
    const doc = await makeSampleDocument();
    const hips = named(doc, 'Hips');
    const armature = named(doc, 'Armature');
    const root = doc.createNode('Root');
    armature.removeChild(hips);
    armature.addChild(root.addChild(hips));
    const skin = doc.getRoot().listSkins()[0]!;
    const ibm = skin.getInverseBindMatrices()!;
    ibm.setArray(new Float32Array([...Array.from(ibm.getArray() as Float32Array), 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]));
    skin.addJoint(root);
    doc.getRoot().listAnimations().find((a) => a.getName() === 'Run')!.setName('idle');
    doc.getRoot().listAnimations().find((a) => a.getName() === 'Take 001')!.setName('death');
    normaliseUnit(doc, { heightClass: 'normal', face: 0 });
    synthClips(doc, { attack: { synth: { kind: 'attack' } } } as Partial<Record<ClipName, ClipSource>>);
    return { doc, hips };
  }

  it('ignores the held bones of the listed code-made clips when it picks the root joint', async () => {
    const { doc, hips } = await rootedDoc();
    const step = lockDrift(doc, ['death'], undefined, ['attack']);
    expect(step).toMatch(/"Hips".*death/);
    const first = boardAt(doc, 'death', hips, 0);
    for (const t of [1, 2, 3, 4]) {
      const p = boardAt(doc, 'death', hips, t);
      expect(Math.abs(p[0] - first[0])).toBeLessThan(1e-5);
      expect(Math.abs(p[2] - first[2])).toBeLessThan(1e-5);
    }
  });

  it('leaves a listed code-made clip alone: it has no travel to remove', async () => {
    const { doc } = await rootedDoc();
    const attack = doc.getRoot().listAnimations().find((a) => a.getName() === 'attack')!;
    const before = attack.listChannels().map((c) => Array.from(c.getSampler()!.getOutput()!.getArray()!));
    expect(lockDrift(doc, ['attack'], undefined, ['attack'])).toMatch(/nothing to pin/);
    expect(attack.listChannels().map((c) => Array.from(c.getSampler()!.getOutput()!.getArray()!))).toEqual(before);
  });
});
