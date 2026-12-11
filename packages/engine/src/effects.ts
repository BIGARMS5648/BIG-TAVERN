import { dealDamage, heal } from './damage';
import { evalAmount, findMinion, resolveTargets } from './targets';
import type { EffectCtx } from './targets';
import { addHeat, windDown } from './mechanics/machine';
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

function runEffect(s: GameState, fx: Effect, ability: Ability, ctx: EffectCtx, events: GameEvent[], db: CardDb): void {
  const targets = (to: TargetSpec | undefined): EntityId[] => {
    const spec = to ?? ability.target;
    return spec === undefined ? [] : resolveTargets(s, spec, ctx, db);
  };
  const owner = s.players[ctx.owner];
  switch (fx.k) {
    case 'damage': {
      const n = evalAmount(s, fx.n, ctx);
      for (const t of targets(fx.to)) dealDamage(s, t, n, ctx.source, events, db);
      break;
    }
    case 'heal': {
      const n = evalAmount(s, fx.n, ctx);
      for (const t of targets(fx.to)) heal(s, t, n, events);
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
      for (let i = 0; i < fx.n && s.phase !== 'over'; i++) drawCard(s, ctx.owner, events, db);
      break;
    case 'summon': {
      const src = ctx.source === null ? undefined : owner.board.findIndex((m) => m.id === ctx.source);
      const base = ctx.summonAt ?? (src !== undefined && src >= 0 ? src + 1 : owner.board.length);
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
    case 'windDown': for (const t of targets(fx.to)) windDown(s, t, fx.n, events, db); break;
    case 'addHeat': for (const t of targets(fx.to)) addHeat(s, t, fx.n, events, db); break;
    case 'cancelAttack': ctx.cancelled = true; break;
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
  for (const fx of ability.do) {
    // Once a hero is at 0 nothing more resolves, except further damage so that a mutual kill is a draw.
    if (s.phase === 'over' || (s.players.some((pl) => pl.hp <= 0) && fx.k !== 'damage')) return;
    runEffect(s, fx, ability, ctx, events, db);
  }
}
