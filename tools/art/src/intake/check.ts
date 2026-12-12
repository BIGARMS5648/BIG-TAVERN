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
  duplicates: [string, string][];
  unreadable: string[];
  mappingProblems: string[];
}

const MIN_SIDE = 1000;
const ASPECT_TOLERANCE = 0.03;
const DUPLICATE_DISTANCE = 4;
const ASPECT_VALUE: Record<Aspect, number> = { '3:2': 1.5, '2:3': 2 / 3, '1:1': 1 };

export function allExpectedImages(): ExpectedImage[] {
  return [...PASTE_FILES.flatMap(expectedImages), ...UI_IMAGES];
}

/** 64-bit difference hash: 9x8 greyscale, adjacent pixels per row. */
async function dHash(path: string): Promise<bigint> {
  const px = await sharp(path).greyscale().resize(9, 8, { fit: 'fill' }).raw().toBuffer();
  let bits = 0n;
  for (let y = 0; y < 8; y++) {
    for (let x = 0; x < 8; x++) bits = (bits << 1n) | (px[y * 9 + x]! < px[y * 9 + x + 1]! ? 1n : 0n);
  }
  return bits;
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
  const names = sortUploads(readdirSync(dir, { withFileTypes: true })
    .filter((d) => d.isFile() && d.name.toLowerCase() !== 'readme.md')
    .map((d) => d.name));

  const report: CheckReport = { assigned: [], unassigned: [], missing: [], wrongAspect: [], tooSmall: [], duplicates: [], unreadable: [], mappingProblems: [] };
  const present = new Set(names);
  for (const [file, id] of Object.entries(mapping)) {
    if (!present.has(file)) report.mappingProblems.push(`mapping.json의 파일이 uploads에 없음: ${file} -> ${id}`);
    if (!aspectOf.has(id)) report.mappingProblems.push(`mapping.json의 id가 기대 목록에 없음: ${file} -> ${id}`);
  }
  const hashes: { file: string; hash: bigint }[] = [];
  for (const file of names) {
    let width: number;
    let height: number;
    let hash: bigint;
    try {
      const meta = await sharp(join(dir, file)).metadata();
      if (!meta.width || !meta.height) throw new Error('no size');
      width = meta.width;
      height = meta.height;
      hash = await dHash(join(dir, file));
    } catch {
      report.unreadable.push(file);
      continue;
    }
    hashes.push({ file, hash });
    const id = mapping[file] ?? (aspectOf.has(parse(file).name) ? parse(file).name : undefined);
    if (id === undefined) {
      report.unassigned.push(file);
      continue;
    }
    report.assigned.push({ id, file, width, height });
    const aspect = aspectOf.get(id);
    const ratio = width / height;
    if (aspect && Math.abs(ratio - ASPECT_VALUE[aspect]) / ASPECT_VALUE[aspect] > ASPECT_TOLERANCE) report.wrongAspect.push({ id, file, ratio });
    if (Math.min(width, height) < MIN_SIDE) report.tooSmall.push({ id, file });
  }
  for (let i = 0; i < hashes.length; i++) {
    for (let j = i + 1; j < hashes.length; j++) {
      if (hamming(hashes[i]!.hash, hashes[j]!.hash) <= DUPLICATE_DISTANCE) report.duplicates.push([hashes[i]!.file, hashes[j]!.file]);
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

/** Pairs unassigned uploads with a time in the name (minus the later file of each duplicate pair) with still-missing images, both in order. */
export function proposeMapping(report: CheckReport, images: ExpectedImage[]): Mapping {
  const later = new Set(report.duplicates.map(([, b]) => b));
  const files = report.unassigned.filter((f) => !later.has(f) && uploadTime(f) !== null);
  const have = new Set(report.assigned.map((a) => a.id));
  const ids = images.filter((i) => !have.has(i.id)).map((i) => i.id);
  const out: Mapping = {};
  for (let i = 0; i < Math.min(files.length, ids.length); i++) out[files[i]!] = ids[i]!;
  return out;
}
