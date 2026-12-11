// gearworks (Task 10): a masterwork summon whose strength and weapon tier follow the side's gear parts.
// R22 (b)-(d) and (g) fix the behaviour. This file must not import skills.ts (skills -> init -> traits cycle).
import { toBattle, type Hex } from '../../core/hex';
import { BP, mulBp } from '../../core/math';
import { summonStageScalingBp } from '../../rules';
import type { BattleUnit, TraitHookFactory } from '../types';
import { addPermanentBuff, param, splashAdjacent } from './common';

const TRAIT = 'gearworks';
const MASTERWORK = 'masterwork';
/** The masterwork wakes at the nearest free hex to this local hex, searched in its side's frame (R13). */
const MASTERWORK_LOCAL: Hex = { row: 3, col: 3 };
/** Weapon tier k (1..3) needs at least TIER_PARTS[k - 1] gear parts; tiers are cumulative (R22 d). */
const TIER_PARTS: readonly number[] = [4, 8, 12];
/** Tier 1: the masterwork's basic hits splash this share of the hit to enemies next to the target. */
const TIER1_SPLASH_BP = 3000;
/** Tier 2: a permanent asBp buff. */
const TIER2_AS_BP = 4000;
/** Tier 3: the masterwork's range. */
const TIER3_RANGE = 2;

/** The weapon tier (0..3) that `parts` gear parts reach. */
function gearTier(parts: number): number {
  return TIER_PARTS.filter((need) => parts >= need).length;
}

export const gearworksHooks: Record<string, TraitHookFactory> = {
  /**
   * preBattle: summon the masterwork at the nearest free hex to local (3,3), powerBp = mulBp(10000 + partStepBp x
   * gearParts, summonStageScalingBp(stage)) (R22 c), and give it the reached weapon tiers. A failed summon emits
   * `summonFailed` (R22 g). Then the trait event `parts:<n>|tier:<k>`. Tier 1 splashes every basic hit the
   * masterwork fires, also after its death (the R21 b shooter rule), through the artillery helper.
   */
  gearworks: (level, side) => {
    let masterwork: BattleUnit | null = null;
    let tier = 0;
    return {
      preBattle(ctx) {
        const parts = ctx.gearParts[side];
        tier = gearTier(parts);
        const traitPowerBp = BP + param(ctx, TRAIT, 'partStepBp', level) * parts;
        const origin = toBattle(side, MASTERWORK_LOCAL);
        masterwork = ctx.summon(side, MASTERWORK, origin, mulBp(traitPowerBp, summonStageScalingBp(ctx.stage)));
        if (masterwork === null) {
          ctx.emit({ k: 'trait', side, trait: TRAIT, detail: 'summonFailed' });
        } else {
          if (tier >= 2) addPermanentBuff(ctx, masterwork, 'asBp', TIER2_AS_BP);
          if (tier >= 3) masterwork.stats.range = TIER3_RANGE;
        }
        ctx.emit({ k: 'trait', side, trait: TRAIT, detail: `parts:${parts}|tier:${tier}` });
      },
      afterBasicHit(ctx, atk) {
        if (tier >= 1 && masterwork !== null && atk.attacker === masterwork) splashAdjacent(ctx, atk, TIER1_SPLASH_BP);
      },
    };
  },
};
