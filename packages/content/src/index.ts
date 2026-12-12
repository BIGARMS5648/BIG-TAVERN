import type { ContentInput, UnitDef } from '@big-tavern/sim';
import { creeps, creepTeams } from './creeps';
import { items } from './items';
import { summons } from './summons';
import { traits } from './traits';

export { STAGE1_FACTIONS } from './traits';

/** Everything except guests: summons and creeps only in `units`. */
export const baseContent: Omit<ContentInput, 'units'> & { units: UnitDef[] } = {
  units: [...summons, ...creeps],
  traits,
  items,
  creepTeams,
};
export { stage1Roster, stage1Content } from './roster';
