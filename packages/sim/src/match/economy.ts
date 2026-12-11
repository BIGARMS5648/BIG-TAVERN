// Economy: prep income, PvP streaks and xp.
import { BASE_INCOME, INTEREST_CAP, INTEREST_STEP, MAX_LEVEL, WIN_BONUS, XP_TO_NEXT, streakBonus } from '../rules';
import type { PlayerState, RoundOutcome } from './types';

/** Interest on the gold held: one per INTEREST_STEP, up to INTEREST_CAP. */
function interest(gold: number): number {
  return Math.min(INTEREST_CAP, Math.floor(gold / INTEREST_STEP));
}

/**
 * Gold paid at the start of prep for this stage and round, from the state before it is paid: base
 * income, then (from stage 2) interest and the streak bonus, then the win bonus.
 */
export function prepIncome(p: Pick<PlayerState, 'gold' | 'streak' | 'lastWonPvp'>, stage: number, round: number): number {
  const late = stage >= 2 ? interest(p.gold) + streakBonus(p.streak) : 0;
  return BASE_INCOME(stage, round) + late + (p.lastWonPvp ? WIN_BONUS : 0);
}

/** Adds xp and levels up while it covers XP_TO_NEXT, carrying the rest over; xp is 0 at MAX_LEVEL. */
export function addXp(p: PlayerState, amount: number): void {
  p.xp += amount;
  while (p.level < MAX_LEVEL) {
    const need = XP_TO_NEXT[p.level - 1];
    if (need === undefined) throw new Error(`no XP_TO_NEXT for level ${p.level}`);
    if (p.xp < need) return;
    p.xp -= need;
    p.level += 1;
  }
  p.xp = 0;
}

/** A PvP result: a win extends or starts a win streak; a loss or a draw extends or starts a loss streak. */
export function recordPvpResult(p: PlayerState, result: RoundOutcome['result']): void {
  if (result === 'win') {
    p.streak = p.streak > 0 ? p.streak + 1 : 1;
    p.lastWonPvp = true;
  } else {
    p.streak = p.streak < 0 ? p.streak - 1 : -1;
    p.lastWonPvp = false;
  }
}
