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
import { lockDrift, lockRootTranslation } from './lock-root.js';
import { isRetargetSource, isSynthSource } from './manifest.js';
import type { ClipName, UnitEntry } from './manifest.js';
import { groundClips, SETTLE_DEFAULT, settleClips } from './ground.js';
import { normaliseUnit } from './normalise.js';
import { dropExtraScenes } from './read.js';
import { updateReport } from './report.js';
import type { ReportEntry } from './report.js';
import { recolourTextures } from './recolour.js';
import { recentreClips } from './recentre.js';
import { applySpin, combineRider, lungeTimeOf } from './rider.js';
import { countTriangles, shareBudget, simplifyToBudget } from './simplify.js';
import { retargetClips } from './retarget.js';
import { synthClips } from './synth.js';
import { captureTextureSources, dropUnusedTextureSlots, fitTextureBytes, processTextures } from './textures.js';

/**
 * `libraries` reads the clip libraries for retarget clips; create one per build run and share it.
 * `riders` holds the rider entries (role 'rider') of the manifest by id, for machines that carry one.
 */
export type BuildOptions = { root: string; limits?: Limits; libraries?: LibraryCache; riders?: ReadonlyMap<string, UnitEntry> };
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

type Prepared = { doc: Document; steps: string[]; sourceSha256: string };

/**
 * The steps every model goes through before it is normalised: read, hide, clips (take, range,
 * retarget), lockRoot and recolour. A rider is only prepared this far.
 */
async function prepareModel(entry: UnitEntry, opts: BuildOptions, io: Awaited<ReturnType<typeof createIO>>): Promise<Prepared> {
  const sourcePath = resolve(opts.root, entry.file);
  if (!existsSync(sourcePath)) throw new Error(`build "${entry.id}": source file ${entry.file} not found`);
  const retargets = Object.values(entry.clips).some(isRetargetSource);
  if (retargets && !opts.libraries) throw new Error(`build "${entry.id}": retarget clips need the clip libraries (BuildOptions.libraries)`);
  const libraries = retargets && opts.libraries ? await opts.libraries.forUnit(entry) : new Map();
  const sourceBytes = readFileSync(sourcePath);
  const sourceSha256 = createHash('sha256').update(sourceBytes).digest('hex');
  const doc = await io.readBinary(new Uint8Array(sourceBytes));
  const steps: string[] = [];

  steps.push(dropExtraScenes(doc));
  steps.push(hideParts(doc, entry.hide ?? []));
  const retargeted = retargetClips(doc, entry, libraries);
  if (retargets) steps.push(retargeted.log);
  steps.push(buildClips(doc, entry.clips, retargeted.animations));
  if (entry.lockRoot && entry.lockRoot.length > 0) steps.push(lockRootTranslation(doc, entry.lockRoot, entry.rootJoint ?? entry.rig?.hips));
  if (entry.recolour) steps.push(await recolourTextures(doc, entry.recolour));
  return { doc, steps, sourceSha256 };
}

/** Turns one downloaded model into the game's processed unit file; see the task brief for the steps. */
export async function buildUnit(entry: UnitEntry, opts: BuildOptions): Promise<BuildResult> {
  const limits = opts.limits ?? DEFAULT_LIMITS;
  if (entry.role === 'rider') throw new Error(`build "${entry.id}": a rider is built into the machine that carries it, not on its own; build that machine`);
  const io = await createIO();
  const { doc, steps, sourceSha256 } = await prepareModel(entry, opts, io);

  // A rider is prepared the same way, kept in memory and merged after the machine is normalised.
  let rider: Prepared | null = null;
  if (entry.rider) {
    const riderEntry = opts.riders?.get(entry.rider.unit);
    if (!riderEntry || riderEntry.role !== 'rider') throw new Error(`build "${entry.id}": rider "${entry.rider.unit}" is not given (BuildOptions.riders needs the unit entry with role "rider")`);
    rider = await prepareModel(riderEntry, opts, io);
    steps.push(...rider.steps.map((s) => `rider ${riderEntry.id}: ${s}`), `rider ${riderEntry.id}: source sha256 ${rider.sourceSha256}`);
  }

  // The machine is fitted on its own, so a rider never changes its footprint or its height class.
  steps.push(normaliseUnit(doc, { heightClass: entry.heightClass, face: entry.face ?? 0, fit: entry.fit ?? 'height' }));
  const frame = doc.getRoot().listNodes().find((n) => n.getName() === 'unit');
  const synthNames = Object.entries(entry.clips).flatMap(([name, src]) => (isSynthSource(src) ? [name] : []));
  const synthLog = synthClips(doc, entry.clips);
  if (synthLog !== '') steps.push(synthLog);
  if (entry.lockDrift && entry.lockDrift.length > 0) steps.push(lockDrift(doc, entry.lockDrift, entry.rootJoint ?? entry.rig?.hips, synthNames));

  if (entry.rider && rider) {
    const shared = await shareBudget({ name: 'machine', doc }, { name: 'rider', doc: rider.doc }, limits.maxTris);
    if (shared) steps.push(shared);
    steps.push(combineRider(doc, rider.doc, entry.rider, { riderId: entry.rider.unit, frame, spin: entry.spin, lungeTime: (clip, duration) => lungeTimeOf(entry.clips[clip as ClipName], duration) }));
  } else if (entry.spin) {
    // A machine without a rider can still have a part that spins; the attack clip exists after synth.
    steps.push(applySpin(doc, entry.spin));
  }

  const simplified = await simplifyToBudget(doc, limits.maxTris);
  steps.push(
    simplified.simplified
      ? `simplify: ${simplified.before} -> ${simplified.after} triangles (ratio ${simplified.ratio.toFixed(3)})`
      : `simplify: within budget at ${simplified.before} triangles, unchanged`,
  );
  if (entry.recentre && entry.recentre.length > 0) steps.push(recentreClips(doc, entry.recentre));
  const ignore = entry.groundIgnore ?? [];
  if (entry.ground === undefined || entry.ground.length > 0) steps.push(groundClips(doc, entry.ground, ignore));
  // The default names death, which a unit always has; a missing required clip is reported by the budget check.
  const settle = entry.settle ?? SETTLE_DEFAULT.filter((name) => name in entry.clips);
  if (settle.length > 0) steps.push(settleClips(doc, settle, ignore));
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
  const clips = clipDurations(doc).map((c) => (synthNames.includes(c.name) ? { ...c, synth: true as const } : c));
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
