import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { EngineCtx } from '../src/battle/combat';
import { simulateBattleDebug } from '../src/battle/sim';
import { castSkill } from '../src/battle/skills';
import { applyHealReduction } from '../src/battle/status';
import { lowestHpAlly } from '../src/battle/targeting';
import { traitHooks } from '../src/battle/traits';
import type { BattleEvent, BattleUnit, PlacedUnit } from '../src/battle/types';
import type { ContentDb, ContentInput, EffectDef, SkillDef, UnitDef } from '../src/content/types';
import { distance, toLocal, type Hex } from '../src/core/hex';
import * as api from '../src/index';
import { summonStageScalingBp } from '../src/rules';
import {
  addProbeTrait,
  addUnit,
  at,
  battle,
  clearHookRegistries,
  registerNoopProbes,
  dbWith,
  eventsOf,
  expectUniqueOccupancy,
  placed,
} from './fixtures';

beforeEach(() => registerNoopProbes('probe'));
afterEach(clearHookRegistries);

type Stats = Partial<UnitDef['stats']>;

function skill(target: SkillDef['target'], effects: EffectDef[]): SkillDef {
  return { name: 'test-skill', target, effects, text: 'test' };
}

/** Never moves (range 10 covers the board), never casts, deals 0 damage, takes raw damage. */
const TURRET: Stats = { hp: 100000, ad: 0, armor: 0, mr: 0, range: 10, maxMana: 0, critBp: 0 };
/** Ranged (never moves) and casts at tick 0: mana starts full. */
const CASTER: Stats = { hp: 100000, range: 10, maxMana: 10, startMana: 10, critBp: 0 };

/** A db with `turret` and a `caster` (g1a clone) that casts `casterSkill`; `mod` adds more units. */
function castDb(casterSkill: SkillDef, casterStats: Stats = {}, mod?: (input: ContentInput) => void): ContentDb {
  return dbWith((input) => {
    addProbeTrait(input, 'probe');
    addUnit(input, 'caster', 'g1a', { ...CASTER, ...casterStats }, ['probe'], casterSkill);
    addUnit(input, 'turret', 'g1a', TURRET);
    mod?.(input);
  });
}

/** A caster that summons `count` imps (hp 300, ad 40) once: mana for 100 attacks, so it never recasts. */
function summonDb(count: number): ContentDb {
  const summon = skill('self', [{ kind: 'summon', unitId: 'imp', count: [count, count, count] }]);
  return castDb(summon, { maxMana: 1000, startMana: 1000 }, (input) => {
    addUnit(input, 'imp', 'g1b', { hp: 300, ad: 40, maxMana: 0 }, [], skill('self', []));
    const imp = input.units.at(-1);
    if (imp) imp.kind = 'summon';
  });
}

const flat = (n: number) => ({ base: [n, n, n] as [number, number, number], scale: 'flat' as const });

function damageAt0(events: readonly BattleEvent[], src: number): Extract<BattleEvent, { k: 'damage' }>[] {
  return events.filter((e): e is Extract<BattleEvent, { k: 'damage' }> => e.k === 'damage' && e.t === 0 && e.src === src);
}

describe('skills: brief tests', () => {
  it('radius 1 magic damage at the target hits exactly the adjacent enemies', () => {
    const db = castDb(
      skill('current', [
        { kind: 'damage', dmg: 'magic', amount: { base: [100, 150, 225], scale: 'ap' }, area: { shape: 'radius', center: 'target', r: 1 } },
      ]),
    );
    // Side 0: caster (4,3) id 0, ally turret (4,4) id 1 (both adjacent to the target).
    // Side 1: target (3,3) id 2, (3,2) id 3 and (2,4) id 4 adjacent to it, (1,3) id 5 two hexes away.
    const input = battle(
      [placed(1, 'caster', at(0, 3)), placed(2, 'turret', at(0, 4))],
      [placed(3, 'turret', at(0, 3)), placed(4, 'turret', at(0, 4)), placed(5, 'turret', at(1, 2)), placed(6, 'turret', at(2, 3))],
    );
    const hits = damageAt0(eventsOf(input, db), 0);
    // ap 100 -> base 100; the turrets have mr 0.
    expect(hits.map((e) => [e.id, e.amount, e.dmg])).toEqual([
      [2, 100, 'magic'],
      [3, 100, 'magic'],
      [4, 100, 'magic'],
    ]);
  });

  it('line length 3 hits only the enemies on that line', () => {
    const db = castDb(skill('current', [{ kind: 'damage', dmg: 'magic', amount: flat(100), area: { shape: 'line', length: 3 } }]));
    // Caster (4,3); target (3,3) is the nearest. line((4,3), (3,3), 3) = (3,3) (2,4) (1,4).
    // Enemies: (3,4) id 1 off the line, (3,3) id 2 on it, (2,3) id 3 off, (1,4) id 4 on, (0,5) id 5 on the
    // line's extension but beyond length 3.
    const input = battle(
      [placed(1, 'caster', at(0, 3))],
      [
        placed(2, 'turret', at(0, 2)),
        placed(3, 'turret', at(0, 3)),
        placed(4, 'turret', at(1, 3)),
        placed(5, 'turret', at(2, 2)),
        placed(6, 'turret', at(3, 1)),
      ],
    );
    expect(damageAt0(eventsOf(input, db), 0).map((e) => e.id)).toEqual([2, 4]);
  });

  it('a stun stops attacks for its ticks', () => {
    const db = castDb(
      skill('current', [{ kind: 'stun', ticks: [40, 40, 40], area: { shape: 'target' } }]),
      { range: 1, maxMana: 100, startMana: 100 },
      (input) => addUnit(input, 'brute', 'g1b', { hp: 100000, ad: 10, maxMana: 0, critBp: 0 }),
    );
    const events = eventsOf(battle([placed(1, 'caster', at(0, 3))], [placed(2, 'brute', at(0, 3))]), db);
    const stunIdx = events.findIndex((e) => e.k === 'status' && e.id === 1);
    expect(events[stunIdx]).toEqual({ k: 'status', t: 0, id: 1, status: 'stun', value: 40, until: 40 });
    const later = events.slice(stunIdx + 1).filter((e) => e.k === 'attack' && e.id === 1);
    // No attack while stunned (t in [0, 40)); the brute's first attack after the stun is at exactly 40.
    expect(later.filter((e) => e.t < 40)).toEqual([]);
    expect(later[0]?.t).toBe(40);
  });

  it('a shield absorbs before hp', () => {
    const db = castDb(
      skill('self', [{ kind: 'shield', amount: flat(500), ticks: 200, area: { shape: 'self' } }]),
      { hp: 1000, ad: 1000, range: 1, maxMana: 100, startMana: 100 },
      (input) => addUnit(input, 'brute', 'g1b', { hp: 600, ad: 50, armor: 0, maxMana: 0, critBp: 0 }),
    );
    const { result, units } = simulateBattleDebug(battle([placed(1, 'caster', at(0, 3))], [placed(2, 'brute', at(0, 3))]), db);
    const events = result.events ?? [];
    expect(events.find((e) => e.k === 'shield')).toEqual({ k: 'shield', t: 0, id: 0, amount: 500, until: 200 });
    // The brute's one hit (t=4) is 50 x 100 / 130 = 38, all absorbed; the caster kills it at t=14.
    expect(events.filter((e) => e.k === 'damage' && e.id === 0)).toEqual([
      { k: 'damage', t: 4, id: 0, src: 1, amount: 38, dmg: 'physical', crit: false, absorbed: 38 },
    ]);
    expect(result.outcome).toBe('side0');
    expect(units[0]).toMatchObject({ hp: 1000, maxHp: 1000, shields: [{ amount: 462, until: 200 }] });
  });

  it('a heal never exceeds maxHp', () => {
    const db = castDb(skill('self', [{ kind: 'heal', amount: flat(10000), area: { shape: 'self' } }]), {
      hp: 1000,
      maxMana: 100,
      startMana: 100,
    });
    const afterCast: number[] = [];
    traitHooks.probe = () => ({
      battleStart: (ctx) => {
        const c = ctx.units[0];
        if (c) c.hp = 950;
      },
      afterCast: (_ctx, caster) => void afterCast.push(caster.hp),
    });
    const { result, units } = simulateBattleDebug(battle([placed(1, 'caster', at(0, 3))], [placed(2, 'turret', at(3, 3))]), db);
    expect((result.events ?? []).filter((e) => e.k === 'heal')).toEqual([{ k: 'heal', t: 0, id: 0, src: 0, amount: 50 }]);
    expect(afterCast[0]).toBe(1000);
    expect(units[0]?.hp).toBe(1000);
  });

  it('buff asBp shortens the attack interval while active', () => {
    const db = castDb(
      skill('self', [{ kind: 'buff', stat: 'asBp', amount: flat(10000), ticks: 100, area: { shape: 'self' } }]),
      { range: 1, maxMana: 1000, startMana: 1000 },
    );
    const { result, units } = simulateBattleDebug(battle([placed(1, 'caster', at(0, 3))], [placed(2, 'turret', at(0, 3))]), db);
    const times = (result.events ?? []).filter((e) => e.k === 'attack' && e.id === 0).map((e) => e.t);
    // asMilli 800: interval 25; with +10000 bp: floor(20000 / 1600) = 12 while t < 100 (busy until 10 after the cast).
    expect(times.slice(0, 11)).toEqual([10, 22, 34, 46, 58, 70, 82, 94, 106, 131, 156]);
    expect(units[0]?.buffs).toEqual([{ stat: 'asBp', amount: 10000, until: 100 }]);
  });

  it('leap behindTarget lands adjacent to the target, one step beyond it along the line', () => {
    const db = castDb(skill('current', [{ kind: 'leap', to: 'behindTarget' }]), { range: 1 });
    // Caster (7,3), target (3,3): line((7,3), (3,3)) heads NE, so one step beyond the target is (2,4).
    const events = eventsOf(battle([placed(1, 'caster', at(3, 3))], [placed(2, 'turret', at(0, 3))]), db);
    const leap = events.find((e) => e.k === 'leap');
    expect(leap).toEqual({ k: 'leap', t: 0, id: 0, to: at(2, 4) });
    expect(distance(at(2, 4), at(3, 3))).toBe(1);
    expectUniqueOccupancy(events);
  });

  it('chain hits bounces + 1 distinct enemies when available, bouncing from the last unit hit', () => {
    const db = castDb(skill('current', [{ kind: 'chain', dmg: 'magic', amount: flat(100), bounces: [2, 2, 2] }]));
    // Target (3,3) id 1; (3,1) id 2; (2,4) id 3; (1,4) id 4. From the target the nearest unhit is (2,4).
    // From (2,4) it is (1,4) at 1 hex; measured from the first target, (3,1) id 2 would tie (1,4) and win.
    const four = battle(
      [placed(1, 'caster', at(0, 3))],
      [placed(2, 'turret', at(0, 3)), placed(3, 'turret', at(0, 5)), placed(4, 'turret', at(1, 2)), placed(5, 'turret', at(2, 2))],
    );
    expect(damageAt0(eventsOf(four, db), 0).map((e) => [e.id, e.amount])).toEqual([
      [1, 100],
      [3, 100],
      [4, 100],
    ]);
    // With only two enemies the chain stops after both are hit once.
    const two = battle([placed(1, 'caster', at(0, 3))], [placed(2, 'turret', at(0, 3)), placed(4, 'turret', at(1, 2))]);
    expect(damageAt0(eventsOf(two, db), 0).map((e) => e.id)).toEqual([1, 2]);
  });

  it('summon spawns summoned: true units next to the caster', () => {
    const db = summonDb(2);
    const { result, units } = simulateBattleDebug(battle([placed(1, 'caster', at(0, 3))], [placed(2, 'turret', at(3, 3))]), db);
    // The caster stands on (4,3): the first free hexes in neighbour order are E (4,4), then W (4,2).
    expect((result.events ?? []).filter((e) => e.k === 'spawn' && e.summoned)).toEqual([
      { k: 'spawn', t: 0, id: 2, iid: null, unitId: 'imp', side: 0, hex: at(4, 4), summoned: true },
      { k: 'spawn', t: 0, id: 3, iid: null, unitId: 'imp', side: 0, hex: at(4, 2), summoned: true },
    ]);
    expect(units[2]).toMatchObject({ unitId: 'imp', side: 0, star: 1, summoned: true, maxHp: 300 });
    expect(units[3]).toMatchObject({ unitId: 'imp', summoned: true });
  });

  it('skill summons scale with the stage (R18c): stage 1 = stage 2 at 10000 bp, stage 4 at 13000 bp', () => {
    const db = summonDb(1);
    const imp = (stage: number) => {
      const input = battle([placed(1, 'caster', at(0, 3))], [placed(2, 'turret', at(3, 3))], 1, stage);
      const u = simulateBattleDebug(input, db).units[2];
      return [u?.unitId, u?.summoned, u?.maxHp, u?.hp, u?.stats.ad];
    };
    expect(imp(2)).toEqual(['imp', true, 300, 300, 40]);
    expect(imp(1)).toEqual(imp(2));
    // 300 x 13000 / 10000 = 390 and 40 x 13000 / 10000 = 52.
    expect(imp(4)).toEqual(['imp', true, 390, 390, 52]);
  });

  it('summonStageScalingBp: 10000 up to stage 2, then +1500 bp per stage; exported from the package index', () => {
    expect([0, 1, 2, 3, 4, 7].map(summonStageScalingBp)).toEqual([10000, 10000, 10000, 11500, 13000, 17500]);
    expect(api.summonStageScalingBp).toBe(summonStageScalingBp);
  });

  it('mana to all allies raises their mana (never the caster, which is cast-locked)', () => {
    const db = castDb(skill('self', [{ kind: 'mana', amount: [20, 20, 20], area: { shape: 'allAllies' } }]), {}, (input) =>
      addUnit(input, 'squire', 'g1b', { maxMana: 100, startMana: 0 }),
    );
    // Squires are melee and far from the enemy, so they move (no mana) in tick 0.
    const events = eventsOf(
      battle(
        [placed(1, 'caster', at(0, 3)), placed(2, 'squire', at(3, 0)), placed(3, 'squire', at(3, 6))],
        [placed(4, 'turret', at(3, 3))],
      ),
      db,
    );
    expect(events.filter((e) => e.k === 'mana' && e.t === 0)).toEqual([
      { k: 'mana', t: 0, id: 0, value: 0 },
      { k: 'mana', t: 0, id: 1, value: 20 },
      { k: 'mana', t: 0, id: 2, value: 20 },
    ]);
  });

  it('no mana is gained during the cast lock', () => {
    const db = castDb(
      skill('current', [{ kind: 'damage', dmg: 'magic', amount: flat(10), area: { shape: 'target' } }]),
      { range: 1, maxMana: 50, startMana: 50 },
      (input) => addUnit(input, 'brute', 'g1b', { hp: 100000, ad: 200, maxMana: 0, critBp: 0 }),
    );
    const locks: number[][] = [];
    traitHooks.probe = () => ({ afterCast: (ctx, c) => void locks.push([ctx.t, c.castLockUntil, c.busyUntil]) });
    const events = eventsOf(battle([placed(1, 'caster', at(0, 3))], [placed(2, 'brute', at(0, 3))]), db);
    expect(locks[0]).toEqual([0, 10, 10]);
    // The brute's t=0 hit lands at t=4 inside the lock: 200 x 100 / 130 = 153, worth 7 mana, but none is gained.
    expect(events.find((e) => e.k === 'damage' && e.id === 0)).toMatchObject({ t: 4, amount: 153 });
    const mana = events.filter((e) => e.k === 'mana' && e.id === 0);
    expect(mana[0]).toEqual({ k: 'mana', t: 0, id: 0, value: 0 });
    expect(mana.filter((e) => e.t > 0 && e.t < 10)).toEqual([]);
    // From t=10 on mana flows again: the caster's first attack.
    expect(mana[1]).toEqual({ k: 'mana', t: 10, id: 0, value: 10 });
  });

  it('a CC-immune unit is not stunned or frozen', () => {
    const db = castDb(
      skill('current', [{ kind: 'stun', ticks: [40, 40, 40], area: { shape: 'radius', center: 'target', r: 1 } }]),
      { maxMana: 100, startMana: 100 },
      (input) => addUnit(input, 'brute', 'g1b', { hp: 100000, ad: 10, maxMana: 0, critBp: 0 }),
    );
    const frozen: boolean[] = [];
    traitHooks.probe = () => ({
      battleStart: (ctx) => {
        const target = ctx.units[2];
        if (target) target.statuses.ccImmuneUntil = 1000;
      },
      tick: (ctx) => {
        const [, other, target] = ctx.units;
        if (ctx.t === 1 && other && target) frozen.push(ctx.applyStun(target, 30, 'frozen'), ctx.applyStun(other, 5, 'frozen'));
      },
    });
    // Caster (4,3). Target (3,3) id 2 is CC-immune; (3,4) id 1 is next to it and is not.
    const events = eventsOf(battle([placed(1, 'caster', at(0, 3))], [placed(2, 'brute', at(0, 2)), placed(3, 'brute', at(0, 3))]), db);
    expect(events.filter((e) => e.k === 'status' && e.t < 200)).toEqual([
      { k: 'status', t: 0, id: 1, status: 'stun', value: 40, until: 40 },
      { k: 'status', t: 1, id: 1, status: 'frozen', value: 5, until: 6 },
    ]);
    expect(frozen).toEqual([false, true]);
    // The immune target is adjacent to the caster and keeps attacking (every 25 ticks).
    expect(events.some((e) => e.k === 'attack' && e.id === 2 && e.t === 25)).toBe(true);
  });
});

describe('skills: casting, targets and statuses', () => {
  it('casting order: cast event, mana 0, locks, then the effects in order, then afterCast', () => {
    const db = castDb(
      skill('current', [
        { kind: 'damage', dmg: 'true', amount: flat(30), area: { shape: 'target' } },
        { kind: 'mana', amount: [20, 20, 20], area: { shape: 'allAllies' } },
        { kind: 'damage', dmg: 'true', amount: flat(5), area: { shape: 'target' } },
      ]),
    );
    const seen: unknown[] = [];
    traitHooks.probe = () => ({
      afterCast: (ctx, c) => {
        const target = ctx.units[1];
        seen.push([ctx.t, c.mana, c.castLockUntil, c.busyUntil, target?.hp]);
      },
    });
    const events = eventsOf(battle([placed(1, 'caster', at(0, 3))], [placed(2, 'turret', at(0, 3))]), db);
    const i = events.findIndex((e) => e.k === 'cast');
    expect(events.slice(i, i + 4)).toEqual([
      { k: 'cast', t: 0, id: 0, skill: 'caster' },
      { k: 'mana', t: 0, id: 0, value: 0 },
      { k: 'damage', t: 0, id: 1, src: 0, amount: 30, dmg: 'true', crit: false, absorbed: 0 },
      { k: 'damage', t: 0, id: 1, src: 0, amount: 5, dmg: 'true', crit: false, absorbed: 0 },
    ]);
    expect(seen[0]).toEqual([0, 0, 10, 10, 100000 - 35]);
  });

  it("'current' keeps the stored target while it is alive, else falls back to the nearest enemy", () => {
    const db = castDb(skill('current', [{ kind: 'damage', dmg: 'magic', amount: flat(100), area: { shape: 'target' } }]), {
      maxMana: 0,
      startMana: 0,
    });
    traitHooks.probe = () => ({
      tick: (ctx) => {
        const [c, near, far] = ctx.units;
        if (!c || !near || !far || ctx.t > 1) return;
        c.targetId = far.id;
        castSkill(ctx as EngineCtx, c);
        if (ctx.t === 0) ctx.dealDamage(c, far, 1000000, 'true');
      },
    });
    // Caster (4,3); near (3,3) id 1; far (0,3) id 2, killed after the first cast (dead from t=1).
    const events = eventsOf(battle([placed(1, 'caster', at(0, 3))], [placed(2, 'turret', at(0, 3)), placed(3, 'turret', at(3, 3))]), db);
    const magic = events.filter((e) => e.k === 'damage' && e.dmg === 'magic');
    expect(magic.map((e) => (e.k === 'damage' ? [e.t, e.id] : null))).toEqual([
      [0, 2],
      [1, 1],
    ]);
  });

  it('farthest picks the enemy at maximum distance; ties go to the lowest id', () => {
    const db = castDb(skill('farthest', [{ kind: 'damage', dmg: 'magic', amount: flat(100), area: { shape: 'target' } }]));
    // From (4,3): (3,6) id 1 at 4, (2,3) id 2 at 2, (0,5) id 3 at 4, (0,3) id 4 at 4.
    const input = battle(
      [placed(1, 'caster', at(0, 3))],
      [placed(2, 'turret', at(0, 0)), placed(3, 'turret', at(1, 3)), placed(4, 'turret', at(3, 1)), placed(5, 'turret', at(3, 3))],
    );
    expect(damageAt0(eventsOf(input, db), 0).map((e) => e.id)).toEqual([1]);
  });

  it('lowestHpAlly picks the lowest hp x 10000 / maxHp (the caster included); ties go to the lowest id', () => {
    const db = castDb(skill('lowestHpAlly', [{ kind: 'heal', amount: flat(100), area: { shape: 'target' } }]), { hp: 1000 }, (input) => {
      addUnit(input, 'small', 'g1b', { hp: 600, maxMana: 0 });
      addUnit(input, 'big', 'g1b', { hp: 1000, maxMana: 0 });
    });
    const run = (hps: [number, number, number]) => {
      traitHooks.probe = () => ({
        battleStart: (ctx) => {
          hps.forEach((hp, id) => {
            const u = ctx.units[id];
            if (u) u.hp = hp;
          });
        },
      });
      // small (1,0) id 0, big (1,1) id 1, caster (2,3) id 2.
      const input = battle(
        [placed(1, 'small', at(1, 0)), placed(2, 'big', at(1, 1)), placed(3, 'caster', at(2, 3))],
        [placed(4, 'turret', at(3, 3))],
      );
      return eventsOf(input, db)
        .filter((e) => e.k === 'heal' && e.t === 0)
        .map((e) => (e.k === 'heal' ? e.id : -1));
    };
    // 300/600 and 500/1000 tie at 5000: the lower id wins.
    expect(run([300, 500, 1000])).toEqual([0]);
    // 301/600 = 5016 > 5000: big.
    expect(run([301, 500, 1000])).toEqual([1]);
    // The caster itself at 4000.
    expect(run([300, 500, 400])).toEqual([2]);
    // R18(b): a barely hurt caster (9990) among full-hp allies heals itself.
    expect(run([600, 1000, 999])).toEqual([2]);
  });

  it('lowestHpAlly never picks a dying ally (alive flag still set, hp <= 0), even with the lowest ratio', () => {
    const unit = (id: number, hp: number): BattleUnit => ({ id, side: 0, alive: true, hp, maxHp: 1000 }) as BattleUnit;
    const units = [unit(0, 0), unit(1, -20), unit(2, 500), unit(3, 900)];
    expect(lowestHpAlly(units, unit(3, 900))?.id).toBe(2);
  });

  it('densest picks the enemy with the most enemies within 1 hex; ties go to the lowest row, then col', () => {
    const db = castDb(skill('densest', [{ kind: 'damage', dmg: 'magic', amount: flat(100), area: { shape: 'target' } }]));
    // A row of three (2,3) (2,4) (1,4) and a pair (3,0) (3,1): (2,4) id 3 has 3 enemies within 1 hex.
    const cluster = battle(
      [placed(1, 'caster', at(3, 3))],
      [
        placed(2, 'turret', at(0, 5)),
        placed(3, 'turret', at(0, 6)),
        placed(4, 'turret', at(1, 2)),
        placed(5, 'turret', at(1, 3)),
        placed(6, 'turret', at(2, 2)),
      ],
    );
    expect(damageAt0(eventsOf(cluster, db), 0).map((e) => e.id)).toEqual([3]);
    // Two pairs, all at 2: pair (3,6) (3,5) and pair (1,1) (1,0). Lowest row, then col: (1,0) = id 4, not id 1.
    const pairs = battle(
      [placed(1, 'caster', at(3, 3))],
      [placed(2, 'turret', at(0, 0)), placed(3, 'turret', at(0, 1)), placed(4, 'turret', at(2, 5)), placed(5, 'turret', at(2, 6))],
    );
    expect(damageAt0(eventsOf(pairs, db), 0).map((e) => e.id)).toEqual([4]);
  });

  it('leap farthestEnemy lands on the nearest free hex to the farthest enemy (ties go to the lowest id)', () => {
    const db = castDb(
      skill('farthest', [
        { kind: 'leap', to: 'farthestEnemy' },
        { kind: 'damage', dmg: 'magic', amount: flat(100), area: { shape: 'radius', center: 'self', r: 1 } },
      ]),
      // Mana for 100 attacks: no second leap before the end, so the final hex is the landing hex.
      { range: 1, maxMana: 1000, startMana: 1000 },
    );
    // From (4,3): (3,6) id 1, (0,5) id 3 and (0,3) id 4 are all 4 away; id 1 wins. (3,6) is taken, its E and NE
    // neighbours are off the board, so the caster lands W of it on (3,5) and hits only (3,6).
    const input = battle(
      [placed(1, 'caster', at(0, 3))],
      [placed(2, 'turret', at(0, 0)), placed(3, 'turret', at(1, 3)), placed(4, 'turret', at(3, 1)), placed(5, 'turret', at(3, 3))],
    );
    const { result, units } = simulateBattleDebug(input, db);
    const events = result.events ?? [];
    expect(events.find((e) => e.k === 'leap')).toEqual({ k: 'leap', t: 0, id: 0, to: at(3, 5) });
    expect(damageAt0(events, 0).map((e) => e.id)).toEqual([1]);
    expectUniqueOccupancy(events);
    expect(units[0]?.hex).toEqual(at(3, 5));
  });

  it('leap behindTarget uses the target hex as the destination when the hex beyond is off the board', () => {
    const db = castDb(skill('current', [{ kind: 'leap', to: 'behindTarget' }]), { range: 1 });
    // Target on (0,3): one step beyond it is off the board, so land on the first free hex around (0,3): E (0,4).
    const events = eventsOf(battle([placed(1, 'caster', at(3, 3))], [placed(2, 'turret', at(3, 3))]), db);
    expect(events.find((e) => e.k === 'leap')).toEqual({ k: 'leap', t: 0, id: 0, to: at(0, 4) });
  });

  it('heal reduction cuts every heal while active; a weaker or shorter one never overrides it', () => {
    const db = castDb(
      skill('self', [{ kind: 'heal', amount: flat(100), area: { shape: 'allAllies' } }]),
      { maxMana: 100, startMana: 100 },
      (input) => addUnit(input, 'squire', 'g1b', { hp: 1000, maxMana: 0 }),
    );
    const statuses: unknown[] = [];
    traitHooks.probe = () => ({
      battleStart: (ctx) => {
        const [c, a, b] = ctx.units;
        if (!c || !a || !b) return;
        a.hp = 700;
        b.hp = 700;
        applyHealReduction(a, 5000, 100, ctx.t);
        applyHealReduction(a, 3000, 50, ctx.t);
        statuses.push([a.statuses.healReduceBp, a.statuses.healReduceUntil]);
        ctx.schedule(99, () => void ctx.heal(c, a, 100));
        ctx.schedule(100, () => void ctx.heal(c, a, 100));
      },
    });
    // caster (0,3) id 0, squires (3,0) id 1 and (3,6) id 2.
    const events = eventsOf(
      battle(
        [placed(1, 'caster', at(0, 3)), placed(2, 'squire', at(3, 0)), placed(3, 'squire', at(3, 6))],
        [placed(4, 'turret', at(3, 3))],
      ),
      db,
    );
    expect(statuses).toEqual([[5000, 100]]);
    const heals = events.filter((e) => e.k === 'heal' && e.t <= 100).map((e) => (e.k === 'heal' ? [e.t, e.id, e.amount] : null));
    // The caster is at full hp and gets nothing; squire 1 is halved until t=100.
    expect(heals).toEqual([
      [0, 1, 50],
      [0, 2, 100],
      [99, 1, 50],
      [100, 1, 100],
    ]);
  });

  it('team filter: heals never touch enemies and damage never touches allies', () => {
    const db = castDb(
      skill('current', [
        { kind: 'heal', amount: flat(100), area: { shape: 'target' } },
        { kind: 'damage', dmg: 'true', amount: flat(100), area: { shape: 'self' } },
        { kind: 'shield', amount: flat(100), ticks: 50, area: { shape: 'target' } },
      ]),
    );
    traitHooks.probe = () => ({
      battleStart: (ctx) => {
        const enemy = ctx.units[1];
        if (enemy) enemy.hp = 500;
      },
    });
    const events = eventsOf(battle([placed(1, 'caster', at(0, 3))], [placed(2, 'turret', at(0, 3))]), db);
    expect(events.filter((e) => (e.k === 'heal' || e.k === 'damage' || e.k === 'shield') && e.t === 0)).toEqual([]);
  });
});

describe('skills: mirror symmetry between the sides', () => {
  /** The battle with the caster on `side` and the enemies on the other side, same local layout. */
  function oriented(db: ContentDb, side: 0 | 1, caster: PlacedUnit, enemies: PlacedUnit[]) {
    const input = side === 0 ? battle([caster], enemies) : battle(enemies, [caster]);
    const { result, units } = simulateBattleDebug(input, db);
    const casterUnit = units.find((u) => u.iid === caster.iid) as BattleUnit;
    const events = result.events ?? [];
    const hitIids = damageAt0(events, casterUnit.id).map((e) => units[e.id]?.iid);
    const leap = events.find((e) => e.k === 'leap');
    const leapLocal: Hex | null = leap?.k === 'leap' ? toLocal(side, leap.to) : null;
    return { hitIids, leapLocal };
  }

  function expectMirrored(db: ContentDb, caster: PlacedUnit, enemies: PlacedUnit[]) {
    const a = oriented(db, 0, caster, enemies);
    const b = oriented(db, 1, caster, enemies);
    expect(b).toEqual(a);
    return a;
  }

  it('line: a direction tie is broken the same way for both sides', () => {
    const db = castDb(skill('current', [{ kind: 'damage', dmg: 'magic', amount: flat(100), area: { shape: 'line', length: 3 } }]));
    // Target local (1,3) is two hexes off and not on an axis: NE and NW tie for side 0 (NE wins), and the line
    // misses the target. In a fixed board frame side 1 would break the tie to the other side.
    const r = expectMirrored(db, placed(1, 'caster', at(0, 3)), [
      placed(101, 'turret', at(1, 3)),
      placed(102, 'turret', at(1, 4)),
      placed(103, 'turret', at(2, 2)),
    ]);
    expect(r.hitIids).toEqual([103]);
  });

  it('leap behindTarget: the hex beyond the target is mirrored for side 1', () => {
    const db = castDb(skill('current', [{ kind: 'leap', to: 'behindTarget' }]), { range: 1 });
    const r = expectMirrored(db, placed(1, 'caster', at(3, 3)), [placed(201, 'turret', at(0, 3))]);
    // Side 0: battle (2,4) = local (-2, 4) in the caster's frame.
    expect(r.leapLocal).toEqual(at(-2, 4));
  });

  it("densest: the row/col tie-break is read in the caster's frame", () => {
    const db = castDb(skill('densest', [{ kind: 'damage', dmg: 'magic', amount: flat(100), area: { shape: 'target' } }]));
    const r = expectMirrored(db, placed(1, 'caster', at(3, 3)), [
      placed(301, 'turret', at(0, 0)),
      placed(302, 'turret', at(0, 1)),
      placed(303, 'turret', at(2, 5)),
      placed(304, 'turret', at(2, 6)),
    ]);
    expect(r.hitIids).toEqual([304]);
  });
});
