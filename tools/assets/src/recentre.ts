// Recentring: a death that falls a long way (a long body lying behind the hex) ends off its tile.
// The listed clips shift the whole unit horizontally so that the last frame's bounds are centred
// on the tile, eased in from the clip start.
import type { Document } from '@gltf-transform/core';
import { posedBounds } from './normalise.js';
import { eased, sampleTimes } from './synth.js';
import { clipDuration, mapTranslation, topNode } from './track.js';

/** A shift smaller than this (world units) is not written. */
const EPS = 1e-6;
const signed = (v: number): string => `${v >= 0 ? '+' : ''}${v.toFixed(3)}`;

/**
 * For each listed clip, shifts the unit in x and z so that at the last frame the x/z centre of the
 * displayed model's bounds (skinned and posed like posedBounds) is at the origin. The shift grows
 * from 0 at the clip start to the full shift at its end along the smoothstep curve of the
 * code-made clips (`eased`); y is never changed. It is a translation track on the top node
 * (`motion` when synth made one, else `unit`), added to whatever that node already does in the
 * clip. Run it after lockDrift and before ground and settle. Returns the build step text: the
 * shift per clip.
 */
export function recentreClips(doc: Document, names: readonly string[]): string {
  const clips = doc.getRoot().listAnimations();
  for (const name of names) if (!clips.some((c) => c.getName() === name)) throw new Error(`recentre: clip "${name}" does not exist`);
  if (names.length === 0) return 'recentre: no clips listed';
  const top = topNode(doc, 'recentre');
  const report: string[] = [];
  for (const name of names) {
    const clip = clips.find((c) => c.getName() === name)!;
    const duration = clipDuration(clip);
    const b = posedBounds(doc, name, duration);
    const dx = -(b.min[0] + b.max[0]) / 2;
    const dz = -(b.min[2] + b.max[2]) / 2;
    if (Math.abs(dx) > EPS || Math.abs(dz) > EPS) {
      mapTranslation(doc, clip, top, sampleTimes(duration, []), (v, t) => {
        const u = eased([0, duration], [0, 1], t);
        return [v[0]! + dx * u, v[1]!, v[2]! + dz * u];
      });
    }
    report.push(`${name} x ${signed(dx)} z ${signed(dz)}`);
  }
  return `recentre: horizontal shift per clip, eased in from the clip start, so the last frame is centred on the tile: ${report.join(', ')}`;
}
