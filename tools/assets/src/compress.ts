import type { Document } from '@gltf-transform/core';
import { dedup, meshopt, prune, resample } from '@gltf-transform/functions';
import { MeshoptEncoder } from 'meshoptimizer';

/**
 * Prunes unused data, dedups, resamples animation keys (drops redundant ones) and applies
 * EXT_meshopt_compression (which also quantises vertex data). The loader side is plan 1C's job.
 */
export async function compressDocument(doc: Document): Promise<string> {
  await MeshoptEncoder.ready;
  await doc.transform(prune(), dedup(), resample(), meshopt({ encoder: MeshoptEncoder, level: 'medium' }));
  return 'compress: pruned unused data, deduplicated, resampled animation keys, applied EXT_meshopt_compression (medium)';
}
