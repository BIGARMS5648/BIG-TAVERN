// Helpers for editing the animation of a node inside one clip.
import type { Animation, Document, Node } from '@gltf-transform/core';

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
