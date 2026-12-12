import { Document } from '@gltf-transform/core';
import type { Texture } from '@gltf-transform/core';
import { EXTTextureWebP } from '@gltf-transform/extensions';
import sharp from 'sharp';
import { MIN_TEXTURE_SIDE, WEBP_QUALITY, WEBP_QUALITY_LOW } from './config.js';

/**
 * Texture slots the game's toon treatment reads: base colour, normal, emissive, the metallic-roughness
 * texture (blue channel) and the spec-gloss diffuse and specular-glossiness textures.
 */
const READ_SLOTS: ReadonlySet<string> = new Set(['baseColorTexture', 'normalTexture', 'emissiveTexture', 'metallicRoughnessTexture', 'diffuseTexture', 'specularGlossinessTexture']);
/** Slots whose texture is a colour image (the others hold data and may be shrunk first). */
const COLOUR_SLOTS: ReadonlySet<string> = new Set(['baseColorTexture', 'diffuseTexture']);

/**
 * Detaches every texture slot the toon treatment never reads: occlusion, and the textures of
 * extensions such as clearcoat, sheen or transmission. A texture that a read slot also uses stays.
 * Textures left without a user are disposed. Returns the build step text.
 */
export function dropUnusedTextureSlots(doc: Document): string {
  const graph = doc.getGraph();
  const dropped = new Map<string, number>();
  const textures: Texture[] = doc.getRoot().listTextures();
  for (const tex of textures) {
    for (const edge of graph.listParentEdges(tex)) {
      const parent = edge.getParent() as { propertyType?: string };
      if (parent.propertyType === 'Root') continue;
      const slot = edge.getName();
      if (READ_SLOTS.has(slot)) continue;
      edge.dispose();
      const label = slot.replace(/Texture$/, '');
      dropped.set(label, (dropped.get(label) ?? 0) + 1);
    }
  }
  let removed = 0;
  for (const tex of textures) {
    if (graph.listParentEdges(tex).every((e) => (e.getParent() as { propertyType?: string }).propertyType === 'Root')) {
      tex.dispose();
      removed++;
    }
  }
  if (dropped.size === 0) return 'texture slots: nothing to drop, every texture slot is read by the toon treatment';
  const list = [...dropped].map(([slot, n]) => `${n} ${slot}`).join(', ');
  return `texture slots: dropped slots the toon treatment never reads (${list}), ${removed} texture(s) removed`;
}

/** The original image of a texture and whether it is a colour texture (base colour) or data (normal, metal/spec, emissive). */
export type TextureSources = Map<Texture, { image: Uint8Array; colour: boolean }>;

/** Remembers each texture's original image, so every re-encode starts from the source, never from a lossy copy. */
export function captureTextureSources(doc: Document): TextureSources {
  const graph = doc.getGraph();
  const out: TextureSources = new Map();
  for (const tex of doc.getRoot().listTextures()) {
    const image = tex.getImage();
    if (!image) throw new Error(`texture "${tex.getName()}" has no image data`);
    if (tex.getMimeType() === 'image/ktx2') throw new Error(`texture "${tex.getName()}" is KTX2, which is not supported`);
    const colour = graph.listParentEdges(tex).some((e) => COLOUR_SLOTS.has(e.getName()));
    out.set(tex, { image: image.slice(), colour });
  }
  return out;
}

/** How a re-encode treats the two texture groups. */
type Plan = { maxSize: number; colourQuality: number; colourHalvings: number; dataHalvings: number };

function targetSize(w: number, h: number, maxSize: number, halvings: number): [number, number] {
  // fit inside maxSize x maxSize, never enlarging
  const f = Math.min(1, maxSize / Math.max(w, h));
  let tw = Math.max(1, Math.round(w * f));
  let th = Math.max(1, Math.round(h * f));
  for (let i = 0; i < halvings; i++) {
    const nw = Math.max(1, Math.round(tw / 2));
    const nh = Math.max(1, Math.round(th / 2));
    if (Math.min(nw, nh) < MIN_TEXTURE_SIDE) break;
    tw = nw;
    th = nh;
  }
  return [tw, th];
}

/** Re-encodes every captured texture from its original as WebP under the plan. Returns how many changed size. */
async function encodeTextures(doc: Document, sources: TextureSources, plan: Plan): Promise<number> {
  // Teaches gltf-transform's image utilities to read WebP headers (done by NodeIO, but not by a bare Document).
  EXTTextureWebP.register();
  let resized = 0;
  for (const tex of doc.getRoot().listTextures()) {
    const src = sources.get(tex);
    if (!src) continue;
    const before = await sharp(src.image).metadata();
    const [w, h] = targetSize(before.width ?? 1, before.height ?? 1, plan.maxSize, src.colour ? plan.colourHalvings : plan.dataHalvings);
    let pipe = sharp(src.image);
    if (w !== before.width || h !== before.height) pipe = pipe.resize({ width: w, height: h, fit: 'fill' });
    const out = await pipe.webp({ quality: src.colour ? plan.colourQuality : WEBP_QUALITY }).toBuffer();
    if (w !== before.width || h !== before.height) resized++;
    tex.setImage(new Uint8Array(out)).setMimeType('image/webp');
  }
  if (!doc.getRoot().listExtensionsUsed().some((e) => e.extensionName === 'EXT_texture_webp')) {
    doc.createExtension(EXTTextureWebP).setRequired(true);
  }
  return resized;
}

/**
 * Resizes every texture to fit within maxSize x maxSize (never enlarging) and re-encodes it as WebP.
 * `sources` defaults to the textures' current images.
 */
export async function processTextures(doc: Document, maxSize: number, sources: TextureSources = captureTextureSources(doc)): Promise<string> {
  const count = doc.getRoot().listTextures().length;
  if (count === 0) return 'textures: none';
  const resized = await encodeTextures(doc, sources, { maxSize, colourQuality: WEBP_QUALITY, colourHalvings: 0, dataHalvings: 0 });
  return `textures: ${count} re-encoded as WebP q${WEBP_QUALITY}, ${resized} resized to fit ${maxSize}`;
}

export type FitOptions = {
  maxSize: number;
  maxBytes: number;
  /** The size in bytes the file would have now (writes the document). */
  measure: () => Promise<number>;
};

/** Total pixels of all textures. */
async function textureArea(doc: Document): Promise<number> {
  let a = 0;
  for (const t of doc.getRoot().listTextures()) {
    const m = await sharp(t.getImage()!).metadata();
    a += (m.width ?? 0) * (m.height ?? 0);
  }
  return a;
}

const mb = (n: number): string => `${(n / 1e6).toFixed(2)} MB`;

/**
 * Brings the file under maxBytes by steps, re-measuring after each and stopping at the first that
 * fits: (a) normal, metal/spec and emissive textures to half size, (b) colour textures to WebP q75,
 * (c) colour textures to half size, (d) those data textures halved again. No texture is enlarged or
 * made smaller than MIN_TEXTURE_SIDE on its shorter side; a step that would change nothing is skipped.
 * Returns the steps taken and the final size (still over maxBytes when nothing fit).
 */
export async function fitTextureBytes(doc: Document, sources: TextureSources, opts: FitOptions): Promise<{ steps: string[]; bytes: number }> {
  let bytes = await opts.measure();
  const steps: string[] = [];
  if (bytes <= opts.maxBytes) return { steps, bytes };
  const hasColour = doc.getRoot().listTextures().some((t) => sources.get(t)?.colour);
  const plan: Plan = { maxSize: opts.maxSize, colourQuality: WEBP_QUALITY, colourHalvings: 0, dataHalvings: 0 };
  // `resizing` stages only count when they make some texture smaller than the step before; the others need a colour texture.
  const stages: { label: string; apply: () => void; resizing: boolean; applies: boolean }[] = [
    { label: 'normal, metal/spec and emissive textures to half size', apply: () => void (plan.dataHalvings = 1), resizing: true, applies: true },
    { label: `colour textures to WebP q${WEBP_QUALITY_LOW}`, apply: () => void (plan.colourQuality = WEBP_QUALITY_LOW), resizing: false, applies: hasColour },
    { label: 'colour textures to half size', apply: () => void (plan.colourHalvings = 1), resizing: true, applies: hasColour },
    { label: 'normal, metal/spec and emissive textures to quarter size', apply: () => void (plan.dataHalvings = 2), resizing: true, applies: true },
  ];
  let area = await textureArea(doc);
  for (const stage of stages) {
    if (!stage.applies) continue;
    stage.apply();
    await encodeTextures(doc, sources, plan);
    const nextArea = await textureArea(doc);
    if (stage.resizing && nextArea >= area) continue; // no texture could get smaller: nothing to measure
    area = nextArea;
    const next = await opts.measure();
    steps.push(`fit bytes: ${stage.label} (${mb(bytes)} -> ${mb(next)})`);
    bytes = next;
    if (bytes <= opts.maxBytes) break;
  }
  return { steps, bytes };
}
