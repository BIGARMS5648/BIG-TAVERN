import { itemEffectHooks } from '../items';
import type { ItemHookFactory, TraitHookFactory } from '../types';
import { backalleyHooks } from './backalley';
import { elderwoodHooks } from './elderwood';
import { frostfangHooks } from './frostfang';
import { gearworksHooks } from './gearworks';
import { jobHooks } from './jobs';

/**
 * Trait id -> hook factory, called once per side at battle start with the reached breakpoint
 * index (0-based) and the side, for traits with `implemented: true`. The ten jobs and the four
 * stage-1 factions are registered here.
 */
export const traitHooks: Record<string, TraitHookFactory> = {
  ...jobHooks,
  ...gearworksHooks,
  ...elderwoodHooks,
  ...frostfangHooks,
  ...backalleyHooks,
};

/**
 * Item effect key -> hook factory, called once per item copy with the holder (R8). The ten item effects
 * (battle/items.ts) are registered here; stat-only items have no effect key and no hook.
 */
export const itemHooks: Record<string, ItemHookFactory> = { ...itemEffectHooks };
