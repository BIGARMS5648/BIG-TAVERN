import { attackProblem } from './combat';
import { heroAbilityTargets, playTargets } from './play';
import { heroEntity } from './targets';
import { canBorrow } from './turn';
import type { Action, CardDb, GameState, PlayerId } from './types';

/**
 * Every action the player to move may take. Mirrors the handlers through their shared pure checks
 * (never by trying the action). Minion plays carry no `pos` (the right end); `concede` is never listed.
 */
export function legalActions(s: GameState, db: CardDb): Action[] {
  if (s.phase === 'over') return [];
  if (s.phase === 'mulligan') {
    return ([0, 1] as PlayerId[]).filter((p) => !s.players[p].mulliganDone).map((p): Action => ({ t: 'mulligan', p, replace: [] }));
  }
  const p = s.active;
  const pl = s.players[p];
  const foe = (1 - p) as PlayerId;
  const out: Action[] = [];
  for (const ref of pl.hand) {
    for (const target of playTargets(s, p, ref, db)) {
      out.push(target === undefined ? { t: 'play', p, card: ref.id } : { t: 'play', p, card: ref.id, target });
    }
  }
  const targets = [heroEntity(foe), ...s.players[foe].board.map((m) => m.id)];
  for (const m of pl.board) {
    for (const target of targets) {
      if (attackProblem(s, p, m.id, target, db) === null) out.push({ t: 'attack', p, attacker: m.id, target });
    }
  }
  for (const target of heroAbilityTargets(s, p, db)) {
    out.push(target === undefined ? { t: 'heroAbility', p } : { t: 'heroAbility', p, target });
  }
  if (canBorrow(s, p)) out.push({ t: 'borrow', p });
  out.push({ t: 'endTurn', p });
  return out;
}
