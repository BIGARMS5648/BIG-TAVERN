import { runAbility } from './effects';
import type { EffectCtx } from './targets';
import type { Ability, CardDb, GameEvent, GameState, MinionState, PlayerId, Trigger } from './types';

export const LOOP_LIMIT = 300;

interface Guard { n: number; tripped: boolean }

/** One counter per action, keyed by the action's event list so nothing leaks into GameState. */
const guards = new WeakMap<GameEvent[], Guard>();

/**
 * Resolve one ability through the loop guard. After LOOP_LIMIT resolutions in one action it
 * emits loopGuard once and resolves nothing more in that action. Returns whether it ran.
 */
export function resolveAbility(s: GameState, ability: Ability, ctx: EffectCtx, events: GameEvent[], db: CardDb): boolean {
  let g = guards.get(events);
  if (!g) { g = { n: 0, tripped: false }; guards.set(events, g); }
  if (g.tripped) return false;
  if (g.n >= LOOP_LIMIT) {
    g.tripped = true;
    events.push({ e: 'loopGuard' });
    return false;
  }
  g.n += 1;
  runAbility(s, ability, ctx, events, db);
  return true;
}

/** Fire every `on` ability of a minion's card. */
export function fire(s: GameState, minion: MinionState, on: Trigger, ctx: Partial<EffectCtx>, events: GameEvent[], db: CardDb): void {
  for (const ab of db.card(minion.cardId).abilities ?? []) {
    if (ab.on !== on) continue;
    resolveAbility(s, ab, { owner: minion.owner, source: minion.id, host: minion.id, ...ctx }, events, db);
  }
}

/** Fire `on` for p's minions, left to right; minions that left the board or are at 0 are skipped. */
export function fireAll(s: GameState, p: PlayerId, on: Trigger, events: GameEvent[], db: CardDb): void {
  for (const m of [...s.players[p].board]) {
    if (s.phase === 'over') return;
    if (m.hp <= 0 || !s.players[p].board.includes(m)) continue;
    fire(s, m, on, {}, events, db);
  }
}
