import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { Document } from '@gltf-transform/core';
import type { Node } from '@gltf-transform/core';
import { createIO } from '../src/io.js';
import { retargetClips } from '../src/retarget.js';
import type { ClipLibrary } from '../src/retarget.js';
import { resolveRigBones } from '../src/rig.js';
import type { RigSpec, UnitEntry } from '../src/manifest.js';
import { LEGS_BONES } from './fixtures/make-rigs.js';

const FIX = new URL('./fixtures/', import.meta.url).pathname;
const C45 = Math.SQRT1_2;

async function load(name: string): Promise<Document> {
  return (await createIO()).read(`${FIX}${name}`);
}

async function libraries(): Promise<Map<string, ClipLibrary>> {
  return new Map([['lib', { id: 'lib', doc: await load('library.glb'), rig: { family: 'rigify' } }]]);
}

type Unit = Pick<UnitEntry, 'clips' | 'rig'>;
const HUMANIK: RigSpec = { family: 'humanik' };
const take = (seq: string[], mirror?: boolean) => ({ retarget: { lib: 'lib', seq, ...(mirror === undefined ? {} : { mirror }) } });

function node(doc: Document, name: string): Node {
  const n = doc.getRoot().listNodes().find((x) => x.getName() === name);
  if (!n) throw new Error(`no node ${name}`);
  return n;
}

function anim(doc: Document, name: string) {
  const a = doc.getRoot().listAnimations().find((x) => x.getName() === name);
  if (!a) throw new Error(`no animation ${name}`);
  return a;
}

/** World matrices at one key (frame) of a clip, without changing the document. */
function worldAt(doc: Document, clip: string, frame: number): (name: string) => THREE.Matrix4 {
  const over = new Map<Node, Partial<Record<'translation' | 'rotation' | 'scale', number[]>>>();
  for (const c of anim(doc, clip).listChannels()) {
    const n = c.getTargetNode()!;
    const out = c.getSampler()!.getOutput()!;
    const v = out.getElement(Math.min(frame, out.getCount() - 1), new Array<number>(out.getElementSize()).fill(0));
    over.set(n, { ...over.get(n), [c.getTargetPath()!]: v });
  }
  const local = (n: Node): THREE.Matrix4 => {
    const o = over.get(n) ?? {};
    return new THREE.Matrix4().compose(
      new THREE.Vector3(...(o.translation ?? n.getTranslation())),
      new THREE.Quaternion(...(o.rotation ?? n.getRotation())),
      new THREE.Vector3(...(o.scale ?? n.getScale())),
    );
  };
  const world = (n: Node): THREE.Matrix4 => {
    const p = n.getParentNode();
    return p ? world(p).multiply(local(n)) : local(n);
  };
  return (name) => world(node(doc, name));
}

const pos = (m: THREE.Matrix4): THREE.Vector3 => new THREE.Vector3().setFromMatrixPosition(m);
function dir(w: (name: string) => THREE.Matrix4, from: string, to: string): THREE.Vector3 {
  return pos(w(to)).sub(pos(w(from))).normalize();
}
const angleDeg = (a: THREE.Vector3, b: THREE.Vector3): number => (a.angleTo(b) * 180) / Math.PI;

/**
 * Lowest skinned vertex y at one key of a clip, over the vertices whose (dominant) joint passes
 * `keep`; world = sum_k w_k * J_k * IBM_k * v.
 */
function lowestVertexY(doc: Document, clip: string, frame: number, keep: (joint: string) => boolean): number {
  const w = worldAt(doc, clip, frame);
  let lo = Infinity;
  for (const n of doc.getRoot().listNodes()) {
    const skin = n.getSkin();
    if (!skin || !n.getMesh()) continue;
    const joints = skin.listJoints();
    const ibm = skin.getInverseBindMatrices()!;
    const mats = joints.map((j, i) => w(j.getName()).multiply(new THREE.Matrix4().fromArray(ibm.getElement(i, new Array<number>(16).fill(0)))));
    for (const p of n.getMesh()!.listPrimitives()) {
      const P = p.getAttribute('POSITION')!;
      const J = p.getAttribute('JOINTS_0')!;
      const W = p.getAttribute('WEIGHTS_0')!;
      for (let i = 0; i < P.getCount(); i++) {
        const jv = J.getElement(i, [0, 0, 0, 0]);
        const wv = W.getElement(i, [0, 0, 0, 0]);
        if (!keep(joints[jv[0]!]!.getName())) continue;
        const v = new THREE.Vector3(...P.getElement(i, [0, 0, 0]));
        let y = 0;
        for (let k = 0; k < 4; k++) if (wv[k]! > 0) y += wv[k]! * v.clone().applyMatrix4(mats[jv[k]!]!).y;
        lo = Math.min(lo, y);
      }
    }
  }
  return lo;
}

const LEFT_FOOT = (j: string) => /LeftFoot|LeftToeBase/.test(j);
const RIGHT_FOOT = (j: string) => /RightFoot|RightToeBase/.test(j);
const NOT_FEET = (j: string) => !/Foot|ToeBase/.test(j);
/** Target height: the bind-pose skinned vertices span y 0 .. 1.45. */
const TARGET_HEIGHT = 1.45;

function frames(doc: Document, clip: string): number {
  return anim(doc, clip).listSamplers()[0]!.getInput()!.getCount();
}

describe('resolveRigBones', () => {
  it('matches family presets after stripping a numeric suffix, on skin joints only', async () => {
    const doc = await load('humanoid.glb');
    const bones = resolveRigBones(doc, HUMANIK);
    expect(bones.get('hips')?.getName()).toBe('Character1_Hips_01');
    expect(bones.get('head')?.getName()).toBe('Character1_Head_00');
    expect(bones.get('upperArmR')?.getName()).toBe('Character1_RightArm_02');
    expect(bones.get('toesL')?.getName()).toBe('Character1_LeftToeBase_08');
    expect(bones.has('thumb1L')).toBe(false);
  });

  it('matches preset names that end in digits themselves (unreal spine_01), with or without a suffix', () => {
    for (const suffix of ['', '_7']) {
      const doc = new Document();
      const skin = doc.createSkin('Skin');
      const joint = (name: string, parent?: Node): Node => {
        const n = doc.createNode(`${name}${suffix}`);
        skin.addJoint(n);
        return parent ? (parent.addChild(n), n) : n;
      };
      const pelvis = joint('pelvis');
      doc.createScene('s').addChild(pelvis);
      ['spine_01', 'spine_02', 'spine_03', 'neck_01', 'Head'].reduce((parent, name) => joint(name, parent), pelvis);
      for (const s of ['l', 'r']) joint(`foot_${s}`, joint(`calf_${s}`, joint(`thigh_${s}`, pelvis)));
      const bones = resolveRigBones(doc, { family: 'unreal' });
      expect((['spine', 'chest', 'upperChest', 'neck'] as const).map((c) => bones.get(c)?.getName())).toEqual(
        ['spine_01', 'spine_02', 'spine_03', 'neck_01'].map((n) => `${n}${suffix}`),
      );
    }
  });

  it('lets exact bone names override or complete the preset', async () => {
    const doc = await load('humanoid.glb');
    const bones = resolveRigBones(doc, { family: 'humanik', bones: { head: 'Head_Top_end' } });
    expect(bones.get('head')?.getName()).toBe('Head_Top_end');
    const exact = resolveRigBones(await load('legs.glb'), { bones: LEGS_BONES });
    expect(exact.get('upperLegR')?.getName()).toBe('R.Thigh');
    expect([...exact.keys()].sort()).toEqual(Object.keys(LEGS_BONES).sort());
  });

  it('fails clearly when the model lacks a required bone or an exact name', async () => {
    const doc = await load('humanoid.glb');
    expect(() => resolveRigBones(doc, { family: 'rigify' })).toThrow(/does not resolve hips.*DEF-hips/s);
    expect(() => resolveRigBones(doc, { family: 'humanik', bones: { head: 'Nope_01' } })).toThrow(/head.*"Nope_01"/s);
  });
});

describe('retargetClips', () => {
  it('align: the target upper arm follows the source direction within 2 degrees', async () => {
    const doc = await load('humanoid.glb');
    const r = retargetClips(doc, { clips: { idle: take(['Raise']) }, rig: HUMANIK }, await libraries());
    expect(r.animations.map((a) => a.getName())).toEqual(['idle']);
    expect(frames(doc, 'idle')).toBe(31);
    for (const [frame, deg] of [[0, 0], [15, 45], [30, 90]] as const) {
      const w = worldAt(doc, 'idle', frame);
      const want = new THREE.Vector3(Math.cos((deg * Math.PI) / 180), Math.sin((deg * Math.PI) / 180), 0);
      expect(angleDeg(dir(w, 'Character1_LeftArm_02', 'Character1_LeftForeArm_04'), want)).toBeLessThan(2);
    }
  });

  it('delta: the target keeps its rest offset and adds the source motion', async () => {
    const doc = await load('humanoid.glb');
    retargetClips(doc, { clips: { idle: take(['Raise']) }, rig: { family: 'humanik', modes: { arms: 'delta' } } }, await libraries());
    const rest = new THREE.Vector3(C45, -C45, 0);
    expect(angleDeg(dir(worldAt(doc, 'idle', 0), 'Character1_LeftArm_02', 'Character1_LeftForeArm_04'), rest)).toBeLessThan(2);
    const raised = rest.clone().applyAxisAngle(new THREE.Vector3(0, 0, 1), Math.PI / 2);
    expect(angleDeg(dir(worldAt(doc, 'idle', 30), 'Character1_LeftArm_02', 'Character1_LeftForeArm_04'), raised)).toBeLessThan(2);
  });

  it('mirror: the source left arm drives the target right arm', async () => {
    const doc = await load('humanoid.glb');
    retargetClips(doc, { clips: { attack: take(['Raise'], true) }, rig: HUMANIK }, await libraries());
    const w0 = worldAt(doc, 'attack', 0);
    const w1 = worldAt(doc, 'attack', 30);
    expect(angleDeg(dir(w0, 'Character1_RightArm_02', 'Character1_RightForeArm_04'), new THREE.Vector3(-1, 0, 0))).toBeLessThan(2);
    expect(angleDeg(dir(w1, 'Character1_RightArm_02', 'Character1_RightForeArm_04'), new THREE.Vector3(0, 1, 0))).toBeLessThan(2);
    expect(angleDeg(dir(w1, 'Character1_LeftArm_02', 'Character1_LeftForeArm_04'), new THREE.Vector3(1, 0, 0))).toBeLessThan(2);
  });

  it('scales the hips translation by the hip-height (leg) ratio', async () => {
    const doc = await load('humanoid.glb');
    retargetClips(doc, { clips: { idle: take(['Shift']) }, rig: HUMANIK }, await libraries());
    // Hip height above the lowest foot joint (the toes): target 0.80 - 0.02, source 1.00 - 0.02.
    const k = 0.78 / 0.98;
    const moved = pos(worldAt(doc, 'idle', 30)('Character1_Hips_01')).sub(pos(worldAt(doc, 'idle', 0)('Character1_Hips_01')));
    expect(moved.toArray()).toEqual([0.06 * k, 0.03 * k, 0.12 * k].map((x) => expect.closeTo(x, 3)));
    const ch = anim(doc, 'idle').listChannels().filter((c) => c.getTargetPath() === 'translation');
    expect(ch.map((c) => c.getTargetNode()!.getName())).toEqual(['Character1_Hips_01']);
  });

  it("foot planting keeps a planted foot's lowest vertex within 1% of height of the floor", async () => {
    // Crouch: the source keeps both feet planted (its lowest foot vertex stays at y = 0) while the
    // knees bend. The target's bigger pelvis and other leg lengths make plain FK lift or sink them.
    const doc = await load('humanoid.glb');
    retargetClips(doc, { clips: { idle: take(['Crouch']) }, rig: HUMANIK }, await libraries());
    const n = frames(doc, 'idle');
    expect(n).toBe(61);
    let worst = 0;
    for (let f = 0; f < n; f++) worst = Math.max(worst, Math.abs(lowestVertexY(doc, 'idle', f, LEFT_FOOT)));
    expect(worst).toBeLessThan(0.01 * TARGET_HEIGHT);
  });

  it('foot planting with a walk-like swing: the stance foot stays on the floor while the swing foot rises', async () => {
    const doc = await load('humanoid.glb');
    retargetClips(doc, { clips: { move: take(['Step']) }, rig: HUMANIK }, await libraries());
    const n = frames(doc, 'move');
    expect(n).toBe(61);
    let stance = 0;
    let swing = 0;
    for (let f = 0; f < n; f++) {
      stance = Math.max(stance, Math.abs(lowestVertexY(doc, 'move', f, LEFT_FOOT)));
      swing = Math.max(swing, lowestVertexY(doc, 'move', f, RIGHT_FOOT));
    }
    expect(stance).toBeLessThan(0.01 * TARGET_HEIGHT);
    expect(swing).toBeGreaterThan(0.05 * TARGET_HEIGHT); // the swing foot really leaves the floor
    expect(Math.abs(lowestVertexY(doc, 'move', 0, RIGHT_FOOT))).toBeLessThan(0.01 * TARGET_HEIGHT);
  });

  it('floor clamp: no non-foot vertex goes below the floor', async () => {
    // Fall: the source lies down on its back; the target's thick pelvis would sink into the floor.
    const doc = await load('humanoid.glb');
    const r = retargetClips(doc, { clips: { death: take(['Fall']) }, rig: HUMANIK }, await libraries());
    let lowest = Infinity;
    for (let f = 0; f < frames(doc, 'death'); f++) lowest = Math.min(lowest, lowestVertexY(doc, 'death', f, NOT_FEET));
    expect(lowest).toBeGreaterThan(-1e-4);
    expect(r.log).toMatch(/body raised [1-9]/);
  });

  /** Moves every vertex dominated by a left-foot joint onto the left lower leg, so the foot has no vertices. */
  function stripLeftFoot(doc: Document): void {
    for (const n of doc.getRoot().listNodes()) {
      const skin = n.getSkin();
      if (!skin || !n.getMesh()) continue;
      const names = skin.listJoints().map((j) => j.getName());
      const shin = names.indexOf('Character1_LeftLeg_06');
      for (const p of n.getMesh()!.listPrimitives()) {
        const J = p.getAttribute('JOINTS_0')!;
        for (let i = 0; i < J.getCount(); i++) {
          const jv = J.getElement(i, [0, 0, 0, 0]);
          J.setElement(i, jv.map((j) => (LEFT_FOOT(names[j]!) ? shin : j)));
        }
      }
    }
  }

  it('skips planting a leg whose foot has no vertices, keeps the floor clamp and says so', async () => {
    const doc = await load('humanoid.glb');
    stripLeftFoot(doc);
    const r = retargetClips(doc, { clips: { idle: take(['Crouch']), death: take(['Fall']) }, rig: HUMANIK }, await libraries());
    expect(r.log).toMatch(/warning: footL has no skinned vertices, so leg L is not planted/);
    expect(r.animations.map((a) => a.getName()).sort()).toEqual(['death', 'idle']);
    // the unplanted leg's geometry is clamped to the floor too: nothing goes below it in the crouch
    let low = Infinity;
    for (let f = 0; f < frames(doc, 'idle'); f++) low = Math.min(low, lowestVertexY(doc, 'idle', f, () => true));
    expect(low).toBeGreaterThan(-0.01 * TARGET_HEIGHT);
    // the body stays above the floor in the fall
    let lowest = Infinity;
    for (let f = 0; f < frames(doc, 'death'); f++) lowest = Math.min(lowest, lowestVertexY(doc, 'death', f, NOT_FEET));
    expect(lowest).toBeGreaterThan(-1e-4);
  });

  it('writes unit quaternions when a mapped child sits exactly on its parent (zero bone direction)', async () => {
    // Rigs from CAT or similar tools put the spine joint on the hips joint. The bone direction is then
    // undefined; it must fall back to the delta rest correction instead of writing a degenerate rotation.
    const doc = await load('humanoid.glb');
    node(doc, 'Character1_Spine_019').setTranslation([0, 0, 0]);
    retargetClips(doc, { clips: { move: take(['Step']) }, rig: { ...HUMANIK, rest: 'nodes' } }, await libraries());
    let worst = 0;
    for (const c of anim(doc, 'move').listChannels()) {
      if (c.getTargetPath() !== 'rotation') continue;
      const out = c.getSampler()!.getOutput()!;
      for (let i = 0; i < out.getCount(); i++) worst = Math.max(worst, Math.abs(Math.hypot(...out.getElement(i, [0, 0, 0, 0])) - 1));
    }
    expect(worst).toBeLessThan(1e-4);
  });

  it("warns when rest 'bind' changes the model's size against its node pose", async () => {
    // A file whose node pose is not its bind pose (here: the hips node scaled by 2, as scale-compensated exports do)
    // shows its own clips at the node-pose size and retargeted clips at the bind-pose size.
    const doc = await load('humanoid.glb');
    node(doc, 'Character1_Hips_01').setScale([2, 2, 2]);
    const r = retargetClips(doc, { clips: { idle: take(['Raise']) }, rig: HUMANIK }, await libraries());
    expect(r.log).toMatch(/warning: rest 'bind' makes the model [\d.]+ x its node-pose height.*rig.rest to 'nodes'/);
    const fine = retargetClips(await load('humanoid.glb'), { clips: { idle: take(['Raise']) }, rig: HUMANIK }, await libraries());
    expect(fine.log).not.toMatch(/warning: rest 'bind'/);
  });

  it('plays a sequence of takes back to back at 30 fps', async () => {
    const doc = await load('humanoid.glb');
    retargetClips(doc, { clips: { cast: take(['Raise', 'Shift']) }, rig: HUMANIK }, await libraries());
    const input = anim(doc, 'cast').listSamplers()[0]!.getInput()!;
    expect(input.getCount()).toBe(61);
    expect(input.getScalar(60)).toBeCloseTo(2, 6);
    expect(input.getScalar(1)).toBeCloseTo(1 / 30, 6);
  });

  it('writes rotation channels on every mapped joint and leaves the rest alone', async () => {
    const doc = await load('humanoid.glb');
    retargetClips(doc, { clips: { idle: take(['Raise']) }, rig: HUMANIK }, await libraries());
    const rotated = anim(doc, 'idle')
      .listChannels()
      .filter((c) => c.getTargetPath() === 'rotation')
      .map((c) => c.getTargetNode()!.getName());
    expect(rotated).toHaveLength(22);
    expect(rotated).toContain('Character1_LeftShoulder_07');
    expect(rotated).not.toContain('Gear_joint_22');
    expect(rotated).not.toContain('Head_Top_end');
  });

  it('gives a legs-only target (rigid parts, no skinned mesh) leg motion without errors', async () => {
    const doc = await load('legs.glb');
    retargetClips(doc, { clips: { move: take(['Swing']) }, rig: { bones: LEGS_BONES } }, await libraries());
    const channels = anim(doc, 'move').listChannels();
    const names = channels.filter((c) => c.getTargetPath() === 'rotation').map((c) => c.getTargetNode()!.getName());
    expect(names.sort()).toEqual(Object.values(LEGS_BONES).sort());
    for (const c of channels) expect(Array.from(c.getSampler()!.getOutput()!.getArray()!).every(Number.isFinite)).toBe(true);
    const thigh = (f: number) => dir(worldAt(doc, 'move', f), 'L.Thigh', 'L.Shin');
    expect(angleDeg(thigh(0), thigh(15))).toBeGreaterThan(15);
  });

  it("rig.hipsRotation 'none' drops the hips rotation channel, keeps its translation and keeps the legs moving", async () => {
    const rotations = (doc: Document, clip: string) => anim(doc, clip).listChannels().filter((c) => c.getTargetPath() === 'rotation').map((c) => c.getTargetNode()!.getName());
    const run = async (hipsRotation?: 'full' | 'none') => {
      const doc = await load('legs.glb');
      retargetClips(doc, { clips: { move: take(['Swing']) }, rig: { bones: LEGS_BONES, ...(hipsRotation ? { hipsRotation } : {}) } }, await libraries());
      return doc;
    };
    expect(rotations(await run(), 'move')).toContain('Body');
    expect(rotations(await run('full'), 'move')).toContain('Body');
    const doc = await run('none');
    expect(rotations(doc, 'move').sort()).toEqual(Object.values(LEGS_BONES).filter((n) => n !== 'Body').sort());
    const translated = anim(doc, 'move').listChannels().filter((c) => c.getTargetPath() === 'translation').map((c) => c.getTargetNode()!.getName());
    expect(translated).toEqual(['Body']);
    const thigh = (f: number) => dir(worldAt(doc, 'move', f), 'L.Thigh', 'L.Shin');
    expect(angleDeg(thigh(0), thigh(15))).toBeGreaterThan(15);
  });

  it('keeps the hull at its rest rotation with hipsRotation none while the library hips turn', async () => {
    const doc = await load('humanoid.glb');
    retargetClips(doc, { clips: { death: take(['Fall']) }, rig: { family: 'humanik', hipsRotation: 'none' } }, await libraries());
    const hipsRot = anim(doc, 'death').listChannels().filter((c) => c.getTargetNode()!.getName() === 'Character1_Hips_01' && c.getTargetPath() === 'rotation');
    expect(hipsRot).toHaveLength(0);
    // the spine still follows the library's tipping body through the unrotated hips
    const spineDir = (f: number) => dir(worldAt(doc, 'death', f), 'Character1_Spine_019', 'Character1_Spine1_020');
    expect(angleDeg(spineDir(0), spineDir(30))).toBeGreaterThan(60);
  });

  it('fails loudly, naming the unit, when the left leg is not at larger X than the right', async () => {
    const doc = await load('legs.glb');
    const swapped = { ...LEGS_BONES, upperLegL: 'R.Thigh', lowerLegL: 'R.Shin', footL: 'R.Foot', toesL: 'R.Toe', upperLegR: 'L.Thigh', lowerLegR: 'L.Shin', footR: 'L.Foot', toesR: 'L.Toe' };
    const libs = await libraries();
    expect(() => retargetClips(doc, { id: 'odd-walker', clips: { move: take(['Swing']) }, rig: { bones: swapped } }, libs)).toThrow(/"odd-walker".*left.*X/s);
    const ok = await load('legs.glb');
    expect(() => retargetClips(ok, { id: 'odd-walker', clips: { move: take(['Swing']) }, rig: { bones: LEGS_BONES } }, libs)).not.toThrow();
  });

  it('measures the stride scale per library: a library without the move clip keeps H = k', async () => {
    const doc = await load('humanoid.glb');
    const libs = await libraries();
    libs.set('lib2', { id: 'lib2', doc: await load('library.glb'), rig: { family: 'rigify' } });
    const log = retargetClips(
      doc,
      { clips: { move: take(['Swing']), idle: { retarget: { lib: 'lib2', seq: ['Raise'] } } }, rig: HUMANIK },
      libs,
    ).log;
    const h = (lib: string) => {
      const m = new RegExp(`${lib} k=([\\d.]+) \\(leg [\\d.]+\\) H=([\\d.]+)`).exec(log);
      if (!m) throw new Error(`no ratios for ${lib} in: ${log}`);
      return { k: Number(m[1]), H: Number(m[2]) };
    };
    expect(h('lib').H).not.toBeCloseTo(h('lib').k, 3); // the move library's H is measured
    expect(h('lib2').H).toBeCloseTo(h('lib2').k, 3); // the other library is not given it
  });

  it('attach also works for a prop that sits directly under the scene', async () => {
    const doc = await load('humanoid.glb');
    const gear = node(doc, 'Gear_joint_22');
    const restWorld = new THREE.Matrix4().fromArray(gear.getWorldMatrix());
    gear.getParentNode()?.removeChild(gear);
    doc.getRoot().listScenes()[0]!.addChild(gear);
    retargetClips(doc, { clips: { idle: take(['Raise']) }, rig: { family: 'humanik', attach: { Gear_joint_22: 'upperChest' } } }, await libraries());
    expect(gear.getParentNode()?.getName()).toBe('Character1_Spine2_021');
    expect(doc.getRoot().listScenes()[0]!.listChildren()).not.toContain(gear);
    new THREE.Matrix4().fromArray(gear.getWorldMatrix()).elements.forEach((v, i) => expect(v).toBeCloseTo(restWorld.elements[i]!, 5));
  });

  it('leaves materials, textures and extensions untouched', async () => {
    const doc = await load('humanoid.glb');
    const before = {
      materials: doc.getRoot().listMaterials().map((m) => [m.getName(), m.getBaseColorTexture(), m.getRoughnessFactor()]),
      images: doc.getRoot().listTextures().map((t) => Buffer.from(t.getImage()!).toString('base64')),
      extensions: doc.getRoot().listExtensionsUsed().map((e) => e.extensionName),
      meshes: doc.getRoot().listMeshes().length,
    };
    retargetClips(doc, { clips: { idle: take(['Raise']) }, rig: HUMANIK }, await libraries());
    expect(doc.getRoot().listMaterials().map((m) => [m.getName(), m.getBaseColorTexture(), m.getRoughnessFactor()])).toEqual(before.materials);
    expect(doc.getRoot().listTextures().map((t) => Buffer.from(t.getImage()!).toString('base64'))).toEqual(before.images);
    expect(doc.getRoot().listExtensionsUsed().map((e) => e.extensionName)).toEqual(before.extensions);
    expect(doc.getRoot().listMeshes()).toHaveLength(before.meshes);
  });

  it('attach re-parents a root-rigged prop under a bone and keeps its rest transform', async () => {
    const doc = await load('humanoid.glb');
    const restWorld = new THREE.Matrix4().fromArray(node(doc, 'Gear_joint_22').getWorldMatrix());
    retargetClips(doc, { clips: { idle: take(['Raise']) }, rig: { family: 'humanik', attach: { Gear_joint_22: 'upperChest' } } }, await libraries());
    expect(node(doc, 'Gear_joint_22').getParentNode()?.getName()).toBe('Character1_Spine2_021');
    const after = new THREE.Matrix4().fromArray(node(doc, 'Gear_joint_22').getWorldMatrix());
    after.elements.forEach((v, i) => expect(v).toBeCloseTo(restWorld.elements[i]!, 5));
  });

  it("rest 'take0' uses the first key of the model's first take as the rest pose", async () => {
    const doc = await load('humanoid.glb');
    const first = anim(doc, 'Take 001').listChannels()[0]!.getSampler()!.getOutput()!.getElement(0, [0, 0, 0, 0]);
    retargetClips(doc, { clips: { idle: take(['Raise']) }, rig: { family: 'humanik', rest: 'take0' } }, await libraries());
    expect(node(doc, 'Character1_Head_00').getRotation()).toEqual(first.map((x) => expect.closeTo(x, 5)));
  });

  it('does nothing without retarget clips, and names a missing library or take', async () => {
    const doc = await load('humanoid.glb');
    const unit: Unit = { clips: { idle: 'Take 001' }, rig: HUMANIK };
    expect(retargetClips(doc, unit, new Map()).animations).toEqual([]);
    expect(() => retargetClips(doc, { clips: { idle: take(['Raise']) }, rig: HUMANIK }, new Map())).toThrow(/library "lib"/);
    expect(() => retargetClips(doc, { clips: { idle: take(['Nope']) }, rig: HUMANIK }, new Map([['lib', { id: 'lib', doc: doc, rig: HUMANIK }]]))).toThrow(/"Nope"/);
  });
});
