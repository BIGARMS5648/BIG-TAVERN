// Generates the tiny skinned .glb fixtures used by the tests (nothing is downloaded).
// Run: pnpm exec tsx tools/assets/test/fixtures/make-sample.ts
import { Document, NodeIO } from '@gltf-transform/core';
import type { Accessor, Animation, AnimationSampler, Node } from '@gltf-transform/core';
import { fileURLToPath } from 'node:url';
import { mkdirSync } from 'node:fs';
import sharp from 'sharp';

/** Rest-pose joint heights of the sample skeleton (world y of Hips, Spine, Head). */
export const SAMPLE_JOINT_Y = [0.5, 1.5, 2.5] as const;
/** The skinned box spans x 1..2, y 0.5..2.5, z -3..-2 in the bind pose. */
export const SAMPLE_BOX = { min: [1, 0.5, -3], max: [2, 2.5, -2] } as const;

export type SampleOptions = {
  /** Texture size; null for no texture. */
  texture?: { width: number; height: number } | null;
  /** Skinned mesh made of a bumpy grid with n x n quads (2 n^2 triangles) instead of the box. */
  grid?: number;
};

type Rig = { skeletonRoot: Node; joints: Node[]; armature: Node };

function makeRig(doc: Document): Rig {
  const hips = doc.createNode('Hips').setTranslation([1.5, SAMPLE_JOINT_Y[0], -2.5]);
  const spine = doc.createNode('Spine').setTranslation([0, 1, 0]);
  const head = doc.createNode('Head').setTranslation([0, 1, 0]);
  hips.addChild(spine);
  spine.addChild(head);
  const armature = doc.createNode('Armature').addChild(hips);
  return { skeletonRoot: hips, joints: [hips, spine, head], armature };
}

/** Joint world positions are pure translations, so the inverse bind matrix is a negated translation. */
function inverseBind(buffer: ReturnType<Document['createBuffer']>, doc: Document, rig: Rig): Accessor {
  const jointWorld = [
    [1.5, SAMPLE_JOINT_Y[0], -2.5],
    [1.5, SAMPLE_JOINT_Y[1], -2.5],
    [1.5, SAMPLE_JOINT_Y[2], -2.5],
  ];
  const data = new Float32Array(rig.joints.length * 16);
  jointWorld.forEach((p, i) => {
    data.set([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, -(p[0] ?? 0), -(p[1] ?? 0), -(p[2] ?? 0), 1], i * 16);
  });
  return doc.createAccessor('ibm').setType('MAT4').setArray(data).setBuffer(buffer);
}

function boxGeometry(): { pos: number[]; idx: number[]; uv: number[] } {
  const { min, max } = SAMPLE_BOX;
  const pos: number[] = [];
  for (let i = 0; i < 8; i++) {
    pos.push(i & 1 ? max[0] : min[0], i & 2 ? max[1] : min[1], i & 4 ? max[2] : min[2]);
  }
  const quads = [
    [0, 1, 3, 2],
    [4, 6, 7, 5],
    [0, 2, 6, 4],
    [1, 5, 7, 3],
    [0, 4, 5, 1],
    [2, 3, 7, 6],
  ];
  const idx: number[] = [];
  for (const q of quads) idx.push(q[0]!, q[1]!, q[2]!, q[0]!, q[2]!, q[3]!);
  const uv: number[] = [];
  for (let i = 0; i < 8; i++) uv.push(i & 1, i & 2 ? 1 : 0);
  return { pos, idx, uv };
}

function gridGeometry(n: number): { pos: number[]; idx: number[]; uv: number[] } {
  const pos: number[] = [];
  const uv: number[] = [];
  for (let j = 0; j <= n; j++) {
    for (let i = 0; i <= n; i++) {
      const u = i / n;
      const v = j / n;
      // x 1..2, y 0.5..2.5, z -3..-2 with a smooth bump so the surface is not flat.
      pos.push(1 + u, 0.5 + 2 * v, -3 + 0.5 + 0.5 * Math.sin(u * 6) * Math.cos(v * 5));
      uv.push(u, v);
    }
  }
  const idx: number[] = [];
  const row = n + 1;
  for (let j = 0; j < n; j++) {
    for (let i = 0; i < n; i++) {
      const a = j * row + i;
      idx.push(a, a + 1, a + row + 1, a, a + row + 1, a + row);
    }
  }
  return { pos, idx, uv };
}

function addAnimations(doc: Document, rig: Rig, buffer: ReturnType<Document['createBuffer']>): void {
  const [hips, spine] = rig.joints as [Node, Node, Node];
  const acc = (type: 'SCALAR' | 'VEC3' | 'VEC4', arr: number[]): Accessor =>
    doc.createAccessor().setType(type).setArray(new Float32Array(arr)).setBuffer(buffer);

  // "Take 001": 4 s. Hips translation (X moves 0 -> 4 linearly, Y bobs, Z drifts) and a spine rotation.
  const take = doc.createAnimation('Take 001');
  const times = [0, 1, 2, 3, 4];
  const hipsT = [1.5, 0.5, -2.5, 2.5, 0.75, -2.0, 3.5, 0.5, -1.5, 4.5, 0.75, -1.0, 5.5, 0.5, -0.5];
  const addTrack = (anim: Animation, node: Node, path: 'translation' | 'rotation' | 'scale', sampler: AnimationSampler): void => {
    anim.addSampler(sampler);
    anim.addChannel(doc.createAnimationChannel().setTargetNode(node).setTargetPath(path).setSampler(sampler));
  };
  addTrack(take, hips, 'translation', doc.createAnimationSampler().setInterpolation('LINEAR').setInput(acc('SCALAR', times)).setOutput(acc('VEC3', hipsT)));
  const spineQ: number[] = [];
  for (const t of times) {
    const a = (t / 4) * (Math.PI / 2);
    spineQ.push(Math.sin(a / 2), 0, 0, Math.cos(a / 2));
  }
  addTrack(take, spine, 'rotation', doc.createAnimationSampler().setInterpolation('LINEAR').setInput(acc('SCALAR', times)).setOutput(acc('VEC4', spineQ)));

  // "Run": 1 s, STEP-interpolated spine scale and a LINEAR hips translation.
  const run = doc.createAnimation('Run');
  addTrack(run, hips, 'translation', doc.createAnimationSampler().setInterpolation('LINEAR').setInput(acc('SCALAR', [0, 0.5, 1])).setOutput(acc('VEC3', [1.5, 0.5, -2.5, 1.5, 0.7, -2.5, 1.5, 0.5, -2.5])));
  addTrack(run, spine, 'scale', doc.createAnimationSampler().setInterpolation('STEP').setInput(acc('SCALAR', [0, 0.5, 1])).setOutput(acc('VEC3', [1, 1, 1, 2, 2, 2, 3, 3, 3])));
}

export async function makeSampleDocument(opts: SampleOptions = {}): Promise<Document> {
  const doc = new Document();
  const buffer = doc.createBuffer();
  const rig = makeRig(doc);
  const geo = opts.grid !== undefined ? gridGeometry(opts.grid) : boxGeometry();
  const vcount = geo.pos.length / 3;

  // Skin weights by height: bottom third on Hips, middle on Spine, top on Head.
  const joints = new Uint16Array(vcount * 4);
  const weights = new Float32Array(vcount * 4);
  const y0 = SAMPLE_BOX.min[1];
  const y1 = SAMPLE_BOX.max[1];
  for (let i = 0; i < vcount; i++) {
    const t = ((geo.pos[i * 3 + 1] ?? y0) - y0) / (y1 - y0);
    const j = t < 1 / 3 ? 0 : t < 2 / 3 ? 1 : 2;
    joints[i * 4] = j;
    weights[i * 4] = 1;
  }

  const material = doc.createMaterial('body_mat').setBaseColorFactor([0.8, 0.5, 0.3, 1]);
  const texSpec = opts.texture === undefined ? { width: 2048, height: 512 } : opts.texture;
  if (texSpec) {
    const { width, height } = texSpec;
    const raw = Buffer.alloc(width * height * 3);
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const o = (y * width + x) * 3;
        raw[o] = (x * 255) / width;
        raw[o + 1] = (y * 255) / height;
        raw[o + 2] = 128;
      }
    }
    const png = await sharp(raw, { raw: { width, height, channels: 3 } }).png().toBuffer();
    const tex = doc.createTexture('body_tex').setImage(new Uint8Array(png)).setMimeType('image/png');
    material.setBaseColorTexture(tex);
  }

  const prim = doc
    .createPrimitive()
    .setMaterial(material)
    .setIndices(doc.createAccessor().setType('SCALAR').setArray(new Uint32Array(geo.idx)).setBuffer(buffer))
    .setAttribute('POSITION', doc.createAccessor().setType('VEC3').setArray(new Float32Array(geo.pos)).setBuffer(buffer))
    .setAttribute('TEXCOORD_0', doc.createAccessor().setType('VEC2').setArray(new Float32Array(geo.uv)).setBuffer(buffer))
    .setAttribute('JOINTS_0', doc.createAccessor().setType('VEC4').setArray(joints).setBuffer(buffer))
    .setAttribute('WEIGHTS_0', doc.createAccessor().setType('VEC4').setArray(weights).setBuffer(buffer));
  const mesh = doc.createMesh('Body').addPrimitive(prim);

  const skin = doc.createSkin('Skin').setInverseBindMatrices(inverseBind(buffer, doc, rig)).setSkeleton(rig.skeletonRoot);
  rig.joints.forEach((j) => skin.addJoint(j));
  // The mesh node transform is ignored by glTF for skinned meshes; give it a decoy to prove that.
  const bodyNode = doc.createNode('Body').setMesh(mesh).setSkin(skin).setTranslation([10, 0, 0]);

  // A display base: a rigid mesh with its own material that the manifest hides.
  const baseMat = doc.createMaterial('base_mat').setBaseColorFactor([0.2, 0.2, 0.2, 1]);
  const basePrim = doc
    .createPrimitive()
    .setMaterial(baseMat)
    .setIndices(doc.createAccessor().setType('SCALAR').setArray(new Uint16Array([0, 1, 2])).setBuffer(buffer))
    .setAttribute('POSITION', doc.createAccessor().setType('VEC3').setArray(new Float32Array([-5, -1, -5, 5, -1, -5, 0, -1, 5])).setBuffer(buffer));
  const baseNode = doc.createNode('display_base').setMesh(doc.createMesh('base_mesh').addPrimitive(basePrim));

  const scene = doc.createScene('Scene').addChild(rig.armature).addChild(bodyNode).addChild(baseNode);
  doc.getRoot().setDefaultScene(scene);
  // Things the pipeline must drop: a second scene and a camera.
  const extra = doc.createScene('Other').addChild(doc.createNode('Cam').setCamera(doc.createCamera('cam')));
  void extra;

  addAnimations(doc, rig, buffer);
  return doc;
}

async function main(): Promise<void> {
  const dir = fileURLToPath(new URL('.', import.meta.url));
  mkdirSync(dir, { recursive: true });
  const io = new NodeIO();
  await io.write(`${dir}sample.glb`, await makeSampleDocument());
  // 100 x 100 quads = 20,000 triangles, small texture.
  await io.write(`${dir}big.glb`, await makeSampleDocument({ grid: 100, texture: { width: 64, height: 64 } }));
}

if (process.argv[1] !== undefined && fileURLToPath(import.meta.url) === process.argv[1]) {
  await main();
}
