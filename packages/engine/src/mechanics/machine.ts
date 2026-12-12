import { fire, resolveAbility } from '../triggers';
import { findMinion } from '../targets';
import type { CardDb, EntityId, GameEvent, GameState, PlayerId } from '../types';

export const MAX_PARTS = 3;

/** Attach a part card to a host minion: stats, event, the part's `attached` abilities, and `complete` at 3 parts. */
export function attachPart(s: GameState, hostId: EntityId, partCardId: string, events: GameEvent[], db: CardDb): void {
  const host = findMinion(s, hostId);
  if (!host) return;
  const part = db.card(partCardId);
  host.atk += part.equip?.atk ?? 0;
  host.hp += part.equip?.hp ?? 0;
  host.maxHp += part.equip?.hp ?? 0;
  host.parts.push(partCardId);
  events.push({ e: 'attach', minion: hostId, partCardId });
  const hostGone = (): boolean => host.hp <= 0 || !s.players[host.owner].board.includes(host);
  for (const ab of part.abilities ?? []) {
    if (ab.on !== 'attached') continue;
    resolveAbility(s, ab, { owner: host.owner, source: hostId, host: hostId }, events, db);
    if (hostGone()) return; // the host died mid-ability: no more part effects, no complete
  }
  if (host.parts.length === MAX_PARTS) {
    events.push({ e: 'complete', minion: hostId });
    fire(s, host, 'complete', {}, events, db);
  }
}

function wake(s: GameState, id: EntityId, events: GameEvent[], db: CardDb): void {
  const m = findMinion(s, id);
  if (!m) return;
  m.windup = null;
  events.push({ e: 'wake', minion: id });
  fire(s, m, 'wake', {}, events, db);
}

/** Turn-start tick for p's sleeping minions, left to right. */
export function tickWindup(s: GameState, p: PlayerId, events: GameEvent[], db: CardDb): void {
  for (const m of [...s.players[p].board]) {
    if (s.phase === 'over') return;
    if (m.hp <= 0 || m.windup === null || !s.players[p].board.includes(m)) continue;
    m.windup -= 1;
    events.push({ e: 'windTick', minion: m.id, windup: m.windup });
    if (m.windup <= 0) wake(s, m.id, events, db);
  }
}

/** Reduce a minion's wind-up by n; at 0 or below it wakes at once. No effect on an awake minion. */
export function windDown(s: GameState, id: EntityId, n: number, events: GameEvent[], db: CardDb): void {
  const m = findMinion(s, id);
  if (!m || m.hp <= 0 || m.windup === null) return;
  m.windup -= n;
  if (m.windup <= 0) wake(s, id, events, db);
}

/** Add n heat; reaching heatMax explodes (explode abilities fire) and destroys the minion. No effect without heatMax. */
export function addHeat(s: GameState, id: EntityId, n: number, events: GameEvent[], db: CardDb): void {
  const m = findMinion(s, id);
  if (!m || m.hp <= 0 || m.heatMax === null || m.heat === null) return;
  m.heat += n;
  events.push({ e: 'heat', minion: id, heat: m.heat });
  if (m.heat >= m.heatMax) {
    events.push({ e: 'explode', minion: id });
    fire(s, m, 'explode', {}, events, db);
    m.hp = 0;
  }
}

/** A machine minion was played: every other friendly minion with heat gains 1, left to right. */
export function heatOthersOnPlay(s: GameState, p: PlayerId, playedId: EntityId, events: GameEvent[], db: CardDb): void {
  for (const m of [...s.players[p].board]) {
    if (s.phase === 'over') return;
    if (m.id === playedId) continue;
    addHeat(s, m.id, 1, events, db);
  }
}
