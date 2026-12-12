import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import sharp from 'sharp';
import type { Document } from '@gltf-transform/core';
import { checkBudget } from './budget.js';
import { buildClips } from './clips.js';
import { compressDocument } from './compress.js';
import { DEFAULT_LIMITS } from './config.js';
import type { Limits } from './config.js';
import { hideParts } from './hide.js';
import { createIO } from './io.js';
import type { LibraryCache } from './library.js';
import { lockRootTranslation } from './lock-root.js';
import { isRetargetSource, isSynthSource } from './manifest.js';
import type { UnitEntry } from './manifest.js';
import { normaliseUnit } from './normalise.js';
import { dropExtraScenes } from './read.js';
import { updateReport } from './report.js';
import type { ReportEntry } from './report.js';
import { countTriangles, simplifyToBudget } from './simplify.js';
import { retargetClips } from './retarget.js';
import { synthClips } from './synth.js';
import { captureTextureSources, dropUnusedTextureSlots, fitTextureBytes, processTextures } from './textures.js';

/** `libraries` reads the clip libraries for retarget clips; create one per build run and share it. */
export type BuildOptions = { root: string; limits?: Limits; libraries?: LibraryCache };
export type BuildResult = ReportEntry & { id: string; outPath: string };

function clipDurations(doc: Document): { name: string; duration: number }[] {
  return doc
    .getRoot()
    .listAnimations()
    .map((a) => {
      let d = 0;
      for (const s of a.listSamplers()) {
        const t = s.getInput();
        if (t && t.getCount() > 0) d = Math.max(d, t.getScalar(t.getCount() - 1));
      }
      return { name: a.getName(), duration: Number(d.toFixed(6)) };
    })
    .sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
}

/** Turns one downloaded model into the game's processed unit file; see the task brief for the steps. */
export async function buildUnit(entry: UnitEntry, opts: BuildOptions): Promise<BuildResult> {
  const limits = opts.limits ?? DEFAULT_LIMITS;
  const sourcePath = resolve(opts.root, entry.file);
  if (!existsSync(sourcePath)) throw new Error(`build "${entry.id}": source file ${entry.file} not found`);
  const retargets = Object.values(entry.clips).some(isRetargetSource);
  if (retargets && !opts.libraries) throw new Error(`build "${entry.id}": retarget clips need the clip libraries (BuildOptions.libraries)`);
  const libraries = retargets && opts.libraries ? await opts.libraries.forUnit(entry) : new Map();
  const sourceBytes = readFileSync(sourcePath);
  const sourceSha256 = createHash('sha256').update(sourceBytes).digest('hex');
  const io = await createIO();
  const doc = await io.readBinary(new Uint8Array(sourceBytes));
  const steps: string[] = [];

  steps.push(dropExtraScenes(doc));
  steps.push(hideParts(doc, entry.hide ?? []));
  const retargeted = retargetClips(doc, entry, libraries);
  if (retargets) steps.push(retargeted.log);
  steps.push(buildClips(doc, entry.clips, retargeted.animations));
  if (entry.lockRoot && entry.lockRoot.length > 0) steps.push(lockRootTranslation(doc, entry.lockRoot, entry.rootJoint ?? entry.rig?.hips));
  steps.push(normaliseUnit(doc, { heightClass: entry.heightClass, face: entry.face ?? 0, fit: entry.fit ?? 'height' }));

  const synthLog = synthClips(doc, entry.clips);
  if (synthLog !== '') steps.push(synthLog);

  const simplified = await simplifyToBudget(doc, limits.maxTris);
  steps.push(
    simplified.simplified
      ? `simplify: ${simplified.before} -> ${simplified.after} triangles (ratio ${simplified.ratio.toFixed(3)})`
      : `simplify: within budget at ${simplified.before} triangles, unchanged`,
  );
  steps.push(dropUnusedTextureSlots(doc));
  const sources = captureTextureSources(doc);
  steps.push(await processTextures(doc, limits.maxTextureSize, sources));
  steps.push(await compressDocument(doc));

  let glb = await io.writeBinary(doc);
  if (glb.byteLength > limits.maxBytes) {
    // Over the byte limit: step the textures down (re-encoded from their originals), re-measuring after each step.
    const fit = await fitTextureBytes(doc, sources, {
      maxSize: limits.maxTextureSize,
      maxBytes: limits.maxBytes,
      measure: async () => (glb = await io.writeBinary(doc)).byteLength,
    });
    steps.push(...fit.steps);
  }
  const textures: ReportEntry['textures'] = [];
  for (const tex of doc.getRoot().listTextures()) {
    const image = tex.getImage();
    const meta = image ? await sharp(image).metadata() : null;
    textures.push({ w: meta?.width ?? 0, h: meta?.height ?? 0, mime: tex.getMimeType() });
  }
  const synthNames = new Set(Object.entries(entry.clips).flatMap(([name, src]) => (isSynthSource(src) ? [name] : [])));
  const clips = clipDurations(doc).map((c) => (synthNames.has(c.name) ? { ...c, synth: true as const } : c));
  const stats = { tris: countTriangles(doc), bytes: glb.byteLength, textures, clips };

  const breaches = checkBudget(stats, limits);
  if (breaches.length > 0) {
    throw new Error(`build "${entry.id}" breaks the budget:\n${breaches.map((b) => `  - ${b}`).join('\n')}`);
  }

  const outPath = join(opts.root, 'assets', 'units', `${entry.id}.glb`);
  mkdirSync(dirname(outPath), { recursive: true });
  writeFileSync(outPath, glb);
  const report: ReportEntry = { ...stats, steps, sourceSha256 };
  updateReport(opts.root, entry.id, report);
  return { id: entry.id, outPath, ...report };
}
