import { shuffle } from './rng';
import { WELCOME_DRINK } from './db';
import type { CardDb, CardRef, GameConfig, GameState, PlayerId, PlayerState } from './types';

export const HERO_HEALTH = 30;

export function createGame(cfg: GameConfig, db: CardDb): GameState {
  db.card(WELCOME_DRINK); // throws if the db lacks it
  const first: PlayerId = cfg.first ?? 0;
  let rng = cfg.seed >>> 0;
  let nextId = 3;
  const players = [0, 1].map((i): PlayerState => {
    db.hero(cfg.heroes[i as PlayerId]);
    const refs: CardRef[] = cfg.decks[i as PlayerId].map((cardId) => {
      db.card(cardId);
      return { id: nextId++, cardId };
    });
    const [deck, next] = shuffle(refs, rng);
    rng = next;
    const hand = deck.splice(0, i === first ? 3 : 4);
    return {
      heroId: cfg.heroes[i as PlayerId], hp: HERO_HEALTH, armor: 0, abilityUsedOnTurn: null,
      maxCoins: 0, coins: 0, debt: 0, borrowedOnTurn: null,
      deck, hand, board: [], traps: [], graveyard: [], fatigue: 0, mulliganDone: false,
    };
  }) as [PlayerState, PlayerState];
  return { rng, turn: 0, active: first, first, phase: 'mulligan', winner: null, nextId, players };
}
