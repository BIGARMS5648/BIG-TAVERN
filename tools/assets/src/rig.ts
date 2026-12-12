// Rig helpers for the retarget: a three.js mirror of the glTF node tree, rest poses, bone maps and
// the vertex sets used for foot planting and the floor clamp. three.js is used for math and
// AnimationMixer only; nothing here renders.
import * as THREE from 'three';
import type { Document, Node } from '@gltf-transform/core';
import { FAMILY_PRESETS, REQUIRED_BONES, stripSuffix } from './bones.js';
import type { CanonicalBone } from './bones.js';
import type { RigSpec } from './manifest.js';

/** A three.js Object3D tree that mirrors the default scene's node tree (TRS only). */
export type Graph = {
  doc: Document;
  top: THREE.Group;
  obj: Map<Node, THREE.Object3D>;
  /** The glTF node behind each object. */
  node: Map<THREE.Object3D, Node>;
  nodes: Node[];
  joints: Set<Node>;
};

function sceneOf(doc: Document) {
  const scene = doc.getRoot().getDefaultScene() ?? doc.getRoot().listScenes()[0];
  if (!scene) throw new Error('model has no scene');
  return scene;
}

/** Skin joints become THREE.Bone, other nodes Object3D; each object is named n<node index>. */
export function buildGraph(doc: Document): Graph {
  const root = doc.getRoot();
  const nodes = root.listNodes();
  const index = new Map(nodes.map((n, i) => [n, i] as const));
  const joints = new Set(root.listSkins().flatMap((s) => s.listJoints()));
  const obj = new Map<Node, THREE.Object3D>();
  const node = new Map<THREE.Object3D, Node>();
  const top = new THREE.Group();
  const make = (n: Node): THREE.Object3D => {
    const o = joints.has(n) ? new THREE.Bone() : new THREE.Object3D();
    o.name = `n${index.get(n)}`;
    o.position.fromArray(n.getTranslation());
    o.quaternion.fromArray(n.getRotation());
    o.scale.fromArray(n.getScale());
    obj.set(n, o);
    node.set(o, n);
    for (const c of n.listChildren()) o.add(make(c));
    return o;
  };
  for (const n of sceneOf(doc).listChildren()) top.add(make(n));
  top.updateMatrixWorld(true);
  return { doc, top, obj, node, nodes, joints };
}

function matrixOf(values: number[] | null): THREE.Matrix4 {
  return values ? new THREE.Matrix4().fromArray(values) : new THREE.Matrix4();
}

/**
 * Bind pose from the inverse bind matrices: G_j = M_mesh * inv(IBM_j), with M_mesh the world
 * matrix of the first node that uses the skin (three.js convention: bindMatrix = mesh world).
 */
export function bindWorld(g: Graph): Map<THREE.Object3D, THREE.Matrix4> {
  const res = new Map<THREE.Object3D, THREE.Matrix4>();
  const root = g.doc.getRoot();
  for (const skin of root.listSkins()) {
    const meshNode = root.listNodes().find((n) => n.getSkin() === skin);
    const meshObj = meshNode ? g.obj.get(meshNode) : undefined;
    const M = meshObj ? meshObj.matrixWorld.clone() : new THREE.Matrix4();
    const ibm = skin.getInverseBindMatrices();
    skin.listJoints().forEach((j, i) => {
      const o = g.obj.get(j);
      if (!o || res.has(o)) return;
      res.set(o, matrixOf(ibm ? ibm.getElement(i, new Array<number>(16).fill(0)) : null).invert().premultiply(M));
    });
  }
  return res;
}

/** Joints that carry skin weight (> 0.001) in any skinned primitive. */
export function weightedJoints(doc: Document): Set<Node> {
  const used = new Set<Node>();
  for (const n of doc.getRoot().listNodes()) {
    const skin = n.getSkin();
    const mesh = n.getMesh();
    if (!skin || !mesh) continue;
    const joints = skin.listJoints();
    for (const p of mesh.listPrimitives()) {
      for (const [ja, wa] of [
        ['JOINTS_0', 'WEIGHTS_0'],
        ['JOINTS_1', 'WEIGHTS_1'],
      ] as const) {
        const J = p.getAttribute(ja);
        const W = p.getAttribute(wa);
        if (!J || !W) continue;
        const j = [0, 0, 0, 0];
        const w = [0, 0, 0, 0];
        for (let i = 0; i < J.getCount(); i++) {
          J.getElement(i, j);
          W.getElement(i, w);
          for (let k = 0; k < 4; k++) {
            const joint = joints[j[k]!];
            if (w[k]! > 0.001 && joint) used.add(joint);
          }
        }
      }
    }
  }
  return used;
}

/**
 * The rest pose 'bind': weighted joints take M * inv(IBM); joints without skin weight (helpers,
 * weapon dummies) have arbitrary IBMs, so they keep their node-TRS local under the parent's bind world.
 */
export function bindRest(g: Graph): Map<THREE.Object3D, THREE.Matrix4> {
  const raw = bindWorld(g);
  const used = weightedJoints(g.doc);
  const res = new Map<THREE.Object3D, THREE.Matrix4>();
  const order: THREE.Object3D[] = [];
  g.top.traverse((o) => order.push(o));
  for (const o of order) {
    const bind = raw.get(o);
    if (!bind) continue;
    const n = g.node.get(o);
    if (n && used.has(n)) {
      res.set(o, bind);
      continue;
    }
    const pw = res.get(o.parent!) ?? o.parent!.matrixWorld;
    res.set(o, pw.clone().multiply(new THREE.Matrix4().compose(o.position, o.quaternion, o.scale)));
  }
  return res;
}

/** Puts the graph into the given world matrices (locals solved top-down). */
export function applyWorld(g: Graph, world: Map<THREE.Object3D, THREE.Matrix4>): void {
  const order: THREE.Object3D[] = [];
  g.top.traverse((o) => order.push(o));
  for (const o of order) {
    const m = world.get(o);
    if (!m || !o.parent) continue;
    o.parent.updateWorldMatrix(true, false);
    const local = o.parent.matrixWorld.clone().invert().multiply(m);
    local.decompose(o.position, o.quaternion, o.scale);
    o.updateMatrixWorld(true);
  }
  g.top.updateMatrixWorld(true);
}

/** The rest pose 'take0': the first key of every channel of the model's first take. */
export function applyFirstKeys(g: Graph): void {
  const first = g.doc.getRoot().listAnimations()[0];
  if (!first) throw new Error("rest 'take0' needs a take in the model, and it has none");
  for (const ch of first.listChannels()) {
    const n = ch.getTargetNode();
    const s = ch.getSampler();
    const o = n ? g.obj.get(n) : undefined;
    const out = s?.getOutput();
    if (!o || !s || !out || out.getCount() === 0) continue;
    // CUBICSPLINE keys are (in-tangent, value, out-tangent): the first value is element 1.
    const at = s.getInterpolation() === 'CUBICSPLINE' ? 1 : 0;
    const v = out.getElement(at, new Array<number>(out.getElementSize()).fill(0));
    const path = ch.getTargetPath();
    if (path === 'translation') o.position.fromArray(v);
    else if (path === 'rotation') o.quaternion.fromArray(v).normalize();
    else if (path === 'scale') o.scale.fromArray(v);
  }
  g.top.updateMatrixWorld(true);
}

/** glTF takes as three.js AnimationClips bound to the graph's object names. */
export function clipsFromDoc(g: Graph): THREE.AnimationClip[] {
  const out: THREE.AnimationClip[] = [];
  for (const a of g.doc.getRoot().listAnimations()) {
    const tracks: THREE.KeyframeTrack[] = [];
    for (const ch of a.listChannels()) {
      const n = ch.getTargetNode();
      const s = ch.getSampler();
      const o = n ? g.obj.get(n) : undefined;
      const input = s?.getInput();
      const output = s?.getOutput();
      if (!o || !s || !input || !output) continue;
      const interp = s.getInterpolation();
      if (interp === 'CUBICSPLINE') throw new Error(`take "${a.getName()}" uses CUBICSPLINE, which the retarget does not read`);
      const times: number[] = [];
      for (let i = 0; i < input.getCount(); i++) times.push(input.getScalar(i));
      const values: number[] = [];
      const el = new Array<number>(output.getElementSize()).fill(0);
      for (let i = 0; i < output.getCount(); i++) values.push(...output.getElement(i, el));
      const mode = interp === 'STEP' ? THREE.InterpolateDiscrete : THREE.InterpolateLinear;
      const path = ch.getTargetPath();
      if (path === 'rotation') tracks.push(new THREE.QuaternionKeyframeTrack(`${o.name}.quaternion`, times, values, mode));
      else if (path === 'translation') tracks.push(new THREE.VectorKeyframeTrack(`${o.name}.position`, times, values, mode));
      else if (path === 'scale') tracks.push(new THREE.VectorKeyframeTrack(`${o.name}.scale`, times, values, mode));
    }
    out.push(new THREE.AnimationClip(a.getName(), -1, tracks));
  }
  return out;
}

/**
 * Canonical bone -> node. Family presets match the skin joint named exactly like the preset, else
 * the one whose name equals it after one `_<digits>` suffix is stripped; `bones` entries are exact node names and win over the preset.
 * Throws when an exact name is missing or ambiguous, or when a required bone (hips, both legs) is
 * not found.
 */
export function resolveRigBones(doc: Document, spec: RigSpec): Map<CanonicalBone, Node> {
  const scene = sceneOf(doc);
  const inScene = new Set<Node>();
  const walk = (n: Node): void => {
    inScene.add(n);
    n.listChildren().forEach(walk);
  };
  scene.listChildren().forEach(walk);
  const nodes = doc.getRoot().listNodes().filter((n) => inScene.has(n));
  const joints = new Set(doc.getRoot().listSkins().flatMap((s) => s.listJoints()));
  const out = new Map<CanonicalBone, Node>();
  const wanted = new Map<CanonicalBone, string>();

  if (spec.family) {
    const preset = FAMILY_PRESETS[spec.family];
    for (const [c, name] of Object.entries(preset) as [CanonicalBone, string][]) {
      wanted.set(c, `${name} (${spec.family} preset)`);
      // An exact name wins; then one `_<digits>` suffix is stripped (`spine_01` itself ends in digits).
      const exact = nodes.filter((n) => joints.has(n) && n.getName() === name);
      const hits = exact.length > 0 ? exact : nodes.filter((n) => joints.has(n) && stripSuffix(n.getName()) === name);
      if (hits.length > 1) {
        throw new Error(`rig: ${c} matches several joints (${hits.map((n) => `"${n.getName()}"`).join(', ')}); name it in rig.bones`);
      }
      if (hits[0]) out.set(c, hits[0]);
    }
  }
  for (const [c, name] of Object.entries(spec.bones ?? {}) as [CanonicalBone, string][]) {
    const hits = nodes.filter((n) => n.getName() === name);
    const pick = hits.length > 1 ? hits.filter((n) => joints.has(n)) : hits;
    if (pick.length !== 1) {
      throw new Error(`rig: ${c} names "${name}", which ${pick.length === 0 ? 'is not a node of the model' : 'matches several nodes'}`);
    }
    out.set(c, pick[0]!);
  }
  for (const c of REQUIRED_BONES) {
    if (!out.has(c)) throw new Error(`rig does not resolve ${c}: no node matches ${wanted.get(c) ?? 'any preset or rig.bones entry'}`);
  }
  return out;
}

/** The exact-named node, or a clear error. */
export function nodeByName(g: Graph, name: string, what: string): THREE.Object3D {
  const hits = g.nodes.filter((n) => n.getName() === name && g.obj.has(n));
  const pick = hits.length > 1 ? hits.filter((n) => g.joints.has(n)) : hits;
  if (pick.length !== 1) throw new Error(`${what} "${name}" ${pick.length === 0 ? 'is not a node of the model' : 'matches several nodes'}`);
  return g.obj.get(pick[0]!)!;
}

/** One weighted term of a vertex: object, weight, and the vertex in that object's frame. */
export type VertexTerm = [THREE.Object3D, number, THREE.Vector3];
export type Vertex = VertexTerm[];

type SkinnedSource = { nodeObjs: (THREE.Object3D | undefined)[]; ibm: THREE.Matrix4[]; prims: { P: number[]; J: number[]; W: number[] }[] };

/**
 * Geometry used for planting and the clamp. Skinned primitives when the model has any; a model
 * without skinned geometry (rigid parts parented to joints) uses its meshes under the skeleton,
 * each vertex fully weighted to its mesh node with the identity as its inverse bind matrix.
 */
function geometry(g: Graph): SkinnedSource[] {
  const root = g.doc.getRoot();
  const out: SkinnedSource[] = [];
  const read = (n: Node): { P: number[]; J: number[]; W: number[] }[] => {
    const prims: { P: number[]; J: number[]; W: number[] }[] = [];
    for (const p of n.getMesh()!.listPrimitives()) {
      const P = p.getAttribute('POSITION');
      if (!P) continue;
      const J = p.getAttribute('JOINTS_0');
      const W = p.getAttribute('WEIGHTS_0');
      const prim = { P: [] as number[], J: [] as number[], W: [] as number[] };
      const v = [0, 0, 0];
      const j = [0, 0, 0, 0];
      const w = [0, 0, 0, 0];
      for (let i = 0; i < P.getCount(); i++) {
        prim.P.push(...P.getElement(i, v));
        if (J && W) {
          prim.J.push(...J.getElement(i, j));
          prim.W.push(...W.getElement(i, w));
        } else {
          prim.J.push(0, 0, 0, 0);
          prim.W.push(1, 0, 0, 0);
        }
      }
      if (J && W) prims.push(prim);
      else if (!n.getSkin()) prims.push(prim);
    }
    return prims;
  };
  for (const n of root.listNodes()) {
    const skin = n.getSkin();
    if (!skin || !n.getMesh() || !g.obj.has(n)) continue;
    const ibmA = skin.getInverseBindMatrices();
    const joints = skin.listJoints();
    out.push({
      nodeObjs: joints.map((j) => g.obj.get(j)),
      ibm: joints.map((_, i) => matrixOf(ibmA ? ibmA.getElement(i, new Array<number>(16).fill(0)) : null)),
      prims: read(n),
    });
  }
  if (out.length > 0) return out;
  const underJoint = (o: THREE.Object3D): boolean => {
    for (let p = o.parent; p; p = p.parent) if ((p as THREE.Bone).isBone) return true;
    return false;
  };
  for (const n of root.listNodes()) {
    const o = g.obj.get(n);
    if (!n.getMesh() || n.getSkin() || !o || !underJoint(o)) continue;
    out.push({ nodeObjs: [o], ibm: [new THREE.Matrix4()], prims: read(n) });
  }
  return out;
}

/**
 * Vertices of two (or more) bone subtrees, e.g. the left and right foot including the toes, picked
 * by each vertex's dominant weight. World position = sum_k w_k * (W_k * (IBM_k * v)).
 */
export function subtreeVerts(g: Graph, roots: THREE.Object3D[]): Vertex[][] {
  const sets = roots.map((r) => {
    const s = new Set<THREE.Object3D>();
    r.traverse((o) => s.add(o));
    return s;
  });
  const out: Vertex[][] = roots.map(() => []);
  for (const src of geometry(g)) {
    for (const { P, J, W } of src.prims) {
      for (let i = 0; i < P.length / 3; i++) {
        const w = W.slice(i * 4, i * 4 + 4);
        const j = J.slice(i * 4, i * 4 + 4);
        const sum = w.reduce((a, b) => a + b, 0) || 1;
        let dom = 0;
        for (let k = 1; k < 4; k++) if (w[k]! > w[dom]!) dom = k;
        const domObj = src.nodeObjs[j[dom]!];
        const side = sets.findIndex((s) => domObj !== undefined && s.has(domObj));
        if (side < 0) continue;
        const terms: Vertex = [];
        for (let k = 0; k < 4; k++) {
          const o = src.nodeObjs[j[k]!];
          if (w[k]! > 1e-4 && o) terms.push([o, w[k]! / sum, new THREE.Vector3(P[i * 3]!, P[i * 3 + 1]!, P[i * 3 + 2]!).applyMatrix4(src.ibm[j[k]!]!)]);
        }
        out[side]!.push(terms);
      }
    }
  }
  return out;
}

const _v = new THREE.Vector3();
/** Lowest world y over a vertex list (world matrices must be current). */
export function lowestY(verts: Vertex[]): number {
  let lo = Infinity;
  for (const terms of verts) {
    let y = 0;
    for (const [o, w, p] of terms) y += w * _v.copy(p).applyMatrix4(o.matrixWorld).y;
    if (y < lo) lo = y;
  }
  return lo;
}

/** Compact geometry for a whole-body lowest-vertex query; vertices whose dominant object is in `exclude` are skipped. */
export type BodyData = { objs: (THREE.Object3D | undefined)[]; ibm: THREE.Matrix4[]; pos: Float64Array; jnt: Uint16Array; wgt: Float64Array }[];

export function bodyData(g: Graph, exclude: ReadonlySet<THREE.Object3D>): BodyData {
  const out: BodyData = [];
  for (const src of geometry(g)) {
    for (const { P, J, W } of src.prims) {
      const pos: number[] = [];
      const jnt: number[] = [];
      const wgt: number[] = [];
      for (let i = 0; i < P.length / 3; i++) {
        const w = W.slice(i * 4, i * 4 + 4);
        const j = J.slice(i * 4, i * 4 + 4);
        let dom = 0;
        for (let k = 1; k < 4; k++) if (w[k]! > w[dom]!) dom = k;
        const domObj = src.nodeObjs[j[dom]!];
        if (domObj && exclude.has(domObj)) continue;
        const sum = w.reduce((a, b) => a + b, 0) || 1;
        pos.push(P[i * 3]!, P[i * 3 + 1]!, P[i * 3 + 2]!);
        for (let k = 0; k < 4; k++) {
          jnt.push(j[k]!);
          wgt.push(w[k]! / sum);
        }
      }
      out.push({ objs: src.nodeObjs, ibm: src.ibm, pos: Float64Array.from(pos), jnt: Uint16Array.from(jnt), wgt: Float64Array.from(wgt) });
    }
  }
  return out;
}

const _m = new THREE.Matrix4();
/** Lowest world y over the body data. */
export function lowestBodyY(data: BodyData): number {
  let lo = Infinity;
  for (const d of data) {
    const rows = d.objs.map((o, i) => {
      if (!o) return null;
      const e = _m.multiplyMatrices(o.matrixWorld, d.ibm[i]!).elements;
      return [e[1]!, e[5]!, e[9]!, e[13]!] as const;
    });
    const { pos, jnt, wgt } = d;
    const n = pos.length / 3;
    for (let i = 0; i < n; i++) {
      const x = pos[3 * i]!;
      const y = pos[3 * i + 1]!;
      const z = pos[3 * i + 2]!;
      let yy = 0;
      for (let k = 0; k < 4; k++) {
        const w = wgt[4 * i + k]!;
        const r = rows[jnt[4 * i + k]!];
        if (w > 0 && r) yy += w * (r[0] * x + r[1] * y + r[2] * z + r[3]);
      }
      if (yy < lo) lo = yy;
    }
  }
  return lo;
}
