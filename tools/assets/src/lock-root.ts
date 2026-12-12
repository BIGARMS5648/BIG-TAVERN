import type { Document, Node } from '@gltf-transform/core';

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
    const channel = animation.listChannels().find((c) => c.getTargetPath() === 'translation' && c.getTargetNode() === joint);
    if (!channel) throw new Error(`lockRoot: clip "${clip}" has no translation channel on root joint "${joint.getName()}"`);
    const out = channel.getSampler()!.getOutput()!;
    const first = out.getElement(0, [0, 0, 0]);
    const v = [0, 0, 0];
    for (let k = 0; k < out.getCount(); k++) {
      out.getElement(k, v);
      out.setElement(k, [first[0] ?? 0, v[1] ?? 0, first[2] ?? 0]);
    }
  }
  return `lockRoot: pinned X/Z of root joint "${joint.getName()}" in ${clipNames.join(', ')}`;
}
