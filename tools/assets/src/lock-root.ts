import * as THREE from 'three';
import type { Animation, AnimationChannel, Document, Node } from '@gltf-transform/core';

function depth(node: Node): number {
  let d = 0;
  for (let p = node.getParentNode(); p; p = p.getParentNode()) d++;
  return d;
}

/**
 * The model's root joint, resolved once for all clips: `rootJoint` by name when given, else the
 * shallowest skin joint that has a translation channel in any clip (clips named in `skip` are not
 * looked at). Two such joints at the same (shallowest) depth are ambiguous and need an explicit
 * `rootJoint`.
 */
export function resolveRootJoint(doc: Document, rootJoint?: string, skip: readonly string[] = []): Node {
  const root = doc.getRoot();
  if (rootJoint !== undefined) {
    const named = root.listNodes().find((n) => n.getName() === rootJoint);
    if (!named) throw new Error(`lockRoot: rootJoint "${rootJoint}" is not a node of the model`);
    return named;
  }
  const joints = new Set(root.listSkins().flatMap((s) => s.listJoints()));
  const moving = new Set<Node>();
  for (const a of root.listAnimations()) {
    if (skip.includes(a.getName())) continue;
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
 * True when the column-major matrix `m` keeps the vertical axis apart from the horizontal ones
 * (identity, or any yaw, scale and translation): local y moves only board y, and local x/z move
 * only board x/z. Then pinning local x/z is the same as pinning board x/z.
 */
function keepsUpright(m: ArrayLike<number>): boolean {
  return m[1] === 0 && m[9] === 0 && m[4] === 0 && m[6] === 0;
}

/**
 * Pins the board-frame X/Z of a translation channel to its first key, keeping each key's
 * board-frame Y. The board frame is reached through the parent's world matrix (static: the parent's
 * own TRS, not its animation). When the parent keeps the vertical axis apart from the horizontal
 * ones (see keepsUpright), the local X/Z are pinned directly, which is the same and keeps the
 * numbers exact; otherwise (a Z-up export, whose parent turns -90 degrees about X) each key is
 * taken into the board frame, pinned there and taken back.
 */
function pinHorizontal(channel: AnimationChannel, joint: Node): void {
  const out = channel.getSampler()!.getOutput()!;
  const first = out.getElement(0, [0, 0, 0]);
  const v = [0, 0, 0];
  const parent = joint.getParentNode()?.getWorldMatrix();
  if (!parent || keepsUpright(parent)) {
    for (let k = 0; k < out.getCount(); k++) {
      out.getElement(k, v);
      out.setElement(k, [first[0] ?? 0, v[1] ?? 0, first[2] ?? 0]);
    }
    return;
  }
  const toBoard = new THREE.Matrix4().fromArray(parent);
  const toLocal = toBoard.clone().invert();
  const anchor = new THREE.Vector3().fromArray(first).applyMatrix4(toBoard);
  const p = new THREE.Vector3();
  for (let k = 0; k < out.getCount(); k++) {
    p.fromArray(out.getElement(k, v)).applyMatrix4(toBoard);
    p.set(anchor.x, p.y, anchor.z).applyMatrix4(toLocal);
    out.setElement(k, [p.x, p.y, p.z]);
  }
}

const translationOf = (animation: Animation, joint: Node): AnimationChannel | undefined =>
  animation.listChannels().find((c) => c.getTargetPath() === 'translation' && c.getTargetNode() === joint);

/**
 * Pins the root joint's board-frame X/Z to its first key on every key of the listed clips,
 * keeping its board-frame Y (see pinHorizontal; a Z-up parent is handled). The root joint is
 * resolved once per model (see resolveRootJoint).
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
    pinHorizontal(channel, joint);
  }
  return `lockRoot: pinned X/Z of root joint "${joint.getName()}" in ${clipNames.join(', ')}`;
}

/**
 * Removes the horizontal travel of the root joint in the listed clips, so the model stays over its
 * tile: board-frame X/Z are pinned to the first key, board-frame Y is kept (see pinHorizontal).
 * Unlike lockRoot it runs after synth, on the finished clips. A code-made clip (named in
 * `codeMade`) has no travel to remove and is left alone, and its joint tracks (which only hold the
 * idle pose) are not looked at when the root joint is picked; nor is a clip whose root joint has no
 * translation. Reuses resolveRootJoint.
 */
export function lockDrift(doc: Document, clipNames: readonly string[], rootJoint?: string, codeMade: readonly string[] = []): string {
  const animations = doc.getRoot().listAnimations();
  for (const clip of clipNames) {
    if (!animations.some((a) => a.getName() === clip)) throw new Error(`lockDrift: clip "${clip}" does not exist`);
  }
  const joints = new Set(doc.getRoot().listSkins().flatMap((sk) => sk.listJoints()));
  const taken = clipNames.filter((name) => !codeMade.includes(name));
  const moves = animations.some(
    (a) => taken.includes(a.getName()) && a.listChannels().some((c) => c.getTargetPath() === 'translation' && joints.has(c.getTargetNode()!)),
  );
  if (!moves) return `lockDrift: nothing to pin, no joint travels in ${clipNames.join(', ')}`;
  const joint = resolveRootJoint(doc, rootJoint, codeMade);
  const pinned: string[] = [];
  for (const clip of taken) {
    const channel = translationOf(animations.find((a) => a.getName() === clip)!, joint);
    if (!channel) continue;
    pinHorizontal(channel, joint);
    pinned.push(clip);
  }
  return pinned.length > 0
    ? `lockDrift: removed the X/Z travel of root joint "${joint.getName()}" in ${pinned.join(', ')}`
    : `lockDrift: nothing to pin, no travel of root joint "${joint.getName()}" in ${clipNames.join(', ')}`;
}
