// Recolour: remaps the luminance of a material's base-colour texture onto a dark -> light colour
// ramp, so a model keeps its painted detail but changes colour (no new detail is made).
import type { Document, Material, Texture } from '@gltf-transform/core';
import sharp from 'sharp';
import type { Recolour } from './manifest.js';

/** Rec. 709 luma weights. */
const LUMA = [0.2126, 0.7152, 0.0722] as const;
const LOW_PERCENTILE = 2;
const HIGH_PERCENTILE = 98;

/** Percentile p (0-100) of an ascending list, interpolating linearly between neighbours. */
function percentile(sorted: Float64Array, p: number): number {
  const at = (p / 100) * (sorted.length - 1);
  const lo = Math.floor(at);
  const hi = Math.min(sorted.length - 1, lo + 1);
  return sorted[lo]! + (sorted[hi]! - sorted[lo]!) * (at - lo);
}

/**
 * Replaces each pixel's RGB by dark + (light - dark) * t, t being the pixel's luminance scaled
 * between the 2nd and 98th luminance percentiles of the image and clamped to 0-1. Alpha is kept.
 * Returns a PNG.
 */
async function remap(image: Uint8Array, dark: readonly number[], light: readonly number[]): Promise<Uint8Array> {
  const { data, info } = await sharp(image).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const pixels = data.length / 4;
  const luma = new Float64Array(pixels);
  for (let i = 0; i < pixels; i++) luma[i] = (LUMA[0] * data[i * 4]! + LUMA[1] * data[i * 4 + 1]! + LUMA[2] * data[i * 4 + 2]!) / 255;
  const sorted = Float64Array.from(luma).sort();
  const lo = percentile(sorted, LOW_PERCENTILE);
  const span = Math.max(percentile(sorted, HIGH_PERCENTILE) - lo, 1e-4);
  for (let i = 0; i < pixels; i++) {
    const t = Math.min(1, Math.max(0, (luma[i]! - lo) / span));
    for (let c = 0; c < 3; c++) data[i * 4 + c] = Math.round((dark[c]! + (light[c]! - dark[c]!) * t) * 255);
  }
  const png = await sharp(data, { raw: { width: info.width, height: info.height, channels: 4 } }).png().toBuffer();
  return new Uint8Array(png);
}

/**
 * Recolours the base-colour texture of every material whose name contains a spec's `material`
 * (case-insensitive), by the luminance ramp of that spec. Fails, changing nothing, when a pattern
 * matches no material, a material matches two patterns or has no base-colour texture, or a
 * texture is also used by a material no pattern matched. Returns the build step text.
 */
export async function recolourTextures(doc: Document, specs: readonly Recolour[]): Promise<string> {
  const materials = doc.getRoot().listMaterials();
  const specOf = new Map<Material, Recolour>();
  for (const spec of specs) {
    const pattern = spec.material.toLowerCase();
    const hits = materials.filter((m) => m.getName().toLowerCase().includes(pattern));
    if (hits.length === 0) throw new Error(`recolour: "${spec.material}" matches no material (materials: ${materials.map((m) => `"${m.getName()}"`).join(', ') || 'none'})`);
    for (const m of hits) {
      const other = specOf.get(m);
      if (other) throw new Error(`recolour: material "${m.getName()}" matches both "${other.material}" and "${spec.material}"; narrow the patterns`);
      specOf.set(m, spec);
    }
  }
  const plan = new Map<Texture, Recolour>();
  for (const [m, spec] of specOf) {
    const tex = m.getBaseColorTexture();
    if (!tex) throw new Error(`recolour: material "${m.getName()}" has no base-colour texture to recolour; narrow the pattern "${spec.material}"`);
    const users = tex.listParents().filter((p): p is Material => p.propertyType === 'Material');
    const stranger = users.find((u) => !specOf.has(u));
    if (stranger) {
      throw new Error(`recolour: the texture of material "${m.getName()}" is shared with material "${stranger.getName()}", which no pattern matches; recolouring it would change both`);
    }
    const planned = plan.get(tex);
    if (planned && planned !== spec) throw new Error(`recolour: the texture of material "${m.getName()}" is shared by materials of two different patterns ("${planned.material}", "${spec.material}")`);
    plan.set(tex, spec);
  }
  for (const [tex, spec] of plan) {
    const image = tex.getImage();
    if (!image) throw new Error(`recolour: texture "${tex.getName()}" has no image data`);
    tex.setImage(await remap(image, spec.dark, spec.light)).setMimeType('image/png');
  }
  const names = [...specOf.keys()].map((m) => m.getName());
  return `recolour: ${plan.size} texture(s) mapped by luminance onto dark -> light ramps for ${names.join(', ')}`;
}
