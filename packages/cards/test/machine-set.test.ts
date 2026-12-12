import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { applyAction, IllegalAction } from '@big-tavern/engine';
import type { Action, ActionResult, CardDef, GameState, PlayerId } from '@big-tavern/engine';
import { idOf, scenario } from '@big-tavern/engine/testing';
import { DB, HEROES, MACHINE, expectedBudget, renderHeroText, statBudget } from '../src/index';

const count = <T>(xs: T[], key: (x: T) => string | undefined): Record<string, number> => {
  const out: Record<string, number> = {};
  for (const x of xs) {
    const k = String(key(x));
    out[k] = (out[k] ?? 0) + 1;
  }
  return out;
};

/** Deck filler so turn-start draws never hit fatigue. */
const FILLER: string[] = Array<string>(5).fill('mc-rivet-gun-shot');
/** Hero entity ids: player 0's hero is 1, player 1's is 2. */
const HERO_0 = 1;
const HERO_1 = 2;

const act = (s: GameState, a: Action): ActionResult => applyAction(s, a, DB);
/** The active player plays hand card `i`, at `target` if given. */
const play = (s: GameState, i: number, target?: number): ActionResult =>
  act(s, { t: 'play', p: s.active, card: idOf(s, s.active, 'hand', i), target });
const attack = (s: GameState, attacker: number, target: number): ActionResult => act(s, { t: 'attack', p: s.active, attacker, target });
const endTurn = (s: GameState): GameState => act(s, { t: 'endTurn', p: s.active }).state;
const cardIds = (s: GameState, p: PlayerId): string[] => s.players[p].board.map((m) => m.cardId);

describe('the machine set', () => {
  it('has 30 cards with the agreed composition', () => {
    expect(MACHINE).toHaveLength(30);
    expect(count(MACHINE, c => c.rarity)).toEqual({ common: 13, rare: 9, epic: 5, legendary: 3 });
    expect(count(MACHINE, c => c.arch)).toEqual({ build: 8, windup: 8, overheat: 8, core: 6 });
    expect(MACHINE.filter(c => c.type === 'trap')).toHaveLength(2);
    expect(MACHINE.filter(c => c.cost <= 2).length).toBeGreaterThanOrEqual(8);
    expect(MACHINE.filter(c => c.cost >= 6).length).toBeLessThanOrEqual(6);
    expect(new Set(MACHINE.map(c => c.id)).size).toBe(30);
  });
  it('renders every card text cleanly and keeps vanilla minions on budget', () => {
    for (const c of MACHINE) { const t = DB.card(c.id).text!; expect(t).not.toMatch(/undefined|NaN|\n\n/); }
    for (const c of MACHINE.filter(c => c.type === 'minion' && !c.abilities?.length)) expect(Math.abs(statBudget(c) - expectedBudget(c.cost))).toBeLessThanOrEqual(1);
  });
  it('every machine card has a behaviour test in this file', () => {
    const src = readFileSync(new URL(import.meta.url), 'utf8');
    for (const c of MACHINE) expect(src.includes(`'${c.id}'`), c.id).toBe(true);
  });
  it('meets the per-archetype minimums of the brief', () => {
    const of = (arch: string) => MACHINE.filter((c) => c.arch === arch);
    const has = (c: CardDef, on: string) => (c.abilities ?? []).some((ab) => ab.on === on);
    const uses = (c: CardDef, k: string) => (c.abilities ?? []).some((ab) => ab.do.some((fx) => fx.k === k));
    const build = of('build');
    expect(build.filter((c) => c.type === 'equipment' && c.equip?.part).length).toBeGreaterThanOrEqual(4);
    expect(build.filter((c) => c.type === 'minion' && c.tribe === 'machine' && has(c, 'complete')).length).toBeGreaterThanOrEqual(3);
    const windup = of('windup');
    expect(windup.filter((c) => c.type === 'minion' && c.windup !== undefined).length).toBeGreaterThanOrEqual(5);
    expect(windup.filter((c) => uses(c, 'windDown')).length).toBeGreaterThanOrEqual(2);
    const overheat = of('overheat');
    expect(overheat.filter((c) => c.type === 'minion' && c.overheat !== undefined).length).toBeGreaterThanOrEqual(5);
    expect(overheat.filter((c) => uses(c, 'addHeat')).length).toBeGreaterThanOrEqual(1);
    const core = of('core');
    const targetedRemoval = core.filter((c) => c.type === 'spell' && (c.abilities ?? []).some((ab) =>
      ab.target === 'chooseEnemyMinion' && ab.do.some((fx) => fx.k === 'damage' || fx.k === 'destroy')));
    expect(targetedRemoval.length).toBeGreaterThanOrEqual(1);
    expect(core.filter((c) => uses(c, 'draw')).length).toBeGreaterThanOrEqual(1);
    expect(core.filter((c) => c.type === 'minion' && c.cost >= 1 && c.cost <= 2).length).toBeGreaterThanOrEqual(2);
    expect(new Set(MACHINE.filter((c) => c.rarity === 'legendary').map((c) => c.arch))).toEqual(new Set(['build', 'windup', 'overheat']));
  });
  it('gives every minion the machine tribe except the tinkers who build machines', () => {
    const tinkers = MACHINE.filter((c) => c.type === 'minion' && c.tribe === undefined).map((c) => c.id);
    expect(tinkers.sort()).toEqual(['mc-eccentric-clockmaker', 'mc-steam-mender', 'mc-wandering-inventor']);
    for (const c of MACHINE.filter((c) => c.type === 'minion' && !tinkers.includes(c.id))) expect(c.tribe, c.id).toBe('machine');
    for (const c of MACHINE) expect(c.faction, c.id).toBe('machine');
  });
  it('keeps the two fixed anchors exact', () => {
    expect(DB.card('mc-brass-windup-knight')).toMatchObject({ name: '놋쇠 태엽기사', type: 'minion', rarity: 'epic', cost: 4, atk: 4, hp: 5, tribe: 'machine', windup: 2 });
    expect(DB.card('mc-brass-windup-knight').text).toBe('**태엽 2**\n**깨어날 때**: 무작위 적 손님 하나에게 피해 4를 줍니다.');
    expect(DB.card('mc-steam-mender')).toMatchObject({ name: '증기 수리공', type: 'minion', rarity: 'common', cost: 2, atk: 2, hp: 3 });
    expect(DB.card('mc-steam-mender').text).toBe('**등장**: 내 기계 하나에게 +1/+1을 줍니다.');
  });
});

describe('tokens and the machine hero', () => {
  it("'tok-welcome' gives one coin this turn", () => {
    const s = scenario(DB).coins(0, 0).hand(0, ['tok-welcome']).build();
    expect(play(s, 0).state.players[0].coins).toBe(1);
  });
  it("'tok-cog' is a 1/1 machine that can take a part", () => {
    const s = scenario(DB).coins(0, 1).hand(0, ['mc-spyglass-lens']).deck(0, FILLER).board(0, ['tok-cog']).build();
    expect(s.players[0].board[0]).toMatchObject({ atk: 1, hp: 1 });
    expect(play(s, 0, idOf(s, 0, 'board', 0)).state.players[0].board[0]).toMatchObject({ atk: 2, hp: 2, parts: ['mc-spyglass-lens'] });
  });
  it("'hero-machine' summons a cog for 2 coins, once per turn", () => {
    expect(renderHeroText(HEROES[0]!, DB)).toBe('톱니 조각을 소환합니다.');
    const s = scenario(DB).coins(0, 4).build();
    const r = act(s, { t: 'heroAbility', p: 0 });
    expect(cardIds(r.state, 0)).toEqual(['tok-cog']);
    expect(r.state.players[0].coins).toBe(2);
    expect(() => act(r.state, { t: 'heroAbility', p: 0 })).toThrow(IllegalAction);
  });
});

describe('build (조립)', () => {
  it("'mc-prototype-one' draws 2 when its third part completes it", () => {
    const s = scenario(DB).coins(0, 9).hand(0, ['mc-copper-shield-plate']).deck(0, FILLER)
      .board(0, [{ cardId: 'mc-prototype-one', parts: ['mc-copper-shield-plate', 'mc-copper-shield-plate'] }]).build();
    const host = idOf(s, 0, 'board', 0);
    const r = play(s, 0, host);
    expect(r.events).toContainEqual({ e: 'complete', minion: host });
    expect(r.state.players[0].hand).toHaveLength(2);
  });
  it("'mc-crank-generator' gives every other friendly minion +2/+2 on completion", () => {
    const s = scenario(DB).coins(0, 9).hand(0, ['mc-copper-shield-plate'])
      .board(0, [{ cardId: 'mc-crank-generator', parts: ['mc-copper-shield-plate', 'mc-copper-shield-plate'] }, 'tok-cog', 'mc-steam-mender']).build();
    const r = play(s, 0, idOf(s, 0, 'board', 0));
    const [gen, cog, mender] = r.state.players[0].board;
    expect(gen).toMatchObject({ atk: 3, hp: 7 }); // only the part's +1/+2
    expect(cog).toMatchObject({ atk: 3, hp: 3 });
    expect(mender).toMatchObject({ atk: 4, hp: 5 });
  });
  it("'mc-unfinished-masterwork' destroys every enemy minion on completion, not before", () => {
    const s = scenario(DB).coins(0, 9).hand(0, ['mc-copper-shield-plate', 'mc-copper-shield-plate'])
      .board(0, [{ cardId: 'mc-unfinished-masterwork', parts: ['mc-spyglass-lens'] }])
      .board(1, ['mc-runaway-locomotive', 'mc-sentry-automaton']).build();
    const host = idOf(s, 0, 'board', 0);
    const second = play(s, 0, host).state;
    expect(second.players[1].board).toHaveLength(2);
    const third = play(second, 0, host);
    expect(third.state.players[1].board).toHaveLength(0);
    expect(third.state.players[0].board[0]).toMatchObject({ cardId: 'mc-unfinished-masterwork', atk: 4, hp: 11 });
  });
  it("'mc-spyglass-lens' adds +1/+1 and draws a card", () => {
    const s = scenario(DB).coins(0, 1).hand(0, ['mc-spyglass-lens']).deck(0, FILLER).board(0, ['mc-prototype-one']).build();
    const r = play(s, 0, idOf(s, 0, 'board', 0));
    expect(r.state.players[0].board[0]).toMatchObject({ atk: 2, hp: 4 });
    expect(r.state.players[0].hand.map((c) => c.cardId)).toEqual(['mc-rivet-gun-shot']);
  });
  it("'mc-copper-shield-plate' costs 1 and adds +1/+2 and a shield that soaks the next hit", () => {
    const s = scenario(DB).coins(0, 1).hand(0, ['mc-copper-shield-plate']).deck(0, FILLER).deck(1, FILLER)
      .board(0, ['tok-cog']).board(1, ['mc-runaway-locomotive']).build();
    const after = play(s, 0, idOf(s, 0, 'board', 0)).state;
    expect(after.players[0].board[0]).toMatchObject({ atk: 2, hp: 3, keywords: ['shield'] });
    const theirs = endTurn(after);
    const r = attack(theirs, idOf(theirs, 1, 'board', 0), idOf(theirs, 0, 'board', 0));
    expect(r.state.players[0].board[0]).toMatchObject({ hp: 3, keywords: [] });
  });
  it("'mc-spiral-drill' hits a random enemy minion for twice the parts on its host", () => {
    const s = scenario(DB).coins(0, 9).hand(0, ['mc-spiral-drill', 'mc-spiral-drill'])
      .board(0, ['tok-cog', { cardId: 'tok-cog', parts: ['mc-spyglass-lens', 'mc-spyglass-lens'] }])
      .board(1, ['mc-runaway-locomotive']).build();
    const first = play(s, 0, idOf(s, 0, 'board', 0)).state; // 1 part: 2 damage
    expect(first.players[1].board[0]!.hp).toBe(4);
    expect(first.players[0].board[0]).toMatchObject({ atk: 3, hp: 2 });
    const third = play(first, 0, idOf(first, 0, 'board', 1)); // 3 parts: 6 damage
    expect(third.state.players[1].board).toHaveLength(0);
  });
  it("'mc-ironclad-hull' adds +3/+4 and guard, so the enemy must attack the host", () => {
    const s = scenario(DB).coins(0, 4).hand(0, ['mc-ironclad-hull']).deck(0, FILLER).deck(1, FILLER)
      .board(0, ['tok-cog']).board(1, ['mc-runaway-locomotive']).build();
    const after = play(s, 0, idOf(s, 0, 'board', 0)).state;
    expect(after.players[0].board[0]).toMatchObject({ atk: 4, hp: 5, keywords: ['guard'] });
    const theirs = endTurn(after);
    expect(() => attack(theirs, idOf(theirs, 1, 'board', 0), HERO_0)).toThrow(IllegalAction);
  });
  it("'mc-wandering-inventor' puts a spiral drill in hand and is a tinker, not a machine", () => {
    const s = scenario(DB).coins(0, 3).hand(0, ['mc-wandering-inventor']).build();
    const r = play(s, 0);
    expect(r.state.players[0].hand.map((c) => c.cardId)).toEqual(['mc-spiral-drill']);
    expect(DB.card('mc-wandering-inventor').tribe).toBeUndefined();
  });
});

describe('windup (태엽)', () => {
  it("'mc-desk-alarm-clock' is a 2/3 that winds every other friendly minion down 1 when it wakes", () => {
    const s = scenario(DB, { active: 1 }).deck(0, FILLER).deck(1, FILLER)
      .board(0, [{ cardId: 'mc-desk-alarm-clock', windup: 1 }, { cardId: 'mc-sentry-automaton', windup: 2 }]).build();
    expect(s.players[0].board[0]).toMatchObject({ atk: 2, hp: 3 });
    const r = act(s, { t: 'endTurn', p: 1 });
    // the alarm's wake takes the sentry from 2 to 1, then its own tick wakes it a turn early
    expect(r.state.players[0].board.map((m) => m.windup)).toEqual([null, null]);
    expect(r.events.filter((e) => e.e === 'wake')).toHaveLength(2);
  });
  it("'mc-sentry-automaton' guards while it sleeps one turn", () => {
    const s = scenario(DB).coins(0, 2).hand(0, ['mc-sentry-automaton']).deck(0, FILLER).deck(1, FILLER)
      .board(1, ['mc-runaway-locomotive']).build();
    const after = play(s, 0).state;
    expect(after.players[0].board[0]).toMatchObject({ atk: 2, hp: 4, windup: 1, keywords: ['guard'] });
    const theirs = endTurn(after);
    expect(() => attack(theirs, idOf(theirs, 1, 'board', 0), HERO_0)).toThrow(IllegalAction);
    expect(endTurn(theirs).players[0].board[0]!.windup).toBeNull(); // awake at the start of my next turn
    const r = attack(theirs, idOf(theirs, 1, 'board', 0), idOf(theirs, 0, 'board', 0));
    expect(r.state.players[0].board).toHaveLength(0); // 7 damage against 4 health
  });
  it("'mc-punchcard-calculator' draws 2 when it wakes", () => {
    const s = scenario(DB, { active: 1 }).deck(0, FILLER).deck(1, FILLER).board(0, [{ cardId: 'mc-punchcard-calculator', windup: 1 }]).build();
    const r = act(s, { t: 'endTurn', p: 1 });
    expect(r.state.players[0].board[0]!.windup).toBeNull();
    expect(r.state.players[0].hand).toHaveLength(3); // 2 from the wake, 1 from the turn
  });
  it("'mc-brass-windup-knight' sleeps two turns then deals 4", () => {
    let s = scenario(DB).coins(0, 4, 4).hand(0, ['mc-brass-windup-knight']).deck(0, FILLER).deck(1, FILLER)
      .board(1, ['mc-runaway-locomotive']).build();
    s = play(s, 0).state;
    s = endTurn(endTurn(s));
    expect(s.players[0].board[0]!.windup).toBe(1);
    expect(s.players[1].board[0]!.hp).toBe(6);
    s = endTurn(endTurn(s));
    expect(s.players[0].board[0]!.windup).toBeNull();
    expect(s.players[1].board[0]!.hp).toBe(2);
  });
  it("'mc-pendulum-crusher' deals 2 to every enemy minion when it wakes", () => {
    const s = scenario(DB, { active: 1 }).deck(0, FILLER).deck(1, FILLER).board(0, [{ cardId: 'mc-pendulum-crusher', windup: 1 }])
      .board(1, ['mc-runaway-locomotive', { cardId: 'mc-sentry-automaton', windup: null }]).build();
    const r = act(s, { t: 'endTurn', p: 1 });
    expect(r.state.players[1].board.map((m) => m.hp)).toEqual([4, 2]);
    expect(r.state.players[1].hp).toBe(30);
  });
  it("'mc-wind-the-spring' winds a machine down 2 and draws a card", () => {
    const s = scenario(DB).coins(0, 1).hand(0, ['mc-wind-the-spring']).deck(0, FILLER).board(0, [{ cardId: 'mc-sentry-automaton', windup: 2 }]).build();
    const r = play(s, 0, idOf(s, 0, 'board', 0));
    expect(r.state.players[0].board[0]!.windup).toBeNull();
    expect(r.state.players[0].hand).toHaveLength(1);
  });
  it("'mc-eccentric-clockmaker' winds a machine down 2 and is a tinker", () => {
    const s = scenario(DB).coins(0, 3).hand(0, ['mc-eccentric-clockmaker']).board(0, [{ cardId: 'mc-punchcard-calculator', windup: 2 }]).deck(0, FILLER).build();
    const r = play(s, 0, idOf(s, 0, 'board', 0));
    expect(r.state.players[0].board[0]!.windup).toBeNull();
    expect(r.state.players[0].hand).toHaveLength(2); // the calculator woke and drew
    expect(DB.card('mc-eccentric-clockmaker').tribe).toBeUndefined();
  });
  it("'mc-dawn-clock-tower' wakes every sleeper at once and gives the others +2 attack this turn", () => {
    const s = scenario(DB).coins(0, 6).hand(0, ['mc-dawn-clock-tower'])
      .board(0, [{ cardId: 'mc-sentry-automaton', windup: 2 }, { cardId: 'mc-brass-windup-knight', windup: 2 }])
      .board(1, ['mc-runaway-locomotive']).build();
    const r = play(s, 0);
    const [sentry, knight, tower] = r.state.players[0].board;
    expect([sentry!.windup, knight!.windup]).toEqual([null, null]);
    expect(r.state.players[1].board[0]!.hp).toBe(2); // the knight's wake
    expect([sentry!.tempAtk, knight!.tempAtk, tower!.tempAtk]).toEqual([2, 2, 0]);
    expect(attack(r.state, sentry!.id, HERO_1).state.players[1].hp).toBe(26);
  });
});

describe('overheat (과열)', () => {
  it("'mc-little-boiler' blows up for 2 on a random enemy", () => {
    const s = scenario(DB).board(0, [{ cardId: 'mc-little-boiler', heat: 1 }]).build();
    const r = attack(s, idOf(s, 0, 'board', 0), HERO_1);
    expect(r.events.some((e) => e.e === 'explode')).toBe(true);
    expect(r.state.players[1].hp).toBe(26); // 2 from the attack, 2 from the blast (the hero is the only enemy)
    expect(r.state.players[0].board).toHaveLength(0);
  });
  it("'mc-cog-bomb' leaves two cogs when it explodes", () => {
    const s = scenario(DB).board(0, [{ cardId: 'mc-cog-bomb', heat: 1 }]).build();
    const r = attack(s, idOf(s, 0, 'board', 0), HERO_1);
    expect(cardIds(r.state, 0)).toEqual(['tok-cog', 'tok-cog']);
  });
  it("'mc-chain-igniter' hits enemy minions for 1 and heats its neighbours into a chain", () => {
    const s = scenario(DB).board(0, [{ cardId: 'mc-chain-igniter', heat: 1 }, { cardId: 'mc-high-pressure-boiler', heat: 2 }])
      .board(1, ['mc-runaway-locomotive']).build();
    const r = attack(s, idOf(s, 0, 'board', 0), HERO_1);
    expect(r.events.filter((e) => e.e === 'explode')).toHaveLength(2);
    expect(r.state.players[0].board).toHaveLength(0);
    expect(r.state.players[1].board[0]!.hp).toBe(2); // 1 from the igniter, 3 from the boiler
    expect(r.state.players[1].hp).toBe(24); // 3 from the attack, 3 from the boiler
  });
  it("'mc-high-pressure-boiler' deals 3 to every enemy when it explodes", () => {
    const s = scenario(DB).board(0, [{ cardId: 'mc-high-pressure-boiler', heat: 2 }]).board(1, ['mc-runaway-locomotive']).build();
    const r = attack(s, idOf(s, 0, 'board', 0), HERO_1);
    expect(r.state.players[1].hp).toBe(24);
    expect(r.state.players[1].board[0]!.hp).toBe(3);
    expect(r.state.players[0].board).toHaveLength(0);
  });
  it("'mc-runaway-locomotive' is a 7/6 that explodes at its third heat", () => {
    const s = scenario(DB).coins(0, 1).hand(0, ['mc-auto-toolbox']).board(0, [{ cardId: 'mc-runaway-locomotive', heat: 2 }]).build();
    expect(s.players[0].board[0]).toMatchObject({ atk: 7, hp: 6, heatMax: 3 });
    const r = play(s, 0); // playing a machine heats it
    expect(r.events.some((e) => e.e === 'explode')).toBe(true);
    expect(cardIds(r.state, 0)).toEqual(['mc-auto-toolbox', 'tok-cog']);
  });
  it("'mc-shovel-of-coal' heats a machine by 2 for 0 coins", () => {
    const s = scenario(DB).coins(0, 0).hand(0, ['mc-shovel-of-coal', 'mc-shovel-of-coal']).board(0, ['mc-runaway-locomotive', 'mc-little-boiler']).build();
    const once = play(s, 0, idOf(s, 0, 'board', 0)).state;
    expect(once.players[0].board[0]!.heat).toBe(2);
    const r = play(once, 0, idOf(once, 0, 'board', 1));
    expect(cardIds(r.state, 0)).toEqual(['mc-runaway-locomotive']); // the little boiler exploded
    expect(r.state.players[1].hp).toBe(28);
  });
  it("'mc-burst-safety-valve' scalds the attacker for 2 and heats every minion", () => {
    const s = scenario(DB, { active: 1 }).traps(0, ['mc-burst-safety-valve']).board(0, ['mc-runaway-locomotive'])
      .board(1, [{ cardId: 'mc-sentry-automaton', windup: null }]).build();
    const r = attack(s, idOf(s, 1, 'board', 0), HERO_0);
    expect(r.events.some((e) => e.e === 'trapSprung')).toBe(true);
    expect(r.state.players[1].board[0]!.hp).toBe(2);
    expect(r.state.players[0].board[0]!.heat).toBe(1);
    expect(r.state.players[0].hp).toBe(28); // the attack still lands
    expect(r.state.players[0].traps).toHaveLength(0);
  });
  it("'mc-phoenix-furnace' hits enemy minions for 1 and rebuilds itself when it explodes", () => {
    const s = scenario(DB).board(0, [{ cardId: 'mc-phoenix-furnace', heat: 2 }]).board(1, ['mc-runaway-locomotive']).build();
    const old = idOf(s, 0, 'board', 0);
    const r = attack(s, old, HERO_1);
    expect(r.events).toContainEqual({ e: 'explode', minion: old });
    expect(r.state.players[1].board[0]!.hp).toBe(5);
    expect(r.state.players[1].hp).toBe(25); // the furnace's own attack; the blast hits minions only
    expect(r.state.players[0].board).toHaveLength(1);
    expect(r.state.players[0].board[0]).toMatchObject({ cardId: 'mc-phoenix-furnace', heat: 0, atk: 5, hp: 6 });
    expect(r.state.players[0].board[0]!.id).not.toBe(old);
  });
});

describe('core', () => {
  it("'mc-steam-mender' gives a friendly machine +1/+1 and cannot pick a tinker", () => {
    const s = scenario(DB).coins(0, 2).hand(0, ['mc-steam-mender']).board(0, ['mc-wandering-inventor', 'tok-cog']).build();
    expect(() => play(s, 0, idOf(s, 0, 'board', 0))).toThrow(IllegalAction);
    const r = play(s, 0, idOf(s, 0, 'board', 1));
    expect(r.state.players[0].board[1]).toMatchObject({ atk: 2, hp: 2 });
    expect(r.state.players[0].board[2]).toMatchObject({ cardId: 'mc-steam-mender', atk: 2, hp: 3 });
  });
  it("'mc-auto-toolbox' brings a cog with it", () => {
    const s = scenario(DB).coins(0, 1).hand(0, ['mc-auto-toolbox']).build();
    expect(cardIds(play(s, 0).state, 0)).toEqual(['mc-auto-toolbox', 'tok-cog']);
  });
  it("'mc-rivet-gun-shot' deals 3 to an enemy minion", () => {
    const s = scenario(DB).coins(0, 2).hand(0, ['mc-rivet-gun-shot']).board(1, ['mc-runaway-locomotive']).build();
    expect(play(s, 0, idOf(s, 1, 'board', 0)).state.players[1].board[0]!.hp).toBe(3);
  });
  it("'mc-blueprint-bundle' draws 1, or 2 with two machines out", () => {
    const one = scenario(DB).coins(0, 2).hand(0, ['mc-blueprint-bundle']).deck(0, FILLER).board(0, ['tok-cog', 'mc-steam-mender']).build();
    expect(play(one, 0).state.players[0].hand).toHaveLength(1);
    const two = scenario(DB).coins(0, 2).hand(0, ['mc-blueprint-bundle']).deck(0, FILLER).board(0, ['tok-cog', 'tok-cog']).build();
    expect(play(two, 0).state.players[0].hand).toHaveLength(2);
  });
  it("'mc-clamp-trap' cancels an attack and freezes the attacker through its next turn", () => {
    const s = scenario(DB, { active: 1 }).traps(0, ['mc-clamp-trap']).deck(0, FILLER).deck(1, FILLER).board(1, ['mc-runaway-locomotive']).build();
    const loco = idOf(s, 1, 'board', 0);
    const r = attack(s, loco, HERO_0);
    expect(r.state.players[0].hp).toBe(30);
    expect(r.state.players[1].board[0]).toMatchObject({ attacksMade: 1, frozenOnTurn: 5 });
    const next = endTurn(endTurn(r.state));
    expect(() => attack(next, loco, HERO_0)).toThrow(IllegalAction);
  });
  it("'mc-joint-dismantling' destroys an enemy minion only with three machines out", () => {
    const build = (mine: string[]) => scenario(DB).coins(0, 4).hand(0, ['mc-joint-dismantling']).board(0, mine).board(1, ['mc-runaway-locomotive']).build();
    const three = build(['tok-cog', 'tok-cog', 'mc-auto-toolbox']);
    expect(play(three, 0, idOf(three, 1, 'board', 0)).state.players[1].board).toHaveLength(0);
    const tinker = build(['tok-cog', 'tok-cog', 'mc-steam-mender']);
    expect(play(tinker, 0, idOf(tinker, 1, 'board', 0)).state.players[1].board).toHaveLength(1);
  });
});
