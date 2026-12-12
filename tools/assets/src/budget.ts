import type { Limits } from './config.js';
import { REQUIRED_CLIPS } from './manifest.js';

export type BuildStats = {
  tris: number;
  bytes: number;
  textures: { w: number; h: number; mime: string }[];
  /** `synth` is set on clips made in code (see synth.ts). */
  clips: { name: string; duration: number; synth?: true }[];
};

/** Returns one message per budget breach; an empty list means the model is within budget. */
export function checkBudget(stats: BuildStats, limits: Limits): string[] {
  const out: string[] = [];
  if (stats.tris > limits.maxTris) out.push(`${stats.tris} triangles exceed the limit of ${limits.maxTris}`);
  if (stats.bytes > limits.maxBytes) out.push(`${stats.bytes} bytes exceed the limit of ${limits.maxBytes}`);
  stats.textures.forEach((t, i) => {
    if (t.w > limits.maxTextureSize || t.h > limits.maxTextureSize) {
      out.push(`texture ${i} is ${t.w} x ${t.h}, larger than ${limits.maxTextureSize} x ${limits.maxTextureSize}`);
    }
  });
  for (const name of REQUIRED_CLIPS) {
    const clip = stats.clips.find((c) => c.name === name);
    if (!clip) out.push(`required clip "${name}" is missing`);
    else if (!(clip.duration > 0)) out.push(`required clip "${name}" has no duration`);
  }
  return out;
}
