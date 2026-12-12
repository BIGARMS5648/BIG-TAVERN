import { IllegalAction } from './apply';
import { resolveDeaths } from './deaths';
import { findMinion } from './targets';
import type { EffectCtx } from './targets';
import { resolveAbility } from './triggers';
import type { CardDb, EntityId, GameEvent, GameState, PlayerId, TrapTrigger } from './types';

export const MAX_TRAPS = 3;

/** Triggers whose source is a minion on the board: a later trap does not spring once it is gone. */
const BOARD_SOURCE: readonly TrapTrigger[] = ['enemyAttacks', 'enemyAttacksHero', 'enemyPlaysMinion'];

export const trapZoneFull = (s: GameState, p: PlayerId): boolean => s.players[p].traps.length >= MAX_TRAPS;

/** Set a trap face down. The 4th is illegal and the check comes before paying. */
export function setTrap(s: GameState, p: PlayerId, cardEntity: EntityId, events: GameEvent[], db: CardDb): void {
  const pl = s.players[p];
  const idx = pl.hand.findIndex((c) => c.id === cardEntity);
  const ref = pl.hand[idx];
  if (!ref) throw new IllegalAction('card not in hand');
  const def = db.card(ref.cardId);
  if (trapZoneFull(s, p)) throw new IllegalAction('trap zone is full');
  if (def.cost > pl.coins) throw new IllegalAction('not enough coins');
  pl.coins -= def.cost;
  pl.hand.splice(idx, 1);
  pl.traps.push({ id: ref.id, cardId: ref.cardId, setOnTurn: s.turn });
  events.push({ e: 'trapSet', p, trap: ref.id });
}

/**
 * Spring `owner`'s traps of the given kind(s), in the order they were set. Only the non-active
 * player's traps spring. A sprung trap leaves the zone, then its cast abilities run with `ctx`
 * (ctx.owner must be `owner`); deaths resolve after each. `ctx.cancelled` is set on the caller's ctx.
 */
export function springTraps(
  s: GameState, owner: PlayerId, kind: TrapTrigger | readonly TrapTrigger[], ctx: EffectCtx, events: GameEvent[], db: CardDb,
): void {
  if (owner === s.active) return;
  const kinds = typeof kind === 'string' ? [kind] : kind;
  const pl = s.players[owner];
  const candidates = pl.traps.filter((t) => {
    const k = db.card(t.cardId).trap;
    return k !== undefined && kinds.includes(k);
  });
  for (const t of candidates) {
    if (s.phase === 'over') return;
    const idx = pl.traps.findIndex((x) => x.id === t.id);
    if (idx < 0) continue; // already sprung by a nested resolution
    const k = db.card(t.cardId).trap as TrapTrigger;
    if (BOARD_SOURCE.includes(k) && ctx.triggerSource !== undefined && (findMinion(s, ctx.triggerSource)?.hp ?? 0) <= 0) return;
    pl.traps.splice(idx, 1);
    events.push({ e: 'trapSprung', p: owner, trap: t.id, cardId: t.cardId });
    for (const ab of db.card(t.cardId).abilities ?? []) {
      if (ab.on === 'cast') resolveAbility(s, ab, ctx, events, db);
    }
    resolveDeaths(s, events, db);
  }
}
