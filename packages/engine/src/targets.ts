import { randInt } from './rng';
import { hasKeyword } from './damage';
import type { Amount, CardDb, EntityId, GameState, MinionState, PlayerId, TargetSpec } from './types';

export interface EffectCtx {
  owner: PlayerId;
  source: EntityId | null;
  chosen?: EntityId;
  host?: EntityId;
  triggerSource?: EntityId;
  cancelled?: boolean;
  /** Board index where a dying minion stood: its death summons appear from here. */
  summonAt?: number;
}

const CHOOSE_SPECS: readonly TargetSpec[] = [
  'chooseAny', 'chooseEnemy', 'chooseMinion', 'chooseEnemyMinion', 'chooseFriendlyMinion', 'chooseFriendlyMachine',
];

export const isChooseSpec = (spec: TargetSpec): boolean => CHOOSE_SPECS.includes(spec);

/** Hero entity ids: player 0 is 1, player 1 is 2. */
export const heroEntity = (p: PlayerId): EntityId => p + 1;
export const heroOwner = (id: EntityId): PlayerId | null => (id === 1 ? 0 : id === 2 ? 1 : null);

export function findMinion(s: GameState, id: EntityId): MinionState | undefined {
  for (const pl of s.players) {
    const m = pl.board.find((x) => x.id === id);
    if (m) return m;
  }
  return undefined;
}

const opp = (p: PlayerId): PlayerId => (1 - p) as PlayerId;

/** Minions a player may pick: enemy stealthed minions are never choosable. */
function pickable(s: GameState, owner: PlayerId, who: 'friendly' | 'enemy' | 'both', db: CardDb): MinionState[] {
  const out: MinionState[] = [];
  for (const p of [owner, opp(owner)] as PlayerId[]) {
    if (who === 'friendly' && p !== owner) continue;
    if (who === 'enemy' && p === owner) continue;
    for (const m of s.players[p].board) {
      if (m.hp <= 0) continue;
      if (p !== owner && hasKeyword(s, m, 'stealth', db)) continue;
      out.push(m);
    }
  }
  return out;
}

function chooseCandidates(s: GameState, spec: TargetSpec, owner: PlayerId, db: CardDb): EntityId[] {
  const ids = (ms: MinionState[]): EntityId[] => ms.map((m) => m.id);
  switch (spec) {
    case 'chooseAny': return [heroEntity(owner), heroEntity(opp(owner)), ...ids(pickable(s, owner, 'both', db))];
    case 'chooseEnemy': return [heroEntity(opp(owner)), ...ids(pickable(s, owner, 'enemy', db))];
    case 'chooseMinion': return ids(pickable(s, owner, 'both', db));
    case 'chooseEnemyMinion': return ids(pickable(s, owner, 'enemy', db));
    case 'chooseFriendlyMinion': return ids(pickable(s, owner, 'friendly', db));
    case 'chooseFriendlyMachine':
      return ids(pickable(s, owner, 'friendly', db).filter((m) => db.card(m.cardId).tribe === 'machine'));
    default: return [];
  }
}

const alive = (s: GameState, ids: EntityId[]): EntityId[] =>
  ids.filter((id) => heroOwner(id) !== null || (findMinion(s, id)?.hp ?? 0) > 0);

function pickRandom(s: GameState, pool: EntityId[]): EntityId[] {
  if (pool.length === 0) return [];
  const [i, next] = randInt(s.rng, pool.length);
  s.rng = next;
  return [pool[i] as EntityId];
}

/** Entities a spec names. Random specs advance s.rng. Dead or missing entities are dropped. */
export function resolveTargets(s: GameState, spec: TargetSpec, ctx: EffectCtx, db: CardDb): EntityId[] {
  const { owner } = ctx;
  const enemy = opp(owner);
  const board = (p: PlayerId): EntityId[] => s.players[p].board.filter((m) => m.hp > 0).map((m) => m.id);
  switch (spec) {
    case 'chooseAny': case 'chooseEnemy': case 'chooseMinion':
    case 'chooseEnemyMinion': case 'chooseFriendlyMinion': case 'chooseFriendlyMachine':
      return ctx.chosen !== undefined && isValidChoice(s, spec, ctx, ctx.chosen, db) ? [ctx.chosen] : [];
    case 'self': return ctx.source === null ? [] : alive(s, [ctx.source]);
    case 'host': return ctx.host === undefined ? [] : alive(s, [ctx.host]);
    case 'triggerSource': return ctx.triggerSource === undefined ? [] : alive(s, [ctx.triggerSource]);
    case 'enemyHero': return [heroEntity(enemy)];
    case 'friendlyHero': return [heroEntity(owner)];
    case 'allEnemyMinions': return board(enemy);
    case 'allMinions': return [...board(owner), ...board(enemy)];
    case 'allOtherFriendlyMinions': return board(owner).filter((id) => id !== ctx.source);
    case 'allEnemies': return [heroEntity(enemy), ...board(enemy)];
    case 'randomEnemyMinion': return pickRandom(s, board(enemy));
    case 'randomEnemy': return pickRandom(s, [heroEntity(enemy), ...board(enemy)]);
  }
}

export function validChoices(s: GameState, spec: TargetSpec, ctx: EffectCtx, db: CardDb): EntityId[] {
  return chooseCandidates(s, spec, ctx.owner, db);
}

export function isValidChoice(s: GameState, spec: TargetSpec, ctx: EffectCtx, target: EntityId, db: CardDb): boolean {
  return chooseCandidates(s, spec, ctx.owner, db).includes(target);
}

export function evalAmount(s: GameState, n: Amount, ctx: EffectCtx): number {
  if (typeof n === 'number') return n;
  const times = n.times ?? 1;
  let base = 0;
  switch (n.per) {
    case 'friendlyMinions': base = s.players[ctx.owner].board.length; break;
    case 'enemyMinions': base = s.players[opp(ctx.owner)].board.length; break;
    case 'partsOnHost': base = ctx.host === undefined ? 0 : (findMinion(s, ctx.host)?.parts.length ?? 0); break;
  }
  return base * times + (n.plus ?? 0);
}
