// The Normal bot: an opening pick and a prep plan from fixed heuristics. It never draws from the match
// rng. planPrep tries every intent on a JSON deep copy of the state, so the plan holds only intents the
// engine accepted, in order, and each step sees the gold, bench and shop the earlier steps left.
import { applyIntent, BOARD_COLS, BOARD_ROWS, countBoard, REFRESH_COST, XP_COST } from '@big-tavern/sim';
import type { ContentDb, Intent, Loc, MatchState, PlayerState, Rng, UnitDef, UnitInstance } from '@big-tavern/sim';

/** Components for back-role units (damage and mana); DEFENSIVE_COMPONENTS go to front-role units. */
const OFFENSIVE_COMPONENTS: readonly string[] = ['iron-blade', 'light-string', 'star-dust', 'blue-cup', 'gambler-glove'];
const DEFENSIVE_COMPONENTS: readonly string[] = ['plate-vest', 'silver-cloak', 'thick-belt'];

/** The level the bot wants from each (stage, round) on; none before 2-1. */
const LEVEL_MILESTONES: readonly { stage: number; round: number; level: number }[] = [
  { stage: 2, round: 1, level: 4 },
  { stage: 2, round: 5, level: 5 },
  { stage: 3, round: 2, level: 6 },
  { stage: 4, round: 1, level: 7 },
  { stage: 5, round: 1, level: 8 },
];

const FOCUS_SIZE = 2;
/** Below this hp the bot keeps no reserve and rolls for upgrades. */
const LOW_HP = 40;
const RESERVE_STAGE2 = 30;
const RESERVE_LATE = 50;
const MIN_BUY_SCORE = 2;
const SCORE_OWNED = 3;
const SCORE_FOCUS = 2;
const SCORE_COST = 1;
/** Gold a refresh must leave. */
const REFRESH_FLOOR = 4;
const MAX_REFRESHES = 10;
const VALUE_PER_COST_STAR = 10;
const VALUE_PER_FOCUS = 5;

/** Column order within a board row: the centre first, then outward. */
const FILL_COLS: readonly number[] = [3, 2, 4, 1, 5, 0, 6];
const FRONT_ROWS: readonly number[] = [0, 1];
const BACK_ROWS: readonly number[] = [3, 2];

export type BoardHex = { row: number; col: number };

type Owned = { u: UnitInstance; loc: Loc };

function unitDef(db: ContentDb, unitId: string): UnitDef {
  const def = Object.hasOwn(db.units, unitId) ? db.units[unitId] : undefined;
  if (def === undefined) throw new Error(`unknown unit ${unitId}`);
  return def;
}

/** Owned units: the board in row-major order, then the bench by slot. */
function ownedUnits(p: PlayerState): Owned[] {
  const out: Owned[] = [];
  p.board.forEach((row, r) =>
    row.forEach((u, c) => {
      if (u !== null) out.push({ u, loc: { zone: 'board', row: r, col: c } });
    }),
  );
  p.bench.forEach((u, slot) => {
    if (u !== null) out.push({ u, loc: { zone: 'bench', slot } });
  });
  return out;
}

function byId(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

/**
 * The bot's focus: the traits with the highest summed unit cost over owned instances (board and bench,
 * one per instance whatever the star), top 2, ties by trait id ascending.
 */
export function focusTraits(p: PlayerState, db: ContentDb): string[] {
  const sums = new Map<string, number>();
  for (const { u } of ownedUnits(p)) {
    const def = unitDef(db, u.unitId);
    for (const t of def.traits) sums.set(t, (sums.get(t) ?? 0) + def.cost);
  }
  return [...sums.keys()].sort((a, b) => (sums.get(b) ?? 0) - (sums.get(a) ?? 0) || byId(a, b)).slice(0, FOCUS_SIZE);
}

/** The level of the latest milestone at or before (stage, round); null before 2-1. */
export function levelTarget(stage: number, round: number): number | null {
  let level: number | null = null;
  for (const m of LEVEL_MILESTONES) {
    if (stage > m.stage || (stage === m.stage && round >= m.round)) level = m.level;
  }
  return level;
}

/** Gold the bot keeps: none under LOW_HP hp or in stage 1, then 30 in stage 2 and 50 from stage 3. */
export function reserveGold(hp: number, stage: number): number {
  if (hp < LOW_HP) return 0;
  if (stage >= 3) return RESERVE_LATE;
  if (stage === 2) return RESERVE_STAGE2;
  return 0;
}

function focusCount(def: UnitDef, focus: readonly string[]): number {
  return def.traits.filter((t) => focus.includes(t)).length;
}

/** Shop score: +3 if a copy is owned (any star), +2 if it shares a focus trait, +1 if cost >= stage - 1. */
export function buyScore(p: PlayerState, unitId: string, stage: number, focus: readonly string[], db: ContentDb): number {
  const def = unitDef(db, unitId);
  let score = 0;
  if (ownedUnits(p).some(({ u }) => u.unitId === unitId)) score += SCORE_OWNED;
  if (focusCount(def, focus) > 0) score += SCORE_FOCUS;
  if (def.cost >= stage - 1) score += SCORE_COST;
  return score;
}

/** cost x star x 10 + 5 per focus trait the unit has. */
export function unitValue(u: UnitInstance, focus: readonly string[], db: ContentDb): number {
  const def = unitDef(db, u.unitId);
  return def.cost * u.star * VALUE_PER_COST_STAR + VALUE_PER_FOCUS * focusCount(def, focus);
}

/** Owned units sorted by value descending, ties lowest iid. */
function rankByValue<T extends { u: UnitInstance }>(units: readonly T[], focus: readonly string[], db: ContentDb): T[] {
  const value = new Map(units.map(({ u }) => [u.iid, unitValue(u, focus, db)] as const));
  return [...units].sort((a, b) => (value.get(b.u.iid) ?? 0) - (value.get(a.u.iid) ?? 0) || a.u.iid - b.u.iid);
}

function firstFreeHex(rows: readonly number[], taken: Set<string>): BoardHex | null {
  for (const row of rows) {
    for (const col of FILL_COLS) if (!taken.has(`${row},${col}`)) return { row, col };
  }
  return null;
}

/**
 * Target hexes for units given in priority order: front-role units fill row 0 then row 1, back-role
 * units row 3 then row 2, each row in FILL_COLS order; a unit its rows cannot hold then takes the next
 * free hex of the other rows, rows 0..3 in order.
 */
export function boardLayout(units: readonly UnitInstance[], db: ContentDb): Map<number, BoardHex> {
  const out = new Map<number, BoardHex>();
  const taken = new Set<string>();
  const place = (u: UnitInstance, hex: BoardHex): void => {
    out.set(u.iid, hex);
    taken.add(`${hex.row},${hex.col}`);
  };
  const rowsOf = (u: UnitInstance) => (unitDef(db, u.unitId).role === 'front' ? FRONT_ROWS : BACK_ROWS);
  const overflow: UnitInstance[] = [];
  for (const u of units) {
    const hex = firstFreeHex(rowsOf(u), taken);
    if (hex === null) overflow.push(u);
    else place(u, hex);
  }
  for (const u of overflow) {
    const own = rowsOf(u);
    const other = Array.from({ length: BOARD_ROWS }, (_, r) => r).filter((r) => !own.includes(r));
    const hex = firstFreeHex(other, taken);
    if (hex === null) throw new Error(`boardLayout: no hex left on a ${BOARD_ROWS}x${BOARD_COLS} board`);
    place(u, hex);
  }
  return out;
}

function hasEmptyBenchSlot(p: PlayerState): boolean {
  return p.bench.some((u) => u === null);
}

function oneStarCopies(p: PlayerState, unitId: string): number {
  return ownedUnits(p).filter(({ u }) => u.unitId === unitId && u.star === 1).length;
}

function locOf(p: PlayerState, iid: number): Loc {
  const found = ownedUnits(p).find(({ u }) => u.iid === iid);
  if (found === undefined) throw new Error(`no owned unit ${iid}`);
  return found.loc;
}

function boardLoc(hex: BoardHex): Loc {
  return { zone: 'board', row: hex.row, col: hex.col };
}

/** Tries an intent on the planning copy; true (and recorded in the plan) when the engine accepts it. */
type Attempt = (intent: Intent) => boolean;

type Planner = { c: MatchState; p: PlayerState; db: ContentDb; reserve: number; attempt: Attempt };

/** Buys xp while the level is under the target and gold - XP_COST stays at or above the reserve. */
function buyXpToTarget({ c, p, reserve, attempt }: Planner): void {
  const target = levelTarget(c.stage, c.round);
  if (target === null) return;
  while (p.level < target && p.gold - XP_COST >= reserve) {
    if (!attempt({ kind: 'buyXp' })) return;
  }
}

/**
 * One pass over the shop slots in order: buys a slot scoring at least MIN_BUY_SCORE whose cost keeps the
 * reserve, when the bench has an empty slot or two owned 1-star copies make the buy complete a combine.
 */
function buyFromShop({ c, p, db, reserve, attempt }: Planner): void {
  for (let slot = 0; slot < p.shop.length; slot++) {
    const id = p.shop[slot] ?? null;
    if (id === null) continue;
    if (buyScore(p, id, c.stage, focusTraits(p, db), db) < MIN_BUY_SCORE) continue;
    if (p.gold - unitDef(db, id).cost < reserve) continue;
    if (!hasEmptyBenchSlot(p) && oneStarCopies(p, id) < 2) continue;
    attempt({ kind: 'buy', slot });
  }
}

/** Under LOW_HP hp: refresh while gold - REFRESH_COST stays at or above REFRESH_FLOOR, then buy again. */
function refreshAndRebuy(planner: Planner): void {
  const { p, attempt } = planner;
  let refreshes = 0;
  while (p.hp < LOW_HP && p.gold - REFRESH_COST >= REFRESH_FLOOR && refreshes < MAX_REFRESHES) {
    if (!attempt({ kind: 'refresh' })) return;
    refreshes += 1;
    buyFromShop(planner);
  }
}

/**
 * While the bench is full: sells the lowest-value bench unit with no other owned copy of the same
 * (unitId, star), ties lowest iid; stops when every bench unit has such a copy.
 */
function sellOverflow({ p, db, attempt }: Planner): void {
  while (!hasEmptyBenchSlot(p)) {
    const owned = ownedUnits(p);
    const unpaired = owned.filter(
      ({ u, loc }) => loc.zone === 'bench' && !owned.some(({ u: o }) => o.iid !== u.iid && o.unitId === u.unitId && o.star === u.star),
    );
    const focus = focusTraits(p, db);
    const victim = unpaired
      .map((x) => ({ ...x, value: unitValue(x.u, focus, db) }))
      .sort((a, b) => a.value - b.value || a.u.iid - b.u.iid)[0];
    if (victim === undefined) return;
    if (!attempt({ kind: 'sell', from: victim.loc })) return;
  }
}

/**
 * Puts the top `level` owned units by value (ties lowest iid) on their boardLayout hexes. A desired bench
 * unit facing a full board first swaps with the first undesired board unit (row-major), then moves on;
 * every other move lands on an empty hex or swaps, so the board ends holding exactly the desired units.
 */
function arrangeBoard({ p, db, attempt }: Planner): void {
  const ranked = rankByValue(ownedUnits(p), focusTraits(p, db), db);
  const desired = ranked.slice(0, p.level).map(({ u }) => u);
  const keep = new Set(desired.map((u) => u.iid));
  const layout = boardLayout(desired, db);
  for (const u of desired) {
    const hex = layout.get(u.iid);
    if (hex === undefined) continue;
    const to = boardLoc(hex);
    let from = locOf(p, u.iid);
    if (from.zone === 'board' && from.row === hex.row && from.col === hex.col) continue;
    const occupied = (p.board[hex.row]?.[hex.col] ?? null) !== null;
    if (from.zone === 'bench' && !occupied && countBoard(p) >= p.level) {
      const evict = ownedUnits(p).find(({ u: o, loc }) => loc.zone === 'board' && !keep.has(o.iid));
      if (evict === undefined || !attempt({ kind: 'move', from, to: evict.loc })) continue;
      from = { ...evict.loc };
    }
    attempt({ kind: 'move', from, to });
  }
}

/**
 * Equips each inventory item in order: offensive components to back-role board units by value, defensive
 * ones to front-role board units by value, anything else to the board by value; a refused unit passes the
 * item to the next in that order, then to the rest of the board by value. Kept when every unit refuses.
 */
function equipItems({ p, db, attempt }: Planner): void {
  const board = rankByValue(
    ownedUnits(p).filter(({ loc }) => loc.zone === 'board'),
    focusTraits(p, db),
    db,
  );
  const ofRole = (role: UnitDef['role']) => board.filter(({ u }) => unitDef(db, u.unitId).role === role);
  let i = 0;
  while (i < p.items.length) {
    const id = p.items[i] as string;
    const preferred = OFFENSIVE_COMPONENTS.includes(id)
      ? ofRole('back')
      : DEFENSIVE_COMPONENTS.includes(id)
        ? ofRole('front')
        : board;
    const order = [...preferred, ...board.filter((x) => !preferred.includes(x))];
    const placed = order.some(({ loc }) => attempt({ kind: 'equip', item: i, to: loc }));
    if (!placed) i += 1;
  }
}

/** The opening pick: an offer index drawn uniformly with the seat's bot rng. */
export function pickOpening(s: MatchState, seat: number, _db: ContentDb, rng: Rng): number {
  const offer = s.players[seat]?.opening ?? null;
  if (offer === null || offer.length === 0) throw new Error(`seat ${seat} has no opening offer`);
  return rng.int(offer.length);
}

/**
 * The Normal bot's prep: XP toward the level target, buying, refresh-and-rebuy under LOW_HP hp, a sale
 * when the bench is full, the board arrangement, then items. Planned on a deep copy, so `s` is untouched
 * and every returned intent, applied in order to `s`, is accepted. Empty outside prep or for a seat that
 * is out. The prep heuristics are deterministic; the seat's rng is drawn only by pickOpening.
 */
export function planPrep(s: MatchState, seat: number, db: ContentDb, _rng: Rng): Intent[] {
  const c = JSON.parse(JSON.stringify(s)) as MatchState;
  const p = c.players[seat];
  if (p === undefined) throw new Error(`no seat ${seat}`);
  if (c.phase !== 'prep' || !p.alive) return [];
  const plan: Intent[] = [];
  const attempt: Attempt = (intent) => {
    const ok = applyIntent(c, seat, intent, db).ok;
    if (ok) plan.push(intent);
    return ok;
  };
  const planner: Planner = { c, p, db, reserve: reserveGold(p.hp, c.stage), attempt };
  buyXpToTarget(planner);
  buyFromShop(planner);
  refreshAndRebuy(planner);
  sellOverflow(planner);
  arrangeBoard(planner);
  equipItems(planner);
  return plan;
}
