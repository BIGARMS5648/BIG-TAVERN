import { HERO_HEALTH } from './create';
import { evalAmount, findMinion, heroOwner, resolveTargets } from './targets';
import type { EffectCtx } from './targets';
import { addToHand, drawCard } from './turn';
import type { Ability, CardDb, Effect, EntityId, GameEvent, GameState, PlayerId, TargetSpec } from './types';

export const MAX_BOARD = 7;

/** Put a minion on p's board at pos. Returns null (and emits summonFailed) when the board is full. */
export function summon(s: GameState, p: PlayerId, cardId: string, pos: number, events: GameEvent[], db: CardDb): EntityId | null {
  const pl = s.players[p];
  if (pl.board.length >= MAX_BOARD) {
    events.push({ e: 'summonFailed', p, cardId });
    return null;
  }
  const def = db.card(cardId);
  const at = Math.max(0, Math.min(pos, pl.board.length));
  const id = s.nextId++;
  pl.board.splice(at, 0, {
    id, cardId, owner: p,
    atk: def.atk ?? 0, hp: def.hp ?? 1, maxHp: def.hp ?? 1, tempAtk: 0,
    keywords: [...(def.keywords ?? [])], attacksMade: 0, playedOnTurn: s.turn, frozenOnTurn: null,
    windup: def.windup ?? null, heat: def.overheat !== undefined ? 0 : null, heatMax: def.overheat ?? null, parts: [],
  });
  events.push({ e: 'summon', p, minion: id, cardId, pos: at });
  return id;
}

/** Task 5 replaces this with dealDamage (shield, poison, lifesteal, stealth loss). */
function damageEntity(s: GameState, target: EntityId, n: number, source: EntityId | null, events: GameEvent[]): void {
  if (n <= 0) return;
  const hero = heroOwner(target);
  if (hero !== null) {
    const pl = s.players[hero];
    const absorbed = Math.min(pl.armor, n);
    pl.armor -= absorbed;
    pl.hp -= n - absorbed;
  } else {
    const m = findMinion(s, target);
    if (!m) return;
    m.hp -= n;
  }
  events.push({ e: 'damage', target, n, source });
}

function healEntity(s: GameState, target: EntityId, n: number, events: GameEvent[]): void {
  const hero = heroOwner(target);
  let healed: number;
  if (hero !== null) {
    const pl = s.players[hero];
    healed = Math.max(0, Math.min(n, HERO_HEALTH - pl.hp));
    pl.hp += healed;
  } else {
    const m = findMinion(s, target);
    if (!m) return;
    healed = Math.max(0, Math.min(n, m.maxHp - m.hp));
    m.hp += healed;
  }
  if (healed > 0) events.push({ e: 'heal', target, n: healed });
}

function runEffect(s: GameState, fx: Effect, ability: Ability, ctx: EffectCtx, events: GameEvent[], db: CardDb): void {
  const targets = (to: TargetSpec | undefined): EntityId[] => {
    const spec = to ?? ability.target;
    return spec === undefined ? [] : resolveTargets(s, spec, ctx, db);
  };
  const owner = s.players[ctx.owner];
  switch (fx.k) {
    case 'damage': {
      const n = evalAmount(s, fx.n, ctx);
      for (const t of targets(fx.to)) damageEntity(s, t, n, ctx.source, events);
      break;
    }
    case 'heal': {
      const n = evalAmount(s, fx.n, ctx);
      for (const t of targets(fx.to)) healEntity(s, t, n, events);
      break;
    }
    case 'buff':
      for (const t of targets(fx.to)) {
        const m = findMinion(s, t);
        if (!m) continue;
        if (fx.untilTurnEnd) m.tempAtk += fx.atk;
        else { m.atk += fx.atk; m.hp += fx.hp; m.maxHp += fx.hp; }
        events.push({ e: 'buff', target: t, atk: fx.atk, hp: fx.hp });
      }
      break;
    case 'grant':
      for (const t of targets(fx.to)) {
        const m = findMinion(s, t);
        if (m && !m.keywords.includes(fx.keyword)) m.keywords.push(fx.keyword);
      }
      break;
    case 'draw':
      for (let i = 0; i < fx.n; i++) drawCard(s, ctx.owner, events, db);
      break;
    case 'summon': {
      const src = ctx.source === null ? undefined : owner.board.findIndex((m) => m.id === ctx.source);
      const base = src !== undefined && src >= 0 ? src + 1 : owner.board.length;
      for (let i = 0; i < (fx.n ?? 1); i++) summon(s, ctx.owner, fx.card, base + i, events, db);
      break;
    }
    case 'destroy':
      for (const t of targets(fx.to)) {
        const m = findMinion(s, t);
        if (m) m.hp = 0;
      }
      break;
    case 'freeze':
      for (const t of targets(fx.to)) {
        const m = findMinion(s, t);
        if (!m) continue;
        m.frozenOnTurn = s.turn;
        events.push({ e: 'freeze', target: t });
      }
      break;
    case 'armor': owner.armor += fx.n; break;
    case 'tip':
      owner.coins += fx.n; // may exceed 10
      events.push({ e: 'coins', p: ctx.owner, coins: owner.coins, maxCoins: owner.maxCoins, debt: owner.debt });
      break;
    case 'addToHand':
      for (let i = 0; i < (fx.n ?? 1); i++) addToHand(s, ctx.owner, fx.card, events);
      break;
    case 'windDown': break; // Task 7
    case 'addHeat': break; // Task 7
    case 'cancelAttack': break; // Task 6
  }
}

function conditionHolds(s: GameState, ability: Ability, ctx: EffectCtx, db: CardDb): boolean {
  const c = ability.if;
  if (!c) return true;
  if (c.k === 'tribeCount') {
    return s.players[ctx.owner].board.filter((m) => db.card(m.cardId).tribe === c.tribe).length >= c.min;
  }
  return false; // toast: Task 8
}

export function runAbility(s: GameState, ability: Ability, ctx: EffectCtx, events: GameEvent[], db: CardDb): void {
  if (!conditionHolds(s, ability, ctx, db)) return;
  for (const fx of ability.do) runEffect(s, fx, ability, ctx, events, db);
}
