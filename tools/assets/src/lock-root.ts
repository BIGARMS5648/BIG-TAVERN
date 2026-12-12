import type { AnimationChannel, Document, Node } from '@gltf-transform/core';

function depth(node: Node): number {
  let d = 0;
  for (let p = node.getParentNode(); p; p = p.getParentNode()) d++;
  return d;
}

/**
 * Pins the root joint's X/Z translation to its first key on every key of the listed clips,
 * keeping Y. The root joint is `rootJoint` by name, or the top-most joint with a translation channel.
 */
export function lockRootTranslation(doc: Document, clipNames: readonly string[], rootJoint?: string): string {
  const animations = doc.getRoot().listAnimations();
  for (const clip of clipNames) {
    const animation = animations.find((a) => a.getName() === clip);
    if (!animation) throw new Error(`lockRoot: clip "${clip}" does not exist`);
    const candidates = animation
      .listChannels()
      .filter((c) => c.getTargetPath() === 'translation' && c.getTargetNode() && (rootJoint === undefined || c.getTargetNode()?.getName() === rootJoint));
    let best: AnimationChannel | undefined;
    for (const c of candidates) {
      if (!best || depth(c.getTargetNode()!) < depth(best.getTargetNode()!)) best = c;
    }
    if (!best) {
      const what = rootJoint === undefined ? 'any joint' : `joint "${rootJoint}"`;
      throw new Error(`lockRoot: clip "${clip}" has no translation channel on ${what}`);
    }
    const out = best.getSampler()!.getOutput()!;
    const first = out.getElement(0, [0, 0, 0]);
    const v = [0, 0, 0];
    for (let k = 0; k < out.getCount(); k++) {
      out.getElement(k, v);
      out.setElement(k, [first[0] ?? 0, v[1] ?? 0, first[2] ?? 0]);
    }
  }
  return `lockRoot: pinned root X/Z in ${clipNames.join(', ')}`;
}
