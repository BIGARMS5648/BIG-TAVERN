import { describe, expect, it } from 'vitest';
import type { Document, Node } from '@gltf-transform/core';
import { makeSampleDocument } from './fixtures/make-sample.js';
import { groundClips } from '../src/ground.js';
import { lockDrift } from '../src/lock-root.js';
import { normaliseUnit, posedBounds } from '../src/normalise.js';
import { synthClips } from '../src/synth.js';
import type { ClipName, ClipSource } from '../src/manifest.js';

const FPS = 30;

/** The sample model normalised to 'normal' (1.15 tall, on the floor); `unit` is the top node. */
async function unitDoc(): Promise<{ doc: Document; unit: Node }> {
  const doc = await makeSampleDocument();
  normaliseUnit(doc, { heightClass: 'normal', face: 0 });
  return { doc, unit: doc.getRoot().listNodes().find((n) => n.getName() === 'unit')! };
}

/** Adds a clip that moves `node` along y: keys `[time, dy]` added to the node's rest translation. */
function addDip(doc: Document, node: Node, name: string, keys: [number, number][]): void {
  const buffer = doc.getRoot().listBuffers()[0]!;
  const base = node.getTranslation();
  const input = doc.createAccessor().setType('SCALAR').setArray(new Float32Array(keys.map(([t]) => t))).setBuffer(buffer);
  const output = doc.createAccessor().setType('VEC3').setArray(new Float32Array(keys.flatMap(([, dy]) => [base[0], base[1] + dy, base[2]]))).setBuffer(buffer);
  const sampler = doc.createAnimationSampler().setInterpolation('LINEAR').setInput(input).setOutput(output);
  doc.createAnimation(name).addSampler(sampler).addChannel(doc.createAnimationChannel().setTargetNode(node).setTargetPath('translation').setSampler(sampler));
}

function duration(doc: Document, name: string): number {
  const a = doc.getRoot().listAnimations().find((x) => x.getName() === name)!;
  return Math.max(...a.listSamplers().map((s) => s.getInput()!.getScalar(s.getInput()!.getCount() - 1)));
}

/** Lowest y of the posed model at every frame of the clip (30 fps, plus its end). */
function lowest(doc: Document, name: string): number[] {
  const d = duration(doc, name);
  const out: number[] = [];
  for (let k = 0; k / FPS < d - 1e-6; k++) out.push(posedBounds(doc, name, k / FPS).min[1]);
  out.push(posedBounds(doc, name, d).min[1]);
  return out;
}

describe('groundClips', () => {
  it('lifts a death that sinks 0.1 below the floor to the floor, at every frame', async () => {
    const { doc, unit } = await unitDoc();
    addDip(doc, unit, 'death', [[0, 0], [0.4, 0], [1, -0.1]]);
    expect(Math.min(...lowest(doc, 'death'))).toBeCloseTo(-0.1, 3);
    groundClips(doc, ['death']);
    const low = lowest(doc, 'death');
    expect(Math.min(...low)).toBeGreaterThanOrEqual(-0.001);
    // it lifts exactly to the floor where it sank, not into the air
    expect(low[low.length - 1]).toBeLessThan(0.001);
  });

  it('never lowers a frame and leaves frames away from the dip exactly as they were', async () => {
    const { doc, unit } = await unitDoc();
    addDip(doc, unit, 'death', [[0, 0], [0.5, 0], [1, -0.1]]);
    const before = lowest(doc, 'death');
    groundClips(doc, ['death']);
    const after = lowest(doc, 'death');
    after.forEach((y, k) => expect(y).toBeGreaterThanOrEqual(before[k]! - 1e-6));
    // frames 0..9 (t <= 0.3 s) are well before the dip starts at 0.5 s and the smoothing reach
    for (let k = 0; k <= 9; k++) expect(after[k]).toBeCloseTo(before[k]!, 6);
  });

  it('does not touch a clip that stays at or above the floor', async () => {
    const { doc, unit } = await unitDoc();
    addDip(doc, unit, 'idle', [[0, 0], [0.5, 0.2], [1, 0]]);
    const clip = doc.getRoot().listAnimations().find((a) => a.getName() === 'idle')!;
    const before = Array.from(clip.listSamplers()[0]!.getOutput()!.getArray()!);
    const step = groundClips(doc, ['idle']);
    expect(clip.listChannels()).toHaveLength(1);
    expect(Array.from(clip.listSamplers()[0]!.getOutput()!.getArray()!)).toEqual(before);
    expect(step).toMatch(/idle.*0\b/s);
  });

  it('writes the lift on the motion node when there is one, and on unit otherwise', async () => {
    const { doc, unit } = await unitDoc();
    addDip(doc, unit, 'plain', [[0, 0], [1, -0.1]]);
    groundClips(doc, ['plain']);
    expect(doc.getRoot().listAnimations().find((a) => a.getName() === 'plain')!.listChannels().map((c) => c.getTargetNode())).toEqual([unit]);

    const synth = await unitDoc();
    const death = { synth: { kind: 'death', liftFrac: 0 } } as ClipSource;
    synthClips(synth.doc, { death } as Partial<Record<ClipName, ClipSource>>);
    const motion = synth.doc.getRoot().listNodes().find((n) => n.getName() === 'motion')!;
    const channels = synth.doc.getRoot().listAnimations().find((a) => a.getName() === 'death')!.listChannels();
    expect(channels.every((c) => c.getTargetNode() === motion)).toBe(true);
    groundClips(synth.doc, ['death']);
    const after = synth.doc.getRoot().listAnimations().find((a) => a.getName() === 'death')!.listChannels();
    expect(after.every((c) => c.getTargetNode() === motion)).toBe(true);
  });

  it('defaults to every clip, and says the largest lift per clip', async () => {
    const { doc, unit } = await unitDoc();
    addDip(doc, unit, 'death', [[0, 0], [1, -0.1]]);
    addDip(doc, unit, 'move', [[0, 0], [1, -0.04]]);
    const step = groundClips(doc);
    expect(step).toMatch(/^ground:/);
    expect(step).toMatch(/death \+0\.100/);
    expect(step).toMatch(/move \+0\.040/);
    expect(Math.min(...lowest(doc, 'death'), ...lowest(doc, 'move'))).toBeGreaterThanOrEqual(-0.001);
  });

  it('fails on a clip that does not exist', async () => {
    const { doc } = await unitDoc();
    expect(() => groundClips(doc, ['death'])).toThrow(/"death"/);
  });
});

describe('lockDrift', () => {
  it('keeps the root joint over its start in x and z through the clip, and keeps its height', async () => {
    const doc = await makeSampleDocument();
    const hips = doc.getRoot().listNodes().find((n) => n.getName() === 'Hips')!;
    const out = (name: string) => doc.getRoot().listAnimations().find((a) => a.getName() === name)!.listChannels().find((c) => c.getTargetNode() === hips && c.getTargetPath() === 'translation')!.getSampler()!.getOutput()!;
    const before = out('Take 001').getElement(2, [0, 0, 0]);
    expect(before[0]).not.toBeCloseTo(out('Take 001').getElement(0, [0, 0, 0])[0]!, 3); // it does travel
    const step = lockDrift(doc, ['Take 001']);
    const o = out('Take 001');
    const first = o.getElement(0, [0, 0, 0]);
    for (let k = 0; k < o.getCount(); k++) {
      const v = o.getElement(k, [0, 0, 0]);
      expect(v[0]).toBeCloseTo(first[0]!, 6);
      expect(v[2]).toBeCloseTo(first[2]!, 6);
    }
    expect(o.getElement(2, [0, 0, 0])[1]).toBeCloseTo(before[1]!, 6);
    expect(step).toMatch(/lockDrift.*Hips.*Take 001/);
  });

  it('skips a clip without root translation, and fails on a missing clip', async () => {
    const doc = await makeSampleDocument();
    const synthLike = doc.createAnimation('death');
    void synthLike;
    expect(lockDrift(doc, ['death'])).toMatch(/no travel|nothing/);
    expect(() => lockDrift(doc, ['nope'])).toThrow(/"nope"/);
  });
});
