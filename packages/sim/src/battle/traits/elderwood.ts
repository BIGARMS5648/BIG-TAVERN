// elderwood (Task 10, R16): tree spirits wake next to the side's elderwood guests at the start of battle.
// R22 (b), (c) and (g) fix the behaviour. This file must not import skills.ts (skills -> init -> traits cycle).
import { mulBp } from '../../core/math';
import { summonStageScalingBp } from '../../rules';
import type { TraitHookFactory } from '../types';
import { jobUnits, param } from './common';

const TRAIT = 'elderwood';
const SPIRIT = 'tree-spirit';

export const elderwoodHooks: Record<string, TraitHookFactory> = {
  /**
   * preBattle: summon spirits[level] tree spirits, powerBp = mulBp(spiritPowerBp, summonStageScalingBp(stage))
   * (R22 c). The guests are the side's living non-summoned elderwood units in id order, taken round-robin; each
   * spirit goes to the nearest free hex to its guest's hex, searched in the side's frame (R13). Each failed
   * summon emits `summonFailed` (R22 g); then the trait event `spirits:<n>` with the number placed.
   */
  elderwood: (level, side) => ({
    preBattle(ctx) {
      const count = param(ctx, TRAIT, 'spirits', level);
      const powerBp = mulBp(param(ctx, TRAIT, 'spiritPowerBp', level), summonStageScalingBp(ctx.stage));
      const guests = jobUnits(ctx, side, TRAIT);
      let placed = 0;
      for (let i = 0; i < count && guests.length > 0; i++) {
        const guest = guests[i % guests.length];
        if (guest === undefined) continue;
        if (ctx.summon(side, SPIRIT, guest.hex, powerBp) === null) {
          ctx.emit({ k: 'trait', side, trait: TRAIT, detail: 'summonFailed' });
        } else {
          placed++;
        }
      }
      ctx.emit({ k: 'trait', side, trait: TRAIT, detail: `spirits:${placed}` });
    },
  }),
};
