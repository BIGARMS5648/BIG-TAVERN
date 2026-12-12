// Generates the retarget fixtures (nothing is downloaded):
// - library.glb: a clip library rig with Rigify DEF-* names, in T-pose, with test takes;
// - humanoid.glb: a target with HumanIK-style names carrying _NN suffixes, an A-pose rest,
//   shorter legs, a bigger pelvis, other bone lengths and turned joint frames;
// - legs.glb: a legs-only target whose parts are rigid meshes parented to the joints (no skinned mesh).
// Run: pnpm exec tsx tools/assets/test/fixtures/make-rigs.ts
import { Document, NodeIO } from '@gltf-transform/core';
import type { Accessor, Animation, Buffer as GltfBuffer, Node } from '@gltf-transform/core';
import * as THREE from 'three';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';

type V3 = [number, number, number];
type Box = { min: V3; max: V3 };
type JointSpec = { name: string; parent?: string; at: V3; rot?: V3; box?: Box };

const DEG = Math.PI / 180;
const box = (cx: number, cy: number, cz: number, hx: number, hy: number, hz: number): Box => ({
  min: [cx - hx, cy - hy, cz - hz],
  max: [cx + hx, cy + hy, cz + hz],
});
const fromTo = (x: number, y0: number, y1: number, hx: number, z = 0, hz = hx): Box => ({ min: [x - hx, y0, z - hz], max: [x + hx, y1, z + hz] });
const mirrorX = (v: V3): V3 => [-v[0], v[1], v[2]];
const mirrorBox = (b: Box): Box => ({ min: [-b.max[0], b.min[1], b.min[2]], max: [-b.min[0], b.max[1], b.max[2]] });

/** Adds the right side by mirroring every joint whose name contains the left token. */
function withRight(specs: JointSpec[], left: string, right: string): JointSpec[] {
  const out = [...specs];
  for (const s of specs) {
    if (!s.name.includes(left)) continue;
    out.push({
      name: s.name.replace(left, right),
      parent: s.parent?.includes(left) ? s.parent.replace(left, right) : s.parent,
      at: mirrorX(s.at),
      rot: s.rot ? [s.rot[0], -s.rot[1], -s.rot[2]] : undefined,
      box: s.box ? mirrorBox(s.box) : undefined,
    });
  }
  return out;
}

/** Library rig: T-pose, facing +Z, left = +X, floor at y = 0. Thigh and shin are both 0.43 long. */
export const LIBRARY_JOINTS: JointSpec[] = withRight(
  [
    { name: 'DEF-hips', at: [0, 1.0, 0], box: box(0, 1.0, 0, 0.12, 0.07, 0.08) },
    { name: 'DEF-spine.001', parent: 'DEF-hips', at: [0, 1.1, 0], box: box(0, 1.17, 0, 0.11, 0.06, 0.07) },
    { name: 'DEF-spine.002', parent: 'DEF-spine.001', at: [0, 1.25, 0], box: box(0, 1.32, 0, 0.12, 0.07, 0.08) },
    { name: 'DEF-spine.003', parent: 'DEF-spine.002', at: [0, 1.4, 0], box: box(0, 1.46, 0, 0.13, 0.06, 0.08) },
    { name: 'DEF-neck', parent: 'DEF-spine.003', at: [0, 1.55, 0], box: box(0, 1.6, 0, 0.04, 0.05, 0.04) },
    { name: 'DEF-head', parent: 'DEF-neck', at: [0, 1.65, 0], box: box(0, 1.73, 0, 0.09, 0.09, 0.1) },
    { name: 'DEF-shoulder.L', parent: 'DEF-spine.003', at: [0.05, 1.5, 0] },
    { name: 'DEF-upper_arm.L', parent: 'DEF-shoulder.L', at: [0.18, 1.5, 0], box: { min: [0.18, 1.47, -0.03], max: [0.45, 1.53, 0.03] } },
    { name: 'DEF-forearm.L', parent: 'DEF-upper_arm.L', at: [0.45, 1.5, 0], box: { min: [0.45, 1.475, -0.025], max: [0.7, 1.525, 0.025] } },
    { name: 'DEF-hand.L', parent: 'DEF-forearm.L', at: [0.7, 1.5, 0], box: { min: [0.7, 1.48, -0.03], max: [0.8, 1.52, 0.03] } },
    { name: 'DEF-thigh.L', parent: 'DEF-hips', at: [0.1, 0.95, 0], box: fromTo(0.1, 0.54, 0.93, 0.05) },
    { name: 'DEF-shin.L', parent: 'DEF-thigh.L', at: [0.1, 0.52, 0], box: fromTo(0.1, 0.12, 0.5, 0.04) },
    { name: 'DEF-foot.L', parent: 'DEF-shin.L', at: [0.1, 0.09, 0], box: { min: [0.06, 0, -0.04], max: [0.14, 0.1, 0.1] } },
    { name: 'DEF-toe.L', parent: 'DEF-foot.L', at: [0.1, 0.02, 0.12], box: { min: [0.06, 0, 0.1], max: [0.14, 0.04, 0.18] } },
  ],
  '.L',
  '.R',
);

const C45 = Math.cos(45 * DEG);
/** Humanoid target: A-pose arms, legs 0.55 long (0.25 + 0.30), pelvis 0.18 above the thighs. */
export const HUMANOID_JOINTS: JointSpec[] = withRight(
  [
    { name: 'Character1_Hips_01', at: [0, 0.8, 0.02], rot: [0, 15, 0], box: box(0, 0.75, 0.02, 0.16, 0.1, 0.1) },
    { name: 'Character1_Spine_019', parent: 'Character1_Hips_01', at: [0, 0.9, 0.0], rot: [10, 0, 0], box: box(0, 0.95, 0, 0.14, 0.05, 0.08) },
    { name: 'Character1_Spine1_020', parent: 'Character1_Spine_019', at: [0, 1.0, 0], box: box(0, 1.05, 0, 0.15, 0.05, 0.09) },
    { name: 'Character1_Spine2_021', parent: 'Character1_Spine1_020', at: [0, 1.1, 0], box: box(0, 1.15, 0, 0.16, 0.05, 0.09) },
    { name: 'Character1_Neck_010', parent: 'Character1_Spine2_021', at: [0, 1.22, 0], box: box(0, 1.26, 0, 0.04, 0.04, 0.04) },
    { name: 'Character1_Head_00', parent: 'Character1_Neck_010', at: [0, 1.3, 0], box: box(0, 1.36, 0.01, 0.08, 0.08, 0.09) },
    { name: 'Head_Top_end', parent: 'Character1_Head_00', at: [0, 1.44, 0.01] },
    { name: 'Character1_LeftShoulder_07', parent: 'Character1_Spine2_021', at: [0.04, 1.18, 0] },
    {
      name: 'Character1_LeftArm_02',
      parent: 'Character1_LeftShoulder_07',
      at: [0.16, 1.18, 0],
      rot: [0, 30, -45],
      box: { min: [0.16, 1.18 - 0.22 * C45, -0.03], max: [0.16 + 0.22 * C45, 1.18, 0.03] },
    },
    { name: 'Character1_LeftForeArm_04', parent: 'Character1_LeftArm_02', at: [0.16 + 0.22 * C45, 1.18 - 0.22 * C45, 0], rot: [0, 0, -45] },
    { name: 'Character1_LeftHand_05', parent: 'Character1_LeftForeArm_04', at: [0.16 + 0.42 * C45, 1.18 - 0.42 * C45, 0] },
    { name: 'Character1_LeftUpLeg_09', parent: 'Character1_Hips_01', at: [0.12, 0.62, 0.02], rot: [0, 0, 180], box: fromTo(0.12, 0.39, 0.6, 0.06, 0.02, 0.06) },
    { name: 'Character1_LeftLeg_06', parent: 'Character1_LeftUpLeg_09', at: [0.12, 0.37, 0.03], box: fromTo(0.12, 0.1, 0.35, 0.05, 0.02, 0.05) },
    { name: 'Character1_LeftFoot_03', parent: 'Character1_LeftLeg_06', at: [0.12, 0.07, 0.0], rot: [-60, 0, 0], box: { min: [0.07, 0, -0.04], max: [0.17, 0.09, 0.09] } },
    { name: 'Character1_LeftToeBase_08', parent: 'Character1_LeftFoot_03', at: [0.12, 0.02, 0.1], box: { min: [0.07, 0, 0.09], max: [0.17, 0.04, 0.16] } },
    // A prop rigged to the skeleton root: `attach` moves it under the chest.
    { name: 'Gear_joint_22', at: [0, 1.1, -0.15], box: box(0, 1.1, -0.15, 0.08, 0.08, 0.02) },
  ],
  'Left',
  'Right',
);

/** Legs-only target: hips, two legs, a turret; every part is a rigid mesh under its joint. */
export const LEGS_JOINTS: JointSpec[] = withRight(
  [
    { name: 'Body', at: [0, 0.6, 0], box: box(0, 0.75, 0, 0.25, 0.15, 0.2) },
    { name: 'Turret', parent: 'Body', at: [0, 0.92, 0], box: box(0, 0.97, 0.05, 0.08, 0.05, 0.15) },
    { name: 'L.Thigh', parent: 'Body', at: [0.2, 0.55, 0], rot: [0, 0, 10], box: fromTo(0.22, 0.32, 0.55, 0.04) },
    { name: 'L.Shin', parent: 'L.Thigh', at: [0.25, 0.3, 0.05], box: fromTo(0.25, 0.08, 0.3, 0.035, 0.03, 0.035) },
    { name: 'L.Foot', parent: 'L.Shin', at: [0.25, 0.06, 0], box: { min: [0.19, 0, -0.06], max: [0.31, 0.06, 0.1] } },
    { name: 'L.Toe', parent: 'L.Foot', at: [0.25, 0.02, 0.12], box: { min: [0.2, 0, 0.1], max: [0.3, 0.03, 0.16] } },
  ],
  'L.',
  'R.',
);

/** The legs-only rig, by exact node names. */
export const LEGS_BONES = {
  hips: 'Body',
  upperLegL: 'L.Thigh',
  lowerLegL: 'L.Shin',
  footL: 'L.Foot',
  toesL: 'L.Toe',
  upperLegR: 'R.Thigh',
  lowerLegR: 'R.Shin',
  footR: 'R.Foot',
  toesR: 'R.Toe',
} as const;

type Built = { doc: Document; buffer: GltfBuffer; nodes: Map<string, Node>; world: Map<string, THREE.Matrix4> };

function quatOf(rot: V3 | undefined): THREE.Quaternion {
  const [x, y, z] = rot ?? [0, 0, 0];
  return new THREE.Quaternion().setFromEuler(new THREE.Euler(x * DEG, y * DEG, z * DEG, 'XYZ'));
}

/** Creates the joint nodes from world positions and local rotations; returns their rest world matrices. */
function buildJoints(doc: Document, specs: JointSpec[], parentOf: Node): Built {
  const buffer = doc.createBuffer();
  const objs = new Map<string, THREE.Object3D>();
  const nodes = new Map<string, Node>();
  const world = new Map<string, THREE.Matrix4>();
  const top = new THREE.Object3D();
  for (const s of specs) {
    const parent = s.parent ? objs.get(s.parent) : top;
    if (!parent) throw new Error(`fixture: parent ${s.parent} of ${s.name} comes later`);
    const o = new THREE.Object3D();
    parent.add(o);
    parent.updateMatrixWorld(true);
    o.position.copy(parent.worldToLocal(new THREE.Vector3(...s.at)));
    o.quaternion.copy(quatOf(s.rot));
    o.updateMatrixWorld(true);
    objs.set(s.name, o);
    world.set(s.name, o.matrixWorld.clone());
    const n = doc.createNode(s.name).setTranslation(o.position.toArray()).setRotation(o.quaternion.toArray() as [number, number, number, number]);
    (s.parent ? nodes.get(s.parent)! : parentOf).addChild(n);
    nodes.set(s.name, n);
  }
  return { doc, buffer, nodes, world };
}

function boxCorners(b: Box): V3[] {
  const out: V3[] = [];
  for (let i = 0; i < 8; i++) out.push([i & 1 ? b.max[0] : b.min[0], i & 2 ? b.max[1] : b.min[1], i & 4 ? b.max[2] : b.min[2]]);
  return out;
}
const BOX_TRIS = [0, 1, 3, 0, 3, 2, 4, 6, 7, 4, 7, 5, 0, 2, 6, 0, 6, 4, 1, 5, 7, 1, 7, 3, 0, 4, 5, 0, 5, 1, 2, 3, 7, 2, 7, 6];

async function texturedMaterial(doc: Document, name: string) {
  const png = await sharp(Buffer.from([200, 120, 40, 60, 90, 200, 30, 200, 90, 240, 240, 240]), { raw: { width: 2, height: 2, channels: 3 } })
    .png()
    .toBuffer();
  const tex = doc.createTexture(`${name}_tex`).setImage(new Uint8Array(png)).setMimeType('image/png');
  return doc.createMaterial(name).setBaseColorFactor([1, 1, 1, 1]).setBaseColorTexture(tex).setRoughnessFactor(0.7);
}

function acc(doc: Document, buffer: GltfBuffer, type: 'SCALAR' | 'VEC2' | 'VEC3' | 'VEC4' | 'MAT4', array: Float32Array | Uint16Array | Uint32Array): Accessor {
  return doc.createAccessor().setType(type).setArray(array).setBuffer(buffer);
}

/** One skinned primitive: every joint's box, weighted fully to that joint (world-space bind vertices). */
async function addSkinnedBody(b: Built, specs: JointSpec[], scene: ReturnType<Document['createScene']>, material: string): Promise<void> {
  const { doc, buffer, nodes, world } = b;
  const names = specs.map((s) => s.name);
  const ibm = new Float32Array(names.length * 16);
  names.forEach((n, i) => ibm.set(world.get(n)!.clone().invert().elements, i * 16));
  const skin = doc.createSkin('Skin').setInverseBindMatrices(acc(doc, buffer, 'MAT4', ibm)).setSkeleton(nodes.get(names[0]!)!);
  names.forEach((n) => skin.addJoint(nodes.get(n)!));
  const pos: number[] = [];
  const idx: number[] = [];
  const joints: number[] = [];
  const weights: number[] = [];
  specs.forEach((s, j) => {
    if (!s.box) return;
    const base = pos.length / 3;
    for (const c of boxCorners(s.box)) {
      pos.push(...c);
      joints.push(j, 0, 0, 0);
      weights.push(1, 0, 0, 0);
    }
    idx.push(...BOX_TRIS.map((k) => k + base));
  });
  const prim = doc
    .createPrimitive()
    .setMaterial(await texturedMaterial(doc, material))
    .setIndices(acc(doc, buffer, 'SCALAR', new Uint16Array(idx)))
    .setAttribute('POSITION', acc(doc, buffer, 'VEC3', new Float32Array(pos)))
    .setAttribute('TEXCOORD_0', acc(doc, buffer, 'VEC2', new Float32Array((pos.length / 3) * 2).map((_, i) => (i % 3) / 2)))
    .setAttribute('JOINTS_0', acc(doc, buffer, 'VEC4', new Uint16Array(joints)))
    .setAttribute('WEIGHTS_0', acc(doc, buffer, 'VEC4', new Float32Array(weights)));
  scene.addChild(doc.createNode('Body_mesh').setMesh(doc.createMesh('Body_mesh').addPrimitive(prim)).setSkin(skin));
}

/** Rigid parts: each joint's box is a mesh node under the joint, in the joint's local frame. A skin lists the joints but no mesh uses it. */
async function addRigidParts(b: Built, specs: JointSpec[]): Promise<void> {
  const { doc, buffer, nodes, world } = b;
  const names = specs.map((s) => s.name);
  const ibm = new Float32Array(names.length * 16);
  names.forEach((n, i) => ibm.set(world.get(n)!.clone().invert().elements, i * 16));
  const skin = doc.createSkin('Skin').setInverseBindMatrices(acc(doc, buffer, 'MAT4', ibm));
  names.forEach((n) => skin.addJoint(nodes.get(n)!));
  const material = await texturedMaterial(doc, 'parts_mat');
  for (const s of specs) {
    if (!s.box) continue;
    const inv = world.get(s.name)!.clone().invert();
    const pos = boxCorners(s.box).flatMap((c) => new THREE.Vector3(...c).applyMatrix4(inv).toArray());
    const prim = doc
      .createPrimitive()
      .setMaterial(material)
      .setIndices(acc(doc, buffer, 'SCALAR', new Uint16Array(BOX_TRIS)))
      .setAttribute('POSITION', acc(doc, buffer, 'VEC3', new Float32Array(pos)));
    nodes.get(s.name)!.addChild(doc.createNode(`${s.name}_part`).setMesh(doc.createMesh(`${s.name}_part`).addPrimitive(prim)));
  }
}

type Key = { t: number; q?: Record<string, V3>; p?: Record<string, V3> };

/** Adds a LINEAR take from keyframes; q are local Euler angles (degrees, XYZ) added to the rest rotation, p local translations. */
function addTake(b: Built, specs: JointSpec[], name: string, keys: Key[]): Animation {
  const { doc, buffer, nodes } = b;
  const take = doc.createAnimation(name);
  const times = keys.map((k) => k.t);
  const input = acc(doc, buffer, 'SCALAR', new Float32Array(times));
  const rotNames = [...new Set(keys.flatMap((k) => Object.keys(k.q ?? {})))];
  const posNames = [...new Set(keys.flatMap((k) => Object.keys(k.p ?? {})))];
  for (const n of rotNames) {
    const rest = quatOf(specs.find((s) => s.name === n)!.rot);
    const out = keys.flatMap((k) => rest.clone().multiply(quatOf(k.q?.[n])).toArray());
    const sampler = doc.createAnimationSampler().setInterpolation('LINEAR').setInput(input).setOutput(acc(doc, buffer, 'VEC4', new Float32Array(out)));
    take.addSampler(sampler).addChannel(doc.createAnimationChannel().setTargetNode(nodes.get(n)!).setTargetPath('rotation').setSampler(sampler));
  }
  for (const n of posNames) {
    const rest = nodes.get(n)!.getTranslation();
    const out = keys.flatMap((k) => k.p?.[n] ?? rest);
    const sampler = doc.createAnimationSampler().setInterpolation('LINEAR').setInput(input).setOutput(acc(doc, buffer, 'VEC3', new Float32Array(out)));
    take.addSampler(sampler).addChannel(doc.createAnimationChannel().setTargetNode(nodes.get(n)!).setTargetPath('translation').setSampler(sampler));
  }
  return take;
}

const steps = (n: number, dur: number): number[] => Array.from({ length: n + 1 }, (_, i) => (i / n) * dur);

/** Library takes. Hips rest local translation is (0, 1, 0). */
function libraryTakes(b: Built): void {
  const S = LIBRARY_JOINTS;
  // Raise: the left upper arm turns from +X to +Y (90 deg about Z).
  addTake(b, S, 'Raise', [0, 0.5, 1].map((t) => ({ t, q: { 'DEF-upper_arm.L': [0, 0, 90 * t] } })));
  // Swing: the legs swing 25 deg forward / back (about X) and back again.
  addTake(b, S, 'Swing', steps(4, 1).map((t) => {
    const a = 25 * Math.sin(Math.PI * t);
    return { t, q: { 'DEF-thigh.L': [-a, 0, 0], 'DEF-thigh.R': [a, 0, 0] } };
  }));
  // Shift: the hips move 0.06 left, 0.03 up and 0.12 forward; nothing else moves.
  addTake(b, S, 'Shift', [0, 1].map((t) => ({ t, p: { 'DEF-hips': [0.06 * t, 1 + 0.03 * t, 0.12 * t] } })));
  // Crouch: knees bend to 40 deg and back with both feet planted (thigh -a, shin +2a, foot -a about X;
  // with equal thigh and shin lengths each ankle stays under its hip joint).
  addTake(b, S, 'Crouch', steps(20, 2).map((t) => {
    const a = 40 * Math.sin((Math.PI * t) / 2);
    const drop = 0.86 * (1 - Math.cos(a * DEG));
    const legs: Record<string, V3> = {};
    for (const s of ['L', 'R']) Object.assign(legs, { [`DEF-thigh.${s}`]: [-a, 0, 0], [`DEF-shin.${s}`]: [2 * a, 0, 0], [`DEF-foot.${s}`]: [-a, 0, 0] });
    return { t, q: legs, p: { 'DEF-hips': [0, 1 - drop, 0] } };
  }));
  // Step: a walk-like swing. The left foot stays planted while the right leg bends up (thigh -a, shin +2a,
  // foot -a about X, the Crouch pattern) and comes back down; the hips do not move.
  addTake(b, S, 'Step', steps(20, 2).map((t) => {
    const a = 40 * Math.sin((Math.PI * t) / 2);
    return { t, q: { 'DEF-thigh.R': [-a, 0, 0], 'DEF-shin.R': [2 * a, 0, 0], 'DEF-foot.R': [-a, 0, 0] } };
  }));
  // Fall: the hips drop 0.85 while the whole body tips back 80 deg (lying on its back, legs forward).
  addTake(b, S, 'Fall', steps(10, 1).map((t) => ({ t, q: { 'DEF-hips': [-80 * t, 0, 0] }, p: { 'DEF-hips': [0, 1 - 0.85 * t, 0] } })));
}

export async function makeLibraryDocument(): Promise<Document> {
  const doc = new Document();
  const scene = doc.createScene('Scene');
  const armature = doc.createNode('Armature');
  scene.addChild(armature);
  doc.getRoot().setDefaultScene(scene);
  const b = buildJoints(doc, LIBRARY_JOINTS, armature);
  await addSkinnedBody(b, LIBRARY_JOINTS, scene, 'mannequin_mat');
  libraryTakes(b);
  return doc;
}

export async function makeHumanoidDocument(): Promise<Document> {
  const doc = new Document();
  const scene = doc.createScene('Scene');
  const armature = doc.createNode('Armature');
  // A non-joint node whose name equals a preset name: presets only match skin joints.
  scene.addChild(armature).addChild(doc.createNode('Ctrl').addChild(doc.createNode('Character1_Hips')));
  doc.getRoot().setDefaultScene(scene);
  const b = buildJoints(doc, HUMANOID_JOINTS, armature);
  await addSkinnedBody(b, HUMANOID_JOINTS, scene, 'target_mat');
  // The model's own take: a slight head turn (only used for rest: 'take0').
  addTake(b, HUMANOID_JOINTS, 'Take 001', [
    { t: 0, q: { Character1_Head_00: [0, 20, 0] } },
    { t: 1, q: { Character1_Head_00: [0, -20, 0] } },
  ]);
  return doc;
}

export async function makeLegsDocument(): Promise<Document> {
  const doc = new Document();
  const scene = doc.createScene('Scene');
  const armature = doc.createNode('Armature');
  scene.addChild(armature);
  doc.getRoot().setDefaultScene(scene);
  const b = buildJoints(doc, LEGS_JOINTS, armature);
  await addRigidParts(b, LEGS_JOINTS);
  return doc;
}

async function main(): Promise<void> {
  const dir = fileURLToPath(new URL('.', import.meta.url));
  const io = new NodeIO();
  await io.write(`${dir}library.glb`, await makeLibraryDocument());
  await io.write(`${dir}humanoid.glb`, await makeHumanoidDocument());
  await io.write(`${dir}legs.glb`, await makeLegsDocument());
}

if (process.argv[1] !== undefined && fileURLToPath(import.meta.url) === process.argv[1]) {
  await main();
}
