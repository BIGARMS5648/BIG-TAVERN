// Combines a rider with the machine that carries it: the rider's scene, meshes, skins, materials and
// clips are merged into the machine's document, the rider's root hangs under an attach node of the
// machine, and each standard clip becomes one animation with the channels of both. Two code-made
// motions can be added to the attack clips (user-approved for gearworks): a forward bend of one
// rider bone (`lean`) and a spin of one machine part (`spin`).
import * as THREE from 'three';
import type { Animation, Document, Node, Scene } from '@gltf-transform/core';
import { mergeDocuments } from '@gltf-transform/functions';
import { ATTACK_DEFAULTS, ATTACK_NAME } from './attack.js';
import { clipSourceKind } from './manifest.js';
import type { ClipSource, RiderSpec, SpinSpec } from './manifest.js';
import { posedWorlds, sampleChannel } from './normalise.js';
import { eased, sampleTimes, SYNTH_FPS } from './synth.js';
import { clipDuration, replaceTrack } from './track.js';

const DEG = Math.PI / 180;
const EPS = 1e-6;
/** A spin key is placed at least this often (degrees of turn per key), so a slerp between keys never skips part of a turn. */
const SPIN_STEP_DEG = 60;

export type CombineOptions = {
  /** The rider's id, for messages. */
  riderId: string;
  /**
   * The node whose local frame is "the machine's model units": the normalise `unit` node. Lengths
   * of `offset` and `scale` are measured in that frame. Default: the scene root.
   */
  frame?: Node;
  /** The spin of a machine part during the attack clips. */
  spin?: SpinSpec;
  /** The lunge time (seconds) of an attack clip of the given duration: where the lean peaks. */
  lungeTime: (clip: string, duration: number) => number;
};

/**
 * Where the lean peaks in an attack clip: the lunge time of a code-made attack, or the same
 * share of the clip as the code-made attack's lunge for an attack taken from the model.
 */
export function lungeTimeOf(source: ClipSource | undefined, duration: number): number {
  if (clipSourceKind(source) === 'synth') {
    const spec = (source as { synth: { kind: string; lunge?: { t?: number } } }).synth;
    if (spec.kind === 'attack') return spec.lunge?.t ?? ATTACK_DEFAULTS.lunge.t;
  }
  return (duration * ATTACK_DEFAULTS.lunge.t) / ATTACK_DEFAULTS.dur;
}

const matrixOf = (n: Node): THREE.Matrix4 => new THREE.Matrix4().fromArray(n.getWorldMatrix());

/** The one node of the document with this exact name. */
function uniqueNode(doc: Document, name: string, what: string, owner: string): Node {
  const hits = doc.getRoot().listNodes().filter((n) => n.getName() === name);
  if (hits.length === 1) return hits[0]!;
  const names = doc.getRoot().listNodes().map((n) => n.getName()).filter((n) => n !== '');
  if (hits.length === 0) throw new Error(`rider: ${what} "${name}" is not a node of the ${owner} (it has ${names.slice(0, 15).join(', ')}${names.length > 15 ? ', ...' : ''})`);
  throw new Error(`rider: ${what} "${name}" names ${hits.length} nodes of the ${owner}; the name must be unique`);
}

/** Moves every accessor into the first buffer and drops the others (a GLB holds one buffer). */
function joinBuffers(doc: Document): void {
  const [first, ...rest] = doc.getRoot().listBuffers();
  if (!first) return;
  for (const accessor of doc.getRoot().listAccessors()) accessor.setBuffer(first);
  rest.forEach((b) => b.dispose());
}

/**
 * Folds the rider clip `from` into the machine clip `into`: the rider's channels are time-scaled
 * so the rider's clip lasts as long as the machine's, which keeps a loop seamless.
 */
function foldClip(doc: Document, into: Animation, from: Animation): void {
  const machineLength = clipDuration(into);
  const riderLength = clipDuration(from);
  const factor = riderLength > EPS && machineLength > EPS ? machineLength / riderLength : 1;
  const buffer = doc.getRoot().listBuffers()[0]!;
  const inputs = new Map<object, ReturnType<Document['createAccessor']>>();
  const samplers = new Map<object, ReturnType<Document['createAnimationSampler']>>();
  for (const channel of from.listChannels()) {
    const old = channel.getSampler();
    const node = channel.getTargetNode();
    const path = channel.getTargetPath();
    if (!old || !node || !path || !old.getInput() || !old.getOutput()) continue;
    let sampler = samplers.get(old);
    if (!sampler) {
      const times = old.getInput()!;
      const scaled = new Float32Array(times.getCount());
      for (let i = 0; i < scaled.length; i++) scaled[i] = times.getScalar(i) * factor;
      const input = inputs.get(times) ?? doc.createAccessor().setType('SCALAR').setArray(scaled).setBuffer(buffer);
      inputs.set(times, input);
      sampler = doc.createAnimationSampler().setInterpolation(old.getInterpolation()).setInput(input).setOutput(old.getOutput());
      samplers.set(old, sampler);
      into.addSampler(sampler);
    }
    into.addChannel(doc.createAnimationChannel().setTargetNode(node).setTargetPath(path).setSampler(sampler));
  }
  for (const c of from.listChannels()) c.dispose();
  for (const s of from.listSamplers()) s.dispose();
  from.dispose();
}

const toQuat = (v: ArrayLike<number>): THREE.Quaternion => new THREE.Quaternion(v[0], v[1], v[2], v[3]);

/** Spins `node` `turns` full turns about its local `axis` over the clip, eased in and out, on top of its own rotation. */
function addSpin(doc: Document, clip: Animation, node: Node, spin: SpinSpec): void {
  const duration = clipDuration(clip);
  const total = spin.turns * 2 * Math.PI;
  // the eased turn is fastest in the middle (1.5 x the average speed)
  const keys = Math.ceil(Math.max(duration * SYNTH_FPS, (1.5 * Math.abs(spin.turns) * 360) / SPIN_STEP_DEG));
  const axis = new THREE.Vector3(spin.axis === 'x' ? 1 : 0, spin.axis === 'y' ? 1 : 0, spin.axis === 'z' ? 1 : 0);
  const own = clip.listChannels().find((c) => c.getTargetNode() === node && c.getTargetPath() === 'rotation')?.getSampler();
  const times: number[] = [];
  const values: number[] = [];
  let prev: THREE.Quaternion | null = null;
  for (let k = 0; k <= keys; k++) {
    const t = k === keys ? duration : (k * duration) / keys;
    const base = toQuat((own && sampleChannel(own, 'rotation', t)) ?? node.getRotation());
    const turn = new THREE.Quaternion().setFromAxisAngle(axis, total * eased([0, duration], [0, 1], t));
    const q = base.multiply(turn);
    if (prev && q.dot(prev) < 0) q.set(-q.x, -q.y, -q.z, -q.w); // stay on one side so the slerp keeps the turning direction
    times.push(t);
    values.push(q.x, q.y, q.z, q.w);
    prev = q;
  }
  replaceTrack(doc, clip, node, 'rotation', times, values);
}

/** The one machine node a spin turns; throws if the name is missing or not unique. */
export function findSpinNode(doc: Document, spin: SpinSpec): Node {
  return uniqueNode(doc, spin.node, 'spin node', 'machine');
}

/**
 * Spins the machine part `spin.node` during every attack clip of the document (code-made, so the
 * attack clip must exist already). The node is looked up first and must be unique, so a bad name
 * fails before anything changes. Returns the build step text (no leading separator).
 */
export function applySpin(doc: Document, spin: SpinSpec, node: Node = findSpinNode(doc, spin)): string {
  const attacks = doc.getRoot().listAnimations().filter((a) => ATTACK_NAME.test(a.getName()));
  for (const clip of attacks) addSpin(doc, clip, node, spin);
  return `spin of "${spin.node}" ${spin.turns} turn(s) about ${spin.axis} during ${attacks.map((a) => a.getName()).join(', ') || 'no attack clip'} (code-made, not part of the source)`;
}

/**
 * Bends `bone` forward (about the rider's own +X, which pitches +Y toward +Z) by up to `deg` at
 * `lunge` seconds into the clip, eased in and out, composed with the bone's own rotation. The
 * bend is measured in the rider's frame, so it stays a forward bend whatever the bone's local axes.
 */
function addLean(doc: Document, clip: Animation, bone: Node, riderRoot: Node, deg: number, lunge: number): void {
  const duration = clipDuration(clip);
  const own = clip.listChannels().find((c) => c.getTargetNode() === bone && c.getTargetPath() === 'rotation')?.getSampler();
  const ownKeys: number[] = [];
  for (let i = 0; i < (own?.getInput()?.getCount() ?? 0); i++) ownKeys.push(own!.getInput()!.getScalar(i));
  const times = sampleTimes(duration, [lunge, ...ownKeys]);
  const parent = bone.getParentNode();
  const forward = new THREE.Vector3(1, 0, 0);
  const values: number[] = [];
  for (const t of times) {
    const base = toQuat((own && sampleChannel(own, 'rotation', t)) ?? bone.getRotation());
    const bend = new THREE.Quaternion().setFromAxisAngle(forward, eased([0, lunge, duration], [0, deg * DEG, 0], t));
    // the bone's parent, in the rider's frame at this time: q' = P^-1 * bend * P * q
    const worldOf = posedWorlds(doc, clip.getName(), t);
    const p = new THREE.Quaternion();
    if (parent) new THREE.Matrix4().fromArray(worldOf(riderRoot)).invert().multiply(new THREE.Matrix4().fromArray(worldOf(parent))).decompose(new THREE.Vector3(), p, new THREE.Vector3());
    const q = p.clone().invert().multiply(bend).multiply(p).multiply(base);
    values.push(q.x, q.y, q.z, q.w);
  }
  replaceTrack(doc, clip, bone, 'rotation', times, values);
}

/**
 * Merges the rider document into the machine document and hangs the rider under the attach node.
 * The machine should be normalised and its code-made clips made (the rider is fitted to the
 * machine's frame, so it never changes the machine's own fit). The rider document is not changed.
 * Returns the build step text.
 */
export function combineRider(machine: Document, rider: Document, spec: RiderSpec, opts: CombineOptions): string {
  const attach = uniqueNode(machine, spec.attach, 'attach node', 'machine');
  const spinNode = opts.spin ? findSpinNode(machine, opts.spin) : null; // looked up before the rider's nodes are merged in
  const leanBone = spec.lean ? uniqueNode(rider, spec.lean.bone, 'lean bone', 'rider') : null;
  const riderScene = rider.getRoot().getDefaultScene() ?? rider.getRoot().listScenes()[0];
  if (!riderScene) throw new Error(`rider "${opts.riderId}" has no scene`);

  // Where the attach node sits in the machine's model frame, so offset and scale keep their units under a scaled node.
  const frameWorld = opts.frame ? matrixOf(opts.frame) : new THREE.Matrix4();
  const attachScale = new THREE.Vector3();
  new THREE.Matrix4().copy(frameWorld).invert().multiply(matrixOf(attach)).decompose(new THREE.Vector3(), new THREE.Quaternion(), attachScale);
  if (!(attachScale.x > EPS && attachScale.y > EPS && attachScale.z > EPS)) throw new Error(`rider: attach node "${spec.attach}" has a zero scale`);

  const before = new Set(machine.getRoot().listAnimations());
  const map = mergeDocuments(machine, rider);
  joinBuffers(machine);
  const mergedScene = map.get(riderScene) as Scene;
  for (const other of rider.getRoot().listScenes()) if (other !== riderScene) (map.get(other) as Scene).dispose();
  const [yaw, pitch, roll] = spec.rotation ?? [0, 0, 0];
  const turn = new THREE.Quaternion().setFromEuler(new THREE.Euler(pitch * DEG, yaw * DEG, roll * DEG, 'YXZ'));
  const riderRoot = machine
    .createNode('rider')
    .setTranslation([spec.offset[0] / attachScale.x, spec.offset[1] / attachScale.y, spec.offset[2] / attachScale.z])
    .setRotation([turn.x, turn.y, turn.z, turn.w])
    .setScale([spec.scale / attachScale.x, spec.scale / attachScale.y, spec.scale / attachScale.z]);
  for (const child of mergedScene.listChildren()) {
    mergedScene.removeChild(child);
    riderRoot.addChild(child);
  }
  mergedScene.dispose();
  attach.addChild(riderRoot);
  const mappedLean = leanBone ? (map.get(leanBone) as Node) : null;

  // One animation per clip name: the machine's, plus the rider's channels at the machine's duration.
  const all = machine.getRoot().listAnimations();
  const merged: string[] = [];
  const riderOnly: string[] = [];
  for (const clip of all.filter((a) => !before.has(a))) {
    const target = all.find((a) => before.has(a) && a.getName() === clip.getName());
    if (target) {
      foldClip(machine, target, clip);
      merged.push(clip.getName());
    } else riderOnly.push(clip.getName());
  }
  const machineOnly = all.filter((a) => before.has(a) && !merged.includes(a.getName())).map((a) => a.getName());

  // Code-made motion on the attack clips; the spin goes first so the lean sees the spun parent chain.
  const spinText = opts.spin && spinNode ? applySpin(machine, opts.spin, spinNode) : '';
  const attacks = machine.getRoot().listAnimations().filter((a) => ATTACK_NAME.test(a.getName()));
  for (const clip of attacks) {
    if (mappedLean && spec.lean) addLean(machine, clip, mappedLean, riderRoot, spec.lean.deg, opts.lungeTime(clip.getName(), clipDuration(clip)));
  }

  const parts = [
    `rider: "${opts.riderId}" on "${spec.attach}" (offset ${spec.offset.join(', ')}${spec.rotation ? `, rotation ${spec.rotation.join(', ')}` : ''}, scale ${spec.scale}) merged into the machine; clips merged: ${merged.join(', ') || 'none'} (rider channels time-scaled to the machine clip)`,
  ];
  if (machineOnly.length > 0) parts.push(`machine only: ${machineOnly.join(', ')}`);
  if (riderOnly.length > 0) parts.push(`rider only: ${riderOnly.join(', ')}`);
  let text = parts.join('; ');
  if (spec.lean) text += `; lean of "${spec.lean.bone}" ${spec.lean.deg} deg forward at the lunge of ${attacks.map((a) => a.getName()).join(', ') || 'no attack clip'} (code-made, not part of the source)`;
  if (spinText) text += `; ${spinText}`;
  return text;
}
