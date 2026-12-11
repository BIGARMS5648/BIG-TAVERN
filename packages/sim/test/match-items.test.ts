import { describe, expect, it } from 'vitest';
import { buildContentDb } from '../src/content/db';
import type { ContentDb, ItemDef } from '../src/content/types';
import { createMatch } from '../src/match/create';
import { applyIntent } from '../src/match/intents';
import { addLoot } from '../src/match/items';
import { poolInvariant } from '../src/match/pool';
import type { Intent, IntentResult, Loc, MatchState, PlayerState, UnitInstance } from '../src/match/types';
import { INVENTORY_LOOT_CAP, LOOT_OVERFLOW_GOLD } from '../src/rules';
import { tinyInput } from './fixtures';

// ---------------------------------------------------------------- fixtures

/** Component ids and recipes as in packages/content/src/items.ts (stats left out; only ids and recipes matter here). */
const B = 'iron-blade';
const S = 'light-string';
const V = 'plate-vest';
const BELT = 'thick-belt';
const COMPONENTS = [B, S, V, BELT];
const RECIPES: readonly (readonly [id: string, a: string, b: string])[] = [
  ['twin-greatsword', B, B],
  ['repeater-crossbow', B, S],
  ['whirlwind-bow', S, S],
  ['spiked-mail', V, V],
  ['blood-hook', B, BELT],
];

function itemsDb(): ContentDb {
  const input = tinyInput();
  const def = (id: string, kind: ItemDef['kind'], from?: [string, string]): ItemDef => ({
    id,
    name: id,
    kind,
    ...(from === undefined ? {} : { from }),
    stats: {},
    effect: null,
    text: 'test',
  });
  // createMatch needs enough distinct one-cost guests for the opening offers.
  const base = input.units[0]!;
  for (const id of ['g1c', 'g1d', 'g1e']) input.units.push({ ...structuredClone(base), id, name: id });
  for (const id of COMPONENTS) input.items.push(def(id, 'component'));
  for (const [id, a, b] of RECIPES) input.items.push(def(id, 'completed', [a, b]));
  return buildContentDb(input);
}

function player(s: MatchState, seat = 0): PlayerState {
  const p = s.players[seat];
  if (p === undefined) throw new Error(`no seat ${seat}`);
  return p;
}

function prepMatch(): { s: MatchState; db: ContentDb } {
  const db = itemsDb();
  const s = createMatch({ seats: 2, seed: 1 }, db);
  for (const p of s.players) {
    for (const id of p.opening ?? []) s.pool[id] = (s.pool[id] ?? 0) + 1;
    p.opening = null;
  }
  s.phase = 'prep';
  return { s, db };
}

const bench = (slot: number): Loc => ({ zone: 'bench', slot });
const board = (row: number, col: number): Loc => ({ zone: 'board', row, col });

/** Places a 1-star g1a (or other unit) directly, taking its copy out of the pool. */
function give(s: MatchState, unitId: string, loc: Loc, items: string[] = [], star: 1 | 2 | 3 = 1): UnitInstance {
  const copies = [1, 3, 9][star - 1]!;
  s.pool[unitId] = (s.pool[unitId] ?? 0) - copies;
  const u: UnitInstance = { iid: s.nextIid, unitId, star, items };
  s.nextIid += 1;
  const p = player(s);
  if (loc.zone === 'bench') p.bench[loc.slot] = u;
  else p.board[loc.row]![loc.col] = u;
  return u;
}

function apply(s: MatchState, intent: Intent, db: ContentDb): IntentResult {
  return applyIntent(s, 0, intent, db);
}

// ---------------------------------------------------------------- equip

describe('equip', () => {
  it('B then B on one unit gives one twin-greatsword', () => {
    const { s, db } = prepMatch();
    const u = give(s, 'g1a', bench(0));
    player(s).items = [B, B];
    expect(apply(s, { kind: 'equip', item: 0, to: bench(0) }, db)).toEqual({ ok: true });
    expect(u.items).toEqual([B]);
    expect(player(s).items).toEqual([B]);
    expect(apply(s, { kind: 'equip', item: 0, to: bench(0) }, db)).toEqual({ ok: true });
    expect(u.items).toEqual(['twin-greatsword']);
    expect(player(s).items).toEqual([]);
    expect(poolInvariant(s, db)).toBe(true);
  });

  it('B then S gives repeater-crossbow, on a board unit too', () => {
    const { s, db } = prepMatch();
    const u = give(s, 'g1a', board(1, 2));
    player(s).items = [B, S];
    expect(apply(s, { kind: 'equip', item: 0, to: board(1, 2) }, db)).toEqual({ ok: true });
    expect(apply(s, { kind: 'equip', item: 0, to: board(1, 2) }, db)).toEqual({ ok: true });
    expect(u.items).toEqual(['repeater-crossbow']);
    expect(poolInvariant(s, db)).toBe(true);
  });

  it('equips the indexed item and keeps the others in order', () => {
    const { s, db } = prepMatch();
    const u = give(s, 'g1a', bench(0));
    player(s).items = [V, 'twin-greatsword', S];
    expect(apply(s, { kind: 'equip', item: 1, to: bench(0) }, db)).toEqual({ ok: true });
    expect(u.items).toEqual(['twin-greatsword']);
    expect(player(s).items).toEqual([V, S]);
  });

  it('a unit with 3 completed items rejects a 4th and a component', () => {
    const { s, db } = prepMatch();
    give(s, 'g1a', bench(0), ['twin-greatsword', 'whirlwind-bow', 'spiked-mail']);
    player(s).items = ['blood-hook', B];
    const before = structuredClone(s);
    expect(apply(s, { kind: 'equip', item: 0, to: bench(0) }, db)).toEqual({ ok: false, error: 'itemSlotsFull' });
    expect(apply(s, { kind: 'equip', item: 1, to: bench(0) }, db)).toEqual({ ok: false, error: 'itemSlotsFull' });
    expect(s).toEqual(before);
  });

  it('a component combines onto a unit that already has 3 slots when one is a lone component', () => {
    const { s, db } = prepMatch();
    const u = give(s, 'g1a', bench(0), ['twin-greatsword', B, 'spiked-mail']);
    player(s).items = [S];
    expect(apply(s, { kind: 'equip', item: 0, to: bench(0) }, db)).toEqual({ ok: true });
    expect(u.items).toEqual(['twin-greatsword', 'repeater-crossbow', 'spiked-mail']);
    expect(player(s).items).toEqual([]);
  });

  it('a pair without a recipe is refused with noRecipe and nothing changes', () => {
    const { s, db } = prepMatch();
    give(s, 'g1a', bench(0), [B]);
    player(s).items = [V];
    const before = structuredClone(s);
    expect(apply(s, { kind: 'equip', item: 0, to: bench(0) }, db)).toEqual({ ok: false, error: 'noRecipe' });
    expect(s).toEqual(before);
  });

  it('a component takes a new slot when the unit holds none, a completed item next to a lone component too', () => {
    const { s, db } = prepMatch();
    const u = give(s, 'g1a', bench(0), ['twin-greatsword']);
    player(s).items = [B, 'whirlwind-bow'];
    expect(apply(s, { kind: 'equip', item: 0, to: bench(0) }, db)).toEqual({ ok: true });
    expect(apply(s, { kind: 'equip', item: 0, to: bench(0) }, db)).toEqual({ ok: true });
    expect(u.items).toEqual(['twin-greatsword', B, 'whirlwind-bow']);
  });

  it('every error leaves state unchanged', () => {
    const { s, db } = prepMatch();
    give(s, 'g1a', bench(0));
    player(s).items = [B, 'not-an-item'];
    const before = structuredClone(s);
    const cases: [Intent, string][] = [
      [{ kind: 'equip', item: 2, to: bench(0) }, 'noSuchItem'],
      [{ kind: 'equip', item: -1, to: bench(0) }, 'noSuchItem'],
      [{ kind: 'equip', item: 0.5, to: bench(0) }, 'noSuchItem'],
      [{ kind: 'equip', item: 1, to: bench(0) }, 'noSuchItem'],
      [{ kind: 'equip', item: 0, to: bench(9) }, 'badLoc'],
      [{ kind: 'equip', item: 0, to: board(4, 0) }, 'badLoc'],
      [{ kind: 'equip', item: 0, to: bench(1) }, 'emptySlot'],
      [{ kind: 'equip', item: 0, to: board(0, 0) }, 'emptySlot'],
    ];
    for (const [intent, error] of cases) {
      expect(apply(s, intent, db)).toEqual({ ok: false, error });
      expect(s).toEqual(before);
    }
  });
});

// ---------------------------------------------------------------- merges

describe('merge items', () => {
  function buyThird(s: MatchState, db: ContentDb): void {
    const p = player(s);
    s.pool.g1a = (s.pool.g1a ?? 0) - 1;
    p.shop = ['g1a', null, null, null, null];
    p.gold = 1;
    expect(apply(s, { kind: 'buy', slot: 0 }, db)).toEqual({ ok: true });
  }

  it('copies holding two components with a recipe merge into the completed item', () => {
    const { s, db } = prepMatch();
    give(s, 'g1a', bench(0), [B]);
    give(s, 'g1a', bench(1), [S]);
    buyThird(s, db);
    expect(player(s).bench[0]?.items).toEqual(['repeater-crossbow']);
    expect(player(s).items).toEqual([]);
    expect(poolInvariant(s, db)).toBe(true);
  });

  it('components without a recipe go to the inventory', () => {
    const { s, db } = prepMatch();
    give(s, 'g1a', bench(0), [B]);
    give(s, 'g1a', bench(1), [V]);
    buyThird(s, db);
    expect(player(s).bench[0]?.items).toEqual([B]);
    expect(player(s).items).toEqual([V]);
  });

  it('items past 3 slots overflow to the inventory in ascending iid order', () => {
    const { s, db } = prepMatch();
    give(s, 'g1a', bench(0), ['twin-greatsword', 'whirlwind-bow']);
    give(s, 'g1a', bench(1), ['spiked-mail', 'blood-hook']);
    buyThird(s, db);
    expect(player(s).bench[0]?.items).toEqual(['twin-greatsword', 'whirlwind-bow', 'spiked-mail']);
    expect(player(s).items).toEqual(['blood-hook']);
    expect(poolInvariant(s, db)).toBe(true);
  });
});

// ---------------------------------------------------------------- sell and loot

describe('sell and loot', () => {
  it('selling a unit with 2 items grows the inventory by 2', () => {
    const { s, db } = prepMatch();
    give(s, 'g1a', bench(0), ['twin-greatsword', B]);
    player(s).items = [S];
    expect(apply(s, { kind: 'sell', from: bench(0) }, db)).toEqual({ ok: true });
    expect(player(s).items).toEqual([S, 'twin-greatsword', B]);
  });

  it('addLoot adds gold first, then items in order up to the cap', () => {
    const { s, db } = prepMatch();
    const p = player(s);
    p.gold = 0;
    p.items = Array<string>(INVENTORY_LOOT_CAP - 1).fill(V);
    addLoot(p, [B, S, B], 4, db);
    expect(p.items).toEqual([...Array(INVENTORY_LOOT_CAP - 1).fill(V), B]);
    expect(p.gold).toBe(4 + 2 * LOOT_OVERFLOW_GOLD);
  });

  it('addLoot with the inventory at 10 turns a component into 2 gold', () => {
    const { s, db } = prepMatch();
    const p = player(s);
    p.gold = 5;
    p.items = Array<string>(10).fill(V);
    addLoot(p, [B], 0, db);
    expect(p.items).toHaveLength(10);
    expect(p.gold).toBe(7);
    expect(LOOT_OVERFLOW_GOLD).toBe(2);
  });

  it('addLoot throws on an unknown item id and changes nothing', () => {
    const { s, db } = prepMatch();
    const p = player(s);
    const before = structuredClone(p);
    expect(() => addLoot(p, [B, 'nope'], 3, db)).toThrow();
    expect(p).toEqual(before);
  });
});

// ---------------------------------------------------------------- carried fixes

describe('applyIntent input checks', () => {
  it('throws on an unknown intent kind', () => {
    const { s, db } = prepMatch();
    expect(() => apply(s, { kind: 'explode' } as unknown as Intent, db)).toThrow();
  });

  it('throws on a non-boolean locked and leaves the flag alone', () => {
    const { s, db } = prepMatch();
    expect(() => apply(s, { kind: 'lock', locked: 1 } as unknown as Intent, db)).toThrow();
    expect(player(s).locked).toBe(false);
  });
});
