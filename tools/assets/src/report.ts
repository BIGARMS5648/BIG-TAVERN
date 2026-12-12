import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import type { BuildStats } from './budget.js';

export type ReportEntry = BuildStats & { steps: string[]; sourceSha256: string };

function sortKeys(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(sortKeys);
  if (typeof value === 'object' && value !== null) {
    const out: Record<string, unknown> = {};
    for (const k of Object.keys(value).sort()) out[k] = sortKeys((value as Record<string, unknown>)[k]);
    return out;
  }
  return value;
}

export function reportPath(root: string): string {
  return join(root, 'assets', 'build-report.json');
}

/** Sets this id's entry in assets/build-report.json. Keys are sorted so the file is stable. */
export function updateReport(root: string, id: string, entry: ReportEntry): void {
  const path = reportPath(root);
  const current: Record<string, unknown> = existsSync(path) ? (JSON.parse(readFileSync(path, 'utf8')) as Record<string, unknown>) : {};
  current[id] = entry;
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, `${JSON.stringify(sortKeys(current), null, 2)}\n`);
}
