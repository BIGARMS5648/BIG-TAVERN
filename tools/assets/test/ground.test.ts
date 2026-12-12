import { describe, expect, it } from 'vitest';
import type { Document, Node } from '@gltf-transform/core';
import { makeSampleDocument } from './fixtures/make-sample.js';
import { groundClips, settleClips } from '../src/ground.js';
import { hideParts } from '../src/hide.js';
import { recentreClips } from '../src/recentre.js';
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

/** Adds a clip that moves `node` by `[dx, dy, dz]` from its rest translation at each `[time, dx, dy, dz]` key. */
function addMove(doc: Document, node: Node, name: string, keys: [number, number, number, number][]): void {
  const buffer = doc.getRoot().listBuffers()[0]!;
  const base = node.getTranslation();
  const input = doc.createAccessor().setType('SCALAR').setArray(new Float32Array(keys.map(([t]) => t))).setBuffer(buffer);
  const output = doc.createAccessor().setType('VEC3').setArray(new Float32Array(keys.flatMap(([, dx, dy, dz]) => [base[0] + dx, base[1] + dy, base[2] + dz]))).setBuffer(buffer);
  const sampler = doc.createAnimationSampler().setInterpolation('LINEAR').setInput(input).setOutput(output);
  doc.createAnimation(name).addSampler(sampler).addChannel(doc.createAnimationChannel().setTargetNode(node).setTargetPath('translation').setSampler(sampler));
}

/** The sample without its display base, normalised to 'normal': only the body, centred on x/z, on the floor. */
async function bodyDoc(): Promise<{ doc: Document; unit: Node }> {
  const doc = await makeSampleDocument();
  hideParts(doc, ['display_base']);
  normaliseUnit(doc, { heightClass: 'normal', face: 0 });
  return { doc, unit: doc.getRoot().listNodes().find((n) => n.getName() === 'unit')! };
}

/** The x/z centre of the posed bounds. */
function centre(doc: Document, name: string, t: number): [number, number] {
  const b = posedBounds(doc, name, t);
  return [(b.min[0] + b.max[0]) / 2, (b.min[2] + b.max[2]) / 2];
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

describe('recentreClips', () => {
  const END: [number, number, number, number][] = [[0, 0, 0, 0], [0.5, 0.3, 0.2, -0.1], [1, 0.6, 0.05, -0.2]];

  it('shifts the unit so the last frame is centred on the tile, eased in from the clip start, horizontally only', async () => {
    const { doc, unit } = await bodyDoc();
    addMove(doc, unit, 'death', END);
    const [ex, ez] = centre(doc, 'death', 1);
    expect(ex).toBeCloseTo(0.6, 4);
    expect(ez).toBeCloseTo(-0.2, 4);
    const times = Array.from({ length: 31 }, (_, k) => k / 30);
    const before = times.map((t) => posedBounds(doc, 'death', t));
    const step = recentreClips(doc, ['death']);
    const [lx, lz] = centre(doc, 'death', 1);
    expect(Math.abs(lx)).toBeLessThan(0.002);
    expect(Math.abs(lz)).toBeLessThan(0.002);
    // the first frame is unchanged
    const first = posedBounds(doc, 'death', 0);
    for (let i = 0; i < 3; i++) {
      expect(first.min[i]).toBeCloseTo(before[0]!.min[i]!, 6);
      expect(first.max[i]).toBeCloseTo(before[0]!.max[i]!, 6);
    }
    // the vertical motion is unchanged at every frame
    times.forEach((t, k) => {
      const b = posedBounds(doc, 'death', t);
      expect(b.min[1]).toBeCloseTo(before[k]!.min[1], 6);
      expect(b.max[1]).toBeCloseTo(before[k]!.max[1], 6);
    });
    // eased like the code-made clips (smoothstep): a quarter of the way in, 0.15625 of the shift
    expect(centre(doc, 'death', 0.25)[0]).toBeCloseTo((before[0]!.min[0] + before[0]!.max[0]) / 2 + 0.15 - 0.6 * 0.15625, 3);
    expect(step).toMatch(/^recentre:.*death.*x -0\.600.*z \+?0\.200/);
  });

  it('writes on the top node and leaves other clips alone', async () => {
    const { doc, unit } = await bodyDoc();
    addMove(doc, unit, 'death', END);
    addMove(doc, unit, 'move', END);
    recentreClips(doc, ['death']);
    expect(centre(doc, 'move', 1)[0]).toBeCloseTo(0.6, 4);
    expect(doc.getRoot().listAnimations().find((a) => a.getName() === 'death')!.listChannels().map((c) => c.getTargetNode())).toEqual([unit]);
  });

  it('fails on a clip that does not exist', async () => {
    const { doc } = await bodyDoc();
    expect(() => recentreClips(doc, ['death'])).toThrow(/recentre.*"death"/);
  });
});

describe('settleClips', () => {
  /** A death that ends 0.1 above the floor, dips to 0.02 near its end and rises to 0.15 in between. */
  const FLOAT: [number, number, number, number][] = [[0, 0, 0, 0], [0.4, 0, 0.05, 0], [0.7, 0, 0.15, 0], [0.9, 0, 0.02, 0], [1, 0, 0.1, 0]];

  it('lowers a death that ends 0.1 above the floor onto it, over the second half, never below the floor', async () => {
    const { doc, unit } = await bodyDoc();
    addMove(doc, unit, 'death', FLOAT);
    groundClips(doc, ['death']);
    const before = lowest(doc, 'death');
    expect(before[before.length - 1]).toBeCloseTo(0.1, 4);
    const step = settleClips(doc, ['death']);
    const after = lowest(doc, 'death');
    expect(Math.abs(after[after.length - 1]!)).toBeLessThanOrEqual(0.002);
    expect(Math.min(...after)).toBeGreaterThanOrEqual(-0.005);
    // frames 0..14 (t < 0.5 s, the first half) keep their height
    for (let k = 0; k < 15; k++) expect(after[k]).toBeCloseTo(before[k]!, 6);
    // the second half is lowered: at 0.7 s (frame 21) by 0.1 * smoothstep(0.4)
    expect(after[21]).toBeCloseTo(before[21]! - 0.1 * 0.352, 3);
    expect(step).toMatch(/^settle:.*death 0\.100/);
  });

  it('writes on the same top node as ground, and leaves a clip that ends on the floor alone', async () => {
    const { doc, unit } = await bodyDoc();
    addMove(doc, unit, 'death', FLOAT);
    addMove(doc, unit, 'idle', [[0, 0, 0, 0], [0.5, 0, 0.2, 0], [1, 0, 0, 0]]);
    const idle = doc.getRoot().listAnimations().find((a) => a.getName() === 'idle')!;
    const idleBefore = Array.from(idle.listSamplers()[0]!.getOutput()!.getArray()!);
    const step = settleClips(doc, ['death', 'idle']);
    expect(doc.getRoot().listAnimations().find((a) => a.getName() === 'death')!.listChannels().map((c) => c.getTargetNode())).toEqual([unit]);
    expect(Array.from(idle.listSamplers()[0]!.getOutput()!.getArray()!)).toEqual(idleBefore);
    expect(step).toMatch(/idle 0\.000/);
  });

  it('fails on a clip that does not exist, and does nothing for an empty list', async () => {
    const { doc, unit } = await bodyDoc();
    expect(() => settleClips(doc, ['death'])).toThrow(/settle.*"death"/);
    addMove(doc, unit, 'death', FLOAT);
    const out = doc.getRoot().listAnimations()[0]!.listSamplers()[0]!.getOutput()!;
    const before = Array.from(out.getArray()!);
    expect(settleClips(doc, [])).toMatch(/^settle: no clips/);
    expect(Array.from(out.getArray()!)).toEqual(before);
  });
});

describe('groundIgnore: parts left out of the lowest point of ground and settle', () => {
  /**
   * The body with a prop: node "Grip" holding node "AxeNode" with mesh "Axe", a rigid box that
   * reaches 0.15 (world) below the body, so after normalise the prop stands on the floor and the
   * body's lowest point is 0.15 above it.
   */
  async function propDoc(): Promise<{ doc: Document; unit: Node; axe: Node }> {
    const doc = await makeSampleDocument();
    hideParts(doc, ['display_base']);
    const buffer = doc.getRoot().listBuffers()[0]!;
    const pos: number[] = [];
    for (let i = 0; i < 8; i++) pos.push(i & 1 ? 2.3 : 2.1, i & 2 ? 1.0 : 0.2, i & 4 ? -2.4 : -2.6);
    const prim = doc
      .createPrimitive()
      .setAttribute('POSITION', doc.createAccessor().setType('VEC3').setArray(new Float32Array(pos)).setBuffer(buffer))
      .setIndices(doc.createAccessor().setType('SCALAR').setArray(new Uint16Array([0, 1, 3, 0, 3, 2, 4, 6, 7, 4, 7, 5])).setBuffer(buffer));
    const axe = doc.createNode('AxeNode').setMesh(doc.createMesh('Axe').addPrimitive(prim));
    doc.getRoot().getDefaultScene()!.addChild(doc.createNode('Grip').addChild(axe));
    normaliseUnit(doc, { heightClass: 'normal', face: 0 });
    return { doc, unit: doc.getRoot().listNodes().find((n) => n.getName() === 'unit')!, axe };
  }

  const bodyLow = (doc: Document, axe: Node, t: number): number => posedBounds(doc, 'death', t, new Set([axe])).min[1];

  it('the prop reaches 0.15 below the body in the fixture', async () => {
    const { doc, axe } = await propDoc();
    addMove(doc, doc.getRoot().listNodes().find((n) => n.getName() === 'unit')!, 'death', [[0, 0, 0, 0], [1, 0, 0, 0]]);
    expect(posedBounds(doc, 'death', 1).min[1]).toBeCloseTo(0, 4);
    expect(bodyLow(doc, axe, 1)).toBeCloseTo(0.15, 3);
  });

  it('settles the body to the floor and lets the ignored prop go below it (mesh name or ancestor node name)', async () => {
    for (const name of ['Axe', 'Grip']) {
      const { doc, unit, axe } = await propDoc();
      addMove(doc, unit, 'death', [[0, 0, 0, 0], [1, 0, 0, 0]]);
      groundClips(doc, ['death'], [name]);
      const step = settleClips(doc, ['death'], [name]);
      expect(Math.abs(bodyLow(doc, axe, 1)), name).toBeLessThanOrEqual(0.002);
      expect(posedBounds(doc, 'death', 1).min[1], name).toBeCloseTo(-0.15, 3);
      expect(step).toContain(`"${name}"`);
    }
  });

  it('without the ignore, the prop holds the body up: nothing settles', async () => {
    const { doc, unit, axe } = await propDoc();
    addMove(doc, unit, 'death', [[0, 0, 0, 0], [1, 0, 0, 0]]);
    expect(settleClips(doc, ['death'])).toMatch(/death 0\.000/);
    expect(bodyLow(doc, axe, 1)).toBeCloseTo(0.15, 3);
  });

  it('ground does not lift the model for an ignored prop under the floor', async () => {
    const { doc, unit, axe } = await propDoc();
    addMove(doc, unit, 'death', [[0, 0, -0.1, 0], [1, 0, -0.1, 0]]);
    const step = groundClips(doc, ['death'], ['Axe']);
    expect(bodyLow(doc, axe, 0.5)).toBeCloseTo(0.05, 3);
    expect(step).toMatch(/death \+0\.000.*"Axe"/);
    const plain = await propDoc();
    addMove(plain.doc, plain.unit, 'death', [[0, 0, -0.1, 0], [1, 0, -0.1, 0]]);
    expect(groundClips(plain.doc, ['death'])).toMatch(/death \+0\.100/);
  });

  it('fails naming an ignore name that is no node or mesh of the model', async () => {
    const { doc, unit } = await propDoc();
    addMove(doc, unit, 'death', [[0, 0, 0, 0], [1, 0, 0, 0]]);
    expect(() => groundClips(doc, ['death'], ['Axe', 'Nope'])).toThrow(/groundIgnore.*"Nope"/);
    expect(() => settleClips(doc, ['death'], ['Nope'])).toThrow(/groundIgnore.*"Nope"/);
  });
});
