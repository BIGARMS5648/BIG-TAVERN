import type { CardDb, GameState, Keyword, MinionState, PlayerId } from '@big-tavern/engine';

/**
 * Score weights. The first block is the plan's first values (attack tuned); the second block was added
 * while tuning so that a one-ply search sees what an action sets up, not only the board right after it.
 */
export const WEIGHTS = {
  win: 10_000,
  ownHealth: 1,
  enemyHealth: 1.2,
  attack: 2.5, // tuned from 2: with it the machine side won 4 percentage points more of its games, the tavern side no fewer
  health: 1.5,
  keyword: 1,
  guard: 1.5,
  card: 1.5,
  /**
   * Per coin left while it is my turn (tuned from 0.3). Any positive value makes an action that only
   * spends coins look like a gain, so the AI paid for nothing (the machine hero ability on a full board,
   * the tavern +2 on a minion that cannot attack); at 0 the tavern side also won 4 percentage points more.
   */
  unspentCoin: 0,

  /**
   * Per point of attack (this turn's bonus included) a friendly minion can still swing with this turn,
   * the enemy hero in reach. Must stay below enemyHealth: a face attack gains the difference per point.
   */
  readyAttack: 0.8,
  /** The same while an enemy guard blocks the hero: killing the last guard frees the difference. */
  readyAttackGuarded: 0.3,
  /** The ready attack is enough to kill the enemy hero and no guard stands in the way. */
  lethalOnBoard: 1_000,
  /** Share of a sleeping minion's attack value lost per turn it wakes later than a freshly played minion could attack. */
  windupDelay: 0.25,
  /** Per coin of 외상 (debt): the next turn refills one coin fewer. */
  debt: 2.5,
  /** Per trap set face down: a card already paid for that springs on the opponent's turn. */
  trap: 3,
} as const;

function tipsyBonus(m: MinionState, db: CardDb) {
  return m.hp < m.maxHp ? db.card(m.cardId).whileDamaged : undefined;
}

/** The minion's attack without this turn's temporary bonus, with its 취기 (whileDamaged) bonus. */
function lastingAttack(m: MinionState, db: CardDb): number {
  return m.atk + (tipsyBonus(m, db)?.atk ?? 0);
}

function keywordsOf(m: MinionState, db: CardDb): Set<Keyword> {
  return new Set([...m.keywords, ...(tipsyBonus(m, db)?.keywords ?? [])]);
}

/** Board value of a minion. A sleeper's attack counts less for each extra turn it must wait. */
function minionValue(m: MinionState, db: CardDb): number {
  const kws = keywordsOf(m, db);
  const wait = Math.max(0, (m.windup ?? 0) - 1);
  const awake = Math.max(0, 1 - WEIGHTS.windupDelay * wait);
  return WEIGHTS.attack * lastingAttack(m, db) * awake + WEIGHTS.health * m.hp
    + WEIGHTS.keyword * kws.size + (kws.has('guard') ? WEIGHTS.guard : 0);
}

/** Whether an own minion can still attack this turn (the attacker checks of the rules). */
function canAttackNow(s: GameState, m: MinionState, db: CardDb): boolean {
  return m.windup === null && m.frozenOnTurn === null && m.attacksMade === 0
    && (m.playedOnTurn < s.turn || keywordsOf(m, db).has('charge'));
}

/** How good `s` is for player `me`: positive is good. Reads only `s`. */
export function evaluate(s: GameState, me: PlayerId, db: CardDb): number {
  if (s.phase === 'over') return s.winner === me ? WEIGHTS.win : s.winner === 'draw' ? 0 : -WEIGHTS.win;
  const foe = (1 - me) as PlayerId;
  const mine = s.players[me];
  const theirs = s.players[foe];
  const enemyLife = theirs.hp + theirs.armor;
  let score = WEIGHTS.ownHealth * (mine.hp + mine.armor) - WEIGHTS.enemyHealth * enemyLife;
  for (const m of mine.board) score += minionValue(m, db);
  for (const m of theirs.board) score -= minionValue(m, db);
  score += WEIGHTS.card * (mine.hand.length - theirs.hand.length);
  score += WEIGHTS.trap * (mine.traps.length - theirs.traps.length);
  score -= WEIGHTS.debt * (mine.debt - theirs.debt);
  if (s.active === me) {
    score -= WEIGHTS.unspentCoin * mine.coins; // coins left at the end of the turn are lost
    let ready = 0;
    for (const m of mine.board) if (canAttackNow(s, m, db)) ready += lastingAttack(m, db) + m.tempAtk;
    const guarded = theirs.board.some((m) => keywordsOf(m, db).has('guard') && !keywordsOf(m, db).has('stealth'));
    score += (guarded ? WEIGHTS.readyAttackGuarded : WEIGHTS.readyAttack) * ready;
    if (!guarded && ready > 0 && ready >= enemyLife) score += WEIGHTS.lethalOnBoard;
  }
  return score;
}
