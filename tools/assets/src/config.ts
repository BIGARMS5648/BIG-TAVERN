// Tunable constants of the unit pipeline.
import type { HeightClass } from './manifest.js';

/**
 * Target model height per height class, in world units. One world unit is one board hex measured
 * flat-to-flat (the approved look sheets used a 1.0 flat-to-flat tile with a 1.15-tall normal unit).
 */
export const HEIGHTS: Record<HeightClass, number> = {
  small: 0.85,
  normal: 1.15,
  large: 1.45,
  huge: 1.85,
};

export type Limits = {
  /** Triangle budget; the simplifier targets it and the budget check enforces it. */
  maxTris: number;
  /** Largest allowed texture side in pixels; textures are resized to fit. */
  maxTextureSize: number;
  /** Largest allowed output file size in bytes. */
  maxBytes: number;
};

export const DEFAULT_LIMITS: Limits = {
  maxTris: 15_000,
  maxTextureSize: 1024,
  maxBytes: 1_500_000,
};

/** WebP quality used for every texture. */
export const WEBP_QUALITY = 85;
/** Sampling rate used when a CUBICSPLINE animation is converted to LINEAR. */
export const CUBIC_SAMPLE_FPS = 30;
/** WebP quality of colour textures after the first byte-budget step (see fitTextureBytes). */
export const WEBP_QUALITY_LOW = 75;
/** No texture is made smaller than this on its shorter side by the byte-budget steps. */
export const MIN_TEXTURE_SIDE = 256;
