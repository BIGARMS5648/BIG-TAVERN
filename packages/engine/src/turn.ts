import type { CardDb, GameEvent, GameState, PlayerId } from './types';

export const MAX_HAND = 10;
export const MAX_COINS = 10;

/** Draw one card for p: burns when the hand is full, fatigue when the deck is empty. */
export function drawCard(state: GameState, p: PlayerId, events: GameEvent[]): void {
  const pl = state.players[p];
  const card = pl.deck.shift();
  if (!card) {
    pl.fatigue += 1;
    events.push({ e: 'fatigue', p, n: pl.fatigue });
    const absorbed = Math.min(pl.armor, pl.fatigue);
    pl.armor -= absorbed;
    pl.hp -= pl.fatigue - absorbed;
    return;
  }
  if (pl.hand.length >= MAX_HAND) {
    events.push({ e: 'burn', p, cardId: card.cardId });
    return;
  }
  pl.hand.push(card);
  events.push({ e: 'draw', p, card: card.id });
}

/** Minimal turn start; Task 3 completes the turn cycle. */
export function startTurn(state: GameState, p: PlayerId, _db: CardDb, events: GameEvent[]): void {
  const pl = state.players[p];
  state.active = p;
  events.push({ e: 'turnStart', p, turn: state.turn });
  pl.maxCoins = Math.min(MAX_COINS, pl.maxCoins + 1);
  pl.coins = Math.max(0, pl.maxCoins - pl.debt);
  events.push({ e: 'coins', p, coins: pl.coins, maxCoins: pl.maxCoins, debt: pl.debt });
  drawCard(state, p, events);
}
