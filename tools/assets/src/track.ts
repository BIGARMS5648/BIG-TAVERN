// Helpers for editing the animation of a node inside one clip.
import type { Animation, Document, Node } from '@gltf-transform/core';
import { sampleChannel } from './normalise.js';

const EPS = 1e-6;

/** The clip's length in seconds: the last key time of any of its samplers. */
export function clipDuration(clip: Animation): number {
  let d = 0;
  for (const s of clip.listSamplers()) {
    const t = s.getInput();
    if (t && t.getCount() > 0) d = Math.max(d, t.getScalar(t.getCount() - 1));
  }
  return d;
}

/**
 * Replaces the `path` track of `node` in `clip` by a LINEAR track of `values` (flat: 3 numbers per
 * key for translation and scale, 4 for rotation) at `times`. The old channel and its sampler are removed.
 */
export function replaceTrack(doc: Document, clip: Animation, node: Node, path: 'translation' | 'rotation' | 'scale', times: readonly number[], values: readonly number[]): void {
  const old = clip.listChannels().find((c) => c.getTargetNode() === node && c.getTargetPath() === path);
  const oldSampler = old?.getSampler();
  if (old) {
    clip.removeChannel(old);
    old.dispose();
    if (oldSampler && !clip.listChannels().some((c) => c.getSampler() === oldSampler)) {
      clip.removeSampler(oldSampler);
      oldSampler.dispose();
    }
  }
  const buffer = doc.getRoot().listBuffers()[0] ?? doc.createBuffer();
  const input = doc.createAccessor().setType('SCALAR').setArray(new Float32Array(times)).setBuffer(buffer);
  const output = doc.createAccessor().setType(path === 'rotation' ? 'VEC4' : 'VEC3').setArray(new Float32Array(values)).setBuffer(buffer);
  const sampler = doc.createAnimationSampler().setInterpolation('LINEAR').setInput(input).setOutput(output);
  clip.addSampler(sampler).addChannel(doc.createAnimationChannel().setTargetNode(node).setTargetPath(path).setSampler(sampler));
}

/**
 * The one node under the scene that moves the whole unit (`motion` when synth made one, else
 * `unit`); `step` names the caller in the error when there is not exactly one.
 */
export function topNode(doc: Document, step: string): Node {
  const scene = doc.getRoot().getDefaultScene() ?? doc.getRoot().listScenes()[0];
  const tops = scene?.listChildren() ?? [];
  if (tops.length !== 1) throw new Error(`${step}: expected one top node under the scene (run it after normalise), found ${tops.length}`);
  return tops[0]!;
}

/**
 * Replaces the translation track of `node` in `clip` by `f(value, t)` at the given `times` and at
 * the keys the track had, `value` being the old track sampled at t (the node's own translation
 * where it has no track). The new track is LINEAR.
 */
export function mapTranslation(doc: Document, clip: Animation, node: Node, times: readonly number[], f: (value: number[], t: number) => number[]): void {
  const old = clip.listChannels().find((c) => c.getTargetNode() === node && c.getTargetPath() === 'translation')?.getSampler();
  const oldTimes: number[] = [];
  for (let i = 0; i < (old?.getInput()?.getCount() ?? 0); i++) oldTimes.push(old!.getInput()!.getScalar(i));
  const keys = [...new Set([...times, ...oldTimes])].sort((a, b) => a - b).filter((t, i, all) => i === 0 || t - all[i - 1]! > EPS);
  const data: number[] = [];
  for (const t of keys) data.push(...f((old && sampleChannel(old, 'translation', t)) ?? [...node.getTranslation()], t));
  replaceTrack(doc, clip, node, 'translation', keys, data);
}
