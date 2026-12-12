import { IllegalAction } from './apply';
import { checkGameOver, resolveDeaths } from './deaths';
import { tickWindup } from './mechanics/machine';
import { fireAll } from './triggers';
import { dealDamage } from './damage';
import { heroEntity } from './targets';
import type { CardDb, GameEvent, GameState, PlayerId } from './types';

export const MAX_HAND = 10;
export const MAX_COINS = 10;

/** Put a new card in p's hand; it is burned when the hand already holds 10. */
export function addToHand(s: GameState, p: PlayerId, cardId: string, events: GameEvent[]): void {
  const pl = s.players[p];
  if (pl.hand.length >= MAX_HAND) {
    events.push({ e: 'burn', p, cardId });
    return;
  }
  const id = s.nextId++;
  pl.hand.push({ id, cardId });
  events.push({ e: 'gain', p, card: id });
}

/** Draw one card for p: burns when the hand is full, fatigue when the deck is empty. */
export function drawCard(s: GameState, p: PlayerId, events: GameEvent[], db: CardDb): void {
  if (s.phase === 'over') return;
  const pl = s.players[p];
  const card = pl.deck.shift();
  if (!card) {
    pl.fatigue += 1;
    events.push({ e: 'fatigue', p, n: pl.fatigue });
    dealDamage(s, heroEntity(p), pl.fatigue, null, events, db);
    checkGameOver(s, events);
    return;
  }
  if (pl.hand.length >= MAX_HAND) {
    events.push({ e: 'burn', p, cardId: card.cardId });
    return;
  }
  pl.hand.push(card);
  events.push({ e: 'draw', p, card: card.id });
}

/** Phase check the compiler cannot narrow away across calls that may end the game. */
const isOver = (s: GameState): boolean => s.phase === 'over';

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
  tickWindup(s, p, events, db);
  resolveDeaths(s, events, db);
  if (isOver(s)) return;
  fireAll(s, p, 'turnStart', events, db);
  resolveDeaths(s, events, db);
  if (isOver(s)) return;
  drawCard(s, p, events, db);
}

/** End the active player's turn and start the opponent's. */
export function endTurn(s: GameState, events: GameEvent[], db: CardDb): void {
  const p = s.active;
  fireAll(s, p, 'turnEnd', events, db);
  resolveDeaths(s, events, db);
  if (s.phase === 'over') return;
  for (const pl of s.players) for (const m of pl.board) m.tempAtk = 0;
  for (const m of s.players[p].board) if (m.frozenOnTurn !== null && m.frozenOnTurn < s.turn) m.frozenOnTurn = null;
  events.push({ e: 'turnEnd', p });
  s.active = (1 - p) as PlayerId;
  s.turn += 1;
  startTurn(s, events, db);
}

/** Whether p may still borrow this turn (once per own turn). */
export const canBorrow = (s: GameState, p: PlayerId): boolean => s.players[p].borrowedOnTurn !== s.turn;

/** 외상: take one coin now, one fewer next turn. Once per own turn. */
export function borrow(s: GameState, events: GameEvent[]): void {
  const p = s.active;
  const pl = s.players[p];
  if (!canBorrow(s, p)) throw new IllegalAction('already borrowed this turn');
  pl.borrowedOnTurn = s.turn;
  pl.coins += 1;
  pl.debt += 1;
  events.push({ e: 'coins', p, coins: pl.coins, maxCoins: pl.maxCoins, debt: pl.debt });
}
