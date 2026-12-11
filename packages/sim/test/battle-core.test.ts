import { afterEach, describe, expect, it } from 'vitest';
import { makeUnit } from '../src/battle/init';
import { nearestEmptyHex, stepTowardRange } from '../src/battle/movement';
import { simulateBattle, simulateBattleDebug } from '../src/battle/sim';
import { deriveStats } from '../src/battle/stats';
import { itemHooks, traitHooks } from '../src/battle/traits';
import type {
  AttackInfo,
  BattleCtx,
  BattleEvent,
  BattleInput,
  BattleResult,
  BattleUnit,
  PlacedUnit,
} from '../src/battle/types';
import type { ContentDb, UnitDef } from '../src/content/types';
import { Fnv32, feedJson } from '../src/core/hash';
import { COLS, ROWS, distance, hexKey, toLocal, type Hex } from '../src/core/hex';
import { mulBp } from '../src/core/math';
import * as api from '../src/index';
import {
  BATTLE_TICKS,
  MANA_PER_ATTACK,
  MELEE_WINDUP_TICKS,
  MOVE_BLOCKED_WAIT_TICKS,
  MOVE_TICKS_PER_HEX,
  OVERTIME_AMP_BP_PER_SECOND,
  OVERTIME_TICKS,
  PROJECTILE_TICKS_PER_HEX,
  TICKS_PER_SECOND,
} from '../src/rules';
import {
  addProbeTrait,
  addUnit,
  at,
  battle,
  clearHookRegistries,
  dbWith,
  eventsOf,
  expectUniqueOccupancy,
  placed,
  tinyDb,
} from './fixtures';

const END_TICK = BATTLE_TICKS + OVERTIME_TICKS;

function collectNumbers(v: unknown, path: string, out: [string, number][]): void {
  if (typeof v === 'number') out.push([path, v]);
  else if (Array.isArray(v)) v.forEach((x, i) => collectNumbers(x, `${path}[${i}]`, out));
  else if (v !== null && typeof v === 'object') {
    for (const [k, x] of Object.entries(v)) collectNumbers(x, `${path}.${k}`, out);
  }
}

afterEach(clearHookRegistries);

describe('battle core: brief tests', () => {
  it('(a) an empty side loses at tick 0; both empty is a draw', () => {
    const db = tinyDb();
    const r0 = simulateBattle(battle([placed(1, 'g1b', at(0, 3))], []), db);
    expect(r0.outcome).toBe('side0');
    expect(r0.ticks).toBe(0);
    const r1 = simulateBattle(battle([], [placed(1, 'g1b', at(0, 3))]), db);
    expect(r1.outcome).toBe('side1');
    expect(r1.ticks).toBe(0);
    const rd = simulateBattle(battle([], []), db);
    expect(rd.outcome).toBe('draw');
    expect(rd.ticks).toBe(0);
  });

  it('(b) two melee units two rows apart: one move before the first attack, never two on one hex', () => {
    const db = tinyDb();
    const input = battle([placed(1, 'g1b', at(1, 3))], [placed(2, 'g1b', at(0, 3))]);
    const events = eventsOf(input, db);
    const firstAttack = events.findIndex((e) => e.k === 'attack');
    expect(firstAttack).toBeGreaterThan(0);
    expect(events.slice(0, firstAttack).filter((e) => e.k === 'move')).toHaveLength(1);
    expectUniqueOccupancy(events);
  });

  it('(b) a crowded 5v5 never puts two units on one hex and every move is one adjacent step', () => {
    const db = tinyDb();
    const side = (base: number): PlacedUnit[] => [
      placed(base + 1, 'g1b', at(0, 1)),
      placed(base + 2, 'g2', at(0, 3)),
      placed(base + 3, 'g1b', at(1, 2)),
      placed(base + 4, 'g1a', at(3, 3)),
      placed(base + 5, 'g3', at(3, 5)),
    ];
    for (let seed = 1; seed <= 5; seed++) {
      const events = eventsOf(battle(side(0), side(10), seed), db);
      expectUniqueOccupancy(events);
      const pos = new Map<number, Hex>();
      for (const e of events) {
        if (e.k === 'spawn') pos.set(e.id, e.hex);
        if (e.k === 'move') {
          const from = pos.get(e.id);
          expect(from).toBeDefined();
          expect(distance(from as Hex, e.to)).toBe(1);
          expect(e.ticks).toBe(MOVE_TICKS_PER_HEX);
          pos.set(e.id, e.to);
        }
      }
    }
  });

  it('(c) same input gives the same hash, also after a JSON round trip and with or without record', () => {
    const db = tinyDb();
    const input = battle(
      [placed(1, 'g1b', at(0, 2)), placed(2, 'g1a', at(3, 4)), placed(3, 'g2', at(1, 3), 2, ['a'])],
      [placed(4, 'g2', at(0, 3)), placed(5, 'g3', at(2, 1)), placed(6, 'g1b', at(0, 5), 1, ['ab'])],
      12345,
    );
    const h1 = simulateBattle(input, db).hash;
    const h2 = simulateBattle(input, db).hash;
    const h3 = simulateBattle(JSON.parse(JSON.stringify(input)) as BattleInput, db).hash;
    const rec = simulateBattle(input, db, { record: true });
    expect(h2).toBe(h1);
    expect(h3).toBe(h1);
    expect(rec.hash).toBe(h1);
    expect(simulateBattle(input, db).events).toBeUndefined();
    // The hash streams every emitted event in order.
    const f = new Fnv32();
    for (const e of rec.events ?? []) feedJson(f, e);
    expect(f.hex()).toBe(h1);
    // A different seed changes the run.
    expect(simulateBattle({ ...input, seed: 54321 }, db).hash).not.toBe(h1);
  });

  it('(d) mirrored 1v1 over seeds 1..50: each side wins at least once', () => {
    const db = tinyDb();
    let wins0 = 0;
    let wins1 = 0;
    for (let seed = 1; seed <= 50; seed++) {
      const r = simulateBattle(battle([placed(1, 'g1b', at(0, 3))], [placed(2, 'g1b', at(0, 3))], seed), db);
      if (r.outcome === 'side0') wins0++;
      if (r.outcome === 'side1') wins1++;
    }
    expect(wins0).toBeGreaterThanOrEqual(1);
    expect(wins1).toBeGreaterThanOrEqual(1);
  });

  it('(e) tanky units draw at tick 900, and overtime hits are amplified', () => {
    const db = dbWith((input) => {
      addUnit(input, 'tank', 'g1b', { hp: 200000, critBp: 0, maxMana: 0 });
    });
    const r = simulateBattle(battle([placed(1, 'tank', at(0, 3))], [placed(2, 'tank', at(0, 3))]), db, {
      record: true,
    });
    expect(r.outcome).toBe('draw');
    expect(r.ticks).toBe(END_TICK);
    const dmg = (r.events ?? []).filter((e) => e.k === 'damage');
    const before = dmg.find((e) => e.t < BATTLE_TICKS);
    const after = dmg.find((e) => e.t >= BATTLE_TICKS + TICKS_PER_SECOND);
    expect(before).toBeDefined();
    expect(after).toBeDefined();
    expect((after?.amount ?? 0) > (before?.amount ?? 0)).toBe(true);
    // Exact rule: amount = base × (BP + amp × whole seconds into overtime) / BP.
    const base = before?.amount ?? 0;
    for (const e of dmg) {
      const secs = e.t < BATTLE_TICKS ? 0 : Math.floor((e.t - BATTLE_TICKS) / TICKS_PER_SECOND);
      expect(e.amount).toBe(mulBp(base, 10000 + OVERTIME_AMP_BP_PER_SECOND * secs));
    }
    const end = r.events?.at(-1);
    expect(end).toEqual({ k: 'end', t: END_TICK, outcome: 'draw' });
  });

  it('(f) survivors list living units only, in id order', () => {
    const db = dbWith((input) => {
      addUnit(input, 'boss', 'g1b', { hp: 2500, ad: 100 });
    });
    const input = battle(
      [placed(1, 'g1b', at(0, 2)), placed(2, 'g1b', at(0, 3)), placed(3, 'g1a', at(3, 3)), placed(4, 'g3', at(3, 4))],
      [placed(9, 'boss', at(0, 3))],
      7,
    );
    const { result, units } = simulateBattleDebug(input, db);
    expect(result.outcome).toBe('side0');
    const dead = new Set((result.events ?? []).filter((e) => e.k === 'death').map((e) => units[e.id]?.iid));
    expect(dead.has(9)).toBe(true);
    // At least one side-0 unit died, so the filter is exercised.
    expect([1, 2, 3, 4].some((iid) => dead.has(iid))).toBe(true);
    expect(result.survivors[1]).toEqual([]);
    const expected = units
      .filter((u) => u.side === 0 && u.alive)
      .map((u) => ({ iid: u.iid, unitId: u.unitId, star: u.star, summoned: u.summoned }));
    expect(result.survivors[0]).toEqual(expected);
    for (const s of result.survivors[0]) expect(dead.has(s.iid)).toBe(false);
  });

  it('(g) every number in every BattleUnit is an integer after a battle', () => {
    const db = tinyDb();
    const input = battle(
      [placed(1, 'g1b', at(0, 2), 2, ['a', 'b']), placed(2, 'g1a', at(3, 4), 3), placed(3, 'g2', at(1, 3))],
      [placed(4, 'g2', at(0, 3), 1, ['ab']), placed(5, 'g3', at(2, 1)), placed(6, 'g1b', at(0, 5), 2)],
      99,
    );
    const { units } = simulateBattleDebug(input, db);
    const nums: [string, number][] = [];
    collectNumbers(units, 'units', nums);
    expect(nums.length).toBeGreaterThan(0);
    for (const [path, n] of nums) expect(Number.isInteger(n), path).toBe(true);
    // Plain JSON: a round trip changes nothing.
    expect(JSON.parse(JSON.stringify(units))).toStrictEqual(units);
  });
});

describe('battle core: ids, traits and hooks', () => {
  it('does not mutate its input or the db', () => {
    const db = tinyDb();
    const input = battle(
      [placed(1, 'g1b', at(0, 2), 2, ['a']), placed(2, 'g1a', at(3, 4))],
      [placed(3, 'g2', at(0, 3), 1, ['ab']), placed(4, 'g3', at(2, 1))],
    );
    const before = JSON.stringify(input);
    const dbBefore = JSON.stringify(db);
    simulateBattle(input, db);
    expect(JSON.stringify(input)).toBe(before);
    expect(JSON.stringify(db)).toBe(dbBefore);
  });

  it('rejects unknown units, off-board or doubled local hexes and bad stars', () => {
    const db = tinyDb();
    expect(() => simulateBattle(battle([placed(1, 'nope', at(0, 0))], []), db)).toThrow(/nope/);
    expect(() => simulateBattle(battle([placed(1, 'g1b', at(4, 0))], []), db)).toThrow(/off the board/);
    expect(() => simulateBattle(battle([], [placed(1, 'g1b', at(0, 7))]), db)).toThrow(/off the board/);
    expect(() => simulateBattle(battle([placed(1, 'g1b', at(0, 0)), placed(2, 'g1a', at(0, 0))], []), db)).toThrow(
      /two units/,
    );
    const bad = { iid: 1, unitId: 'g1b', star: 4, items: [], local: at(0, 0) } as unknown as PlacedUnit;
    expect(() => simulateBattle(battle([bad], []), db)).toThrow(/star 4/);
  });

  it('assigns ids by local (row, col): side 0 first, side 1 continues; spawns come first at tick 0', () => {
    const db = tinyDb();
    const input = battle(
      [placed(10, 'g1b', at(1, 0)), placed(11, 'g1a', at(0, 5)), placed(12, 'g2', at(0, 1))],
      [placed(20, 'g3', at(2, 2)), placed(21, 'g1b', at(0, 6))],
    );
    const events = eventsOf(input, db);
    const spawns = events.slice(0, 5);
    expect(spawns.map((e) => e.k)).toEqual(['spawn', 'spawn', 'spawn', 'spawn', 'spawn']);
    expect(spawns.map((e) => (e.k === 'spawn' ? [e.t, e.id, e.iid, e.side] : null))).toEqual([
      [0, 0, 12, 0],
      [0, 1, 11, 0],
      [0, 2, 10, 0],
      [0, 3, 21, 1],
      [0, 4, 20, 1],
    ]);
    // Side 1 is mirrored: local (0, 6) -> battle (3, 0).
    expect(spawns[3]).toMatchObject({ hex: { row: 3, col: 0 }, summoned: false });
  });

  it('counts distinct unitIds of non-summoned units per side; lists every reached trait', () => {
    const db = dbWith((input) => {
      addProbeTrait(input, 'lazy', false);
      addUnit(input, 'lazy-unit', 'g1b', {}, ['lazy']);
    });
    // Side 0: fac via g1b + g2 (2 distinct), job via g2 only (1). Duplicate g1b adds nothing.
    // Side 1: fac via g1b only (twice: still 1 distinct), lazy (unimplemented) reached.
    const input = battle(
      [placed(1, 'g1b', at(0, 0)), placed(2, 'g1b', at(0, 1)), placed(3, 'g2', at(0, 2))],
      [placed(4, 'g1b', at(0, 0)), placed(5, 'g1b', at(0, 1)), placed(6, 'lazy-unit', at(0, 2))],
    );
    const r = simulateBattle(input, db);
    expect(r.activeTraits).toEqual([{ fac: 0 }, { lazy: 0 }]);
  });

  it('throws when an implemented trait or an item effect in the battle has no registered hook (I2)', () => {
    const db = dbWith((input) => {
      addProbeTrait(input, 'orphan');
      addUnit(input, 'ou', 'g1b', {}, ['orphan']);
      input.items.push({ id: 'ghostly', name: 'ghostly', kind: 'component', stats: {}, effect: 'noSuchEffect', text: 'test' });
    });
    expect(() => simulateBattle(battle([placed(1, 'ou', at(0, 0))], [placed(2, 'g1b', at(0, 0))]), db)).toThrow(
      /trait "orphan".*no hook/,
    );
    expect(() =>
      simulateBattle(battle([placed(1, 'g1b', at(0, 0), 1, ['ghostly'])], [placed(2, 'g1b', at(0, 0))]), db),
    ).toThrow(/item "ghostly".*no hook/);
  });

  it('builds hooks: side 0 traits sorted, side 1 traits sorted, then items by unit id and slot', () => {
    const calls: string[] = [];
    const db = dbWith((input) => {
      addProbeTrait(input, 'zeta');
      addProbeTrait(input, 'alpha');
      addProbeTrait(input, 'off', false);
      addUnit(input, 'pz', 'g1b', {}, ['zeta', 'alpha', 'off']);
      input.items.push({ id: 'trinket', name: 'trinket', kind: 'component', stats: {}, effect: 'probeItem', text: 't' });
    });
    traitHooks.zeta = (level, side) => ({ battleStart: () => void calls.push(`zeta:${side}:${level}`) });
    traitHooks.alpha = (level, side) => ({ battleStart: () => void calls.push(`alpha:${side}:${level}`) });
    traitHooks.off = () => ({ battleStart: () => void calls.push('off') });
    itemHooks.probeItem = (holder) => ({ battleStart: () => void calls.push(`item:${holder.id}`) });
    const input = battle(
      [placed(1, 'pz', at(0, 0), 1, ['trinket', 'a', 'trinket'])],
      [placed(2, 'pz', at(0, 0)), placed(3, 'g1b', at(0, 1), 1, ['trinket'])],
    );
    simulateBattle(input, db);
    expect(calls).toEqual(['alpha:0:0', 'zeta:0:0', 'alpha:1:0', 'zeta:1:0', 'item:0', 'item:0', 'item:2']);
  });

  it('calls tick hooks every tick in list order, after scheduled callbacks', () => {
    const db = dbWith((input) => {
      addProbeTrait(input, 'probe');
      addUnit(input, 'pu', 'g1b', {}, ['probe']);
    });
    const log: string[] = [];
    traitHooks.probe = (_level, side) => ({
      battleStart: (ctx) => {
        if (side === 0) {
          ctx.schedule(2, () => void log.push(`cb-a@${ctx.t}`));
          ctx.schedule(2, () => void log.push(`cb-b@${ctx.t}`));
          ctx.schedule(1, () => void log.push(`cb-c@${ctx.t}`));
        }
      },
      tick: (ctx) => {
        if (ctx.t <= 2) log.push(`tick${side}@${ctx.t}`);
      },
    });
    simulateBattle(battle([placed(1, 'pu', at(0, 0))], [placed(2, 'pu', at(0, 6))]), db);
    expect(log).toEqual([
      'tick0@0',
      'tick1@0',
      'cb-c@1',
      'tick0@1',
      'tick1@1',
      'cb-a@2',
      'cb-b@2',
      'tick0@2',
      'tick1@2',
    ]);
  });

  it('queueReaction: FIFO after every afterBasicHit hook of the outermost hit; at once outside a hit (R21a)', () => {
    const db = dbWith((input) => {
      addProbeTrait(input, 'alpha');
      addProbeTrait(input, 'beta');
      addUnit(input, 'shooter', 'g1a', { ad: 0, range: 10, asMilli: 1, maxMana: 0, critBp: 0 }, ['alpha']);
      addUnit(input, 'brute', 'g1b', { ad: 0, range: 1, asMilli: 1, maxMana: 0, critBp: 0 }, ['beta']);
    });
    const log: string[] = [];
    const name = (atk: AttackInfo): string => `${atk.attacker.id}>${atk.target.id}${atk.isCounter ? ' counter' : ''}`;
    traitHooks.alpha = () => ({
      tick: (ctx) => {
        if (ctx.t !== 1) return;
        ctx.queueReaction('target', () => void log.push('outside'));
        log.push('after outside');
      },
      afterBasicHit: (ctx, atk) => {
        log.push(`alpha ${name(atk)}`);
        if (atk.isCounter || atk.attacker.id !== 0) return;
        ctx.queueReaction('target', () => {
          log.push('r1');
          ctx.queueReaction('target', () => void log.push('r3'));
          ctx.basicHit(atk.target, atk.attacker, true); // nested: must not drain early
          log.push('r1 end');
        });
        ctx.queueReaction('target', () => void log.push('r2'));
      },
    });
    traitHooks.beta = () => ({
      afterBasicHit: (ctx, atk) => {
        log.push(`beta ${name(atk)}`);
        if (atk.isCounter) ctx.queueReaction('target', () => void log.push('r4'));
      },
    });
    // The shooter (id 0, ranged) hits the adjacent brute (id 1) at t=2; the brute's melee hit lands at t=4.
    simulateBattle(battle([placed(1, 'shooter', at(0, 3))], [placed(2, 'brute', at(0, 3))]), db);
    expect(log).toEqual([
      'outside',
      'after outside',
      'alpha 0>1',
      'beta 0>1',
      'r1',
      'alpha 1>0 counter',
      'beta 1>0 counter',
      'r1 end',
      'r2',
      'r3',
      'r4',
      'alpha 1>0',
      'beta 1>0',
    ]);
  });

  it("queueReaction roles: a hit's 'target' reactions run before its 'attacker' ones, FIFO within a role (R25)", () => {
    const db = dbWith((input) => {
      addProbeTrait(input, 'alpha');
      addProbeTrait(input, 'beta');
      addUnit(input, 'shooter', 'g1a', { ad: 0, range: 10, asMilli: 1, maxMana: 0, critBp: 0 }, ['alpha']);
      addUnit(input, 'brute', 'g1b', { ad: 0, range: 1, asMilli: 1, maxMana: 0, critBp: 0 }, ['beta']);
    });
    const log: string[] = [];
    traitHooks.alpha = () => ({
      afterBasicHit: (ctx, atk) => {
        if (atk.isCounter || atk.attacker.id !== 0) return;
        ctx.queueReaction('attacker', () => void log.push('a1'));
        ctx.queueReaction('target', () => {
          log.push('t1');
          ctx.basicHit(atk.target, atk.attacker, true); // nested: its own group is appended after a2
        });
        ctx.queueReaction('attacker', () => void log.push('a2'));
      },
    });
    traitHooks.beta = () => ({
      afterBasicHit: (ctx, atk) => {
        if (atk.isCounter) {
          ctx.queueReaction('attacker', () => void log.push('nested a'));
          ctx.queueReaction('target', () => void log.push('nested t'));
        } else if (atk.attacker.id === 0) {
          ctx.queueReaction('target', () => void log.push('t2'));
        }
      },
    });
    // The shooter (id 0, ranged) hits the adjacent brute (id 1) at t=2; the brute's melee hit at t=4 queues nothing.
    simulateBattle(battle([placed(1, 'shooter', at(0, 3))], [placed(2, 'brute', at(0, 3))]), db);
    expect(log).toEqual(['t1', 't2', 'a1', 'a2', 'nested t', 'nested a']);
  });
});

describe('battle core: attacks and damage', () => {
  it('an attack gives +10 mana at its start; a melee hit lands at t + 4', () => {
    const db = tinyDb();
    const events = eventsOf(battle([placed(1, 'g1b', at(0, 3))], [placed(2, 'g1b', at(0, 3))]), db);
    const atk = events.find((e) => e.k === 'attack' && e.id === 0);
    expect(atk).toMatchObject({ t: 0, target: 1, hitAt: MELEE_WINDUP_TICKS });
    const i = events.indexOf(atk as BattleEvent);
    expect(events.slice(0, i).find((e) => e.k === 'mana' && e.id === 0)).toEqual({
      k: 'mana',
      t: 0,
      id: 0,
      value: MANA_PER_ATTACK,
    });
    const hit = events.find((e) => e.k === 'damage' && e.src === 0);
    expect(hit?.t).toBe(MELEE_WINDUP_TICKS);
  });

  it('a ranged hit lands at t + 2 x distance', () => {
    const db = tinyDb();
    // g1a has range 3. Side 0 local (0,3) -> battle (4,3); side 1 local (1,3) -> battle (2,3): distance 2.
    // Both are g1a, already in range, so neither moves at t=0 whichever side the coin lets act first (R11).
    const events = eventsOf(battle([placed(1, 'g1a', at(0, 3))], [placed(2, 'g1a', at(1, 3))]), db);
    const atk = events.find((e) => e.k === 'attack' && e.id === 0);
    expect(atk?.k).toBe('attack');
    if (atk?.k !== 'attack') return;
    const pos = new Map<number, Hex>();
    for (const e of events) {
      if (e === atk) break;
      if (e.k === 'spawn') pos.set(e.id, e.hex);
      if (e.k === 'move' || e.k === 'leap') pos.set(e.id, e.to);
    }
    const d = distance(pos.get(0) as Hex, pos.get(1) as Hex);
    expect(d).toBeGreaterThan(1);
    expect(atk.hitAt).toBe(atk.t + PROJECTILE_TICKS_PER_HEX * d);
    const hit = events.find((e) => e.k === 'damage' && e.src === 0);
    expect(hit?.t).toBe(atk.hitAt);
  });

  it('a hit on a target that died before it lands fizzles', () => {
    const db = dbWith((input) => {
      // Range 10: the glass never moves, so the distances hold whichever side acts first at t=0 (R11).
      addUnit(input, 'glass', 'g1b', { hp: 1, ad: 0, range: 10 });
      addUnit(input, 'wall', 'g1b', { hp: 100000, ad: 0 });
    });
    // Two archers at distance 2 and 3 from the glass target: hits land at t=4 and t=6.
    // Side 0 local (1,3) -> (5,3); local (2,3) -> (6,3). Side 1 local (0,3) -> (3,3).
    // A far wall keeps the battle going past t=6.
    const input = battle(
      [placed(1, 'g1a', at(1, 3)), placed(2, 'g1a', at(2, 3))],
      [placed(3, 'glass', at(0, 3)), placed(4, 'wall', at(3, 6))],
    );
    const events = eventsOf(input, db);
    const attacks = events.filter((e) => e.k === 'attack' && e.target === 2);
    expect(attacks.map((e) => (e.k === 'attack' ? [e.t, e.hitAt] : null))).toEqual([
      [0, 4],
      [0, 6],
    ]);
    const hits = events.filter((e) => e.k === 'damage' && e.id === 2);
    expect(hits).toHaveLength(1);
    expect(hits[0]?.t).toBe(4);
    expect(events.find((e) => e.k === 'death')).toEqual({ k: 'death', t: 4, id: 2, killer: 0 });
  });

  it('a melee hit is cancelled when the attacker dies during the windup', () => {
    const db = dbWith((input) => {
      addProbeTrait(input, 'probe');
      addUnit(input, 'pu', 'g1b', { hp: 1 }, ['probe']);
    });
    traitHooks.probe = (_level, side) => ({
      tick: (ctx) => {
        const victim = ctx.units[0];
        const src = ctx.units[1];
        if (side === 0 && ctx.t === 2 && victim && src) ctx.dealDamage(src, victim, 1000, 'true');
      },
    });
    const events = eventsOf(battle([placed(1, 'pu', at(0, 3))], [placed(2, 'g1b', at(0, 3))]), db);
    expect(events.find((e) => e.k === 'attack' && e.id === 0)).toMatchObject({ t: 0, hitAt: 4 });
    expect(events.find((e) => e.k === 'death')).toEqual({ k: 'death', t: 2, id: 0, killer: 1 });
    expect(events.filter((e) => e.k === 'damage' && e.src === 0)).toEqual([]);
  });

  it('a melee hit is cancelled when the attacker is stunned during the windup; a projectile in flight still lands', () => {
    const db = dbWith((input) => {
      addProbeTrait(input, 'probe');
      addUnit(input, 'brawl', 'g1b', { range: 1, maxMana: 0, critBp: 0 }, ['probe']);
      addUnit(input, 'archer', 'g1b', { range: 3, maxMana: 0, critBp: 0 }, ['probe']);
    });
    // Unit 0 is stunned at t=1: its melee hit would land at t=4, its projectile at t=2.
    traitHooks.probe = (_level, side) => ({
      tick: (ctx) => {
        const u = ctx.units[0];
        if (side === 0 && ctx.t === 1 && u) ctx.applyStun(u, 30, 'stun');
      },
    });
    const dealt = (shooter: string) =>
      eventsOf(battle([placed(1, shooter, at(0, 3))], [placed(2, 'g1b', at(0, 3))]), db)
        .filter((e) => e.k === 'damage' && e.src === 0)
        .map((e) => (e.k === 'damage' ? e.t : -1));
    // The stun lasts until t=31: the swing at t=4 is cancelled, the next one (started at 31) lands at 35.
    expect(dealt('brawl')[0]).toBe(35);
    expect(dealt('archer')[0]).toBe(2);
  });

  it('units that kill each other in the same tick both die: a draw with both killers recorded', () => {
    const db = dbWith((input) => {
      addUnit(input, 'twin', 'g1b', { critBp: 0, maxMana: 0 });
    });
    const r = simulateBattle(battle([placed(1, 'twin', at(0, 3))], [placed(2, 'twin', at(0, 3))]), db, {
      record: true,
    });
    expect(r.outcome).toBe('draw');
    const deaths = (r.events ?? []).filter((e) => e.k === 'death');
    expect(deaths).toEqual([
      { k: 'death', t: r.ticks, id: 0, killer: 1 },
      { k: 'death', t: r.ticks, id: 1, killer: 0 },
    ]);
    expect(r.survivors).toEqual([[], []]);
  });

  it('damage: mitigation by type, mana from damage taken, killer = first lethal hit', () => {
    const db = dbWith((input) => {
      addProbeTrait(input, 'probe');
      addUnit(input, 'pu', 'g1b', { armor: 50, mr: 25, maxMana: 100 }, ['probe']);
    });
    const seen: number[] = [];
    traitHooks.probe = (_level, side) => ({
      battleStart: (ctx) => {
        const a = ctx.units[0];
        const b = ctx.units[1];
        if (side !== 0 || !a || !b) return;
        seen.push(ctx.dealDamage(a, b, 300, 'physical')); // 300*100/150 = 200
        seen.push(b.mana); // min(10, 200*500/10000 = 10) = 10
        seen.push(ctx.dealDamage(a, b, 100, 'magic')); // 100*100/125 = 80
        seen.push(b.mana); // +4
        seen.push(ctx.dealDamage(a, b, 77, 'true'));
        seen.push(b.hp);
        // No overkill (R10): the lethal hit counts only the 243 hp left; a hit on a dying unit counts 0.
        seen.push(ctx.dealDamage(a, b, 1000, 'true'));
        seen.push(ctx.dealDamage(b, b, 1000, 'true'));
        // hp arithmetic is unchanged: both hits still come off hp.
        seen.push(b.hp, b.killerId ?? -1, b.alive ? 1 : 0);
      },
    });
    const r = simulateBattle(battle([placed(1, 'pu', at(0, 0))], [placed(2, 'pu', at(0, 0))]), db, { record: true });
    const left = 600 - 200 - 80 - 77;
    expect(seen).toEqual([200, 10, 80, 14, 77, left, left, 0, left - 2000, 0, 1]);
    expect((r.events ?? []).find((e) => e.k === 'death')).toEqual({ k: 'death', t: 0, id: 1, killer: 0 });
    expect(r.outcome).toBe('side0');
  });

  it('no overkill (R10): dealt = absorbed + hp actually removed, for the return, event, mana and hooks', () => {
    const db = dbWith((input) => {
      addProbeTrait(input, 'probe');
      addUnit(input, 'pu', 'g1b', { armor: 0, critBp: 0, maxMana: 100 }, ['probe']);
    });
    const seen: unknown[] = [];
    let probing = false;
    traitHooks.probe = (_level, side) =>
      side !== 0
        ? {}
        : {
            battleStart: (ctx) => {
              const [a, b, c] = ctx.units;
              if (!a || !b || !c) return;
              probing = true;
              b.hp = 100;
              ctx.addShield(b, 30, 100);
              // 1000 true damage: the shield absorbs 30, then only 100 hp are left to take.
              seen.push(['dealDamage', ctx.dealDamage(a, b, 1000, 'true'), b.hp, b.mana]);
              c.hp = 20;
              // A basic hit of 50 (ad 50, armor 0, no crit) on 20 hp counts 20.
              seen.push(['basicHit', ctx.basicHit(a, c, false), c.hp, c.mana]);
              probing = false;
            },
            afterDamage: (_ctx, target, _src, dealt) => {
              if (probing) seen.push(['afterDamage', target.id, dealt]);
            },
            afterBasicHit: (_ctx, atk, dealt) => {
              if (probing) seen.push(['afterBasicHit', atk.target.id, dealt]);
            },
          };
    const r = simulateBattle(
      battle([placed(1, 'pu', at(0, 3))], [placed(2, 'pu', at(0, 3)), placed(3, 'pu', at(0, 5))]),
      db,
      { record: true },
    );
    // Mana from damage: floor(130 x 500 / 10000) = 6 and floor(20 x 500 / 10000) = 1 (not the capped 10 / 2).
    expect(seen).toEqual([
      ['afterDamage', 1, 130],
      ['dealDamage', 130, 100 - 1000 + 30, 6],
      ['afterDamage', 2, 20],
      ['afterBasicHit', 2, 20],
      ['basicHit', 20, 20 - 50, 1],
    ]);
    const damage = (r.events ?? []).filter((e) => e.k === 'damage');
    expect(damage.slice(0, 2)).toEqual([
      { k: 'damage', t: 0, id: 1, src: 0, amount: 130, dmg: 'true', crit: false, absorbed: 30 },
      { k: 'damage', t: 0, id: 2, src: 0, amount: 20, dmg: 'physical', crit: false, absorbed: 0 },
    ]);
    expect(r.outcome).toBe('side0');
  });

  it('shields absorb before hp, soonest expiry first, and expired shields are dropped', () => {
    const db = dbWith((input) => {
      addProbeTrait(input, 'probe');
      addUnit(input, 'pu', 'g1b', { maxMana: 0 }, ['probe']);
    });
    const snaps: unknown[] = [];
    traitHooks.probe = (_level, side) => ({
      battleStart: (ctx) => {
        const a = ctx.units[0];
        const b = ctx.units[1];
        if (side !== 0 || !a || !b) return;
        ctx.addShield(b, 50, 100); // until 100
        ctx.addShield(b, 30, 20); // until 20: absorbs first
        ctx.addShield(b, 10, 0); // until 0: already expired
        const dealt = ctx.dealDamage(a, b, 40, 'true');
        snaps.push(dealt, b.hp, structuredClone(b.shields));
      },
    });
    const r = simulateBattle(battle([placed(1, 'pu', at(0, 0))], [placed(2, 'pu', at(0, 6))]), db, { record: true });
    expect(snaps).toEqual([40, 600, [{ amount: 40, until: 100 }]]);
    const events = r.events ?? [];
    expect(events.filter((e) => e.k === 'shield').map((e) => (e.k === 'shield' ? e.until : -1))).toEqual([100, 20, 0]);
    expect(events.find((e) => e.k === 'damage')).toEqual({
      k: 'damage',
      t: 0,
      id: 1,
      src: 0,
      amount: 40,
      dmg: 'true',
      crit: false,
      absorbed: 40,
    });
  });

  it('a stun stops actions and never shortens a longer stun; heal is capped at maxHp', () => {
    const db = dbWith((input) => {
      addProbeTrait(input, 'probe');
      addUnit(input, 'pu', 'g1b', {}, ['probe']);
    });
    const seen: unknown[] = [];
    traitHooks.probe = (_level, side) => ({
      battleStart: (ctx) => {
        const a = ctx.units[0];
        const b = ctx.units[1];
        if (side !== 0 || !a || !b) return;
        ctx.applyStun(a, 40, 'stun');
        ctx.applyStun(a, 10, 'stun');
        seen.push(a.statuses.stunUntil);
        ctx.dealDamage(b, a, 100, 'true');
        seen.push(ctx.heal(b, a, 30), ctx.heal(b, a, 1000), a.hp);
      },
    });
    const events = eventsOf(battle([placed(1, 'pu', at(0, 3))], [placed(2, 'g1b', at(0, 3))]), db);
    expect(seen).toEqual([40, 30, 70, 600]);
    const firstAction = events.find((e) => (e.k === 'attack' || e.k === 'move') && e.id === 0);
    expect(firstAction?.t).toBe(40);
  });
});

describe('battle core: movement, summons, mana and overtime', () => {
  it('nearestEmptyHex returns the origin when free, else BFS in neighbour order', () => {
    const db = dbWith((input) => {
      addProbeTrait(input, 'probe');
      addUnit(input, 'pu', 'g1b', {}, ['probe']);
    });
    const seen: (Hex | null)[] = [];
    traitHooks.probe = (_level, side) => ({
      battleStart: (ctx) => {
        if (side !== 0) return;
        seen.push(ctx.nearestEmptyHex(at(5, 3))); // free
        seen.push(ctx.nearestEmptyHex(at(4, 3))); // occupied by unit 0 -> E neighbour (4,4)
        seen.push(ctx.nearestEmptyHex(at(4, 6))); // (4,6) occupied -> E out of bounds, W (4,5) occupied -> NE (3,6)
      },
    });
    simulateBattle(battle([placed(1, 'pu', at(0, 3)), placed(2, 'g1b', at(0, 5)), placed(3, 'g1b', at(0, 6))], []), db);
    expect(seen).toEqual([at(5, 3), at(4, 4), at(3, 6)]);
  });

  it('summon: next id, star-1 stats scaled by powerBp, nearest empty hex, acts from the next tick', () => {
    const db = dbWith((input) => {
      addProbeTrait(input, 'probe');
      addUnit(input, 'pu', 'g1a', { range: 8 }, ['probe']);
      addUnit(input, 'minion', 'g1b', { hp: 400, ad: 40 });
      const m = input.units.at(-1);
      if (m) m.kind = 'summon';
    });
    const made: (BattleUnit | null)[] = [];
    traitHooks.probe = (_level, side) => ({
      tick: (ctx: BattleCtx) => {
        if (side === 0 && ctx.t === 3) made.push(ctx.summon(0, 'minion', at(4, 3), 15000));
      },
    });
    const { result, units } = simulateBattleDebug(
      battle([placed(1, 'pu', at(0, 3))], [placed(2, 'g1b', at(3, 0)), placed(3, 'g1b', at(3, 6))]),
      db,
    );
    const m = units[3];
    expect(made[0]).toBe(m);
    expect(m).toMatchObject({ id: 3, iid: null, unitId: 'minion', side: 0, star: 1, summoned: true, maxHp: 600 });
    expect(m?.stats.ad).toBe(60);
    const events = result.events ?? [];
    const spawn = events.find((e) => e.k === 'spawn' && e.id === 3);
    // (4,3) is taken by unit 0, so the E neighbour (4,4).
    expect(spawn).toEqual({ k: 'spawn', t: 3, id: 3, iid: null, unitId: 'minion', side: 0, hex: at(4, 4), summoned: true });
    const firstAct = events.find((e) => (e.k === 'move' || e.k === 'attack') && e.id === 3);
    expect(firstAct?.t).toBe(4);
    // Summons never count for traits or survivors' iids.
    expect(result.activeTraits[0]).toEqual({ probe: 0 });
  });

  it('movement BFS: one step along a shortest path, mirror-symmetric between the sides', () => {
    const db = tinyDb();
    const def = db.units.g1b as UnitDef;
    const mk = (id: number, side: 0 | 1, hex: Hex): BattleUnit =>
      makeUnit(id, id, 'g1b', side, 1, deriveStats(def, 1, [], db), hex, false);
    const mirror = (h: Hex): Hex => ({ row: ROWS - 1 - h.row, col: COLS - 1 - h.col });
    const all: Hex[] = [];
    for (let row = 0; row < ROWS; row++) for (let col = 0; col < COLS; col++) all.push(at(row, col));
    const blockers = [at(3, 3), at(4, 3), at(4, 4), at(2, 1)];
    let checked = 0;
    for (const s of all) {
      for (const g of all) {
        if (hexKey(s) === hexKey(g)) continue;
        const free = (h: Hex) => hexKey(h) !== hexKey(s) && hexKey(h) !== hexKey(g);
        const walls = blockers.filter(free);
        const a = [mk(0, 0, s), mk(1, 1, g), ...walls.map((w, i) => mk(2 + i, 0, w))];
        const b = [mk(0, 1, mirror(s)), mk(1, 0, mirror(g)), ...walls.map((w, i) => mk(2 + i, 1, mirror(w)))];
        const step0 = stepTowardRange(a, a[0] as BattleUnit, a[1] as BattleUnit, 1);
        const step1 = stepTowardRange(b, b[0] as BattleUnit, b[1] as BattleUnit, 1);
        expect(step1).toEqual(step0 === null ? null : mirror(step0));
        if (step0 !== null) {
          expect(distance(s, step0)).toBe(1);
          expect(walls.some((w) => hexKey(w) === hexKey(step0))).toBe(false);
        }
        // Without blockers the step always closes the distance by one.
        const open = stepTowardRange([a[0] as BattleUnit, a[1] as BattleUnit], a[0] as BattleUnit, a[1] as BattleUnit, 1);
        if (distance(s, g) > 1) expect(distance(open as Hex, g)).toBe(distance(s, g) - 1);
        else expect(open).toBeNull();
        checked++;
      }
    }
    expect(checked).toBe(all.length * (all.length - 1));
  });

  it('a unit with no path waits 5 ticks', () => {
    const db = dbWith((input) => {
      addProbeTrait(input, 'probe');
      addUnit(input, 'pu', 'g1b', {}, ['probe']);
      addUnit(input, 'sniper', 'g1a', { range: 8, ad: 1 });
      addUnit(input, 'wall', 'g1b', { hp: 100000, ad: 1, armor: 1000 });
    });
    const busy: number[] = [];
    traitHooks.probe = () => ({
      tick: (ctx) => {
        const boxed = ctx.units.find((u) => u.unitId === 'pu');
        if (boxed && ctx.t <= 6) busy.push(boxed.busyUntil);
      },
    });
    // Side 0 corner (3,0) -> battle (7,0); its three neighbours hold snipers that never need to move.
    const input = battle(
      [placed(1, 'sniper', at(2, 0)), placed(2, 'sniper', at(2, 1)), placed(3, 'pu', at(3, 0)), placed(4, 'sniper', at(3, 1))],
      [placed(5, 'wall', at(0, 3))],
    );
    simulateBattle(input, db);
    // Tick hooks run before actions: tick 0 sees 0, ticks 1..5 see the first wait, tick 6 the second.
    const w = MOVE_BLOCKED_WAIT_TICKS;
    expect(busy).toEqual([0, w, w, w, w, w, 2 * w]);
  });

  it('casts when mana is full and resets mana; no mana gain while cast-locked', () => {
    const db = dbWith((input) => {
      addProbeTrait(input, 'probe');
      addUnit(input, 'pu', 'g1b', { maxMana: 20, startMana: 20, hp: 5000 }, ['probe']);
    });
    traitHooks.probe = (_level, side) => ({
      battleStart: (ctx) => {
        const b = ctx.units[1];
        if (side === 0 && b) b.castLockUntil = 30;
      },
    });
    const events = eventsOf(battle([placed(1, 'pu', at(0, 3))], [placed(2, 'pu', at(0, 3))]), db);
    const casts = events.filter((e) => e.k === 'cast');
    // The side that acts first in tick 0 is drawn per tick (R11), so compare the first two casts by id.
    // `skill` is the caster's unitId (R14), not the skill's display name ('g1b-skill').
    expect([...casts.slice(0, 2)].sort((x, y) => x.id - y.id)).toEqual([
      { k: 'cast', t: 0, id: 0, skill: 'pu' },
      { k: 'cast', t: 0, id: 1, skill: 'pu' },
    ]);
    const castIdx = events.findIndex((e) => e.k === 'cast' && e.id === 0);
    expect(events[castIdx + 1]).toEqual({ k: 'mana', t: 0, id: 0, value: 0 });
    // Unit 1 is cast-locked until 30: no mana events for it before then (after its cast reset).
    const lockedGains = events.filter((e) => e.k === 'mana' && e.id === 1 && e.t > 0 && e.t < 30);
    expect(lockedGains).toEqual([]);
    expect(events.some((e) => e.k === 'mana' && e.id === 0 && e.t > 0 && e.t < 30)).toBe(true);
  });

  it('the public index exports simulateBattle and the registries but not simulateBattleDebug', () => {
    expect(typeof api.simulateBattle).toBe('function');
    expect(api.traitHooks).toBe(traitHooks);
    expect(api.itemHooks).toBe(itemHooks);
    expect('simulateBattleDebug' in api).toBe(false);
  });
});

describe('battle core: fairness and settled state', () => {
  /** Wins per side over seeds 1..n for a mirrored board (both sides use the same local layout). */
  function mirrorSplit(db: ContentDb, layout: (iidBase: number) => PlacedUnit[], n: number): [number, number] {
    let wins0 = 0;
    let wins1 = 0;
    for (let seed = 1; seed <= n; seed++) {
      const r = simulateBattle(battle(layout(0), layout(100), seed), db);
      if (r.outcome === 'side0') wins0++;
      if (r.outcome === 'side1') wins1++;
    }
    return [wins0, wins1];
  }

  function expectFairSplit([wins0, wins1]: [number, number]): void {
    const decided = wins0 + wins1;
    const label = `side0 ${wins0} / side1 ${wins1}`;
    expect(decided, label).toBeGreaterThan(0);
    expect(wins0 / decided, label).toBeGreaterThanOrEqual(0.25);
    expect(wins1 / decided, label).toBeGreaterThanOrEqual(0.25);
  }

  it('R11: an even-distance mirrored 1v1 approach is not decided by processing order (seeds 1..200)', () => {
    // Crit-free, so whoever lands the first hit wins; local (0,6) puts the units 6 hexes apart. With a
    // fixed id order side 0 always stepped into range first and side 1, acting later that tick, hit first.
    const db = dbWith((input) => {
      addUnit(input, 'twin', 'g1b', { critBp: 0 });
    });
    expectFairSplit(mirrorSplit(db, (b) => [placed(b + 1, 'twin', at(0, 6))], 200));
  });

  it('R11: a mirrored 2v2 is not decided by processing order (seeds 1..400)', () => {
    const db = tinyDb();
    expectFairSplit(mirrorSplit(db, (b) => [placed(b + 1, 'g1b', at(0, 1)), placed(b + 2, 'g2', at(0, 4))], 400));
  });

  it('R12: deaths settle before the end check: a death explosion resolves in the same tick from phase 2 or 5', () => {
    const KILL_AT = 2;
    const BOMBER = 1;
    const db = dbWith((input) => {
      input.items.push({ id: 'bomb', name: 'bomb', kind: 'component', stats: {}, effect: 'bomb', text: 't' });
    });
    let mode: 'callback' | 'tickHook' = 'callback';
    // Temporary hook (the afterEach clears the registries). The bomber is killed at KILL_AT either by a
    // scheduled callback (phase 1, so it dies in phase 2) or by a tick hook (phase 3, so it dies in phase 5).
    // Any bomb holder's death deals lethal true damage to every living adjacent enemy.
    itemHooks.bomb = (holder) => ({
      battleStart: (ctx) => {
        if (mode === 'callback' && holder.iid === BOMBER) {
          ctx.schedule(KILL_AT, () => void ctx.dealDamage(holder, holder, 100000, 'true'));
        }
      },
      tick: (ctx) => {
        if (mode === 'tickHook' && holder.iid === BOMBER && ctx.t === KILL_AT) {
          ctx.dealDamage(holder, holder, 100000, 'true');
        }
      },
      onDeath: (ctx, dead) => {
        if (dead !== holder) return;
        for (const u of ctx.units) {
          if (u.alive && u.side !== holder.side && distance(u.hex, holder.hex) <= 1) {
            ctx.dealDamage(holder, u, 100000, 'true');
          }
        }
      },
    });
    // Bomber B: side 0 local (0,3) -> (4,3). Victim V (also a bomb): side 1 local (0,3) -> (3,3), next to B.
    // Bystander W: side 1 local (3,0) -> (0,6), far away. Optional ally A: side 0 local (0,4) -> (4,4),
    // next to V but not an enemy of B, so only V's explosion (a second death pass) kills it.
    for (const withAlly of [false, true]) {
      const side0 = [placed(BOMBER, 'g1b', at(0, 3), 1, ['bomb'])];
      if (withAlly) side0.push(placed(2, 'g1b', at(0, 4)));
      const side1 = [placed(11, 'g1b', at(0, 3), 1, ['bomb']), placed(12, 'g1b', at(3, 0))];
      const runs: { result: BattleResult; units: BattleUnit[] }[] = [];
      for (const m of ['callback', 'tickHook'] as const) {
        mode = m;
        runs.push(simulateBattleDebug(battle(side0, side1), db));
      }
      const label = withAlly ? 'with ally' : 'without ally';
      const summary = runs.map(({ result }) => ({
        outcome: result.outcome,
        ticks: result.ticks,
        survivors: result.survivors,
        deaths: (result.events ?? []).filter((e) => e.k === 'death'),
      }));
      expect(summary[1], label).toEqual(summary[0]);
      expect(summary[0]?.outcome, label).toBe('side1');
      expect(summary[0]?.ticks, label).toBe(KILL_AT);
      expect(summary[0]?.survivors, label).toEqual([[], [{ iid: 12, unitId: 'g1b', star: 1, summoned: false }]]);
      const units = runs[0]?.units ?? [];
      const idOf = (iid: number): number => units.findIndex((u) => u.iid === iid);
      expect(summary[0]?.deaths, label).toEqual([
        { k: 'death', t: KILL_AT, id: idOf(BOMBER), killer: idOf(BOMBER) },
        { k: 'death', t: KILL_AT, id: idOf(11), killer: idOf(BOMBER) },
        ...(withAlly ? [{ k: 'death', t: KILL_AT, id: idOf(2), killer: idOf(11) }] : []),
      ]);
      for (const { units: final } of runs) {
        for (const u of final) if (u.alive) expect(u.hp, `${label}: survivor ${u.id}`).toBeGreaterThan(0);
      }
    }
  });

  it('R13: nearestEmptyHex in side 1 frame mirrors side 0 for every origin, with mirrored blockers', () => {
    const db = tinyDb();
    const def = db.units.g1b as UnitDef;
    const mk = (id: number, side: 0 | 1, hex: Hex): BattleUnit =>
      makeUnit(id, id, 'g1b', side, 1, deriveStats(def, 1, [], db), hex, false);
    const mirror = (h: Hex): Hex => ({ row: ROWS - 1 - h.row, col: COLS - 1 - h.col });
    const blockers = [at(3, 3), at(4, 3), at(4, 4), at(4, 2), at(3, 2), at(2, 1), at(5, 5), at(0, 0), at(7, 6)];
    const a = blockers.map((h, i) => mk(i, 0, h));
    const b = blockers.map((h, i) => mk(i, 1, mirror(h)));
    let differs = 0;
    for (let row = 0; row < ROWS; row++) {
      for (let col = 0; col < COLS; col++) {
        const h0 = nearestEmptyHex(a, at(row, col), 0);
        const h1 = nearestEmptyHex(b, mirror(at(row, col)), 1);
        expect(h0).not.toBeNull();
        expect(h1).toEqual(mirror(h0 as Hex));
        if (hexKey(h1 as Hex) !== hexKey(nearestEmptyHex(b, mirror(at(row, col))) as Hex)) differs++;
      }
    }
    // The side-0 frame (the default) gives different answers for side 1 from some origins.
    expect(differs).toBeGreaterThan(0);
    // A full board but one hex still finds it, in either frame.
    const full: Hex[] = [];
    for (let row = 0; row < ROWS; row++) {
      for (let col = 0; col < COLS; col++) if (row !== 6 || col !== 1) full.push(at(row, col));
    }
    const crowd = full.map((h, i) => mk(i, 0, h));
    expect(nearestEmptyHex(crowd, at(0, 0), 0)).toEqual(at(6, 1));
    expect(nearestEmptyHex(crowd, at(0, 0), 1)).toEqual(at(6, 1));
  });

  it('R13: summons at mirrored origins with mirrored blockers land on mirrored hexes', () => {
    const db = dbWith((input) => {
      addProbeTrait(input, 'probe');
      addUnit(input, 'pu', 'g1b', {}, ['probe']);
      addUnit(input, 'minion', 'g1b', { hp: 400, ad: 40 });
      const m = input.units.at(-1);
      if (m) m.kind = 'summon';
    });
    // Each side summons at its own probe unit's (occupied) hex.
    traitHooks.probe = (_level, side) => ({
      battleStart: (ctx) => {
        const own = ctx.units.find((u) => u.side === side && u.unitId === 'pu');
        if (own) ctx.summon(side, 'minion', own.hex, 10000);
      },
    });
    // Same local layout on both sides: the probe unit at local (0,3), blockers on both sides of it.
    const layout = (b: number): PlacedUnit[] => [
      placed(b + 1, 'pu', at(0, 3)),
      placed(b + 2, 'g1b', at(0, 2)),
      placed(b + 3, 'g1b', at(0, 4)),
    ];
    const events = eventsOf(battle(layout(0), layout(10)), db);
    const spawns = events.filter((e) => e.k === 'spawn' && e.summoned);
    expect(spawns).toHaveLength(2);
    const [s0, s1] = spawns;
    if (s0?.k !== 'spawn' || s1?.k !== 'spawn') return;
    expect([s0.side, s1.side]).toEqual([0, 1]);
    // Side 0 from (4,3): E (4,4), W (4,2), NE (3,3) and NW (3,2) are taken, so SE (5,3).
    expect(s0.hex).toEqual(at(5, 3));
    expect(s1.hex).toEqual(at(ROWS - 1 - 5, COLS - 1 - 3));
    expect(toLocal(1, s1.hex)).toEqual(toLocal(0, s0.hex));
  });

  it('R14: the cast event carries the unitId, so renaming a skill leaves the hash unchanged', () => {
    const input = battle(
      [placed(1, 'g1b', at(0, 2)), placed(2, 'g1a', at(3, 4)), placed(3, 'g2', at(1, 3))],
      [placed(4, 'g2', at(0, 3)), placed(5, 'g3', at(2, 1)), placed(6, 'g1b', at(0, 5))],
      4242,
    );
    const r = simulateBattle(input, tinyDb(), { record: true });
    const unitIdOf = new Map<number, string>();
    for (const e of r.events ?? []) if (e.k === 'spawn') unitIdOf.set(e.id, e.unitId);
    const casts = (r.events ?? []).filter((e) => e.k === 'cast');
    expect(casts.length).toBeGreaterThan(0);
    for (const e of casts) expect(e.skill).toBe(unitIdOf.get(e.id));
    const renamed = dbWith((ci) => {
      for (const u of ci.units) u.skill = { ...u.skill, name: `renamed ${u.id}` };
    });
    expect(simulateBattle(input, renamed).hash).toBe(r.hash);
  });

  it('AttackInfo attacker and target are readonly for hooks', () => {
    // Type-level check (pnpm typecheck): the assignments below must be rejected.
    const swap = (atk: AttackInfo): void => {
      // @ts-expect-error attacker is readonly
      atk.attacker = atk.target;
      // @ts-expect-error target is readonly
      atk.target = atk.attacker;
    };
    expect(typeof swap).toBe('function');
  });
});
