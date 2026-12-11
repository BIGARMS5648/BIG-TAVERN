// Match types only. Every number in match state is an integer; state is plain JSON.
import type { BattleInput, Star } from '../battle/types';
import type { RngState } from '../core/rng';

export type UnitInstance = { iid: number; unitId: string; star: Star; items: string[] };

/** A board hex in the player's local 4x7 layout (row 0 is the front row), or a bench slot. */
export type Loc = { zone: 'board'; row: number; col: number } | { zone: 'bench'; slot: number };

export type PlayerState = {
  seat: number;
  name: string;
  hp: number;
  gold: number;
  xp: number;
  level: number;
  /** PvP only: a win streak counts up from 1, a loss streak (draws included) down from -1. */
  streak: number;
  lastWonPvp: boolean;
  alive: boolean;
  placement: number | null;
  /** board[row][col], 4x7 local. */
  board: (UnitInstance | null)[][];
  bench: (UnitInstance | null)[];
  /** Item inventory (may exceed the loot cap when sold units drop their items). */
  items: string[];
  /** Offered guest ids; each offer is a copy taken out of the pool. */
  shop: (string | null)[];
  locked: boolean;
  /** The 1-1 offer, also taken out of the pool; null once picked. */
  opening: string[] | null;
  gearParts: number;
  /** The last RECENT_OPPONENTS_WINDOW PvP opponents, oldest first (a ghost counts as its owner). */
  recentOpponents: number[];
};

export type MatchPhase = 'opening' | 'prep' | 'battle' | 'ended';

/** A battle of the current round: seat `a` against a seat, a ghost copy of a seat, or the creeps. */
export type PendingBattle = { id: number; a: number; b: number | { ghostOf: number } | 'creeps' };

/** A PvP pairing: seat `a` against seat `b` or a ghost copy of seat `ghostOf`. */
export type Pairing = { a: number; b: number | { ghostOf: number } };

/** A battle to simulate: side 0 is seat `a`, side 1 is `b`. */
export type BattleJob = { id: number; input: BattleInput; a: number; b: number | { ghostOf: number } | 'creeps' };

/** One seat's battle in a round, from that seat's side; `damage` is the hp it lost. */
export type RoundOutcome = { seat: number; result: 'win' | 'loss' | 'draw'; damage: number };

/** What a round did: one outcome per seat alive at its start (ascending seat), and the seats it eliminated. */
export type RoundReport = { stage: number; round: number; outcomes: RoundOutcome[]; eliminated: number[]; ended: boolean };

export type MatchState = {
  seed: number;
  /** The single stream for every match-level draw. */
  rng: RngState;
  nextIid: number;
  stage: number;
  round: number;
  phase: MatchPhase;
  players: PlayerState[];
  /** Copies left per guest id. */
  pool: Record<string, number>;
  /** Set by startBattles, cleared by finishBattles. */
  pending: PendingBattle[] | null;
};

export type MatchConfig = { seats: number; seed: number; names?: string[] };

export type Intent =
  | { kind: 'buy'; slot: number }
  | { kind: 'sell'; from: Loc }
  | { kind: 'move'; from: Loc; to: Loc }
  | { kind: 'refresh' }
  | { kind: 'buyXp' }
  | { kind: 'lock'; locked: boolean }
  | { kind: 'equip'; item: number; to: Loc }
  | { kind: 'pickOpening'; index: number };

export type IntentError =
  | 'wrongPhase'
  | 'notAlive'
  | 'notEnoughGold'
  | 'emptySlot'
  | 'benchFull'
  | 'boardFull'
  | 'badLoc'
  | 'maxLevel'
  | 'noSuchItem'
  | 'itemSlotsFull'
  | 'noRecipe';

export type IntentResult = { ok: true } | { ok: false; error: IntentError };
