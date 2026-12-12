import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { buildUnit } from './build.js';
import { createLibraryCache } from './library.js';
import { isClipLibrary, isUnit, validateManifest } from './manifest.js';
import type { Manifest } from './manifest.js';

const USAGE = 'usage: pnpm assets check | pnpm assets build <id> | pnpm assets build --all';

export type CliEnv = { root: string; stdout: (s: string) => void; stderr: (s: string) => void };

export function loadManifest(root: string): Manifest {
  const path = join(root, 'assets', 'manifest.json');
  let text: string;
  try {
    text = readFileSync(path, 'utf8');
  } catch {
    throw new Error(`cannot read manifest at ${path}`);
  }
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch (e) {
    throw new Error(`manifest is not valid JSON: ${(e as Error).message}`);
  }
  return validateManifest(json);
}

/** Runs the CLI and returns the process exit code. */
export async function runCli(argv: string[], env: CliEnv): Promise<number> {
  const args = argv.filter((a) => a !== '--');
  const [command, ...rest] = args;
  const line = (s: string): void => env.stdout(`${s}\n`);
  const fail = (s: string): number => {
    env.stderr(`${s}\n`);
    return 1;
  };

  if (command === 'check' && rest.length === 0) {
    try {
      const m = loadManifest(env.root);
      line(`manifest ok: ${m.assets.length} asset(s)`);
      return 0;
    } catch (e) {
      return fail((e as Error).message);
    }
  }

  if (command === 'build' && rest.length === 1) {
    let manifest: Manifest;
    try {
      manifest = loadManifest(env.root);
    } catch (e) {
      return fail((e as Error).message);
    }
    const target = rest[0]!;
    const named = manifest.assets.find((a) => a.id === target);
    if (target !== '--all' && !named) return fail(`no asset with id "${target}" in the manifest`);
    if (named && !isUnit(named)) return fail(`"${target}" is a clip library; only units are built`);
    if (named && isUnit(named) && named.role === 'rider') return fail(`"${target}" is a rider: it is built into the machine that carries it; build that machine`);
    const units = manifest.assets.filter(isUnit);
    // Riders are never written as units of their own; the machines that carry them get them by id.
    const riders = new Map(units.filter((a) => a.role === 'rider').map((a) => [a.id, a] as const));
    const entries = units.filter((a) => a.role !== 'rider').filter((a) => target === '--all' || a.id === target);
    // One cache per run: each clip library is read once.
    const libraries = createLibraryCache(env.root, manifest.assets.filter(isClipLibrary));
    let failed = 0;
    for (const entry of entries) {
      try {
        const r = await buildUnit(entry, { root: env.root, libraries, riders });
        line(`${r.id}: ${r.tris} tris, ${r.bytes} bytes, clips ${r.clips.map((c) => c.name).join(', ')}`);
      } catch (e) {
        failed++;
        env.stderr(`${(e as Error).message}\n`);
      }
    }
    return failed === 0 ? 0 : 1;
  }

  return fail(USAGE);
}
