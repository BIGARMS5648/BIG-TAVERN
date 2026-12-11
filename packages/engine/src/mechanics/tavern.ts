import type { EffectCtx } from '../targets';
import type { CardDb, Condition, GameState } from '../types';

/** Friendly minions needed for a toast (건배). */
export const TOAST_MIN = 3;

/** Whether an ability's condition holds now. Counts living minions on the owner's board, the source included. */
export function checkCondition(s: GameState, c: Condition, ctx: EffectCtx, db: CardDb): boolean {
  const living = s.players[ctx.owner].board.filter((m) => m.hp > 0);
  switch (c.k) {
    case 'toast': return living.length >= TOAST_MIN;
    case 'tribeCount': return living.filter((m) => db.card(m.cardId).tribe === c.tribe).length >= c.min;
  }
}
