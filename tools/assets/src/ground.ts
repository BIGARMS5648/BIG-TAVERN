// Clip grounding: some clips sink part of the model below the floor (a death that settles through
// it, a bounce that dips). Each frame whose lowest point is under y = 0 is lifted by that amount.
import type { Animation, Document, Node } from '@gltf-transform/core';
import { posedBounds, sampleChannel } from './normalise.js';
import { sampleTimes } from './synth.js';
import { clipDuration, replaceTrack } from './track.js';

/** A frame counts as sunk when its lowest point is further below the floor than this (world units). */
const SUNK = 1e-4;
/** Frames either side over which the lift of a sunk run is smoothed. */
const SMOOTH_RADIUS = 2;
const EPS = 1e-6;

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
  const old = clip.listChannels().find((c) => c.getTargetNode() === node && c.getTargetPath() === 'translation')?.getSampler();
  const oldTimes: number[] = [];
  for (let i = 0; i < (old?.getInput()?.getCount() ?? 0); i++) oldTimes.push(old!.getInput()!.getScalar(i));
  const keys = [...new Set([...times, ...oldTimes])].sort((a, b) => a - b).filter((t, i, all) => i === 0 || t - all[i - 1]! > EPS);
  const liftAt = (t: number): number => {
    let i = 0;
    while (i < times.length - 1 && times[i + 1]! <= t) i++;
    if (i >= times.length - 1) return lift[lift.length - 1]!;
    const u = (t - times[i]!) / (times[i + 1]! - times[i]!);
    return lift[i]! + (lift[i + 1]! - lift[i]!) * Math.min(1, Math.max(0, u));
  };
  const data: number[] = [];
  for (const t of keys) {
    const base = (old && sampleChannel(old, 'translation', t)) ?? [...node.getTranslation()];
    data.push(base[0]!, base[1]! + liftAt(t), base[2]!);
  }
  replaceTrack(doc, clip, node, 'translation', keys, data);
}

/**
 * Lifts the whole model, frame by frame, wherever the lowest point of the displayed model (skinned
 * and posed like posedBounds) is below y = 0, in the listed clips (default: every clip). The lift is
 * a translation track on the top node (`motion` when synth made one, else `unit`), added to
 * whatever translation that node already has in the clip. A clip that never sinks is not touched,
 * a frame is never lowered, and frames more than a few frames from a sunk run keep their value.
 * Run it after normalise, synth and simplify. Returns the build step text: per clip, the largest lift.
 */
export function groundClips(doc: Document, names?: readonly string[]): string {
  const clips = doc.getRoot().listAnimations();
  const wanted = names ?? clips.map((c) => c.getName());
  for (const name of wanted) if (!clips.some((c) => c.getName() === name)) throw new Error(`ground: clip "${name}" does not exist`);
  if (wanted.length === 0) return 'ground: no clips listed';
  const scene = doc.getRoot().getDefaultScene() ?? doc.getRoot().listScenes()[0];
  const tops = scene?.listChildren() ?? [];
  if (tops.length !== 1) throw new Error(`ground: expected one top node under the scene (run it after normalise), found ${tops.length}`);
  const top = tops[0]!;
  const report: string[] = [];
  for (const name of wanted) {
    const clip = clips.find((c) => c.getName() === name)!;
    const times = sampleTimes(clipDuration(clip), []); // every frame at SYNTH_FPS and the end
    const sunk = times.map((t) => Math.max(0, -posedBounds(doc, name, t).min[1]));
    const raw = sunk.map((v) => (v > SUNK ? v : 0));
    const largest = Math.max(...raw);
    if (largest > 0) writeLift(doc, clip, top, times, smoothRuns(raw));
    report.push(`${name} +${largest.toFixed(3)}`);
  }
  return `ground: largest lift per clip: ${report.join(', ')}`;
}
