import type { Document } from '@gltf-transform/core';
import { simplify } from '@gltf-transform/functions';
import { MeshoptSimplifier } from 'meshoptimizer';

const MAX_PASSES = 6;
/** Aim slightly under the budget because the simplifier may stop a little above its target. */
const TARGET_MARGIN = 0.97;

/** Triangles in all meshes (each mesh counted once). Only TRIANGLES primitives count. */
export function countTriangles(doc: Document): number {
  let n = 0;
  for (const mesh of doc.getRoot().listMeshes()) {
    for (const prim of mesh.listPrimitives()) {
      if (prim.getMode() !== 4) continue;
      const idx = prim.getIndices();
      const count = idx ? idx.getCount() : (prim.getAttribute('POSITION')?.getCount() ?? 0);
      n += Math.floor(count / 3);
    }
  }
  return n;
}

export type SimplifyResult = { simplified: boolean; before: number; after: number; ratio: number };

/**
 * Simplifies with the meshopt simplifier until the triangle count is within the budget.
 * Only the index buffers change, so skin attributes (JOINTS_n / WEIGHTS_n) stay intact.
 */
export async function simplifyToBudget(doc: Document, maxTris: number): Promise<SimplifyResult> {
  const before = countTriangles(doc);
  if (before <= maxTris) return { simplified: false, before, after: before, ratio: 1 };
  await MeshoptSimplifier.ready;
  let current = before;
  for (let pass = 0; pass < MAX_PASSES && current > maxTris; pass++) {
    const ratio = (maxTris / current) * TARGET_MARGIN;
    // error: 1 lets the simplifier go all the way to the target instead of stopping early.
    await doc.transform(simplify({ simplifier: MeshoptSimplifier, ratio, error: 1 }));
    current = countTriangles(doc);
  }
  return { simplified: true, before, after: current, ratio: current / before };
}

/**
 * Shares one triangle budget between a machine and its rider before they are merged: when the two
 * together are over `maxTris`, the larger part is simplified first, down to what is left of the
 * budget after the smaller one, but never below the smaller part's own size. Whatever is still over
 * budget after the merge is brought down together (simplifyToBudget). Returns the step text, or
 * null when the parts fit.
 */
export async function shareBudget(a: { name: string; doc: Document }, b: { name: string; doc: Document }, maxTris: number): Promise<string | null> {
  const [big, small] = countTriangles(a.doc) >= countTriangles(b.doc) ? [a, b] : [b, a];
  const bigTris = countTriangles(big.doc);
  const smallTris = countTriangles(small.doc);
  if (bigTris + smallTris <= maxTris) return null;
  const result = await simplifyToBudget(big.doc, Math.max(maxTris - smallTris, smallTris));
  return `simplify: ${big.name} ${result.before} -> ${result.after} triangles (shared budget: the ${small.name} keeps its ${smallTris}; the larger part is simplified first)`;
}
