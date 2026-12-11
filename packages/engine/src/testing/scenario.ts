import type { CardDb, CardRef, EntityId, GameState, MinionState, PlayerId, TrapState } from '../types';

type BoardSpec = string | (Partial<MinionState> & { cardId: string });

export interface Scenario {
  hero(p: PlayerId, o: { heroId?: string; hp?: number; armor?: number }): Scenario;
  coins(p: PlayerId, coins: number, maxCoins?: number): Scenario;
  hand(p: PlayerId, ids: string[]): Scenario;
  deck(p: PlayerId, ids: string[]): Scenario;
  board(p: PlayerId, specs: BoardSpec[]): Scenario;
  traps(p: PlayerId, ids: string[]): Scenario;
  build(): GameState;
}

export function scenario(db: CardDb, opts: { turn?: number; active?: PlayerId; seed?: number } = {}): Scenario {
  const turn = opts.turn ?? 5;
  const heroDef = db.heroes()[0];
  if (!heroDef) throw new Error('scenario needs at least one hero in the db');
  let nextId = 3;
  const mk = (): [GameState['players'][0], GameState['players'][0]] => {
    const blank = () => ({
      heroId: heroDef.id, hp: 30, armor: 0, abilityUsedOnTurn: null,
      maxCoins: 0, coins: 0, debt: 0, borrowedOnTurn: null,
      deck: [], hand: [], board: [], traps: [], graveyard: [], fatigue: 0, mulliganDone: true,
    });
    return [blank(), blank()];
  };
  const players = mk();
  const refs = (ids: string[]): CardRef[] => ids.map((cardId) => ({ id: nextId++, cardId }));
  const api: Scenario = {
    hero(p, o) {
      const pl = players[p];
      if (o.heroId !== undefined) { db.hero(o.heroId); pl.heroId = o.heroId; }
      if (o.hp !== undefined) pl.hp = o.hp;
      if (o.armor !== undefined) pl.armor = o.armor;
      return api;
    },
    coins(p, coins, maxCoins) {
      players[p].coins = coins;
      players[p].maxCoins = maxCoins ?? Math.max(coins, players[p].maxCoins);
      return api;
    },
    hand(p, ids) { players[p].hand = refs(ids); return api; },
    deck(p, ids) { players[p].deck = refs(ids); return api; },
    board(p, specs) {
      players[p].board = specs.map((spec) => {
        const o = typeof spec === 'string' ? { cardId: spec } : spec;
        const def = db.card(o.cardId);
        const base: MinionState = {
          id: nextId++, cardId: o.cardId, owner: p,
          atk: def.atk ?? 0, hp: def.hp ?? 1, maxHp: def.hp ?? 1, tempAtk: 0,
          keywords: [...(def.keywords ?? [])], attacksMade: 0, playedOnTurn: turn - 1, frozenOnTurn: null,
          windup: def.windup ?? null, heat: def.overheat !== undefined ? 0 : null, heatMax: def.overheat ?? null, parts: [],
        };
        const merged = { ...base, ...o };
        if (o.maxHp === undefined && o.hp !== undefined) merged.maxHp = Math.max(o.hp, base.maxHp);
        return merged;
      });
      return api;
    },
    traps(p, ids) {
      players[p].traps = ids.map((cardId): TrapState => { db.card(cardId); return { id: nextId++, cardId, setOnTurn: turn - 1 }; });
      return api;
    },
    build() {
      return structuredClone({
        rng: (opts.seed ?? 1) >>> 0, turn, active: opts.active ?? 0, first: 0 as PlayerId,
        phase: 'main' as const, winner: null, nextId, players,
      });
    },
  };
  return api;
}

export function idOf(state: GameState, p: PlayerId, zone: 'hand' | 'board' | 'traps' | 'deck', index: number): EntityId {
  const item = state.players[p][zone][index];
  if (!item) throw new Error(`no ${zone}[${index}] for player ${p}`);
  return item.id;
}
