import type { ItemHookFactory, TraitHookFactory } from '../types';
import { jobHooks } from './jobs';

/**
 * Trait id -> hook factory, called once per side at battle start with the reached breakpoint
 * index (0-based) and the side, for traits with `implemented: true`. The ten jobs are registered
 * here; later tasks add the factions.
 */
export const traitHooks: Record<string, TraitHookFactory> = { ...jobHooks };

/** Item effect key -> hook factory, called once per item copy with the holder. Filled in by later tasks. */
export const itemHooks: Record<string, ItemHookFactory> = {};
