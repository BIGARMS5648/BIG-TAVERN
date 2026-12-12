import type { Accessor, Animation, AnimationChannel, Document } from '@gltf-transform/core';
import { CUBIC_SAMPLE_FPS } from './config.js';
import { clipSourceKind } from './manifest.js';
import type { ClipName, ClipSource } from './manifest.js';

type Interp = 'LINEAR' | 'STEP' | 'CUBICSPLINE';
type Track = { times: number[]; values: number[][]; interpolation: 'LINEAR' | 'STEP' };

const EPS = 1e-6;

function readTimes(acc: Accessor): number[] {
  const t: number[] = [];
  for (let i = 0; i < acc.getCount(); i++) t.push(acc.getScalar(i));
  return t;
}

/** Splits the flat output accessor into one row of `width` floats per row. */
function readRows(acc: Accessor, width: number): number[][] {
  const flat: number[] = [];
  const tmp = new Array<number>(acc.getElementSize()).fill(0);
  for (let i = 0; i < acc.getCount(); i++) {
    acc.getElement(i, tmp);
    flat.push(...tmp);
  }
  const rows: number[][] = [];
  for (let i = 0; i + width <= flat.length; i += width) rows.push(flat.slice(i, i + width));
  return rows;
}

function slerp(a: number[], b: number[], t: number): number[] {
  let dot = a[0]! * b[0]! + a[1]! * b[1]! + a[2]! * b[2]! + a[3]! * b[3]!;
  const sign = dot < 0 ? -1 : 1;
  dot *= sign;
  let wa: number;
  let wb: number;
  if (dot > 0.9995) {
    wa = 1 - t;
    wb = t * sign;
  } else {
    const theta = Math.acos(dot);
    const s = Math.sin(theta);
    wa = Math.sin((1 - t) * theta) / s;
    wb = (Math.sin(t * theta) / s) * sign;
  }
  return normalize(a.map((v, i) => wa * v + wb * b[i]!));
}

function normalize(q: number[]): number[] {
  const l = Math.hypot(...q) || 1;
  return q.map((v) => v / l);
}

/** Index i such that times[i] <= t < times[i + 1], clamped to a valid segment start. */
function segment(times: number[], t: number): number {
  let lo = 0;
  let hi = times.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (times[mid]! <= t) lo = mid;
    else hi = mid - 1;
  }
  return lo;
}

function sampleLinearOrStep(times: number[], values: number[][], interp: 'LINEAR' | 'STEP', quat: boolean, t: number): number[] {
  if (t <= times[0]!) return values[0]!.slice();
  const last = times.length - 1;
  if (t >= times[last]!) return values[last]!.slice();
  const i = segment(times, t);
  if (interp === 'STEP') return values[i]!.slice();
  const a = values[i]!;
  const b = values[i + 1]!;
  const s = (t - times[i]!) / (times[i + 1]! - times[i]!);
  return quat ? slerp(a, b, s) : a.map((v, k) => v + (b[k]! - v) * s);
}

/** Hermite evaluation of a CUBICSPLINE channel; rows are (in-tangent, value, out-tangent) triplets. */
function sampleCubic(times: number[], rows: number[][], quat: boolean, t: number): number[] {
  const value = (k: number): number[] => rows[k * 3 + 1]!;
  const last = times.length - 1;
  if (t <= times[0]!) return value(0).slice();
  if (t >= times[last]!) return value(last).slice();
  const i = segment(times, t);
  const dt = times[i + 1]! - times[i]!;
  const s = (t - times[i]!) / dt;
  const s2 = s * s;
  const s3 = s2 * s;
  const p0 = value(i);
  const m0 = rows[i * 3 + 2]!;
  const p1 = value(i + 1);
  const m1 = rows[(i + 1) * 3]!;
  const out = p0.map(
    (v, k) => (2 * s3 - 3 * s2 + 1) * v + (s3 - 2 * s2 + s) * dt * m0[k]! + (-2 * s3 + 3 * s2) * p1[k]! + (s3 - s2) * dt * m1[k]!,
  );
  return quat ? normalize(out) : out;
}

/** Converts one channel's data to a Track over [from, to] (shifted to start at 0). */
function extractTrack(channel: AnimationChannel, from: number, to: number, whole: boolean): Track {
  const sampler = channel.getSampler()!;
  const interp = sampler.getInterpolation() as Interp;
  const quat = channel.getTargetPath() === 'rotation';
  const times = readTimes(sampler.getInput()!);
  const out = sampler.getOutput()!;
  const perKey = interp === 'CUBICSPLINE' ? 3 : 1;
  const width = (out.getCount() * out.getElementSize()) / (times.length * perKey);
  const rows = readRows(out, width);

  if (interp === 'CUBICSPLINE') {
    // Documented choice: sample to LINEAR at CUBIC_SAMPLE_FPS, including both boundaries.
    const n = Math.max(1, Math.ceil((to - from) * CUBIC_SAMPLE_FPS - EPS));
    const outTimes: number[] = [];
    const outValues: number[][] = [];
    for (let k = 0; k <= n; k++) {
      const local = k === n ? to - from : k / CUBIC_SAMPLE_FPS;
      outTimes.push(local);
      outValues.push(sampleCubic(times, rows, quat, from + local));
    }
    return { times: outTimes, values: outValues, interpolation: 'LINEAR' };
  }

  if (whole) return { times, values: rows, interpolation: interp };

  const outTimes = [0];
  const outValues = [sampleLinearOrStep(times, rows, interp, quat, from)];
  times.forEach((t, i) => {
    if (t > from + EPS && t < to - EPS) {
      outTimes.push(t - from);
      outValues.push(rows[i]!);
    }
  });
  outTimes.push(to - from);
  outValues.push(sampleLinearOrStep(times, rows, interp, quat, to));
  return { times: outTimes, values: outValues, interpolation: interp };
}

function takeDuration(take: Animation): number {
  let d = 0;
  for (const s of take.listSamplers()) {
    const input = s.getInput();
    if (input && input.getCount() > 0) d = Math.max(d, input.getScalar(input.getCount() - 1));
  }
  return d;
}

function writeAnimation(doc: Document, name: string, take: Animation, from: number, to: number, whole: boolean): Animation {
  const buffer = doc.getRoot().listBuffers()[0] ?? doc.createBuffer();
  const animation = doc.createAnimation(name);
  for (const channel of take.listChannels()) {
    const node = channel.getTargetNode();
    const path = channel.getTargetPath();
    if (!node || !path || !channel.getSampler()) continue;
    const track = extractTrack(channel, from, to, whole);
    const width = track.values[0]?.length ?? 0;
    const input = doc.createAccessor().setType('SCALAR').setArray(new Float32Array(track.times)).setBuffer(buffer);
    const flat = new Float32Array(track.values.length * width);
    track.values.forEach((row, i) => flat.set(row, i * width));
    const type = path === 'rotation' ? 'VEC4' : path === 'weights' ? 'SCALAR' : 'VEC3';
    const output = doc.createAccessor().setType(type).setArray(flat).setBuffer(buffer);
    const sampler = doc.createAnimationSampler().setInterpolation(track.interpolation).setInput(input).setOutput(output);
    animation.addSampler(sampler);
    animation.addChannel(doc.createAnimationChannel().setTargetNode(node).setTargetPath(path).setSampler(sampler));
  }
  return animation;
}

/**
 * Builds one animation per manifest clip (a whole take, or a time range inside a take) and removes
 * every other animation. CUBICSPLINE channels are converted to LINEAR at 30 fps. Retarget clips
 * are built before this step (retargetClips) and passed in `retargeted`; they are kept.
 */
export function buildClips(doc: Document, clips: Partial<Record<ClipName, ClipSource>>, retargeted: readonly Animation[] = []): string {
  const kept = new Set(retargeted);
  const sources = doc.getRoot().listAnimations().filter((a) => !kept.has(a));
  const byName = new Map(sources.map((a) => [a.getName(), a] as const));
  const lines: string[] = [];
  const created: Animation[] = [];

  for (const [clipName, src] of Object.entries(clips)) {
    if (src === undefined) continue;
    const kind = clipSourceKind(src);
    if (kind === 'unknown') throw new Error(`clip "${clipName}": unsupported clip source`);
    if (kind === 'synth') continue; // made in code after normalise (synthClips)
    if (kind === 'retarget') {
      if (!retargeted.some((a) => a.getName() === clipName)) throw new Error(`clip "${clipName}": retarget clip was not built`);
      continue;
    }
    if (typeof src !== 'string' && !('take' in src)) continue; // narrows to a take name or a range
    const takeName = typeof src === 'string' ? src : src.take;
    const take = byName.get(takeName);
    if (!take) {
      throw new Error(`clip "${clipName}": take "${takeName}" not found (available: ${[...byName.keys()].join(', ') || 'none'})`);
    }
    const duration = takeDuration(take);
    if (typeof src === 'string') {
      created.push(writeAnimation(doc, clipName, take, 0, duration, true));
      lines.push(`${clipName}=${takeName}`);
    } else {
      if (src.start >= duration - EPS || src.end > duration + EPS) {
        throw new Error(`clip "${clipName}": range ${src.start}-${src.end} s is outside take "${takeName}" (duration ${duration} s)`);
      }
      created.push(writeAnimation(doc, clipName, take, src.start, src.end, false));
      lines.push(`${clipName}=${takeName}[${src.start}-${src.end}]`);
    }
  }
  sources.forEach((a) => {
    a.listChannels().forEach((c) => c.dispose());
    a.listSamplers().forEach((s) => s.dispose());
    a.dispose();
  });
  const keptNote = retargeted.length > 0 ? `; kept ${retargeted.length} retargeted clip(s)` : '';
  return `clips: built ${created.length} clip(s) from ${sources.length} take(s): ${lines.join(', ')}${keptNote}; other takes removed`;
}
