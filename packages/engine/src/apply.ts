import { shuffle } from './rng';
import { WELCOME_DRINK } from './db';
import { playCard, useHeroAbility } from './play';
import { borrow, checkHeroDeaths, endTurn, startTurn } from './turn';
import type { Action, ActionResult, CardDb, EntityId, GameEvent, GameState, PlayerId } from './types';

export class IllegalAction extends Error {
  reason: string;
  constructor(reason: string) {
    super(`illegal action: ${reason}`);
    this.name = 'IllegalAction';
    this.reason = reason;
  }
}

export function applyAction(state: GameState, action: Action, db: CardDb): ActionResult {
  if (state.phase === 'over') throw new IllegalAction('game is over');
  const s = structuredClone(state);
  const events: GameEvent[] = [];
  switch (action.t) {
    case 'mulligan':
      mulligan(s, action.p, action.replace, db, events);
      break;
    case 'concede':
      s.phase = 'over';
      s.winner = (1 - action.p) as PlayerId;
      events.push({ e: 'gameOver', winner: s.winner });
      break;
    case 'endTurn':
      requireOwnTurn(s, action.p);
      endTurn(s, events, db);
      break;
    case 'borrow':
      requireOwnTurn(s, action.p);
      borrow(s, events);
      break;
    case 'play':
      requireOwnTurn(s, action.p);
      playCard(s, action.p, action.card, action.pos, action.target, events, db);
      break;
    case 'heroAbility':
      requireOwnTurn(s, action.p);
      useHeroAbility(s, action.p, action.target, events, db);
      break;
    default:
      throw new IllegalAction(`unsupported action: ${action.t}`);
  }
  settle(s, events);
  return { state: s, events };
}

/** Task 5 replaces this with resolveDeaths: remove minions at 0 hp, then check the heroes. */
function settle(s: GameState, events: GameEvent[]): void {
  for (const pl of s.players) {
    const dead = pl.board.filter((m) => m.hp <= 0);
    if (dead.length === 0) continue;
    pl.board = pl.board.filter((m) => m.hp > 0);
    for (const m of dead) {
      pl.graveyard.push(m.cardId);
      events.push({ e: 'death', minion: m.id, cardId: m.cardId });
    }
  }
  checkHeroDeaths(s, events);
}

function requireOwnTurn(s: GameState, p: PlayerId): void {
  if (s.phase !== 'main') throw new IllegalAction('not in main phase');
  if (s.active !== p) throw new IllegalAction('not your turn');
}

function mulligan(s: GameState, p: PlayerId, replace: EntityId[], db: CardDb, events: GameEvent[]): void {
  if (s.phase !== 'mulligan') throw new IllegalAction('not in mulligan phase');
  const pl = s.players[p];
  if (pl.mulliganDone) throw new IllegalAction('mulligan already done');
  const ids = new Set(replace);
  if (ids.size !== replace.length) throw new IllegalAction('duplicate cards in mulligan');
  const out = pl.hand.filter((c) => ids.has(c.id));
  if (out.length !== ids.size) throw new IllegalAction('mulligan card not in hand');
  pl.hand = pl.hand.filter((c) => !ids.has(c.id));
  pl.hand.push(...pl.deck.splice(0, out.length));
  const [deck, rng] = shuffle([...pl.deck, ...out], s.rng);
  pl.deck = deck;
  s.rng = rng;
  pl.mulliganDone = true;
  if (!s.players.every((x) => x.mulliganDone)) return;

  const second = (1 - s.first) as PlayerId;
  s.players[second].hand.push({ id: s.nextId++, cardId: WELCOME_DRINK });
  s.phase = 'main';
  s.turn = 1;
  s.active = s.first;
  startTurn(s, events, db);
}
