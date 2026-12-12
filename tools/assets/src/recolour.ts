// Recolour: remaps the luminance of a material's base-colour texture onto a dark -> light colour
// ramp, or turns the hue of the pixels in one hue range, so a model keeps its painted detail but
// changes colour (no new detail is made).
import type { Document, Material, Texture } from '@gltf-transform/core';
import sharp from 'sharp';
import { isHueRecolour } from './manifest.js';
import type { HueRecolour, Recolour } from './manifest.js';

/** Rec. 709 luma weights. */
const LUMA = [0.2126, 0.7152, 0.0722] as const;
const LOW_PERCENTILE = 2;
const HIGH_PERCENTILE = 98;
/** Pixels less saturated than this (HSV) keep their colour in the hue form unless minSaturation says otherwise. */
const MIN_SATURATION = 0.2;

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

/** HSV of 0-1 RGB: hue in degrees [0, 360), saturation and value 0-1. */
function toHsv(r: number, g: number, b: number): [number, number, number] {
  const max = Math.max(r, g, b);
  const d = max - Math.min(r, g, b);
  let h = 0;
  if (d > 0) h = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return [(h * 60 + 360) % 360, max > 0 ? d / max : 0, max];
}

/** 0-1 RGB of an HSV colour (hue in degrees, any value; saturation and value 0-1). */
function fromHsv(h: number, s: number, v: number): [number, number, number] {
  const f = (n: number): number => {
    const k = (n + h / 60) % 6;
    return v - v * s * Math.max(0, Math.min(k, 4 - k, 1));
  };
  return [f(5), f(3), f(1)];
}

/** Names of the materials that use `tex` as their base colour. */
const materialsOf = (tex: Texture): string[] => tex.listParents().filter((p): p is Material => p.propertyType === 'Material').map((m) => m.getName());

/** True when `h` lies in [from, to], read as wrapping past 360 when from > to. */
const inRange = (h: number, [from, to]: readonly [number, number]): boolean => (from <= to ? h >= from && h <= to : h >= from || h <= to);

/**
 * Turns the hue of every pixel whose hue lies in `spec.hue` and whose saturation is at least
 * `spec.minSaturation` by `spec.shift` degrees, keeping its saturation, value and alpha; every other
 * pixel keeps its bytes. Returns a PNG and the number of pixels changed and in all.
 */
async function shiftHue(image: Uint8Array, spec: HueRecolour): Promise<{ png: Uint8Array; changed: number; pixels: number }> {
  const { data, info } = await sharp(image).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const pixels = data.length / 4;
  const minSaturation = spec.minSaturation ?? MIN_SATURATION;
  const turn = ((spec.shift % 360) + 360) % 360;
  let changed = 0;
  for (let i = 0; i < pixels; i++) {
    const [h, s, v] = toHsv(data[i * 4]! / 255, data[i * 4 + 1]! / 255, data[i * 4 + 2]! / 255);
    if (s < minSaturation || !inRange(h, spec.hue)) continue;
    const rgb = fromHsv((h + turn) % 360, s, v);
    for (let c = 0; c < 3; c++) data[i * 4 + c] = Math.round(rgb[c]! * 255);
    changed++;
  }
  const png = await sharp(data, { raw: { width: info.width, height: info.height, channels: 4 } }).png().toBuffer();
  return { png: new Uint8Array(png), changed, pixels };
}

/**
 * Recolours the base-colour texture of every material whose name contains a spec's `material`
 * (case-insensitive), by that spec: the luminance ramp of the ramp form, or the hue turn of the
 * hue form (see Recolour). Fails, changing nothing, when a pattern matches no material, a material
 * matches two patterns or has no base-colour texture, or a texture is also used by a material no
 * pattern matched. Returns the build step text.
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
  const turned: string[] = [];
  for (const [tex, spec] of plan) {
    const image = tex.getImage();
    if (!image) throw new Error(`recolour: texture "${tex.getName()}" has no image data`);
    if (isHueRecolour(spec)) {
      const { png, changed, pixels } = await shiftHue(image, spec);
      tex.setImage(png).setMimeType('image/png');
      turned.push(`${tex.getName() || 'texture'} of ${materialsOf(tex).join(', ')}: hue ${spec.hue[0]}-${spec.hue[1]} deg turned by ${spec.shift} deg where saturation >= ${spec.minSaturation ?? MIN_SATURATION} (${changed} of ${pixels} pixels)`);
    } else {
      tex.setImage(await remap(image, spec.dark, spec.light)).setMimeType('image/png');
    }
  }
  const parts: string[] = [];
  const ramps = [...plan.values()].filter((spec) => !isHueRecolour(spec)).length;
  if (ramps > 0) {
    const names = [...specOf].filter(([, spec]) => !isHueRecolour(spec)).map(([m]) => m.getName());
    parts.push(`${ramps} texture(s) mapped by luminance onto dark -> light ramps for ${names.join(', ')}`);
  }
  if (turned.length > 0) parts.push(`${turned.length} texture(s) hue-turned: ${turned.join('; ')}`);
  return `recolour: ${parts.join('; ')}`;
}
