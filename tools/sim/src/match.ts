import { applyAction, createGame, nextU32, viewFor } from '@big-tavern/engine';
import type { Action, EntityId, GameState, PlayerId } from '@big-tavern/engine';
import { chooseAction } from '@big-tavern/ai';
import type { AiLevel } from '@big-tavern/ai';
import { DB } from '@big-tavern/cards';

export type DeckSpec = { hero: string; cards: string[] };
export type MatchResult = { winner: PlayerId | 'draw'; turns: number; first: PlayerId };
export interface MatchOptions { seed: number; decks: [DeckSpec, DeckSpec]; ai: [AiLevel, AiLevel]; first: PlayerId; maxTurns?: number }

/** One seat's AI time: how many decisions it made, their total and the longest one, in milliseconds. */
export interface Thinking { decisions: number; totalMs: number; maxMs: number }

/** A match with what the simulator report needs. Per seat (deck i sits in seat i). */
export interface MatchRecord extends MatchResult {
  /** Ids of the seat's own deck cards that reached its hand (kept in the opening hand or drawn later), each once. */
  drawn: [string[], string[]];
  /** Ids of the seat's own deck cards it played, each once. Cards that effects put in the hand count in neither list. */
  played: [string[], string[]];
  thinking: [Thinking, Thinking];
}

const DEFAULT_MAX_TURNS = 60;
/** A turn with more actions than this means an AI that never ends its turn: a bug, not a long game. */
const MAX_ACTIONS_PER_TURN = 500;

/** AI against AI with the game's card db. A game still running when turn `maxTurns` (default 60) ends is a draw. */
export function playMatch(o: MatchOptions): MatchResult {
  const { winner, turns, first } = recordMatch(o);
  return { winner, turns, first };
}

/** `playMatch` that also records the cards each seat drew and played and how long each AI thought. */
export function recordMatch(o: MatchOptions): MatchRecord {
  const maxTurns = o.maxTurns ?? DEFAULT_MAX_TURNS;
  const [a, b] = o.decks;
  let s: GameState = createGame({ seed: o.seed, decks: [a.cards, b.cards], heroes: [a.hero, b.hero], first: o.first }, DB);
  const own: [Set<EntityId>, Set<EntityId>] = [ownIds(s, 0), ownIds(s, 1)];
  const drawn: [Set<string>, Set<string>] = [new Set(), new Set()];
  const played: [Set<string>, Set<string>] = [new Set(), new Set()];
  const thinking: [Thinking, Thinking] = [{ decisions: 0, totalMs: 0, maxMs: 0 }, { decisions: 0, totalMs: 0, maxMs: 0 }];
  let aiRng = (o.seed ^ 0xa5a5a5a5) >>> 0;

  const decide = (p: PlayerId): Action => {
    const [seed, next] = nextU32(aiRng);
    aiRng = next;
    const start = performance.now();
    const action = chooseAction(viewFor(s, p), DB, o.ai[p], seed);
    const ms = performance.now() - start;
    const t = thinking[p];
    t.decisions += 1;
    t.totalMs += ms;
    t.maxMs = Math.max(t.maxMs, ms);
    return action;
  };
  const apply = (action: Action): void => {
    if (action.t === 'play' && own[action.p].has(action.card)) {
      const ref = s.players[action.p].hand.find((c) => c.id === action.card);
      if (ref) played[action.p].add(ref.cardId);
    }
    s = applyAction(s, action, DB).state;
    if (s.phase === 'mulligan') return; // an opening hand only counts as drawn once it is kept
    for (const p of [0, 1] as const) for (const c of s.players[p].hand) if (own[p].has(c.id)) drawn[p].add(c.cardId);
  };
  const record = (winner: PlayerId | 'draw'): MatchRecord => ({
    winner, turns: s.turn, first: o.first,
    drawn: [[...drawn[0]], [...drawn[1]]], played: [[...played[0]], [...played[1]]], thinking,
  });

  for (const p of [0, 1] as const) apply(decide(p));
  let turn = s.turn;
  let actionsThisTurn = 0;
  while (s.phase === 'main') {
    if (s.turn !== turn) {
      turn = s.turn;
      actionsThisTurn = 0;
    }
    const action = decide(s.active);
    if (action.t === 'endTurn' && s.turn >= maxTurns) return record('draw');
    if (++actionsThisTurn > MAX_ACTIONS_PER_TURN) throw new Error(`seed ${o.seed}: turn ${s.turn} passed ${MAX_ACTIONS_PER_TURN} actions`);
    apply(action);
  }
  if (s.winner === null) throw new Error(`seed ${o.seed}: game ended in phase ${s.phase} without a winner`);
  return record(s.winner);
}

/** Entity ids of the cards p started with (deck and opening hand), so generated cards are told apart. */
function ownIds(s: GameState, p: PlayerId): Set<EntityId> {
  const pl = s.players[p];
  return new Set([...pl.deck, ...pl.hand].map((c) => c.id));
}
