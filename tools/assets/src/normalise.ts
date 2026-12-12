import type { Accessor, AnimationSampler, Document, Node, Skin } from '@gltf-transform/core';
import { HEIGHTS } from './config.js';
import type { Fit, HeightClass } from './manifest.js';

export type Bounds = { min: [number, number, number]; max: [number, number, number] };

type Mat = ArrayLike<number>;

/** Column-major 4x4 product a * b. */
function mul(a: Mat, b: Mat): number[] {
  const o = new Array<number>(16).fill(0);
  for (let c = 0; c < 4; c++) {
    for (let r = 0; r < 4; r++) {
      let s = 0;
      for (let k = 0; k < 4; k++) s += a[k * 4 + r]! * b[c * 4 + k]!;
      o[c * 4 + r] = s;
    }
  }
  return o;
}

function apply(m: Mat, x: number, y: number, z: number): [number, number, number] {
  return [
    m[0]! * x + m[4]! * y + m[8]! * z + m[12]!,
    m[1]! * x + m[5]! * y + m[9]! * z + m[13]!,
    m[2]! * x + m[6]! * y + m[10]! * z + m[14]!,
  ];
}

export type WorldOf = (n: Node) => ArrayLike<number>;
type Trs = { t: [number, number, number]; r: [number, number, number, number]; s: [number, number, number] };

/**
 * Bounds of the geometry given a world-matrix function for the nodes.
 *
 * - Rigid meshes: every vertex goes through the node's world matrix.
 * - Skinned meshes: glTF ignores the mesh node's own transform, so each vertex is skinned with the
 *   joint world matrices and inverse bind matrices: p' = sum_i w_i * (J_i * IBM_i) * p.
 *   (At rest, when the rig is consistent, this equals the raw vertex position, but it also handles
 *   rigs whose armature carries a scale or rotation, such as converted Mixamo files.)
 *
 * Only nodes reachable from the default scene count, so hidden or removed parts are excluded; so
 * are the nodes in `skip` and everything below them.
 */
function geometryBounds(doc: Document, worldOf: WorldOf, skip?: ReadonlySet<Node>): Bounds {
  const min: [number, number, number] = [Infinity, Infinity, Infinity];
  const max: [number, number, number] = [-Infinity, -Infinity, -Infinity];
  const add = (p: [number, number, number]): void => {
    for (let i = 0; i < 3; i++) {
      min[i] = Math.min(min[i]!, p[i]!);
      max[i] = Math.max(max[i]!, p[i]!);
    }
  };

  const scene = doc.getRoot().getDefaultScene() ?? doc.getRoot().listScenes()[0];
  if (!scene) throw new Error('model has no scene');
  const visit = (node: Node): void => {
    if (skip?.has(node)) return;
    const mesh = node.getMesh();
    if (mesh) {
      const skin = node.getSkin();
      const skinMats = skin ? skinMatrices(skin, worldOf) : null;
      for (const prim of mesh.listPrimitives()) {
        const pos = prim.getAttribute('POSITION');
        if (!pos) continue;
        const world = worldOf(node);
        const jointSets: [Accessor, Accessor][] = [];
        for (let set = 0; ; set++) {
          const j = prim.getAttribute(`JOINTS_${set}`);
          const w = prim.getAttribute(`WEIGHTS_${set}`);
          if (!j || !w) break;
          jointSets.push([j, w]);
        }
        const p = [0, 0, 0];
        const jv = [0, 0, 0, 0];
        const wv = [0, 0, 0, 0];
        for (let i = 0; i < pos.getCount(); i++) {
          pos.getElement(i, p);
          if (skinMats && jointSets.length > 0) {
            let x = 0;
            let y = 0;
            let z = 0;
            for (const [j, w] of jointSets) {
              j.getElement(i, jv);
              w.getElement(i, wv);
              for (let k = 0; k < 4; k++) {
                const weight = wv[k]!;
                const m = skinMats[jv[k]!];
                if (weight === 0 || !m) continue;
                const q = apply(m, p[0]!, p[1]!, p[2]!);
                x += weight * q[0];
                y += weight * q[1];
                z += weight * q[2];
              }
            }
            add([x, y, z]);
          } else {
            add(apply(world, p[0]!, p[1]!, p[2]!));
          }
        }
      }
    }
    node.listChildren().forEach(visit);
  };
  scene.listChildren().forEach(visit);
  if (!Number.isFinite(min[0])) throw new Error('model has no geometry');
  return { min, max };
}

/** Bounds of the model in its bind (rest) pose: the nodes' own TRS, no animation applied. */
export function bindPoseBounds(doc: Document): Bounds {
  return geometryBounds(doc, (n) => n.getWorldMatrix());
}

function composeTrs(t: Trs): number[] {
  const [x, y, z, w] = t.r;
  const [sx, sy, sz] = t.s;
  return [
    (1 - 2 * (y * y + z * z)) * sx, 2 * (x * y + z * w) * sx, 2 * (x * z - y * w) * sx, 0,
    2 * (x * y - z * w) * sy, (1 - 2 * (x * x + z * z)) * sy, 2 * (y * z + x * w) * sy, 0,
    2 * (x * z + y * w) * sz, 2 * (y * z - x * w) * sz, (1 - 2 * (x * x + y * y)) * sz, 0,
    t.t[0], t.t[1], t.t[2], 1,
  ];
}

function slerp(a: readonly number[], b: readonly number[], u: number): [number, number, number, number] {
  let dot = a[0]! * b[0]! + a[1]! * b[1]! + a[2]! * b[2]! + a[3]! * b[3]!;
  const sign = dot < 0 ? -1 : 1;
  dot *= sign;
  let wa = 1 - u;
  let wb = u;
  if (dot < 0.9995) {
    const theta = Math.acos(Math.min(1, dot));
    wa = Math.sin((1 - u) * theta) / Math.sin(theta);
    wb = Math.sin(u * theta) / Math.sin(theta);
  }
  const q = [0, 1, 2, 3].map((i) => wa * a[i]! + wb * sign * b[i]!);
  const len = Math.hypot(q[0]!, q[1]!, q[2]!, q[3]!) || 1;
  return [q[0]! / len, q[1]! / len, q[2]! / len, q[3]! / len];
}

/**
 * The value of a channel's sampler at time `t`: STEP and LINEAR sampling (CUBICSPLINE reads its
 * keyframe values), clamped to the first and last key. Rotations are slerped.
 */
export function sampleChannel(sampler: AnimationSampler, path: 'translation' | 'rotation' | 'scale', t: number): number[] | null {
  const input = sampler.getInput();
  const output = sampler.getOutput();
  if (!input || !output || input.getCount() === 0) return null;
  const n = input.getCount();
  const width = path === 'rotation' ? 4 : 3;
  const cubic = sampler.getInterpolation() === 'CUBICSPLINE';
  const at = (k: number): number[] => output.getElement(cubic ? 3 * k + 1 : k, new Array<number>(width).fill(0));
  let i = 0;
  while (i < n - 1 && input.getScalar(i + 1) <= t) i++;
  let value = at(i);
  if (sampler.getInterpolation() === 'LINEAR' && i < n - 1 && t > input.getScalar(i)) {
    const t0 = input.getScalar(i);
    const u = Math.min(1, (t - t0) / (input.getScalar(i + 1) - t0));
    const next = at(i + 1);
    value = path === 'rotation' ? slerp(value, next, u) : value.map((x, c) => x + (next[c]! - x) * u);
  }
  return value;
}

/**
 * World matrices of the nodes with animation `clipName` sampled at time `t` (seconds): the clip's
 * translation, rotation and scale channels replace the nodes' TRS. The document is not changed.
 */
export function posedWorlds(doc: Document, clipName: string, t: number): WorldOf {
  const clip = doc.getRoot().listAnimations().find((a) => a.getName() === clipName);
  if (!clip) throw new Error(`posedBounds: no clip "${clipName}"`);
  const trs = new Map<Node, Trs>();
  const trsOf = (n: Node): Trs => {
    let v = trs.get(n);
    if (!v) {
      v = { t: [...n.getTranslation()], r: [...n.getRotation()], s: [...n.getScale()] };
      trs.set(n, v);
    }
    return v;
  };
  for (const ch of clip.listChannels()) {
    const node = ch.getTargetNode();
    const sampler = ch.getSampler();
    const path = ch.getTargetPath();
    if (!node || !sampler) continue;
    if (path !== 'translation' && path !== 'rotation' && path !== 'scale') continue;
    const value = sampleChannel(sampler, path, t);
    if (!value) continue;
    const target = trsOf(node);
    if (path === 'translation') target.t = [value[0]!, value[1]!, value[2]!];
    else if (path === 'scale') target.s = [value[0]!, value[1]!, value[2]!];
    else target.r = [value[0]!, value[1]!, value[2]!, value[3]!];
  }
  const worlds = new Map<Node, number[]>();
  const worldOf: WorldOf = (n) => {
    let m = worlds.get(n);
    if (!m) {
      const local = composeTrs(trs.get(n) ?? { t: [...n.getTranslation()], r: [...n.getRotation()], s: [...n.getScale()] });
      const parent = n.getParentNode();
      m = parent ? mul(worldOf(parent), local) : local;
      worlds.set(n, m);
    }
    return m;
  };
  return worldOf;
}

/**
 * Bounds of the model posed by animation `clipName` at time `t` (seconds), skinned like
 * bindPoseBounds (see posedWorlds for the pose), leaving out the nodes in `skip` and everything
 * below them. The document is not changed.
 */
export function posedBounds(doc: Document, clipName: string, t: number, skip?: ReadonlySet<Node>): Bounds {
  return geometryBounds(doc, posedWorlds(doc, clipName, t), skip);
}

function skinMatrices(skin: Skin, worldOf: WorldOf): number[][] {
  const ibm = skin.getInverseBindMatrices();
  const joints = skin.listJoints();
  return joints.map((joint, i) => {
    const inv = ibm ? ibm.getElement(i, new Array<number>(16).fill(0)) : [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
    return mul(worldOf(joint), inv);
  });
}

/**
 * Bounds of the pose the game shows: the first frame of the clip named `idle` when the document
 * has one, else the rest pose. `pose` names which one was measured, for step text.
 */
export function displayedBounds(doc: Document): { bounds: Bounds; pose: 'idle' | 'rest' } {
  const hasIdle = doc.getRoot().listAnimations().some((a) => a.getName() === 'idle');
  return hasIdle ? { bounds: posedBounds(doc, 'idle', 0), pose: 'idle' } : { bounds: bindPoseBounds(doc), pose: 'rest' };
}

/**
 * Wraps every scene root under one new node `unit` that scales the model to its height class,
 * puts the lowest point at y = 0, centres the bounds on x = z = 0 and turns it by `face`
 * degrees about Y. The model's forward is +Z.
 *
 * The pose measured is the first frame of the clip named `idle` when the document has one (the
 * pose the game shows), else the rest pose. Run it after the clips exist.
 *
 * `fit: 'height'` (default) scales the pose height to the class height; `fit: 'max'` scales the
 * largest bounds dimension to it instead (for long, low models such as quadrupeds).
 */
export function normaliseUnit(doc: Document, opts: { heightClass: HeightClass; face: number; fit?: Fit }): string {
  const scene = doc.getRoot().getDefaultScene() ?? doc.getRoot().listScenes()[0];
  if (!scene) throw new Error('model has no scene');
  const { bounds: b, pose: which } = displayedBounds(doc);
  const pose = which === 'idle' ? 'idle pose (first frame)' : 'rest pose (no idle clip)';
  const height = b.max[1] - b.min[1];
  if (!(height > 0)) throw new Error('model has zero height');
  const fit = opts.fit ?? 'height';
  const size = fit === 'max' ? Math.max(height, b.max[0] - b.min[0], b.max[2] - b.min[2]) : height;
  const s = HEIGHTS[opts.heightClass] / size;
  const cx = (b.min[0] + b.max[0]) / 2;
  const cz = (b.min[2] + b.max[2]) / 2;
  const theta = (opts.face * Math.PI) / 180;
  const sin = Math.sin(theta);
  const cos = Math.cos(theta);
  // world = R * (s * p) + T with R the yaw by theta: x' = x cos + z sin, z' = -x sin + z cos.
  const t: [number, number, number] = [-s * (cx * cos + cz * sin), -s * b.min[1], -s * (-cx * sin + cz * cos)];
  const unit = doc.createNode('unit').setScale([s, s, s]).setRotation([0, Math.sin(theta / 2), 0, Math.cos(theta / 2)]).setTranslation(t);
  for (const child of scene.listChildren()) {
    scene.removeChild(child);
    unit.addChild(child);
  }
  scene.addChild(unit);
  return `normalise: scaled by ${s.toFixed(4)} to ${HEIGHTS[opts.heightClass]} (${opts.heightClass}, fit ${fit}) from the ${pose}, grounded at y=0, centred on x/z, face ${opts.face} deg`;
}
