import { legalActions, nextU32, randInt } from '@big-tavern/engine';
import type { Action, CardDb, PlayerView } from '@big-tavern/engine';
import { determinize } from './determinize';

/** How often the easy AI ends its turn while it still has something else to do. */
const END_TURN_CHANCE = 0.2;

/** Uniformly random among the legal actions (never `concede`), but `endTurn` one time in five. */
export function chooseEasy(view: PlayerView, db: CardDb, seed: number): Action {
  const me = view.viewer;
  const others = legalActions(determinize(view, db, seed), db).filter((a) => a.t !== 'endTurn' && a.t !== 'concede');
  const [roll, next] = nextU32(seed >>> 0);
  if (others.length === 0 || roll / 2 ** 32 < END_TURN_CHANCE) return { t: 'endTurn', p: me };
  return others[randInt(next, others.length)[0]] as Action;
}
