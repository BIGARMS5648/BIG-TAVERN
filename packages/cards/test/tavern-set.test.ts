import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { applyAction, IllegalAction } from '@big-tavern/engine';
import type { Action, ActionResult, CardDef, GameState, PlayerId, TargetSpec } from '@big-tavern/engine';
import { idOf, scenario } from '@big-tavern/engine/testing';
import { DB, HEROES, TAVERN, expectedBudget, renderHeroText, statBudget } from '../src/index';

const count = <T>(xs: T[], key: (x: T) => string | undefined): Record<string, number> => {
  const out: Record<string, number> = {};
  for (const x of xs) {
    const k = String(key(x));
    out[k] = (out[k] ?? 0) + 1;
  }
  return out;
};

/** Deck filler so turn-start draws never hit fatigue. */
const FILLER: string[] = Array<string>(5).fill('tv-mug-toss');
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
const handIds = (s: GameState, p: PlayerId): string[] => s.players[p].hand.map((c) => c.cardId);
/** A minion's attack right now, as combat reads it: this-turn buffs and the tipsy bonus while damaged included. */
const atkOf = (s: GameState, p: PlayerId, i: number): number => {
  const m = s.players[p].board[i]!;
  return m.atk + m.tempAtk + (m.hp < m.maxHp ? (DB.card(m.cardId).whileDamaged?.atk ?? 0) : 0);
};

/** Targets an effect can reach that include the caster's own minions. */
const HITS_FRIENDS: readonly TargetSpec[] = ['self', 'chooseMinion', 'chooseFriendlyMinion', 'chooseAny', 'allMinions', 'allOtherFriendlyMinions'];

describe('the tavern set', () => {
  it('has 30 cards with the agreed composition', () => {
    expect(TAVERN).toHaveLength(30);
    expect(count(TAVERN, c => c.rarity)).toEqual({ common: 13, rare: 9, epic: 5, legendary: 3 });
    expect(count(TAVERN, c => c.arch)).toEqual({ toast: 8, tip: 8, tipsy: 8, core: 6 });
    expect(TAVERN.filter(c => c.type === 'trap')).toHaveLength(2);
    expect(TAVERN.filter(c => c.cost <= 2).length).toBeGreaterThanOrEqual(8);
    expect(TAVERN.filter(c => c.cost >= 6).length).toBeLessThanOrEqual(6);
    expect(new Set(TAVERN.map(c => c.id)).size).toBe(30);
  });
  it('renders every card text cleanly and keeps vanilla minions on budget', () => {
    for (const c of TAVERN) { const t = DB.card(c.id).text!; expect(t).not.toMatch(/undefined|NaN|\n\n/); }
    for (const c of TAVERN.filter(c => c.type === 'minion' && !c.abilities?.length)) expect(Math.abs(statBudget(c) - expectedBudget(c.cost))).toBeLessThanOrEqual(1);
  });
  it('every tavern card has a behaviour test in this file', () => {
    const src = readFileSync(new URL(import.meta.url), 'utf8');
    for (const c of TAVERN) expect(src.includes(`'${c.id}'`), c.id).toBe(true);
  });
  it('meets the per-archetype minimums of the brief', () => {
    const of = (arch: string) => TAVERN.filter((c) => c.arch === arch);
    const uses = (c: CardDef, k: string) => (c.abilities ?? []).some((ab) => ab.do.some((fx) => fx.k === k));
    const toast = of('toast');
    expect(toast.flatMap((c) => c.abilities ?? []).filter((ab) => ab.if?.k === 'toast').length).toBeGreaterThanOrEqual(5);
    const tip = of('tip');
    expect(tip.filter((c) => uses(c, 'tip')).length).toBeGreaterThanOrEqual(4);
    const scalesWithCrowd = (c: CardDef) => (c.abilities ?? []).some((ab) => ab.do.some((fx) =>
      'n' in fx && typeof fx.n === 'object' && fx.n.per === 'friendlyMinions'));
    expect(tip.filter((c) => !uses(c, 'tip') && (scalesWithCrowd(c) || c.cost >= 6)).length).toBeGreaterThanOrEqual(2);
    const tipsy = of('tipsy');
    expect(tipsy.filter((c) => c.type === 'minion' && c.whileDamaged !== undefined).length).toBeGreaterThanOrEqual(5);
    const hurtsFriends = (c: CardDef) => (c.abilities ?? []).some((ab) => ab.do.some((fx) =>
      fx.k === 'damage' && HITS_FRIENDS.includes((fx.to ?? ab.target)!)));
    expect(tipsy.filter(hurtsFriends).length).toBeGreaterThanOrEqual(2);
    expect(new Set(TAVERN.filter((c) => c.rarity === 'legendary').map((c) => c.arch))).toEqual(new Set(['toast', 'tip', 'tipsy']));
  });
  it('ids, faction and tribe follow the set rules', () => {
    for (const c of TAVERN) {
      expect(c.id, c.id).toMatch(/^tv-[a-z0-9-]+$/);
      expect(c.faction, c.id).toBe('tavern');
    }
    for (const c of TAVERN.filter((c) => c.type === 'minion')) expect(c.tribe, c.id).toBe('tavern');
  });
  it('keeps the two fixed anchors exact', () => {
    expect(DB.card('tv-tavern-bouncer')).toMatchObject({ name: '선술집 문지기', type: 'minion', rarity: 'common', cost: 3, atk: 2, hp: 5, keywords: ['guard'] });
    expect(DB.card('tv-tavern-bouncer').text).toBe('**막아서기**\n내 턴이 끝날 때: 이 손님의 체력을 2 회복합니다.');
    expect(DB.card('tv-mug-toss')).toMatchObject({ name: '술잔 던지기', type: 'spell', rarity: 'common', cost: 1 });
    expect(DB.card('tv-mug-toss').abilities).toEqual([{ on: 'cast', target: 'chooseMinion', do: [{ k: 'damage', n: 2 }] }]);
  });
});

describe('the tavern hero', () => {
  it("'hero-tavern' gives a friendly minion +2 attack this turn for 2 coins", () => {
    const hero = HEROES.find((h) => h.id === 'hero-tavern')!;
    expect(hero).toMatchObject({ name: '선술집 단골', faction: 'tavern', abilityCost: 2 });
    expect(renderHeroText(hero, DB)).toBe('내 손님 하나에게 이번 턴 동안 공격력 +2를 줍니다.');
    const s = scenario(DB).hero(0, { heroId: 'hero-tavern' }).coins(0, 2).deck(0, FILLER).deck(1, FILLER).board(0, ['tv-angry-drunk']).build();
    const r = act(s, { t: 'heroAbility', p: 0, target: idOf(s, 0, 'board', 0) });
    expect(r.state.players[0].coins).toBe(0);
    expect(atkOf(r.state, 0, 0)).toBe(3);
    expect(attack(r.state, idOf(s, 0, 'board', 0), HERO_1).state.players[1].hp).toBe(27);
    expect(atkOf(endTurn(r.state), 0, 0)).toBe(1); // gone at the end of the turn
  });
});

describe('toast (건배)', () => {
  it("'tv-pot-boy' gives the others +1 attack this turn with a toast, nothing without", () => {
    const wide = scenario(DB).coins(0, 1).hand(0, ['tv-pot-boy']).board(0, ['tv-angry-drunk', 'tv-old-storyteller']).build();
    const r = play(wide, 0).state;
    expect(r.players[0].board.map((m) => m.tempAtk)).toEqual([1, 1, 0]);
    expect(attack(r, idOf(r, 0, 'board', 0), HERO_1).state.players[1].hp).toBe(28);
    const narrow = scenario(DB).coins(0, 1).hand(0, ['tv-pot-boy']).board(0, ['tv-angry-drunk']).build();
    expect(play(narrow, 0).state.players[0].board.map((m) => m.tempAtk)).toEqual([0, 0]);
  });
  it("'tv-twin-brewers' brings its twin", () => {
    const s = scenario(DB).coins(0, 2).hand(0, ['tv-twin-brewers']).build();
    const r = play(s, 0).state;
    expect(cardIds(r, 0)).toEqual(['tv-twin-brewers', 'tv-twin-brewers']);
    expect(r.players[0].board.map((m) => [m.atk, m.hp])).toEqual([[1, 2], [1, 2]]);
  });
  it("'tv-busy-barmaid' draws a card only with a toast", () => {
    const wide = scenario(DB).coins(0, 2).hand(0, ['tv-busy-barmaid']).deck(0, FILLER).board(0, ['tv-pot-boy', 'tv-pot-boy']).build();
    expect(play(wide, 0).state.players[0].hand).toHaveLength(1);
    const narrow = scenario(DB).coins(0, 2).hand(0, ['tv-busy-barmaid']).deck(0, FILLER).board(0, ['tv-pot-boy']).build();
    expect(play(narrow, 0).state.players[0].hand).toHaveLength(0);
  });
  it("'tv-wandering-bard' gives the others +1/+1 with a toast", () => {
    const wide = scenario(DB).coins(0, 3).hand(0, ['tv-wandering-bard']).board(0, ['tv-pot-boy', 'tv-angry-drunk']).build();
    const r = play(wide, 0).state;
    expect(r.players[0].board.map((m) => [m.atk, m.hp])).toEqual([[2, 3], [2, 4], [2, 3]]);
    const narrow = scenario(DB).coins(0, 3).hand(0, ['tv-wandering-bard']).board(0, ['tv-pot-boy']).build();
    expect(play(narrow, 0).state.players[0].board[0]).toMatchObject({ atk: 1, hp: 2 });
  });
  it("'tv-tavern-chorus' deals 1 to every enemy minion, twice with a toast", () => {
    const build = (mine: string[]) => scenario(DB).coins(0, 3).hand(0, ['tv-tavern-chorus']).board(0, mine)
      .board(1, ['tv-pot-boy', 'tv-bandaged-pit-fighter']).build();
    const narrow = play(build(['tv-pot-boy']), 0).state;
    expect(narrow.players[1].board.map((m) => m.hp)).toEqual([1, 5]);
    const wide = play(build(['tv-pot-boy', 'tv-pot-boy', 'tv-pot-boy']), 0).state;
    expect(cardIds(wide, 1)).toEqual(['tv-bandaged-pit-fighter']);
    expect(wide.players[1].board[0]!.hp).toBe(4);
    expect(wide.players[1].hp).toBe(30);
  });
  it("'tv-veteran-mercenary' becomes a 5/5 guard with a toast", () => {
    const wide = scenario(DB).coins(0, 4).hand(0, ['tv-veteran-mercenary']).board(0, ['tv-pot-boy', 'tv-pot-boy']).build();
    expect(play(wide, 0).state.players[0].board[2]).toMatchObject({ atk: 5, hp: 5, keywords: ['guard'] });
    const narrow = scenario(DB).coins(0, 4).hand(0, ['tv-veteran-mercenary']).build();
    expect(play(narrow, 0).state.players[0].board[0]).toMatchObject({ atk: 4, hp: 4, keywords: [] });
  });
  it("'tv-head-cook' costs 6 and brings two pot boys, which turns on the next toast", () => {
    const s = scenario(DB).coins(0, 7).hand(0, ['tv-head-cook', 'tv-pot-boy']).build();
    const cook = play(s, 0).state;
    expect(cook.players[0].coins).toBe(1);
    expect(cardIds(cook, 0)).toEqual(['tv-head-cook', 'tv-pot-boy', 'tv-pot-boy']);
    const r = play(cook, 0).state;
    expect(r.players[0].board.map((m) => m.tempAtk)).toEqual([1, 1, 1, 0]);
  });
  it("'tv-table-pounding-giant' hits every enemy minion once per friendly minion with a toast", () => {
    const build = (mine: string[]) => scenario(DB).coins(0, 7).hand(0, ['tv-table-pounding-giant']).board(0, mine)
      .board(1, ['tv-bandaged-pit-fighter', 'tv-angry-drunk']).build();
    const wide = play(build(['tv-pot-boy', 'tv-pot-boy', 'tv-pot-boy']), 0).state; // four with the giant
    expect(cardIds(wide, 1)).toEqual(['tv-bandaged-pit-fighter']);
    expect(wide.players[1].board[0]!.hp).toBe(2);
    expect(wide.players[1].hp).toBe(30);
    const narrow = play(build(['tv-pot-boy']), 0).state;
    expect(narrow.players[1].board.map((m) => m.hp)).toEqual([6, 3]);
  });
});

describe('tip (팁)', () => {
  it("'tv-tip-jar' gives 1 coin this turn and draws with a toast", () => {
    const narrow = scenario(DB).coins(0, 0).hand(0, ['tv-tip-jar']).deck(0, FILLER).build();
    const r = play(narrow, 0).state;
    expect(r.players[0].coins).toBe(1);
    expect(r.players[0].hand).toHaveLength(0);
    const wide = scenario(DB).coins(0, 0).hand(0, ['tv-tip-jar']).deck(0, FILLER).board(0, ['tv-pot-boy', 'tv-pot-boy', 'tv-pot-boy']).build();
    expect(play(wide, 0).state.players[0].hand).toHaveLength(1);
  });
  it("'tv-arm-wrestling-bet' hurts a friendly minion for 1 and tips 2", () => {
    const s = scenario(DB).coins(0, 1).hand(0, ['tv-arm-wrestling-bet']).board(0, ['tv-angry-drunk']).board(1, ['tv-pot-boy']).build();
    expect(() => play(s, 0, idOf(s, 1, 'board', 0))).toThrow(IllegalAction);
    const r = play(s, 0, idOf(s, 0, 'board', 0)).state;
    expect(r.players[0].coins).toBe(2);
    expect(r.players[0].board[0]!.hp).toBe(2);
    expect(atkOf(r, 0, 0)).toBe(3); // the angry drunk is now tipsy
  });
  it("'tv-pack-peddler' sells you a tip jar", () => {
    const s = scenario(DB).coins(0, 3).hand(0, ['tv-pack-peddler']).build();
    const r = play(s, 0).state;
    expect(handIds(r, 0)).toEqual(['tv-tip-jar']);
    expect(r.players[0].board[0]).toMatchObject({ atk: 3, hp: 3 });
  });
  it("'tv-high-roller' tips 1 when it arrives", () => {
    const s = scenario(DB).coins(0, 4).hand(0, ['tv-high-roller', 'tv-pot-boy']).build();
    const r = play(s, 0).state;
    expect(r.players[0].coins).toBe(1);
    expect(cardIds(play(r, 0).state, 0)).toEqual(['tv-high-roller', 'tv-pot-boy']);
  });
  it("'tv-ledger-noble' tips 1 at the start of each of my turns", () => {
    const s = scenario(DB, { active: 1 }).coins(0, 0, 4).deck(0, FILLER).deck(1, FILLER).board(0, ['tv-ledger-noble']).build();
    const r = endTurn(s);
    expect(r.players[0]).toMatchObject({ maxCoins: 5, coins: 6 });
  });
  it("'tv-debt-collector' hits an enemy minion once per friendly minion", () => {
    const s = scenario(DB).coins(0, 5).hand(0, ['tv-debt-collector']).board(0, ['tv-pot-boy', 'tv-pot-boy'])
      .board(1, ['tv-bandaged-pit-fighter']).build();
    const r = play(s, 0, idOf(s, 1, 'board', 0)).state; // three with the collector
    expect(r.players[1].board[0]!.hp).toBe(3);
  });
  it("'tv-mercenary-captain' lets every other friendly minion attack at once", () => {
    const s = scenario(DB).coins(0, 7).hand(0, ['tv-angry-drunk', 'tv-mercenary-captain']).build();
    const drunk = play(s, 0).state;
    const drunkId = idOf(drunk, 0, 'board', 0);
    expect(() => attack(drunk, drunkId, HERO_1)).toThrow(IllegalAction);
    const r = play(drunk, 0).state;
    expect(r.players[0].board[0]!.keywords).toEqual(['charge']);
    expect(attack(r, drunkId, HERO_1).state.players[1].hp).toBe(29);
    expect(() => attack(r, idOf(r, 0, 'board', 1), HERO_1)).toThrow(IllegalAction); // the captain itself waits
  });
  it("'tv-disguised-dragon' deals 2 to every enemy", () => {
    const s = scenario(DB).coins(0, 9).hand(0, ['tv-disguised-dragon']).board(1, ['tv-bandaged-pit-fighter', 'tv-pot-boy']).build();
    const r = play(s, 0).state;
    expect(r.players[1].hp).toBe(28);
    expect(cardIds(r, 1)).toEqual(['tv-bandaged-pit-fighter']);
    expect(r.players[1].board[0]!.hp).toBe(4);
    expect(r.players[0].board[0]).toMatchObject({ atk: 7, hp: 7 });
  });
});

describe('tipsy (취기)', () => {
  it("'tv-angry-drunk' hits for 3 while damaged, 1 otherwise", () => {
    const s = scenario(DB).board(0, [{ cardId: 'tv-angry-drunk', hp: 2, maxHp: 3 }, 'tv-angry-drunk']).build();
    expect(attack(s, idOf(s, 0, 'board', 0), HERO_1).state.players[1].hp).toBe(27);
    expect(attack(s, idOf(s, 0, 'board', 1), HERO_1).state.players[1].hp).toBe(29);
  });
  it("'tv-snake-wine-hunter' is poisonous only while damaged", () => {
    const s = scenario(DB).board(0, [{ cardId: 'tv-snake-wine-hunter', hp: 1, maxHp: 2 }, 'tv-snake-wine-hunter'])
      .board(1, ['tv-bandaged-pit-fighter', 'tv-bandaged-pit-fighter']).build();
    const damaged = attack(s, idOf(s, 0, 'board', 0), idOf(s, 1, 'board', 0)).state;
    expect(cardIds(damaged, 1)).toEqual(['tv-bandaged-pit-fighter']);
    const healthy = attack(s, idOf(s, 0, 'board', 1), idOf(s, 1, 'board', 1)).state;
    expect(healthy.players[1].board.map((m) => m.hp)).toEqual([6, 4]);
  });
  it("'tv-bar-brawl' deals 1 to every minion and draws a card", () => {
    const s = scenario(DB).coins(0, 2).hand(0, ['tv-bar-brawl']).deck(0, FILLER).board(0, ['tv-angry-drunk']).board(1, ['tv-bandaged-pit-fighter']).build();
    const r = play(s, 0).state;
    expect(r.players[0].board[0]!.hp).toBe(2);
    expect(r.players[1].board[0]!.hp).toBe(5);
    expect(r.players[0].hand).toHaveLength(1);
    expect(r.players[1].hp).toBe(30);
  });
  it("'tv-bloody-nosed-brawler' bloodies itself and charges in for 4", () => {
    const s = scenario(DB).coins(0, 3).hand(0, ['tv-bloody-nosed-brawler']).build();
    const r = play(s, 0).state;
    expect(r.players[0].board[0]).toMatchObject({ hp: 3, maxHp: 4 });
    expect(attack(r, idOf(r, 0, 'board', 0), HERO_1).state.players[1].hp).toBe(26);
  });
  it("'tv-firewater-sailor' hurts the others for 1, then gives them +1/+1", () => {
    const s = scenario(DB).coins(0, 3).hand(0, ['tv-firewater-sailor']).board(0, ['tv-angry-drunk', 'tv-stubborn-regular']).build();
    const r = play(s, 0).state;
    expect(cardIds(r, 0)).toEqual(['tv-angry-drunk', 'tv-firewater-sailor']); // the 2/1 regular could not take it
    expect(r.players[0].board[0]).toMatchObject({ atk: 2, hp: 3, maxHp: 4 });
    expect(atkOf(r, 0, 0)).toBe(4); // still damaged, so tipsy
    expect(r.players[0].board[1]).toMatchObject({ atk: 2, hp: 3 });
  });
  it("'tv-bandaged-pit-fighter' hits for 5 with lifesteal while damaged", () => {
    const s = scenario(DB).hero(0, { hp: 20 }).board(0, [{ cardId: 'tv-bandaged-pit-fighter', hp: 5, maxHp: 6 }, 'tv-bandaged-pit-fighter']).build();
    const damaged = attack(s, idOf(s, 0, 'board', 0), HERO_1).state;
    expect(damaged.players[1].hp).toBe(25);
    expect(damaged.players[0].hp).toBe(25);
    const healthy = attack(s, idOf(s, 0, 'board', 1), HERO_1).state;
    expect(healthy.players[1].hp).toBe(27);
    expect(healthy.players[0].hp).toBe(20);
  });
  it("'tv-flying-chair' hits every minion for 1 when an enemy attacks", () => {
    const s = scenario(DB, { active: 1 }).traps(0, ['tv-flying-chair']).board(0, ['tv-angry-drunk']).board(1, ['tv-old-storyteller']).build();
    const r = attack(s, idOf(s, 1, 'board', 0), HERO_0);
    expect(r.events.some((e) => e.e === 'trapSprung')).toBe(true);
    expect(r.state.players[0].board[0]!.hp).toBe(2);
    expect(atkOf(r.state, 0, 0)).toBe(3);
    expect(r.state.players[1].board[0]!.hp).toBe(1);
    expect(r.state.players[0].hp).toBe(29); // the attack still lands
    expect(r.state.players[0].traps).toHaveLength(0);
  });
  it("'tv-one-eyed-brawl-king' hits every minion for 1 at my turn end and swings for 7 while damaged", () => {
    const s = scenario(DB).deck(0, FILLER).deck(1, FILLER).board(0, ['tv-one-eyed-brawl-king']).board(1, ['tv-pot-boy']).build();
    expect(atkOf(s, 0, 0)).toBe(4);
    const r = endTurn(s);
    expect(r.players[0].board[0]).toMatchObject({ hp: 7, maxHp: 8 });
    expect(atkOf(r, 0, 0)).toBe(7);
    expect(r.players[1].board[0]!.hp).toBe(1);
  });
});

describe('core', () => {
  it("'tv-mug-toss' deals 2 to any minion, friendly ones included", () => {
    const s = scenario(DB).coins(0, 2).hand(0, ['tv-mug-toss', 'tv-mug-toss']).board(0, ['tv-angry-drunk']).board(1, ['tv-bandaged-pit-fighter']).build();
    const once = play(s, 0, idOf(s, 1, 'board', 0)).state;
    expect(once.players[1].board[0]!.hp).toBe(4);
    const twice = play(once, 0, idOf(once, 0, 'board', 0)).state;
    expect(twice.players[0].board[0]!.hp).toBe(1);
    expect(() => play(scenario(DB).coins(0, 1).hand(0, ['tv-mug-toss']).build(), 0, HERO_1)).toThrow(IllegalAction);
  });
  it("'tv-old-storyteller' draws a card", () => {
    const s = scenario(DB).coins(0, 2).hand(0, ['tv-old-storyteller']).deck(0, FILLER).build();
    expect(handIds(play(s, 0).state, 0)).toEqual(['tv-mug-toss']);
  });
  it("'tv-tavern-bouncer' guards and heals itself 2 at my turn end", () => {
    const s = scenario(DB).deck(0, FILLER).deck(1, FILLER).board(0, [{ cardId: 'tv-tavern-bouncer', hp: 1, maxHp: 5 }]).board(1, ['tv-angry-drunk']).build();
    const theirs = endTurn(s);
    expect(theirs.players[0].board[0]!.hp).toBe(3);
    expect(() => attack(theirs, idOf(theirs, 1, 'board', 0), HERO_0)).toThrow(IllegalAction);
  });
  it("'tv-cellar-trapdoor' deals 3 to a minion the opponent plays", () => {
    const s = scenario(DB, { active: 1 }).traps(0, ['tv-cellar-trapdoor']).coins(1, 4).hand(1, ['tv-bandaged-pit-fighter']).build();
    const r = play(s, 0);
    expect(r.events.some((e) => e.e === 'trapSprung')).toBe(true);
    expect(r.state.players[1].board[0]).toMatchObject({ hp: 3, maxHp: 6 });
    expect(r.state.players[0].traps).toHaveLength(0);
  });
  it("'tv-tankard-juggler' puts two mug tosses in hand", () => {
    const s = scenario(DB).coins(0, 4).hand(0, ['tv-tankard-juggler']).build();
    expect(handIds(play(s, 0).state, 0)).toEqual(['tv-mug-toss', 'tv-mug-toss']);
  });
  it("'tv-stubborn-regular' comes back to hand when it dies", () => {
    const s = scenario(DB).coins(0, 1).hand(0, ['tv-mug-toss']).board(0, ['tv-stubborn-regular']).build();
    const r = play(s, 0, idOf(s, 0, 'board', 0)).state;
    expect(r.players[0].board).toHaveLength(0);
    expect(handIds(r, 0)).toEqual(['tv-stubborn-regular']);
  });
});
