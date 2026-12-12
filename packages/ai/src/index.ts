import type { Action, CardDb, EntityId, PlayerView } from '@big-tavern/engine';
import { chooseEasy } from './easy';
import { chooseNormal } from './normal';

export { determinize } from './determinize';
export { evaluate } from './evaluate';

export type AiLevel = 'easy' | 'normal';

/**
 * The action the viewer takes now. Reads only the view. In the mulligan phase it answers with the
 * viewer's own mulligan; in the main phase the viewer must be the player to move. Same view, level
 * and seed give the same action.
 */
export function chooseAction(view: PlayerView, db: CardDb, level: AiLevel, seed: number): Action {
  const me = view.viewer;
  if (view.phase === 'over') throw new Error('the game is over');
  if (view.phase === 'mulligan') {
    if (view.players[me].mulliganDone) throw new Error(`player ${me} has already taken the mulligan`);
    return { t: 'mulligan', p: me, replace: chooseMulligan(view, db, level) };
  }
  if (view.active !== me) throw new Error(`it is not player ${me}'s turn`);
  return level === 'easy' ? chooseEasy(view, db, seed) : chooseNormal(view, db, seed);
}

/** Opening-hand cards to replace. Normal: every card costing 5 or more. Easy: none. */
export function chooseMulligan(view: PlayerView, db: CardDb, level: AiLevel): EntityId[] {
  if (level === 'easy') return [];
  return view.players[view.viewer].hand.filter((c) => db.card(c.cardId).cost >= 5).map((c) => c.id);
}
