// Match creation.
import type { ContentDb } from '../content/types';
import { createRng, rngFrom } from '../core/rng';
import { BENCH_SLOTS, BOARD_COLS, BOARD_ROWS, SHOP_SLOTS, START_GOLD, START_HP, START_LEVEL } from '../rules';
import { createPool, drawGuest } from './pool';
import type { MatchConfig, MatchState, PlayerState } from './types';

const MIN_SEATS = 2;
const MAX_SEATS = 8;
const OPENING_OFFERS = 3;

function newPlayer(seat: number, name: string): PlayerState {
  return {
    seat,
    name,
    hp: START_HP,
    gold: START_GOLD,
    xp: 0,
    level: START_LEVEL,
    streak: 0,
    lastWonPvp: false,
    alive: true,
    placement: null,
    board: Array.from({ length: BOARD_ROWS }, () => Array.from({ length: BOARD_COLS }, () => null)),
    bench: Array.from({ length: BENCH_SLOTS }, () => null),
    items: [],
    shop: Array.from({ length: SHOP_SLOTS }, () => null),
    locked: false,
    opening: null,
    gearParts: 0,
    recentOpponents: [],
  };
}

/**
 * A new match at 1-1 in the 'opening' phase. Shops start empty (round flow rolls them). Each seat,
 * in ascending order, is offered 3 distinct one-cost guests drawn from the match rng weighted by
 * remaining copies; the offers are taken out of the pool.
 */
export function createMatch(cfg: MatchConfig, db: ContentDb): MatchState {
  if (!Number.isInteger(cfg.seats) || cfg.seats < MIN_SEATS || cfg.seats > MAX_SEATS) {
    throw new Error(`seats must be an integer ${MIN_SEATS}..${MAX_SEATS}, got ${cfg.seats}`);
  }
  if (!Number.isInteger(cfg.seed) || cfg.seed < 0 || cfg.seed > 0xffffffff) {
    throw new Error(`seed must be an integer 0..4294967295, got ${cfg.seed}`);
  }
  if (cfg.names !== undefined && cfg.names.length !== cfg.seats) {
    throw new Error(`expected ${cfg.seats} names, got ${cfg.names.length}`);
  }
  const s: MatchState = {
    seed: cfg.seed,
    rng: createRng(cfg.seed).state,
    nextIid: 1,
    stage: 1,
    round: 1,
    phase: 'opening',
    players: [],
    pool: createPool(db),
    pending: null,
  };
  for (let seat = 0; seat < cfg.seats; seat++) {
    s.players.push(newPlayer(seat, cfg.names?.[seat] ?? `P${seat + 1}`));
  }
  const rng = rngFrom(s.rng);
  const oneCost = db.guestsByCost[0] ?? [];
  for (const p of s.players) {
    const offer: string[] = [];
    for (let i = 0; i < OPENING_OFFERS; i++) {
      const id = drawGuest(s, rng, oneCost, offer);
      if (id === null) throw new Error(`the opening needs ${OPENING_OFFERS} one-cost guests with copies left`);
      offer.push(id);
    }
    p.opening = offer;
  }
  return s;
}
