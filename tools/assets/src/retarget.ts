// Retarget: plays shared clip-library takes on the library rig and transfers them onto the unit's
// rig. Port of the Task 4 trial (Node + three.js):
// - world-space rotation transfer with a per-bone rest correction, Wt(t) = Q * Ws(t) * K_b
//   ('align' maps the rest bone directions onto the library's T-pose, 'delta' keeps the unit's own
//   rest posture and adds the library motion);
// - hips translation scaled by k (hip-height ratio) vertically and by the stride scale H horizontally;
// - foot planting with a two-bone leg IK, and a floor clamp for the body.
import * as THREE from 'three';
import type { Animation, Document } from '@gltf-transform/core';
import { CHILD, PARENT, SIDES, mirrorOf, modeOf } from './bones.js';
import type { CanonicalBone, RetargetMode, Side } from './bones.js';
import { isRetargetSource } from './manifest.js';
import { bindPoseBounds } from './normalise.js';
import type { ClipName, RigSpec, UnitEntry } from './manifest.js';
import {
  applyFirstKeys,
  applyWorld,
  bindRest,
  bodyData,
  buildGraph,
  clipsFromDoc,
  lowestBodyY,
  lowestY,
  nodeByName,
  resolveRigBones,
  subtreeVerts,
} from './rig.js';
import type { BodyData, Graph, Vertex } from './rig.js';

/** Frames per second of retargeted clips. */
export const RETARGET_FPS = 30;

/** A loaded clip library (see library.ts): its document and rig. Never modified by the retarget. */
export type ClipLibrary = { id: string; doc: Document; rig: RigSpec };

export type RetargetResult = { animations: Animation[]; log: string };

type Bones = Partial<Record<CanonicalBone, THREE.Object3D>>;
type Rig = { g: Graph; bone: Bones };
type SourceRig = Rig & { id: string; feet: Vertex[][]; rest: Map<THREE.Object3D, [THREE.Vector3, THREE.Quaternion, THREE.Vector3]> };
type Frame = { L: THREE.Vector3; U: THREE.Vector3; F: THREE.Vector3; q: THREE.Quaternion };
type PlantRest = { tBall0: THREE.Vector3[]; tLow0: number[]; sBall0: THREE.Vector3[]; sLow0: number[]; floor: number; reach: number[] };
type Prep = {
  common: Set<CanonicalBone>;
  Q: THREE.Quaternion;
  K: Map<CanonicalBone, THREE.Quaternion>;
  k: number;
  kLeg: number;
  h: number;
  dy: number;
  cs: Frame;
  ct: Frame;
  Ps0: THREE.Vector3;
  pl: PlantRest;
  raised: number[];
  hipH0: number;
};

const V = (): THREE.Vector3 => new THREE.Vector3();
const Qn = (): THREE.Quaternion => new THREE.Quaternion();
const wpos = (o: THREE.Object3D): THREE.Vector3 => o.getWorldPosition(V());
const wquat = (o: THREE.Object3D): THREE.Quaternion => o.getWorldQuaternion(Qn());

function need(b: Bones, c: CanonicalBone): THREE.Object3D {
  const o = b[c];
  if (!o) throw new Error(`retarget: rig has no ${c}`);
  return o;
}

/** Builds a rig graph in its rest pose and maps the canonical bones. */
function makeRig(doc: Document, spec: RigSpec): Rig {
  const g = buildGraph(doc);
  const rest = spec.rest ?? 'bind';
  if (rest === 'bind') applyWorld(g, bindRest(g));
  else if (rest === 'take0') applyFirstKeys(g);
  const bone: Bones = {};
  for (const [c, n] of resolveRigBones(doc, spec)) {
    const o = g.obj.get(n);
    if (o) bone[c] = o;
  }
  return { g, bone };
}

/**
 * The character frame: L (character's left), U (up), F (forward). glTF rigs stand Y-up and face +Z,
 * so the frame is fixed and needs no bone: a frame measured from the rest skeleton tilts or turns
 * with hunched, twisted or asymmetric rest poses. This also makes partial rigs (legs only) work.
 */
function charFrame(facing: [number, number, number] = [0, 0, 1]): Frame {
  const U = new THREE.Vector3(0, 1, 0);
  const F = new THREE.Vector3().fromArray(facing).normalize();
  const L = new THREE.Vector3().crossVectors(U, F).normalize();
  return { L, U, F, q: Qn().setFromRotationMatrix(new THREE.Matrix4().makeBasis(L, U, F)) };
}

/** Hip height above the lowest foot joint: the vertical translation scale. */
function hipH(b: Bones): number {
  const feet = (['footL', 'footR', 'toesL', 'toesR'] as const).filter((c) => b[c]).map((c) => wpos(b[c]!).y);
  return wpos(need(b, 'hips')).y - Math.min(...feet);
}

function legLen(b: Bones): number {
  let s = 0;
  for (const S of SIDES) {
    const up = wpos(need(b, `upperLeg${S}`));
    const lo = wpos(need(b, `lowerLeg${S}`));
    s += up.distanceTo(lo) + lo.distanceTo(wpos(need(b, `foot${S}`)));
  }
  return s / 2;
}

/** The joint that stays planted longest. */
const ball = (b: Bones, S: Side): THREE.Object3D => b[`toes${S}`] ?? need(b, `foot${S}`);

function setWorldQuat(o: THREE.Object3D, W: THREE.Quaternion): void {
  o.quaternion.copy(wquat(o.parent!).invert().multiply(W));
  o.updateMatrixWorld(true);
}

/** Two-bone leg IK: moves the ankle to C, keeps the knee in its FK bend plane and the foot's FK world rotation. */
function twoBone(up: THREE.Object3D, lo: THREE.Object3D, foot: THREE.Object3D, C: THREE.Vector3, F: THREE.Vector3): void {
  const wFoot = wquat(foot);
  const A = wpos(up);
  const B = wpos(lo);
  const Cn = wpos(foot);
  const a = A.distanceTo(B);
  const b = B.distanceTo(Cn);
  const t = C.clone().sub(A);
  const u = t.clone().normalize();
  const d = Math.min(Math.max(t.length(), Math.abs(a - b) + 1e-6), (a + b) * 0.99999);
  let v = B.clone().sub(A);
  v.sub(u.clone().multiplyScalar(v.dot(u)));
  if (v.lengthSq() < 1e-10 * a * a) v = F.clone().sub(u.clone().multiplyScalar(F.dot(u))); // straight leg: knee forward
  v.normalize();
  const ca = (a * a + d * d - b * b) / (2 * a * d);
  const sa = Math.sqrt(Math.max(0, 1 - ca * ca));
  const B2 = A.clone().add(u.clone().multiplyScalar(a * ca)).add(v.multiplyScalar(a * sa));
  setWorldQuat(up, Qn().setFromUnitVectors(B.clone().sub(A).normalize(), B2.sub(A).normalize()).multiply(wquat(up)));
  const B3 = wpos(lo);
  const C3 = wpos(foot);
  const goal = A.clone().add(u.multiplyScalar(d));
  setWorldQuat(lo, Qn().setFromUnitVectors(C3.sub(B3).normalize(), goal.sub(B3).normalize()).multiply(wquat(lo)));
  setWorldQuat(foot, wFoot);
}

/** One retarget run for one unit: the target rig, its rest state and the per-library preparations. */
class Retargeter {
  private readonly tj: THREE.Object3D[] = [];
  private readonly restLocal = new Map<THREE.Object3D, { p: THREE.Vector3; q: THREE.Quaternion; s: THREE.Vector3 }>();
  private readonly o2c = new Map<THREE.Object3D, CanonicalBone>();
  private readonly tBone: THREE.Object3D;
  private readonly Pt0: THREE.Vector3;
  private readonly tFeet: Vertex[][];
  /** Per leg: false when its foot has no vertices to plant; that leg is not planted (the floor clamp still applies). */
  private readonly plantable: boolean[];
  /** Notes for the build step text, e.g. legs left unplanted. */
  readonly warnings: string[] = [];
  private readonly tBody: BodyData;
  private readonly preps = new Map<string, Prep>();

  constructor(
    private readonly tgt: Rig,
    private readonly spec: RigSpec,
    private readonly sources: ReadonlyMap<string, SourceRig>,
    unitLabel: string,
  ) {
    const { g, bone } = tgt;
    // attach: re-parent props rigged to the root under a body bone, keeping the rest world transform
    for (const [name, c] of Object.entries(spec.attach ?? {})) {
      const parent = bone[c];
      if (!parent) throw new Error(`retarget: attach puts "${name}" under ${c}, which the model does not have`);
      parent.attach(nodeByName(g, name, 'retarget: attach'));
    }
    g.top.updateMatrixWorld(true);
    // the character frame is fixed (Y up, +Z forward, left = +X): a mirrored or turned rig would be retargeted wrongly
    const xL = wpos(need(bone, 'upperLegL')).x;
    const xR = wpos(need(bone, 'upperLegR')).x;
    if (!(xL > xR)) {
      throw new Error(
        `retarget: ${unitLabel}: the left upper leg (x ${xL.toFixed(3)}) is not at a larger X than the right one (x ${xR.toFixed(3)}) at rest; the rig must be Y-up and face +Z in file space, with left = +X`,
      );
    }
    // foot vertices (left, right; toes included) and body (non-foot) vertices for the floor clamp
    const footL = need(bone, 'footL');
    const footR = need(bone, 'footR');
    this.tFeet = subtreeVerts(g, [footL, footR]);
    this.plantable = this.tFeet.map((v) => v.length > 0);
    SIDES.forEach((S, i) => {
      if (!this.plantable[i]) this.warnings.push(`warning: foot${S} has no skinned vertices, so leg ${S} is not planted (floor clamp kept)`);
    });
    const footSet = new Set<THREE.Object3D>();
    for (const f of [footL, footR]) f.traverse((o) => footSet.add(o));
    this.tBody = bodyData(g, footSet);

    // joints in top-down order (skin joints, mapped bones, the translation joint, attached props) and their rest locals
    this.tBone = spec.hips !== undefined ? nodeByName(g, spec.hips, 'retarget: rig.hips') : need(bone, 'hips');
    const mapped = new Set<THREE.Object3D>(Object.values(bone));
    for (const [c, o] of Object.entries(bone) as [CanonicalBone, THREE.Object3D][]) this.o2c.set(o, c);
    g.top.traverse((o) => {
      if ((o as THREE.Bone).isBone || mapped.has(o) || o === this.tBone) this.tj.push(o);
    });
    for (const o of this.tj) this.restLocal.set(o, { p: o.position.clone(), q: o.quaternion.clone(), s: o.scale.clone() });
    this.Pt0 = wpos(need(bone, 'hips'));
  }

  resetTarget(): void {
    for (const o of this.tj) {
      const b = this.restLocal.get(o)!;
      o.position.copy(b.p);
      o.quaternion.copy(b.q);
      o.scale.copy(b.s);
    }
    this.tgt.g.top.updateMatrixWorld(true);
  }

  private source(lib: string): SourceRig {
    const src = this.sources.get(lib);
    if (!src) throw new Error(`retarget: clip library "${lib}" is not loaded`);
    return src;
  }

  /** Per-bone rest alignment between the library rig and the target. */
  private prepare(src: SourceRig): Omit<Prep, 'h' | 'dy' | 'pl' | 'raised' | 'hipH0'> {
    this.resetTarget();
    const tb = this.tgt.bone;
    const common = new Set((Object.keys(tb) as CanonicalBone[]).filter((c) => src.bone[c]));
    const cs = charFrame();
    const ct = charFrame();
    const Q = ct.q.clone().multiply(cs.q.clone().invert()); // source world -> target world (character-relative)
    const dirOf = (b: Bones, c: CanonicalBone): THREE.Vector3 | null => {
      for (const ch of CHILD[c]) {
        if (!common.has(ch)) continue;
        const d = wpos(b[ch]!).sub(wpos(b[c]!));
        if (d.lengthSq() > 1e-12) return d.normalize(); // a child on top of its parent (CAT-style rigs) has no direction
      }
      let p = PARENT[c];
      while (p && !common.has(p)) p = PARENT[p];
      return p ? dirOf(b, p) : null;
    };
    const K = new Map<CanonicalBone, THREE.Quaternion>();
    for (const c of common) {
      const Ws0 = wquat(src.bone[c]!);
      const Wt0 = wquat(tb[c]!);
      const mode: RetargetMode = modeOf(this.spec.modes, c);
      const ds = dirOf(src.bone, c);
      const dt = dirOf(tb, c);
      if (mode === 'delta' || !ds || !dt) {
        K.set(c, Ws0.clone().invert().multiply(Q.clone().invert()).multiply(Wt0)); // Wt = Q dWs Q^-1 Wt0
        continue;
      }
      const useL = Math.abs(ds.clone().applyQuaternion(cs.q.clone().invert()).z) > 0.8; // forward-pointing bones: twist ref = left axis
      const frame = (d: THREE.Vector3, cf: Frame): THREE.Quaternion => {
        const r = (useL ? cf.L : cf.F).clone();
        const z = r.sub(d.clone().multiplyScalar(r.dot(d))).normalize();
        const y = new THREE.Vector3().crossVectors(z, d);
        return Qn().setFromRotationMatrix(new THREE.Matrix4().makeBasis(d, y, z));
      };
      const Cs = Ws0.clone().invert().multiply(frame(ds, cs));
      const Ct = Wt0.clone().invert().multiply(frame(dt, ct));
      K.set(c, Cs.multiply(Ct.invert())); // Wt(t) = Q * Ws(t) * K
    }
    return { common, Q, K, k: hipH(tb) / hipH(src.bone), kLeg: legLen(tb) / legLen(src.bone), cs, ct, Ps0: wpos(need(src.bone, 'hips')) };
  }

  /** Source world rotation, optionally mirrored across the source's sagittal plane (its left axis is world X). */
  private srcQuat(src: SourceRig, c: CanonicalBone, mirror: boolean): THREE.Quaternion {
    if (!mirror) return wquat(src.bone[c]!);
    const m = src.bone[mirrorOf(c)];
    if (!m) throw new Error(`retarget: library "${src.id}" has no ${mirrorOf(c)} to mirror ${c} from`);
    const q = wquat(m);
    return new THREE.Quaternion(q.x, -q.y, -q.z, q.w);
  }

  private srcHips(src: SourceRig, mirror: boolean): THREE.Vector3 {
    const p = wpos(need(src.bone, 'hips'));
    if (mirror) p.x = -p.x;
    return p;
  }

  /** The lowest foot vertex of the planted legs; the lowest body vertex when no leg can be planted. */
  private restFloor(): number {
    const feet = this.tFeet.filter((_, i) => this.plantable[i]);
    return feet.length > 0 ? Math.min(...feet.map(lowestY)) : lowestBodyY(this.tBody);
  }

  /** Rest data for planting: ball positions, per-foot lowest vertex heights, the floor and leg reach. */
  private plantRest(src: SourceRig): PlantRest {
    this.resetTarget();
    const tb = this.tgt.bone;
    return {
      tBall0: SIDES.map((S) => wpos(ball(tb, S))),
      tLow0: this.tFeet.map(lowestY),
      sBall0: SIDES.map((S) => wpos(ball(src.bone, S))),
      sLow0: src.feet.map(lowestY),
      floor: this.restFloor(), // target floor = lowest foot vertex at rest
      reach: SIDES.map((S) => {
        const lo = wpos(need(tb, `lowerLeg${S}`));
        return wpos(need(tb, `upperLeg${S}`)).distanceTo(lo) + lo.distanceTo(wpos(need(tb, `foot${S}`)));
      }),
    };
  }

  /**
   * Foot planting: ball joint xz = target rest + H * source ball displacement; lowest foot vertex
   * y = target rest + k * source's. The hips drop (never rise) when a leg cannot reach. Mirrored
   * clips read the opposite source foot, x negated.
   */
  private plantFeet(src: SourceRig, P: Prep, mirror: boolean): number {
    const tb = this.tgt.bone;
    const pl = P.pl;
    const C: (THREE.Vector3 | null)[] = [];
    for (let i = 0; i < 2; i++) {
      if (!this.plantable[i]) {
        C.push(null);
        continue;
      }
      const si = mirror ? 1 - i : i;
      const S = SIDES[i]!;
      const disp = wpos(ball(src.bone, SIDES[si]!)).sub(pl.sBall0[si]!);
      if (mirror) disp.x = -disp.x;
      const want = pl.tBall0[i]!.clone().add(disp.applyQuaternion(P.Q).multiplyScalar(P.h));
      const ballNow = wpos(ball(tb, S));
      want.y = ballNow.y + (pl.tLow0[i]! + P.k * (lowestY(src.feet[si]!) - pl.sLow0[si]!) - lowestY(this.tFeet[i]!));
      C.push(want.sub(ballNow.sub(wpos(need(tb, `foot${S}`))))); // ankle goal, FK foot orientation kept
    }
    let drop = 0;
    for (let i = 0; i < 2; i++) {
      if (!C[i]) continue;
      const r = C[i]!.clone().sub(wpos(need(tb, `upperLeg${SIDES[i]!}`)));
      const R = pl.reach[i]! * 0.995;
      const rh = Math.hypot(r.x, r.z);
      if (r.length() > R && rh < R) drop = Math.max(drop, -Math.sqrt(R * R - rh * rh) - r.y);
    }
    if (drop > 0) {
      const tw = wpos(this.tBone);
      tw.y -= drop;
      this.tBone.position.copy(this.tBone.parent!.worldToLocal(tw));
      this.tBone.updateMatrixWorld(true);
    }
    for (const S of SIDES) {
      const goal = C[SIDES.indexOf(S)];
      if (goal) twoBone(need(tb, `upperLeg${S}`), need(tb, `lowerLeg${S}`), need(tb, `foot${S}`), goal, P.ct.F);
    }
    return drop;
  }

  /** Poses the target from the source's current pose. Returns how far planting dropped the hips. */
  private solve(src: SourceRig, P: Prep, dy: number, mirror: boolean, plant: boolean): number {
    for (const o of this.tj) {
      const c = this.o2c.get(o);
      if (!c || !P.common.has(c) || this.skipsRotation(c)) continue;
      const Wt = P.Q.clone().multiply(this.srcQuat(src, c, mirror)).multiply(P.K.get(c)!);
      o.quaternion.copy(wquat(o.parent!).invert().multiply(Wt));
      o.updateMatrixWorld(true);
    }
    const dP = this.srcHips(src, mirror).sub(P.Ps0).applyQuaternion(P.Q);
    dP.set(dP.x * P.h, dP.y * P.k, dP.z * P.h); // target is Y-up
    const want = this.Pt0.clone().add(dP).add(P.ct.U.clone().multiplyScalar(dy));
    const tw = wpos(this.tBone).add(want.sub(wpos(need(this.tgt.bone, 'hips'))));
    this.tBone.parent!.updateWorldMatrix(true, false);
    this.tBone.position.copy(this.tBone.parent!.worldToLocal(tw.clone())); // worldToLocal mutates its argument
    this.tBone.updateMatrixWorld(true);
    const drop = plant ? this.plantFeet(src, P, mirror) : 0;
    if (plant) {
      // floor clamp: no body (non-foot) vertex below the floor (a fall lands on the floor, not in it)
      const lo = lowestBodyY(this.tBody);
      if (lo < P.pl.floor) {
        const t2 = wpos(this.tBone);
        t2.y += P.pl.floor - lo;
        this.tBone.position.copy(this.tBone.parent!.worldToLocal(t2));
        this.tBone.updateMatrixWorld(true);
        P.raised.push(P.pl.floor - lo);
      }
    }
    return drop;
  }

  /** True for the hips joint when rig.hipsRotation is 'none': it keeps its rest rotation and has no rotation channel. */
  private skipsRotation(c: CanonicalBone): boolean {
    return c === 'hips' && this.spec.hipsRotation === 'none';
  }

  private footH(): number {
    return this.restFloor();
  }

  /** Plays library takes back to back at RETARGET_FPS, retargeting each frame. */
  playFrames(lib: string, seq: readonly string[], P: Prep, mirror: boolean, plant: boolean, onFrame: (f: number, t: number, drop: number) => void): void {
    const src = this.source(lib);
    const srcClips = clipsFromDoc(src.g);
    const mixer = new THREE.AnimationMixer(src.g.top);
    const parts = seq.map((n) => {
      const c = srcClips.find((x) => x.name === n);
      if (!c) throw new Error(`retarget: clip library "${lib}" has no take "${n}"`);
      return c;
    });
    const total = parts.reduce((s, c) => s + c.duration, 0);
    const nFrames = Math.max(2, Math.round(total * RETARGET_FPS) + 1);
    for (let f = 0; f < nFrames; f++) {
      let t = Math.min(f / RETARGET_FPS, total);
      let i = 0;
      while (i < parts.length - 1 && t > parts[i]!.duration + 1e-6) {
        t -= parts[i]!.duration;
        i++;
      }
      mixer.stopAllAction();
      const a = mixer.clipAction(parts[i]!);
      a.reset();
      a.setLoop(THREE.LoopOnce, 1);
      a.clampWhenFinished = true;
      a.play();
      mixer.setTime(Math.min(t, parts[i]!.duration - 1e-5));
      src.g.top.updateMatrixWorld(true);
      this.resetTarget();
      const drop = this.solve(src, P, P.dy, mirror, plant);
      onFrame(f, Math.min(f / RETARGET_FPS, total), drop);
    }
    mixer.stopAllAction();
    mixer.uncacheRoot(src.g.top);
  }

  getPrep(lib: string): Prep {
    const known = this.preps.get(lib);
    if (known) return known;
    const src = this.source(lib);
    const base = this.prepare(src);
    const pl = this.plantRest(src); // both rigs at rest (source not yet played)
    const P: Prep = { ...base, h: base.k, dy: 0, pl, raised: [], hipH0: 0 };
    this.solve(src, P, 0, false, false); // target at the source rest pose: how far did the feet move vertically?
    const hAligned = this.footH();
    this.resetTarget();
    P.dy = this.footH() - hAligned;
    P.hipH0 = hipH(this.tgt.bone);
    this.preps.set(lib, P);
    return P;
  }

  /**
   * Stride scale H: how far the target's FK feet travel (relative to its hips) per unit of the
   * source's over a locomotion clip. Feet and hips move horizontally by H, vertically by k.
   */
  strideScale(lib: string, seq: readonly string[]): number {
    const src = this.source(lib);
    const P = this.getPrep(lib);
    const tb = this.tgt.bone;
    const rel = (b: Bones, S: Side): THREE.Vector3 => {
      const v = wpos(ball(b, S)).sub(wpos(need(b, 'hips')));
      v.y = 0;
      return v;
    };
    // reference: the target retargeted from the source rest pose (the FK pose of zero source motion)
    this.resetTarget();
    this.solve(src, P, P.dy, false, false);
    const t0s = SIDES.map((S) => rel(tb, S));
    const s0s = SIDES.map((S) => rel(src.bone, S));
    let num = 0;
    let den = 0;
    this.playFrames(lib, seq, P, false, false, () => {
      SIDES.forEach((S, i) => {
        const dt = rel(tb, S).sub(t0s[i]!);
        const ds = rel(src.bone, S).sub(s0s[i]!).applyQuaternion(P.Q);
        num += dt.dot(ds);
        den += ds.dot(ds);
      });
    });
    restoreSource(src);
    return den > 1e-12 ? num / den : P.k;
  }

  /** Retargets one clip; returns key times, per-joint local rotations and the translation joint's positions. */
  run(lib: string, seq: readonly string[], mirror: boolean): { times: number[]; rot: Map<THREE.Object3D, THREE.Quaternion[]>; pos: THREE.Vector3[]; raised: number; dropped: number } {
    const P = this.getPrep(lib);
    const times: number[] = [];
    const rot = new Map<THREE.Object3D, THREE.Quaternion[]>();
    const pos: THREE.Vector3[] = [];
    let dropped = 0;
    for (const o of this.tj) {
      const c = this.o2c.get(o);
      if (c && P.common.has(c) && !this.skipsRotation(c)) rot.set(o, []);
    }
    this.playFrames(lib, seq, P, mirror, true, (_f, t, drop) => {
      if (drop > 1e-6) dropped++;
      times.push(t);
      for (const [o, arr] of rot) arr.push(o.quaternion.clone());
      pos.push(this.tBone.position.clone());
    });
    for (const arr of rot.values()) {
      for (let i = 1; i < arr.length; i++) if (arr[i]!.dot(arr[i - 1]!) < 0) arr[i]!.set(-arr[i]!.x, -arr[i]!.y, -arr[i]!.z, -arr[i]!.w);
    }
    const raised = P.raised.splice(0).length;
    return { times, rot, pos, raised, dropped };
  }

  get joints(): readonly THREE.Object3D[] {
    return this.tj;
  }
  rest(o: THREE.Object3D): { p: THREE.Vector3; q: THREE.Quaternion; s: THREE.Vector3 } {
    return this.restLocal.get(o)!;
  }
  get translationJoint(): THREE.Object3D {
    return this.tBone;
  }
  get commonCount(): number {
    return Math.max(0, ...[...this.preps.values()].map((p) => p.common.size));
  }
  ratios(lib: string): { k: number; kLeg: number; h: number } {
    const P = this.getPrep(lib);
    return { k: P.k, kLeg: P.kLeg, h: P.h };
  }
  /** Sets the stride scale of one library; other libraries keep theirs (default k). */
  setStride(lib: string, h: number): void {
    this.getPrep(lib).h = h;
  }
}

const heightOf = (b: { min: number[]; max: number[] }): number => b.max[1]! - b.min[1]!;

/** Restores a library rig to its rest pose after playing takes on it. */
function restoreSource(src: SourceRig): void {
  for (const [o, [p, q, s]] of src.rest) {
    o.position.copy(p);
    o.quaternion.copy(q);
    o.scale.copy(s);
  }
  src.g.top.updateMatrixWorld(true);
}

function sourceRig(lib: ClipLibrary): SourceRig {
  const { g, bone } = makeRig(lib.doc, lib.rig);
  const feet = subtreeVerts(g, [need(bone, 'footL'), need(bone, 'footR')]);
  SIDES.forEach((S, i) => {
    if (feet[i]!.length === 0) throw new Error(`retarget: clip library "${lib.id}" foot${S} has no vertices`);
  });
  const rest = new Map<THREE.Object3D, [THREE.Vector3, THREE.Quaternion, THREE.Vector3]>();
  g.top.traverse((o) => rest.set(o, [o.position.clone(), o.quaternion.clone(), o.scale.clone()]));
  return { id: lib.id, g, bone, feet, rest };
}

/**
 * Builds one animation per retarget clip of the unit, on the model's own rest pose: rotation
 * channels on every mapped joint and translation on the hips (or rig.hips), sampled at 30 fps.
 * The rest pose is written to the joints' node TRS and `attach` re-parents its joints; materials,
 * textures and extensions are untouched. The stride scale H is measured on the unit's `move` clip
 * when it is a retarget clip and applies to that clip's library; any other library uses H = k.
 * With rig.hipsRotation 'none' the hips joint keeps its rest rotation (no rotation channel).
 */
export function retargetClips(doc: Document, entry: Pick<UnitEntry, 'clips' | 'rig'> & { id?: string }, libraries: ReadonlyMap<string, ClipLibrary>): RetargetResult {
  const jobs = (Object.entries(entry.clips) as [ClipName, UnitEntry['clips'][ClipName]][]).flatMap(([name, src]) =>
    isRetargetSource(src) ? [{ name, ...src.retarget }] : [],
  );
  if (jobs.length === 0) return { animations: [], log: 'retarget: no retarget clips' };
  const spec = entry.rig;
  if (!spec) throw new Error('retarget: the unit has retarget clips but no rig');

  const sources = new Map<string, SourceRig>();
  for (const lib of new Set(jobs.map((j) => j.lib))) {
    const l = libraries.get(lib);
    if (!l) throw new Error(`retarget: clip library "${lib}" is not available`);
    sources.set(lib, sourceRig(l));
  }
  const nodePoseHeight = heightOf(bindPoseBounds(doc));
  const tgt = makeRig(doc, spec);
  const R = new Retargeter(tgt, spec, sources, entry.id !== undefined ? `unit "${entry.id}"` : 'unit');
  for (const lib of sources.keys()) R.getPrep(lib);
  // H is measured on the move clip's library and belongs to that library only
  const move = jobs.find((j) => j.name === 'move');
  if (move) R.setStride(move.lib, R.strideScale(move.lib, move.seq));

  const results = jobs.map((j) => ({ name: j.name, lib: j.lib, ...R.run(j.lib, j.seq, j.mirror ?? false) }));
  R.resetTarget();

  // write: joint node TRS = rest locals, attached joints re-parented, new clips
  const root = doc.getRoot();
  const nodeOf = (o: THREE.Object3D) => tgt.g.node.get(o)!;
  for (const o of R.joints) {
    const b = R.rest(o);
    nodeOf(o).setTranslation(b.p.toArray()).setRotation(b.q.toArray() as [number, number, number, number]).setScale(b.s.toArray());
  }
  for (const [name, c] of Object.entries(spec.attach ?? {})) {
    const o = nodeByName(tgt.g, name, 'retarget: attach');
    const n = nodeOf(o);
    const parentNode = n.getParentNode();
    if (parentNode) parentNode.removeChild(n);
    else for (const scene of root.listScenes()) if (scene.listChildren().includes(n)) scene.removeChild(n); // a prop at the scene root
    nodeOf(tgt.bone[c]!).addChild(n);
    n.setTranslation(o.position.toArray()).setRotation(o.quaternion.toArray() as [number, number, number, number]).setScale(o.scale.toArray());
  }
  const warnings = [...R.warnings];
  if ((spec.rest ?? 'bind') === 'bind') {
    // the rest pose was rewritten to the bind pose: a file whose node pose has another size shows retargeted clips at that other size
    const ratio = heightOf(bindPoseBounds(doc)) / nodePoseHeight;
    if (Math.abs(Math.log(ratio)) > Math.log(1.1)) {
      warnings.push(`warning: rest 'bind' makes the model ${ratio.toFixed(2)} x its node-pose height, so retargeted clips differ in size from the model's own; if the own clips look right, set rig.rest to 'nodes'`);
    }
  }
  const buffer = root.listBuffers()[0] ?? doc.createBuffer();
  const animations: Animation[] = [];
  for (const r of results) {
    const anim = doc.createAnimation(r.name);
    const input = doc.createAccessor().setType('SCALAR').setArray(new Float32Array(r.times)).setBuffer(buffer);
    for (const [o, arr] of r.rot) {
      const out = doc.createAccessor().setType('VEC4').setArray(new Float32Array(arr.flatMap((q) => q.toArray()))).setBuffer(buffer);
      const s = doc.createAnimationSampler().setInput(input).setOutput(out).setInterpolation('LINEAR');
      anim.addSampler(s).addChannel(doc.createAnimationChannel().setTargetNode(nodeOf(o)).setTargetPath('rotation').setSampler(s));
    }
    const outP = doc.createAccessor().setType('VEC3').setArray(new Float32Array(r.pos.flatMap((p) => p.toArray()))).setBuffer(buffer);
    const sp = doc.createAnimationSampler().setInput(input).setOutput(outP).setInterpolation('LINEAR');
    anim.addSampler(sp).addChannel(doc.createAnimationChannel().setTargetNode(nodeOf(R.translationJoint)).setTargetPath('translation').setSampler(sp));
    animations.push(anim);
  }

  const libs = [...sources.keys()].map((lib) => {
    const { k, kLeg, h } = R.ratios(lib);
    return `${lib} k=${k.toFixed(3)} (leg ${kLeg.toFixed(3)}) H=${h.toFixed(3)}`;
  });
  const clips = results.map((r) => `${r.name}=${r.lib}:${(entry.clips[r.name] as { retarget: { seq: string[] } }).retarget.seq.join('+')} (${r.times.length} keys, hips dropped ${r.dropped}, body raised ${r.raised})`);
  return {
    animations,
    log: `retarget: ${results.length} clip(s), ${R.commonCount} bones mapped, ${libs.join('; ')}; ${clips.join(', ')}${warnings.map((w) => `; ${w}`).join('')}`,
  };
}
