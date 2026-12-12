import type { Animation, AnimationChannel, Document, Node } from '@gltf-transform/core';

function depth(node: Node): number {
  let d = 0;
  for (let p = node.getParentNode(); p; p = p.getParentNode()) d++;
  return d;
}

/**
 * The model's root joint, resolved once for all clips: `rootJoint` by name when given, else the
 * shallowest skin joint that has a translation channel in any clip. Two such joints at the same
 * (shallowest) depth are ambiguous and need an explicit `rootJoint`.
 */
export function resolveRootJoint(doc: Document, rootJoint?: string): Node {
  const root = doc.getRoot();
  if (rootJoint !== undefined) {
    const named = root.listNodes().find((n) => n.getName() === rootJoint);
    if (!named) throw new Error(`lockRoot: rootJoint "${rootJoint}" is not a node of the model`);
    return named;
  }
  const joints = new Set(root.listSkins().flatMap((s) => s.listJoints()));
  const moving = new Set<Node>();
  for (const a of root.listAnimations()) {
    for (const c of a.listChannels()) {
      const n = c.getTargetNode();
      if (n && c.getTargetPath() === 'translation' && joints.has(n)) moving.add(n);
    }
  }
  if (moving.size === 0) throw new Error('lockRoot: no skin joint has a translation channel in any clip');
  const minDepth = Math.min(...[...moving].map(depth));
  const top = [...moving].filter((n) => depth(n) === minDepth);
  if (top.length > 1) {
    const names = top.map((n) => `"${n.getName()}"`).join(', ');
    throw new Error(`lockRoot: top-level joints ${names} all carry translation; set rootJoint to the one to pin`);
  }
  return top[0]!;
}

/** Pins X/Z of a translation channel to its first key, keeping Y. */
function pinHorizontal(channel: AnimationChannel): void {
  const out = channel.getSampler()!.getOutput()!;
  const first = out.getElement(0, [0, 0, 0]);
  const v = [0, 0, 0];
  for (let k = 0; k < out.getCount(); k++) {
    out.getElement(k, v);
    out.setElement(k, [first[0] ?? 0, v[1] ?? 0, first[2] ?? 0]);
  }
}

const translationOf = (animation: Animation, joint: Node): AnimationChannel | undefined =>
  animation.listChannels().find((c) => c.getTargetPath() === 'translation' && c.getTargetNode() === joint);

/**
 * Pins the root joint's X/Z translation to its first key on every key of the listed clips,
 * keeping Y. The root joint is resolved once per model (see resolveRootJoint).
 */
export function lockRootTranslation(doc: Document, clipNames: readonly string[], rootJoint?: string): string {
  const animations = doc.getRoot().listAnimations();
  for (const clip of clipNames) {
    if (!animations.some((a) => a.getName() === clip)) throw new Error(`lockRoot: clip "${clip}" does not exist`);
  }
  const joint = resolveRootJoint(doc, rootJoint);
  for (const clip of clipNames) {
    const animation = animations.find((a) => a.getName() === clip)!;
    const channel = translationOf(animation, joint);
    if (!channel) throw new Error(`lockRoot: clip "${clip}" has no translation channel on root joint "${joint.getName()}"`);
    pinHorizontal(channel);
  }
  return `lockRoot: pinned X/Z of root joint "${joint.getName()}" in ${clipNames.join(', ')}`;
}

/**
 * Removes the horizontal travel of the root joint in the listed clips, so the model stays over its
 * tile: X/Z are pinned to the first key, Y is kept. Unlike lockRoot it runs after synth, on the
 * finished clips, and a clip whose root joint has no translation (a code-made clip) has no travel
 * to remove and is left alone. Reuses resolveRootJoint.
 */
export function lockDrift(doc: Document, clipNames: readonly string[], rootJoint?: string): string {
  const animations = doc.getRoot().listAnimations();
  for (const clip of clipNames) {
    if (!animations.some((a) => a.getName() === clip)) throw new Error(`lockDrift: clip "${clip}" does not exist`);
  }
  const joints = new Set(doc.getRoot().listSkins().flatMap((sk) => sk.listJoints()));
  const moves = animations.some(
    (a) => clipNames.includes(a.getName()) && a.listChannels().some((c) => c.getTargetPath() === 'translation' && joints.has(c.getTargetNode()!)),
  );
  if (!moves) return `lockDrift: nothing to pin, no joint travels in ${clipNames.join(', ')}`;
  const joint = resolveRootJoint(doc, rootJoint);
  const pinned: string[] = [];
  for (const clip of clipNames) {
    const channel = translationOf(animations.find((a) => a.getName() === clip)!, joint);
    if (!channel) continue;
    pinHorizontal(channel);
    pinned.push(clip);
  }
  return pinned.length > 0
    ? `lockDrift: removed the X/Z travel of root joint "${joint.getName()}" in ${pinned.join(', ')}`
    : `lockDrift: nothing to pin, no travel of root joint "${joint.getName()}" in ${clipNames.join(', ')}`;
}
