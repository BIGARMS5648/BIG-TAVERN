import { IllegalAction } from './apply';
import type { CardDb, GameEvent, GameState, PlayerId } from './types';

export const MAX_HAND = 10;
export const MAX_COINS = 10;

/**
 * Ends the game when a hero is at 0 health (both at 0 is a draw).
 * Task 5 replaces this with the shared win check.
 */
export function checkHeroDeaths(s: GameState, events: GameEvent[]): void {
  if (s.phase === 'over') return;
  const dead0 = s.players[0].hp <= 0;
  const dead1 = s.players[1].hp <= 0;
  if (!dead0 && !dead1) return;
  s.phase = 'over';
  s.winner = dead0 && dead1 ? 'draw' : dead0 ? 1 : 0;
  events.push({ e: 'gameOver', winner: s.winner });
}

/** Put a new card in p's hand; it is burned when the hand already holds 10. */
export function addToHand(s: GameState, p: PlayerId, cardId: string, events: GameEvent[]): void {
  const pl = s.players[p];
  const id = s.nextId++;
  if (pl.hand.length >= MAX_HAND) {
    events.push({ e: 'burn', p, cardId });
    return;
  }
  pl.hand.push({ id, cardId });
  events.push({ e: 'draw', p, card: id });
}

/** Draw one card for p: burns when the hand is full, fatigue when the deck is empty. */
export function drawCard(s: GameState, p: PlayerId, events: GameEvent[], _db: CardDb): void {
  const pl = s.players[p];
  const card = pl.deck.shift();
  if (!card) {
    pl.fatigue += 1;
    events.push({ e: 'fatigue', p, n: pl.fatigue });
    const absorbed = Math.min(pl.armor, pl.fatigue);
    pl.armor -= absorbed;
    pl.hp -= pl.fatigue - absorbed;
    checkHeroDeaths(s, events);
    return;
  }
  if (pl.hand.length >= MAX_HAND) {
    events.push({ e: 'burn', p, cardId: card.cardId });
    return;
  }
  pl.hand.push(card);
  events.push({ e: 'draw', p, card: card.id });
}

/** Start the turn of s.active: coins, attack reset, draw. */
export function startTurn(s: GameState, events: GameEvent[], db: CardDb): void {
  const p = s.active;
  const pl = s.players[p];
  events.push({ e: 'turnStart', p, turn: s.turn });
  pl.maxCoins = Math.min(MAX_COINS, pl.maxCoins + 1);
  pl.coins = Math.max(0, pl.maxCoins - pl.debt);
  pl.debt = 0;
  events.push({ e: 'coins', p, coins: pl.coins, maxCoins: pl.maxCoins, debt: pl.debt });
  for (const m of pl.board) m.attacksMade = 0;
  // Task 7: windup ticks
  // Task 6: turnStart triggers
  if (s.phase === 'over') return;
  drawCard(s, p, events, db);
}

/** End the active player's turn and start the opponent's. */
export function endTurn(s: GameState, events: GameEvent[], db: CardDb): void {
  const p = s.active;
  // Task 6: turnEnd triggers
  for (const pl of s.players) for (const m of pl.board) m.tempAtk = 0;
  // Task 5: thaw
  events.push({ e: 'turnEnd', p });
  s.active = (1 - p) as PlayerId;
  s.turn += 1;
  startTurn(s, events, db);
}

/** 외상: take one coin now, one fewer next turn. Once per own turn. */
export function borrow(s: GameState, events: GameEvent[]): void {
  const p = s.active;
  const pl = s.players[p];
  if (pl.borrowedOnTurn === s.turn) throw new IllegalAction('already borrowed this turn');
  pl.borrowedOnTurn = s.turn;
  pl.coins += 1;
  pl.debt += 1;
  events.push({ e: 'coins', p, coins: pl.coins, maxCoins: pl.maxCoins, debt: pl.debt });
}
