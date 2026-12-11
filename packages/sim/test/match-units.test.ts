import { describe, expect, it } from 'vitest';
import { buildContentDb } from '../src/content/db';
import type { ContentDb, UnitDef } from '../src/content/types';
import { createMatch } from '../src/match/create';
import { applyIntent } from '../src/match/intents';
import { poolInvariant } from '../src/match/pool';
import { rollShop } from '../src/match/shop';
import type { Intent, Loc, MatchState, PlayerState, UnitInstance } from '../src/match/types';
import { copiesOwned, countBoard } from '../src/match/units';
import * as api from '../src/index';
import { tinyInput } from './fixtures';

// ---------------------------------------------------------------- fixtures

/**
 * The tiny fixture plus enough guests for the match layer: six one-cost guests (distinct
 * openings), two at costs 2 and 3, one each at 4 and 5, and a summon that must stay out of the pool.
 */
function matchDb(): ContentDb {
  const input = tinyInput();
  const base = input.units[0]!;
  const add = (id: string, cost: UnitDef['cost'], kind: UnitDef['kind'] = 'guest'): void => {
    input.units.push({ ...structuredClone(base), id, name: id, cost, kind });
  };
  for (const id of ['g1c', 'g1d', 'g1e', 'g1f']) add(id, 1);
  add('g2b', 2);
  add('g3b', 3);
  add('g4', 4);
  add('g5', 5);
  add('sum1', 1, 'summon');
  return buildContentDb(input);
}

const ONE_COST = ['g1a', 'g1b', 'g1c', 'g1d', 'g1e', 'g1f'];
const STAR_COPIES = [1, 3, 9];

function player(s: MatchState, seat: number): PlayerState {
  const p = s.players[seat];
  if (p === undefined) throw new Error(`no seat ${seat}`);
  return p;
}

/** A match in prep with every opening offer returned to the pool and empty shops. */
function prepMatch(seats = 2, seed = 1): { s: MatchState; db: ContentDb } {
  const db = matchDb();
  const s = createMatch({ seats, seed }, db);
  for (const p of s.players) {
    for (const id of p.opening ?? []) s.pool[id] = (s.pool[id] ?? 0) + 1;
    p.opening = null;
  }
  s.phase = 'prep';
  return { s, db };
}

/** Places a unit directly, taking its copies out of the pool so the invariant still holds. */
function give(s: MatchState, seat: number, unitId: string, star: 1 | 2 | 3, loc: Loc, items: string[] = []): UnitInstance {
  const copies = STAR_COPIES[star - 1]!;
  const left = s.pool[unitId] ?? 0;
  if (left < copies) throw new Error(`pool has ${left} ${unitId}`);
  s.pool[unitId] = left - copies;
  const u: UnitInstance = { iid: s.nextIid, unitId, star, items };
  s.nextIid += 1;
  const p = player(s, seat);
  if (loc.zone === 'bench') p.bench[loc.slot] = u;
  else p.board[loc.row]![loc.col] = u;
  return u;
}

/** Replaces a shop with the given ids, moving copies between the pool and the shop. */
function setShop(s: MatchState, seat: number, ids: (string | null)[]): void {
  const p = player(s, seat);
  for (const id of p.shop) if (id !== null) s.pool[id] = (s.pool[id] ?? 0) + 1;
  for (const id of ids) {
    if (id === null) continue;
    const left = s.pool[id] ?? 0;
    if (left < 1) throw new Error(`pool has no ${id}`);
    s.pool[id] = left - 1;
  }
  p.shop = [...ids];
}

/** Moves every remaining copy of these guests onto the players' benches and boards (largest stars first). */
function drain(s: MatchState, ids: string[]): void {
  const free: { seat: number; loc: Loc }[] = [];
  s.players.forEach((p, seat) => {
    p.bench.forEach((u, slot) => {
      if (u === null) free.push({ seat, loc: { zone: 'bench', slot } });
    });
    p.board.forEach((row, r) =>
      row.forEach((u, c) => {
        if (u === null) free.push({ seat, loc: { zone: 'board', row: r, col: c } });
      }),
    );
  });
  for (const id of ids) {
    for (const star of [3, 2, 1] as const) {
      while ((s.pool[id] ?? 0) >= STAR_COPIES[star - 1]!) {
        const spot = free.shift();
        if (spot === undefined) throw new Error('no room to drain');
        give(s, spot.seat, id, star, spot.loc);
      }
    }
  }
}

function costOf(db: ContentDb, id: string | null): number | null {
  return id === null ? null : db.units[id]!.cost;
}

const bench = (slot: number): Loc => ({ zone: 'bench', slot });
const board = (row: number, col: number): Loc => ({ zone: 'board', row, col });

function apply(s: MatchState, seat: number, intent: Intent, db: ContentDb) {
  return applyIntent(s, seat, intent, db);
}

// ---------------------------------------------------------------- createMatch

describe('createMatch', () => {
  it('creates 8 players with starting values, distinct one-cost openings and a valid pool', () => {
    const db = matchDb();
    const s = createMatch({ seats: 8, seed: 42 }, db);
    expect(s.phase).toBe('opening');
    expect([s.stage, s.round, s.nextIid, s.seed]).toEqual([1, 1, 1, 42]);
    expect(s.pending).toBeNull();
    expect(s.players).toHaveLength(8);
    s.players.forEach((p, seat) => {
      expect(p).toMatchObject({
        seat,
        name: `P${seat + 1}`,
        hp: 100,
        gold: 0,
        xp: 0,
        level: 1,
        streak: 0,
        lastWonPvp: false,
        alive: true,
        placement: null,
        items: [],
        locked: false,
        gearParts: 0,
        recentOpponents: [],
      });
      expect(p.shop).toEqual([null, null, null, null, null]);
      expect(p.bench).toEqual(Array(9).fill(null));
      expect(p.board).toEqual(Array.from({ length: 4 }, () => Array(7).fill(null)));
      expect(p.opening).toHaveLength(3);
      expect(new Set(p.opening).size).toBe(3);
      for (const id of p.opening!) expect(db.units[id]!.cost).toBe(1);
    });
    expect(poolInvariant(s, db)).toBe(true);
    // 6 one-cost guests x 24 copies, minus 8 seats x 3 reserved offers.
    expect(ONE_COST.reduce((n, id) => n + s.pool[id]!, 0)).toBe(120);
    expect(s.pool).toMatchObject({ g2: 18, g2b: 18, g3: 15, g3b: 15, g4: 11, g5: 8 });
    expect(Object.keys(s.pool).sort()).toEqual([...ONE_COST, 'g2', 'g2b', 'g3', 'g3b', 'g4', 'g5'].sort());
    expect(JSON.parse(JSON.stringify(s))).toEqual(s);
  });

  it('uses given names and rejects bad seat counts or name lists', () => {
    const db = matchDb();
    const s = createMatch({ seats: 2, seed: 1, names: ['A', 'B'] }, db);
    expect(s.players.map((p) => p.name)).toEqual(['A', 'B']);
    for (const seats of [1, 9, 2.5]) expect(() => createMatch({ seats, seed: 1 }, db)).toThrow();
    expect(() => createMatch({ seats: 3, seed: 1, names: ['A', 'B'] }, db)).toThrow();
  });

  it('throws when the content has fewer than 3 one-cost guests for the opening', () => {
    expect(() => createMatch({ seats: 2, seed: 1 }, buildContentDb(tinyInput()))).toThrow(/one-cost/);
  });
});

// ---------------------------------------------------------------- phases and errors

describe('applyIntent phases and checks', () => {
  it('opening accepts only pickOpening; prep rejects pickOpening; battle and ended reject everything', () => {
    const db = matchDb();
    const s = createMatch({ seats: 2, seed: 3 }, db);
    expect(apply(s, 0, { kind: 'refresh' }, db)).toEqual({ ok: false, error: 'wrongPhase' });
    expect(apply(s, 0, { kind: 'buy', slot: 0 }, db)).toEqual({ ok: false, error: 'wrongPhase' });
    s.phase = 'prep';
    expect(apply(s, 0, { kind: 'pickOpening', index: 0 }, db)).toEqual({ ok: false, error: 'wrongPhase' });
    for (const phase of ['battle', 'ended'] as const) {
      s.phase = phase;
      expect(apply(s, 0, { kind: 'lock', locked: true }, db)).toEqual({ ok: false, error: 'wrongPhase' });
      expect(apply(s, 0, { kind: 'pickOpening', index: 0 }, db)).toEqual({ ok: false, error: 'wrongPhase' });
    }
    expect(player(s, 0).locked).toBe(false);
    expect(poolInvariant(s, db)).toBe(true);
  });

  it('checks the phase before the player being alive', () => {
    const db = matchDb();
    const s = createMatch({ seats: 2, seed: 3 }, db);
    player(s, 1).alive = false;
    expect(apply(s, 1, { kind: 'buyXp' }, db)).toEqual({ ok: false, error: 'wrongPhase' });
    expect(apply(s, 1, { kind: 'pickOpening', index: 0 }, db)).toEqual({ ok: false, error: 'notAlive' });
    s.phase = 'prep';
    expect(apply(s, 1, { kind: 'lock', locked: true }, db)).toEqual({ ok: false, error: 'notAlive' });
    expect(player(s, 1).locked).toBe(false);
  });

  it('answers equip with noSuchItem until items are implemented', () => {
    const { s, db } = prepMatch();
    give(s, 0, 'g2', 1, bench(0));
    player(s, 0).items = ['a'];
    const before = structuredClone(s);
    expect(apply(s, 0, { kind: 'equip', item: 0, to: bench(0) }, db)).toEqual({ ok: false, error: 'noSuchItem' });
    expect(s).toEqual(before);
  });
});

// ---------------------------------------------------------------- opening

describe('pickOpening', () => {
  it('puts the chosen guest on the bench and returns the other offers', () => {
    const db = matchDb();
    const s = createMatch({ seats: 2, seed: 9 }, db);
    const p = player(s, 0);
    const offer = [...p.opening!];
    const poolBefore = { ...s.pool };
    expect(apply(s, 0, { kind: 'pickOpening', index: 1 }, db)).toEqual({ ok: true });
    expect(p.opening).toBeNull();
    expect(p.bench[0]).toEqual({ iid: 1, unitId: offer[1], star: 1, items: [] });
    expect(p.bench.slice(1)).toEqual(Array(8).fill(null));
    expect(s.nextIid).toBe(2);
    expect(s.pool[offer[0]!]).toBe(poolBefore[offer[0]!]! + 1);
    expect(s.pool[offer[1]!]).toBe(poolBefore[offer[1]!]);
    expect(s.pool[offer[2]!]).toBe(poolBefore[offer[2]!]! + 1);
    expect(poolInvariant(s, db)).toBe(true);
  });

  it('rejects an index outside the offer, and a second pick, with badLoc', () => {
    const db = matchDb();
    const s = createMatch({ seats: 2, seed: 9 }, db);
    for (const index of [3, -1, 0.5]) {
      expect(apply(s, 0, { kind: 'pickOpening', index }, db)).toEqual({ ok: false, error: 'badLoc' });
    }
    expect(player(s, 0).opening).toHaveLength(3);
    expect(apply(s, 0, { kind: 'pickOpening', index: 2 }, db)).toEqual({ ok: true });
    expect(apply(s, 0, { kind: 'pickOpening', index: 0 }, db)).toEqual({ ok: false, error: 'badLoc' });
    expect(player(s, 0).bench.filter((u) => u !== null)).toHaveLength(1);
    expect(poolInvariant(s, db)).toBe(true);
  });
});

// ---------------------------------------------------------------- buy and combine

describe('buy', () => {
  it('deducts the cost, fills the first empty bench slot and empties the shop slot', () => {
    const { s, db } = prepMatch();
    const p = player(s, 0);
    give(s, 0, 'g1a', 1, bench(0));
    setShop(s, 0, [null, 'g2', null, null, null]);
    p.gold = 10;
    const poolBefore = { ...s.pool };
    const iid = s.nextIid;
    expect(apply(s, 0, { kind: 'buy', slot: 1 }, db)).toEqual({ ok: true });
    expect(p.gold).toBe(8);
    expect(p.bench[1]).toEqual({ iid, unitId: 'g2', star: 1, items: [] });
    expect(p.shop).toEqual([null, null, null, null, null]);
    expect(s.pool).toEqual(poolBefore);
    expect(copiesOwned(p, 'g2')).toBe(1);
    expect(poolInvariant(s, db)).toBe(true);
  });

  it('merges three buys of the same guest into one 2-star that keeps the first copy', () => {
    const { s, db } = prepMatch();
    const p = player(s, 0);
    setShop(s, 0, ['g1a', 'g1a', 'g1a', null, null]);
    p.gold = 3;
    const firstIid = s.nextIid;
    for (const slot of [0, 1, 2]) expect(apply(s, 0, { kind: 'buy', slot }, db)).toEqual({ ok: true });
    expect(p.gold).toBe(0);
    expect(p.bench[0]).toEqual({ iid: firstIid, unitId: 'g1a', star: 2, items: [] });
    expect(p.bench.slice(1)).toEqual(Array(8).fill(null));
    expect(copiesOwned(p, 'g1a')).toBe(3);
    expect(poolInvariant(s, db)).toBe(true);
  });

  it('Review Focus 1: with a full bench and 2 copies owned, a third buy merges into the lowest bench slot', () => {
    const { s, db } = prepMatch();
    const p = player(s, 0);
    const fillers = ['g1b', 'g1c', 'g1d', 'g1e', 'g1f', 'g2', 'g2b'];
    let k = 0;
    let keep: UnitInstance | null = null;
    for (let slot = 0; slot < 9; slot++) {
      if (slot === 3 || slot === 7) {
        const u = give(s, 0, 'g1a', 1, bench(slot));
        if (slot === 3) keep = u;
      } else give(s, 0, fillers[k++]!, 1, bench(slot));
    }
    setShop(s, 0, ['g1a', 'g3', null, null, null]);
    p.gold = 10;
    expect(apply(s, 0, { kind: 'buy', slot: 1 }, db)).toEqual({ ok: false, error: 'benchFull' });
    expect(apply(s, 0, { kind: 'buy', slot: 0 }, db)).toEqual({ ok: true });
    expect(p.gold).toBe(9);
    expect(p.bench[3]).toEqual({ iid: keep!.iid, unitId: 'g1a', star: 2, items: [] });
    expect(p.bench[7]).toBeNull();
    expect(p.bench.filter((u) => u !== null)).toHaveLength(8);
    expect(p.shop[0]).toBeNull();
    expect(poolInvariant(s, db)).toBe(true);
  });

  it('Review Focus 1: copies split board/bench at the level cap -> the 2-star takes the board hex; extra items overflow', () => {
    const { s, db } = prepMatch();
    const p = player(s, 0);
    // The bench copy has the lower iid, so its items come first even though the board copy keeps its place.
    const benchCopy = give(s, 0, 'g1a', 1, bench(4), ['a', 'ab']);
    const boardCopy = give(s, 0, 'g1a', 1, board(2, 5), ['ab', 'b']);
    expect(countBoard(p)).toBe(p.level);
    setShop(s, 0, ['g1a', null, null, null, null]);
    p.gold = 1;
    expect(apply(s, 0, { kind: 'buy', slot: 0 }, db)).toEqual({ ok: true });
    expect(p.board[2]![5]).toEqual({ iid: boardCopy.iid, unitId: 'g1a', star: 2, items: ['a', 'ab', 'ab'] });
    expect(p.items).toEqual(['b']);
    expect(p.bench).toEqual(Array(9).fill(null));
    expect(countBoard(p)).toBe(1);
    expect(benchCopy.iid).toBeLessThan(boardCopy.iid);
    expect(poolInvariant(s, db)).toBe(true);
  });

  it('a merged unit takes the first board copy in row-major order', () => {
    const { s, db } = prepMatch();
    const p = player(s, 0);
    p.level = 3;
    give(s, 0, 'g2', 1, board(3, 0));
    const first = give(s, 0, 'g2', 1, board(1, 6));
    setShop(s, 0, ['g2', null, null, null, null]);
    p.gold = 2;
    expect(apply(s, 0, { kind: 'buy', slot: 0 }, db)).toEqual({ ok: true });
    expect(p.board[1]![6]).toEqual({ iid: first.iid, unitId: 'g2', star: 2, items: [] });
    expect(p.board[3]![0]).toBeNull();
    expect(p.bench).toEqual(Array(9).fill(null));
    expect(poolInvariant(s, db)).toBe(true);
  });

  it('a just-bought copy that takes the lowest free bench slot keeps its own iid', () => {
    const { s, db } = prepMatch();
    const p = player(s, 0);
    give(s, 0, 'g1a', 1, bench(2));
    give(s, 0, 'g1a', 1, bench(5));
    setShop(s, 0, ['g1a', null, null, null, null]);
    p.gold = 1;
    const boughtIid = s.nextIid;
    expect(apply(s, 0, { kind: 'buy', slot: 0 }, db)).toEqual({ ok: true });
    expect(p.bench[0]).toEqual({ iid: boughtIid, unitId: 'g1a', star: 2, items: [] });
    expect(p.bench.slice(1)).toEqual(Array(8).fill(null));
    expect(poolInvariant(s, db)).toBe(true);
  });

  it('cascades to 3 stars', () => {
    const { s, db } = prepMatch();
    const p = player(s, 0);
    give(s, 0, 'g3', 2, bench(1), ['ab']);
    const keep = give(s, 0, 'g3', 2, board(0, 3));
    give(s, 0, 'g3', 1, bench(6));
    give(s, 0, 'g3', 1, bench(8));
    setShop(s, 0, ['g3', null, null, null, null]);
    p.gold = 3;
    expect(apply(s, 0, { kind: 'buy', slot: 0 }, db)).toEqual({ ok: true });
    expect(p.board[0]![3]).toEqual({ iid: keep.iid, unitId: 'g3', star: 3, items: ['ab'] });
    expect(p.bench).toEqual(Array(9).fill(null));
    expect(copiesOwned(p, 'g3')).toBe(9);
    expect(s.pool.g3).toBe(6);
    expect(poolInvariant(s, db)).toBe(true);
  });

  it('checks the slot, then emptiness, then gold, then the bench', () => {
    const { s, db } = prepMatch();
    const p = player(s, 0);
    setShop(s, 0, ['g5', null, null, null, null]);
    p.gold = 4;
    for (const slot of [-1, 5, 1.5]) {
      expect(apply(s, 0, { kind: 'buy', slot }, db)).toEqual({ ok: false, error: 'badLoc' });
    }
    expect(apply(s, 0, { kind: 'buy', slot: 1 }, db)).toEqual({ ok: false, error: 'emptySlot' });
    expect(apply(s, 0, { kind: 'buy', slot: 0 }, db)).toEqual({ ok: false, error: 'notEnoughGold' });
    for (let slot = 0; slot < 9; slot++) give(s, 0, 'g4', 1, bench(slot));
    p.gold = 5;
    expect(apply(s, 0, { kind: 'buy', slot: 0 }, db)).toEqual({ ok: false, error: 'benchFull' });
    expect(p.gold).toBe(5);
    expect(p.shop[0]).toBe('g5');
    expect(poolInvariant(s, db)).toBe(true);
  });
});

// ---------------------------------------------------------------- sell

describe('sell', () => {
  it('a 2-star 3-cost sells for 8 and returns 3 copies; its items go to the inventory past the loot cap', () => {
    const { s, db } = prepMatch();
    const p = player(s, 0);
    p.items = Array(10).fill('a');
    give(s, 0, 'g3', 2, board(1, 1), ['ab', 'b']);
    expect(s.pool.g3).toBe(12);
    expect(apply(s, 0, { kind: 'sell', from: board(1, 1) }, db)).toEqual({ ok: true });
    expect(p.gold).toBe(8);
    expect(s.pool.g3).toBe(15);
    expect(p.board[1]![1]).toBeNull();
    expect(p.items).toHaveLength(12);
    expect(p.items.slice(10)).toEqual(['ab', 'b']);
    expect(poolInvariant(s, db)).toBe(true);
  });

  it('sells 1-stars at cost and rejects bad or empty locations', () => {
    const { s, db } = prepMatch();
    const p = player(s, 0);
    give(s, 0, 'g4', 1, bench(8));
    expect(apply(s, 0, { kind: 'sell', from: bench(9) }, db)).toEqual({ ok: false, error: 'badLoc' });
    expect(apply(s, 0, { kind: 'sell', from: bench(0) }, db)).toEqual({ ok: false, error: 'emptySlot' });
    expect(apply(s, 0, { kind: 'sell', from: bench(8) }, db)).toEqual({ ok: true });
    expect(p.gold).toBe(4);
    expect(s.pool.g4).toBe(11);
    expect(poolInvariant(s, db)).toBe(true);
  });
});

// ---------------------------------------------------------------- move

describe('move', () => {
  it('a bench unit onto an empty board hex beyond the level cap fails with boardFull', () => {
    const { s, db } = prepMatch();
    const p = player(s, 0);
    give(s, 0, 'g2', 1, board(0, 0));
    const b = give(s, 0, 'g1a', 1, bench(0));
    expect(apply(s, 0, { kind: 'move', from: bench(0), to: board(1, 1) }, db)).toEqual({ ok: false, error: 'boardFull' });
    expect(p.bench[0]).toEqual(b);
    expect(countBoard(p)).toBe(1);
    p.level = 2;
    expect(apply(s, 0, { kind: 'move', from: bench(0), to: board(1, 1) }, db)).toEqual({ ok: true });
    expect(p.board[1]![1]).toEqual(b);
    expect(p.bench[0]).toBeNull();
    expect(countBoard(p)).toBe(2);
    expect(poolInvariant(s, db)).toBe(true);
  });

  it('swaps are always allowed at the cap, and units can leave the board', () => {
    const { s, db } = prepMatch();
    const p = player(s, 0);
    const onBoard = give(s, 0, 'g2', 1, board(0, 0));
    const onBench = give(s, 0, 'g1a', 1, bench(0));
    expect(apply(s, 0, { kind: 'move', from: bench(0), to: board(0, 0) }, db)).toEqual({ ok: true });
    expect(p.board[0]![0]).toEqual(onBench);
    expect(p.bench[0]).toEqual(onBoard);
    expect(apply(s, 0, { kind: 'move', from: board(0, 0), to: board(3, 6) }, db)).toEqual({ ok: true });
    expect(p.board[3]![6]).toEqual(onBench);
    expect(apply(s, 0, { kind: 'move', from: board(3, 6), to: bench(5) }, db)).toEqual({ ok: true });
    expect(p.bench[5]).toEqual(onBench);
    expect(countBoard(p)).toBe(0);
    expect(poolInvariant(s, db)).toBe(true);
  });

  it('from === to is ok with no change; bad and empty locations are rejected', () => {
    const { s, db } = prepMatch();
    give(s, 0, 'g2', 1, board(0, 0));
    const before = structuredClone(s);
    expect(apply(s, 0, { kind: 'move', from: board(0, 0), to: board(0, 0) }, db)).toEqual({ ok: true });
    expect(s).toEqual(before);
    expect(apply(s, 0, { kind: 'move', from: bench(1), to: bench(2) }, db)).toEqual({ ok: false, error: 'emptySlot' });
    const bad: Loc[] = [board(4, 0), board(0, 7), board(-1, 0), board(0.5, 0), bench(9), bench(-1), bench(1.5)];
    for (const loc of bad) {
      expect(apply(s, 0, { kind: 'move', from: loc, to: bench(0) }, db)).toEqual({ ok: false, error: 'badLoc' });
      expect(apply(s, 0, { kind: 'move', from: board(0, 0), to: loc }, db)).toEqual({ ok: false, error: 'badLoc' });
    }
    const junk = { zone: 'shelf', slot: 0 } as unknown as Loc;
    expect(apply(s, 0, { kind: 'move', from: board(0, 0), to: junk }, db)).toEqual({ ok: false, error: 'badLoc' });
    expect(s).toEqual(before);
  });
});

// ---------------------------------------------------------------- shop rolls, refresh and lock

describe('rollShop', () => {
  it('returns the old shop to the pool and rolls 5 slots by the level odds', () => {
    const { s, db } = prepMatch();
    const p = player(s, 0);
    setShop(s, 0, ['g5', 'g5', 'g5', null, 'g4']);
    rollShop(s, 0, db);
    expect(p.shop).toHaveLength(5);
    for (const id of p.shop) expect(costOf(db, id)).toBe(1);
    expect(s.pool.g5).toBe(8);
    expect(s.pool.g4).toBe(11);
    expect(poolInvariant(s, db)).toBe(true);
  });

  it('Review Focus 2: cost 1 drained at level 1 gives all null slots without throwing', () => {
    const { s, db } = prepMatch();
    drain(s, ONE_COST);
    for (const id of ONE_COST) expect(s.pool[id]).toBe(0);
    expect(poolInvariant(s, db)).toBe(true);
    const rngBefore = { ...s.rng };
    expect(() => rollShop(s, 0, db)).not.toThrow();
    expect(player(s, 0).shop).toEqual([null, null, null, null, null]);
    expect(s.rng).toEqual(rngBefore);
    expect(poolInvariant(s, db)).toBe(true);
  });

  it('Review Focus 2: cost 1 drained at level 3 gives only cost-2 slots', () => {
    const { s, db } = prepMatch();
    drain(s, ONE_COST);
    player(s, 1).level = 3;
    rollShop(s, 1, db);
    for (const id of player(s, 1).shop) expect(costOf(db, id)).toBe(2);
    expect(poolInvariant(s, db)).toBe(true);
  });

  it('an empty pool gives all null slots; at level 10 only the tier with copies left is offered', () => {
    const { s, db } = prepMatch();
    const p = player(s, 1);
    p.level = 10;
    drain(s, [...ONE_COST, 'g2', 'g2b', 'g3', 'g3b', 'g4']);
    rollShop(s, 1, db);
    expect(p.shop).toEqual(['g5', 'g5', 'g5', 'g5', 'g5']);
    expect(s.pool.g5).toBe(3);
    drain(s, ['g5']);
    rollShop(s, 1, db);
    expect(p.shop).toEqual(['g5', 'g5', 'g5', 'g5', 'g5']);
    setShop(s, 1, [null, null, null, null, null]);
    drain(s, ['g5']);
    expect(Object.values(s.pool).every((n) => n === 0)).toBe(true);
    rollShop(s, 1, db);
    expect(p.shop).toEqual([null, null, null, null, null]);
    expect(poolInvariant(s, db)).toBe(true);
  });

  it('picks guests weighted by remaining copies, never one with none left', () => {
    const { s, db } = prepMatch();
    drain(s, ['g1b', 'g1c', 'g1e', 'g1f']);
    // Leave 1 copy of g1d against 24 of g1a.
    ([3, 3, 2, 1, 1] as const).forEach((star, i) => give(s, 1, 'g1d', star, board(3, i)));
    expect(s.pool.g1d).toBe(1);
    let withD = 0;
    for (let i = 0; i < 100; i++) {
      rollShop(s, 0, db);
      const shop = player(s, 0).shop;
      expect(shop.every((id) => id === 'g1a' || id === 'g1d')).toBe(true);
      expect(shop.filter((id) => id === 'g1d').length).toBeLessThanOrEqual(1);
      if (shop.includes('g1d')) withD += 1;
    }
    // Weighted, a roll holds g1d with probability 1 - 20/25 = 20%; a uniform pick would give ~97%.
    expect(withD).toBeGreaterThan(5);
    expect(withD).toBeLessThan(40);
    expect(poolInvariant(s, db)).toBe(true);
  });

  it('a locked shop survives rollShop with respectLock; without it the shop rolls', () => {
    const { s, db } = prepMatch();
    const p = player(s, 0);
    setShop(s, 0, ['g5', 'g4', null, 'g3', 'g2']);
    expect(apply(s, 0, { kind: 'lock', locked: true }, db)).toEqual({ ok: true });
    expect(p.locked).toBe(true);
    const before = structuredClone(s);
    rollShop(s, 0, db, { respectLock: true });
    rollShop(s, 0, db, { respectLock: true });
    expect(s).toEqual(before);
    rollShop(s, 0, db);
    for (const id of p.shop) expect(costOf(db, id)).toBe(1);
    expect(p.locked).toBe(true);
    expect(apply(s, 0, { kind: 'lock', locked: false }, db)).toEqual({ ok: true });
    expect(p.locked).toBe(false);
    rollShop(s, 1, db, { respectLock: true });
    expect(player(s, 1).shop.every((id) => costOf(db, id) === 1)).toBe(true);
    expect(poolInvariant(s, db)).toBe(true);
  });
});

describe('refresh', () => {
  it('costs 2 and rolls even when locked, keeping the lock', () => {
    const { s, db } = prepMatch();
    const p = player(s, 0);
    setShop(s, 0, ['g5', 'g5', 'g5', 'g5', 'g5']);
    p.locked = true;
    p.gold = 3;
    expect(apply(s, 0, { kind: 'refresh' }, db)).toEqual({ ok: true });
    expect(p.gold).toBe(1);
    expect(p.locked).toBe(true);
    expect(s.pool.g5).toBe(8);
    for (const id of p.shop) expect(costOf(db, id)).toBe(1);
    const shop = [...p.shop];
    expect(apply(s, 0, { kind: 'refresh' }, db)).toEqual({ ok: false, error: 'notEnoughGold' });
    expect(p.shop).toEqual(shop);
    expect(p.gold).toBe(1);
    expect(poolInvariant(s, db)).toBe(true);
  });
});

// ---------------------------------------------------------------- xp

describe('buyXp', () => {
  it('costs 4, gives 4 xp and carries xp over across several levels', () => {
    const { s, db } = prepMatch();
    const p = player(s, 0);
    p.gold = 9;
    expect(apply(s, 0, { kind: 'buyXp' }, db)).toEqual({ ok: true });
    // level 1 needs 2, level 2 needs 2: 4 xp is exactly two levels.
    expect([p.level, p.xp, p.gold]).toEqual([3, 0, 5]);
    p.xp = 5;
    expect(apply(s, 0, { kind: 'buyXp' }, db)).toEqual({ ok: true });
    expect([p.level, p.xp, p.gold]).toEqual([4, 3, 1]);
    expect(apply(s, 0, { kind: 'buyXp' }, db)).toEqual({ ok: false, error: 'notEnoughGold' });
    expect([p.level, p.xp, p.gold]).toEqual([4, 3, 1]);
  });

  it('reaching level 10 leaves 0 xp; at level 10 buyXp fails with maxLevel before the gold check', () => {
    const { s, db } = prepMatch();
    const p = player(s, 0);
    p.level = 9;
    p.xp = 98;
    p.gold = 4;
    expect(apply(s, 0, { kind: 'buyXp' }, db)).toEqual({ ok: true });
    expect([p.level, p.xp, p.gold]).toEqual([10, 0, 0]);
    expect(apply(s, 0, { kind: 'buyXp' }, db)).toEqual({ ok: false, error: 'maxLevel' });
    p.gold = 50;
    expect(apply(s, 0, { kind: 'buyXp' }, db)).toEqual({ ok: false, error: 'maxLevel' });
    expect([p.level, p.xp, p.gold]).toEqual([10, 0, 50]);
  });
});

// ---------------------------------------------------------------- helpers and determinism

describe('helpers and determinism', () => {
  it('copiesOwned counts star-weighted copies on board and bench; countBoard counts board units', () => {
    const { s } = prepMatch();
    const p = player(s, 0);
    give(s, 0, 'g2', 2, board(0, 1));
    give(s, 0, 'g2', 1, bench(3));
    give(s, 0, 'g2b', 3, board(3, 3));
    expect(copiesOwned(p, 'g2')).toBe(4);
    expect(copiesOwned(p, 'g2b')).toBe(9);
    expect(copiesOwned(p, 'g1a')).toBe(0);
    expect(countBoard(p)).toBe(2);
  });

  it('exports the match API from the package index', () => {
    for (const f of [api.createMatch, api.applyIntent, api.rollShop, api.copiesOwned, api.countBoard, api.poolInvariant]) {
      expect(typeof f).toBe('function');
    }
  });

  function script(seed: number): MatchState {
    const db = matchDb();
    const s = createMatch({ seats: 4, seed }, db);
    s.players.forEach((_, seat) => apply(s, seat, { kind: 'pickOpening', index: seat % 3 }, db));
    s.phase = 'prep';
    for (let seat = 0; seat < 4; seat++) {
      player(s, seat).gold = 30;
      player(s, seat).level = 5;
      rollShop(s, seat, db);
    }
    const intents: Intent[] = [
      { kind: 'buy', slot: 0 },
      { kind: 'buy', slot: 1 },
      { kind: 'refresh' },
      { kind: 'buy', slot: 2 },
      { kind: 'move', from: bench(0), to: board(0, 3) },
      { kind: 'buyXp' },
      { kind: 'sell', from: bench(1) },
      { kind: 'lock', locked: true },
      { kind: 'refresh' },
      { kind: 'buy', slot: 4 },
    ];
    let accepted = 0;
    for (const intent of intents) {
      for (let seat = 0; seat < 4; seat++) {
        if (apply(s, seat, intent, db).ok) accepted += 1;
        expect(poolInvariant(s, db)).toBe(true);
      }
    }
    // The script must really change state (40 intents in all).
    expect(accepted).toBeGreaterThanOrEqual(36);
    return s;
  }

  it('the same seed and intents give byte-identical state; another seed changes the openings', () => {
    const a = script(5);
    const b = script(5);
    expect(a).toEqual(b);
    expect(JSON.stringify(a)).toBe(JSON.stringify(b));
    const db = matchDb();
    const o1 = createMatch({ seats: 8, seed: 5 }, db).players.map((p) => p.opening);
    const o2 = createMatch({ seats: 8, seed: 6 }, db).players.map((p) => p.opening);
    expect(o1).not.toEqual(o2);
    expect(createMatch({ seats: 8, seed: 5 }, db).players.map((p) => p.opening)).toEqual(o1);
  });
});
