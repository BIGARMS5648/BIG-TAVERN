// Round flow: the opening close, the start of prep, battle jobs, and finishing a round (damage,
// streaks, loot, eliminations, advancing). Every match-level draw comes from s.rng in a fixed order.
import type { BattleInput, BattleResult, BattleSideInput, Outcome, PlacedUnit, Survivor } from '../battle/types';
import type { ContentDb, CreepTeam } from '../content/types';
import { deriveSeed, rngFrom, type Rng } from '../core/rng';
import { AUTO_XP, CREEP_ROUND, SAFETY_CAP_STAGE, STAGE1_ROUNDS, STAGE_DAMAGE, STAGE_ROUNDS } from '../rules';
import { addXp, prepIncome, recordPvpResult } from './economy';
import { applyIntent } from './intents';
import { addGearParts, grantCreepLoot, rollBackalleyLoot } from './loot';
import { pairPlayers, rememberOpponent } from './pairing';
import { releaseToPool } from './pool';
import { rollShop } from './shop';
import type { BattleJob, MatchState, PendingBattle, PlayerState, RoundOutcome, RoundReport } from './types';
import { autoFill } from './units';

function player(s: MatchState, seat: number): PlayerState {
  const p = s.players[seat];
  if (p === undefined) throw new Error(`no seat ${seat}`);
  return p;
}

/** Stage 1 rounds 2-4 and round CREEP_ROUND of every later stage. */
function isCreepRound(stage: number, round: number): boolean {
  return stage === 1 ? round >= 2 : round === CREEP_ROUND;
}

/** The next round; past the last round of a stage, round 1 of the next stage. */
function advance(s: MatchState): void {
  s.round += 1;
  if (s.round > (s.stage === 1 ? STAGE1_ROUNDS : STAGE_ROUNDS)) {
    s.stage += 1;
    s.round = 1;
  }
}

/**
 * Start of prep, alive seats in ascending order: prep income (from the state before it is paid), then
 * AUTO_XP, then a shop roll unless the shop is locked, which keeps it once and unlocks it.
 */
function startPrep(s: MatchState, db: ContentDb): void {
  for (const p of s.players) {
    if (!p.alive) continue;
    p.gold += prepIncome(p, s.stage, s.round);
    p.lastWonPvp = false; // R37: a PvP win pays its +1 once, at the next prep
    addXp(p, AUTO_XP);
    const wasLocked = p.locked;
    rollShop(s, p.seat, db, { respectLock: true });
    if (wasLocked) p.locked = false;
  }
  s.phase = 'prep';
  s.pending = null;
}

/** Ends the opening: seats that did not pick get offer index 0, then prep starts for 1-2. */
export function closeOpening(s: MatchState, db: ContentDb): void {
  if (s.phase !== 'opening') throw new Error(`closeOpening in phase ${s.phase}`);
  for (const p of s.players) {
    if (p.opening === null) continue;
    const r = applyIntent(s, p.seat, { kind: 'pickOpening', index: 0 }, db);
    if (!r.ok) throw new Error(`closeOpening: seat ${p.seat} cannot take its opening pick (${r.error})`);
  }
  advance(s);
  startPrep(s, db);
}

/** The creep team keyed `${stage}-${round}`, else the one of that round at the highest earlier stage. */
function creepTeamFor(db: ContentDb, stage: number, round: number): CreepTeam {
  for (let st = stage; st >= 1; st--) {
    const key = `${st}-${round}`;
    if (Object.hasOwn(db.creepTeams, key)) return db.creepTeams[key] as CreepTeam;
  }
  throw new Error(`no creep team for ${stage}-${round}`);
}

/** A player's board in row-major order, local = its board hex, items copied. */
function boardSide(p: PlayerState): BattleSideInput {
  const units: PlacedUnit[] = [];
  p.board.forEach((row, r) =>
    row.forEach((u, c) => {
      if (u !== null) units.push({ iid: u.iid, unitId: u.unitId, star: u.star, items: [...u.items], local: { row: r, col: c } });
    }),
  );
  return { units, gearParts: p.gearParts };
}

/** The creep team as a battle side: iids -1, -2, ... in team order, no items, no gear parts. */
function creepSide(team: CreepTeam): BattleSideInput {
  return {
    units: team.units.map((cu, i) => ({
      iid: -(i + 1),
      unitId: cu.unitId,
      star: cu.star,
      items: [],
      local: { row: cu.local.row, col: cu.local.col },
    })),
    gearParts: 0,
  };
}

/** Side 1 of a battle: the creep team, the opponent's board, or a ghost copy of its owner's board. */
function sideB(s: MatchState, b: PendingBattle['b'], team: CreepTeam | null): BattleSideInput {
  if (b !== 'creeps') return boardSide(player(s, typeof b === 'number' ? b : b.ghostOf));
  if (team === null) throw new Error('a creep battle outside a creep round');
  return creepSide(team);
}

function copyB(b: PendingBattle['b']): PendingBattle['b'] {
  return typeof b === 'object' ? { ghostOf: b.ghostOf } : b;
}

/**
 * Starts the round's battles (prep only). Auto-fills every alive board, then builds one job per battle,
 * ids 0..n-1: in a creep round every alive seat (ascending) against the creep team; otherwise the
 * pairPlayers pairs in order, side 1 being the opponent's board or a ghost copy of its owner's board
 * and gear parts. Seeds are deriveSeed(s.seed, stage, round, job id). Sets pending and phase 'battle'.
 * Throws, changing nothing, on a missing creep team or a gearParts that is not a non-negative integer.
 */
export function startBattles(s: MatchState, db: ContentDb): BattleJob[] {
  if (s.phase !== 'prep') throw new Error(`startBattles in phase ${s.phase}`);
  const alive = s.players.filter((p) => p.alive);
  const team = isCreepRound(s.stage, s.round) ? creepTeamFor(db, s.stage, s.round) : null;
  for (const p of alive) {
    if (!Number.isInteger(p.gearParts) || p.gearParts < 0) {
      throw new Error(`seat ${p.seat}: gearParts ${p.gearParts} is not a non-negative integer`);
    }
  }
  for (const p of alive) autoFill(p);

  let pairs: Omit<PendingBattle, 'id'>[];
  if (team !== null) {
    pairs = alive.map((p) => ({ a: p.seat, b: 'creeps' }));
  } else {
    const recent: Record<number, number[]> = {};
    for (const p of alive) recent[p.seat] = [...p.recentOpponents];
    pairs = pairPlayers(
      alive.map((p) => p.seat),
      recent,
      rngFrom(s.rng),
    );
  }

  const jobs = pairs.map(({ a, b }, id): BattleJob => {
    const input: BattleInput = {
      seed: deriveSeed(s.seed, s.stage, s.round, id),
      stage: s.stage,
      sides: [boardSide(player(s, a)), sideB(s, b, team)],
    };
    return { id, input, a, b: copyB(b) };
  });
  s.pending = jobs.map(({ id, a, b }) => ({ id, a, b: copyB(b) }));
  s.phase = 'battle';
  return jobs;
}

/**
 * Calls `fn` for every real seat of every battle: job order, side 0 (seat `a`) then side 1 when it is a
 * seat. A ghost side and the creeps are skipped, so a ghost's owner never sees the ghost battle.
 */
function forEachRealSeat(
  pending: readonly PendingBattle[],
  results: readonly BattleResult[],
  fn: (seat: number, side: 0 | 1, r: BattleResult, job: PendingBattle) => void,
): void {
  pending.forEach((job, i) => {
    const r = results[i] as BattleResult;
    fn(job.a, 0, r, job);
    if (typeof job.b === 'number') fn(job.b, 1, r, job);
  });
}

function resultFor(outcome: Outcome, side: 0 | 1): RoundOutcome['result'] {
  if (outcome === 'draw') return 'draw';
  return outcome === (side === 0 ? 'side0' : 'side1') ? 'win' : 'loss';
}

function starSum(survivors: readonly Survivor[]): number {
  let n = 0;
  for (const u of survivors) if (!u.summoned) n += u.star;
  return n;
}

/**
 * Damage to `side` of a battle it did not win. PvP: STAGE_DAMAGE + the stars of the other side's
 * surviving non-summoned units (a draw hurts both sides this way). Creeps: one per surviving creep.
 */
function damageTo(job: PendingBattle, r: BattleResult, side: 0 | 1, stage: number): number {
  if (resultFor(r.outcome, side) === 'win') return 0;
  const other = r.survivors[side === 0 ? 1 : 0];
  if (job.b === 'creeps') return other.filter((u) => !u.summoned).length;
  return STAGE_DAMAGE(stage) + starSum(other);
}

/** Seats by key ascending (then seat); each run of equal keys is shuffled by the match rng. */
function orderWithTies(seats: readonly number[], key: (seat: number) => number, rng: Rng): number[] {
  const sorted = [...seats].sort((x, y) => key(x) - key(y) || x - y);
  const out: number[] = [];
  for (let i = 0; i < sorted.length; ) {
    let j = i + 1;
    while (j < sorted.length && key(sorted[j] as number) === key(sorted[i] as number)) j++;
    const run = sorted.slice(i, j);
    if (run.length > 1) rng.shuffle(run);
    out.push(...run);
    i = j;
  }
  return out;
}

/**
 * Alive players at hp <= 0 leave the match. Places go from the worst free place (the count alive at
 * round start) upward, the lowest hp before this round's damage taking the worst; ties by the match rng.
 * Each is then cleared: hp at least 0, not alive, everything held back in the pool, shop unlocked.
 */
function eliminate(s: MatchState, aliveBefore: number, hpBefore: readonly number[], rng: Rng): number[] {
  const out = s.players.filter((p) => p.alive && p.hp <= 0).map((p) => p.seat);
  let place = aliveBefore;
  for (const seat of orderWithTies(out, (x) => hpBefore[x] ?? 0, rng)) {
    player(s, seat).placement = place;
    place -= 1;
  }
  for (const seat of out) {
    const p = player(s, seat);
    p.hp = Math.max(p.hp, 0);
    p.alive = false;
    releaseToPool(s, p);
    p.locked = false;
  }
  return out;
}

function endMatch(s: MatchState): void {
  s.phase = 'ended';
  s.pending = null;
}

/**
 * Finishes the round's battles (phase 'battle'; results[i] belongs to pending[i]). In order:
 * (1) outcomes and damage per job; (2) PvP streaks and lastWonPvp for real seats; (3) PvP recent
 * opponents; (4) gearworks parts; (5) backalley loot rolls in job order; (6) eliminations; (7) creep
 * loot; (8) the end (one or no seat left: the survivor takes placement 1), or the next round: at 10-1
 * the safety cap ranks the alive seats by hp (ties by the match rng), else prep starts.
 * A ghost's owner is never touched by the ghost battle.
 */
export function finishBattles(s: MatchState, results: BattleResult[], db: ContentDb): RoundReport {
  const pending = s.pending;
  if (s.phase !== 'battle' || pending === null) throw new Error(`finishBattles in phase ${s.phase}`);
  if (results.length !== pending.length) {
    throw new Error(`finishBattles: ${results.length} results for ${pending.length} battles`);
  }
  const { stage, round } = s;
  const pvp = !isCreepRound(stage, round);
  const rng = rngFrom(s.rng);
  const aliveBefore = s.players.filter((p) => p.alive).length;
  const hpBefore = s.players.map((p) => p.hp);

  // (1) outcomes and damage
  const outcomes: RoundOutcome[] = [];
  forEachRealSeat(pending, results, (seat, side, r, job) => {
    const damage = damageTo(job, r, side, stage);
    player(s, seat).hp -= damage;
    outcomes.push({ seat, result: resultFor(r.outcome, side), damage });
  });
  outcomes.sort((x, y) => x.seat - y.seat);
  if (pvp) {
    // (2) streaks and the win bonus flag
    forEachRealSeat(pending, results, (seat, side, r) => recordPvpResult(player(s, seat), resultFor(r.outcome, side)));
    // (3) recent opponents (the ghost battle's seat remembers the ghost's owner)
    for (const job of pending) {
      if (typeof job.b === 'number') {
        rememberOpponent(player(s, job.a), job.b);
        rememberOpponent(player(s, job.b), job.a);
      } else if (job.b !== 'creeps') {
        rememberOpponent(player(s, job.a), job.b.ghostOf);
      }
    }
  }
  // (4) gearworks parts
  forEachRealSeat(pending, results, (seat, side, r) => addGearParts(player(s, seat), r.activeTraits[side], db));
  // (5) backalley loot for PvP winners, in job order
  if (pvp) {
    forEachRealSeat(pending, results, (seat, side, r) => {
      if (resultFor(r.outcome, side) === 'win') rollBackalleyLoot(player(s, seat), r.activeTraits[side], rng, db);
    });
  }
  // (6) eliminations
  const eliminated = eliminate(s, aliveBefore, hpBefore, rng);
  // (7) creep loot
  if (!pvp) grantCreepLoot(s, rng, db);
  // (8) the end, or the next round
  const alive = s.players.filter((p) => p.alive);
  let ended = true;
  if (alive.length <= 1) {
    const survivor = alive[0];
    if (survivor !== undefined) survivor.placement = 1;
  } else {
    advance(s);
    if (s.stage >= SAFETY_CAP_STAGE) {
      const ranked = orderWithTies(alive.map((p) => p.seat), (x) => -player(s, x).hp, rng);
      ranked.forEach((seat, i) => {
        player(s, seat).placement = i + 1;
      });
    } else {
      startPrep(s, db);
      ended = false;
    }
  }
  if (ended) endMatch(s);
  return { stage, round, outcomes, eliminated, ended };
}
