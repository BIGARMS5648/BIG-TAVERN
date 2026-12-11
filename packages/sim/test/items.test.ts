import { afterEach, describe, expect, it } from 'vitest';
import { simulateBattle } from '../src/battle/sim';
import { itemHooks, traitHooks } from '../src/battle/traits';
import type { BattleEvent, BattleInput, PlacedUnit, StunKind } from '../src/battle/types';
import type { ContentDb, ContentInput, UnitDef } from '../src/content/types';
import { addProbeTrait, addUnit, at, battle, dbWith, eventsOf, placed } from './fixtures';

// These tests run with the real trait and item registries, so they never call clearHookRegistries; the one
// probe trait they register is removed after each test.
afterEach(() => {
  delete traitHooks.probe;
});

type Stats = Partial<UnitDef['stats']>;
type Ev<K extends BattleEvent['k']> = Extract<BattleEvent, { k: K }>;
/** Stats overrides on a g1a clone (its skill: 100 magic damage to the current target), and the unit's traits. */
type UnitSpec = readonly [Stats, string[]?];

const EFFECT_KEYS = [
  'bonusAttackDamage',
  'everyThirdDouble',
  'extraManaOnAttack',
  'manaAfterCast',
  'reflect',
  'startShield',
  'ccImmuneEarly',
  'regen',
  'manaOnCrit',
  'lifesteal',
];

/**
 * Item ids, recipes and effect keys copied from packages/content/src/items.ts. Stats are left out (stats: {}),
 * so each test sees the effect alone; deriveStats adds item stats, and stats.test.ts covers that.
 */
const COMPONENTS = [
  'iron-blade',
  'light-string',
  'star-dust',
  'blue-cup',
  'plate-vest',
  'silver-cloak',
  'thick-belt',
  'gambler-glove',
];
const EFFECT_ITEMS: readonly (readonly [id: string, a: string, b: string, effect: string])[] = [
  ['twin-greatsword', 'iron-blade', 'iron-blade', 'bonusAttackDamage'],
  ['repeater-crossbow', 'iron-blade', 'light-string', 'everyThirdDouble'],
  ['whirlwind-bow', 'light-string', 'light-string', 'extraManaOnAttack'],
  ['bottomless-cup', 'star-dust', 'blue-cup', 'manaAfterCast'],
  ['spiked-mail', 'plate-vest', 'plate-vest', 'reflect'],
  ['rampart-shield', 'plate-vest', 'thick-belt', 'startShield'],
  ['shadow-cloak', 'silver-cloak', 'silver-cloak', 'ccImmuneEarly'],
  ['ox-hide-belt', 'thick-belt', 'thick-belt', 'regen'],
  ['lucky-coin', 'gambler-glove', 'gambler-glove', 'manaOnCrit'],
  ['blood-hook', 'iron-blade', 'thick-belt', 'lifesteal'],
];

/**
 * Never moves (range 10 covers the board), attacks once at t=0 (interval 20000 ticks) for 0 damage,
 * never casts, and takes raw damage.
 */
const DUMMY: Stats = { hp: 100000, ad: 0, armor: 0, mr: 0, range: 10, asMilli: 1, maxMana: 0, critBp: 0 };
/** Range 2: attacks at t = 0, 25, 50, ...; on a foe 1 hex away each hit lands 2 ticks later. Never crits. */
const STRIKER: Stats = { hp: 100000, ad: 100, armor: 0, mr: 0, range: 2, asMilli: 800, maxMana: 0, critBp: 0 };
/** Melee: attacks at t = 0, 25, 50, ...; each hit lands 4 ticks later (t = 4, 29, 54, ...). */
const BRAWLER: Stats = { ...STRIKER, range: 1 };

/** tinyInput + the components and the ten effect items + the probe trait + the given units (g1a clones). */
function itemDb(units: Record<string, UnitSpec>, mod?: (input: ContentInput) => void): ContentDb {
  return dbWith((input) => {
    for (const id of COMPONENTS) {
      input.items.push({ id, name: id, kind: 'component', stats: {}, effect: null, text: 'test' });
    }
    for (const [id, a, b, effect] of EFFECT_ITEMS) {
      input.items.push({ id, name: id, kind: 'completed', from: [a, b], stats: {}, effect, text: 'test' });
    }
    addProbeTrait(input, 'probe');
    mod?.(input);
    for (const [id, [stats, traits = []]] of Object.entries(units)) addUnit(input, id, 'g1a', stats, traits);
  });
}

/** itemDb plus the duelist job (breakpoints [2, 4, 6]) with every eligible hit countered. */
function duelDb(units: Record<string, UnitSpec>): ContentDb {
  return itemDb(units, (input) => {
    input.traits.push({
      id: 'duelist',
      name: 'duelist',
      kind: 'job',
      breakpoints: [2, 4, 6],
      params: { counterBp: [10000, 10000, 10000] },
      text: 'test',
      implemented: true,
    });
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

/** The holder (id 0) at battle (4,3) against one foe (id 1) at (3,3), 1 hex apart. */
function duel(holder: string, items: string[], foe: string, foeItems: string[] = []): BattleInput {
  return battle([placed(1, holder, at(0, 3), 1, items)], [placed(2, foe, at(0, 3), 1, foeItems)]);
}

/** [t, src, target, amount, dmg] of each damage event before `until`. */
function damage(events: readonly BattleEvent[], until: number): (string | number)[][] {
  return only(events, 'damage')
    .filter((e) => e.t < until)
    .map((e) => [e.t, e.src, e.id, e.amount, e.dmg]);
}

/** [t, value] of each mana event of unit `id` before `until`. */
function mana(events: readonly BattleEvent[], id: number, until: number): number[][] {
  return only(events, 'mana')
    .filter((e) => e.id === id && e.t < until)
    .map((e) => [e.t, e.value]);
}

/** A probe tick hook: at tick `t` the unit `killer` deals 1000000 true damage to the unit `victim`. */
function killAt(t: number, victim: string, killer: string): void {
  traitHooks.probe = () => ({
    tick(ctx) {
      const v = ctx.units.find((u) => u.unitId === victim);
      const k = ctx.units.find((u) => u.unitId === killer);
      if (ctx.t === t && v !== undefined && k !== undefined) ctx.dealDamage(k, v, 1000000, 'true');
    },
  });
}

/** A probe battleStart hook: unit 1 deals `amount` true damage to unit 0. */
function hurtAtStart(amount: number): void {
  traitHooks.probe = () => ({
    battleStart(ctx) {
      const [victim, src] = ctx.units;
      if (victim !== undefined && src !== undefined) ctx.dealDamage(src, victim, amount, 'true');
    },
  });
}

describe('item effects: registry', () => {
  it('registers exactly the ten effect keys (stat-only items carry no effect and get no hook)', () => {
    expect(Object.keys(itemHooks).sort()).toEqual([...EFFECT_KEYS].sort());
    for (const key of EFFECT_KEYS) expect(typeof itemHooks[key], key).toBe('function');
  });
});

describe('bonusAttackDamage (twin-greatsword)', () => {
  const db = itemDb({
    striker: [STRIKER],
    longStriker: [{ ...STRIKER, range: 4 }],
    dummy: [DUMMY],
    prober: [DUMMY, ['probe']],
  });
  const hits = (items: string[]): (string | number)[][] =>
    damage(eventsOf(duel('striker', items, 'dummy'), db), 60).filter(([, src]) => src === 0);

  it('+1500bp on each basic hit the holder fires; two copies add up to +3000bp', () => {
    expect(hits([])).toEqual([
      [2, 0, 1, 100, 'physical'],
      [27, 0, 1, 100, 'physical'],
      [52, 0, 1, 100, 'physical'],
    ]);
    expect(hits(['twin-greatsword'])).toEqual([
      [2, 0, 1, 115, 'physical'],
      [27, 0, 1, 115, 'physical'],
      [52, 0, 1, 115, 'physical'],
    ]);
    expect(hits(['twin-greatsword', 'twin-greatsword'])).toEqual([
      [2, 0, 1, 130, 'physical'],
      [27, 0, 1, 130, 'physical'],
      [52, 0, 1, 130, 'physical'],
    ]);
  });

  it('the extra everyThirdDouble hit gets the bonus too', () => {
    expect(hits(['repeater-crossbow', 'twin-greatsword'])).toEqual([
      [2, 0, 1, 115, 'physical'],
      [27, 0, 1, 115, 'physical'],
      [52, 0, 1, 115, 'physical'],
      [52, 0, 1, 115, 'physical'],
    ]);
  });

  it('follows the shooter: a holder that dies with its shot in flight still adds the bonus (R24 c)', () => {
    // The holder (4,3) shoots the dummy 4 hexes away (battle (0,3), id 3) at t=0; the hit lands at t=8. A side-1
    // probe kills the holder at t=1. A far side-0 dummy (id 1) keeps the battle going.
    killAt(1, 'longStriker', 'prober');
    const run = (items: string[]): (string | number)[][] => {
      const events = eventsOf(
        battle(
          [placed(1, 'longStriker', at(0, 3), 1, items), placed(2, 'dummy', at(3, 6))],
          [placed(3, 'prober', at(3, 0)), placed(4, 'dummy', at(3, 3))],
        ),
        db,
      );
      return [
        ...only(events, 'death').map((e) => ['death', e.t, e.id]),
        ...only(events, 'damage')
          .filter((e) => e.src === 0)
          .map((e) => ['damage', e.t, e.id, e.amount]),
      ];
    };
    expect(run([])).toEqual([
      ['death', 1, 0],
      ['damage', 8, 3, 100],
    ]);
    expect(run(['twin-greatsword'])).toEqual([
      ['death', 1, 0],
      ['damage', 8, 3, 115],
    ]);
  });
});

describe('everyThirdDouble (repeater-crossbow)', () => {
  const db = itemDb({
    striker: [{ ...STRIKER, maxMana: 1000 }],
    longStriker: [{ ...STRIKER, range: 4 }],
    dummy: [DUMMY],
    frail: [{ ...DUMMY, hp: 250 }],
    prober: [DUMMY, ['probe']],
    shooter: [{ ...BRAWLER, hp: 60 }],
    wall: [{ ...DUMMY, armor: 100 }],
  });
  const view = (items: string[]) => {
    const events = eventsOf(duel('striker', items, 'dummy'), db);
    return {
      hits: damage(events, 210)
        .filter(([, src]) => src === 0)
        .map(([t, , , amount]) => [t, amount]),
      attacks: only(events, 'attack')
        .filter((e) => e.id === 0 && e.t < 210)
        .map((e) => e.t),
      mana: mana(events, 0, 210),
    };
  };

  it('the 3rd, 6th and 9th attacks each produce two damage events from the holder; no extra attack or mana', () => {
    const plain = view([]);
    expect(plain.hits).toEqual([
      [2, 100],
      [27, 100],
      [52, 100],
      [77, 100],
      [102, 100],
      [127, 100],
      [152, 100],
      [177, 100],
      [202, 100],
    ]);
    const bow = view(['repeater-crossbow']);
    expect(bow.hits).toEqual([
      [2, 100],
      [27, 100],
      [52, 100],
      [52, 100],
      [77, 100],
      [102, 100],
      [127, 100],
      [127, 100],
      [152, 100],
      [177, 100],
      [202, 100],
      [202, 100],
    ]);
    // The extra hit emits no attack event and gives the holder no mana: +10 per attack only.
    expect(bow.attacks).toEqual([0, 25, 50, 75, 100, 125, 150, 175, 200]);
    expect(bow.attacks).toEqual(plain.attacks);
    expect(bow.mana).toEqual([0, 25, 50, 75, 100, 125, 150, 175, 200].map((t, i) => [t, 10 * (i + 1)]));
    expect(bow.mana).toEqual(plain.mana);
  });

  it('two copies count on their own: every 3rd hit strikes twice more', () => {
    expect(view(['repeater-crossbow', 'repeater-crossbow']).hits.slice(0, 5)).toEqual([
      [2, 100],
      [27, 100],
      [52, 100],
      [52, 100],
      [52, 100],
    ]);
  });

  it('no extra hit when the 3rd hit kills the target (skipped at drain)', () => {
    // 250 hp: 100, 100, then the 3rd hit deals the last 50 (R10) and the queued extra hit is dropped.
    const events = eventsOf(duel('striker', ['repeater-crossbow'], 'frail'), db);
    expect(damage(events, 900).filter(([, src]) => src === 0)).toEqual([
      [2, 0, 1, 100, 'physical'],
      [27, 0, 1, 100, 'physical'],
      [52, 0, 1, 50, 'physical'],
    ]);
    expect(only(events, 'death').map((e) => [e.t, e.id])).toEqual([[52, 1]]);
  });

  it('a holder that is disabled when the queued extra hit drains does not strike it (R26)', () => {
    // A side-1 probe stuns the holder when its 3rd hit lands (its hook runs before the item hook); the extra hit
    // is queued after that, and is skipped at drain because the holder is stunned. The control has no stun.
    const run = (stun: boolean): (string | number)[][] => {
      let hits = 0;
      traitHooks.probe = () => ({
        afterBasicHit(ctx, atk) {
          if (!stun || atk.attacker !== ctx.units[0]) return;
          hits += 1;
          if (hits === 3) ctx.applyStun(atk.attacker, 20, 'stun');
        },
      });
      return damage(eventsOf(duel('striker', ['repeater-crossbow'], 'prober'), db), 60)
        .filter(([, src]) => src === 0)
        .map(([t, , , amount]) => [t, amount]);
    };
    expect(run(false)).toEqual([[2, 100], [27, 100], [52, 100], [52, 100]]);
    expect(run(true)).toEqual([[2, 100], [27, 100], [52, 100]]);
  });

  it('a holder that dies with its 3rd shot in flight: the shot lands (R24 c) but strikes no extra hit', () => {
    // The holder (4,3) shoots the dummy 4 hexes away (id 3) at t = 0, 25, 50; hits land at 8, 33, 58. A side-1
    // probe kills the holder at t=51, or at t=59 for the control. A far side-0 dummy (id 1) keeps the battle going.
    const run = (killTick: number): (string | number)[][] => {
      killAt(killTick, 'longStriker', 'prober');
      const events = eventsOf(
        battle(
          [placed(1, 'longStriker', at(0, 3), 1, ['repeater-crossbow']), placed(2, 'dummy', at(3, 6))],
          [placed(3, 'prober', at(3, 0)), placed(4, 'dummy', at(3, 3))],
        ),
        db,
      );
      return [
        ...only(events, 'death').map((e) => ['death', e.t, e.id]),
        ...only(events, 'damage')
          .filter((e) => e.src === 0)
          .map((e) => ['damage', e.t, e.id, e.amount]),
      ];
    };
    expect(run(59)).toEqual([
      ['death', 59, 0],
      ['damage', 8, 3, 100],
      ['damage', 33, 3, 100],
      ['damage', 58, 3, 100],
      ['damage', 58, 3, 100],
    ]);
    expect(run(51)).toEqual([
      ['death', 51, 0],
      ['damage', 8, 3, 100],
      ['damage', 33, 3, 100],
      ['damage', 58, 3, 100],
    ]);
  });

  it('a lethal reflect drained before the extra hit does not stop it: the same hits, in order, on either side', () => {
    // The shooter (iid 1, 60 hp, melee) takes 20 back per hit from the wall's spiked-mail: 40 left after t=4, 20 after
    // t=29. At t=54 the first reflect (a 'target' reaction, R25) drains first and takes it to 0; the extra hit (an
    // 'attacker' reaction) still lands, and its own reflect is skipped (no empty damage).
    const shooterSide = [placed(1, 'shooter', at(0, 3), 1, ['repeater-crossbow'])];
    const wallSide = [placed(2, 'wall', at(0, 3), 1, ['spiked-mail'])];
    const view = (input: BattleInput) => {
      const r = simulateBattle(input, db, { record: true });
      const events = r.events ?? [];
      const iid = iids(events);
      const at54 = events.flatMap((e): string[] => {
        if (e.t !== 54) return [];
        if (e.k === 'damage') return [`damage ${iid(e.src)}->${iid(e.id)} ${e.amount} ${e.dmg}`];
        if (e.k === 'death') return [`death ${iid(e.id)}`];
        return [];
      });
      return { at54, ticks: r.ticks, outcome: r.outcome };
    };
    const expected = ['damage 1->2 50 physical', 'damage 2->1 20 magic', 'damage 1->2 50 physical', 'death 1'];
    expect(view(battle(shooterSide, wallSide))).toEqual({ at54: expected, ticks: 54, outcome: 'side1' });
    expect(view(battle(wallSide, shooterSide))).toEqual({ at54: expected, ticks: 54, outcome: 'side0' });
  });

  it('the extra hit is a counter: a duelist counters every normal hit but never the extra one', () => {
    // The duelist (id 1, battle (3,3), range 1) counters each of the holder's normal hits for 10 and hits once
    // itself at t=4. The second duelist (id 2) stands 5 hexes away; its 0-damage hit lands at t=10.
    const ddb = duelDb({
      striker: [STRIKER],
      duel: [{ ...DUMMY, ad: 10, range: 1 }, ['duelist']],
      duel2: [DUMMY, ['duelist']],
    });
    const events = eventsOf(
      battle(
        [placed(1, 'striker', at(0, 3), 1, ['repeater-crossbow'])],
        [placed(2, 'duel', at(0, 3)), placed(3, 'duel2', at(3, 0))],
      ),
      ddb,
    );
    expect(damage(events, 80)).toEqual([
      [2, 0, 1, 100, 'physical'],
      [2, 1, 0, 10, 'physical'],
      [4, 1, 0, 10, 'physical'],
      [10, 2, 0, 0, 'physical'],
      [27, 0, 1, 100, 'physical'],
      [27, 1, 0, 10, 'physical'],
      // The 3rd hit: its counter, then the extra hit, which nobody counters.
      [52, 0, 1, 100, 'physical'],
      [52, 1, 0, 10, 'physical'],
      [52, 0, 1, 100, 'physical'],
      [77, 0, 1, 100, 'physical'],
      [77, 1, 0, 10, 'physical'],
    ]);
  });
});

describe('extraManaOnAttack (whirlwind-bow)', () => {
  const db = itemDb({ striker: [{ ...STRIKER, maxMana: 1000 }], dummy: [DUMMY] });

  it('+3 mana when each non-counter hit of the holder lands; none for the extra everyThirdDouble hit', () => {
    const run = (items: string[]): BattleEvent[] => eventsOf(duel('striker', items, 'dummy'), db);
    expect(mana(run([]), 0, 80)).toEqual([
      [0, 10],
      [25, 20],
      [50, 30],
      [75, 40],
    ]);
    const withBow = [
      [0, 10],
      [2, 13],
      [25, 23],
      [27, 26],
      [50, 36],
      [52, 39],
      [75, 49],
      [77, 52],
    ];
    expect(mana(run(['whirlwind-bow']), 0, 80)).toEqual(withBow);
    const both = run(['whirlwind-bow', 'repeater-crossbow']);
    expect(damage(both, 80).filter(([t, src]) => t === 52 && src === 0).length).toBe(2);
    expect(mana(both, 0, 80)).toEqual(withBow);
  });
});

describe('manaAfterCast (bottomless-cup)', () => {
  const db = itemDb({ caster: [{ ...STRIKER, maxMana: 30 }], dummy: [DUMMY] });

  it('+15 mana when the cast lock ends (cast tick + 10), not at the cast', () => {
    const run = (items: string[]) => {
      const events = eventsOf(duel('caster', items, 'dummy'), db);
      return {
        mana: mana(events, 0, 120),
        casts: only(events, 'cast')
          .filter((e) => e.t < 120)
          .map((e) => e.t),
      };
    };
    // Attacks at 0, 25, 50 fill the mana; the cast at 51 locks it until 61.
    expect(run([])).toEqual({
      mana: [
        [0, 10],
        [25, 20],
        [50, 30],
        [51, 0],
        [75, 10],
        [100, 20],
      ],
      casts: [51],
    });
    expect(run(['bottomless-cup'])).toEqual({
      mana: [
        [0, 10],
        [25, 20],
        [50, 30],
        [51, 0],
        [61, 15],
        [75, 25],
        [100, 30],
        [101, 0],
        [111, 15],
      ],
      casts: [51, 101],
    });
  });
});

describe('reflect (spiked-mail)', () => {
  const db = itemDb({
    wall: [{ ...DUMMY, armor: 100 }],
    wallHitter: [{ ...DUMMY, armor: 100, ad: 50 }],
    frailWall: [{ ...DUMMY, armor: 100, hp: 150 }],
    brawler: [BRAWLER],
    critBrawler: [{ ...BRAWLER, critBp: 10000 }],
  });

  it('a basic hit on the holder sends 2000bp of its pre-mitigation damage back as magic damage', () => {
    // The wall (armor 100) takes 50 of each 100 hit; the reflect is 2000bp of the 100.
    expect(damage(eventsOf(duel('wall', [], 'brawler'), db), 60)).toEqual([
      [2, 0, 1, 0, 'physical'],
      [4, 1, 0, 50, 'physical'],
      [29, 1, 0, 50, 'physical'],
      [54, 1, 0, 50, 'physical'],
    ]);
    expect(damage(eventsOf(duel('wall', ['spiked-mail'], 'brawler'), db), 60)).toEqual([
      [2, 0, 1, 0, 'physical'],
      [4, 1, 0, 50, 'physical'],
      [4, 0, 1, 20, 'magic'],
      [29, 1, 0, 50, 'physical'],
      [29, 0, 1, 20, 'magic'],
      [54, 1, 0, 50, 'physical'],
      [54, 0, 1, 20, 'magic'],
    ]);
  });

  it('reflects the hit after crit and modifiers: mulBp(raw, BP + bonusBp)', () => {
    // Crit 140, then +1500bp = 161: the wall takes 80, and 32 comes back.
    const events = eventsOf(duel('wall', ['spiked-mail'], 'critBrawler', ['twin-greatsword']), db);
    expect(only(events, 'damage').filter((e) => e.t === 4).map((e) => [e.src, e.id, e.amount, e.dmg, e.crit])).toEqual([
      [1, 0, 80, 'physical', true],
      [0, 1, 32, 'magic', false],
    ]);
  });

  it('never reflects reflect damage, and a 0 reflect is skipped', () => {
    // Both hold spiked-mail. The hitter's one hit (50, t=2) comes back as 10; neither reflect bounces again.
    expect(damage(eventsOf(duel('wallHitter', ['spiked-mail'], 'brawler', ['spiked-mail']), db), 60)).toEqual([
      [2, 0, 1, 50, 'physical'],
      [2, 1, 0, 10, 'magic'],
      [4, 1, 0, 50, 'physical'],
      [4, 0, 1, 20, 'magic'],
      [29, 1, 0, 50, 'physical'],
      [29, 0, 1, 20, 'magic'],
      [54, 1, 0, 50, 'physical'],
      [54, 0, 1, 20, 'magic'],
    ]);
    // The wall's own hit deals 0, so the brawler's spiked-mail sends nothing back (no 0-damage event).
    expect(damage(eventsOf(duel('wall', ['spiked-mail'], 'brawler', ['spiked-mail']), db), 30)).toEqual([
      [2, 0, 1, 0, 'physical'],
      [4, 1, 0, 50, 'physical'],
      [4, 0, 1, 20, 'magic'],
      [29, 1, 0, 50, 'physical'],
      [29, 0, 1, 20, 'magic'],
    ]);
  });

  it('a lethal hit is not reflected (the holder needs hp > 0)', () => {
    const events = eventsOf(duel('frailWall', ['spiked-mail'], 'brawler'), db);
    expect(damage(events, 900).filter(([, src]) => src === 1)).toEqual([
      [4, 1, 0, 50, 'physical'],
      [29, 1, 0, 50, 'physical'],
      [54, 1, 0, 50, 'physical'],
    ]);
    expect(damage(events, 900).filter(([, src]) => src === 0)).toEqual([
      [2, 0, 1, 0, 'physical'],
      [4, 0, 1, 20, 'magic'],
      [29, 0, 1, 20, 'magic'],
    ]);
    expect(only(events, 'death').map((e) => [e.t, e.id])).toEqual([[54, 0]]);
  });

  it('reflects the extra everyThirdDouble hit too', () => {
    // At t=54: the 3rd hit, its reflect (a 'target' reaction), the extra hit (an 'attacker' reaction, R25), and the
    // extra hit's own reflect.
    const events = eventsOf(duel('wall', ['spiked-mail'], 'brawler', ['repeater-crossbow']), db);
    expect(damage(events, 60).filter(([t]) => t === 54)).toEqual([
      [54, 1, 0, 50, 'physical'],
      [54, 0, 1, 20, 'magic'],
      [54, 1, 0, 50, 'physical'],
      [54, 0, 1, 20, 'magic'],
    ]);
  });

  it('reflects counters', () => {
    // The holder (id 0) hits a duelist (id 1) that counters for 10; the counter comes back as 2. The second duelist
    // (id 2, 5 hexes away) hits the holder for 0 at t=10: nothing comes back.
    const ddb = duelDb({
      striker: [STRIKER],
      duel: [{ ...DUMMY, ad: 10, range: 1 }, ['duelist']],
      duel2: [DUMMY, ['duelist']],
    });
    const events = eventsOf(
      battle(
        [placed(1, 'striker', at(0, 3), 1, ['spiked-mail'])],
        [placed(2, 'duel', at(0, 3)), placed(3, 'duel2', at(3, 0))],
      ),
      ddb,
    );
    expect(damage(events, 30)).toEqual([
      [2, 0, 1, 100, 'physical'],
      [2, 1, 0, 10, 'physical'],
      [2, 0, 1, 2, 'magic'],
      [4, 1, 0, 10, 'physical'],
      [4, 0, 1, 2, 'magic'],
      [10, 2, 0, 0, 'physical'],
      [27, 0, 1, 100, 'physical'],
      [27, 1, 0, 10, 'physical'],
      [27, 0, 1, 2, 'magic'],
    ]);
  });

  it('side mirror: reflect, a counter and lifesteal give mirrored results', () => {
    // The holder (iid 1) is a duelist with spiked-mail and hits once at t=2 for 50. The brawler (iid 3, 1000 hp)
    // carries twin-greatsword and blood-hook: each of its hits deals 115, heals it 23, is countered for 50, and
    // comes back as 23. The second duelist (iid 2) hits the brawler for 0 at t=10.
    const ddb = duelDb({
      holder: [{ ...DUMMY, ad: 50, range: 2 }, ['duelist']],
      duel2: [DUMMY, ['duelist']],
      brawler: [{ ...BRAWLER, hp: 1000 }],
    });
    const holderSide: PlacedUnit[] = [placed(1, 'holder', at(0, 3), 1, ['spiked-mail']), placed(2, 'duel2', at(3, 0))];
    const brawlerSide: PlacedUnit[] = [placed(3, 'brawler', at(0, 3), 1, ['twin-greatsword', 'blood-hook'])];
    const view = (input: BattleInput) => {
      const r = simulateBattle(input, ddb, { record: true });
      const events = r.events ?? [];
      const iid = iids(events);
      const log = events.flatMap((e): (string | number | null)[][] => {
        if (e.k === 'damage') return [[e.k, e.t, iid(e.src), iid(e.id), e.amount, e.dmg]];
        if (e.k === 'heal') return [[e.k, e.t, iid(e.src), iid(e.id), e.amount]];
        if (e.k === 'death') return [[e.k, e.t, iid(e.id)]];
        return [];
      });
      return { log, outcome: r.outcome, ticks: r.ticks, survivors: r.survivors };
    };
    const cycle = (t: number): (string | number)[][] => [
      ['damage', t, 3, 1, 115, 'physical'],
      ['heal', t, 3, 3, 23],
      ['damage', t, 1, 3, 50, 'physical'],
      ['damage', t, 1, 3, 23, 'magic'],
    ];
    const expectedEarly = [
      ['damage', 2, 1, 3, 50, 'physical'],
      ...cycle(4),
      ['damage', 10, 2, 3, 0, 'physical'],
      ...cycle(29),
      ...cycle(54),
    ];
    const asSide0 = view(battle(holderSide, brawlerSide));
    const asSide1 = view(battle(brawlerSide, holderSide));
    expect(asSide0.log.filter((e) => (e[1] as number) <= 60)).toEqual(expectedEarly);
    expect(asSide1.log).toEqual(asSide0.log);
    expect(asSide0.log.at(-1)).toEqual(['death', asSide0.ticks, 3]);
    expect([asSide0.outcome, asSide1.outcome]).toEqual(['side0', 'side1']);
    expect(asSide1.ticks).toBe(asSide0.ticks);
    expect(asSide1.survivors).toEqual([asSide0.survivors[1], asSide0.survivors[0]]);
  });

  it('side mirror: a duelist on both sides and an inline rng user keep the rng stream symmetric (R25, M5)', () => {
    // Each side: a back-row prober (iid 1 / 4, attack intervals 25 / 30 ticks) that rolls 50% inline after each of
    // its hits to add 3 true damage, and a front-row duelist (iid 2 / 3) countering 50%. The two probers and the
    // two duelists strike at different ticks (up to t=60), because hits of different sides on one tick are ordered
    // by the per-tick coin, not by the sides.
    // The duelist roll happens inside the queued reaction, so the order of the rolls follows the hits, not the
    // sides: swapping the boards gives the same log by iid, for every seed.
    const db = itemDb(
      {
        prober1: [{ ...STRIKER, asMilli: 800, hp: 100000 }, ['probe']],
        prober2: [{ ...STRIKER, asMilli: 666, hp: 100000 }, ['probe']],
        duelA: [{ ...DUMMY, ad: 40, range: 2 }, ['duelist']],
        duelB: [{ ...DUMMY, ad: 40, range: 1 }, ['duelist']],
      },
      (input) => {
        input.traits.push({
          id: 'duelist',
          name: 'duelist',
          kind: 'job',
          breakpoints: [1, 2, 3],
          params: { counterBp: [5000, 5000, 5000] },
          text: 'test',
          implemented: true,
        });
      },
    );
    traitHooks.probe = (_level, side) => ({
      afterBasicHit(ctx, atk) {
        if (atk.attacker.side !== side || atk.isCounter || !atk.attacker.unitId.startsWith('prober')) return;
        if (ctx.rng.chance(5000)) ctx.dealDamage(atk.attacker, atk.target, 3, 'true');
      },
    });
    const left = [placed(1, 'prober1', at(3, 3)), placed(2, 'duelA', at(0, 3))];
    const right = [placed(3, 'prober2', at(2, 3)), placed(4, 'duelB', at(0, 3))];
    const view = (input: BattleInput) => {
      const events = simulateBattle(input, db, { record: true }).events ?? [];
      const iid = iids(events);
      return events
        .filter((e) => e.t <= 60)
        .flatMap((e): (string | number | null)[][] =>
          e.k === 'damage' ? [[e.t, iid(e.src), iid(e.id), e.amount, e.dmg]] : [],
        )
        .sort((x, y) => (x[0] as number) - (y[0] as number) || JSON.stringify(x).localeCompare(JSON.stringify(y)));
    };
    let counters = 0;
    for (let seed = 1; seed <= 12; seed++) {
      const a = view(battle(left, right, seed));
      expect(view(battle(right, left, seed))).toEqual(a);
      counters += a.filter((e) => e[4] === 'physical' && (e[1] === 2 || e[1] === 4)).length;
    }
    expect(counters).toBeGreaterThan(20);
  });

  it('side mirror: the reflect drains before the extra hit on either side, in the same order (R25)', () => {
    // The leech (iid 1, 1000 hp, melee) carries repeater-crossbow and blood-hook; the wall (iid 2, armor 0) carries
    // spiked-mail. Each hit deals 100 and heals 20; 20 comes back. At t=54 the 3rd hit's reflect (a 'target'
    // reaction) drains before the extra hit (an 'attacker' reaction), so the extra hit's heal is never capped at
    // full hp, on whichever side the leech stands.
    const db = itemDb({ leech: [{ ...BRAWLER, hp: 1000 }], wall: [DUMMY] });
    const leechSide = [placed(1, 'leech', at(0, 3), 1, ['repeater-crossbow', 'blood-hook'])];
    const wallSide = [placed(2, 'wall', at(0, 3), 1, ['spiked-mail'])];
    const view = (input: BattleInput) => {
      const r = simulateBattle(input, db, { record: true });
      const events = r.events ?? [];
      const iid = iids(events);
      const log = events.flatMap((e): (string | number | null)[][] => {
        if (e.k === 'damage') return [[e.k, e.t, iid(e.src), iid(e.id), e.amount, e.dmg]];
        if (e.k === 'heal') return [[e.k, e.t, iid(e.src), iid(e.id), e.amount]];
        if (e.k === 'death') return [[e.k, e.t, iid(e.id)]];
        return [];
      });
      return { log, outcome: r.outcome, ticks: r.ticks, survivors: r.survivors };
    };
    const expectedEarly = [
      ['damage', 2, 2, 1, 0, 'physical'],
      ['damage', 4, 1, 2, 100, 'physical'],
      ['damage', 4, 2, 1, 20, 'magic'],
      ['damage', 29, 1, 2, 100, 'physical'],
      ['heal', 29, 1, 1, 20],
      ['damage', 29, 2, 1, 20, 'magic'],
      ['damage', 54, 1, 2, 100, 'physical'],
      ['heal', 54, 1, 1, 20],
      ['damage', 54, 2, 1, 20, 'magic'],
      ['damage', 54, 1, 2, 100, 'physical'],
      ['heal', 54, 1, 1, 20],
      ['damage', 54, 2, 1, 20, 'magic'],
    ];
    const asSide0 = view(battle(leechSide, wallSide));
    const asSide1 = view(battle(wallSide, leechSide));
    expect(asSide0.log.filter((e) => (e[1] as number) <= 60)).toEqual(expectedEarly);
    expect(asSide1.log).toEqual(asSide0.log);
    expect([asSide0.outcome, asSide1.outcome, asSide0.ticks, asSide1.ticks]).toEqual(['draw', 'draw', 900, 900]);
    expect(asSide1.survivors).toEqual([asSide0.survivors[1], asSide0.survivors[0]]);
  });
});

describe('startShield (rampart-shield)', () => {
  const db = itemDb({ dummy: [DUMMY], brawler: [BRAWLER], light: [{ ...BRAWLER, ad: 40 }] });
  const run = (items: string[], foe: string) => {
    const events = eventsOf(duel('dummy', items, foe), db);
    return {
      shields: only(events, 'shield').map((e) => [e.t, e.id, e.amount, e.until]),
      hits: only(events, 'damage')
        .filter((e) => e.src === 1 && e.t < 200)
        .map((e) => [e.t, e.amount, e.absorbed]),
    };
  };
  const ticks = [4, 29, 54, 79, 104, 129, 154, 179];

  it('a 300 shield for 160 ticks at battle start', () => {
    expect(run([], 'light')).toEqual({ shields: [], hits: ticks.map((t) => [t, 40, 0]) });
    // 7 hits x 40 = 280 absorbed by t=154; the last 20 expires at 160.
    expect(run(['rampart-shield'], 'light')).toEqual({
      shields: [[0, 0, 300, 160]],
      hits: ticks.map((t) => [t, 40, t < 160 ? 40 : 0]),
    });
  });

  it('two copies give two shields: 600 absorbed', () => {
    // The first 6 hits x 100 use both shields up; the 7th (t=154) meets none.
    expect(run(['rampart-shield', 'rampart-shield'], 'brawler')).toEqual({
      shields: [
        [0, 0, 300, 160],
        [0, 0, 300, 160],
      ],
      hits: ticks.map((t, i) => [t, 100, i < 6 ? 100 : 0]),
    });
  });
});

describe('ccImmuneEarly (shadow-cloak)', () => {
  const db = itemDb({ dummy: [DUMMY], prober: [DUMMY, ['probe']] });
  /** A side-1 probe stuns or freezes the holder (id 0) for 20 ticks at each tick in `ats`; `landed` = the results. */
  const run = (items: string[], ats: readonly (readonly [number, StunKind])[]) => {
    const landed: boolean[] = [];
    traitHooks.probe = () => ({
      tick(ctx) {
        const holder = ctx.units[0];
        for (const [t, kind] of ats) {
          if (ctx.t === t && holder !== undefined) landed.push(ctx.applyStun(holder, 20, kind));
        }
      },
    });
    const events = eventsOf(duel('dummy', items, 'prober'), db);
    return { landed, statuses: only(events, 'status').map((e) => [e.t, e.id, e.status, e.value, e.until]) };
  };

  it('a stun at tick 50 is ignored, and one at tick 250 lands', () => {
    const ats = [
      [50, 'stun'],
      [250, 'stun'],
    ] as const;
    expect(run([], ats)).toEqual({
      landed: [true, true],
      statuses: [
        [50, 0, 'stun', 20, 70],
        [250, 0, 'stun', 20, 270],
      ],
    });
    expect(run(['shadow-cloak'], ats)).toEqual({ landed: [false, true], statuses: [[250, 0, 'stun', 20, 270]] });
  });

  it('immune to stun and frozen while t < 200', () => {
    const ats = [
      [199, 'frozen'],
      [200, 'stun'],
    ] as const;
    expect(run([], ats).landed).toEqual([true, true]);
    expect(run(['shadow-cloak'], ats)).toEqual({ landed: [false, true], statuses: [[200, 0, 'stun', 20, 220]] });
  });
});

describe('regen (ox-hide-belt)', () => {
  const db = itemDb({ holder: [{ ...DUMMY, hp: 1000 }], prober: [DUMMY, ['probe']] });

  it('every 20 ticks from t=20 heals 200bp of max hp, capped at max hp', () => {
    // A probe takes the holder to 490 at battle start: 25 heals of 20, then the last 10.
    hurtAtStart(510);
    const heals = (items: string[]): number[][] =>
      only(eventsOf(duel('holder', items, 'prober'), db), 'heal').map((e) => [e.t, e.id, e.src, e.amount]);
    expect(heals([])).toEqual([]);
    expect(heals(['ox-hide-belt'])).toEqual([
      ...Array.from({ length: 25 }, (_, i) => [20 * (i + 1), 0, 0, 20]),
      [520, 0, 0, 10],
    ]);
  });
});

describe('manaOnCrit (lucky-coin)', () => {
  const db = itemDb({
    critter: [{ ...STRIKER, maxMana: 1000, critBp: 10000 }],
    striker: [{ ...STRIKER, maxMana: 1000 }],
    dummy: [DUMMY],
  });
  const run = (unit: string, items: string[]): BattleEvent[] => eventsOf(duel(unit, items, 'dummy'), db);
  const plain = [
    [0, 10],
    [25, 20],
    [50, 30],
    [75, 40],
  ];

  it('+5 mana on each landed non-counter crit of the holder', () => {
    expect(mana(run('critter', []), 0, 80)).toEqual(plain);
    const withCoin = [
      [0, 10],
      [2, 15],
      [25, 25],
      [27, 30],
      [50, 40],
      [52, 45],
      [75, 55],
      [77, 60],
    ];
    expect(mana(run('critter', ['lucky-coin']), 0, 80)).toEqual(withCoin);
    // No crit, no mana.
    expect(mana(run('striker', ['lucky-coin']), 0, 80)).toEqual(plain);
    // The extra everyThirdDouble hit at t=52 crits too, but it is a counter: still 45.
    const both = run('critter', ['lucky-coin', 'repeater-crossbow']);
    expect(only(both, 'damage').filter((e) => e.t === 52 && e.src === 0).map((e) => e.crit)).toEqual([true, true]);
    expect(mana(both, 0, 80)).toEqual(withCoin);
  });
});

describe('lifesteal (blood-hook)', () => {
  const db = itemDb({
    leech: [{ ...STRIKER, hp: 1000, maxMana: 20 }],
    dummy: [DUMMY],
    prober: [DUMMY, ['probe']],
    brawler: [BRAWLER],
  });

  it('heals 2000bp of any damage the holder deals: basic hits and skills', () => {
    // A probe takes the leech to 500 at battle start (+10 mana). It attacks at t=0 (mana 20) and casts at t=1:
    // 100 magic, healed 20. Its hits land at 2, 27 and 52; the next cast is at 51.
    hurtAtStart(500);
    const run = (items: string[]) => {
      const events = eventsOf(duel('leech', items, 'prober'), db);
      return {
        heals: only(events, 'heal')
          .filter((e) => e.t < 60)
          .map((e) => [e.t, e.id, e.src, e.amount]),
        casts: only(events, 'cast')
          .filter((e) => e.t < 60)
          .map((e) => e.t),
      };
    };
    expect(run([])).toEqual({ heals: [], casts: [1, 51] });
    expect(run(['blood-hook'])).toEqual({
      heals: [1, 2, 27, 51, 52].map((t) => [t, 0, 0, 20]),
      casts: [1, 51],
    });
  });

  it('reflect damage counts too', () => {
    // Each 100 hit on the holder comes back as 20, which heals the holder 4.
    const heals = only(eventsOf(duel('dummy', ['spiked-mail', 'blood-hook'], 'brawler'), db), 'heal');
    expect(heals.filter((e) => e.t < 60).map((e) => [e.t, e.id, e.src, e.amount])).toEqual([
      [4, 0, 0, 4],
      [29, 0, 0, 4],
      [54, 0, 0, 4],
    ]);
  });
});
