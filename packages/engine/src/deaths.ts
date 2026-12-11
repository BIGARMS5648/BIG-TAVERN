import { fire } from './triggers';
import { springTraps } from './traps';
import type { MinionState, CardDb, GameEvent, GameState, PlayerId } from './types';

/**
 * Ends the game when a hero is at 0 health (both at 0 is a draw). Emits gameOver once.
 * Returns true when the game is over.
 */
export function checkGameOver(s: GameState, events: GameEvent[]): boolean {
  if (s.phase === 'over') return true;
  const dead0 = s.players[0].hp <= 0;
  const dead1 = s.players[1].hp <= 0;
  if (!dead0 && !dead1) return false;
  s.phase = 'over';
  s.winner = dead0 && dead1 ? 'draw' : dead0 ? 1 : 0;
  events.push({ e: 'gameOver', winner: s.winner });
  return true;
}

interface Fallen { m: MinionState; at: number }

/**
 * Remove every minion at 0 health and fire its death abilities, until nothing more dies.
 * The active player's board goes first, left to right. Stops as soon as the game is over.
 */
export function resolveDeaths(s: GameState, events: GameEvent[], db: CardDb): void {
  for (;;) {
    checkGameOver(s, events);
    const fallen: Fallen[] = [];
    for (const p of [s.active, (1 - s.active) as PlayerId]) {
      const pl = s.players[p];
      let kept = 0;
      for (const m of pl.board) {
        if (m.hp > 0) kept += 1;
        else fallen.push({ m, at: kept });
      }
      pl.board = pl.board.filter((m) => m.hp > 0);
    }
    if (fallen.length === 0) return;
    for (const { m } of fallen) {
      s.players[m.owner].graveyard.push(m.cardId);
      events.push({ e: 'death', minion: m.id, cardId: m.cardId });
    }
    // Once the game is over the dead are still recorded, but their abilities do not fire.
    for (const { m, at } of fallen) {
      if (s.phase === 'over') break;
      fire(s, m, 'death', { summonAt: at }, events, db);
      if (checkGameOver(s, events)) break;
      if (m.owner !== s.active) {
        springTraps(s, m.owner, 'friendlyMinionDies', { owner: m.owner, source: null, triggerSource: m.id }, events, db);
      }
    }
  }
}
