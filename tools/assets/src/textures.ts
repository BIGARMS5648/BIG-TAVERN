import { Document } from '@gltf-transform/core';
import { EXTTextureWebP } from '@gltf-transform/extensions';
import sharp from 'sharp';
import { WEBP_QUALITY } from './config.js';

/** Resizes every texture to fit within maxSize x maxSize (never enlarging) and re-encodes it as WebP. */
export async function processTextures(doc: Document, maxSize: number): Promise<string> {
  // Teaches gltf-transform's image utilities to read WebP headers (done by NodeIO, but not by a bare Document).
  EXTTextureWebP.register();
  const textures = doc.getRoot().listTextures();
  if (textures.length === 0) return 'textures: none';
  let resized = 0;
  for (const tex of textures) {
    const image = tex.getImage();
    if (!image) throw new Error(`texture "${tex.getName()}" has no image data`);
    if (tex.getMimeType() === 'image/ktx2') throw new Error(`texture "${tex.getName()}" is KTX2, which is not supported`);
    const before = await sharp(image).metadata();
    const out = await sharp(image)
      .resize({ width: maxSize, height: maxSize, fit: 'inside', withoutEnlargement: true })
      .webp({ quality: WEBP_QUALITY })
      .toBuffer({ resolveWithObject: true });
    if (before.width !== out.info.width || before.height !== out.info.height) resized++;
    tex.setImage(new Uint8Array(out.data)).setMimeType('image/webp');
  }
  if (!doc.getRoot().listExtensionsUsed().some((e) => e.extensionName === 'EXT_texture_webp')) {
    doc.createExtension(EXTTextureWebP).setRequired(true);
  }
  return `textures: ${textures.length} re-encoded as WebP q${WEBP_QUALITY}, ${resized} resized to fit ${maxSize}`;
}
