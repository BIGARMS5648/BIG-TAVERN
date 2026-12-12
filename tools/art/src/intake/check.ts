import { readdirSync } from 'node:fs';
import { join, parse } from 'node:path';
import sharp from 'sharp';
import { PASTE_FILES, UI_IMAGES } from '../files';
import { expectedImages } from '../paste';
import type { Aspect, ExpectedImage } from '../types';
import { sortUploads, uploadTime } from './order';

export type Mapping = Record<string, string>;

export interface CheckReport {
  assigned: { id: string; file: string; width: number; height: number }[];
  unassigned: string[];
  missing: string[];
  wrongAspect: { id: string; file: string; ratio: number }[];
  tooSmall: { id: string; file: string }[];
  /** Same picture (64x64 greyscale mean difference <= DUPLICATE_MAD). */
  duplicates: [string, string][];
  /** Close dHash but visibly different (e.g. frames sharing a layout): needs a look, never removed from proposals. */
  similar: [string, string][];
  sizes: Record<string, { width: number; height: number }>;
  unreadable: string[];
  mappingProblems: string[];
}

const MIN_SIDE = 1000;
const ASPECT_TOLERANCE = 0.03;
const DUPLICATE_DISTANCE = 4;
/** Measured on 64x64 greyscale: re-encode 0.00, downscaled copy 0.24, different frames of one layout 3.5-7.5. */
const DUPLICATE_MAD = 1.0;
const ASPECT_VALUE: Record<Aspect, number> = { '3:2': 1.5, '2:3': 2 / 3, '1:1': 1 };

export function allExpectedImages(): ExpectedImage[] {
  return [...PASTE_FILES.flatMap(expectedImages), ...UI_IMAGES];
}

/** 64x64 greyscale pixels and the 64-bit difference hash (9x8 greyscale, adjacent pixels per row) taken from them. */
async function fingerprint(path: string): Promise<{ hash: bigint; grey: Buffer }> {
  const grey = await sharp(path).greyscale().resize(64, 64, { fit: 'fill' }).raw().toBuffer();
  const px = await sharp(grey, { raw: { width: 64, height: 64, channels: 1 } }).resize(9, 8, { fit: 'fill' }).raw().toBuffer();
  let bits = 0n;
  for (let y = 0; y < 8; y++) {
    for (let x = 0; x < 8; x++) bits = (bits << 1n) | (px[y * 9 + x]! < px[y * 9 + x + 1]! ? 1n : 0n);
  }
  return { hash: bits, grey };
}

function meanAbsDiff(a: Buffer, b: Buffer): number {
  let sum = 0;
  for (let i = 0; i < a.length; i++) sum += Math.abs(a[i]! - b[i]!);
  return sum / a.length;
}

/** Every file under dir as a path relative to dir ('/' separated), README.md files left out. */
function listUploads(dir: string, prefix = ''): string[] {
  return readdirSync(join(dir, prefix), { withFileTypes: true }).flatMap((d) => {
    const rel = prefix ? `${prefix}/${d.name}` : d.name;
    if (d.isDirectory()) return listUploads(dir, rel);
    return d.isFile() && d.name.toLowerCase() !== 'readme.md' ? [rel] : [];
  });
}

function hamming(a: bigint, b: bigint): number {
  let v = a ^ b;
  let n = 0;
  while (v) {
    n += Number(v & 1n);
    v >>= 1n;
  }
  return n;
}

export async function checkUploads(dir: string, mapping: Mapping): Promise<CheckReport> {
  const expected = allExpectedImages();
  const aspectOf = new Map(expected.map((e) => [e.id, e.aspect]));
  const names = sortUploads(listUploads(dir));

  const report: CheckReport = { assigned: [], unassigned: [], missing: [], wrongAspect: [], tooSmall: [], duplicates: [], similar: [], sizes: {}, unreadable: [], mappingProblems: [] };
  const present = new Set(names);
  for (const [file, id] of Object.entries(mapping)) {
    if (!present.has(file)) report.mappingProblems.push(`mapping.json의 파일이 uploads에 없음: ${file} -> ${id}`);
    if (!aspectOf.has(id)) report.mappingProblems.push(`mapping.json의 id가 기대 목록에 없음: ${file} -> ${id}`);
  }
  const prints: { file: string; hash: bigint; grey: Buffer }[] = [];
  for (const file of names) {
    let width: number;
    let height: number;
    let print: { hash: bigint; grey: Buffer };
    try {
      const meta = await sharp(join(dir, file)).metadata();
      if (!meta.width || !meta.height) throw new Error('no size');
      width = meta.width;
      height = meta.height;
      print = await fingerprint(join(dir, file));
    } catch {
      report.unreadable.push(file);
      continue;
    }
    prints.push({ file, ...print });
    report.sizes[file] = { width, height };
    const id = mapping[file] ?? (aspectOf.has(parse(file).name) ? parse(file).name : undefined);
    if (id === undefined) {
      report.unassigned.push(file);
      continue;
    }
    report.assigned.push({ id, file, width, height });
    const aspect = aspectOf.get(id);
    const ratio = width / height;
    if (aspect && !ratioMatches(ratio, aspect)) report.wrongAspect.push({ id, file, ratio });
    if (Math.min(width, height) < MIN_SIDE) report.tooSmall.push({ id, file });
  }
  for (let i = 0; i < prints.length; i++) {
    for (let j = i + 1; j < prints.length; j++) {
      const a = prints[i]!;
      const b = prints[j]!;
      if (hamming(a.hash, b.hash) > DUPLICATE_DISTANCE) continue;
      (meanAbsDiff(a.grey, b.grey) <= DUPLICATE_MAD ? report.duplicates : report.similar).push([a.file, b.file]);
    }
  }
  const byId = new Map<string, string[]>();
  for (const a of report.assigned) byId.set(a.id, [...(byId.get(a.id) ?? []), a.file]);
  for (const [id, files] of byId) {
    if (files.length > 1) report.mappingProblems.push(`한 id를 여러 파일이 가리킴: ${id} <- ${files.join(', ')}`);
  }
  const have = new Set(report.assigned.map((a) => a.id));
  report.missing = expected.map((e) => e.id).filter((id) => !have.has(id));
  return report;
}

const ratioMatches = (ratio: number, aspect: Aspect) => Math.abs(ratio - ASPECT_VALUE[aspect]) / ASPECT_VALUE[aspect] <= ASPECT_TOLERANCE;

/**
 * Pairs unassigned uploads that carry a time in the name with still-missing images, both in order.
 * Left out: the unassigned side of a confirmed duplicate pair (the later one when neither is assigned),
 * and uploads whose shape matches none of the images (they come from another prompt file).
 */
export function proposeDetailed(report: CheckReport, images: ExpectedImage[]): { mapping: Mapping; skippedShape: string[] } {
  const assigned = new Set(report.assigned.map((a) => a.file));
  const dropped = new Set(report.duplicates.map(([a, b]) => (assigned.has(a) && !assigned.has(b) ? b : assigned.has(b) && !assigned.has(a) ? a : b)));
  const aspects = [...new Set(images.map((i) => i.aspect))];
  const skippedShape: string[] = [];
  const files: string[] = [];
  for (const f of report.unassigned) {
    if (dropped.has(f) || uploadTime(f) === null) continue;
    const size = report.sizes[f];
    if (size && !aspects.some((a) => ratioMatches(size.width / size.height, a))) skippedShape.push(f);
    else files.push(f);
  }
  const have = new Set(report.assigned.map((a) => a.id));
  const ids = images.filter((i) => !have.has(i.id)).map((i) => i.id);
  const mapping: Mapping = {};
  for (let i = 0; i < Math.min(files.length, ids.length); i++) mapping[files[i]!] = ids[i]!;
  return { mapping, skippedShape };
}

export function proposeMapping(report: CheckReport, images: ExpectedImage[]): Mapping {
  return proposeDetailed(report, images).mapping;
}
