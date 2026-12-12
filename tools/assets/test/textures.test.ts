import { describe, expect, it } from 'vitest';
import { Document, NodeIO } from '@gltf-transform/core';
import type { Texture } from '@gltf-transform/core';
import { EXTTextureWebP, KHRMaterialsClearcoat, KHRMaterialsPBRSpecularGlossiness } from '@gltf-transform/extensions';
import { randomBytes } from 'node:crypto';
import sharp from 'sharp';
import { captureTextureSources, dropUnusedTextureSlots, fitTextureBytes, processTextures } from '../src/textures.js';

async function noisePng(size: number): Promise<Uint8Array> {
  const raw = randomBytes(size * size * 3);
  return new Uint8Array(await sharp(raw, { raw: { width: size, height: size, channels: 3 } }).png().toBuffer());
}

function texture(doc: Document, name: string, png: Uint8Array): Texture {
  return doc.createTexture(name).setImage(png).setMimeType('image/png');
}

async function measure(doc: Document): Promise<number> {
  const io = new NodeIO().registerExtensions([EXTTextureWebP, KHRMaterialsClearcoat]);
  return (await io.writeBinary(doc)).byteLength;
}

/** A material with base colour, normal and metallic-roughness noise textures of the given size. */
async function noisyDoc(size: number): Promise<Document> {
  const doc = new Document();
  doc.createBuffer();
  const png = await noisePng(size);
  const mat = doc
    .createMaterial('m')
    .setBaseColorTexture(texture(doc, 'colour', png))
    .setNormalTexture(texture(doc, 'normal', png))
    .setMetallicRoughnessTexture(texture(doc, 'mr', png));
  doc.createScene('s').addChild(doc.createNode('n').setMesh(doc.createMesh('mesh').addPrimitive(doc.createPrimitive().setMaterial(mat))));
  return doc;
}

describe('dropUnusedTextureSlots', () => {
  it('removes an occlusion texture and its texture, and keeps the slots the toon treatment reads', async () => {
    const doc = new Document();
    const png = await noisePng(64);
    const mat = doc
      .createMaterial('m')
      .setBaseColorTexture(texture(doc, 'colour', png))
      .setNormalTexture(texture(doc, 'normal', png))
      .setEmissiveTexture(texture(doc, 'emissive', png))
      .setMetallicRoughnessTexture(texture(doc, 'mr', png))
      .setOcclusionTexture(texture(doc, 'occlusion', png));
    const log = dropUnusedTextureSlots(doc);
    expect(mat.getOcclusionTexture()).toBeNull();
    expect(mat.getBaseColorTexture()).not.toBeNull();
    expect(mat.getNormalTexture()).not.toBeNull();
    expect(mat.getEmissiveTexture()).not.toBeNull();
    expect(mat.getMetallicRoughnessTexture()).not.toBeNull();
    expect(doc.getRoot().listTextures().map((t) => t.getName()).sort()).toEqual(['colour', 'emissive', 'mr', 'normal']);
    expect(log).toMatch(/1 occlusion/);
  });

  it('keeps an image that a read slot also uses (packed occlusion-roughness-metal)', async () => {
    const doc = new Document();
    const orm = texture(doc, 'orm', await noisePng(64));
    const mat = doc.createMaterial('m').setMetallicRoughnessTexture(orm).setOcclusionTexture(orm);
    dropUnusedTextureSlots(doc);
    expect(mat.getOcclusionTexture()).toBeNull();
    expect(mat.getMetallicRoughnessTexture()).toBe(orm);
    expect(doc.getRoot().listTextures()).toHaveLength(1);
  });

  it('removes clearcoat textures and reports them', async () => {
    const doc = new Document();
    const ext = doc.createExtension(KHRMaterialsClearcoat);
    const coat = ext.createClearcoat().setClearcoatTexture(texture(doc, 'coat', await noisePng(64)));
    const mat = doc.createMaterial('m').setExtension('KHR_materials_clearcoat', coat);
    const log = dropUnusedTextureSlots(doc);
    expect(coat.getClearcoatTexture()).toBeNull();
    expect(mat.getBaseColorTexture()).toBeNull();
    expect(doc.getRoot().listTextures()).toHaveLength(0);
    expect(log).toMatch(/clearcoat/);
  });

  it('keeps the spec-gloss diffuse and specular textures, which the treatment reads', async () => {
    const doc = new Document();
    const ext = doc.createExtension(KHRMaterialsPBRSpecularGlossiness);
    const sg = ext
      .createPBRSpecularGlossiness()
      .setDiffuseTexture(texture(doc, 'diffuse', await noisePng(64)))
      .setSpecularGlossinessTexture(texture(doc, 'spec', await noisePng(64)));
    doc.createMaterial('m').setExtension('KHR_materials_pbrSpecularGlossiness', sg);
    expect(dropUnusedTextureSlots(doc)).toMatch(/nothing/);
    expect(sg.getDiffuseTexture()).not.toBeNull();
    expect(sg.getSpecularGlossinessTexture()).not.toBeNull();
    expect(captureTextureSources(doc).size).toBe(2);
    expect([...captureTextureSources(doc).values()].filter((v) => v.colour)).toHaveLength(1);
  });

  it('reports nothing dropped when every slot is read', async () => {
    const doc = await noisyDoc(64);
    expect(dropUnusedTextureSlots(doc)).toMatch(/nothing/);
    expect(doc.getRoot().listTextures()).toHaveLength(3);
  });
});

describe('fitTextureBytes', () => {
  async function encoded(size: number): Promise<{ doc: Document; sources: ReturnType<typeof captureTextureSources>; bytes: number }> {
    const doc = await noisyDoc(size);
    const sources = captureTextureSources(doc);
    await processTextures(doc, 1024, sources);
    return { doc, sources, bytes: await measure(doc) };
  }

  it('does nothing when the file already fits', async () => {
    const { doc, sources, bytes } = await encoded(512);
    const r = await fitTextureBytes(doc, sources, { maxSize: 1024, maxBytes: bytes + 1, measure: () => measure(doc) });
    expect(r.steps).toEqual([]);
    expect(r.bytes).toBe(bytes);
  });

  it('steps down in order until the file fits, and lists the steps taken', async () => {
    const { doc, sources, bytes } = await encoded(1024);
    const limit = Math.round(bytes * 0.3);
    const r = await fitTextureBytes(doc, sources, { maxSize: 1024, maxBytes: limit, measure: () => measure(doc) });
    expect(r.bytes).toBeLessThanOrEqual(limit);
    expect(r.bytes).toBe(await measure(doc));
    expect(r.steps.length).toBeGreaterThanOrEqual(2);
    expect(r.steps[0]).toMatch(/normal, metal\/spec and emissive textures to half size/);
    expect(r.steps[1]).toMatch(/colour textures to WebP q75/);
    const sizes = Object.fromEntries(doc.getRoot().listTextures().map((t) => [t.getName(), t.getSize()![0]]));
    expect(sizes.normal).toBeLessThan(1024);
    expect(sizes.mr).toBeLessThan(1024);
  });

  it('stops at the first step that fits', async () => {
    const { doc, sources, bytes } = await encoded(1024);
    const r = await fitTextureBytes(doc, sources, { maxSize: 1024, maxBytes: Math.round(bytes * 0.6), measure: () => measure(doc) });
    expect(r.steps).toHaveLength(1);
    expect(doc.getRoot().listTextures().find((t) => t.getName() === 'colour')!.getSize()).toEqual([1024, 1024]);
  });

  it('never goes below 256 px or upscales, and reports a size that does not fit', async () => {
    const { doc, sources } = await encoded(1024);
    const small = texture(doc, 'small', await noisePng(64));
    doc.getRoot().listMaterials()[0]!.setEmissiveTexture(small);
    const sources2 = captureTextureSources(doc);
    await processTextures(doc, 1024, sources2);
    const r = await fitTextureBytes(doc, sources2, { maxSize: 1024, maxBytes: 1000, measure: () => measure(doc) });
    expect(r.bytes).toBeGreaterThan(1000);
    expect(r.steps).toHaveLength(4);
    expect(r.steps[3]).toMatch(/quarter size/);
    for (const t of doc.getRoot().listTextures()) {
      const [w, h] = t.getSize()!;
      if (t.getName() === 'small') expect([w, h]).toEqual([64, 64]);
      else expect(Math.min(w!, h!)).toBe(t.getName() === 'colour' ? 512 : 256);
    }
    void sources;
  });

  it('skips steps that cannot change anything (no colour texture, textures already at the floor)', async () => {
    const doc = new Document();
    doc.createBuffer();
    const mat = doc.createMaterial('m').setNormalTexture(texture(doc, 'normal', await noisePng(256)));
    doc.createScene('s').addChild(doc.createNode('n').setMesh(doc.createMesh('mesh').addPrimitive(doc.createPrimitive().setMaterial(mat))));
    const sources = captureTextureSources(doc);
    await processTextures(doc, 1024, sources);
    const r = await fitTextureBytes(doc, sources, { maxSize: 1024, maxBytes: 1000, measure: () => measure(doc) });
    expect(r.steps).toEqual([]);
    expect(r.bytes).toBeGreaterThan(1000);
  });
});
