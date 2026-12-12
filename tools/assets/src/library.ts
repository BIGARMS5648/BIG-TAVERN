import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { createIO } from './io.js';
import type { ClipLibraryEntry, UnitEntry } from './manifest.js';
import { isRetargetSource } from './manifest.js';
import type { ClipLibrary } from './retarget.js';

/** Clip libraries of one build run: each file is read on first use and then reused. */
export type LibraryCache = {
  get(id: string): Promise<ClipLibrary>;
  /** The libraries a unit's retarget clips name. */
  forUnit(entry: Pick<UnitEntry, 'clips'>): Promise<Map<string, ClipLibrary>>;
};

export function createLibraryCache(root: string, entries: readonly ClipLibraryEntry[]): LibraryCache {
  const loaded = new Map<string, Promise<ClipLibrary>>();
  const load = async (e: ClipLibraryEntry): Promise<ClipLibrary> => {
    const path = resolve(root, e.file);
    if (!existsSync(path)) throw new Error(`clip library "${e.id}": file ${e.file} not found`);
    const doc = await (await createIO()).readBinary(new Uint8Array(readFileSync(path)));
    return { id: e.id, doc, rig: e.rig };
  };
  const get = (id: string): Promise<ClipLibrary> => {
    let p = loaded.get(id);
    if (!p) {
      const e = entries.find((x) => x.id === id);
      if (!e) return Promise.reject(new Error(`clip library "${id}" is not in the manifest`));
      p = load(e);
      loaded.set(id, p);
    }
    return p;
  };
  return {
    get,
    async forUnit(entry) {
      const ids = new Set<string>();
      for (const src of Object.values(entry.clips)) if (isRetargetSource(src)) ids.add(src.retarget.lib);
      const out = new Map<string, ClipLibrary>();
      for (const id of [...ids].sort()) out.set(id, await get(id));
      return out;
    },
  };
}
