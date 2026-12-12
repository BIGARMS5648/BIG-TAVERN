import { describe, expect, it } from 'vitest';
import { Document } from '@gltf-transform/core';
import type { Texture } from '@gltf-transform/core';
import sharp from 'sharp';
import { recolourTextures } from '../src/recolour.js';

/** A 101 x 1 texture: grey ramp 0..100 (so luminance v / 255) with alpha 255 - v. */
async function rampTexture(doc: Document, name: string): Promise<Texture> {
  const raw = Buffer.alloc(101 * 4);
  for (let x = 0; x <= 100; x++) raw.set([x, x, x, 255 - x], x * 4);
  const png = await sharp(raw, { raw: { width: 101, height: 1, channels: 4 } }).png().toBuffer();
  return doc.createTexture(name).setImage(new Uint8Array(png)).setMimeType('image/png');
}

async function pixels(tex: Texture): Promise<number[][]> {
  const { data } = await sharp(tex.getImage()!).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const out: number[][] = [];
  for (let i = 0; i < data.length; i += 4) out.push([data[i]!, data[i + 1]!, data[i + 2]!, data[i + 3]!]);
  return out;
}

async function twoMaterials(): Promise<{ doc: Document; cloth: Texture; skin: Texture }> {
  const doc = new Document();
  const cloth = await rampTexture(doc, 'cloth_tex');
  const skin = await rampTexture(doc, 'skin_tex');
  doc.createMaterial('Goblin_CLOTH_01').setBaseColorTexture(cloth);
  doc.createMaterial('Goblin_Skin').setBaseColorTexture(skin);
  return { doc, cloth, skin };
}

const DARK: [number, number, number] = [0.1, 0.2, 0.3];
const LIGHT: [number, number, number] = [0.9, 0.6, 0.3];
const byte = (x: number): number => Math.round(x * 255);

describe('recolourTextures', () => {
  it('recolours only the matched material (case-insensitive) and leaves the other texture alone', async () => {
    const { doc, cloth, skin } = await twoMaterials();
    const skinBefore = Buffer.from(skin.getImage()!);
    const step = await recolourTextures(doc, [{ material: 'cloth', dark: DARK, light: LIGHT }]);
    expect(Buffer.compare(Buffer.from(skin.getImage()!), skinBefore)).toBe(0);
    const px = await pixels(cloth);
    expect(px[50]).not.toEqual([50, 50, 50, 205]);
    expect(step).toMatch(/^recolour:/);
    expect(step).toContain('Goblin_CLOTH_01');
    expect(step).not.toContain('Goblin_Skin');
  });

  it('maps the 2nd percentile luminance to dark and the 98th to light, in between linearly, alpha unchanged', async () => {
    const { doc, cloth } = await twoMaterials();
    await recolourTextures(doc, [{ material: 'cloth', dark: DARK, light: LIGHT }]);
    const px = await pixels(cloth);
    const at = (t: number): number[] => [0, 1, 2].map((c) => byte(DARK[c]! + (LIGHT[c]! - DARK[c]!) * t));
    // luminance v / 255; 2nd and 98th percentiles of the ramp 0..100 are 2 and 98
    expect(px[0]!.slice(0, 3)).toEqual(at(0)); // darkest pixel -> dark
    expect(px[100]!.slice(0, 3)).toEqual(at(1)); // brightest pixel -> light
    expect(px[2]!.slice(0, 3)).toEqual(at(0));
    expect(px[98]!.slice(0, 3)).toEqual(at(1));
    for (const [x, t] of [[50, 0.5], [26, 0.25], [74, 0.75]] as const) {
      const got = px[x]!.slice(0, 3);
      at(t).forEach((v, c) => expect(Math.abs(got[c]! - v)).toBeLessThanOrEqual(1));
    }
    px.forEach((p, x) => expect(p[3]).toBe(255 - x));
  });

  it('weights the channels with Rec. 709 luminance', async () => {
    const doc = new Document();
    // 3 pixels: pure red, pure green, pure blue: luminance .2126, .7152, .0722
    const raw = Buffer.from([255, 0, 0, 255, 0, 255, 0, 255, 0, 0, 255, 255]);
    const png = await sharp(raw, { raw: { width: 3, height: 1, channels: 4 } }).png().toBuffer();
    const tex = doc.createTexture('t').setImage(new Uint8Array(png)).setMimeType('image/png');
    doc.createMaterial('m').setBaseColorTexture(tex);
    await recolourTextures(doc, [{ material: 'm', dark: [0, 0, 0], light: [1, 1, 1] }]);
    const px = await pixels(tex);
    // blue is darkest -> dark (t 0), green brightest -> light (t 1), red in between
    expect(px[2]!.slice(0, 3)).toEqual([0, 0, 0]);
    expect(px[1]!.slice(0, 3)).toEqual([255, 255, 255]);
    // percentiles of [.0722, .2126, .7152] by linear interpolation: p2 = .0722 + .04 * .1404, p98 = .2126 + .96 * .5026
    const lo = 0.0722 + 0.04 * (0.2126 - 0.0722);
    const hi = 0.2126 + 0.96 * (0.7152 - 0.2126);
    expect(Math.abs(px[0]![0]! - 255 * ((0.2126 - lo) / (hi - lo)))).toBeLessThanOrEqual(1);
  });

  it('fails when the pattern matches no material, naming it', async () => {
    const { doc } = await twoMaterials();
    await expect(recolourTextures(doc, [{ material: 'boots', dark: DARK, light: LIGHT }])).rejects.toThrow(/"boots".*no material/s);
  });

  it('fails instead of recolouring both when a texture is shared with an unmatched material', async () => {
    const doc = new Document();
    const shared = await rampTexture(doc, 'atlas');
    doc.createMaterial('cloth').setBaseColorTexture(shared);
    doc.createMaterial('skin').setBaseColorTexture(shared);
    const before = Buffer.from(shared.getImage()!);
    await expect(recolourTextures(doc, [{ material: 'cloth', dark: DARK, light: LIGHT }])).rejects.toThrow(/shared.*"skin"/s);
    expect(Buffer.compare(Buffer.from(shared.getImage()!), before)).toBe(0);
  });

  it('allows a texture shared by two matched materials, and fails on a matched material without a base-colour texture', async () => {
    const doc = new Document();
    const shared = await rampTexture(doc, 'atlas');
    doc.createMaterial('cloth_a').setBaseColorTexture(shared);
    doc.createMaterial('cloth_b').setBaseColorTexture(shared);
    await expect(recolourTextures(doc, [{ material: 'cloth', dark: DARK, light: LIGHT }])).resolves.toMatch(/cloth_a.*cloth_b/s);
    doc.createMaterial('cloth_plain');
    await expect(recolourTextures(doc, [{ material: 'plain', dark: DARK, light: LIGHT }])).rejects.toThrow(/"cloth_plain".*base-colour texture/s);
  });

  it('fails when two patterns would recolour the same material', async () => {
    const { doc } = await twoMaterials();
    await expect(
      recolourTextures(doc, [{ material: 'cloth', dark: DARK, light: LIGHT }, { material: 'goblin', dark: LIGHT, light: DARK }]),
    ).rejects.toThrow(/"Goblin_CLOTH_01".*"cloth".*"goblin"/s);
  });
});

/** HSV of an RGB byte triple: hue in degrees 0-360, saturation and value 0-1. */
function hsv([r, g, b]: number[]): [number, number, number] {
  const [R, G, B] = [r! / 255, g! / 255, b! / 255];
  const max = Math.max(R, G, B);
  const d = max - Math.min(R, G, B);
  let h = 0;
  if (d > 0) h = max === R ? ((G - B) / d) % 6 : max === G ? (B - R) / d + 2 : (R - G) / d + 4;
  return [(h * 60 + 360) % 360, max > 0 ? d / max : 0, max];
}

/** A one-row texture of the given RGBA pixels on one material. */
async function rowTexture(doc: Document, material: string, px: number[][]): Promise<Texture> {
  const png = await sharp(Buffer.from(px.flat()), { raw: { width: px.length, height: 1, channels: 4 } }).png().toBuffer();
  const tex = doc.createTexture(`${material}_tex`).setImage(new Uint8Array(png)).setMimeType('image/png');
  doc.createMaterial(material).setBaseColorTexture(tex);
  return tex;
}

const hueDiff = (a: number, b: number): number => Math.abs(((a - b + 540) % 360) - 180);

describe('recolourTextures: by hue range', () => {
  const GREEN = [40, 180, 60, 250]; // hue 128.6, saturation 0.78
  const ORANGE = [230, 140, 30, 240]; // hue 33
  const GREY = [128, 128, 128, 230];
  const PALE_GREEN = [180, 200, 185, 220]; // hue 135, saturation 0.1

  it('turns the hue of saturated pixels inside the range only, keeping saturation, value and alpha', async () => {
    const doc = new Document();
    const tex = await rowTexture(doc, 'Gnome_Atlas', [GREEN, ORANGE, GREY, PALE_GREEN]);
    const step = await recolourTextures(doc, [{ material: 'atlas', hue: [80, 160], shift: 120 }]);
    const px = await pixels(tex);
    expect(px[1]).toEqual(ORANGE);
    expect(px[2]).toEqual(GREY);
    expect(px[3]).toEqual(PALE_GREEN);
    const [h0, s0, v0] = hsv(GREEN);
    const [h1, s1, v1] = hsv(px[0]!);
    expect(hueDiff(h1, (h0 + 120) % 360)).toBeLessThanOrEqual(2);
    expect(Math.abs(s1 - s0)).toBeLessThanOrEqual(0.01);
    expect(Math.abs(v1 - v0)).toBeLessThanOrEqual(0.01);
    expect(px[0]![3]).toBe(250);
    expect(step).toMatch(/^recolour:.*hue.*80.*160.*120.*Gnome_Atlas|^recolour:.*Gnome_Atlas.*hue.*80.*160.*120/);
    expect(step).toMatch(/1 of 4 pixels/);
  });

  it('takes a range that wraps past 360: [330, 30] picks red', async () => {
    const doc = new Document();
    const RED = [200, 30, 40, 255]; // hue 356.5
    const ROSE = [200, 30, 150, 255]; // hue 317.6, outside
    const tex = await rowTexture(doc, 'cloth', [RED, ROSE, ORANGE, GREEN]);
    await recolourTextures(doc, [{ material: 'cloth', hue: [330, 30], shift: 120 }]);
    const px = await pixels(tex);
    expect(hueDiff(hsv(px[0]!)[0], (hsv(RED)[0] + 120) % 360)).toBeLessThanOrEqual(2);
    expect(px.slice(1)).toEqual([ROSE, ORANGE, GREEN]);
  });

  it('uses minSaturation when given', async () => {
    const doc = new Document();
    const tex = await rowTexture(doc, 'cloth', [GREEN, PALE_GREEN]);
    await recolourTextures(doc, [{ material: 'cloth', hue: [80, 160], minSaturation: 0.05, shift: -60 }]);
    const px = await pixels(tex);
    expect(hueDiff(hsv(px[1]!)[0], hsv(PALE_GREEN)[0] - 60)).toBeLessThanOrEqual(3);
    expect(hueDiff(hsv(px[0]!)[0], hsv(GREEN)[0] - 60)).toBeLessThanOrEqual(2);
  });

  it('keeps the checks of the ramp form: a texture shared with an unmatched material still fails', async () => {
    const doc = new Document();
    const shared = await rowTexture(doc, 'cloth', [GREEN, ORANGE]);
    doc.createMaterial('skin').setBaseColorTexture(shared);
    const before = Buffer.from(shared.getImage()!);
    await expect(recolourTextures(doc, [{ material: 'cloth', hue: [80, 160], shift: 120 }])).rejects.toThrow(/shared.*"skin"/s);
    expect(Buffer.compare(Buffer.from(shared.getImage()!), before)).toBe(0);
  });

  it('runs the two forms side by side on different materials', async () => {
    const { doc, skin } = await twoMaterials();
    const atlas = await rowTexture(doc, 'Gnome_Atlas', [GREEN]);
    const step = await recolourTextures(doc, [{ material: 'skin', dark: DARK, light: LIGHT }, { material: 'atlas', hue: [80, 160], shift: 120 }]);
    expect((await pixels(skin))[0]!.slice(0, 3)).toEqual([0, 1, 2].map((c) => byte(DARK[c]!)));
    expect(hueDiff(hsv((await pixels(atlas))[0]!)[0], (hsv(GREEN)[0] + 120) % 360)).toBeLessThanOrEqual(2);
    expect(step).toMatch(/luminance.*Goblin_Skin/);
    expect(step).toMatch(/Gnome_Atlas/);
  });
});
