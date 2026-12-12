import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import * as THREE from 'three';
import type { Animation, Document, Node } from '@gltf-transform/core';
import { buildUnit } from '../src/build.js';
import { createIO } from '../src/io.js';
import { combineRider } from '../src/rider.js';
import { normaliseUnit, posedBounds, sampleChannel } from '../src/normalise.js';
import { DEFAULT_LIMITS } from '../src/config.js';
import { validateManifest } from '../src/manifest.js';
import type { RiderSpec, UnitEntry } from '../src/manifest.js';
import { dropExtraScenes } from '../src/read.js';
import { makeSampleDocument } from './fixtures/make-sample.js';

const FIX = new URL('./fixtures/', import.meta.url).pathname;
let root: string;

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'assets-rider-'));
  mkdirSync(join(root, 'assets/source'), { recursive: true });
  copyFileSync(`${FIX}sample.glb`, join(root, 'assets/source/sample.glb'));
  copyFileSync(`${FIX}big.glb`, join(root, 'assets/source/big.glb'));
});
afterEach(() => rmSync(root, { recursive: true, force: true }));

const SOURCE = { url: 'https://example.org/x', author: 'Test', licence: 'CC0-1.0', licenceQuote: 'CC0', retrieved: '2026-12-12' } as const;
const DEG = Math.PI / 180;

const LEAN = { bone: 'Spine', deg: 20 };
const riderSpec = (over: Partial<RiderSpec> = {}): RiderSpec => ({ unit: 'driver', attach: 'Head', offset: [0, 0.5, 0], scale: 0.5, lean: LEAN, ...over });

/** A machine from the sample file: Run (1 s) idles, Take 001 (4 s) moves, attack and death are code-made; the Spine turns during the attack. */
function machine(over: Partial<UnitEntry> = {}): UnitEntry {
  return {
    id: 'machine',
    kind: 'unit',
    title: 'Machine',
    source: SOURCE,
    file: 'assets/source/sample.glb',
    heightClass: 'normal',
    hide: ['display_base'],
    clips: { idle: 'Run', move: 'Take 001', attack: { synth: { kind: 'attack' } }, death: { synth: { kind: 'death' } } },
    rider: riderSpec(),
    spin: { node: 'Spine', axis: 'y', turns: 3 },
    usedBy: [],
    ...over,
  };
}

/** The rider: the same file, with clips of other lengths (Take 001 is 4 s, Run 1 s). */
function driver(over: Partial<UnitEntry> = {}): UnitEntry {
  return {
    id: 'driver',
    kind: 'unit',
    role: 'rider',
    title: 'Driver',
    source: SOURCE,
    file: 'assets/source/sample.glb',
    heightClass: 'small',
    hide: ['display_base'],
    clips: { idle: 'Take 001', move: 'Run', attack: 'Take 001', death: 'Run' },
    usedBy: [],
    ...over,
  };
}

const riders = (d: UnitEntry = driver()): ReadonlyMap<string, UnitEntry> => new Map([[d.id, d]]);

async function build(m: UnitEntry = machine(), d: UnitEntry = driver(), opts: { limits?: typeof DEFAULT_LIMITS } = {}) {
  expect(() => validateManifest({ version: 1, assets: [m, d] })).not.toThrow();
  return buildUnit(m, { root, riders: riders(d), ...opts });
}

async function readOut(id: string): Promise<Document> {
  return (await createIO()).readBinary(new Uint8Array(readFileSync(join(root, 'assets/units', `${id}.glb`))));
}

const named = (doc: Document, name: string): Node => doc.getRoot().listNodes().find((n) => n.getName() === name)!;
const clipOf = (doc: Document, name: string): Animation => doc.getRoot().listAnimations().find((a) => a.getName() === name)!;
const under = (n: Node, ancestor: Node): boolean => {
  for (let p = n.getParentNode(); p; p = p.getParentNode()) if (p === ancestor) return true;
  return false;
};
function endTime(clip: Animation): number {
  return Math.max(...clip.listSamplers().map((s) => s.getInput()!.getScalar(s.getInput()!.getCount() - 1)));
}
const quat = (v: number[]): THREE.Quaternion => new THREE.Quaternion(v[0], v[1], v[2], v[3]);
/** Angle in degrees between two rotations. */
const angleBetween = (a: THREE.Quaternion, b: THREE.Quaternion): number => (2 * Math.acos(Math.min(1, Math.abs(a.dot(b)))) * 180) / Math.PI;

describe('buildUnit: a machine with a rider', () => {
  it('writes one GLB with one scene root and the rider under the attach node', async () => {
    const r = await build();
    const doc = await readOut('machine');
    expect(doc.getRoot().listScenes()).toHaveLength(1);
    expect(doc.getRoot().listScenes()[0]!.listChildren().map((n) => n.getName())).toEqual(['motion']);
    const rider = named(doc, 'rider');
    const attach = rider.getParentNode()!;
    expect(attach.getName()).toBe('Head');
    expect(under(attach, named(doc, 'unit'))).toBe(true); // the machine's own Head, not the rider's
    expect(r.steps.find((s) => s.startsWith('rider:'))).toMatch(/driver.*Head.*scale 0\.5.*lean.*Spine.*20.*code-made.*spin.*Spine.*3 turn.*code-made/s);
  });

  it('gives every standard clip both the machine channels and the rider channels, at the machine duration', async () => {
    await build();
    const doc = await readOut('machine');
    const rider = named(doc, 'rider');
    const expected = { idle: 1, move: 4, attack: 0.7, death: 0.9 };
    for (const [name, duration] of Object.entries(expected)) {
      const clip = clipOf(doc, name);
      const targets = clip.listChannels().map((c) => c.getTargetNode()!);
      expect(targets.some((n) => under(n, rider)), `${name}: rider channels`).toBe(true);
      expect(targets.some((n) => !under(n, rider)), `${name}: machine channels`).toBe(true);
      expect(endTime(clip), `${name}: duration`).toBeCloseTo(duration, 2);
    }
  });

  it('keeps a clip that only one side has as it is', async () => {
    const d = driver({ clips: { idle: 'Take 001', death: 'Run' } }); // no move or attack on the rider
    await build(machine(), d);
    const doc = await readOut('machine');
    const rider = named(doc, 'rider');
    expect(clipOf(doc, 'move').listChannels().every((c) => !under(c.getTargetNode()!, rider))).toBe(true);
    expect(endTime(clipOf(doc, 'move'))).toBeCloseTo(4, 2);
  });

  it('bends the lean bone forward by deg at the lunge time, and not before or after the attack', async () => {
    await build();
    const doc = await readOut('machine');
    const rider = named(doc, 'rider');
    const spine = doc.getRoot().listNodes().find((n) => n.getName() === 'Spine' && under(n, rider))!;
    const channel = clipOf(doc, 'attack').listChannels().find((c) => c.getTargetNode() === spine && c.getTargetPath() === 'rotation')!;
    // the rider's own spine in Take 001 turns 0 -> 90 deg about X over 4 s; scaled into the 0.7 s attack
    const own = (t: number): THREE.Quaternion => new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), ((t / 0.7) * 90 * DEG));
    for (const [t, lean] of [[0.38, 20], [0, 0], [0.7, 0]] as const) {
      const got = quat(sampleChannel(channel.getSampler()!, 'rotation', t)!);
      expect(Math.abs(angleBetween(got, own(t)) - lean), `t ${t}`).toBeLessThan(1);
    }
    // forward is +Z: leaning pitches the model's up axis toward +Z, i.e. adds to the rotation about +X
    const lunge = quat(sampleChannel(channel.getSampler()!, 'rotation', 0.38)!);
    const lean = lunge.clone().multiply(own(0.38).invert()); // the parent frames are unrotated, so the lean is lunge * own^-1
    expect(lean.x).toBeGreaterThan(0);
  });

  it('turns the spin node turns x 360 degrees over the attack, starting and ending at its own rotation', async () => {
    await build();
    const doc = await readOut('machine');
    const spine = doc.getRoot().listNodes().find((n) => n.getName() === 'Spine' && !under(n, named(doc, 'rider')))!;
    const sampler = clipOf(doc, 'attack').listChannels().find((c) => c.getTargetNode() === spine && c.getTargetPath() === 'rotation')!.getSampler()!;
    const times = sampler.getInput()!;
    let total = 0;
    let prev = quat(sampler.getOutput()!.getElement(0, [0, 0, 0, 1]));
    for (let k = 1; k < times.getCount(); k++) {
      const q = quat(sampler.getOutput()!.getElement(k, [0, 0, 0, 1]));
      const step = angleBetween(prev, q);
      expect(step).toBeLessThan(120); // slerp between keys takes the short way, so keys must not skip a turn
      total += step;
      prev = q;
    }
    expect(Math.abs(total - 1080)).toBeLessThan(2);
    expect(angleBetween(quat(sampler.getOutput()!.getElement(0, [0, 0, 0, 1])), new THREE.Quaternion(...(spine.getRotation() as [number, number, number, number])))).toBeLessThan(0.5);
    // eased: slow at the start and the end, fastest in the middle
    const half = (a: number, b: number): number => angleBetween(quat(sampler.getOutput()!.getElement(a, [0, 0, 0, 1])), quat(sampler.getOutput()!.getElement(b, [0, 0, 0, 1])));
    expect(half(0, 1)).toBeLessThan(half(Math.floor(times.getCount() / 2), Math.floor(times.getCount() / 2) + 1));
  });

  it('spins a machine part without a rider, and says so in the step text', async () => {
    const r = await buildUnit(machine({ rider: undefined }), { root });
    const doc = await readOut('machine');
    const spine = named(doc, 'Spine');
    const sampler = clipOf(doc, 'attack').listChannels().find((c) => c.getTargetNode() === spine && c.getTargetPath() === 'rotation')!.getSampler()!;
    let total = 0;
    let prev = quat(sampler.getOutput()!.getElement(0, [0, 0, 0, 1]));
    for (let k = 1; k < sampler.getInput()!.getCount(); k++) {
      const q = quat(sampler.getOutput()!.getElement(k, [0, 0, 0, 1]));
      total += angleBetween(prev, q);
      prev = q;
    }
    expect(Math.abs(total - 1080)).toBeLessThan(2);
    expect(r.steps.filter((s) => /spin of "Spine" 3 turn\(s\) about y.*attack.*code-made/.test(s))).toHaveLength(1);
  });

  it('fails clearly when a riderless spin names a missing node', async () => {
    await expect(buildUnit(machine({ rider: undefined, spin: { node: 'Nope', axis: 'y', turns: 1 } }), { root })).rejects.toThrow(/spin node "Nope"/);
  });

  it('does not write the rider entry as its own unit, and records only the machine', async () => {
    await build();
    expect(existsSync(join(root, 'assets/units/machine.glb'))).toBe(true);
    expect(existsSync(join(root, 'assets/units/driver.glb'))).toBe(false);
    const report = JSON.parse(readFileSync(join(root, 'assets/build-report.json'), 'utf8')) as Record<string, unknown>;
    expect(Object.keys(report)).toEqual(['machine']);
  });

  it('refuses to build a rider entry on its own', async () => {
    await expect(buildUnit(driver(), { root })).rejects.toThrow(/driver.*rider.*machine/s);
  });

  it('fails clearly on a missing rider entry, attach node, lean bone or spin node', async () => {
    await expect(buildUnit(machine(), { root })).rejects.toThrow(/"driver".*rider/s);
    await expect(buildUnit(machine(), { root, riders: new Map() })).rejects.toThrow(/"driver".*rider/s);
    await expect(build(machine({ rider: riderSpec({ attach: 'Nope' }) }))).rejects.toThrow(/attach node "Nope"/);
    await expect(build(machine({ rider: riderSpec({ lean: { bone: 'Nope', deg: 5 } }) }))).rejects.toThrow(/lean bone "Nope"/);
    await expect(build(machine({ spin: { node: 'Nope', axis: 'y', turns: 1 } }))).rejects.toThrow(/spin node "Nope"/);
  });

  it('builds without lean or spin, and says so in the step text', async () => {
    const r = await build(machine({ rider: riderSpec({ lean: undefined }), spin: undefined }));
    const step = r.steps.find((s) => s.startsWith('rider:'))!;
    expect(step).not.toMatch(/lean|spin/);
  });

  it('builds byte-identically twice', async () => {
    await build();
    const a = readFileSync(join(root, 'assets/units/machine.glb'));
    rmSync(join(root, 'assets/units'), { recursive: true });
    await build();
    expect(Buffer.compare(a, readFileSync(join(root, 'assets/units/machine.glb')))).toBe(0);
  });

  it('simplifies the larger part first, so the rider keeps its triangles', async () => {
    const m = machine({ file: 'assets/source/big.glb' }); // 20,000 triangles
    const r = await build(m, driver());
    expect(r.tris).toBeLessThanOrEqual(DEFAULT_LIMITS.maxTris);
    expect(r.steps.join('\n')).toMatch(/simplify: machine 20000 -> \d+ triangles.*rider/s);
    const doc = await readOut('machine');
    const rider = named(doc, 'rider');
    let riderTris = 0;
    doc.getRoot().listNodes().filter((n) => n.getMesh() && under(n, rider)).forEach((n) => n.getMesh()!.listPrimitives().forEach((p) => (riderTris += p.getIndices()!.getCount() / 3)));
    expect(riderTris).toBe(12);
  });

  it('fits the machine alone: the rider does not change the footprint scale', async () => {
    const alone = await buildUnit(machine({ rider: undefined, spin: undefined }), { root });
    const bare = (await readOut('machine')).getRoot().listNodes().find((n) => n.getName() === 'unit')!.getScale()[0];
    await build();
    const withRider = named(await readOut('machine'), 'unit').getScale()[0];
    expect(withRider).toBeCloseTo(bare, 5);
    expect(alone.tris).toBeLessThan(100);
  });
});

describe('combineRider: placement', () => {
  /** The machine frame is the unit node of the normalised sample, with the whole armature scaled 2x so the attach node is not at scale 1. */
  async function placed(spec: Partial<RiderSpec>): Promise<{ doc: Document; unit: Node; rider: Node; attach: Node }> {
    const doc = await makeSampleDocument();
    dropExtraScenes(doc);
    named(doc, 'Armature').setScale([2, 2, 2]);
    normaliseUnit(doc, { heightClass: 'normal', face: 0 });
    const unit = named(doc, 'unit');
    const riderDoc = await makeSampleDocument();
    dropExtraScenes(riderDoc);
    combineRider(doc, riderDoc, { unit: 'driver', attach: 'Head', offset: [0, 0.5, 0], scale: 0.5, ...spec }, { riderId: 'driver', frame: unit, lungeTime: () => 0.38 });
    return { doc, unit, rider: named(doc, 'rider'), attach: named(doc, 'Head') };
  }
  const relative = (frame: Node, node: Node): THREE.Matrix4 => new THREE.Matrix4().fromArray(frame.getWorldMatrix()).invert().multiply(new THREE.Matrix4().fromArray(node.getWorldMatrix()));

  it('measures offset and scale in the machine model units, whatever scale the attach node carries', async () => {
    const { unit, rider, attach } = await placed({});
    const rel = relative(unit, rider);
    const pos = new THREE.Vector3();
    const q = new THREE.Quaternion();
    const scale = new THREE.Vector3();
    rel.decompose(pos, q, scale);
    const head = new THREE.Vector3().setFromMatrixPosition(relative(unit, attach));
    expect(pos.x).toBeCloseTo(head.x, 5);
    expect(pos.y).toBeCloseTo(head.y + 0.5, 5);
    expect(pos.z).toBeCloseTo(head.z, 5);
    for (const s of scale.toArray()) expect(s).toBeCloseTo(0.5, 5);
  });

  it('applies rotation as [yaw, pitch, roll] degrees about Y, X, Z in the attach frame', async () => {
    const { unit, rider, attach } = await placed({ rotation: [90, 0, 0] });
    const q = new THREE.Quaternion();
    relative(unit, rider).decompose(new THREE.Vector3(), q, new THREE.Vector3());
    const head = new THREE.Quaternion();
    relative(unit, attach).decompose(new THREE.Vector3(), head, new THREE.Vector3());
    const local = head.clone().invert().multiply(q);
    const forward = new THREE.Vector3(0, 0, 1).applyQuaternion(local);
    expect(forward.x).toBeCloseTo(1, 5); // yaw 90 turns +Z to +X
    const pitched = await placed({ rotation: [0, 90, 0] });
    const q2 = new THREE.Quaternion();
    relative(pitched.unit, pitched.rider).decompose(new THREE.Vector3(), q2, new THREE.Vector3());
    const h2 = new THREE.Quaternion();
    relative(pitched.unit, pitched.attach).decompose(new THREE.Vector3(), h2, new THREE.Vector3());
    const up = new THREE.Vector3(0, 1, 0).applyQuaternion(h2.clone().invert().multiply(q2));
    expect(up.z).toBeCloseTo(1, 5); // pitch 90 about +X turns +Y to +Z
  });

  it('keeps the rider inside the document: one buffer, materials and skins of both', async () => {
    const { doc } = await placed({});
    expect(doc.getRoot().listBuffers()).toHaveLength(1);
    expect(doc.getRoot().listSkins()).toHaveLength(2);
    expect(doc.getRoot().listScenes()).toHaveLength(1);
    expect(posedBounds(doc, 'Run', 0).max[1]).toBeGreaterThan(posedBounds(doc, 'Run', 0).min[1]);
  });
});
