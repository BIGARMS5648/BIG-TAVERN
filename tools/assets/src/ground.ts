// Clip grounding: some clips sink part of the model below the floor (a death that settles through
// it, a bounce that dips). Each frame whose lowest point is under y = 0 is lifted by that amount.
// Settling: a death that ends above the floor is lowered onto it over the second half of the clip.
import type { Animation, Document, Node } from '@gltf-transform/core';
import { posedBounds } from './normalise.js';
import { eased, sampleTimes } from './synth.js';
import { clipDuration, mapTranslation, topNode } from './track.js';

/** A frame counts as sunk when its lowest point is further below the floor than this (world units). */
const SUNK = 1e-4;
/** Frames either side over which the lift of a sunk run is smoothed. */
const SMOOTH_RADIUS = 2;
/** Settling is eased in from this share of the clip to its end. */
const SETTLE_FROM = 0.5;
/** The clips settled when the manifest does not list any (`settle` absent). */
export const SETTLE_DEFAULT: readonly string[] = ['death'];

/**
 * The nodes `groundIgnore` names: every node with that name or carrying a mesh with that name
 * (posedBounds leaves out their descendants too). Each name must match at least one node.
 */
export function ignoredNodes(doc: Document, names: readonly string[]): Set<Node> {
  const nodes = doc.getRoot().listNodes();
  const out = new Set<Node>();
  for (const name of names) {
    const hits = nodes.filter((n) => n.getName() === name || n.getMesh()?.getName() === name);
    if (hits.length === 0) throw new Error(`groundIgnore: "${name}" is not the name of a node or of a mesh that a node carries`);
    for (const n of hits) out.add(n);
  }
  return out;
}

/** Step text naming the parts left out of the lowest point ('' when none). */
const ignoring = (names: readonly string[]): string => (names.length > 0 ? ` (lowest point without ${names.map((n) => `"${n}"`).join(', ')})` : '');

/**
 * Smooths the lift inside each run of sunk frames: a frame in a run takes the larger of its own
 * lift and the average over its neighbours, so a single dip in the middle of a run does not pop
 * back to the floor. It never lowers a lift and never raises a frame that was not sunk.
 */
function smoothRuns(lift: readonly number[]): number[] {
  return lift.map((own, k) => {
    if (own <= 0) return 0;
    let sum = 0;
    for (let j = k - SMOOTH_RADIUS; j <= k + SMOOTH_RADIUS; j++) sum += lift[Math.min(lift.length - 1, Math.max(0, j))]!;
    return Math.max(own, sum / (2 * SMOOTH_RADIUS + 1));
  });
}

/** Replaces the translation track of `node` in `clip` by one that adds `lift[k]` to y at `times[k]`, keeping the keys it had. */
function writeLift(doc: Document, clip: Animation, node: Node, times: readonly number[], lift: readonly number[]): void {
  const liftAt = (t: number): number => {
    let i = 0;
    while (i < times.length - 1 && times[i + 1]! <= t) i++;
    if (i >= times.length - 1) return lift[lift.length - 1]!;
    const u = (t - times[i]!) / (times[i + 1]! - times[i]!);
    return lift[i]! + (lift[i + 1]! - lift[i]!) * Math.min(1, Math.max(0, u));
  };
  mapTranslation(doc, clip, node, times, (base, t) => [base[0]!, base[1]! + liftAt(t), base[2]!]);
}

/**
 * Lifts the whole model, frame by frame, wherever the lowest point of the displayed model (skinned
 * and posed like posedBounds) is below y = 0, in the listed clips (default: every clip). The lift is
 * a translation track on the top node (`motion` when synth made one, else `unit`), added to
 * whatever translation that node already has in the clip. A clip that never sinks is not touched,
 * a frame is never lowered, and frames more than a few frames from a sunk run keep their value.
 * The parts named in `ignore` (see ignoredNodes) do not count for the lowest point, so they may
 * dip below the floor. Run it after normalise, synth and simplify. Returns the build step text:
 * per clip, the largest lift.
 */
export function groundClips(doc: Document, names?: readonly string[], ignore: readonly string[] = []): string {
  const clips = doc.getRoot().listAnimations();
  const wanted = names ?? clips.map((c) => c.getName());
  for (const name of wanted) if (!clips.some((c) => c.getName() === name)) throw new Error(`ground: clip "${name}" does not exist`);
  if (wanted.length === 0) return 'ground: no clips listed';
  const top = topNode(doc, 'ground');
  const skip = ignoredNodes(doc, ignore);
  const report: string[] = [];
  for (const name of wanted) {
    const clip = clips.find((c) => c.getName() === name)!;
    const times = sampleTimes(clipDuration(clip), []); // every frame at SYNTH_FPS and the end
    const sunk = times.map((t) => Math.max(0, -posedBounds(doc, name, t, skip).min[1]));
    const raw = sunk.map((v) => (v > SUNK ? v : 0));
    const largest = Math.max(...raw);
    if (largest > 0) writeLift(doc, clip, top, times, smoothRuns(raw));
    report.push(`${name} +${largest.toFixed(3)}`);
  }
  return `ground: largest lift per clip: ${report.join(', ')}${ignoring(ignore)}`;
}

/**
 * Lowers a clip that ends above the floor onto it: when the last frame's lowest point is above
 * y = 0, the whole model is lowered by that drop, eased in (smoothstep, as `eased`) from the middle
 * of the clip to its end, so the first half keeps its height and the last frame touches the floor.
 * A frame that the lowering (or anything before it) leaves below the floor is lifted back onto it,
 * as groundClips does. The parts named in `ignore` do not count for the lowest point. Written on
 * the same top node as groundClips; a clip that ends on or below the floor is not touched. Run it
 * after groundClips. Returns the build step text: per clip, the drop.
 */
export function settleClips(doc: Document, names: readonly string[], ignore: readonly string[] = []): string {
  const clips = doc.getRoot().listAnimations();
  for (const name of names) if (!clips.some((c) => c.getName() === name)) throw new Error(`settle: clip "${name}" does not exist`);
  if (names.length === 0) return 'settle: no clips listed';
  const top = topNode(doc, 'settle');
  const skip = ignoredNodes(doc, ignore);
  const report: string[] = [];
  for (const name of names) {
    const clip = clips.find((c) => c.getName() === name)!;
    const duration = clipDuration(clip);
    const from = duration * SETTLE_FROM;
    const times = sampleTimes(duration, [from]);
    const low = times.map((t) => posedBounds(doc, name, t, skip).min[1]);
    const drop = low[low.length - 1]!;
    if (!(drop > SUNK)) {
      report.push(`${name} 0.000`);
      continue;
    }
    const lower = times.map((t) => drop * eased([from, duration], [0, 1], t));
    // Moving the top node down by lower[k] moves the lowest point by exactly that much.
    const lift = smoothRuns(low.map((y, k) => (lower[k]! - y > SUNK ? lower[k]! - y : 0)));
    writeLift(doc, clip, top, times, lift.map((l, k) => l - lower[k]!));
    report.push(`${name} ${drop.toFixed(3)}`);
  }
  return `settle: lowered onto the floor by the last frame, eased in over the second half; drop per clip: ${report.join(', ')}${ignoring(ignore)}`;
}
