import { afterEach, describe, expect, it } from 'vitest';
import { simulateBattle, simulateBattleDebug } from '../src/battle/sim';
import { traitHooks } from '../src/battle/traits';
import type { AttackInfo, BattleCtx, BattleEvent, BattleInput, BattleUnit, PlacedUnit } from '../src/battle/types';
import type { ContentDb, ContentInput, SkillDef, UnitDef } from '../src/content/types';
import { COLS, ROWS, SIDE_ROWS, distance, toLocal, type Hex } from '../src/core/hex';
import { mulBp } from '../src/core/math';
import { createRng, rngFrom } from '../src/core/rng';
import { BATTLE_TICKS, OVERTIME_TICKS } from '../src/rules';
import { addProbeTrait, addUnit, at, dbWith, expectUniqueOccupancy, placed } from './fixtures';

// These tests run with the real trait registry; the probe traits they register are removed after each test.
afterEach(() => {
  delete traitHooks.probe;
  delete traitHooks.aprobe;
});

type Stats = Partial<UnitDef['stats']>;
type Ev<K extends BattleEvent['k']> = Extract<BattleEvent, { k: K }>;
/** Stats overrides on a g1a clone, and the unit's traits. */
type UnitSpec = readonly [Stats, string[]?];

const END_TICK = BATTLE_TICKS + OVERTIME_TICKS;

/** Param names and values copied from packages/content/src/traits.ts (every trait: breakpoints [2, 4, 6]). */
const FACTION_PARAMS: Record<string, Record<string, number[]>> = {
  gearworks: { partsPerBattle: [1, 2, 3], partStepBp: [800, 1000, 1200] },
  elderwood: { spirits: [2, 3, 5], spiritPowerBp: [10000, 13000, 17000] },
  frostfang: { stacksToFreeze: [5, 4, 3], freezeTicks: [20, 30, 40], shatterBp: [1000, 1500, 2000] },
  backalley: { diceBp: [15000, 25000, 40000], lootBp: [2000, 3500, 5000] },
};
const JOB_PARAMS: Record<string, Record<string, number[]>> = {
  shieldbearer: { shield: [180, 320, 520], shieldTicks: [160, 160, 160] },
  duelist: { counterBp: [2000, 3500, 5000] },
};

const NO_SKILL: SkillDef = { name: 'none', target: 'self', effects: [], text: '' };

/** A summon def shaped like packages/content/src/summons.ts (plainStats defaults). */
function summonDef(id: string, s: Pick<UnitDef['stats'], 'hp' | 'ad' | 'armor' | 'mr' | 'asMilli' | 'range'>): UnitDef {
  return {
    id,
    name: id,
    cost: 1,
    traits: [],
    role: 'front',
    kind: 'summon',
    skill: NO_SKILL,
    stats: { ap: 100, maxMana: 0, startMana: 0, critBp: 2500, critDmgBp: 14000, ...s },
  };
}
const MASTERWORK = summonDef('masterwork', { hp: 700, ad: 45, armor: 30, mr: 30, asMilli: 600, range: 1 });
const TREE_SPIRIT = summonDef('tree-spirit', { hp: 500, ad: 40, armor: 25, mr: 25, asMilli: 650, range: 1 });

/**
 * Never moves (range 10 covers the board), attacks once at t=0 (interval 20000 ticks) for 0 damage,
 * never casts, and takes raw damage.
 */
const DUMMY: Stats = { hp: 100000, ad: 0, armor: 0, mr: 0, range: 10, asMilli: 1, maxMana: 0, critBp: 0 };

/**
 * tinyInput + the four stage-1 factions, shieldbearer and duelist (with `params` overrides), both summons, an
 * unused `probe` trait, `mod`, then the given units (g1a clones).
 */
function factionDb(
  units: Record<string, UnitSpec>,
  params: Record<string, Record<string, number[]>> = {},
  mod?: (input: ContentInput) => void,
): ContentDb {
  return dbWith((input) => {
    for (const [id, p] of Object.entries({ ...FACTION_PARAMS, ...JOB_PARAMS })) {
      input.traits.push({
        id,
        name: id,
        kind: Object.hasOwn(FACTION_PARAMS, id) ? 'faction' : 'job',
        breakpoints: [2, 4, 6],
        params: { ...p, ...params[id] },
        text: 'test',
        implemented: true,
      });
    }
    input.units.push(structuredClone(MASTERWORK), structuredClone(TREE_SPIRIT));
    addProbeTrait(input, 'probe');
    mod?.(input);
    for (const [id, [stats, traits = []]] of Object.entries(units)) addUnit(input, id, 'g1a', stats, traits);
  });
}

/** A `mod` that overrides a summon's stats. */
function summonStats(id: string, stats: Stats): (input: ContentInput) => void {
  return (input) => {
    const u = input.units.find((x) => x.id === id);
    if (u !== undefined) u.stats = { ...u.stats, ...stats };
  };
}

function fight(
  side0: PlacedUnit[],
  side1: PlacedUnit[],
  o: { seed?: number; stage?: number; gear?: [number, number] } = {},
): BattleInput {
  const gear = o.gear ?? [0, 0];
  return {
    seed: o.seed ?? 1,
    stage: o.stage ?? 2,
    sides: [
      { units: side0, gearParts: gear[0] },
      { units: side1, gearParts: gear[1] },
    ],
  };
}

function eventsOf(input: BattleInput, db: ContentDb): BattleEvent[] {
  return simulateBattle(input, db, { record: true }).events ?? [];
}

function only<K extends BattleEvent['k']>(events: readonly BattleEvent[], k: K): Ev<K>[] {
  return events.filter((e): e is Ev<K> => e.k === k);
}

/** The setup events: summon spawns, trait events and leaps, in order. */
function setup(events: readonly BattleEvent[]): BattleEvent[] {
  return events.filter((e) => (e.k === 'spawn' && e.summoned) || e.k === 'trait' || e.k === 'leap');
}

function trait(t: number, side: 0 | 1, id: string, detail: string): Ev<'trait'> {
  return { k: 'trait', t, side, trait: id, detail };
}

function spawn(t: number, id: number, unitId: string, side: 0 | 1, hex: Hex): Ev<'spawn'> {
  return { k: 'spawn', t, id, iid: null, unitId, side, hex, summoned: true };
}

function status(t: number, id: number, s: Ev<'status'>['status'], value: number, until: number): Ev<'status'> {
  return { k: 'status', t, id, status: s, value, until };
}

function mirror(h: Hex): Hex {
  return { row: ROWS - 1 - h.row, col: COLS - 1 - h.col };
}

/** `special` plus 'g1b' fillers (iids from iidBase) on every other local hex except `skip`. */
function fill(special: PlacedUnit[], iidBase: number, skip: Hex[] = []): PlacedUnit[] {
  const out = [...special];
  let iid = iidBase;
  const same = (a: Hex, b: Hex): boolean => a.row === b.row && a.col === b.col;
  for (let row = 0; row < SIDE_ROWS; row++) {
    for (let col = 0; col < COLS; col++) {
      const h = at(row, col);
      if (!out.some((p) => same(p.local, h)) && !skip.some((s) => same(s, h))) out.push(placed(iid++, 'g1b', h));
    }
  }
  return out;
}

function collectNumbers(v: unknown, path: string, out: [string, number][]): void {
  if (typeof v === 'number') out.push([path, v]);
  else if (Array.isArray(v)) v.forEach((x, i) => collectNumbers(x, `${path}[${i}]`, out));
  else if (v !== null && typeof v === 'object') {
    for (const [k, x] of Object.entries(v)) collectNumbers(x, `${path}.${k}`, out);
  }
}

describe('faction registry', () => {
  it('registers a hook factory for each of the four stage-1 factions', () => {
    for (const id of Object.keys(FACTION_PARAMS)) expect(typeof traitHooks[id], id).toBe('function');
  });
});

describe('preBattle and core guards (R22 a, h)', () => {
  it('preBattle runs once per side before every battleStart hook; one side-order coin per battle picks the side', () => {
    const db = factionDb({ prober: [DUMMY, ['probe']] });
    const seen = new Set<string>();
    for (let seed = 1; seed <= 16; seed++) {
      const run = (): string[] => {
        const log: string[] = [];
        traitHooks.probe = (_level, side) => ({
          preBattle: (ctx) => {
            // The coin comes from the side-order stream: the combat rng is still untouched.
            expect(ctx.rng.state).toEqual(createRng(seed).state);
            log.push(`pre${side}@${ctx.t}`);
          },
          battleStart: () => void log.push(`start${side}`),
        });
        simulateBattle(fight([placed(1, 'prober', at(0, 3))], [placed(2, 'prober', at(0, 3))], { seed }), db);
        return log;
      };
      const log = run();
      expect(run(), `seed ${seed}`).toEqual(log);
      expect(log.slice(2), `seed ${seed}`).toEqual(['start0', 'start1']);
      expect([...log.slice(0, 2)].sort(), `seed ${seed}`).toEqual(['pre0@0', 'pre1@0']);
      seen.add(log.slice(0, 2).join(' '));
    }
    expect([...seen].sort()).toEqual(['pre0@0 pre1@0', 'pre1@0 pre0@0']);
  });

  it('summons are in place before every battleStart hook, whatever the trait ids or the side order (R21c)', () => {
    const db = factionDb(
      {
        ew1: [DUMMY, ['elderwood']],
        ew2: [DUMMY, ['elderwood']],
        sb1: [DUMMY, ['shieldbearer']],
        sb2: [DUMMY, ['shieldbearer']],
        gw1: [DUMMY, ['gearworks']],
        gw2: [DUMMY, ['gearworks']],
        early: [DUMMY, ['aprobe']],
      },
      {},
      (input) => addProbeTrait(input, 'aprobe'),
    );
    // Side 0: ew1 (4,0) id 0, sb1 (4,2) id 1, ew2 (4,4) id 2, sb2 (4,6) id 3, early (7,0) id 4. The spirits wake
    // on the elderwood units' E neighbours (4,1) and (4,5), next to sb1 and sb2. Side 1: gw1 (3,6) id 5, gw2 (3,0)
    // id 6, sb1 (0,4) id 7, sb2 (0,2) id 8; the masterwork wakes at local (3,3) = (0,3), between them.
    // 'aprobe' sorts before every trait id, and side 0's battleStart hooks all run before side 1's gearworks.
    const side0 = [
      placed(1, 'ew1', at(0, 0)),
      placed(2, 'sb1', at(0, 2)),
      placed(3, 'ew2', at(0, 4)),
      placed(4, 'sb2', at(0, 6)),
      placed(5, 'early', at(3, 0)),
    ];
    const side1 = [
      placed(11, 'gw1', at(0, 0)),
      placed(12, 'gw2', at(0, 6)),
      placed(13, 'sb1', at(3, 2)),
      placed(14, 'sb2', at(3, 4)),
    ];
    const masterworkIds = new Set<number>();
    for (let seed = 1; seed <= 8; seed++) {
      let summonsAtStart: string[] = [];
      traitHooks.aprobe = () => ({
        battleStart: (ctx) => {
          summonsAtStart = ctx.units
            .filter((u) => u.summoned)
            .map((u) => `${u.unitId}:${u.side}@${u.hex.row},${u.hex.col}`)
            .sort();
        },
      });
      const events = eventsOf(fight(side0, side1, { seed }), db);
      const unitOf: string[] = [];
      for (const e of only(events, 'spawn')) unitOf[e.id] = `${e.unitId}:${e.side}`;
      expect(summonsAtStart, `seed ${seed}`).toEqual(['masterwork:1@0,3', 'tree-spirit:0@4,1', 'tree-spirit:0@4,5']);
      expect(
        only(events, 'shield').map((e) => [e.t, unitOf[e.id], e.amount]),
        `seed ${seed}`,
      ).toEqual([
        [0, 'sb1:0', 180],
        [0, 'tree-spirit:0', 180],
        [0, 'sb2:0', 180],
        [0, 'tree-spirit:0', 180],
        [0, 'sb1:1', 180],
        [0, 'masterwork:1', 180],
        [0, 'sb2:1', 180],
        [0, 'masterwork:1', 180],
      ]);
      const mw = only(events, 'spawn').find((e) => e.unitId === 'masterwork');
      if (mw !== undefined) masterworkIds.add(mw.id);
    }
    // Id 9 when side 1's preBattle ran first, 11 when side 0's spirits came first: both orders were seen.
    expect([...masterworkIds].sort((a, b) => a - b)).toEqual([9, 11]);
  });

  it('ctx.summon throws on powerBp <= 0 (R22h)', () => {
    const db = factionDb({ prober: [DUMMY, ['probe']] });
    for (const bp of [0, -1]) {
      traitHooks.probe = (_level, side) => ({
        battleStart: (ctx) => {
          if (side === 0) ctx.summon(0, 'masterwork', at(7, 3), bp);
        },
      });
      expect(() => simulateBattle(fight([placed(1, 'prober', at(0, 3))], [placed(2, 'prober', at(0, 3))]), db)).toThrow(
        /powerBp/,
      );
    }
  });

  it('the death phase throws after 1000 passes instead of looping forever (R22h)', () => {
    const db = factionDb({ prober: [DUMMY, ['probe']], plain: [DUMMY] });
    // Every death of a side-0 summon summons another one and kills it, so the death phase never settles.
    let deaths = 0;
    traitHooks.probe = (_level, side) => {
      const respawn = (ctx: BattleCtx): void => {
        const m = ctx.summon(side, 'masterwork', at(7, 3), 10000);
        if (m !== null) ctx.dealDamage(m, m, 1000000, 'true');
      };
      return {
        tick: (ctx) => {
          if (ctx.t === 0) respawn(ctx);
        },
        onDeath: (ctx, dead) => {
          if (!dead.summoned || dead.side !== side) return;
          deaths++;
          respawn(ctx);
        },
      };
    };
    expect(() => simulateBattle(fight([placed(1, 'prober', at(0, 3))], [placed(2, 'plain', at(0, 3))]), db)).toThrow(
      /death phase/,
    );
    // Passes 1..1000 each kill one summon; the 1001st still finds one and throws.
    expect(deaths).toBe(1000);
  });
});

describe('gearworks', () => {
  const db = factionDb({
    gw1: [DUMMY, ['gearworks']],
    gw2: [DUMMY, ['gearworks']],
    gw3: [DUMMY, ['gearworks']],
    gw4: [DUMMY, ['gearworks']],
    plain: [DUMMY],
  });
  const foe = [placed(9, 'plain', at(3, 3))];
  const two = [placed(1, 'gw1', at(0, 0)), placed(2, 'gw2', at(0, 6))];
  const four = [
    placed(1, 'gw1', at(0, 0)),
    placed(2, 'gw2', at(0, 2)),
    placed(3, 'gw3', at(0, 4)),
    placed(4, 'gw4', at(0, 6)),
  ];
  const masterwork = (units: readonly BattleUnit[]): BattleUnit | undefined =>
    units.find((u) => u.unitId === 'masterwork');

  it('level 0: 8 parts give the masterwork maxHp x (10000 + 8 x 800) / 10000, and the detail tier:2', () => {
    // Side 0: gw1 (4,0) id 0, gw2 (4,6) id 1; the foe (0,3) id 2. The masterwork wakes at local (3,3) = (7,3), id 3.
    const r0 = simulateBattleDebug(fight(two, foe, { gear: [0, 0] }), db);
    const r8 = simulateBattleDebug(fight(two, foe, { gear: [8, 0] }), db);
    const mw0 = r0.units[3];
    const mw8 = r8.units[3];
    expect([mw0?.unitId, mw0?.summoned, mw0?.maxHp, mw0?.stats.ad]).toEqual(['masterwork', true, 700, 45]);
    expect([mw8?.unitId, mw8?.maxHp, mw8?.stats.ad]).toEqual(['masterwork', 1148, 73]);
    expect(mw8?.maxHp).toBe(mulBp(mw0?.maxHp ?? 0, 10000 + 8 * 800));
    expect(setup(r0.result.events ?? [])).toEqual([
      spawn(0, 3, 'masterwork', 0, at(7, 3)),
      trait(0, 0, 'gearworks', 'parts:0|tier:0'),
    ]);
    expect(setup(r8.result.events ?? [])).toEqual([
      spawn(0, 3, 'masterwork', 0, at(7, 3)),
      trait(0, 0, 'gearworks', 'parts:8|tier:2'),
    ]);
  });

  it('power = mulBp(10000 + partStepBp x parts, stage scaling) (R22c): level 1 reads partStepBp 1000', () => {
    const stats = (side0: PlacedUnit[], stage: number): (number | undefined)[] => {
      const m = masterwork(simulateBattleDebug(fight(side0, foe, { stage, gear: [8, 0] }), db).units);
      return [m?.maxHp, m?.stats.ad];
    };
    // Level 1: 18000 bp up to stage 2; at stage 4 mulBp(18000, 13000) = 23400.
    expect(stats(four, 1)).toEqual([1260, 81]);
    expect(stats(four, 2)).toEqual([1260, 81]);
    expect(stats(four, 4)).toEqual([1638, 105]);
    // Level 0 at stage 4: mulBp(16400, 13000) = 21320.
    expect(stats(two, 4)).toEqual([1492, 95]);
  });

  it('side 1: its own gearParts, and the search from its own local (3,3) in its own frame (R13)', () => {
    // Local (3,3) is taken, so the masterwork wakes on its E neighbour (in the side's frame): local (3,4).
    const layout = [...two, placed(3, 'plain', at(3, 3))];
    const run = (input: BattleInput, side: 0 | 1): unknown[] => {
      const { result, units } = simulateBattleDebug(input, db);
      const s = only(result.events ?? [], 'spawn').find((e) => e.summoned);
      const local = s === undefined ? null : toLocal(side, s.hex);
      return [s?.side, local, masterwork(units)?.maxHp, only(result.events ?? [], 'trait')];
    };
    // 4 parts at level 0: mulBp(700, 13200) = 924; the other side's 8 parts are not used.
    expect(run(fight(layout, foe, { gear: [4, 8] }), 0)).toEqual([
      0,
      at(3, 4),
      924,
      [trait(0, 0, 'gearworks', 'parts:4|tier:1')],
    ]);
    expect(run(fight(foe, layout, { gear: [8, 4] }), 1)).toEqual([
      1,
      at(3, 4),
      924,
      [trait(0, 1, 'gearworks', 'parts:4|tier:1')],
    ]);
  });
});

describe('gearworks weapon tiers (R22d)', () => {
  // A masterwork that always crits: 4 parts give ad mulBp(45, 13200) = 59, a crit 82, and a 3000 bp splash of 24.
  const db = factionDb(
    { gw1: [DUMMY, ['gearworks']], gw2: [DUMMY, ['gearworks']], plain: [DUMMY] },
    {},
    summonStats('masterwork', { critBp: 10000 }),
  );
  // Side 0: gw1 (7,0) id 0, gw2 (7,6) id 1; the masterwork wakes at (7,3), id 5. Side 1, three mutually adjacent
  // foes that never move: A (3,4) id 2, B (3,3) id 3, C (2,4) id 4. A and B tie as the nearest (4 hexes), so the
  // masterwork targets A (lower id): melee, it walks (6,4), (5,4), (4,5) and attacks at t=30 (hit at 34), every
  // 33 ticks; the splash goes to B and C, in id order.
  const run = (gear: number) =>
    simulateBattleDebug(
      fight(
        [placed(1, 'gw1', at(3, 0)), placed(2, 'gw2', at(3, 6))],
        [placed(3, 'plain', at(0, 2)), placed(4, 'plain', at(0, 3)), placed(5, 'plain', at(1, 2))],
        { gear: [gear, 0] },
      ),
      db,
    );
  /** The masterwork's damage events grouped by tick: [t, [id, amount, crit]...]. */
  const volleys = (events: readonly BattleEvent[]): [number, (number | boolean)[][]][] => {
    const out: [number, (number | boolean)[][]][] = [];
    for (const e of only(events, 'damage')) {
      if (e.src !== 5 || e.t >= BATTLE_TICKS) continue;
      const last = out.at(-1);
      const row = [e.id, e.amount, e.crit];
      if (last !== undefined && last[0] === e.t) last[1].push(row);
      else out.push([e.t, [row]]);
    }
    return out;
  };
  const intervals = (events: readonly BattleEvent[]): number[] => {
    const ts = only(events, 'attack').filter((e) => e.id === 5).map((e) => e.t);
    return ts.slice(1).map((t, i) => t - (ts[i] ?? 0));
  };

  it('tier 1 (4 parts): each masterwork hit splashes 3000 bp of the hit to the enemies next to its target', () => {
    const { result, units } = run(4);
    const v = volleys(result.events ?? []);
    expect(v.slice(0, 2)).toEqual([
      [
        34,
        [
          [2, 82, true],
          [3, 24, true],
          [4, 24, true],
        ],
      ],
      [
        67,
        [
          [2, 82, true],
          [3, 24, true],
          [4, 24, true],
        ],
      ],
    ]);
    expect(v.length).toBeGreaterThan(10);
    for (const [, hits] of v) expect(hits.map((h) => h[1])).toEqual([82, 24, 24]);
    expect(units[5]?.buffs).toEqual([]);
    expect(units[5]?.stats.range).toBe(1);
  });

  it('3 parts: tier 0, no splash', () => {
    const { result } = run(3);
    const v = volleys(result.events ?? []);
    expect(v.length).toBeGreaterThan(10);
    // mulBp(45, 12400) = 55, a crit 77; one damage event per hit.
    for (const [, hits] of v) expect(hits).toEqual([[2, 77, true]]);
    expect(only(result.events ?? [], 'trait')).toEqual([trait(0, 0, 'gearworks', 'parts:3|tier:0')]);
  });

  it('tier 2 (8 parts): + a permanent 4000 asBp buff (interval 33 -> 23), with the tier 1 splash', () => {
    const { result, units } = run(8);
    const events = result.events ?? [];
    expect(units[5]?.buffs).toEqual([{ stat: 'asBp', amount: 4000, until: END_TICK + 1 }]);
    const iv = intervals(events);
    expect(iv.length).toBeGreaterThan(20);
    expect(iv.every((x) => x === 23)).toBe(true);
    expect(intervals(run(4).result.events ?? []).every((x) => x === 33)).toBe(true);
    // 8 parts: ad mulBp(45, 16400) = 73, a crit 102, splash 30.
    for (const [, hits] of volleys(events)) expect(hits.map((h) => h[1])).toEqual([102, 30, 30]);
    expect(only(events, 'trait')).toEqual([trait(0, 0, 'gearworks', 'parts:8|tier:2')]);
  });

  it('tier 3 (12 parts): range 2, so it shoots from 2 hexes, with the tier 1 splash and the tier 2 buff', () => {
    const { result, units } = run(12);
    const events = result.events ?? [];
    expect(units[5]?.stats.range).toBe(2);
    expect(units[5]?.buffs).toEqual([{ stat: 'asBp', amount: 4000, until: END_TICK + 1 }]);
    expect(only(events, 'trait')).toEqual([trait(0, 0, 'gearworks', 'parts:12|tier:3')]);
    // It stops at (5,4), 2 hexes from A, and shoots at t=20: the hit lands 2 x 2 ticks later, then every 23 ticks.
    expect(only(events, 'move').filter((e) => e.id === 5).map((e) => [e.t, e.to])).toEqual([
      [0, at(6, 4)],
      [10, at(5, 4)],
    ]);
    expect(distance(at(5, 4), units[2]?.hex ?? at(-9, -9))).toBe(2);
    expect(
      only(events, 'attack')
        .filter((e) => e.id === 5)
        .slice(0, 3)
        .map((e) => [e.t, e.target, e.hitAt]),
    ).toEqual([
      [20, 2, 24],
      [43, 2, 47],
      [66, 2, 70],
    ]);
    // 12 parts: ad mulBp(45, 19600) = 88, a crit 123, splash 36.
    const v = volleys(events);
    expect(v.length).toBeGreaterThan(10);
    for (const [, hits] of v) expect(hits.map((h) => h[1])).toEqual([123, 36, 36]);
  });
});

describe('elderwood (R16)', () => {
  const db = factionDb({
    ew1: [DUMMY, ['elderwood']],
    ew2: [DUMMY, ['elderwood']],
    ew3: [DUMMY, ['elderwood']],
    ew4: [DUMMY, ['elderwood']],
    plain: [DUMMY],
  });
  const foe = [placed(9, 'plain', at(3, 3))];
  // ew1 (5,1) id 0, ew2 (5,4) id 1, ew3 (6,2) id 2, ew4 (7,5) id 3. Each spirit wakes on the nearest free hex to its
  // guest, searched from the guest's (taken) hex: the E neighbour here.
  const two = [placed(1, 'ew1', at(1, 1)), placed(2, 'ew2', at(1, 4))];
  const four = [...two, placed(3, 'ew3', at(2, 2)), placed(4, 'ew4', at(3, 5))];

  it('level 0: exactly 2 tree spirits at t=0, each next to an elderwood guest, round-robin in id order', () => {
    const { result, units } = simulateBattleDebug(fight(two, foe), db);
    expect(setup(result.events ?? [])).toEqual([
      spawn(0, 3, 'tree-spirit', 0, at(5, 2)),
      spawn(0, 4, 'tree-spirit', 0, at(5, 5)),
      trait(0, 0, 'elderwood', 'spirits:2'),
    ]);
    expect(distance(at(5, 2), at(5, 1))).toBe(1);
    expect(distance(at(5, 5), at(5, 4))).toBe(1);
    expect(units.filter((u) => u.summoned).map((u) => [u.id, u.maxHp, u.stats.ad, u.star])).toEqual([
      [3, 500, 40, 1],
      [4, 500, 40, 1],
    ]);
  });

  it('level 1: 3 spirits at spiritPowerBp 13000 (hp 650, ad 52)', () => {
    const { result, units } = simulateBattleDebug(fight(four, foe), db);
    expect(setup(result.events ?? [])).toEqual([
      spawn(0, 5, 'tree-spirit', 0, at(5, 2)),
      spawn(0, 6, 'tree-spirit', 0, at(5, 5)),
      spawn(0, 7, 'tree-spirit', 0, at(6, 3)),
      trait(0, 0, 'elderwood', 'spirits:3'),
    ]);
    expect(units.filter((u) => u.summoned).map((u) => [u.maxHp, u.stats.ad])).toEqual([
      [650, 52],
      [650, 52],
      [650, 52],
    ]);
  });

  it('more spirits than guests go round the guests again (spirits param 3 at level 0)', () => {
    const db3 = factionDb(
      { ew1: [DUMMY, ['elderwood']], ew2: [DUMMY, ['elderwood']], plain: [DUMMY] },
      { elderwood: { spirits: [3, 3, 5] } },
    );
    // The third goes back to ew1 (5,1): E (5,2) is now a spirit, so W (5,0).
    expect(setup(eventsOf(fight(two, foe), db3))).toEqual([
      spawn(0, 3, 'tree-spirit', 0, at(5, 2)),
      spawn(0, 4, 'tree-spirit', 0, at(5, 5)),
      spawn(0, 5, 'tree-spirit', 0, at(5, 0)),
      trait(0, 0, 'elderwood', 'spirits:3'),
    ]);
  });

  it('power = mulBp(spiritPowerBp, stage scaling) (R22c)', () => {
    const spirits = (side0: PlacedUnit[], stage: number): number[][] =>
      simulateBattleDebug(fight(side0, foe, { stage }), db)
        .units.filter((u) => u.summoned)
        .map((u) => [u.maxHp, u.stats.ad]);
    // Level 0 at stage 4: 13000 bp. Level 1 at stage 4: mulBp(13000, 13000) = 16900.
    expect(spirits(two, 4)).toEqual([
      [650, 52],
      [650, 52],
    ]);
    expect(spirits(four, 4)).toEqual([
      [845, 67],
      [845, 67],
      [845, 67],
    ]);
  });

  it('side mirror: the same local layout on side 1 wakes the spirits on mirrored hexes (R13)', () => {
    const locals = (input: BattleInput, side: 0 | 1): Hex[] =>
      only(eventsOf(input, db), 'spawn')
        .filter((e) => e.summoned)
        .map((e) => toLocal(side, e.hex));
    const expected = [at(1, 2), at(1, 5), at(2, 3)];
    expect(locals(fight(four, foe), 0)).toEqual(expected);
    expect(locals(fight(foe, four), 1)).toEqual(expected);
  });
});

describe('frostfang', () => {
  // ff1 (4,3) id 0 shoots T (3,3) every 25 ticks from range 2; its hits land at t = 2, 27, 52, 77, 102, 127, ...
  // ff2 (7,0) id 1 and the prober (7,6) id 2 hit once at t=0 for 0 (ff2 hits the decoy, the prober hits T).
  // Side 1: T id 3, the decoy (3,0) id 4.
  const FF: Stats = { hp: 100000, ad: 10, armor: 0, range: 2, asMilli: 800, maxMana: 0, critBp: 0 };
  const build = (tHp: number, ffAd: number): ContentDb =>
    factionDb({
      ff1: [{ ...FF, ad: ffAd }, ['frostfang']],
      ff2: [DUMMY, ['frostfang']],
      plain1: [{ ...FF, ad: ffAd }],
      target: [{ ...DUMMY, hp: tHp }],
      prober: [DUMMY, ['probe']],
      plain: [DUMMY],
    });
  const run = (db: ContentDb, second = 'ff2') =>
    simulateBattleDebug(
      fight(
        [placed(1, 'ff1', at(0, 3)), placed(2, second, at(3, 0)), placed(3, 'prober', at(3, 6))],
        [placed(4, 'target', at(0, 3)), placed(5, 'plain', at(0, 6))],
      ),
      db,
    );
  const onT = (events: readonly BattleEvent[], until: number): BattleEvent[] =>
    events.filter((e) => e.t <= until && ((e.k === 'status' && e.id === 3) || (e.k === 'death' && e.id === 3)));
  const frost = (t: number, n: number): Ev<'status'> => status(t, 3, 'frost', n, 0);

  it('level 0: each hit by a frostfang unit adds 1 frost; at 5 the target freezes for 20 ticks and frost resets', () => {
    const { result } = run(build(100000, 10));
    expect(onT(result.events ?? [], 130)).toEqual([
      frost(2, 1),
      frost(27, 2),
      frost(52, 3),
      frost(77, 4),
      frost(102, 5),
      status(102, 3, 'frozen', 20, 122),
      frost(102, 0),
      frost(127, 1),
    ]);
  });

  it('one frostfang unit: the trait is inactive (no frost, no freeze)', () => {
    const { result } = run(build(100000, 10), 'plain1');
    expect(onT(result.events ?? [], END_TICK)).toEqual([]);
  });

  it('a freeze on a unit at or below shatterBp of its maxHp shatters it at once (freeze start)', () => {
    // T 500 hp, hits of 90: 50 left after the 5th hit, exactly 1000 bp of 500, so the freeze shatters it.
    const { result, units } = run(build(500, 90));
    expect(onT(result.events ?? [], END_TICK)).toEqual([
      frost(2, 1),
      frost(27, 2),
      frost(52, 3),
      frost(77, 4),
      frost(102, 5),
      status(102, 3, 'frozen', 20, 122),
      frost(102, 0),
      status(102, 3, 'shatter', 50, 0),
      { k: 'death', t: 102, id: 3, killer: 0 },
    ]);
    expect([units[3]?.hp, units[3]?.alive, units[3]?.killerId]).toEqual([0, false, 0]);
  });

  it('one hp above the threshold: frozen, no shatter; the next hit kills it and adds no frost', () => {
    // 501 hp: 51 left, 510000 > 501000.
    const { result } = run(build(501, 90));
    expect(onT(result.events ?? [], END_TICK)).toEqual([
      frost(2, 1),
      frost(27, 2),
      frost(52, 3),
      frost(77, 4),
      frost(102, 5),
      status(102, 3, 'frozen', 20, 122),
      frost(102, 0),
      { k: 'death', t: 127, id: 3, killer: 0 },
    ]);
  });

  it('afterDamage: any damage that takes a frozen enemy to the threshold shatters it; the source is the killer', () => {
    // T 1000 hp, hits of 100: 500 at the freeze (t=102..121). The prober deals 420 true damage at `at`.
    const probeAt = (when: number, amount: number): void => {
      traitHooks.probe = () => ({
        tick(ctx) {
          const prober = ctx.units[2];
          const t = ctx.units[3];
          if (ctx.t === when && prober !== undefined && t !== undefined) ctx.dealDamage(prober, t, amount, 'true');
        },
      });
    };
    probeAt(110, 420);
    expect(onT(run(build(1000, 100)).result.events ?? [], END_TICK).filter((e) => e.t >= 100)).toEqual([
      frost(102, 5),
      status(102, 3, 'frozen', 20, 122),
      frost(102, 0),
      status(110, 3, 'shatter', 80, 0),
      { k: 'death', t: 110, id: 3, killer: 2 },
    ]);
    // Not frozen any more at t=130 (400 hp after the t=127 hit): 80 hp left is no shatter; the t=152 hit kills it.
    probeAt(130, 320);
    expect(onT(run(build(1000, 100)).result.events ?? [], END_TICK).filter((e) => e.t >= 100)).toEqual([
      frost(102, 5),
      status(102, 3, 'frozen', 20, 122),
      frost(102, 0),
      frost(127, 1),
      { k: 'death', t: 152, id: 3, killer: 0 },
    ]);
  });

  it('a CC-immune target is not frozen and not shattered, but its frost still resets (R22e)', () => {
    traitHooks.probe = () => ({
      battleStart(ctx) {
        const t = ctx.units[3];
        if (t !== undefined) t.statuses.ccImmuneUntil = END_TICK;
      },
    });
    const { result, units } = run(build(500, 90));
    expect(onT(result.events ?? [], END_TICK)).toEqual([
      frost(2, 1),
      frost(27, 2),
      frost(52, 3),
      frost(77, 4),
      frost(102, 5),
      frost(102, 0),
      { k: 'death', t: 127, id: 3, killer: 0 },
    ]);
    expect([units[3]?.statuses.frozenUntil, units[3]?.statuses.frost]).toEqual([0, 0]);
  });
});

describe('backalley', () => {
  const db = factionDb({
    bk1: [DUMMY, ['backalley']],
    bk2: [DUMMY, ['backalley']],
    gw1: [DUMMY, ['gearworks']],
    gw2: [DUMMY, ['gearworks']],
    plain: [DUMMY],
  });
  // Side 0: bk1 (4,1) id 0, bk2 (4,5) id 1. Side 1: front (3,3) id 2, back row: (0,5) id 3, (0,1) id 4.
  const leapers = [placed(1, 'bk1', at(0, 1)), placed(2, 'bk2', at(0, 5))];
  const targets = [placed(11, 'plain', at(0, 3)), placed(12, 'plain', at(3, 1)), placed(13, 'plain', at(3, 5))];

  it('at t=0 each unit leaps next to the farthest enemy: the enemy back row', () => {
    const { result, units } = simulateBattleDebug(fight(leapers, targets), db);
    const events = result.events ?? [];
    // bk1: (0,5) is 6 hexes away (the farthest); its E neighbour (0,6) is free. bk2: (0,1) is 6 away; E (0,2).
    expect(setup(events)).toEqual([
      { k: 'leap', t: 0, id: 0, to: at(0, 6) },
      { k: 'leap', t: 0, id: 1, to: at(0, 2) },
    ]);
    expect(distance(at(0, 6), units[3]?.hex ?? at(-9, -9))).toBe(1);
    expect(distance(at(0, 2), units[4]?.hex ?? at(-9, -9))).toBe(1);
    expectUniqueOccupancy(events);
  });

  it('one backalley unit: the trait is inactive (no leap)', () => {
    expect(setup(eventsOf(fight([placed(1, 'bk1', at(0, 1)), placed(2, 'plain', at(0, 5))], targets), db))).toEqual([]);
  });

  it('side mirror: the same local layout on side 1 leaps to mirrored hexes (R13)', () => {
    const byIid = (input: BattleInput, side: 0 | 1): (number | Hex | null)[][] => {
      const events = eventsOf(input, db);
      const iid: (number | null)[] = [];
      for (const e of only(events, 'spawn')) iid[e.id] = e.iid;
      return only(events, 'leap').map((e) => [iid[e.id] ?? null, side === 0 ? e.to : mirror(e.to)]);
    };
    const expected = [
      [1, at(0, 6)],
      [2, at(0, 2)],
    ];
    expect(byIid(fight(leapers, targets), 0)).toEqual(expected);
    expect(byIid(fight(targets, leapers), 1)).toEqual(expected);
  });

  it('the leap target is the farthest NON-summoned enemy, whichever side sets up first (R22b)', () => {
    // Side 0: bk1 (4,3) id 0, bk2 (7,3) id 1. Side 1: gw1 (3,4) id 2, gw2 (3,2) id 3; the masterwork wakes at (0,3),
    // 4 hexes from bk1, while gw1 is 2 away and gw2 1. bk1 lands on gw1's E neighbour (3,5). For bk2 gw1 and gw2
    // tie at 4 (gw1 has the lower id); (3,5) is taken, so it lands on gw1's W neighbour (3,3).
    const orders = new Set<string>();
    for (let seed = 1; seed <= 8; seed++) {
      const events = eventsOf(
        fight(
          [placed(1, 'bk1', at(0, 3)), placed(2, 'bk2', at(3, 3))],
          [placed(11, 'gw1', at(0, 2)), placed(12, 'gw2', at(0, 4))],
          { seed },
        ),
        db,
      );
      const s = setup(events);
      expect(s.filter((e) => e.k === 'leap'), `seed ${seed}`).toEqual([
        { k: 'leap', t: 0, id: 0, to: at(3, 5) },
        { k: 'leap', t: 0, id: 1, to: at(3, 3) },
      ]);
      expect(s.filter((e) => e.k === 'spawn'), `seed ${seed}`).toEqual([spawn(0, 4, 'masterwork', 1, at(0, 3))]);
      orders.add(s.map((e) => e.k).join(' '));
    }
    expect([...orders].sort()).toEqual(['leap leap spawn trait', 'spawn trait leap leap']);
  });

  it('dice: only every 4th landed non-counter hit of each unit rolls int(6); a six adds mulBp(ad, diceBp) true damage', () => {
    // bk1 (ad 100, melee) and bk2 (one 0-damage shot at t=2) leap next to the foe, which hits bk1 every 25 ticks.
    // Both are duelists that always counter. A side-0 probe (sorted after backalley and duelist) counts the rng
    // draws between its modifyBasicAttack and afterBasicHit of each hit fired by a backalley unit, and predicts
    // the next int(6) from a copy of the rng state.
    const BRAWLER: Stats = { hp: 100000, ad: 100, armor: 0, range: 1, asMilli: 800, maxMana: 0, critBp: 0 };
    const diceDb = factionDb(
      {
        bk1: [BRAWLER, ['backalley', 'duelist']],
        bk2: [DUMMY, ['backalley', 'duelist']],
        prober: [DUMMY, ['probe']],
        foe: [{ ...BRAWLER, ad: 10 }],
      },
      { duelist: { counterBp: [10000, 10000, 10000] } },
    );
    type Hit = { t: number; id: number; target: number; counter: boolean; draws: number; roll: number };
    let sixes = 0;
    let rolls = 0;
    for (let seed = 1; seed <= 6; seed++) {
      const hits: Hit[] = [];
      traitHooks.probe = () => {
        const open: { atk: AttackInfo; d: number; roll: number }[] = [];
        return {
          modifyBasicAttack(ctx, atk) {
            if (!atk.attacker.unitId.startsWith('bk')) return;
            open.push({ atk, d: ctx.rng.state.d, roll: rngFrom({ ...ctx.rng.state }).int(6) });
          },
          afterBasicHit(ctx, atk) {
            const i = open.findIndex((o) => o.atk === atk);
            const o = open[i];
            if (o === undefined) return;
            open.splice(i, 1);
            const draws = ctx.rng.state.d - o.d;
            const { attacker, target, isCounter: counter } = atk;
            hits.push({ t: ctx.t, id: attacker.id, target: target.id, counter, draws, roll: o.roll });
          },
        };
      };
      const events = eventsOf(
        fight(
          [placed(1, 'bk1', at(0, 3)), placed(2, 'bk2', at(3, 0)), placed(3, 'prober', at(3, 6))],
          [placed(4, 'foe', at(0, 3))],
          { seed },
        ),
        diceDb,
      );
      const label = `seed ${seed}`;
      expect(hits.filter((h) => h.counter).length, label).toBeGreaterThan(20);
      const expectedDice: number[][] = [];
      for (const id of [0, 1]) {
        const own = hits.filter((h) => h.id === id && !h.counter);
        expect(own.length, label).toBeGreaterThan(id === 0 ? 20 : 0);
        own.forEach((h, i) => {
          const fourth = (i + 1) % 4 === 0;
          expect(h.draws, `${label} unit ${id} hit ${i + 1}`).toBe(fourth ? 1 : 0);
          if (fourth) rolls++;
          if (fourth && h.roll === 5 && h.t < BATTLE_TICKS) expectedDice.push([h.t, id, h.target, 150]);
        });
      }
      for (const h of hits.filter((x) => x.counter)) expect(h.draws, label).toBe(0);
      const dice = only(events, 'damage')
        .filter((e) => e.dmg === 'true' && e.t < BATTLE_TICKS)
        .map((e) => [e.t, e.src, e.id, e.amount]);
      expect(dice, label).toEqual(expectedDice);
      sixes += expectedDice.length;
    }
    expect(rolls).toBeGreaterThan(30);
    expect(sixes).toBeGreaterThan(0);
  });

  it('dice (R23): a six still rolls, but deals nothing and emits nothing on a target its hit killed or for 0 damage', () => {
    // bk1 (ad 100, interval 10) kills each 400-hp weakling on exactly its 4th hit, so every one of its rolls lands
    // on a hit that took the target to hp 0. bk2 (ad 0, interval 10) rolls for 0 damage. Two side-0 probes bracket
    // backalley's afterBasicHit: 'aprobe' (sorted before it) reads the target's hp after the hit and predicts the
    // next int(6); 'probe' (sorted after it) counts the draws in between.
    const diceDb = factionDb(
      {
        bk1: [{ hp: 100000, ad: 100, armor: 0, range: 1, asMilli: 2000, maxMana: 0, critBp: 0 }, ['backalley']],
        bk2: [{ hp: 100000, ad: 0, armor: 0, range: 10, asMilli: 2000, maxMana: 0, critBp: 0 }, ['backalley']],
        prober: [DUMMY, ['aprobe', 'probe']],
        weak: [{ ...DUMMY, hp: 400 }],
      },
      {},
      (input) => addProbeTrait(input, 'aprobe'),
    );
    type Roll = { t: number; id: number; target: number; n: number; hpAfter: number; roll: number; draws: number };
    let killingSixes = 0;
    let zeroSixes = 0;
    for (let seed = 1; seed <= 8; seed++) {
      const rolls: Roll[] = [];
      const open: { atk: AttackInfo; d: number; roll: number; hpAfter: number }[] = [];
      const count: number[] = [];
      traitHooks.aprobe = () => ({
        afterBasicHit(ctx, atk) {
          if (atk.isCounter || !atk.attacker.unitId.startsWith('bk')) return;
          open.push({ atk, d: ctx.rng.state.d, roll: rngFrom({ ...ctx.rng.state }).int(6), hpAfter: atk.target.hp });
        },
      });
      traitHooks.probe = () => ({
        afterBasicHit(ctx, atk) {
          const i = open.findIndex((o) => o.atk === atk);
          const o = open[i];
          if (o === undefined) return;
          open.splice(i, 1);
          const id = atk.attacker.id;
          const n = (count[id] ?? 0) + 1;
          count[id] = n;
          const draws = ctx.rng.state.d - o.d;
          rolls.push({ t: ctx.t, id, target: atk.target.id, n, hpAfter: o.hpAfter, roll: o.roll, draws });
        },
      });
      const r = simulateBattle(
        fight(
          [placed(1, 'bk1', at(0, 3)), placed(2, 'bk2', at(3, 3)), placed(3, 'prober', at(3, 6))],
          [
            placed(11, 'weak', at(0, 1)),
            placed(12, 'weak', at(0, 2)),
            placed(13, 'weak', at(0, 4)),
            placed(14, 'weak', at(0, 5)),
          ],
          { seed },
        ),
        diceDb,
        { record: true },
      );
      const label = `seed ${seed}`;
      const events = r.events ?? [];
      expect(r.outcome, label).toBe('side0');
      expect(r.ticks, label).toBeLessThan(BATTLE_TICKS);
      // bk1 is ids 0, bk2 1. Every 4th hit of each still draws exactly one roll, the rest none (rng order unchanged).
      for (const h of rolls) expect(h.draws, `${label} unit ${h.id} hit ${h.n}`).toBe(h.n % 4 === 0 ? 1 : 0);
      const fourths = rolls.filter((h) => h.n % 4 === 0);
      // bk1's 4th, 8th, 12th and 16th hits each take a weakling to exactly hp 0.
      expect(fourths.filter((h) => h.id === 0).map((h) => h.hpAfter), label).toEqual([0, 0, 0, 0]);
      killingSixes += fourths.filter((h) => h.id === 0 && h.roll === 5).length;
      zeroSixes += fourths.filter((h) => h.id === 1 && h.roll === 5).length;
      // No six here can hit: no true damage at all, so no 0-amount event either.
      expect(only(events, 'damage').filter((e) => e.dmg === 'true'), label).toEqual([]);
    }
    expect(killingSixes).toBeGreaterThan(0);
    expect(zeroSixes).toBeGreaterThan(0);
  });
});

describe('summonFailed and a full board (Review Focus 5, R22g)', () => {
  const db = factionDb({
    gw1: [{}, ['gearworks']],
    gw2: [{}, ['gearworks']],
    ew1: [{}, ['elderwood']],
    ew2: [{}, ['elderwood']],
    bk1: [{}, ['backalley']],
    bk2: [{}, ['backalley']],
  });

  it('every hex taken (28 + 28 units): each summon fails with summonFailed, nobody leaps, and the battle still ends', () => {
    const side0 = fill([placed(1, 'gw1', at(0, 0)), placed(2, 'gw2', at(0, 1))], 10);
    const side1 = fill(
      [
        placed(101, 'ew1', at(0, 0)),
        placed(102, 'ew2', at(0, 1)),
        placed(103, 'bk1', at(0, 2)),
        placed(104, 'bk2', at(0, 3)),
      ],
      110,
    );
    expect(side0.length + side1.length).toBe(ROWS * COLS);
    const r = simulateBattle(fight(side0, side1, { gear: [12, 0] }), db, { record: true });
    const events = r.events ?? [];
    const traits = only(events, 'trait');
    expect(traits.filter((e) => e.side === 0)).toEqual([
      trait(0, 0, 'gearworks', 'summonFailed'),
      trait(0, 0, 'gearworks', 'parts:12|tier:3'),
    ]);
    expect(traits.filter((e) => e.side === 1)).toEqual([
      trait(0, 1, 'elderwood', 'summonFailed'),
      trait(0, 1, 'elderwood', 'summonFailed'),
      trait(0, 1, 'elderwood', 'spirits:0'),
    ]);
    expect(only(events, 'spawn').filter((e) => e.summoned)).toEqual([]);
    expect(only(events, 'leap')).toEqual([]);
    expect(only(events, 'death').length).toBeGreaterThan(0);
    expect(r.ticks).toBeLessThanOrEqual(END_TICK);
    expect(events.at(-1)).toEqual({ k: 'end', t: r.ticks, outcome: r.outcome });
    expectUniqueOccupancy(events);
  });

  it('one free hex: the first spirit takes it, the second fails (spirits:1)', () => {
    // Side 0 leaves local (3,6) = (7,6) free: 27 units (ids 0..26), side 1 has 28 (ids 27..54).
    const side0 = fill([placed(1, 'ew1', at(0, 0)), placed(2, 'ew2', at(0, 1))], 10, [at(3, 6)]);
    const events = eventsOf(fight(side0, fill([], 110)), db);
    expect(setup(events)).toEqual([
      spawn(0, 55, 'tree-spirit', 0, at(7, 6)),
      trait(0, 0, 'elderwood', 'summonFailed'),
      trait(0, 0, 'elderwood', 'spirits:1'),
    ]);
  });
});

describe('determinism with all four factions', () => {
  it('the same input gives the same hash, and every number in every unit is an integer', () => {
    const db = factionDb({
      gw1: [{}, ['gearworks']],
      gw2: [{}, ['gearworks']],
      ff1: [{ range: 1 }, ['frostfang']],
      ff2: [{}, ['frostfang']],
      ew1: [{ range: 1 }, ['elderwood']],
      ew2: [{}, ['elderwood']],
      bk1: [{ range: 1 }, ['backalley']],
      bk2: [{}, ['backalley']],
    });
    const input = fight(
      [placed(1, 'gw1', at(0, 2)), placed(2, 'ff1', at(0, 4)), placed(3, 'gw2', at(2, 1)), placed(4, 'ff2', at(3, 5))],
      [placed(5, 'ew1', at(0, 3)), placed(6, 'bk1', at(0, 5)), placed(7, 'ew2', at(2, 2)), placed(8, 'bk2', at(3, 1))],
      { seed: 77, stage: 4, gear: [12, 0] },
    );
    const a = simulateBattleDebug(input, db);
    const b = simulateBattle(JSON.parse(JSON.stringify(input)) as BattleInput, db);
    expect(b.hash).toBe(a.result.hash);
    expect(setup(a.result.events ?? []).length).toBeGreaterThan(4);
    const nums: [string, number][] = [];
    collectNumbers(a.units, 'units', nums);
    for (const [path, n] of nums) expect(Number.isInteger(n), path).toBe(true);
    expect(JSON.parse(JSON.stringify(a.units))).toStrictEqual(a.units);
  });
});
