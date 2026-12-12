// Code-made clips: whole-body motion of one node, never bone animation. They exist for models
// that lack an attack or a death clip; the build report marks them (`synth: true`).
//
// The new node `motion` (identity at rest) is the parent of `unit`, so it lives in the board frame
// (+Y up, +Z forward, distances in world units, one board hex flat-to-flat = 1.0), outside the
// normalisation that scales and turns the model.
import type { Accessor, Document, Node } from '@gltf-transform/core';
import { bindPoseBounds } from './normalise.js';
import type { Bounds } from './normalise.js';
import { clipSourceKind } from './manifest.js';
import type { ClipName, ClipSource, SynthSpec } from './manifest.js';

/** Sampling rate of synthesized clips. */
export const SYNTH_FPS = 30;

export const ATTACK_DEFAULTS = {
  dur: 0.7,
  windup: { t: 0.22, back: 0.08, pitchDeg: -6 },
  lunge: { t: 0.38, fwd: 0.3, pitchDeg: 10 },
} as const;

export const DEATH_DEFAULTS = { dur: 0.9, rollDeg: 85, side: 'right', flip: false, liftFrac: 0 } as const;

const EPS = 1e-6;
const DEG = Math.PI / 180;

type Vec3 = [number, number, number];
type Quat = [number, number, number, number];
/** One sampled pose of the motion node. */
type Key = { t: number; pos: Vec3; rot: Quat };

const smoothstep = (u: number): number => u * u * (3 - 2 * u);
const easeOutCubic = (u: number): number => 1 - (1 - u) ** 3;
const rotX = (rad: number): Quat => [Math.sin(rad / 2), 0, 0, Math.cos(rad / 2)];
const rotZ = (rad: number): Quat => [0, 0, Math.sin(rad / 2), Math.cos(rad / 2)];

/** Key times: every frame of the clip at SYNTH_FPS, the clip's end and the given extra times, sorted and deduplicated. */
function sampleTimes(dur: number, extra: readonly number[]): number[] {
  const all = [0, dur, ...extra];
  for (let f = 1; f / SYNTH_FPS < dur - EPS; f++) all.push(f / SYNTH_FPS);
  all.sort((a, b) => a - b);
  return all.filter((t, i) => i === 0 || t - all[i - 1]! > EPS && t <= dur + EPS);
}

/** Smoothstep interpolation through keys: values[i] at times[i]. */
function eased(times: readonly number[], values: readonly number[], t: number): number {
  if (t <= times[0]!) return values[0]!;
  for (let i = 0; i < times.length - 1; i++) {
    if (t <= times[i + 1]!) return values[i]! + (values[i + 1]! - values[i]!) * smoothstep((t - times[i]!) / (times[i + 1]! - times[i]!));
  }
  return values[values.length - 1]!;
}

function attackKeys(spec: Extract<SynthSpec, { kind: 'attack' }>): Key[] {
  const dur = spec.dur ?? ATTACK_DEFAULTS.dur;
  const w = { ...ATTACK_DEFAULTS.windup, ...spec.windup };
  const l = { ...ATTACK_DEFAULTS.lunge, ...spec.lunge };
  if (!(dur > 0) || !(w.t >= 0) || !(w.t < l.t) || !(l.t < dur)) {
    throw new Error(`synth attack: need 0 <= windup.t (${w.t}) < lunge.t (${l.t}) < dur (${dur})`);
  }
  const times = [0, w.t, l.t, dur];
  const z = [0, -w.back, l.fwd, 0];
  const pitch = [0, w.pitchDeg * DEG, l.pitchDeg * DEG, 0];
  // Translation along Z and pitch about X; the pivot is the unit's base centre, the origin of the board frame.
  return sampleTimes(dur, [w.t, l.t]).map((t) => ({ t, pos: [0, 0, eased(times, z, t)], rot: rotX(eased(times, pitch, t)) }));
}

/** Lowest y of the box `b` after rotating it by `angle` about Z around its own centre. */
function rotatedMinY(b: Bounds, angle: number): number {
  const cx = (b.min[0] + b.max[0]) / 2;
  const cy = (b.min[1] + b.max[1]) / 2;
  const sin = Math.sin(angle);
  const cos = Math.cos(angle);
  let lo = Infinity;
  for (const x of [b.min[0], b.max[0]]) for (const y of [b.min[1], b.max[1]]) lo = Math.min(lo, cy + sin * (x - cx) + cos * (y - cy));
  return lo;
}

function deathKeys(spec: Extract<SynthSpec, { kind: 'death' }>, b: Bounds): Key[] {
  const dur = spec.dur ?? DEATH_DEFAULTS.dur;
  const roll = spec.flip ? 180 : (spec.rollDeg ?? DEATH_DEFAULTS.rollDeg);
  const side = spec.side ?? DEATH_DEFAULTS.side;
  const liftFrac = spec.liftFrac ?? DEATH_DEFAULTS.liftFrac;
  if (!(dur > 0) || !(roll > 0 && roll <= 180) || !(liftFrac >= 0 && liftFrac <= 1)) throw new Error('synth death: dur, rollDeg or liftFrac out of range');
  const cx = (b.min[0] + b.max[0]) / 2;
  const cy = (b.min[1] + b.max[1]) / 2;
  const height = b.max[1] - b.min[1];
  // The unit faces +Z with its left at +X, so a positive turn about +Z tips the head toward -X: the right side.
  const sign = side === 'right' ? 1 : -1;
  return sampleTimes(dur, [dur / 2]).map((t) => {
    const u = t / dur;
    const angle = sign * roll * DEG * easeOutCubic(u);
    // Rotation about the bounds centre c: p' = R (p - c) + c + (0, dy, 0) = R p + (c - R c + (0, dy, 0)).
    // dy keeps the rotated bounds resting on the floor all along (never below it, never floating), plus the lift.
    const sin = Math.sin(angle);
    const cos = Math.cos(angle);
    const dy = -rotatedMinY(b, angle) + liftFrac * height * Math.sin(Math.PI * u);
    const pos: Vec3 = [cx - (cx * cos - cy * sin), cy - (cx * sin + cy * cos) + dy, 0];
    return { t, pos, rot: rotZ(angle) };
  });
}

function writeClip(doc: Document, name: string, motion: Node, keys: readonly Key[]): void {
  const buffer = doc.getRoot().listBuffers()[0] ?? doc.createBuffer();
  const accessor = (type: 'SCALAR' | 'VEC3' | 'VEC4', data: number[]): Accessor =>
    doc.createAccessor().setType(type).setArray(new Float32Array(data)).setBuffer(buffer);
  const input = accessor('SCALAR', keys.map((k) => k.t));
  const animation = doc.createAnimation(name);
  for (const [path, data, type] of [
    ['translation', keys.flatMap((k) => k.pos), 'VEC3'],
    ['rotation', keys.flatMap((k) => k.rot), 'VEC4'],
  ] as const) {
    const sampler = doc.createAnimationSampler().setInterpolation('LINEAR').setInput(input).setOutput(accessor(type, data));
    animation.addSampler(sampler).addChannel(doc.createAnimationChannel().setTargetNode(motion).setTargetPath(path).setSampler(sampler));
  }
}

function describeSpec(name: string, spec: SynthSpec): string {
  if (spec.kind === 'attack') {
    const w = { ...ATTACK_DEFAULTS.windup, ...spec.windup };
    const l = { ...ATTACK_DEFAULTS.lunge, ...spec.lunge };
    return `${name} (attack, ${spec.dur ?? ATTACK_DEFAULTS.dur} s: back ${w.back} at ${w.t} s, forward ${l.fwd} at ${l.t} s, pitch ${w.pitchDeg}/${l.pitchDeg} deg)`;
  }
  const d = { ...DEATH_DEFAULTS, ...spec, ...(spec.flip ? { rollDeg: 180 } : {}) };
  return `${name} (death, ${d.dur} s: roll ${d.rollDeg} deg to the ${d.side}${d.flip ? ', flips onto its back' : ''}${d.liftFrac > 0 ? `, lifts ${d.liftFrac} of its height` : ''}, rests on the floor)`;
}

/**
 * Builds the code-made clips of a unit and returns the build step text ('' when there are none).
 * Run it after normaliseUnit: it inserts the identity node `motion` between the scene and `unit`
 * and animates only that node. Death uses the bind-pose bounds of the normalised model.
 */
export function synthClips(doc: Document, clips: Partial<Record<ClipName, ClipSource>>): string {
  const jobs = (Object.entries(clips) as [ClipName, ClipSource][]).flatMap(([name, src]) =>
    clipSourceKind(src) === 'synth' ? [{ name, spec: (src as { synth: SynthSpec }).synth }] : [],
  );
  if (jobs.length === 0) return '';
  for (const { name, spec } of jobs) {
    if (spec.kind === 'attack' ? !/^attack\d?$/.test(name) : name !== 'death') throw new Error(`synth: the ${spec.kind} kind cannot make clip "${name}"`);
  }
  const scene = doc.getRoot().getDefaultScene() ?? doc.getRoot().listScenes()[0];
  if (!scene) throw new Error('model has no scene');
  const bounds = bindPoseBounds(doc);
  const motion = doc.createNode('motion');
  for (const child of scene.listChildren()) {
    scene.removeChild(child);
    motion.addChild(child);
  }
  scene.addChild(motion);
  for (const { name, spec } of jobs) writeClip(doc, name, motion, spec.kind === 'attack' ? attackKeys(spec) : deathKeys(spec, bounds));
  return `synth: code-made clips (whole-body motion of the "motion" node, no bone animation): ${jobs.map((j) => describeSpec(j.name, j.spec)).join('; ')}`;
}
