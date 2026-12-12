# Rules Engine and First Two Card Sets Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A deterministic TypeScript rules engine for BIG TAVERN, the first 30 cards of the 톱니 공방 (machine) and 선술집 단골 (tavern) theme groups, easy and normal AI, and a headless match simulator that gates balance between the two starter decks.

**Architecture:** A pnpm workspace. `@big-tavern/engine` is a pure rules library: `applyAction(state, action, db)` clones the state, mutates the clone and returns it with a list of events; no I/O, no clock, all randomness from a seeded PRNG stored in the state. Card effects are data (`Ability`/`Effect` records) that the engine interprets; `@big-tavern/cards` holds the card data, Korean text rendering and the stat-budget check; `@big-tavern/ai` chooses actions from a redacted player view; `@big-tavern/sim` plays AI-vs-AI matches and reports win rates. No graphics in this plan.

**Tech Stack:** Node 22, pnpm 10 workspaces, TypeScript 7.0.2 (strict), Vitest 5.1.2, tsx 4.23.15, @types/node 22.20.8. Packages consume each other's TypeScript source directly (no build step).

**Spec:** `docs/superpowers/specs/2026-12-11-big-tavern-design.md` (sections 6, 7, 9, 11; stage 1 of section 12).

**Out of scope here (later plans):** asset kit and PixiJS battle screen with the private artifact preview (rest of stage 1); the other four theme groups, neutral cards, deck builder and the dataviz balance dashboard (stage 2); Cloudflare server (stage 3); full 500 cards (stage 4); campaign (5); challenge mode (6); hard AI; the 75-second turn timer (the server and client send `endTurn` when it runs out); equipment that is not a machine part (no card in these two sets needs it).

## Global Constraints

- Deck: exactly 30 cards; at most 2 copies of a card; at most 1 copy of a legendary; cards of one theme group (the hero's) plus neutral cards; tokens never in decks.
- Hero health 30. Armor is lost before health.
- Coins: both players start at max 0; at the start of each own turn max +1 (cap 10), then refill to max minus debt; unspent coins are lost.
- 외상 (borrow): once per own turn, +1 coin now and +1 debt; the next own turn refills one coin fewer; debt is public.
- Opening: first player draws 3, second draws 4; each player may replace any of them once (mulligan); after the mulligan the second player also gets "환영주" (0 coins, spell: +1 coin this turn).
- Draw 1 at the start of each own turn. Hand max 10: a card drawn or added to a full hand is burned. Drawing from an empty deck deals fatigue damage 1, 2, 3, … to that hero.
- Board: 7 minion slots per player. Trap zone: 3 per player.
- A minion cannot attack on the turn it was played (unless 급습/charge) and attacks once per turn; attacker and target deal their attack to each other.
- Hero at 0 health loses; both heroes at 0 in the same action is a draw.
- Traps: set face down on your own turn by paying their cost; they spring automatically on the opponent's turn when their condition is met; no response windows; the opponent sees only how many.
- Common keywords (engine ids → Korean): `guard` 막아서기, `charge` 급습, `shield` 방패, `poison` 맹독, `stealth` 은신, `lifesteal` 흡혈; status 빙결 (freeze); triggers 등장 (`play`) and 퇴장 (`death`).
- All card text is Korean and is generated from card data by `renderCardText`; never hand-written.
- Every card in this plan, legendaries included, is expressed in the effect data (`Ability`/`Effect`); the spec's code hooks for a few legendaries arrive in the plan that first needs one.
- The engine never calls `Math.random`, `Date`, or any I/O. Same seed and same actions give the same state.
- TypeScript `strict` and `noUncheckedIndexedAccess`; no `any` in exported signatures.
- Every commit message ends with:
  ```
  Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
  Claude-Session: https://claude.ai/code/session_01JKP9zJaWPgobrJ9zMZ5ynT
  ```

## Review Focus

1. **Trigger loops** (a death trigger that summons a minion that dies again, forever): the action must return; the engine stops resolving after 300 trigger resolutions in one action, emits `loopGuard`, and the game continues. Test in Task 6.
2. **Full hand or full board during an effect** (draw 2 with 9 cards, summon with 7 minions, add-to-hand with 10): never exceed the limits; burned cards and failed summons emit events. Tests in Task 4.
3. **A hero dies mid-action** (own explosion, fatigue, a spell that hits both heroes): the game ends at that point; both at 0 is a draw; every later action is illegal. Tests in Tasks 5 and 7.
4. **Hidden information leaking to a client or to the AI** (opponent hand, traps, deck order, the RNG state that predicts draws): `viewFor` must redact all of them. Test in Task 9.
5. **A trap destroys the attacker before damage**: no damage is dealt, the attack still counts as used. Test in Task 6.

---

## File Structure

```
package.json                 root scripts: test, typecheck, sim, fuzz
pnpm-workspace.yaml          packages/*, tools/*
tsconfig.base.json           shared compiler options
tsconfig.json                typecheck everything
vitest.config.ts             test include patterns
.gitignore
packages/engine/
  src/index.ts               public API re-exports
  src/types.ts               all state, card, action and event types
  src/rng.ts                 mulberry32 PRNG, randInt, shuffle
  src/db.ts                  makeDb, built-in hidden cards
  src/create.ts              createGame, opening hands, mulligan
  src/apply.ts               applyAction dispatcher, IllegalAction
  src/turn.ts                startTurn, endTurn, draw, fatigue, borrow
  src/targets.ts             target specs → entity lists, validity
  src/effects.ts             effect executor, Amount evaluation
  src/play.ts                play minion/spell/trap/part, hero ability
  src/damage.ts              dealDamage, heal, keywords helpers
  src/combat.ts              attack resolution
  src/deaths.ts              death resolution loop, win/draw check
  src/triggers.ts            trigger dispatch, loop guard
  src/traps.ts               trap setting and springing
  src/mechanics/machine.ts   parts (조립), windup (태엽), heat (과열)
  src/mechanics/tavern.ts    toast (건배), tip (팁), tipsy (취기)
  src/legal.ts               legalActions
  src/view.ts                viewFor redaction
  src/hash.ts                stateHash
  src/deck.ts                validateDeck
  src/testing/scenario.ts    scenario builder for tests (exported as ./testing)
  test/fixtures.ts           small test-only card set
  test/*.test.ts
packages/cards/
  src/index.ts               buildDb(), ALL_CARDS, HEROES
  src/josa.ts                Korean particle selection
  src/text.ts                renderCardText
  src/budget.ts              stat budget
  src/tokens.ts, src/heroes.ts
  src/sets/machine.ts, src/sets/tavern.ts
  src/decks.ts               starter decks
  test/*.test.ts
packages/ai/
  src/index.ts               chooseAction, chooseMulligan
  src/determinize.ts, src/evaluate.ts, src/normal.ts, src/easy.ts
  test/ai.test.ts
tools/sim/
  src/match.ts               playMatch
  src/run.ts                 CLI: win-rate report
  src/fuzz.ts                CLI: random-game invariant check
  test/match.test.ts
reports/balance/             committed simulator reports
```

---

### Task 1: Workspace and seeded RNG

**Files:**
- Create: `package.json`, `pnpm-workspace.yaml`, `tsconfig.base.json`, `tsconfig.json`, `vitest.config.ts`, `.gitignore`, `packages/engine/package.json`, `packages/engine/src/rng.ts`
- Test: `packages/engine/test/rng.test.ts`

**Interfaces:**
- Produces: `nextU32(s: number): [value: number, next: number]`, `randInt(s: number, n: number): [value: number, next: number]` (0 ≤ value < n), `shuffle<T>(items: readonly T[], s: number): [T[], number]`. Package name `@big-tavern/engine`, `exports: { ".": "./src/index.ts", "./testing": "./src/testing/scenario.ts" }`.

- [ ] **Step 1: Create the workspace**

Root `package.json`: `"private": true`, `"type": "module"`, `"packageManager": "pnpm@10.28.0"`, scripts `test` = `vitest run`, `typecheck` = `tsc --noEmit -p tsconfig.json`, `sim` = `tsx tools/sim/src/run.ts`, `fuzz` = `tsx tools/sim/src/fuzz.ts`. `pnpm-workspace.yaml` lists `packages/*` and `tools/*`. `tsconfig.base.json`: `target ES2022`, `module ESNext`, `moduleResolution Bundler`, `strict`, `noUncheckedIndexedAccess`, `verbatimModuleSyntax`, `isolatedModules`, `skipLibCheck`, `types: ["node"]`. Root `tsconfig.json` extends it and includes `packages/*/src`, `packages/*/test`, `tools/*/src`, `tools/*/test`. `vitest.config.ts` includes `packages/*/test/**/*.test.ts` and `tools/*/test/**/*.test.ts`. `.gitignore`: `node_modules/`, `coverage/`, `*.log`.

Run: `pnpm add -Dw typescript@7.0.2 vitest@5.1.2 tsx@4.23.15 @types/node@22.20.8`
Expected: lockfile written, no errors.

- [ ] **Step 2: Write the failing test**

```ts
import { describe, it, expect } from 'vitest';
import { nextU32, randInt, shuffle } from '../src/rng';

const seq = (seed: number, n: number) => {
  const out: number[] = []; let s = seed;
  for (let i = 0; i < n; i++) { const [v, ns] = nextU32(s); out.push(v); s = ns; }
  return out;
};
describe('rng', () => {
  it('is deterministic per seed', () => {
    expect(seq(42, 5)).toEqual(seq(42, 5));
    expect(seq(43, 5)).not.toEqual(seq(42, 5));
  });
  it('randInt covers 0..n-1 only', () => {
    const seen = new Set<number>(); let s = 7;
    for (let i = 0; i < 10_000; i++) { const [v, ns] = randInt(s, 6); expect(v).toBeGreaterThanOrEqual(0); expect(v).toBeLessThan(6); seen.add(v); s = ns; }
    expect(seen.size).toBe(6);
  });
  it('shuffle returns a deterministic permutation and leaves the input alone', () => {
    const input = [1, 2, 3, 4, 5, 6, 7, 8];
    const [a] = shuffle(input, 99); const [b] = shuffle(input, 99);
    expect(a).toEqual(b); expect([...a].sort((x, y) => x - y)).toEqual(input); expect(input).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
  });
});
```

- [ ] **Step 3: Run it to see it fail**

Run: `pnpm vitest run packages/engine/test/rng.test.ts`
Expected: FAIL, cannot resolve `../src/rng`.

- [ ] **Step 4: Implement `src/rng.ts`**

mulberry32 on a uint32 state; `randInt` uses `Math.floor(value / 2**32 * n)`; `shuffle` is Fisher–Yates on a copy.

- [ ] **Step 5: Run the test to see it pass**

Run: `pnpm vitest run packages/engine/test/rng.test.ts`
Expected: PASS (3 tests).

- [ ] **Step 6: Commit**

```bash
git add package.json pnpm-workspace.yaml pnpm-lock.yaml tsconfig.base.json tsconfig.json vitest.config.ts .gitignore packages/engine
git commit -m "feat(engine): workspace and seeded rng"
```

---

### Task 2: Types, card database, game creation and mulligan

**Files:**
- Create: `packages/engine/src/types.ts`, `src/db.ts`, `src/create.ts`, `src/apply.ts`, `src/index.ts`, `src/testing/scenario.ts`
- Test: `packages/engine/test/fixtures.ts`, `packages/engine/test/create.test.ts`

**Interfaces:**
- Consumes: Task 1 rng.
- Produces (in `types.ts`, exported from `index.ts`):

```ts
export type PlayerId = 0 | 1;
export type EntityId = number;                 // hero of player 0 is 1, of player 1 is 2; others from 3
export type FactionId = 'machine' | 'tavern' | 'undead' | 'beast' | 'arcane' | 'rogue';
export type CardType = 'minion' | 'spell' | 'trap' | 'equipment';   // machine parts (부품) are equipment with equip.part
export type Rarity = 'common' | 'rare' | 'epic' | 'legendary';
export type Keyword = 'guard' | 'charge' | 'shield' | 'poison' | 'stealth' | 'lifesteal';
export type Tribe = 'machine' | 'tavern';      // grows with later theme groups
export type Archetype = 'build' | 'windup' | 'overheat' | 'toast' | 'tip' | 'tipsy' | 'core';
export type Trigger = 'play' | 'cast' | 'death' | 'turnStart' | 'turnEnd' | 'wake' | 'explode' | 'complete' | 'attached';
export type TrapTrigger = 'enemyAttacks' | 'enemyAttacksHero' | 'enemyPlaysMinion' | 'enemyCastsSpell' | 'friendlyMinionDies';
export type TargetSpec =
  | 'chooseAny' | 'chooseEnemy' | 'chooseMinion' | 'chooseEnemyMinion' | 'chooseFriendlyMinion' | 'chooseFriendlyMachine'
  | 'self' | 'host' | 'triggerSource' | 'enemyHero' | 'friendlyHero'
  | 'allEnemyMinions' | 'allMinions' | 'allOtherFriendlyMinions' | 'allEnemies' | 'randomEnemyMinion' | 'randomEnemy';
export type Amount = number | { per: 'friendlyMinions' | 'partsOnHost' | 'enemyMinions'; times?: number; plus?: number };
export type Condition = { k: 'toast' } | { k: 'tribeCount'; tribe: Tribe; min: number };
export type Effect =
  | { k: 'damage'; n: Amount; to?: TargetSpec }
  | { k: 'heal'; n: Amount; to?: TargetSpec }
  | { k: 'buff'; atk: number; hp: number; to?: TargetSpec; untilTurnEnd?: boolean }
  | { k: 'grant'; keyword: Keyword; to?: TargetSpec }
  | { k: 'draw'; n: number }
  | { k: 'summon'; card: string; n?: number }
  | { k: 'destroy'; to?: TargetSpec }
  | { k: 'freeze'; to?: TargetSpec }
  | { k: 'armor'; n: number }
  | { k: 'tip'; n: number }
  | { k: 'windDown'; n: number; to?: TargetSpec }
  | { k: 'addHeat'; n: number; to?: TargetSpec }
  | { k: 'addToHand'; card: string; n?: number }
  | { k: 'cancelAttack' };
export interface Ability { on: Trigger; if?: Condition; target?: TargetSpec; do: Effect[] }
export interface CardDef {
  id: string; name: string; faction: FactionId | 'neutral'; type: CardType; rarity: Rarity; cost: number;
  atk?: number; hp?: number; tribe?: Tribe; keywords?: Keyword[]; arch?: Archetype;
  windup?: number; overheat?: number;
  equip?: { atk: number; hp: number; part?: boolean };   // part: host must be a machine, counts toward the 3-part limit
  whileDamaged?: { atk?: number; keywords?: Keyword[] };
  trap?: TrapTrigger;
  abilities?: Ability[];
  token?: boolean;
  text?: string;                                  // filled by the cards package, never authored
}
export interface HeroDef { id: string; name: string; faction: FactionId; abilityCost: 2; ability: Ability }
export interface CardDb { card(id: string): CardDef; hero(id: string): HeroDef; cards(): CardDef[]; heroes(): HeroDef[] }
export interface CardRef { id: EntityId; cardId: string }
export interface MinionState {
  id: EntityId; cardId: string; owner: PlayerId;
  atk: number; hp: number; maxHp: number; tempAtk: number;
  keywords: Keyword[]; attacksMade: number; playedOnTurn: number; frozenOnTurn: number | null;
  windup: number | null; heat: number | null; heatMax: number | null; parts: string[];
}
export interface TrapState { id: EntityId; cardId: string; setOnTurn: number }
export interface PlayerState {
  heroId: string; hp: number; armor: number; abilityUsedOnTurn: number | null;
  maxCoins: number; coins: number; debt: number; borrowedOnTurn: number | null;
  deck: CardRef[]; hand: CardRef[]; board: MinionState[]; traps: TrapState[]; graveyard: string[];
  fatigue: number; mulliganDone: boolean;
}
export interface GameState {
  rng: number; turn: number; active: PlayerId; first: PlayerId;
  phase: 'mulligan' | 'main' | 'over'; winner: PlayerId | 'draw' | null; nextId: EntityId;
  players: [PlayerState, PlayerState];
}
export type Action =
  | { t: 'mulligan'; p: PlayerId; replace: EntityId[] }
  | { t: 'play'; p: PlayerId; card: EntityId; pos?: number; target?: EntityId }
  | { t: 'attack'; p: PlayerId; attacker: EntityId; target: EntityId }
  | { t: 'heroAbility'; p: PlayerId; target?: EntityId }
  | { t: 'borrow'; p: PlayerId }
  | { t: 'endTurn'; p: PlayerId }
  | { t: 'concede'; p: PlayerId };
export type GameEvent =
  | { e: 'draw'; p: PlayerId; card: EntityId } | { e: 'burn'; p: PlayerId; cardId: string } | { e: 'fatigue'; p: PlayerId; n: number }
  | { e: 'turnStart'; p: PlayerId; turn: number } | { e: 'turnEnd'; p: PlayerId }
  | { e: 'coins'; p: PlayerId; coins: number; maxCoins: number; debt: number }
  | { e: 'play'; p: PlayerId; card: EntityId; cardId: string }
  | { e: 'summon'; p: PlayerId; minion: EntityId; cardId: string; pos: number } | { e: 'summonFailed'; p: PlayerId; cardId: string }
  | { e: 'attack'; attacker: EntityId; target: EntityId }
  | { e: 'damage'; target: EntityId; n: number; source: EntityId | null } | { e: 'heal'; target: EntityId; n: number }
  | { e: 'shieldPop'; target: EntityId } | { e: 'buff'; target: EntityId; atk: number; hp: number } | { e: 'freeze'; target: EntityId }
  | { e: 'death'; minion: EntityId; cardId: string }
  | { e: 'trapSet'; p: PlayerId; trap: EntityId } | { e: 'trapSprung'; p: PlayerId; trap: EntityId; cardId: string }
  | { e: 'windTick'; minion: EntityId; windup: number } | { e: 'wake'; minion: EntityId }
  | { e: 'heat'; minion: EntityId; heat: number } | { e: 'explode'; minion: EntityId }
  | { e: 'attach'; minion: EntityId; partCardId: string } | { e: 'complete'; minion: EntityId }
  | { e: 'loopGuard' } | { e: 'gameOver'; winner: PlayerId | 'draw' };
export interface ActionResult { state: GameState; events: GameEvent[] }
export interface GameConfig { seed: number; decks: [string[], string[]]; heroes: [string, string]; first?: PlayerId }
```

- `makeDb(cards: CardDef[], heroes: HeroDef[]): CardDb` throws on duplicate ids or unknown lookups; always contains `HIDDEN_CARD = 'sys-hidden'` and `HIDDEN_TRAP = 'sys-hidden-trap'` (0-cost cards that never act).
- `WELCOME_DRINK = 'tok-welcome'`: `createGame` throws if the db lacks it. Its definition lives in the cards package (Task 11); the engine fixture defines the same id.
- `createGame(cfg: GameConfig, db: CardDb): GameState` — shuffles each deck with the seeded RNG, deals 3 to `first` (default 0) and 4 to the other, `phase: 'mulligan'`, `turn: 0`.
- `applyAction(state: GameState, action: Action, db: CardDb): ActionResult` and `class IllegalAction extends Error { reason: string }`. This task implements `mulligan` and `concede`; later tasks add the other action types to the same dispatcher.
- `scenario(db, opts?: { turn?: number; active?: PlayerId; seed?: number })` builder with `.hero(p, { heroId?, hp?, armor? })`, `.coins(p, coins, maxCoins?)`, `.hand(p, ids)`, `.deck(p, ids)`, `.board(p, Array<string | (Partial<MinionState> & { cardId: string })>)`, `.traps(p, ids)`, `.build(): GameState` (phase `main`, default turn 5, `first: 0`, heroes = `db.heroes()[0]` at 30 health and 0 armor, coins 0/0, empty zones unless set, minions placed with `playedOnTurn = turn - 1` and windup/heat taken from their defs unless overridden) and `idOf(state, p, zone: 'hand' | 'board' | 'traps' | 'deck', index): EntityId`.

- [ ] **Step 1: Write the fixtures and the failing tests**

`test/fixtures.ts` exports `FIX_DB`, built with `makeDb`, holding: `t-vanilla-1-1` (minion 1, 1/1), `t-vanilla-3-3` (minion 3, 3/3), `tok-welcome` (spell 0, `cast: tip 1`), a test hero `t-hero` (`cast: armor 2`), plus each later task's fixture cards (add them there). `test/create.test.ts`:

```ts
const DECK = Array(30).fill('t-vanilla-1-1');
const cfg = { seed: 1, decks: [DECK, DECK] as [string[], string[]], heroes: ['t-hero', 't-hero'] as [string, string] };
it('deals 3 to the first player and 4 to the second', () => {
  const s = createGame(cfg, FIX_DB);
  expect(s.phase).toBe('mulligan'); expect(s.players[0].hand).toHaveLength(3); expect(s.players[1].hand).toHaveLength(4);
  expect(s.players[0].deck).toHaveLength(27); expect(s.players[0].hp).toBe(30);
});
it('starts turn 1 for the first player after both mulligans, second gets the welcome drink', () => {
  let s = createGame(cfg, FIX_DB);
  s = applyAction(s, { t: 'mulligan', p: 1, replace: [] }, FIX_DB).state;
  expect(s.phase).toBe('mulligan');
  const r = applyAction(s, { t: 'mulligan', p: 0, replace: [] }, FIX_DB); s = r.state;
  expect(s.phase).toBe('main'); expect(s.turn).toBe(1); expect(s.active).toBe(0);
  expect(s.players[0].hand).toHaveLength(4); expect(s.players[0].coins).toBe(1); expect(s.players[0].maxCoins).toBe(1);
  expect(s.players[1].hand.map(c => c.cardId)).toContain('tok-welcome'); expect(s.players[1].hand).toHaveLength(5);
  expect(r.events).toContainEqual({ e: 'turnStart', p: 0, turn: 1 });
});
it('mulligan replaces exactly the chosen cards, deterministically', () => {
  const mixed = [...Array(15).fill('t-vanilla-1-1'), ...Array(15).fill('t-vanilla-3-3')];
  const c2 = { ...cfg, decks: [mixed, mixed] as [string[], string[]] };
  const a = createGame(c2, FIX_DB); const ids = a.players[0].hand.slice(0, 2).map(c => c.id);
  const ra = applyAction(a, { t: 'mulligan', p: 0, replace: ids }, FIX_DB).state;
  const rb = applyAction(createGame(c2, FIX_DB), { t: 'mulligan', p: 0, replace: ids }, FIX_DB).state;
  expect(ra).toEqual(rb); expect(ra.players[0].hand).toHaveLength(3); expect(ra.players[0].deck).toHaveLength(27);
  expect(ra.players[0].hand.map(c => c.id)).not.toContain(ids[0]);
});
it('rejects a second mulligan, a mulligan of cards not in hand, and actions after the game is over', () => {
  const s = createGame(cfg, FIX_DB);
  expect(() => applyAction(s, { t: 'mulligan', p: 0, replace: [9999] }, FIX_DB)).toThrow(IllegalAction);
  const once = applyAction(s, { t: 'mulligan', p: 0, replace: [] }, FIX_DB).state;
  expect(() => applyAction(once, { t: 'mulligan', p: 0, replace: [] }, FIX_DB)).toThrow(IllegalAction);
  const over = applyAction(once, { t: 'concede', p: 0 }, FIX_DB);
  expect(over.state.winner).toBe(1); expect(over.events).toContainEqual({ e: 'gameOver', winner: 1 });
  expect(() => applyAction(over.state, { t: 'concede', p: 1 }, FIX_DB)).toThrow(IllegalAction);
});
it('does not mutate its input', () => {
  const s = createGame(cfg, FIX_DB); const copy = structuredClone(s);
  applyAction(s, { t: 'mulligan', p: 0, replace: [] }, FIX_DB); expect(s).toEqual(copy);
});
```

- [ ] **Step 2: Run them to see them fail**

Run: `pnpm vitest run packages/engine/test/create.test.ts`
Expected: FAIL, missing modules.

- [ ] **Step 3: Implement `types.ts`, `db.ts`, `create.ts`, `apply.ts` (mulligan, concede), `index.ts`, `testing/scenario.ts`**

`applyAction` begins with `structuredClone(state)` and pushes events into an array passed down to helpers. Turn start is a call into `turn.ts`'s `startTurn` — create that file here with only coin refill and draw; Task 3 completes it.

- [ ] **Step 4: Run the tests to see them pass**

Run: `pnpm vitest run packages/engine/test/create.test.ts && pnpm typecheck`
Expected: PASS, typecheck clean.

- [ ] **Step 5: Commit**

```bash
git add packages/engine
git commit -m "feat(engine): types, card db, game creation and mulligan"
```

---

### Task 3: Turn cycle, coins, borrowing, drawing and fatigue

**Files:**
- Modify: `packages/engine/src/turn.ts`, `src/apply.ts` (add `endTurn`, `borrow`)
- Test: `packages/engine/test/turn.test.ts`

**Interfaces:**
- Produces: `startTurn(s: GameState, events: GameEvent[], db: CardDb): void`, `endTurn(...)`, `drawCard(s, p, events, db): void`, `addToHand(s, p, cardId, events): void` (burns when hand is 10).
- Turn start order: max +1 (cap 10) → coins = max − debt, debt = 0, `coins` event → reset `attacksMade` → windup ticks (Task 7) → `turnStart` triggers (Task 6) → draw 1. Turn end order: `turnEnd` triggers → clear `tempAtk` on all minions → thaw (Task 5) → `turnEnd` event → active flips, `turn` +1 → `startTurn`.

- [ ] **Step 1: Write the failing tests**

```ts
it('grows coins by one per own turn up to 10 and drops unspent coins', () => {
  let s = scenario(FIX_DB, { turn: 1, active: 0 }).coins(0, 0, 0).coins(1, 0, 0).deck(0, Array(20).fill('t-vanilla-1-1')).deck(1, Array(20).fill('t-vanilla-1-1')).build();
  const maxes: number[] = [];
  for (let i = 0; i < 24; i++) { s = applyAction(s, { t: 'endTurn', p: s.active }, FIX_DB).state; if (s.active === 0) maxes.push(s.players[0].maxCoins); }
  expect(maxes.slice(0, 4)).toEqual([1, 2, 3, 4]); expect(Math.max(...maxes)).toBe(10); expect(s.players[0].coins).toBe(s.players[0].maxCoins);
});
it('borrow gives a coin now and one fewer next turn, once per turn, own turn only', () => {
  let s = scenario(FIX_DB, { active: 0 }).coins(0, 3, 3).deck(0, ['t-vanilla-1-1', 't-vanilla-1-1']).deck(1, ['t-vanilla-1-1']).build();
  s = applyAction(s, { t: 'borrow', p: 0 }, FIX_DB).state;
  expect(s.players[0].coins).toBe(4); expect(s.players[0].debt).toBe(1);
  expect(() => applyAction(s, { t: 'borrow', p: 0 }, FIX_DB)).toThrow(IllegalAction);
  expect(() => applyAction(s, { t: 'borrow', p: 1 }, FIX_DB)).toThrow(IllegalAction);
  s = applyAction(s, { t: 'endTurn', p: 0 }, FIX_DB).state; s = applyAction(s, { t: 'endTurn', p: 1 }, FIX_DB).state;
  expect(s.players[0].maxCoins).toBe(4); expect(s.players[0].coins).toBe(3); expect(s.players[0].debt).toBe(0);
});
it('draws one at turn start and burns when the hand holds 10', () => {
  let s = scenario(FIX_DB, { active: 1 }).hand(0, Array(10).fill('t-vanilla-1-1')).deck(0, ['t-vanilla-3-3']).deck(1, ['t-vanilla-1-1']).build();
  const r = applyAction(s, { t: 'endTurn', p: 1 }, FIX_DB);
  expect(r.state.players[0].hand).toHaveLength(10); expect(r.events).toContainEqual({ e: 'burn', p: 0, cardId: 't-vanilla-3-3' });
});
it('fatigue deals 1, then 2, and can end the game', () => {
  let s = scenario(FIX_DB, { active: 1 }).hero(0, { hp: 2 }).deck(1, Array(5).fill('t-vanilla-1-1')).build();
  s = applyAction(s, { t: 'endTurn', p: 1 }, FIX_DB).state; expect(s.players[0].hp).toBe(1);
  s = applyAction(s, { t: 'endTurn', p: 0 }, FIX_DB).state;
  const r = applyAction(s, { t: 'endTurn', p: 1 }, FIX_DB);
  expect(r.state.winner).toBe(1); expect(r.events).toContainEqual({ e: 'fatigue', p: 0, n: 2 });
});
it('only the active player may end the turn', () => {
  const s = scenario(FIX_DB, { active: 0 }).build();
  expect(() => applyAction(s, { t: 'endTurn', p: 1 }, FIX_DB)).toThrow(IllegalAction);
});
```

- [ ] **Step 2: Run them to see them fail**

Run: `pnpm vitest run packages/engine/test/turn.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implement the turn cycle, `borrow`, `drawCard`, `addToHand` and fatigue in `turn.ts`; wire `endTurn` and `borrow` in `apply.ts`**

Fatigue damage goes through the hero-damage path (armor first) and then the win check from Task 5; until Task 5 lands, set `winner` directly when hp ≤ 0 and replace it with the shared check in Task 5.

- [ ] **Step 4: Run the tests to see them pass**

Run: `pnpm vitest run packages/engine/test && pnpm typecheck`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add packages/engine
git commit -m "feat(engine): turn cycle, coins, borrowing, drawing and fatigue"
```

---

### Task 4: Playing cards, targeting, effects and hero abilities

**Files:**
- Create: `packages/engine/src/targets.ts`, `src/effects.ts`, `src/play.ts`
- Modify: `src/apply.ts` (add `play`, `heroAbility`), `test/fixtures.ts`
- Test: `packages/engine/test/play.test.ts`

**Interfaces:**
- Produces: `resolveTargets(s, spec: TargetSpec, ctx: EffectCtx): EntityId[]`, `isValidChoice(s, spec, ctx, target: EntityId): boolean`, `runAbility(s, ability: Ability, ctx: EffectCtx, events, db): void`, `evalAmount(s, n: Amount, ctx): number`, with
  `interface EffectCtx { owner: PlayerId; source: EntityId | null; chosen?: EntityId; host?: EntityId; triggerSource?: EntityId; cancelled?: boolean }`.
- `summon(s, p, cardId, pos, events, db): EntityId | null` (null + `summonFailed` when the board has 7).
- `play` rules: the card must be in the player's hand and cost ≤ coins; minions go to `pos` (default: right end); a `choose*` target on a **spell** or a **hero ability** must be supplied and valid, and if no valid target exists the card is unplayable; a `choose*` target on a minion's `play` ability is optional when nothing is valid. Stealthed enemy minions are never valid choices; area (`all*`) and random effects still hit them. Spells resolve `cast` abilities. Hero ability costs 2, once per turn (`abilityUsedOnTurn`).
- Chosen targets for `chooseEnemy`, `chooseAny`: heroes count; `chooseMinion` and the `*Minion` specs: minions only.
- `buff` with `untilTurnEnd` adds to `tempAtk` only (its `hp` must be 0); `tempAtk` is cleared at every turn end.

- [ ] **Step 1: Add fixture cards and write the failing tests**

Fixture cards: `t-bolt` (spell 1, cast chooseAny damage 2), `t-snipe` (spell 1, cast chooseEnemyMinion damage 3), `t-healer` (minion 2, 1/1, play: heal 3 friendlyHero), `t-summoner` (minion 2, 1/1, play: summon `t-vanilla-1-1` ×2), `t-drawer` (spell 1, cast draw 2), `t-buffer` (minion 1, 1/1, play chooseFriendlyMinion buff +2/+2), `t-gift` (spell 0, cast addToHand `t-vanilla-1-1` ×3), `t-sneak` (minion 1, 1/1, keywords stealth).

```ts
it('plays a minion: pays, places at the right end, cannot attack this turn', () => {
  let s = scenario(FIX_DB).coins(0, 3, 3).hand(0, ['t-vanilla-3-3']).board(0, ['t-vanilla-1-1']).build();
  const r = applyAction(s, { t: 'play', p: 0, card: idOf(s, 0, 'hand', 0) }, FIX_DB);
  expect(r.state.players[0].coins).toBe(0); expect(r.state.players[0].board.map(m => m.cardId)).toEqual(['t-vanilla-1-1', 't-vanilla-3-3']);
  expect(() => applyAction(r.state, { t: 'attack', p: 0, attacker: r.state.players[0].board[1]!.id, target: 2 }, FIX_DB)).toThrow(IllegalAction);
});
it('rejects a card that costs more than the coins', () => {
  const s = scenario(FIX_DB).coins(0, 2, 2).hand(0, ['t-vanilla-3-3']).build();
  expect(() => applyAction(s, { t: 'play', p: 0, card: idOf(s, 0, 'hand', 0) }, FIX_DB)).toThrow(IllegalAction);
});
it('a targeted spell needs a valid target; stealthed enemies are not valid', () => {
  const s = scenario(FIX_DB).coins(0, 5, 5).hand(0, ['t-snipe']).board(1, ['t-sneak']).build();
  const card = idOf(s, 0, 'hand', 0);
  expect(() => applyAction(s, { t: 'play', p: 0, card }, FIX_DB)).toThrow(IllegalAction);
  expect(() => applyAction(s, { t: 'play', p: 0, card, target: idOf(s, 1, 'board', 0) }, FIX_DB)).toThrow(IllegalAction);
});
it('summon into a full board fails without exceeding 7', () => {
  const s = scenario(FIX_DB).coins(0, 5, 5).hand(0, ['t-summoner']).board(0, Array(6).fill('t-vanilla-1-1')).build();
  const r = applyAction(s, { t: 'play', p: 0, card: idOf(s, 0, 'hand', 0) }, FIX_DB);
  expect(r.state.players[0].board).toHaveLength(7); expect(r.events.filter(e => e.e === 'summonFailed')).toHaveLength(2);
});
it('draw and add-to-hand burn past 10 cards', () => {
  const s = scenario(FIX_DB).coins(0, 5, 5).hand(0, ['t-drawer', ...Array(8).fill('t-vanilla-1-1'), 't-gift']).deck(0, ['t-vanilla-3-3', 't-vanilla-3-3']).build();
  let r = applyAction(s, { t: 'play', p: 0, card: idOf(s, 0, 'hand', 0) }, FIX_DB);
  expect(r.state.players[0].hand).toHaveLength(10); expect(r.events.filter(e => e.e === 'burn')).toHaveLength(1);
  r = applyAction(r.state, { t: 'play', p: 0, card: r.state.players[0].hand.find(c => c.cardId === 't-gift')!.id }, FIX_DB);
  expect(r.state.players[0].hand).toHaveLength(10); expect(r.events.filter(e => e.e === 'burn')).toHaveLength(2);
});
it('the welcome drink adds a coin; the hero ability costs 2 and works once per turn', () => {
  let s = scenario(FIX_DB).coins(0, 4, 4).hand(0, ['tok-welcome']).build();
  s = applyAction(s, { t: 'play', p: 0, card: idOf(s, 0, 'hand', 0) }, FIX_DB).state; expect(s.players[0].coins).toBe(5);
  s = applyAction(s, { t: 'heroAbility', p: 0 }, FIX_DB).state;
  expect(s.players[0].coins).toBe(3); expect(s.players[0].armor).toBe(2);
  expect(() => applyAction(s, { t: 'heroAbility', p: 0 }, FIX_DB)).toThrow(IllegalAction);
});
```

- [ ] **Step 2: Run them to see them fail**

Run: `pnpm vitest run packages/engine/test/play.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implement `targets.ts`, `effects.ts`, `play.ts`; wire `play` and `heroAbility`**

Effects with `to` use that spec; otherwise the ability's `target`; `self` is the source minion. Summons from a minion's ability go to the right of the source; from spells, to the right end. `heal` never raises above `maxHp` (heroes: 30). Effects that target a dead or removed entity do nothing. Deaths are resolved after the whole action by Task 5's loop; until then, remove minions at hp ≤ 0 at the end of `applyAction`.

- [ ] **Step 4: Run the tests to see them pass**

Run: `pnpm vitest run packages/engine/test && pnpm typecheck`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add packages/engine
git commit -m "feat(engine): playing cards, targeting, effects and hero abilities"
```

---

### Task 5: Combat, keywords, deaths and the end of the game

**Files:**
- Create: `packages/engine/src/damage.ts`, `src/combat.ts`, `src/deaths.ts`
- Modify: `src/apply.ts` (add `attack`), `src/turn.ts` (thaw), `test/fixtures.ts`
- Test: `packages/engine/test/combat.test.ts`

**Interfaces:**
- Produces: `dealDamage(s, target: EntityId, n: number, source: EntityId | null, events, db): number` (returns damage actually dealt), `heal(...)`, `hasKeyword(s, m: MinionState, k: Keyword, db): boolean`, `attackOf(m, db): number` (`atk + tempAtk` + `whileDamaged.atk` when damaged — Task 8 fills the tipsy part), `resolveDeaths(s, events, db): void`, `checkGameOver(s, events): boolean`.
- Attack legality: attacker is the active player's minion, awake (`windup === null`), not frozen, `attacksMade === 0`, and played before this turn unless it has `charge`; the target is an enemy minion or the enemy hero; if any enemy minion has `guard` and no `stealth`, the target must be one of those; stealthed minions cannot be attacked.
- Attack order: `attack` event → defender's traps (Task 6) → if the attacker is gone or `cancelled`, stop (the attack is still used) → attacker loses `stealth` → simultaneous damage (target hero deals 0) → `attacksMade` +1 → heat (Task 7) → `resolveDeaths`.
- `dealDamage`: n ≤ 0 does nothing; `shield` absorbs one hit (`shieldPop`, removes the keyword, returns 0); heroes lose armor first; a `poison` source destroys a minion it damaged; a `lifesteal` source heals its owner's hero by the damage dealt; a stealthed source loses stealth.
- `resolveDeaths`: repeat until stable — collect minions at hp ≤ 0 (active player's board left to right, then the other), remove them, push `cardId` to the owner's graveyard, emit `death`, then fire their `death` abilities in that order (summons appear at the dead minion's former index). Then `checkGameOver`: both heroes ≤ 0 → `'draw'`, else the surviving side wins; emit `gameOver` once, set `phase: 'over'`; nothing resolves after that.
- Freeze: `frozenOnTurn = state.turn`; frozen minions cannot attack; at the end of the owner's turn a minion thaws when `frozenOnTurn < state.turn`.

- [ ] **Step 1: Add fixture cards and write the failing tests**

Fixture cards: `t-guard` (minion 2, 2/3, guard), `t-shield` (minion 2, 1/2, shield), `t-viper` (minion 2, 1/1, poison), `t-leech` (minion 2, 2/2, lifesteal), `t-rusher` (minion 2, 2/1, charge), `t-frost` (spell 1, cast chooseEnemyMinion freeze), `t-nova` (spell 0, cast damage 30 to `enemyHero` and damage 30 to `friendlyHero`).

```ts
it('trades damage and records the dead in the graveyard', () => {
  const s = scenario(FIX_DB).board(0, ['t-vanilla-3-3']).board(1, ['t-guard']).build();
  const r = applyAction(s, { t: 'attack', p: 0, attacker: idOf(s, 0, 'board', 0), target: idOf(s, 1, 'board', 0) }, FIX_DB);
  expect(r.state.players[1].board).toHaveLength(0); expect(r.state.players[0].board[0]!.hp).toBe(1);
  expect(r.state.players[1].graveyard).toEqual(['t-guard']);
});
it('guard must be attacked first; a stealthed guard does not count and cannot be attacked', () => {
  const s = scenario(FIX_DB).board(0, ['t-vanilla-3-3']).board(1, ['t-guard', 't-vanilla-1-1']).build();
  expect(() => applyAction(s, { t: 'attack', p: 0, attacker: idOf(s, 0, 'board', 0), target: 2 }, FIX_DB)).toThrow(IllegalAction);
  const t = scenario(FIX_DB).board(0, ['t-vanilla-3-3']).board(1, [{ cardId: 't-guard', keywords: ['guard', 'stealth'] }]).build();
  expect(() => applyAction(t, { t: 'attack', p: 0, attacker: idOf(t, 0, 'board', 0), target: idOf(t, 1, 'board', 0) }, FIX_DB)).toThrow(IllegalAction);
  expect(applyAction(t, { t: 'attack', p: 0, attacker: idOf(t, 0, 'board', 0), target: 2 }, FIX_DB).state.players[1].hp).toBe(27);
});
it('shield absorbs one hit, poison kills, poison into shield only pops it', () => {
  const s = scenario(FIX_DB).board(0, ['t-viper', 't-viper']).board(1, ['t-shield']).build();
  let r = applyAction(s, { t: 'attack', p: 0, attacker: idOf(s, 0, 'board', 0), target: idOf(s, 1, 'board', 0) }, FIX_DB);
  expect(r.state.players[1].board[0]!.keywords).not.toContain('shield'); expect(r.state.players[1].board[0]!.hp).toBe(2);
  expect(r.state.players[0].board).toHaveLength(1);              // the first viper died to the 1 damage back
  r = applyAction(r.state, { t: 'attack', p: 0, attacker: idOf(r.state, 0, 'board', 0), target: idOf(r.state, 1, 'board', 0) }, FIX_DB);
  expect(r.state.players[1].board).toHaveLength(0);
});
it('lifesteal heals up to 30; armor absorbs hero damage first', () => {
  const s = scenario(FIX_DB).hero(0, { hp: 29 }).hero(1, { armor: 1 }).board(0, ['t-leech']).build();
  const r = applyAction(s, { t: 'attack', p: 0, attacker: idOf(s, 0, 'board', 0), target: 2 }, FIX_DB);
  expect(r.state.players[0].hp).toBe(30); expect(r.state.players[1].armor).toBe(0); expect(r.state.players[1].hp).toBe(29);
});
it('charge attacks on the turn played; a minion attacks only once', () => {
  let s = scenario(FIX_DB).coins(0, 2, 2).hand(0, ['t-rusher']).build();
  s = applyAction(s, { t: 'play', p: 0, card: idOf(s, 0, 'hand', 0) }, FIX_DB).state;
  s = applyAction(s, { t: 'attack', p: 0, attacker: idOf(s, 0, 'board', 0), target: 2 }, FIX_DB).state;
  expect(() => applyAction(s, { t: 'attack', p: 0, attacker: idOf(s, 0, 'board', 0), target: 2 }, FIX_DB)).toThrow(IllegalAction);
});
it('a minion frozen on the enemy turn misses its next turn and thaws after it', () => {
  let s = scenario(FIX_DB, { active: 1 }).coins(1, 1, 1).hand(1, ['t-frost']).board(0, ['t-vanilla-3-3']).deck(0, Array(5).fill('t-vanilla-1-1')).deck(1, Array(5).fill('t-vanilla-1-1')).build();
  s = applyAction(s, { t: 'play', p: 1, card: idOf(s, 1, 'hand', 0), target: idOf(s, 0, 'board', 0) }, FIX_DB).state;
  s = applyAction(s, { t: 'endTurn', p: 1 }, FIX_DB).state;
  expect(() => applyAction(s, { t: 'attack', p: 0, attacker: idOf(s, 0, 'board', 0), target: 2 }, FIX_DB)).toThrow(IllegalAction);
  s = applyAction(s, { t: 'endTurn', p: 0 }, FIX_DB).state; s = applyAction(s, { t: 'endTurn', p: 1 }, FIX_DB).state;
  expect(applyAction(s, { t: 'attack', p: 0, attacker: idOf(s, 0, 'board', 0), target: 2 }, FIX_DB).state.players[1].hp).toBe(27);
});
it('both heroes at 0 in one action is a draw and ends the game', () => {
  const s = scenario(FIX_DB).coins(0, 1, 1).hand(0, ['t-nova', 't-vanilla-1-1']).build();
  const r = applyAction(s, { t: 'play', p: 0, card: idOf(s, 0, 'hand', 0) }, FIX_DB);
  expect(r.state.winner).toBe('draw'); expect(r.state.phase).toBe('over');
  expect(r.events.filter(e => e.e === 'gameOver')).toHaveLength(1);
  expect(() => applyAction(r.state, { t: 'play', p: 0, card: idOf(r.state, 0, 'hand', 0) }, FIX_DB)).toThrow(IllegalAction);
});
```

- [ ] **Step 2: Run them to see them fail**

Run: `pnpm vitest run packages/engine/test/combat.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implement `damage.ts`, `combat.ts`, `deaths.ts`; wire `attack`; route fatigue (Task 3) and all effect damage through `dealDamage` + `resolveDeaths`**

- [ ] **Step 4: Run the tests to see them pass**

Run: `pnpm vitest run packages/engine/test && pnpm typecheck`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add packages/engine
git commit -m "feat(engine): combat, keywords, deaths and game end"
```

---

### Task 6: Triggers, loop guard and traps

**Files:**
- Create: `packages/engine/src/triggers.ts`, `src/traps.ts`
- Modify: `src/play.ts`, `src/combat.ts`, `src/turn.ts`, `src/deaths.ts`, `test/fixtures.ts`
- Test: `packages/engine/test/triggers.test.ts`, `packages/engine/test/traps.test.ts`

**Interfaces:**
- Produces: `fire(s, minion: MinionState, on: Trigger, ctx: Partial<EffectCtx>, events, db): void` (counts resolutions; at 300 in one action it emits `loopGuard` once and stops firing for the rest of that action), `fireAll(s, p: PlayerId, on: Trigger, events, db)` (that player's minions left to right), `springTraps(s, owner: PlayerId, kind: TrapTrigger, ctx: EffectCtx, events, db): void`.
- Trap play: type `trap` cards are played with a `play` action, cost paid, moved to `traps` (max 3; a 4th is illegal), event `trapSet` without the card id.
- Springing: only the non-active player's traps spring, in the order they were set; once the trigger source (attacker or played minion) has left the board, later traps for that same event do not spring and stay set; each sprung trap leaves the zone, emits `trapSprung` (with `cardId`), then runs its `cast` abilities with `triggerSource` = the attacker or the played minion. `enemyAttacks` and `enemyAttacksHero` spring before attack damage; `enemyPlaysMinion` after the minion's `play` ability; `enemyCastsSpell` after the spell resolves; `friendlyMinionDies` after a death of the trap owner's minion. `cancelAttack` sets `ctx.cancelled`.
- `play` trigger order for minions: place → `play` abilities → heat (Task 7) → `resolveDeaths` → enemy `enemyPlaysMinion` traps → `resolveDeaths`. Spells: `cast` abilities → `resolveDeaths` → enemy `enemyCastsSpell` traps → `resolveDeaths`. `turnStart`/`turnEnd` fire for the owner's minions only.

- [ ] **Step 1: Add fixture cards and write the failing tests**

Fixture cards: `t-echo` (minion 1, 1/1, death: summon `t-echo`, then damage 1 to allMinions), `t-death-summon` (minion 2, 1/1, death: summon `t-vanilla-1-1`), `t-ticker` (minion 1, 0/3, turnStart: damage 1 enemyHero), `t-pit` (trap 1, enemyAttacks, cast: destroy triggerSource), `t-ambush` (trap 1, enemyPlaysMinion, cast: damage 2 triggerSource), `t-ward` (trap 1, enemyCastsSpell, cast: armor 3), `t-grave` (trap 1, friendlyMinionDies, cast: summon `t-vanilla-3-3`).

```ts
it('death summons appear where the minion died', () => {
  const s = scenario(FIX_DB).coins(0, 1, 1).hand(0, ['t-bolt']).board(1, ['t-vanilla-1-1', 't-death-summon', 't-vanilla-3-3']).build();
  const r = applyAction(s, { t: 'play', p: 0, card: idOf(s, 0, 'hand', 0), target: idOf(s, 1, 'board', 1) }, FIX_DB);
  expect(r.state.players[1].board.map(m => m.cardId)).toEqual(['t-vanilla-1-1', 't-vanilla-1-1', 't-vanilla-3-3']);
});
it('turn-start triggers fire for the owner only', () => {
  const s = scenario(FIX_DB, { active: 1 }).board(0, ['t-ticker']).deck(0, ['t-vanilla-1-1']).build();
  const r = applyAction(s, { t: 'endTurn', p: 1 }, FIX_DB);
  expect(r.state.players[1].hp).toBe(29);
});
it('an endless death loop stops with loopGuard and the game goes on', () => {
  const s = scenario(FIX_DB).coins(0, 1, 1).hand(0, ['t-bolt']).board(1, ['t-echo']).build();
  const r = applyAction(s, { t: 'play', p: 0, card: idOf(s, 0, 'hand', 0), target: idOf(s, 1, 'board', 0) }, FIX_DB);
  expect(r.events.filter(e => e.e === 'loopGuard')).toHaveLength(1); expect(r.state.phase).toBe('main');
});
it('a trap that destroys the attacker stops the attack: no damage, attack used', () => {
  const s = scenario(FIX_DB).board(0, ['t-vanilla-3-3', 't-vanilla-3-3']).traps(1, ['t-pit']).build();
  const r = applyAction(s, { t: 'attack', p: 0, attacker: idOf(s, 0, 'board', 0), target: 2 }, FIX_DB);
  expect(r.state.players[1].hp).toBe(30); expect(r.state.players[0].board).toHaveLength(1);
  expect(r.state.players[1].traps).toHaveLength(0); expect(r.events.some(e => e.e === 'trapSprung')).toBe(true);
});
it('traps never spring on their owner\'s turn and the zone holds 3', () => {
  const s = scenario(FIX_DB).coins(0, 5, 5).hand(0, ['t-pit', 't-ward', 't-grave', 't-ambush']).board(0, ['t-vanilla-3-3']).traps(0, []).build();
  let t = s; for (let i = 0; i < 3; i++) t = applyAction(t, { t: 'play', p: 0, card: idOf(t, 0, 'hand', 0) }, FIX_DB).state;
  expect(t.players[0].traps).toHaveLength(3);
  expect(() => applyAction(t, { t: 'play', p: 0, card: idOf(t, 0, 'hand', 0) }, FIX_DB)).toThrow(IllegalAction);
  const r = applyAction(t, { t: 'attack', p: 0, attacker: idOf(t, 0, 'board', 0), target: 2 }, FIX_DB);
  expect(r.state.players[0].traps).toHaveLength(3);
});
it('play, spell and death traps each spring on their own event', () => {
  const s = scenario(FIX_DB).coins(0, 5, 5).hand(0, ['t-vanilla-1-1', 't-bolt']).board(1, ['t-vanilla-1-1']).traps(1, ['t-ambush', 't-ward', 't-grave']).build();
  let r = applyAction(s, { t: 'play', p: 0, card: idOf(s, 0, 'hand', 0) }, FIX_DB);
  expect(r.state.players[0].board).toHaveLength(0);
  r = applyAction(r.state, { t: 'play', p: 0, card: idOf(r.state, 0, 'hand', 0), target: idOf(r.state, 1, 'board', 0) }, FIX_DB);
  expect(r.state.players[1].armor).toBe(3); expect(r.state.players[1].board.map(m => m.cardId)).toEqual(['t-vanilla-3-3']);
  const sprung = r.events.filter(e => e.e === 'trapSprung').map(e => (e as { cardId: string }).cardId);
  expect(sprung).toEqual(['t-grave', 't-ward']);                // the death resolves before the spell trap checks
});
it('two traps for the same event spring in the order they were set', () => {
  const s = scenario(FIX_DB).coins(0, 3, 3).hand(0, ['t-vanilla-3-3']).traps(1, ['t-ward', 't-ambush', 't-ambush']).build();
  const r = applyAction(s, { t: 'play', p: 0, card: idOf(s, 0, 'hand', 0) }, FIX_DB);
  expect(r.events.filter(e => e.e === 'trapSprung').map(e => (e as { trap: number }).trap)).toEqual([idOf(s, 1, 'traps', 1), idOf(s, 1, 'traps', 2)]);
  expect(r.state.players[0].board).toHaveLength(0); expect(r.state.players[1].traps.map(t => t.cardId)).toEqual(['t-ward']);
});
it('once the trigger source is gone, later traps for that event stay set', () => {
  const s = scenario(FIX_DB).coins(0, 1, 1).hand(0, ['t-vanilla-1-1']).traps(1, ['t-ambush', 't-ambush']).build();
  const r = applyAction(s, { t: 'play', p: 0, card: idOf(s, 0, 'hand', 0) }, FIX_DB);
  expect(r.events.filter(e => e.e === 'trapSprung')).toHaveLength(1); expect(r.state.players[1].traps).toHaveLength(1);
});
```

- [ ] **Step 2: Run them to see them fail**

Run: `pnpm vitest run packages/engine/test/triggers.test.ts packages/engine/test/traps.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implement `triggers.ts` and `traps.ts`; call them from play, combat, turn and deaths at the points listed above**

- [ ] **Step 4: Run the tests to see them pass**

Run: `pnpm vitest run packages/engine/test && pnpm typecheck`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add packages/engine
git commit -m "feat(engine): triggers, loop guard and traps"
```

---

### Task 7: Machine mechanics — parts (조립), wind-up (태엽), overheat (과열)

**Files:**
- Create: `packages/engine/src/mechanics/machine.ts`
- Modify: `src/play.ts`, `src/turn.ts`, `src/combat.ts`, `src/effects.ts`, `test/fixtures.ts`
- Test: `packages/engine/test/machine-mechanics.test.ts`

**Interfaces:**
- Produces: `attachPart(s, hostId, partCardId, events, db): void`, `tickWindup(s, p, events, db): void`, `windDown(s, id, n, events, db): void`, `addHeat(s, id, n, events, db): void`.
- Parts: an `equipment` card with `equip.part` is played with `target` = a friendly minion with `tribe: 'machine'` and fewer than 3 parts (otherwise illegal; no valid host → unplayable). Attaching adds `equip.atk` to `atk` and `equip.hp` to `hp` and `maxHp`, pushes the card id, emits `attach`, fires the part's own `attached` abilities with `host` = the minion, and when the third part lands emits `complete` and fires the host's `complete` abilities. Parts vanish with the host.
- Wind-up: a minion with `windup: N` enters with `windup = N` (asleep: cannot attack; guard and other keywords still work). At its owner's turn start it ticks −1 (`windTick`); at 0 it becomes `null`, emits `wake` and fires `wake` abilities. `windDown` to ≤ 0 wakes it at once. Waking does not lift the played-this-turn restriction.
- Overheat: a minion with `overheat: N` enters with `heat = 0`, `heatMax = N`. Heat +1 after it attacks and survives, and +1 when its owner plays another machine minion (not itself). At `heat ≥ heatMax`: emit `explode`, fire `explode` abilities, then destroy it (its `death` abilities fire as usual).

- [ ] **Step 1: Add fixture cards and write the failing tests**

Fixture cards: `t-frame` (minion 2, 2/2, machine, complete: damage 3 allEnemies), `t-gear` (equipment 1, part, +1/+1), `t-spring` (minion 3, 4/4, machine, windup 2, wake: damage 2 enemyHero), `t-key` (spell 1, cast chooseFriendlyMachine windDown 2), `t-boiler` (minion 2, 3/3, machine, overheat 2, explode: damage 2 allEnemies), `t-cog` (minion 1, 1/1, machine).

```ts
it('parts add stats, need a machine host, cap at 3 and trigger complete', () => {
  let s = scenario(FIX_DB).coins(0, 9, 9).hand(0, ['t-gear', 't-gear', 't-gear', 't-gear']).board(0, ['t-frame', 't-vanilla-1-1']).board(1, ['t-vanilla-1-1']).build();
  const host = idOf(s, 0, 'board', 0);
  expect(() => applyAction(s, { t: 'play', p: 0, card: idOf(s, 0, 'hand', 0), target: idOf(s, 0, 'board', 1) }, FIX_DB)).toThrow(IllegalAction);
  let r!: ActionResult; for (let i = 0; i < 3; i++) { r = applyAction(s, { t: 'play', p: 0, card: idOf(s, 0, 'hand', 0), target: host }, FIX_DB); s = r.state; }
  expect(s.players[0].board[0]).toMatchObject({ atk: 5, hp: 5, maxHp: 5, parts: ['t-gear', 't-gear', 't-gear'] });
  expect(r.events).toContainEqual({ e: 'complete', minion: host }); expect(s.players[1].board).toHaveLength(0); expect(s.players[1].hp).toBe(27);
  expect(() => applyAction(s, { t: 'play', p: 0, card: idOf(s, 0, 'hand', 0), target: host }, FIX_DB)).toThrow(IllegalAction);
});
it('wind-up sleeps, ticks on its owner\'s turns and wakes with its effect', () => {
  let s = scenario(FIX_DB).coins(0, 3, 3).hand(0, ['t-spring']).deck(0, Array(5).fill('t-vanilla-1-1')).deck(1, Array(5).fill('t-vanilla-1-1')).build();
  s = applyAction(s, { t: 'play', p: 0, card: idOf(s, 0, 'hand', 0) }, FIX_DB).state;
  s = applyAction(s, { t: 'endTurn', p: 0 }, FIX_DB).state; s = applyAction(s, { t: 'endTurn', p: 1 }, FIX_DB).state;
  expect(s.players[0].board[0]!.windup).toBe(1);
  expect(() => applyAction(s, { t: 'attack', p: 0, attacker: idOf(s, 0, 'board', 0), target: 2 }, FIX_DB)).toThrow(IllegalAction);
  s = applyAction(s, { t: 'endTurn', p: 0 }, FIX_DB).state; const r = applyAction(s, { t: 'endTurn', p: 1 }, FIX_DB);
  expect(r.state.players[0].board[0]!.windup).toBeNull(); expect(r.state.players[1].hp).toBe(28);
  expect(applyAction(r.state, { t: 'attack', p: 0, attacker: idOf(r.state, 0, 'board', 0), target: 2 }, FIX_DB).state.players[1].hp).toBe(24);
});
it('winding down to 0 wakes at once, but a minion played this turn still cannot attack', () => {
  let s = scenario(FIX_DB).coins(0, 9, 9).hand(0, ['t-spring', 't-key']).build();
  s = applyAction(s, { t: 'play', p: 0, card: idOf(s, 0, 'hand', 0) }, FIX_DB).state;
  const r = applyAction(s, { t: 'play', p: 0, card: idOf(s, 0, 'hand', 0), target: idOf(s, 0, 'board', 0) }, FIX_DB);
  expect(r.state.players[0].board[0]!.windup).toBeNull(); expect(r.state.players[1].hp).toBe(28);
  expect(() => applyAction(r.state, { t: 'attack', p: 0, attacker: idOf(r.state, 0, 'board', 0), target: 2 }, FIX_DB)).toThrow(IllegalAction);
});
it('overheat rises on attacks and on other machines, then explodes and dies', () => {
  let s = scenario(FIX_DB).coins(0, 5, 5).hand(0, ['t-cog']).board(0, ['t-boiler']).board(1, ['t-vanilla-1-1']).build();
  s = applyAction(s, { t: 'play', p: 0, card: idOf(s, 0, 'hand', 0) }, FIX_DB).state;
  expect(s.players[0].board[0]!.heat).toBe(1);
  const r = applyAction(s, { t: 'attack', p: 0, attacker: idOf(s, 0, 'board', 0), target: 2 }, FIX_DB);
  expect(r.events.some(e => e.e === 'explode')).toBe(true);
  expect(r.state.players[0].board.map(m => m.cardId)).toEqual(['t-cog']); expect(r.state.players[1].board).toHaveLength(0);
  expect(r.state.players[1].hp).toBe(25);
});
it('an explosion that kills the enemy hero ends the game', () => {
  const s = scenario(FIX_DB).hero(1, { hp: 4 }).board(0, [{ cardId: 't-boiler', heat: 1 }]).build();
  const r = applyAction(s, { t: 'attack', p: 0, attacker: idOf(s, 0, 'board', 0), target: 2 }, FIX_DB);
  expect(r.events.some(e => e.e === 'explode')).toBe(true); expect(r.state.winner).toBe(0);    // 3 from the attack, 2 from the blast
});
```

- [ ] **Step 2: Run them to see them fail**

Run: `pnpm vitest run packages/engine/test/machine-mechanics.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implement `mechanics/machine.ts` and hook it into play, turn start, combat and the `windDown`/`addHeat` effects**

- [ ] **Step 4: Run the tests to see them pass**

Run: `pnpm vitest run packages/engine/test && pnpm typecheck`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add packages/engine
git commit -m "feat(engine): machine mechanics - parts, wind-up, overheat"
```

---

### Task 8: Tavern mechanics — toast (건배), tip (팁), tipsy (취기)

**Files:**
- Create: `packages/engine/src/mechanics/tavern.ts`
- Modify: `src/effects.ts`, `src/damage.ts`, `test/fixtures.ts`
- Test: `packages/engine/test/tavern-mechanics.test.ts`

**Interfaces:**
- Produces: `checkCondition(s, c: Condition, ctx: EffectCtx): boolean` — `toast` is true when the owner has 3 or more minions on the board at resolution (the source included); `tribeCount` counts friendly minions of a tribe. `tip` effect: `coins += n`, may exceed 10, emits `coins`. Tipsy: while `hp < maxHp`, `attackOf` adds `whileDamaged.atk` and `hasKeyword` includes `whileDamaged.keywords`.

- [ ] **Step 1: Add fixture cards and write the failing tests**

Fixture cards: `t-toaster` (minion 2, 2/2, tavern, play if toast: buff +1/+1 allOtherFriendlyMinions), `t-tipper` (spell 0, cast tip 2), `t-brawler` (minion 2, 2/4, tavern, whileDamaged atk +2 and guard).

```ts
it('toast needs three friendly minions counting itself', () => {
  const two = scenario(FIX_DB).coins(0, 2, 2).hand(0, ['t-toaster']).board(0, ['t-vanilla-1-1']).build();
  expect(applyAction(two, { t: 'play', p: 0, card: idOf(two, 0, 'hand', 0) }, FIX_DB).state.players[0].board[0]!.atk).toBe(1);
  const three = scenario(FIX_DB).coins(0, 2, 2).hand(0, ['t-toaster']).board(0, ['t-vanilla-1-1', 't-vanilla-1-1']).build();
  const r = applyAction(three, { t: 'play', p: 0, card: idOf(three, 0, 'hand', 0) }, FIX_DB);
  expect(r.state.players[0].board.map(m => m.atk)).toEqual([2, 2, 2]);
});
it('tip coins can go past 10', () => {
  const s = scenario(FIX_DB).coins(0, 10, 10).hand(0, ['t-tipper']).build();
  expect(applyAction(s, { t: 'play', p: 0, card: idOf(s, 0, 'hand', 0) }, FIX_DB).state.players[0].coins).toBe(12);
});
it('tipsy bonuses apply only while damaged', () => {
  const s = scenario(FIX_DB).coins(0, 1, 1).hand(0, ['t-bolt']).board(0, ['t-brawler']).board(1, ['t-vanilla-3-3']).build();
  const hit = applyAction(s, { t: 'play', p: 0, card: idOf(s, 0, 'hand', 0), target: idOf(s, 0, 'board', 0) }, FIX_DB).state;
  const r = applyAction(hit, { t: 'attack', p: 0, attacker: idOf(hit, 0, 'board', 0), target: idOf(hit, 1, 'board', 0) }, FIX_DB);
  expect(r.state.players[1].board).toHaveLength(0);
  const healthy = scenario(FIX_DB, { active: 1 }).board(0, ['t-brawler', 't-vanilla-1-1']).board(1, ['t-vanilla-3-3']).build();
  expect(applyAction(healthy, { t: 'attack', p: 1, attacker: idOf(healthy, 1, 'board', 0), target: idOf(healthy, 0, 'board', 1) }, FIX_DB).state.players[0].board).toHaveLength(1);
});
```

- [ ] **Step 2: Run them to see them fail**

Run: `pnpm vitest run packages/engine/test/tavern-mechanics.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implement `mechanics/tavern.ts`, the `tip` effect, and tipsy in `attackOf`/`hasKeyword`**

- [ ] **Step 4: Run the tests to see them pass**

Run: `pnpm vitest run packages/engine/test && pnpm typecheck`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add packages/engine
git commit -m "feat(engine): tavern mechanics - toast, tip, tipsy"
```

---

### Task 9: Legal actions, player views, state hash and random-game checks

**Files:**
- Create: `packages/engine/src/legal.ts`, `src/view.ts`, `src/hash.ts`
- Modify: `src/index.ts`
- Test: `packages/engine/test/legal.test.ts`, `packages/engine/test/view.test.ts`, `packages/engine/test/fuzz.test.ts`

**Interfaces:**
- Produces: `legalActions(s: GameState, db: CardDb): Action[]` — in `mulligan` phase one `{ t: 'mulligan', replace: [] }` per player still pending; in `main`, for the active player: every playable card with each valid target (positions: right end only), every legal attack, the hero ability with each valid target, `borrow` when allowed, `endTurn`; never `concede`; empty when over. `type PlayerView = GameState & { viewer: PlayerId }`; `viewFor(s, p): PlayerView` sets `rng: 0`, replaces every card id in the opponent's hand with `HIDDEN_CARD`, in the opponent's traps with `HIDDEN_TRAP`, and in **both** decks with `HIDDEN_CARD` (entity ids and counts stay). `stateHash(s): string` — a stable hash (e.g. FNV-1a over a canonical JSON with sorted keys).
- Test helper in `test/fuzz.test.ts`: `randomGame(seed, db, maxActions = 3000): { actions: Action[]; final: GameState }` picks uniformly from `legalActions` with a separate seeded RNG.

- [ ] **Step 1: Write the failing tests**

```ts
// legal.test.ts
it('every listed action applies, and attacks off the list are refused', () => {
  const s = scenario(FIX_DB).coins(0, 3, 3).hand(0, ['t-bolt', 't-vanilla-3-3', 't-vanilla-3-3']).board(0, ['t-vanilla-1-1']).board(1, ['t-guard', 't-vanilla-1-1']).build();
  const acts = legalActions(s, FIX_DB);
  for (const a of acts) expect(() => applyAction(s, a, FIX_DB)).not.toThrow();
  expect(acts.filter(a => a.t === 'attack').map(a => (a as { target: number }).target)).toEqual([idOf(s, 1, 'board', 0)]);
  expect(acts.some(a => a.t === 'borrow')).toBe(true); expect(acts.some(a => a.t === 'concede')).toBe(false);
});
// view.test.ts
it('a view hides the opponent hand, traps, both deck orders and the rng', () => {
  const s = scenario(FIX_DB).hand(1, ['t-bolt']).traps(1, ['t-pit']).deck(0, ['t-vanilla-3-3']).deck(1, ['t-viper']).build();
  const v = viewFor(s, 0); const text = JSON.stringify(v);
  expect(v.rng).toBe(0); expect(text).not.toContain('t-bolt'); expect(text).not.toContain('t-pit');
  expect(text).not.toContain('t-viper'); expect(text).not.toContain('t-vanilla-3-3');
  expect(v.players[1].hand).toHaveLength(1); expect(v.players[1].traps).toHaveLength(1);
});
// fuzz.test.ts
it('300 random games keep every invariant and end', () => {
  for (let seed = 1; seed <= 300; seed++) {
    const { final } = randomGame(seed, FIX_DB);
    expect(final.phase).toBe('over');
  }
});
it('replaying the same actions from the same seed gives the same hash', () => {
  const { actions, final } = randomGame(77, FIX_DB);
  let s = startOfRandomGame(77, FIX_DB); for (const a of actions) s = applyAction(s, a, FIX_DB).state;
  expect(stateHash(s)).toBe(stateHash(final));
});
```

`randomGame` asserts after every action: both heroes ≤ 30 health; each board ≤ 7; each trap zone ≤ 3; each hand ≤ 10; coins ≥ 0; every minion has hp ≥ 1 and hp ≤ maxHp; the state equals `JSON.parse(JSON.stringify(state))` (serialisable); and that the game reaches `over` within `maxActions` (fatigue guarantees an end). `startOfRandomGame(seed, db)` builds the same starting state `randomGame` uses (30-card fixture decks with every fixture card, both mulligans `[]`).

- [ ] **Step 2: Run them to see them fail**

Run: `pnpm vitest run packages/engine/test/legal.test.ts packages/engine/test/view.test.ts packages/engine/test/fuzz.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implement `legal.ts`, `view.ts`, `hash.ts`; fix every engine bug the fuzz test finds, each with a focused regression test in the owning test file**

- [ ] **Step 4: Run the tests to see them pass**

Run: `pnpm vitest run packages/engine/test && pnpm typecheck`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add packages/engine
git commit -m "feat(engine): legal actions, player views, state hash, random-game checks"
```

---

### Task 10: Cards package — Korean text, particles and stat budget

**Files:**
- Create: `packages/cards/package.json` (`@big-tavern/cards`, depends on `@big-tavern/engine` via `workspace:*`), `src/josa.ts`, `src/text.ts`, `src/budget.ts`, `src/index.ts`
- Test: `packages/cards/test/josa.test.ts`, `test/text.test.ts`, `test/budget.test.ts`

**Interfaces:**
- Produces: `josa(word: string, pair: '을/를' | '이/가' | '은/는' | '과/와' | '으로/로'): string` (returns the particle; reads the last Hangul syllable's final consonant, digits by Korean reading 0영 1일 2이 3삼 4사 5오 6육 7칠 8팔 9구; for `으로/로`, a ㄹ final takes 로), `renderCardText(def: CardDef, db: CardDb): string`, `statBudget(def: CardDef): number`, `expectedBudget(cost: number): number` (= 2·cost + 1), `buildDb(cards: CardDef[], heroes: HeroDef[]): CardDb` (fills every `text` via `renderCardText`, then `makeDb`).
- Text rules: lines joined by `\n`; keywords first in the order guard, charge, shield, poison, stealth, lifesteal (`막아서기`, `급습`, `방패`, `맹독`, `은신`, `흡혈`), joined by `, `; then mechanic headers `태엽 N`, `과열 N`, part line `조립: 기계에 붙이면 +A/+H`; then each ability as `<trigger label> <effects>`; tipsy as `취기: …`; trap as `<trap label> <effects>`. Keyword words are wrapped in `**…**` for bold. Trigger labels: play `**등장**:`, death `**퇴장**:`, turnStart `내 턴이 시작될 때:`, turnEnd `내 턴이 끝날 때:`, wake `**깨어날 때**:`, explode `**폭발**:`, complete `**완성**:`, attached (none — part effects follow the 조립 line), cast (none). Condition `toast` prefixes `**건배**:` in place of the trigger label's colon content. Trap labels: enemyAttacks `**함정** 적 손님이 공격할 때:`, enemyAttacksHero `**함정** 적이 내 영웅을 공격할 때:`, enemyPlaysMinion `**함정** 상대가 손님을 낼 때:`, enemyCastsSpell `**함정** 상대가 주문을 쓴 뒤:`, friendlyMinionDies `**함정** 내 손님이 죽을 때:`. Minions are called 손님 in all text.
- Budget: minions only = atk + hp + keyword values (guard 1, charge 1.5, shield 1.5, poison 1.5, stealth 1, lifesteal 1) − 1.5 per windup turn − 1 for overheat. These are first estimates; the simulator in Task 15 is the real check.

- [ ] **Step 1: Write the failing tests**

```ts
// josa.test.ts
it.each([['피해 4', '을/를', '를'], ['피해 3', '을/를', '을'], ['손님', '이/가', '이'], ['기계', '이/가', '가'], ['태엽', '으로/로', '으로'], ['톱니 조각', '을/를', '을'], ['칼', '으로/로', '로'], ['코인 1', '으로/로', '로']])('%s %s → %s', (w, p, out) => expect(josa(w, p as never)).toBe(out));
// text.test.ts — exact copy for representative definitions (use a db from makeDb with these inline defs)
it('renders keywords, mechanics, triggers and traps', () => {
  expect(render({ type: 'minion', keywords: ['guard', 'shield'] })).toBe('**막아서기**, **방패**');
  expect(render({ type: 'minion', windup: 2, abilities: [{ on: 'wake', target: 'chooseEnemyMinion', do: [{ k: 'damage', n: 4 }] }] }))
    .toBe('**태엽 2**\n**깨어날 때**: 적 손님 하나에게 피해 4를 줍니다.');
  expect(render({ type: 'equipment', equip: { atk: 1, hp: 2, part: true } })).toBe('**조립**: 기계에 붙이면 +1/+2');
  expect(render({ type: 'spell', abilities: [{ on: 'cast', do: [{ k: 'tip', n: 2 }] }] })).toBe('**팁 2**');
  expect(render({ type: 'trap', trap: 'enemyAttacks', abilities: [{ on: 'cast', target: 'triggerSource', do: [{ k: 'destroy' }] }] }))
    .toBe('**함정** 적 손님이 공격할 때: 그 손님을 파괴합니다.');
  expect(render({ type: 'minion', abilities: [{ on: 'play', if: { k: 'toast' }, target: 'allOtherFriendlyMinions', do: [{ k: 'buff', atk: 1, hp: 1 }] }] }))
    .toBe('**건배**: 내 다른 손님 모두에게 +1/+1을 줍니다.');
});
it('never prints undefined, NaN or an empty line', () => { /* over every fixture-like def above and, after Tasks 11–12, ALL_CARDS */ });
// budget.test.ts
it('vanilla 4-cost 4/5 is on budget; guard counts 1', () => {
  expect(statBudget({ type: 'minion', cost: 4, atk: 4, hp: 5 } as CardDef)).toBe(expectedBudget(4));
  expect(statBudget({ type: 'minion', cost: 2, atk: 2, hp: 2, keywords: ['guard'] } as CardDef)).toBe(5);
});
```

`render(partial)` in the test fills `id/name/faction/rarity/cost` with defaults and calls `renderCardText`. Effect phrases (T = target phrase, N = amount, particles from `josa`): damage `T에게 피해 N을/를 줍니다.`; heal `T의 체력을 N 회복합니다.`; buff `T에게 +A/+H을/를 줍니다.` (untilTurnEnd: `T에게 이번 턴 동안 공격력 +A을/를 줍니다.`); grant `T에게 **키워드**을/를 줍니다.`; draw `카드를 N장 뽑습니다.`; summon `<이름>을/를 소환합니다.` (n > 1: `<이름> N개를 소환합니다.`); destroy `T을/를 파괴합니다.`; freeze `T을/를 얼립니다.`; armor `방어도를 N 얻습니다.`; tip `**팁 N**`; windDown `T의 태엽을 N 줄입니다.`; addHeat `T의 열을 N 올립니다.`; addToHand `<이름>을/를 손패에 넣습니다.` (n > 1: `<이름> N장을 손패에 넣습니다.`); cancelAttack `그 공격을 취소합니다.`. An Amount with `per` reads `내 손님 수만큼`, `붙은 부품 수만큼`, `적 손님 수만큼` in place of N (with `times`/`plus` as `×k`, `+k`). Two effects in one ability are joined with a space. Target phrases: chooseEnemyMinion `적 손님 하나`, chooseMinion `손님 하나`, chooseAny `대상 하나`, chooseEnemy `적 하나`, chooseFriendlyMinion `내 손님 하나`, chooseFriendlyMachine `내 기계 하나`, allEnemyMinions `적 손님 모두`, allMinions `모든 손님`, allOtherFriendlyMinions `내 다른 손님 모두`, allEnemies `모든 적`, enemyHero `적 영웅`, friendlyHero `내 영웅`, randomEnemyMinion `무작위 적 손님 하나`, randomEnemy `무작위 적 하나`, self `이 손님`, host `붙은 기계`, triggerSource `그 손님`.

- [ ] **Step 2: Run them to see them fail**

Run: `pnpm vitest run packages/cards/test`
Expected: FAIL.

- [ ] **Step 3: Implement `josa.ts`, `text.ts`, `budget.ts`, `index.ts`**

- [ ] **Step 4: Run the tests to see them pass**

Run: `pnpm vitest run packages/cards/test && pnpm typecheck`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add packages/cards pnpm-lock.yaml
git commit -m "feat(cards): korean card text, particles and stat budget"
```

---

### Task 11: Tokens, heroes and the 톱니 공방 (machine) set

**Files:**
- Create: `packages/cards/src/tokens.ts`, `src/heroes.ts`, `src/sets/machine.ts`
- Modify: `src/index.ts` (export `ALL_CARDS`, `HEROES`, `DB = buildDb(ALL_CARDS, HEROES)`)
- Test: `packages/cards/test/machine-set.test.ts`

**Interfaces:**
- Produces: tokens `tok-welcome` (환영주, spell 0, `cast: tip 1`), `tok-cog` (톱니 조각, minion 1, 1/1, machine); hero `hero-machine` (톱니 공방, ability cast: summon `tok-cog`); `MACHINE: CardDef[]` with ids `mc-<ascii-slug>`, faction `machine`.
- Set composition (30 cards): `arch` build 8 (at least 4 part cards — `equipment` with `equip.part` — and 3 machine minions with a `complete` ability), windup 8 (at least 5 minions with `windup` and 2 cards with `windDown`), overheat 8 (at least 5 minions with `overheat` and 1 card with `addHeat`), core 6 (at least one targeted removal spell, one draw card, two 1–2 cost minions). Exactly 2 traps among the 30. Rarity: 13 common, 9 rare, 5 epic, 3 legendary (one per archetype). Costs: at least 8 cards costing 1–2, at most 6 costing 6+. Every minion has `tribe: 'machine'` except tinkers who build machines, which have no tribe. Names are original Korean names that read as machines or machine-makers (태엽, 톱니, 증기, 놋쇠, 보일러, 발명가 …); no names from existing games.
- Fixed anchors (exact): `mc-brass-windup-knight` 놋쇠 태엽기사, minion, epic, cost 4, 4/5, machine, windup 2, wake: chooseEnemyMinion damage 4 → text `**태엽 2**\n**깨어날 때**: 적 손님 하나에게 피해 4를 줍니다.`; `mc-steam-mender` 증기 수리공, minion, common, cost 2, 2/3, play: chooseFriendlyMachine buff +1/+1.
- Every minion without abilities is within ±1 of `expectedBudget(cost)`.

- [ ] **Step 1: Write the failing tests**

```ts
it('has 30 cards with the agreed composition', () => {
  expect(MACHINE).toHaveLength(30);
  expect(count(MACHINE, c => c.rarity)).toEqual({ common: 13, rare: 9, epic: 5, legendary: 3 });
  expect(count(MACHINE, c => c.arch)).toEqual({ build: 8, windup: 8, overheat: 8, core: 6 });
  expect(MACHINE.filter(c => c.type === 'trap')).toHaveLength(2);
  expect(MACHINE.filter(c => c.cost <= 2).length).toBeGreaterThanOrEqual(8);
  expect(MACHINE.filter(c => c.cost >= 6).length).toBeLessThanOrEqual(6);
  expect(new Set(MACHINE.map(c => c.id)).size).toBe(30);
});
it('renders every card text cleanly and keeps vanilla minions on budget', () => {
  for (const c of MACHINE) { const t = DB.card(c.id).text!; expect(t).not.toMatch(/undefined|NaN|\n\n/); }
  for (const c of MACHINE.filter(c => c.type === 'minion' && !c.abilities?.length)) expect(Math.abs(statBudget(c) - expectedBudget(c.cost))).toBeLessThanOrEqual(1);
});
it('every machine card has a behaviour test in this file', () => {
  const src = readFileSync(new URL(import.meta.url), 'utf8');
  for (const c of MACHINE) expect(src.includes(`'${c.id}'`), c.id).toBe(true);
});
it('mc-brass-windup-knight sleeps two turns then deals 4', () => { /* scenario + DB, like Task 7's wind-up test */ });
// …one behaviour test per card id, using scenario(DB) and asserting the card's actual effect
```

- [ ] **Step 2: Run them to see them fail**

Run: `pnpm vitest run packages/cards/test/machine-set.test.ts`
Expected: FAIL.

- [ ] **Step 3: Author `tokens.ts`, `heroes.ts`, `sets/machine.ts` within the composition above; write the per-card behaviour tests**

- [ ] **Step 4: Run the tests to see them pass**

Run: `pnpm vitest run packages/cards/test && pnpm typecheck`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add packages/cards
git commit -m "feat(cards): tokens, machine hero and the first 30 machine cards"
```

---

### Task 12: The 선술집 단골 (tavern) set

**Files:**
- Create: `packages/cards/src/sets/tavern.ts`
- Modify: `src/heroes.ts`, `src/index.ts`
- Test: `packages/cards/test/tavern-set.test.ts`

**Interfaces:**
- Produces: hero `hero-tavern` (선술집 단골, ability cast: chooseFriendlyMinion buff +2/+0 untilTurnEnd); `TAVERN: CardDef[]` with ids `tv-<ascii-slug>`, faction `tavern`, tribe `tavern` on minions.
- Composition (30): `arch` toast 8 (at least 5 abilities with `if: { k: 'toast' }`), tip 8 (at least 4 cards with a `tip` effect and 2 payoffs that scale with `friendlyMinions` or reward a high-coin turn through cost), tipsy 8 (at least 5 minions with `whileDamaged` and 2 cards that damage friendly minions), core 6; exactly 2 traps; rarity 13/9/5/3; at least 8 cards costing 1–2; at most 6 costing 6+.
- Fixed anchors (exact): `tv-tavern-bouncer` 선술집 문지기, minion, common, cost 3, 2/5, guard, turnEnd: heal 2 self → text `**막아서기**\n내 턴이 끝날 때: 이 손님의 체력을 2 회복합니다.`; `tv-mug-toss` 술잔 던지기, spell, common, cost 1, cast: chooseMinion damage 2 (the "draw if it dies" rider from the earlier sample is dropped: no `ifKilled` condition exists in this plan).

- [ ] **Step 1: Write the failing tests** — the same four test kinds as Task 11 against `TAVERN` and the composition above, plus one behaviour test per card id.

- [ ] **Step 2: Run them to see them fail**

Run: `pnpm vitest run packages/cards/test/tavern-set.test.ts`
Expected: FAIL.

- [ ] **Step 3: Author `sets/tavern.ts` and the hero; write the per-card behaviour tests**

- [ ] **Step 4: Run the tests to see them pass**

Run: `pnpm vitest run packages/cards/test && pnpm typecheck`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add packages/cards
git commit -m "feat(cards): tavern hero and the first 30 tavern cards"
```

---

### Task 13: Deck validation and starter decks

**Files:**
- Create: `packages/engine/src/deck.ts`, `packages/cards/src/decks.ts`
- Test: `packages/engine/test/deck.test.ts`, `packages/cards/test/decks.test.ts`

**Interfaces:**
- Produces: `validateDeck(cards: string[], heroId: string, db: CardDb): DeckProblem[]` with `type DeckProblem = { code: 'size' | 'copies' | 'legendary' | 'faction' | 'token' | 'unknown'; cardId?: string }` (empty = valid); `STARTER_DECKS: Record<'machine-starter' | 'tavern-starter', { hero: string; cards: string[] }>`.

- [ ] **Step 1: Write the failing tests**

```ts
// engine deck.test.ts — fixture facts: t-hero has faction 'machine'; fixture cards are 'neutral' unless noted;
// add t-legend (neutral legendary minion 5, 5/6) and t-other (faction 'tavern', minion 1, 1/1).
// legal30 = 15 distinct non-token, non-legendary fixture ids × 2; threeCopies = legal30 with one card swapped for a
// third t-vanilla-1-1; twoLegendaries = legal30 with two cards swapped for t-legend ×2; withOtherFaction / withToken =
// legal30 with one card swapped for t-other / tok-welcome.
it('accepts 30 legal cards and names each problem', () => {
  expect(validateDeck(legal30, 't-hero', FIX_DB)).toEqual([]);
  expect(validateDeck(legal30.slice(1), 't-hero', FIX_DB)).toContainEqual({ code: 'size' });
  expect(validateDeck([...legal30.slice(3), 'x', 'x', 'x'], 't-hero', FIX_DB)).toContainEqual({ code: 'unknown', cardId: 'x' });
  expect(validateDeck(threeCopies, 't-hero', FIX_DB)).toContainEqual({ code: 'copies', cardId: 't-vanilla-1-1' });
  expect(validateDeck(twoLegendaries, 't-hero', FIX_DB)).toContainEqual({ code: 'legendary', cardId: 't-legend' });
  expect(validateDeck(withOtherFaction, 't-hero', FIX_DB)).toContainEqual({ code: 'faction', cardId: 't-other' });
  expect(validateDeck(withToken, 't-hero', FIX_DB)).toContainEqual({ code: 'token', cardId: 'tok-welcome' });
});
// cards decks.test.ts
it.each(Object.entries(STARTER_DECKS))('%s is a legal deck', (_, d) => expect(validateDeck(d.cards, d.hero, DB)).toEqual([]));
```

- [ ] **Step 2: Run them to see them fail**

Run: `pnpm vitest run packages/engine/test/deck.test.ts packages/cards/test/decks.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implement `validateDeck`; build each starter deck from its set (2 copies of commons and rares chosen for a smooth curve, 1 of each legendary)**

- [ ] **Step 4: Run the tests to see them pass**

Run: `pnpm test && pnpm typecheck`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add packages/engine packages/cards
git commit -m "feat: deck validation and starter decks"
```

---

### Task 14: Easy and normal AI

**Files:**
- Create: `packages/ai/package.json` (`@big-tavern/ai`), `src/index.ts`, `src/determinize.ts`, `src/evaluate.ts`, `src/normal.ts`, `src/easy.ts`
- Test: `packages/ai/test/ai.test.ts`

**Interfaces:**
- Consumes: `PlayerView`, `legalActions`, `applyAction`, `HIDDEN_CARD`, `HIDDEN_TRAP`.
- Produces: `type AiLevel = 'easy' | 'normal'`; `chooseAction(view: PlayerView, db: CardDb, level: AiLevel, seed: number): Action`; `chooseMulligan(view: PlayerView, db: CardDb, level: AiLevel): EntityId[]` (normal: replace cards costing 5 or more; easy: keep all); `determinize(view, db, seed): GameState` (hidden cards stay hidden placeholders, which never act; the AI never reads anything a view hides); `evaluate(s: GameState, me: PlayerId, db): number`.
- Normal AI: among `legalActions` other than `endTurn`, apply each to the determinized state, score with `evaluate`, take the best if it beats the current score by more than 0.01, else `endTurn`. `evaluate` (first weights, tune freely): win +10 000 / loss −10 000; +1 per own hero health+armor, −1.2 per enemy hero health+armor; per own minion +2·attack +1.5·health (+1 per keyword, +1.5 if guard), the same subtracted for enemy minions; +1.5 per card in own hand, −1.5 per card in enemy hand; −0.3 per unspent coin when ending the turn.
- Easy AI: uniformly random among legal actions except `concede`; picks `endTurn` with probability 0.2 even when other actions exist.

- [ ] **Step 1: Write the failing tests**

```ts
it('never returns an illegal action', () => {
  for (let seed = 1; seed <= 200; seed++) {
    const s = randomMidGame(seed);                 // helper: starter decks, 6–20 random legal actions in
    for (const level of ['easy', 'normal'] as const) {
      const a = chooseAction(viewFor(s, s.active), DB, level, seed);
      expect(() => applyAction(s, a, DB)).not.toThrow();
    }
  }
});
it('takes lethal when it is on the board', () => {
  const s = scenario(DB).hero(1, { hp: 2 }).board(0, ['mc-steam-mender']).build();                 // 2/3: its attack is exactly lethal
  const a = chooseAction(viewFor(s, 0), DB, 'normal', 1);
  expect(a).toMatchObject({ t: 'attack', target: 2 });
});
it('clears a guard to reach lethal over two attacks', () => { /* own 2/2 and 3/3, enemy 1/1 guard, enemy hero 3: first action attacks the guard with the 2/2 */ });
it('plays a minion onto an empty board when it can afford one', () => { /* coins 2, hand: a 2-cost minion → play */ });
it('decides in under 100 ms on average', () => { /* 50 random mid-game states, average wall time of chooseAction('normal') < 100 ms */ });
```

- [ ] **Step 2: Run them to see them fail**

Run: `pnpm vitest run packages/ai/test`
Expected: FAIL.

- [ ] **Step 3: Implement `determinize.ts`, `evaluate.ts`, `normal.ts`, `easy.ts`, `index.ts`**

- [ ] **Step 4: Run the tests to see them pass**

Run: `pnpm vitest run packages/ai/test && pnpm typecheck`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add packages/ai pnpm-lock.yaml
git commit -m "feat(ai): easy and normal ai"
```

---

### Task 15: Match simulator and the stage-1 balance gate

**Files:**
- Create: `tools/sim/package.json` (`@big-tavern/sim`), `src/match.ts`, `src/run.ts`, `src/fuzz.ts`
- Test: `tools/sim/test/match.test.ts`
- Create (output): `reports/balance/2026-12-11-stage1.json`

**Interfaces:**
- Produces: `playMatch(o: { seed: number; decks: [DeckSpec, DeckSpec]; ai: [AiLevel, AiLevel]; first: PlayerId; maxTurns?: number }): MatchResult` with `type DeckSpec = { hero: string; cards: string[] }`, `type MatchResult = { winner: PlayerId | 'draw'; turns: number; first: PlayerId }` (reaching `maxTurns`, default 60, counts as a draw). CLI `pnpm sim --a <deck> --b <deck> --n <games> --seed <n> [--ai normal] [--workers 4] [--out file]`: alternates the first player, uses `worker_threads` when `--workers > 1`, prints and writes `{ games, winRate: { a, b, draw }, firstPlayerWinRate, avgTurns, perCard: { [cardId]: { drawnWinRate, playedWinRate, games } } }`. `pnpm fuzz --n <games> --seed <n>`: random-legal-action games over the real `DB` with the invariants of Task 9, exit code 1 on any violation.

- [ ] **Step 1: Write the failing tests**

```ts
it('is deterministic per seed and always finishes', () => {
  const o = { seed: 5, decks: [STARTER_DECKS['machine-starter'], STARTER_DECKS['tavern-starter']] as [DeckSpec, DeckSpec], ai: ['normal', 'normal'] as [AiLevel, AiLevel], first: 0 as const };
  expect(playMatch(o)).toEqual(playMatch(o)); expect(playMatch(o).turns).toBeLessThanOrEqual(60);
});
it('normal beats easy in at least 75% of 200 games', () => {
  let wins = 0;
  for (let i = 0; i < 200; i++) { const r = playMatch({ seed: i, decks: [machine, tavern], ai: ['normal', 'easy'], first: (i % 2) as PlayerId }); if (r.winner === 0) wins++; }
  expect(wins / 200).toBeGreaterThanOrEqual(0.75);
});
```

- [ ] **Step 2: Run them to see them fail**

Run: `pnpm vitest run tools/sim/test`
Expected: FAIL.

- [ ] **Step 3: Implement `match.ts`, `run.ts`, `fuzz.ts`**

- [ ] **Step 4: Run the tests to see them pass**

Run: `pnpm vitest run tools/sim/test && pnpm typecheck`
Expected: PASS.

- [ ] **Step 5: Run the 100,000-game fuzz check**

Run: `pnpm fuzz --n 100000 --seed 1`
Expected: exit code 0, "0 violations". Any violation: fix the engine with a regression test in the owning engine test file, rerun.

- [ ] **Step 6: Run the balance gate**

Run: `pnpm sim --a machine-starter --b tavern-starter --n 2000 --seed 1 --out reports/balance/2026-12-11-stage1.json`
Pass when: each deck's win rate is 45–55 %; first-player win rate is 45–55 %; average game length is 14–26 turns in total; no card's `drawnWinRate` differs from its deck's win rate by more than 8 percentage points. If any check fails, change card numbers or effects in `sets/*.ts` (not engine rules; the 외상 rule may be removed only if the report shows it causes the failure — record that in the commit message), keep each set's composition tests green, and rerun. The spec's tighter targets (section 7) and its rule that the simulator uses the hardest AI apply from stage 2, when the hard AI and all six theme groups exist; this gate uses the normal AI.

- [ ] **Step 7: Full verification and commit**

Run: `pnpm test && pnpm typecheck`
Expected: all tests pass, typecheck clean.

```bash
git add tools/sim packages reports/balance pnpm-lock.yaml
git commit -m "feat(sim): match simulator, fuzz runner and stage-1 balance report"
```
