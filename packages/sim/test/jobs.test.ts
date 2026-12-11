import { afterEach, describe, expect, it } from 'vitest';
import { simulateBattle, simulateBattleDebug } from '../src/battle/sim';
import { traitHooks } from '../src/battle/traits';
import type { BattleEvent, BattleInput, PlacedUnit } from '../src/battle/types';
import type { ContentDb, ContentInput, UnitDef } from '../src/content/types';
import { addProbeTrait, addUnit, at, battle, dbWith, eventsOf, placed } from './fixtures';

// These tests run with the real job registry, so they never call clearHookRegistries; the one probe
// trait they register is removed after each test.
afterEach(() => {
  delete traitHooks.probe;
});

type Stats = Partial<UnitDef['stats']>;
type Ev<K extends BattleEvent['k']> = Extract<BattleEvent, { k: K }>;

/** Param names and values copied from packages/content/src/traits.ts (every job: breakpoints [2, 4, 6]). */
const JOB_PARAMS: Record<string, Record<string, number[]>> = {
  shieldbearer: { shield: [180, 320, 520], shieldTicks: [160, 160, 160] },
  duelist: { counterBp: [2000, 3500, 5000] },
  berserker: { maxAsBp: [4000, 7000, 10000], maxLifestealBp: [1000, 2000, 3000] },
  blademaster: { asPerAttackBp: [400, 700, 1000], maxStacks: [15, 15, 15] },
  marksman: { dmgPerHexBp: [600, 1000, 1500] },
  artillery: { splashBp: [3000, 5000, 7500] },
  sage: { apBonus: [20, 40, 70] },
  bard: { manaPerPulse: [4, 8, 12], pulseTicks: [60, 60, 60] },
  herbalist: {
    healPerPulse: [60, 120, 200],
    pulseTicks: [80, 80, 80],
    healReduceBp: [3300, 5000, 5000],
    healReduceTicks: [100, 100, 100],
  },
  commander: { adBonusBp: [1500, 2500, 4000] },
};
const JOBS = Object.keys(JOB_PARAMS);

/**
 * Never moves (range 10 covers the board), attacks once at t=0 (interval 20000 ticks) for 0 damage,
 * never casts, and takes raw damage.
 */
const DUMMY: Stats = { hp: 100000, ad: 0, armor: 0, mr: 0, range: 10, asMilli: 1, maxMana: 0, critBp: 0 };
/** A DUMMY whose one hit deals 100. */
const ONE_SHOT: Stats = { ...DUMMY, ad: 100 };

type UnitSpec = readonly [Stats, string[]?];

/** tinyInput + the ten jobs (with `params` overrides) + the given units (g1a clones; maxMana 0 never casts). */
function jobDb(
  units: Record<string, UnitSpec>,
  params: Record<string, Record<string, number[]>> = {},
  mod?: (input: ContentInput) => void,
): ContentDb {
  return dbWith((input) => {
    for (const id of JOBS) {
      input.traits.push({
        id,
        name: id,
        kind: 'job',
        breakpoints: [2, 4, 6],
        params: { ...JOB_PARAMS[id], ...params[id] },
        text: 'test',
        implemented: true,
      });
    }
    mod?.(input);
    for (const [id, [stats, traits = []]] of Object.entries(units)) addUnit(input, id, 'g1a', stats, traits);
  });
}

function only<K extends BattleEvent['k']>(events: readonly BattleEvent[], k: K): Ev<K>[] {
  return events.filter((e): e is Ev<K> => e.k === k);
}

/** Battle unit id -> match iid, from the spawn events. */
function iids(events: readonly BattleEvent[]): (id: number) => number | null {
  const map: (number | null)[] = [];
  for (const e of only(events, 'spawn')) map[e.id] = e.iid;
  return (id) => map[id] ?? null;
}

/** [src, amount] of each unit's first damage event, by src id. */
function firstHits(events: readonly BattleEvent[]): [number, number][] {
  const seen: [number, number][] = [];
  for (const e of only(events, 'damage')) if (!seen.some(([src]) => src === e.src)) seen.push([e.src, e.amount]);
  return seen.sort((a, b) => a[0] - b[0]);
}

/** Registers a probe tick hook: at tick `t` the unit `killer` deals 1000000 true damage to the unit `victim`. */
function killAt(t: number, victim: string, killer: string): void {
  traitHooks.probe = () => ({
    tick(ctx) {
      const v = ctx.units.find((u) => u.unitId === victim);
      const k = ctx.units.find((u) => u.unitId === killer);
      if (ctx.t === t && v !== undefined && k !== undefined) ctx.dealDamage(k, v, 1000000, 'true');
    },
  });
}

describe('job traits: registry', () => {
  it('registers a hook factory for each of the ten jobs', () => {
    for (const id of JOBS) expect(typeof traitHooks[id], id).toBe('function');
  });
});

describe('shieldbearer', () => {
  const db = jobDb({ sbA: [DUMMY, ['shieldbearer']], sbB: [DUMMY, ['shieldbearer']], plain: [DUMMY] });
  // Side 0 ids by local (row, col): (0,0) 0, sbA (0,3) 1, (0,4) 2, `second` (0,5) 3, (1,2) 4; the foe is 5.
  // Battle hexes: sbA (4,3) touches (4,4), (5,2) and the foe at (3,3); (0,5) = (4,5) touches (4,4);
  // (4,0) touches neither bearer.
  const layout = (second: string): PlacedUnit[] => [
    placed(1, 'plain', at(0, 0)),
    placed(2, 'sbA', at(0, 3)),
    placed(3, 'plain', at(0, 4)),
    placed(4, second, at(0, 5)),
    placed(5, 'plain', at(1, 2)),
  ];
  const foe = [placed(9, 'plain', at(0, 3))];

  it('level 0: each bearer shields itself and its adjacent allies (not enemies) at t=0, and shields stack', () => {
    const { result, units } = simulateBattleDebug(battle(layout('sbB'), foe), db);
    const shields = only(result.events ?? [], 'shield');
    expect(shields.map((e) => [e.t, e.id, e.amount, e.until])).toEqual([
      [0, 1, 180, 160],
      [0, 2, 180, 160],
      [0, 4, 180, 160],
      [0, 2, 180, 160],
      [0, 3, 180, 160],
    ]);
    // Unit 2 touches both bearers and keeps both shields (nothing hits it: the foe targets id 1).
    expect(units[2]?.shields).toEqual([
      { amount: 180, until: 160 },
      { amount: 180, until: 160 },
    ]);
  });

  it('one bearer: the job is inactive and nobody is shielded', () => {
    expect(only(eventsOf(battle(layout('plain'), foe), db), 'shield')).toEqual([]);
  });

  it('side mirror: the same local layout on side 1 shields the same units (by iid)', () => {
    const byIid = (input: BattleInput): (number | null)[][] => {
      const events = eventsOf(input, db);
      const iid = iids(events);
      return only(events, 'shield').map((e) => [e.t, iid(e.id), e.amount, e.until]);
    };
    const expected = [
      [0, 2, 180, 160],
      [0, 3, 180, 160],
      [0, 5, 180, 160],
      [0, 3, 180, 160],
      [0, 4, 180, 160],
    ];
    expect(byIid(battle(layout('sbB'), foe))).toEqual(expected);
    expect(byIid(battle(foe, layout('sbB')))).toEqual(expected);
  });
});

describe('duelist', () => {
  // D (id 0) at battle (4,3): range 2, so its one normal hit lands at t=2 (ranged, 1 hex). X (id 2) at (3,3)
  // is melee and hits D at t = 4, 29, 54, 79 (interval 25). The far dummies: id 1 at (7,0), id 3 at (0,6),
  // 5 hexes from D (outside its range 2), whose 0-damage hit on D at t=10 must not be countered.
  const STRIKER: Stats = { hp: 100000, ad: 10, armor: 0, range: 1, asMilli: 800, maxMana: 0, critBp: 0 };
  const units: Record<string, UnitSpec> = {
    duelA: [{ hp: 100000, ad: 100, armor: 0, range: 2, asMilli: 1, maxMana: 1000, critBp: 0 }, ['duelist']],
    duelB: [DUMMY, ['duelist']],
    plain: [DUMMY],
    striker: [STRIKER],
    strikerDuel: [STRIKER, ['duelist']],
  };
  /** Every eligible hit is countered, so the tests read no roll outcome. */
  const db = jobDb(units, { duelist: { counterBp: [10000, 10000, 10000] } });
  const side0 = (second: string): PlacedUnit[] => [placed(1, 'duelA', at(0, 3)), placed(2, second, at(3, 0))];
  const side1 = (striker: string, second: string): PlacedUnit[] => [
    placed(3, striker, at(0, 3)),
    placed(4, second, at(3, 0)),
  ];
  const early = (events: readonly BattleEvent[]): Ev<'damage'>[] => only(events, 'damage').filter((e) => e.t < 100);
  const pair = (e: Ev<'damage'>): boolean => (e.src === 0 || e.src === 2) && (e.id === 0 || e.id === 2);

  it('level 0: each eligible hit is countered at once, with no attack event, +10 mana and no counter-counter', () => {
    const events = eventsOf(battle(side0('duelB'), side1('striker', 'plain')), db);
    // Everything D dealt: its one normal hit at t=2, then a 100 counter on each of X's hits.
    expect(early(events).filter((e) => e.src === 0).map((e) => [e.t, e.id, e.amount])).toEqual([
      [2, 2, 100],
      [4, 2, 100],
      [29, 2, 100],
      [54, 2, 100],
      [79, 2, 100],
    ]);
    // The counter follows the hit it answers.
    expect(early(events).filter(pair).map((e) => [e.t, e.src, e.id])).toEqual([
      [2, 0, 2],
      [4, 2, 0],
      [4, 0, 2],
      [29, 2, 0],
      [29, 0, 2],
      [54, 2, 0],
      [54, 0, 2],
      [79, 2, 0],
      [79, 0, 2],
    ]);
    // +10 for its own attack at t=0, then +10 per counter; it takes 0 mana from 10-damage hits.
    const mana = only(events, 'mana').filter((e) => e.id === 0 && e.t < 100);
    expect(mana.map((e) => [e.t, e.value])).toEqual([
      [0, 10],
      [4, 20],
      [29, 30],
      [54, 40],
      [79, 50],
    ]);
    // Counters emit no attack event: D attacked once, at t=0.
    expect(only(events, 'attack').filter((e) => e.id === 0).map((e) => [e.t, e.target])).toEqual([[0, 2]]);
  });

  it('one duelist: the job is inactive and nothing is countered', () => {
    const events = eventsOf(battle(side0('plain'), side1('striker', 'plain')), db);
    expect(early(events).filter((e) => e.src === 0).map((e) => [e.t, e.id, e.amount])).toEqual([[2, 2, 100]]);
    expect(only(events, 'mana').filter((e) => e.id === 0 && e.t < 100).map((e) => [e.t, e.value])).toEqual([[0, 10]]);
  });

  it('a counter never triggers a counter, even against a duelist', () => {
    // X is a duelist too: it counters D's normal hit at t=2; D's counters on X are never answered.
    const events = eventsOf(battle(side0('duelB'), side1('strikerDuel', 'duelB')), db);
    expect(early(events).filter(pair).map((e) => [e.t, e.src, e.id, e.amount])).toEqual([
      [2, 0, 2, 100],
      [2, 2, 0, 10],
      [4, 2, 0, 10],
      [4, 0, 2, 100],
      [29, 2, 0, 10],
      [29, 0, 2, 100],
      [54, 2, 0, 10],
      [54, 0, 2, 100],
      [79, 2, 0, 10],
      [79, 0, 2, 100],
    ]);
  });

  it('rolls only when every condition holds: a lethal hit draws nothing from the rng', () => {
    // counterBp 0: a roll could never counter, so a wrong roll would only show as shifted crit rolls.
    const critDb = jobDb(
      {
        victim: [{ ...DUMMY, hp: 50 }, ['duelist']],
        duelB: [DUMMY, ['duelist']],
        plain: [DUMMY],
        killer: [ONE_SHOT],
        critter: [{ hp: 100000, ad: 100, armor: 0, range: 10, asMilli: 800, maxMana: 0, critBp: 5000 }],
      },
      { duelist: { counterBp: [0, 0, 0] } },
    );
    // The killer's one hit takes the victim (4,3) to -50 at t=2. The critters trade 50% crit hits all battle;
    // the far duelist (7,6) is never hit.
    const run = (second: string): BattleEvent[] =>
      eventsOf(
        battle(
          [placed(1, 'victim', at(0, 3)), placed(2, 'critter', at(1, 3)), placed(3, second, at(3, 6))],
          [placed(4, 'killer', at(0, 3)), placed(5, 'critter', at(1, 3))],
        ),
        critDb,
      ).filter((e) => e.k !== 'spawn');
    const active = run('duelB');
    expect(only(active, 'death').map((e) => [e.t, e.id])).toEqual([[2, 0]]);
    expect(only(active, 'damage').filter((e) => e.crit).length).toBeGreaterThan(10);
    expect(active).toEqual(run('plain'));
  });

  it('a queued counter re-checks its guards: a stun from a later hook of the same hit drops it (R21a)', () => {
    // A side-1 probe runs after side 0's duelist hook: on X's t=29 hit it stuns D for 1 tick, after the roll.
    const probeDb = jobDb({ ...units, prober: [DUMMY, ['probe']] }, { duelist: { counterBp: [10000, 10000, 10000] } }, (input) =>
      addProbeTrait(input, 'probe'),
    );
    traitHooks.probe = () => ({
      afterBasicHit(ctx, atk) {
        if (ctx.t === 29 && !atk.isCounter && atk.target.unitId === 'duelA') ctx.applyStun(atk.target, 1, 'stun');
      },
    });
    const events = eventsOf(battle(side0('duelB'), side1('striker', 'prober')), probeDb);
    expect(early(events).filter((e) => e.src === 0).map((e) => [e.t, e.id, e.amount])).toEqual([
      [2, 2, 100],
      [4, 2, 100],
      [54, 2, 100],
      [79, 2, 100],
    ]);
  });

  it('a stunned or frozen duelist never counters and never rolls (R20)', () => {
    // A side-1 probe disables D (id 0) for the whole battle at battleStart. X (id 2) crits half its hits, so a
    // roll would shift X's crit rolls; with counterBp 10000 a roll would also counter.
    const ccDb = jobDb(
      { ...units, critStriker: [{ ...STRIKER, critBp: 5000 }], stunner: [DUMMY, ['probe']] },
      { duelist: { counterBp: [10000, 10000, 10000] } },
      (input) => addProbeTrait(input, 'probe'),
    );
    for (const kind of ['stun', 'frozen'] as const) {
      traitHooks.probe = () => ({
        battleStart(ctx) {
          const d = ctx.units[0];
          if (d !== undefined) ctx.applyStun(d, 900, kind);
        },
      });
      const run = (second: string): BattleEvent[] =>
        eventsOf(battle(side0(second), side1('critStriker', 'stunner')), ccDb).filter((e) => e.k !== 'spawn');
      const active = run('duelB');
      const hitsOnD = only(active, 'damage').filter((e) => e.src === 2 && e.id === 0);
      expect(hitsOnD.length, kind).toBe(36);
      expect(hitsOnD.some((e) => e.crit), kind).toBe(true);
      // Zero counter hits: D never deals damage at all (it is disabled, so it never attacks either).
      expect(only(active, 'damage').filter((e) => e.src === 0), kind).toEqual([]);
      expect(active, kind).toEqual(run('plain'));
    }
  });
});

describe('berserker', () => {
  // B (id 0, hp 1000) at (4,3), range 2: hits land 2 ticks after each attack. The foe (id 2) hits B once,
  // at t=4, for 500.
  const db = jobDb({
    zerkA: [{ hp: 1000, ad: 100, armor: 0, range: 2, asMilli: 800, maxMana: 0, critBp: 0 }, ['berserker']],
    zerkB: [DUMMY, ['berserker']],
    zerkBlade: [{ hp: 1000, ad: 0, armor: 0, range: 2, asMilli: 800, maxMana: 0, critBp: 0 }, ['berserker', 'blademaster']],
    zerkBlade2: [DUMMY, ['berserker', 'blademaster']],
    plain: [DUMMY],
    bigHit: [{ ...DUMMY, ad: 500, range: 1 }],
  });
  const run = (first: string, second: string) =>
    simulateBattleDebug(battle([placed(1, first, at(0, 3)), placed(2, second, at(3, 6))], [placed(3, 'bigHit', at(0, 3))]), db);

  it('level 0: missing hp sets the next interval and the hit lifesteal', () => {
    const events = run('zerkA', 'zerkB').result.events ?? [];
    // t=2 full hp: no bonus. t=27 at 500/1000: +2000 asBp, 500bp lifesteal -> heal 5; interval 25 -> 20
    // (800 x 1.2 = 960 asMilli). t=52 at 505: +1980, 495bp -> 4. t=72 at 509: +1964 -> 4. t=92 at 513 -> 4.
    expect(only(events, 'attack').filter((e) => e.id === 0 && e.t < 100).map((e) => e.t)).toEqual([0, 25, 50, 70, 90]);
    expect(only(events, 'heal').filter((e) => e.t < 100).map((e) => [e.t, e.id, e.src, e.amount])).toEqual([
      [27, 0, 0, 5],
      [52, 0, 0, 4],
      [72, 0, 0, 4],
      [92, 0, 0, 4],
    ]);
  });

  it('one berserker: the job is inactive', () => {
    const events = run('zerkA', 'plain').result.events ?? [];
    expect(only(events, 'attack').filter((e) => e.id === 0 && e.t < 100).map((e) => e.t)).toEqual([0, 25, 50, 75]);
    expect(only(events, 'heal')).toEqual([]);
  });

  it('berserker and blademaster contributions to asBonusBp add up (deltas, never overwrites)', () => {
    // B deals 0 (no lifesteal), so it stays at 500/1000 after t=4: berserker 2000 + 15 stacks x 400.
    // The far unit hits once at full hp: berserker 0 + one stack.
    const { units } = run('zerkBlade', 'zerkBlade2');
    expect(units[0]?.hp).toBe(500);
    expect(units[0]?.asBonusBp).toBe(2000 + 15 * 400);
    expect(units[1]?.asBonusBp).toBe(400);
  });
});

describe('blademaster', () => {
  const db = jobDb({
    bladeA: [{ hp: 100000, ad: 100, armor: 0, range: 2, asMilli: 800, maxMana: 0, critBp: 0 }, ['blademaster']],
    bladeB: [DUMMY, ['blademaster']],
    plain: [DUMMY],
  });
  const run = (second: string) =>
    simulateBattleDebug(battle([placed(1, 'bladeA', at(0, 3)), placed(2, second, at(3, 6))], [placed(3, 'plain', at(0, 3))]), db);
  const intervals = (events: readonly BattleEvent[]): number[] => {
    const ts = only(events, 'attack').filter((e) => e.id === 0).map((e) => e.t);
    return ts.slice(1).map((t, i) => t - (ts[i] ?? 0));
  };

  it('level 0: each landed hit adds 400 asBp, up to 15 stacks', () => {
    const { result, units } = run('bladeB');
    const iv = intervals(result.events ?? []);
    // Hits land 2 ticks after each attack, so attack k+1 uses k stacks: 800 asMilli x (1 + 0.04k).
    expect(iv.slice(0, 16)).toEqual([25, 24, 23, 22, 21, 20, 20, 19, 18, 18, 17, 17, 16, 16, 16, 15]);
    // Capped at 15 stacks (6000): a 17th stack would bring the interval down to 14.
    expect(iv.length).toBeGreaterThan(30);
    expect(iv.slice(16).every((x) => x === 15)).toBe(true);
    expect(units[0]?.asBonusBp).toBe(6000);
  });

  it('one blademaster: the job is inactive', () => {
    const { result, units } = run('plain');
    expect(intervals(result.events ?? []).every((x) => x === 25)).toBe(true);
    expect(units[0]?.asBonusBp).toBe(0);
  });
});

describe('marksman', () => {
  const db = jobDb({
    markA: [ONE_SHOT, ['marksman']],
    markB: [DUMMY, ['marksman']],
    plain: [DUMMY],
    prober: [DUMMY, ['probe']],
  }, {}, (input) => addProbeTrait(input, 'probe'));
  // The marksman (4,3) hits the foe once: at (3,3) 1 hex away, or at (0,3) 4 hexes away.
  const firstHit = (second: string, foeLocal: PlacedUnit['local']): number[] => {
    const events = eventsOf(battle([placed(1, 'markA', at(0, 3)), placed(2, second, at(3, 6))], [placed(3, 'plain', foeLocal)]), db);
    const hit = only(events, 'damage').find((e) => e.src === 0);
    return hit === undefined ? [] : [hit.t, hit.amount];
  };

  it('level 0: +600bp per hex beyond the first (distance 4 vs 1 = 118 / 100)', () => {
    expect(firstHit('markB', at(0, 3))).toEqual([2, 100]);
    expect(firstHit('markB', at(3, 3))).toEqual([8, 118]);
  });

  it('one marksman: the job is inactive', () => {
    expect(firstHit('plain', at(3, 3))).toEqual([8, 100]);
  });

  it('a marksman that dies with its shot in flight still adds the bonus (R21b)', () => {
    // A side-1 probe (prober at (1,6), 5 hexes away) kills the marksman at t=1; its t=0 shot at the foe
    // 4 hexes away still lands at t=8.
    killAt(1, 'markA', 'prober');
    const run = (second: string): number[][] => {
      const events = eventsOf(
        battle([placed(1, 'markA', at(0, 3)), placed(2, second, at(3, 6))], [placed(3, 'prober', at(2, 0)), placed(4, 'plain', at(3, 3))]),
        db,
      );
      return [
        ...only(events, 'death').map((e) => [e.t, e.id]),
        ...only(events, 'damage').filter((e) => e.src === 0).map((e) => [e.t, e.id, e.amount]),
      ];
    };
    expect(run('markB')).toEqual([
      [1, 0],
      [8, 3, 118],
    ]);
    expect(run('plain')).toEqual([
      [1, 0],
      [8, 3, 100],
    ]);
  });
});

describe('artillery', () => {
  const ALWAYS_CRIT: Stats = { ...ONE_SHOT, critBp: 10000 };
  const db = jobDb({
    artA: [ALWAYS_CRIT, ['artillery']],
    artB: [DUMMY, ['artillery']],
    artMarkA: [ALWAYS_CRIT, ['artillery', 'marksman']],
    artMarkB: [DUMMY, ['artillery', 'marksman']],
    plain: [DUMMY],
    prober: [DUMMY, ['probe']],
  }, {}, (input) => addProbeTrait(input, 'probe'));
  // Side 0: ally (0,4) = (4,4) id 0, artillery (2,3) = (6,3) id 1, second (3,0) id 2.
  // Side 1: target (0,2) = (3,4) id 3; (0,3) = (3,3) id 4 and (1,2) = (2,4) id 5 touch it; (1,3) = (2,3) id 6
  // touches ids 4 and 5 but not the target. The ally (4,4) touches the target too.
  const run = (first: string, second: string, src = 1): Ev<'damage'>[] =>
    only(
      eventsOf(
        battle(
          [placed(1, 'plain', at(0, 4)), placed(2, first, at(2, 3)), placed(3, second, at(3, 0))],
          [placed(4, 'plain', at(0, 2)), placed(5, 'plain', at(0, 3)), placed(6, 'plain', at(1, 2)), placed(7, 'plain', at(1, 3))],
        ),
        db,
      ),
      'damage',
    ).filter((e) => e.src === src);

  it('level 0: splashes 3000bp of the hit to enemies next to the target only, and never re-splashes', () => {
    // A crit: 100 x 1.4 = 140; splash 42 to ids 4 and 5 (id order), nothing to id 6 or the ally.
    expect(run('artA', 'artB').map((e) => [e.t, e.id, e.amount, e.crit, e.dmg])).toEqual([
      [6, 3, 140, true, 'physical'],
      [6, 4, 42, true, 'physical'],
      [6, 5, 42, true, 'physical'],
    ]);
  });

  it('the splash is taken from the hit after modifiers (marksman +1200bp at 3 hexes)', () => {
    // 140 x 1.12 = 156; splash 156 x 0.3 = 46 (not 140 x 0.3 = 42).
    expect(run('artMarkA', 'artMarkB').map((e) => [e.id, e.amount])).toEqual([
      [3, 156],
      [4, 46],
      [5, 46],
    ]);
  });

  it('a 0-ad artillery hit splashes nothing: no damage call, no event (R20)', () => {
    // The 0-ad artillery (id 2) at (7,0) hits id 4 at (3,3) for 0 at t=10. Ids 3, 5 and 6 touch id 4 but get
    // no 0-amount splash events.
    expect(run('artA', 'artB', 2).map((e) => [e.t, e.id, e.amount])).toEqual([[10, 4, 0]]);
  });

  it('an artillery unit that dies with its shot in flight still splashes (R21b)', () => {
    // A side-1 probe (prober at (0,0), id 7) kills the artillery (id 1) at t=1; its shot lands at t=6.
    killAt(1, 'artA', 'prober');
    const events = eventsOf(
      battle(
        [placed(1, 'plain', at(0, 4)), placed(2, 'artA', at(2, 3)), placed(3, 'artB', at(3, 0))],
        [
          placed(4, 'plain', at(0, 2)),
          placed(5, 'plain', at(0, 3)),
          placed(6, 'plain', at(1, 2)),
          placed(7, 'plain', at(1, 3)),
          placed(8, 'prober', at(3, 6)),
        ],
      ),
      db,
    );
    expect(only(events, 'death').map((e) => [e.t, e.id])).toEqual([[1, 1]]);
    expect(only(events, 'damage').filter((e) => e.src === 1).map((e) => [e.t, e.id, e.amount])).toEqual([
      [6, 3, 140],
      [6, 4, 42],
      [6, 5, 42],
    ]);
  });

  it('one artillery: the job is inactive', () => {
    expect(run('artA', 'plain').map((e) => [e.t, e.id, e.amount])).toEqual([[6, 3, 140]]);
  });
});

describe('sage', () => {
  /** Casts its ap-scaled 100 magic damage at t=0 (mana starts full). */
  const CASTER: Stats = { ...DUMMY, maxMana: 10, startMana: 10 };
  const sages: Record<string, UnitSpec> = {};
  for (let i = 1; i <= 6; i++) sages[`sage${i}`] = [CASTER, ['sage']];
  const db = jobDb({ ...sages, casterPlain: [CASTER], plain: [DUMMY] });
  const castDamage = (ids: string[]): number[] => {
    const side0 = ids.map((id, i) => placed(i + 1, id, at(3, i)));
    const events = eventsOf(battle(side0, [placed(9, 'plain', at(0, 3))]), db);
    return only(events, 'damage')
      .filter((e) => e.t === 0 && e.dmg === 'magic')
      .sort((a, b) => a.src - b.src)
      .map((e) => e.amount);
  };

  it('level 0: sages get ap +20 (skill 100 -> 120)', () => {
    expect(castDamage(['sage1', 'sage2'])).toEqual([120, 120]);
  });

  it('one sage: the job is inactive', () => {
    expect(castDamage(['sage1', 'casterPlain'])).toEqual([100, 100]);
  });

  it('levels 1 and 2 read the param at their index (ap +40, +70)', () => {
    expect(castDamage(['sage1', 'sage2', 'sage3', 'sage4', 'casterPlain'])).toEqual([140, 140, 140, 140, 100]);
    expect(castDamage(['sage1', 'sage2', 'sage3', 'sage4', 'sage5', 'sage6'])).toEqual([170, 170, 170, 170, 170, 170]);
  });
});

describe('bard', () => {
  /** Gains 10 mana from its one attack at t=0, then only from pulses (its hits deal 0, maxMana 1000). */
  const MANA: Stats = { ...DUMMY, maxMana: 1000 };
  const db = jobDb({ bardA: [MANA, ['bard']], bardB: [MANA, ['bard']], manaPlain: [MANA], killer: [MANA, ['probe']] }, {}, (input) =>
    addProbeTrait(input, 'probe'),
  );
  // Side 0: bardA (0,2) id 0, second (0,4) id 1, ally (1,3) id 2. Side 1: id 3.
  const run = (second: string, foe = 'manaPlain'): number[][] =>
    only(
      eventsOf(
        battle([placed(1, 'bardA', at(0, 2)), placed(2, second, at(0, 4)), placed(3, 'manaPlain', at(1, 3))], [placed(4, foe, at(0, 3))]),
        db,
      ),
      'mana',
    )
      .filter((e) => e.t > 0)
      .map((e) => [e.t, e.id, e.value]);

  it('level 0: one pulse per side (two bards) every 60 ticks from t=60: +4 to every living ally', () => {
    const expected: number[][] = [];
    for (let k = 1; 60 * k < 900; k++) for (const id of [0, 1, 2]) expected.push([60 * k, id, 10 + 4 * k]);
    expect(run('bardB')).toEqual(expected);
  });

  it('one bard: the job is inactive', () => {
    expect(run('manaPlain')).toEqual([]);
  });

  it('pulses stop once no bard is alive', () => {
    // A probe on side 1 kills bard id 0 at t=100 and bard id 1 at t=200 (each takes +10 mana from the hit).
    traitHooks.probe = () => ({
      tick(ctx) {
        const victim = ctx.t === 100 ? ctx.units[0] : ctx.t === 200 ? ctx.units[1] : undefined;
        const src = ctx.units[3];
        if (victim !== undefined && src !== undefined) ctx.dealDamage(src, victim, 1000000, 'true');
      },
    });
    expect(run('bardB', 'killer')).toEqual([
      [60, 0, 14],
      [60, 1, 14],
      [60, 2, 14],
      [100, 0, 24],
      [120, 1, 18],
      [120, 2, 18],
      [180, 1, 22],
      [180, 2, 22],
      [200, 1, 32],
    ]);
  });
});

describe('herbalist', () => {
  const HERB: Stats = { ...DUMMY, hp: 400 };
  const db = jobDb({
    herbA: [HERB, ['herbalist']],
    herbB: [HERB, ['herbalist']],
    herbPlain: [HERB],
    herbHit: [{ ...DUMMY, ad: 50, asMilli: 800 }, ['herbalist']],
    tank: [{ ...DUMMY, hp: 2000 }],
    hit100: [ONE_SHOT],
    hit700: [{ ...DUMMY, ad: 700 }],
    plain: [DUMMY],
  });

  // Side 0: tank (0,0) = (4,0) id 0 (2000 hp), herbA (0,3) = (4,3) id 1, second (0,6) = (4,6) id 2.
  // Side 1: hit100 at (3,3) takes herbA to 300/400 and hit700 at (3,0) takes the tank to 1300/2000, at t=2.
  const pulses = (second: string): number[][] =>
    only(
      eventsOf(
        battle(
          [placed(1, 'tank', at(0, 0)), placed(2, 'herbA', at(0, 3)), placed(3, second, at(0, 6))],
          [placed(4, 'hit100', at(0, 3)), placed(5, 'hit700', at(0, 6))],
        ),
        db,
      ),
      'heal',
    ).map((e) => [e.t, e.id, e.src, e.amount]);

  it('level 0: every 80 ticks each herbalist, in id order, heals the lowest hp% ally (itself included) for 60', () => {
    // By hp% (not hp): the tank (65%) before herbA (75%) until t=240, when herbA (300/400) is below the
    // tank (1540/2000) and heals itself. Heals are capped at maxHp (40 at t=480 and t=560).
    expect(pulses('herbB')).toEqual([
      [80, 0, 1, 60],
      [80, 0, 2, 60],
      [160, 0, 1, 60],
      [160, 0, 2, 60],
      [240, 1, 1, 60],
      [240, 0, 2, 60],
      [320, 0, 1, 60],
      [320, 0, 2, 60],
      [400, 0, 1, 60],
      [400, 0, 2, 60],
      [480, 1, 1, 40],
      [480, 0, 2, 60],
      [560, 0, 1, 60],
      [560, 0, 2, 40],
    ]);
  });

  it('one herbalist: the job is inactive', () => {
    expect(pulses('herbPlain')).toEqual([]);
  });

  it("level 0: the herbalists' basic hits cut the target's heals by 3300bp", () => {
    // herbHit (4,3) hits the foe (3,3) every 25 ticks from t=2; side 1's own herbalists heal it at t=80.
    const healsAt80 = (second: string): number[][] =>
      only(
        eventsOf(
          battle(
            [placed(1, 'herbHit', at(0, 3)), placed(2, second, at(3, 3))],
            [placed(3, 'plain', at(0, 3)), placed(4, 'herbA', at(3, 0)), placed(5, 'herbB', at(3, 6))],
          ),
          db,
        ),
        'heal',
      )
        .filter((e) => e.t === 80)
        .map((e) => [e.id, e.src, e.amount]);
    expect(healsAt80('herbB')).toEqual([
      [2, 3, 40],
      [2, 4, 40],
    ]);
    expect(healsAt80('herbPlain')).toEqual([
      [2, 3, 60],
      [2, 4, 60],
    ]);
  });
});

describe('commander', () => {
  const db = jobDb({
    cmdA: [ONE_SHOT, ['commander']],
    cmdB: [ONE_SHOT, ['commander']],
    cmdC: [ONE_SHOT, ['commander']],
    gunner: [ONE_SHOT],
    plain: [DUMMY],
  });
  // Ids: cmdA (0,0) 0, gunner (0,3) 1, third (0,6) 2 [battle row 4]; second (1,0) 3, gunner 2-star (1,3) 4
  // [row 5]; gunner (2,3) 5 [row 6]. The foe is id 6 (its one hit deals 0).
  const layout = (second: string, third: string): PlacedUnit[] => [
    placed(1, 'cmdA', at(0, 0)),
    placed(2, 'gunner', at(0, 3)),
    placed(3, third, at(0, 6)),
    placed(4, second, at(1, 0)),
    placed(5, 'gunner', at(1, 3), 2),
    placed(6, 'gunner', at(2, 3)),
  ];
  const foe = [placed(9, 'plain', at(0, 3))];

  it("level 0: allies on any commander's row get +1500bp of their own ad, once", () => {
    // Row 4 has two commanders but id 1 gets 115, not 130. The 2-star gunner: 180 + 27. Row 6: no bonus.
    expect(firstHits(eventsOf(battle(layout('cmdB', 'cmdC'), foe), db))).toEqual([
      [0, 115],
      [1, 115],
      [2, 115],
      [3, 115],
      [4, 207],
      [5, 100],
      [6, 0],
    ]);
  });

  it('one commander: the job is inactive', () => {
    expect(firstHits(eventsOf(battle(layout('gunner', 'gunner'), foe), db))).toEqual([
      [0, 100],
      [1, 100],
      [2, 100],
      [3, 100],
      [4, 180],
      [5, 100],
      [6, 0],
    ]);
  });

  it('side mirror: the same local layout on side 1 buffs the same units (by iid)', () => {
    const byIid = (input: BattleInput): (number | null)[][] => {
      const events = eventsOf(input, db);
      const iid = iids(events);
      return firstHits(events)
        .filter(([src]) => iid(src) !== 9)
        .map(([src, amount]) => [iid(src), amount]);
    };
    const expected = [
      [1, 115],
      [2, 115],
      [3, 115],
      [4, 115],
      [5, 207],
      [6, 100],
    ];
    expect(byIid(battle(layout('cmdB', 'cmdC'), foe))).toEqual(expected);
    expect(byIid(battle(foe, layout('cmdB', 'cmdC')))).toEqual(expected);
  });
});

describe('on-hit reactions (R21a)', () => {
  // A probe takes the berserker to 60/1000 at battleStart. Its hit on the duelist at t=2 lifesteals 9 (940bp of
  // 100) and draws the duelist's 65 counter. Every hook of the hit resolves before the queued counter, on either
  // side: 60 + 9 - 65 = 4, so it survives t=2 and dies to the duelist's own melee hit at t=4 (4 dealt, R10).
  // Were the counter inline, the duelist's hook would run first whenever its side is 0, killing it at t=2.
  const db = jobDb(
    {
      zerk: [{ hp: 1000, ad: 100, armor: 0, range: 2, asMilli: 800, maxMana: 0, critBp: 0 }, ['berserker']],
      zerk2: [DUMMY, ['berserker']],
      duel: [{ ...DUMMY, ad: 65, range: 1 }, ['duelist']],
      duel2: [DUMMY, ['duelist', 'probe']],
    },
    { duelist: { counterBp: [10000, 10000, 10000] } },
    (input) => addProbeTrait(input, 'probe'),
  );
  const zerkSide = [placed(1, 'zerk', at(0, 3)), placed(2, 'zerk2', at(3, 6))];
  const duelSide = [placed(3, 'duel', at(0, 3)), placed(4, 'duel2', at(3, 0))];

  it('berserker vs duelist: mirrored boards give mirrored results', () => {
    traitHooks.probe = () => ({
      battleStart(ctx) {
        const zerk = ctx.units.find((u) => u.unitId === 'zerk');
        const src = ctx.units.find((u) => u.unitId === 'duel2');
        if (zerk !== undefined && src !== undefined) ctx.dealDamage(src, zerk, 940, 'true');
      },
    });
    const view = (input: BattleInput) => {
      const r = simulateBattle(input, db, { record: true });
      const events = r.events ?? [];
      const iid = iids(events);
      const early = events.flatMap((e): (string | number | null)[][] => {
        if (e.t > 4) return [];
        if (e.k === 'damage' || e.k === 'heal') return [[e.k, e.t, iid(e.src), iid(e.id), e.amount]];
        if (e.k === 'death') return [[e.k, e.t, iid(e.id)]];
        return [];
      });
      return { early, survivors: r.survivors, outcome: r.outcome };
    };
    const expectedEarly = [
      ['damage', 0, 4, 1, 940],
      ['damage', 2, 1, 3, 100],
      ['heal', 2, 1, 1, 9],
      ['damage', 2, 3, 1, 65],
      ['damage', 4, 3, 1, 4],
      ['death', 4, 1],
    ];
    const asSide0 = view(battle(zerkSide, duelSide));
    const asSide1 = view(battle(duelSide, zerkSide));
    expect(asSide0.early).toEqual(expectedEarly);
    expect(asSide1.early).toEqual(expectedEarly);
    expect(asSide0.survivors[0].map((u) => u.iid)).toEqual([2]);
    expect(asSide1.survivors).toEqual([asSide0.survivors[1], asSide0.survivors[0]]);
    expect([asSide0.outcome, asSide1.outcome]).toEqual(['draw', 'draw']);
  });
});
