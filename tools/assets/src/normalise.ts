import type { Accessor, Document, Node, Skin } from '@gltf-transform/core';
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

/**
 * Bounds of the model in its bind (rest) pose; animation is never applied.
 *
 * - Rigid meshes: every vertex goes through the node's world matrix.
 * - Skinned meshes: glTF ignores the mesh node's own transform, so each vertex is skinned with the
 *   rest-pose joint world matrices and inverse bind matrices: p' = sum_i w_i * (J_i * IBM_i) * p.
 *   (When the rig is consistent this equals the raw vertex position, but it also handles rigs whose
 *   armature carries a scale or rotation, such as converted Mixamo files.)
 *
 * Only nodes reachable from the default scene count, so hidden or removed parts are excluded.
 */
export function bindPoseBounds(doc: Document): Bounds {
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
    const mesh = node.getMesh();
    if (mesh) {
      const skin = node.getSkin();
      const skinMats = skin ? skinMatrices(skin) : null;
      for (const prim of mesh.listPrimitives()) {
        const pos = prim.getAttribute('POSITION');
        if (!pos) continue;
        const world = node.getWorldMatrix();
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

function skinMatrices(skin: Skin): number[][] {
  const ibm = skin.getInverseBindMatrices();
  const joints = skin.listJoints();
  return joints.map((joint, i) => {
    const inv = ibm ? ibm.getElement(i, new Array<number>(16).fill(0)) : [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
    return mul(joint.getWorldMatrix(), inv);
  });
}

/**
 * Wraps every scene root under one new node `unit` that scales the model to its height class,
 * puts the lowest bind-pose point at y = 0, centres the bounds on x = z = 0 and turns it by `face`
 * degrees about Y. The model's forward is +Z.
 *
 * `fit: 'height'` (default) scales the bind-pose height to the class height; `fit: 'max'` scales the
 * largest bounds dimension to it instead (for long, low models such as quadrupeds).
 */
export function normaliseUnit(doc: Document, opts: { heightClass: HeightClass; face: number; fit?: Fit }): string {
  const scene = doc.getRoot().getDefaultScene() ?? doc.getRoot().listScenes()[0];
  if (!scene) throw new Error('model has no scene');
  const b = bindPoseBounds(doc);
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
  return `normalise: scaled by ${s.toFixed(4)} to ${HEIGHTS[opts.heightClass]} (${opts.heightClass}, fit ${fit}), grounded at y=0, centred on x/z, face ${opts.face} deg`;
}
