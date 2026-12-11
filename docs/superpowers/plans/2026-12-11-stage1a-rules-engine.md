# Stage 1A: Auto-Chess Rules Engine Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A deterministic, headless TypeScript rules engine for the BIG TAVERN auto-chess game: shop, shared pool, economy, levels, star-ups, items, hex auto-battle with traits, round flow for 2–8 seats, a normal-difficulty bot, and a headless bot-vs-bot match runner.

**Architecture:** A pnpm workspace. `@big-tavern/sim` is a pure library with two halves. `simulateBattle(input, db)` is a pure function: same input, same events and hash, on any JS engine. The match functions (`createMatch`, `applyIntent`, `startBattles`, `finishBattles`) mutate a plain JSON state object. All randomness comes from seeded PRNGs whose state lives in that object. `@big-tavern/content` holds trait, item, summon and creep data, plus a provisional 20-unit test roster. The real stage-1 roster is chosen model-first in plan 1B. `@big-tavern/ai` holds the normal bot and `runBotMatch`. `@big-tavern/balance` is a CLI that runs many bot matches and prints statistics. There are no graphics, no server and no timers in this plan.

**Tech Stack:** Node 22, pnpm 10.28, TypeScript 7.0.2 (strict), Vitest 5.1.2, tsx 4.23.15, @types/node 22.20.8. Packages consume each other's TypeScript source directly (`"exports": { ".": "./src/index.ts" }`), with no build step.

**Spec:** `docs/superpowers/specs/2026-12-11-big-tavern-autochess-design.md` — sections 5, 6, 7 and 10, and the first item of section 12.

**Out of scope here (later plans):**
- 1B: the real stage-1 roster and every asset.
- 1C: the Three.js client, HUD, timers, Korean josa text rendering and the private artifact preview.
- Stage 2: the online server, plus per-player views that hide other players' shops.
- Stage 3: the other six factions' mechanics (data only here), unique 5-cost traits, 단골 혜택, 장터, 술집 사건, the full creep roster, unique effects for the 24 stat-only completed items, and easy/hard bots.

## Global Constraints

**Engine and code rules**
- `packages/sim/src` never uses `Math.random`, `Date`, `performance`, `Math.sin/cos/tan/exp/log/pow/sqrt/hypot/atan2`, I/O or timers. Allowed `Math`: `floor, ceil, trunc, min, max, abs, sign, imul`.
- Every number in battle state and match state is an integer. Percentages are basis points (bp, 10000 = 100%).
- State is plain JSON: no `Map`, `Set`, class instances or `undefined`-valued keys.
- Same seed and same inputs give byte-identical results.
- TypeScript `strict` + `noUncheckedIndexedAccess`; no `any` in exported signatures.
- Code, identifiers and comments are in English. Every name and description a player sees is Korean, in `@big-tavern/content`.
- No TFT feature names or item names anywhere. Task 5's test blocks this list in all content strings:
  - feature names: 증강, 회전초밥, 전설이
  - completed items: 무한의 대검, 정령의 형상, 구인수의 격노검, 워모그, 가시갑옷, 가시 갑옷, 거인의 허리띠, 피바라기
  - components: BF 대검, 곡궁, 쓸데없이 큰 지팡이, 여신의 눈물, 쇠사슬 조끼, 음전자 망토, 연습용 장갑, 뒤집개
- Every commit message ends with:
  ```
  Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
  Claude-Session: https://claude.ai/code/session_01JKP9zJaWPgobrJ9zMZ5ynT
  ```
- No model identifiers in code, comments or commit messages.

**Values (copy verbatim into `packages/sim/src/rules.ts` in Task 2; all are tunable later)**

*Battle timing and combat*
- `TICKS_PER_SECOND = 20`. Battle: `BATTLE_TICKS = 600`, then `OVERTIME_TICKS = 300`.
- Overtime: all damage after mitigation × (10000 + 2000 × whole seconds into overtime) / 10000. If the battle is unresolved at tick 900 it is a draw.
- `MOVE_TICKS_PER_HEX = 10`, `MELEE_WINDUP_TICKS = 4`, `PROJECTILE_TICKS_PER_HEX = 2`, `CAST_LOCK_TICKS = 10`.
- Attack interval ticks = `max(4, floor(20000 / asMilli))`.
- Mana: `MANA_PER_ATTACK = 10`. From damage taken: `min(10, floor(dealt × 500 / 10000))`. No mana gain while cast-locked.
- `DEFAULT_CRIT_BP = 2500`, `DEFAULT_CRIT_DMG_BP = 14000`.
- Mitigation: physical `floor(raw × 100 / (100 + armor))`, magic `floor(raw × 100 / (100 + mr))`, true damage unmitigated.
- `STAR_MULT_BP = [10000, 18000, 32400]`, applied to hp and ad only.
- Summon stage scaling (wraith knight, masterwork, tree spirit): hp and ad × (10000 + 1500 × max(0, stage − 2)) / 10000.

*Player, board and shop*
- `START_HP = 100`, `START_GOLD = 0`, `START_LEVEL = 1`.
- `BENCH_SLOTS = 9`, `SHOP_SLOTS = 5`, `INVENTORY_LOOT_CAP = 10`, `MAX_ITEMS_PER_UNIT = 3`. Board: 4 rows × 7 columns per player.
- `REFRESH_COST = 2`; `XP_COST = 4` buys `XP_PER_BUY = 4`. `AUTO_XP = 2` at the start of every prep from round 1-2 onward. `MAX_LEVEL = 10`.
- `XP_TO_NEXT` for levels 1..9 = `[2, 2, 6, 10, 20, 36, 56, 80, 100]`.
- `POOL_COPIES` by cost 1..5 = `[24, 18, 15, 11, 8]`.
- `SHOP_ODDS_BP` by level, columns cost 1..5:

| Level | 1 | 2 | 3 | 4 | 5 |
|---|---|---|---|---|---|
| 1 | 10000 | 0 | 0 | 0 | 0 |
| 2 | 10000 | 0 | 0 | 0 | 0 |
| 3 | 7500 | 2500 | 0 | 0 | 0 |
| 4 | 5500 | 3000 | 1500 | 0 | 0 |
| 5 | 4500 | 3300 | 2000 | 200 | 0 |
| 6 | 3000 | 4000 | 2500 | 500 | 0 |
| 7 | 1900 | 3000 | 3500 | 1500 | 100 |
| 8 | 1500 | 2000 | 3500 | 2500 | 500 |
| 9 | 1000 | 1500 | 3000 | 3000 | 1500 |
| 10 | 500 | 1000 | 2000 | 4000 | 2500 |

*Economy*
- Base income at the start of prep: round 1-1 → 0 (opening), 1-2 → 2, 1-3 → 2, 1-4 → 3; from stage 2 on → 5.
- Interest from stage 2 on: `min(5, floor(gold / 10))`.
- Streak bonus from stage 2 on, by |streak|: 0–1 → 0, 2–3 → 1, 4 → 2, ≥5 → 3.
- Win bonus: +1 for each PvP battle the player won, paid once at the next prep. A creep round in between does not pay it again (R37).
- Streaks count PvP only: a win extends or starts a win streak; a loss or a draw extends or starts a loss streak. Creep rounds leave the streak alone.
- Sell value: 1★ = cost; 2★ = cost × 3 − (cost > 1 ? 1 : 0); 3★ = cost × 9 − (cost > 1 ? 1 : 0).

*Damage and schedule*
- PvP loss damage: `STAGE_DAMAGE` {2: 2, 3: 5, 4: 8, 5: 10, 6: 12}, stage ≥ 7 → 15, plus the sum of star levels of the opponent's surviving non-summoned units. A draw damages both players this way.
- Creep loss damage: the number of surviving creeps.
- Round schedule:
  - Stage 1 has rounds 1..4: 1-1 is the opening pick (no battle) and 1-2 to 1-4 are creep rounds.
  - Stage ≥ 2 has rounds 1..7: round 7 is a creep round and the rest are PvP. Round 4 is the 장터 slot and rounds 2-1, 3-2 and 4-2 are 단골 혜택 slots; this plan plays them as ordinary PvP rounds.
- Safety cap: if a match reaches stage 10 round 1, it ends and the remaining players are ranked by hp (ties broken by the match RNG).
- Creep loot per player, independent of the result:
  - 1-2: 1 component
  - 1-3: 1 component + 2 gold
  - 1-4: 1 component + 3 gold
  - x-7: 2 components + 3 gold at stages 2–3, and 2 components + 5 gold at stage 4 and later
  - Components are drawn uniformly from the 8. A component that would exceed `INVENTORY_LOOT_CAP` becomes 2 gold.

*Board geometry*
- Battle board: 8 rows × 7 columns, "odd-r" offset hexes (odd rows shifted right).
- Side 0 local `(r, c)`, where r = 0 is the front row, maps to battle `(4 + r, c)`. Side 1 local `(r, c)` maps to battle `(3 − r, 6 − c)`. This is a 180° rotation, so each player's local layout is identical.

## Review Focus

1. **Buying a third copy with a full bench.** The buy must combine, not be rejected. When the copies are split between board and bench and the board is at its level cap, the new 2★ takes the hex of a board copy. Items beyond 3 go to the inventory. Test in Task 12.
2. **An exhausted cost tier, or an empty pool.** A shop roll falls back to tiers that still have copies, weighted by the level odds, and leaves `null` slots when nothing is left. It never loops or throws. Test in Task 12.
3. **A side with zero units.** If one player sold everything, or both sides are empty, the battle ends at tick 0: the empty side loses, and both empty is a draw. Damage is still applied. Tests in Tasks 7 and 14.
4. **Simultaneous eliminations, including the last two players drawing.** Every eliminated player gets a distinct placement, the match ends, and no seat is left without one. Test in Task 14.
5. **A summon with no empty hex.** When the board is full, the summon is skipped with a `trait` event (`detail: 'summonFailed'`) and the battle continues. Test in Task 10.

---

## File Structure

```
package.json                    root scripts: test, typecheck, balance
pnpm-workspace.yaml             packages/*, tools/*
tsconfig.base.json / tsconfig.json / vitest.config.ts / .gitignore
packages/sim/
  src/index.ts                  public API re-exports
  src/rules.ts                  every tunable constant (Global Constraints → Values)
  src/core/rng.ts math.ts hash.ts hex.ts
  src/content/types.ts db.ts    content schema + buildContentDb (validation)
  src/battle/types.ts           BattleInput/Unit/Event/Result, BattleCtx, BattleHooks
  src/battle/stats.ts           deriveStats
  src/battle/init.ts sim.ts targeting.ts movement.ts combat.ts
  src/battle/skills.ts status.ts items.ts
  src/battle/traits/index.ts jobs.ts gearworks.ts elderwood.ts frostfang.ts backalley.ts
  src/match/types.ts create.ts pool.ts shop.ts units.ts items.ts economy.ts
  src/match/pairing.ts loot.ts rounds.ts intents.ts run.ts
  test/…                        one test file per module + test/fixtures.ts (tiny inline db)
packages/content/
  src/traits.ts items.ts summons.ts creeps.ts index.ts
  src/testing/test-roster.ts    20 provisional units (exported as @big-tavern/content/testing)
  test/content.test.ts
packages/ai/
  src/bot.ts harness.ts index.ts
  test/bot.test.ts harness.test.ts
tools/balance/
  src/cli.ts                    pnpm balance -- --matches 200 --seed 1 --seats 8
  test/engine.test.ts           fuzz, golden determinism, performance
```

---

### Task 1: Workspace scaffold and the determinism guard

**Files:** Create `package.json`, `pnpm-workspace.yaml`, `tsconfig.base.json`, `tsconfig.json`, `vitest.config.ts`, the 4 package `package.json` files, `packages/sim/src/index.ts` (empty export), and `packages/sim/test/guard.test.ts`.

**Interfaces:**
- Produces:
  - root scripts `pnpm test` (vitest run), `pnpm typecheck` (`tsc --noEmit -p tsconfig.json`) and `pnpm balance` (`tsx tools/balance/src/cli.ts`)
  - package names `@big-tavern/sim`, `@big-tavern/content`, `@big-tavern/ai` and `@big-tavern/balance`
  - `@big-tavern/content` also exports `"./testing": "./src/testing/test-roster.ts"`

- [ ] **Step 1:** Write `guard.test.ts`. `it('sim source uses no nondeterministic APIs')` reads every `.ts` file under `packages/sim/src` and asserts that none matches `/Math\.(random|sin|cos|tan|exp|log|pow|sqrt|hypot|atan2)\b|\bDate\b|performance\.|setTimeout|setInterval/`. Also add a check that the regex itself fires on the string `'Math.random()'`.
- [ ] **Step 2:** Add the configs. `tsconfig.base.json` keeps the options from the old repo: target ES2022, module ESNext, moduleResolution Bundler, strict, noUncheckedIndexedAccess, verbatimModuleSyntax, isolatedModules, skipLibCheck, types node. Vitest includes `packages/*/test/**/*.test.ts` and `tools/*/test/**/*.test.ts`. `.gitignore`: node_modules/, coverage/, *.log, .superpowers/.
- [ ] **Step 3:** `pnpm install`, then `pnpm test` → PASS (1 file) and `pnpm typecheck` → clean.
- [ ] **Step 4:** Commit `chore: workspace scaffold and sim determinism guard`.

### Task 2: Core: rules constants, RNG, integer math, hash

**Files:** Create `packages/sim/src/rules.ts`, `core/rng.ts`, `core/math.ts` and `core/hash.ts`, with tests `test/core.test.ts`.

**Interfaces:**
- Produces:
  - `rules.ts`: one exported `const` per value in Global Constraints → Values, using the names given there. `SHOP_ODDS_BP: readonly (readonly number[])[]` indexed `[level − 1][cost − 1]`. `STAGE_DAMAGE(stage: number): number`. `BASE_INCOME(stage: number, round: number): number`. `streakBonus(streak: number): number`. `sellValue(cost: number, star: 1 | 2 | 3): number`.
  - `rng.ts`: `interface RngState { a: number; b: number; c: number; d: number }`, `interface Rng { state: RngState; next(): number /* uint32 */; int(n: number): number /* [0,n) */; chance(bp: number): boolean; pick<T>(xs: readonly T[]): T; shuffle<T>(xs: T[]): void }`, `createRng(seed: number): Rng`, `rngFrom(state: RngState): Rng` (mutates the given state object in place), `deriveSeed(seed: number, ...tags: number[]): number`.
  - `math.ts`: `BP = 10000`, `idiv(a, b)` (floor division), `mulBp(x, bp)` (= `idiv(x × bp, 10000)`), `clamp(x, lo, hi)`.
  - `hash.ts`: `class Fnv32 { add(n: number): void; addStr(s: string): void; hex(): string }`, `hashJson(v: unknown): string` (stable key order).

- [ ] **Step 1:** Write the tests:
  - `createRng(42)` gives the same first 5 `next()` values on two instances.
  - `int(6)` over 6000 draws hits every value 0..5 at least 800 times.
  - `chance(0)` is never true and `chance(10000)` is always true.
  - `deriveSeed(1, 2, 3) !== deriveSeed(1, 3, 2)`.
  - `rngFrom(JSON.parse(JSON.stringify(r.state)))` continues the same sequence.
  - `sellValue(1, 2) === 3`, `sellValue(3, 2) === 8`, `sellValue(4, 3) === 35`.
  - `streakBonus(-4) === 2`.
  - `STAGE_DAMAGE(9) === 15`.
  - `BASE_INCOME(1, 4) === 3` and `BASE_INCOME(3, 2) === 5`.
  - Every `SHOP_ODDS_BP` row sums to 10000.
  - `hashJson({ b: 1, a: 2 }) === hashJson({ a: 2, b: 1 })`.
- [ ] **Step 2:** Run `pnpm test packages/sim/test/core.test.ts` → FAIL.
- [ ] **Step 3:** Implement. Use sfc32 for the RNG and splitmix32 to seed and to mix tags. `int(n)` computes `Math.floor(next() / 4294967296 * n)`; IEEE ×/÷ is deterministic.
- [ ] **Step 4:** Run the tests → PASS. Run typecheck → clean.
- [ ] **Step 5:** Commit `feat(sim): rules constants, seeded rng, integer math and hashing`.

### Task 3: Hex grid and side mapping

**Files:** Create `packages/sim/src/core/hex.ts` and `test/hex.test.ts`.

**Interfaces:**
- Produces:
  - `type Hex = { row: number; col: number }`
  - `ROWS = 8`, `COLS = 7`, `SIDE_ROWS = 4`
  - `inBounds(h)`, `hexKey(h): number` (= row × 7 + col)
  - `neighbors(h): Hex[]` — in-bounds only, in fixed order E, W, NE, NW, SE, SW
  - `distance(a, b): number` (via cube coordinates)
  - `toBattle(side: 0 | 1, local: Hex): Hex`, `toLocal(side, battle: Hex): Hex`
  - `stepToward(from: Hex, to: Hex): Hex | null` — the neighbour that minimises the distance to `to`; ties go to the first in neighbour order
  - `line(from: Hex, toward: Hex, length: number): Hex[]` — repeat `stepToward` in the first step's direction, `length` hexes, clipped at the edge

- [ ] **Step 1:** Write the tests:
  - `neighbors({row:0,col:0})` has length 2 (E and SE).
  - An interior odd row has 6 neighbours, including `(r−1, c+1)`.
  - `distance({row:4,col:3},{row:3,col:3}) === 1`.
  - `distance` is symmetric over all 56×56 pairs.
  - `toBattle(1, {row:0,col:0})` equals `{row:3,col:6}`.
  - For every local hex h and both sides, `toLocal(s, toBattle(s, h))` equals h.
  - Adjacency is preserved by the side-1 mapping: for all local a, b, `distance(toBattle(1,a), toBattle(1,b)) === distance(toBattle(0,a), toBattle(0,b))`.
  - `line({row:7,col:3},{row:0,col:3},3)` has length 3, and its distances to the origin are 1, 2, 3.
- [ ] **Step 2:** Run the tests → FAIL. **Step 3:** Implement. **Step 4:** Run → PASS.
- [ ] **Step 5:** Commit `feat(sim): odd-r hex grid with mirrored side mapping`.

### Task 4: Content schema and `buildContentDb`

**Files:** Create `packages/sim/src/content/types.ts`, `content/db.ts`, `test/fixtures.ts` and `test/db.test.ts`.

**Interfaces:**
- Produces (exported from `@big-tavern/sim`):
  - `type Tri = [number, number, number]` — one value per star
  - `Amount = { base: Tri; scale: 'flat' | 'ap' | 'adBp' }`. `ap` means `base × ap / 100`; `adBp` means `ad × base / 10000`.
  - `Area`, one of:
    - `{ shape: 'target' }`
    - `{ shape: 'self' }`
    - `{ shape: 'radius'; center: 'target' | 'self'; r: number }`
    - `{ shape: 'line'; length: number }`
    - `{ shape: 'allAllies' }`
  - `EffectDef`, one of:
    - `{ kind: 'damage'; dmg: 'physical' | 'magic' | 'true'; amount: Amount; area: Area }`
    - `{ kind: 'heal'; amount: Amount; area: Area }`
    - `{ kind: 'shield'; amount: Amount; ticks: number; area: Area }`
    - `{ kind: 'stun'; ticks: Tri; area: Area }`
    - `{ kind: 'buff'; stat: 'ad' | 'asBp' | 'armor' | 'mr' | 'ap'; amount: Amount; ticks: number; area: Area }`
    - `{ kind: 'leap'; to: 'farthestEnemy' | 'behindTarget' }`
    - `{ kind: 'chain'; dmg: 'physical' | 'magic'; amount: Amount; bounces: Tri }`
    - `{ kind: 'summon'; unitId: string; count: Tri }`
    - `{ kind: 'mana'; amount: Tri; area: Area }`
  - Team is implied by kind: damage, stun and chain hit enemies; heal, shield, buff and mana go to allies.
  - `SkillDef = { name: string; target: 'current' | 'farthest' | 'lowestHpAlly' | 'self' | 'densest'; effects: EffectDef[]; text: string }`
  - `StatBlock = { hp; ad; ap; armor; mr; asMilli; range; maxMana; startMana; critBp; critDmgBp }` — all numbers. `ap` defaults to 100.
  - `UnitDef = { id; name; cost: 1|2|3|4|5; traits: string[]; role: 'front' | 'back'; stats: StatBlock; skill: SkillDef; kind: 'guest' | 'summon' | 'creep' }`
  - `TraitDef = { id; name; kind: 'faction' | 'job' | 'unique'; breakpoints: number[]; params: Record<string, number[]>; text: string; implemented: boolean }`
  - `ItemStats = Partial<{ hp; ad; ap; armor; mr; asBp; startMana; critBp; critDmgBp }>`
  - `ItemDef = { id; name; kind: 'component' | 'completed'; from?: [string, string]; stats: ItemStats; effect: string | null; text: string }`
  - `CreepTeam = { key: string; units: { unitId: string; local: Hex; star: 1 | 2 | 3 }[] }`
  - `ContentInput = { units: UnitDef[]; traits: TraitDef[]; items: ItemDef[]; creepTeams: CreepTeam[] }`
  - `ContentDb = { units: Record<string, UnitDef>; traits: Record<string, TraitDef>; items: Record<string, ItemDef>; recipe: Record<string, string> /* sorted 'a+b' → completed id */; components: string[] /* sorted */; guestsByCost: string[][] /* index cost−1, sorted ids */; creepTeams: Record<string, CreepTeam> }`
  - `buildContentDb(input: ContentInput): ContentDb`. It throws `ContentError(message)` on: a duplicate id; an unknown trait, unit or item reference; a param array whose length ≠ its breakpoint count; a completed item whose `from` names a non-component; two completed items with the same recipe; a `Tri` whose length ≠ 3; a guest whose cost is outside 1..5.
- `test/fixtures.ts` exports `tinyDb()`: 4 guests, 2 traits (one faction, one job), 2 components, 1 completed item and 1 creep team, built inline. Sim unit tests use only this.

- [ ] **Step 1:** Write the tests:
  - `buildContentDb(tinyInput)` builds; `recipe['a+b']` resolves regardless of order; `guestsByCost[0]` is sorted.
  - Each error case listed above throws `ContentError`, with one `it` per case.
- [ ] **Step 2:** FAIL → **Step 3:** implement → **Step 4:** PASS + typecheck.
- [ ] **Step 5:** Commit `feat(sim): content schema and validated content db`.

### Task 5: Content data: traits, items, summons, creeps, test roster

**Files:** Create `packages/content/src/traits.ts`, `items.ts`, `summons.ts`, `creeps.ts`, `index.ts`, `src/testing/test-roster.ts` and `test/content.test.ts`.

**Interfaces:**
- Consumes: Task 4 types and `buildContentDb`.
- Produces:
  - `baseContent: Omit<ContentInput, 'units'> & { units: UnitDef[] /* summons + creeps only */ }`
  - `testContent(): ContentDb` (base + test roster), exported from `@big-tavern/content/testing`
  - `STAGE1_FACTIONS = ['gearworks', 'elderwood', 'frostfang', 'backalley'] as const` (amended 2026-12-11 by ruling R16: elderwood replaces oathbound, which had too few usable models)

**Traits.** All 20 traits, with Korean names exactly as in spec §7. Factions and jobs use breakpoints `[2, 4, 6]`.

Factions:
- Ids: gearworks 톱니 공방, oathbound 검은 서약, frostfang 서리 송곳니, dragonvault 용의 금고, starspire 성좌 마탑, backalley 뒷골목 노름판, stormfleet 해일 함대, sunsanctum 태양 성소, elderwood 천년 숲, thunderpeak 벼락 봉우리.
- `implemented: true` only for the four in `STAGE1_FACTIONS`. The other six have `implemented: false` and a Korean `text` taken from spec §7.1; all six have `params: {}` (oathbound included: its stage-1 values are parked below for a later stage).
- Params:
  - gearworks: partsPerBattle [1,2,3], partStepBp [800,1000,1200]
  - elderwood: spirits [2,3,5], spiritPowerBp [10000,13000,17000]
  - (parked, not in content) oathbound for a later stage: soulsNeeded [8,6,5], knightPowerBp [10000,15000,22000]
  - frostfang: stacksToFreeze [5,4,3], freezeTicks [20,30,40], shatterBp [1000,1500,2000]
  - backalley: diceBp [15000,25000,40000], lootBp [2000,3500,5000]

Jobs, all implemented:
- shieldbearer 방패지기: shield [180,320,520], shieldTicks [160,160,160]
- duelist 결투가: counterBp [2000,3500,5000]
- berserker 광전사: maxAsBp [4000,7000,10000], maxLifestealBp [1000,2000,3000]
- blademaster 검객: asPerAttackBp [400,700,1000], maxStacks [15,15,15]
- marksman 명궁: dmgPerHexBp [600,1000,1500]
- artillery 포병: splashBp [3000,5000,7500]
- sage 현자: apBonus [20,40,70]
- bard 음유시인: manaPerPulse [4,8,12], pulseTicks [60,60,60]
- herbalist 약초꾼: healPerPulse [60,120,200], pulseTicks [80,80,80], healReduceBp [3300,5000,5000], healReduceTicks [100,100,100]
- commander 지휘관: adBonusBp [1500,2500,4000]

Each trait's `text` is a short Korean sentence. Its numbers are written as `{paramName}` placeholders.

**Items.**

Components (key letter, id, Korean name, stat):
- B `iron-blade` 무쇠 칼날 ad +12
- S `light-string` 가벼운 활시위 asBp +1200
- D `star-dust` 별가루 주머니 ap +12
- C `blue-cup` 푸른 술잔 startMana +15
- V `plate-vest` 철판 조끼 armor +20
- K `silver-cloak` 은실 망토 mr +20
- L `thick-belt` 두툼한 허리띠 hp +150
- G `gambler-glove` 노름꾼 장갑 critBp +1500

There are 36 completed items, one per unordered pair. A completed item's `stats` = the sum of its two components' stats plus the extra listed below.

Effect items (12):
- BB `twin-greatsword` 양손 대검: +10 ad, effect `bonusAttackDamage` (basic attacks +1500bp)
- BS `repeater-crossbow` 연발 석궁: effect `everyThirdDouble`
- BG `duel-dagger` 결투의 단검: +3000 critDmgBp
- SS `whirlwind-bow` 회오리 활: +1000 asBp, effect `extraManaOnAttack` (+3)
- DD `archmage-hat` 대마법사 모자: +30 ap
- DC `bottomless-cup` 마르지 않는 잔: effect `manaAfterCast` (+15)
- VV `spiked-mail` 못 박힌 사슬옷: effect `reflect` (2000bp of pre-mitigation basic-attack damage as magic)
- VL `rampart-shield` 성벽 방패: effect `startShield` (300 for 160 ticks)
- KK `shadow-cloak` 그림자 망토: effect `ccImmuneEarly` (immune to stun and frozen until tick 200)
- LL `ox-hide-belt` 황소 가죽띠: effect `regen` (200bp of max hp every 20 ticks)
- GG `lucky-coin` 행운의 동전: effect `manaOnCrit` (+5)
- BL `blood-hook` 피의 갈고리: effect `lifesteal` (2000bp of all damage dealt)

Stat-only items (24): `effect: null`, extra = 20% of the combined component stats (floor), with these placeholder names:
- BD 별빛 장검, BC 술잔 손도끼, BV 무쇠 방패검, BK 은실 검집
- SD 별똥 활, SC 취한 화살통, SV 사슬 팔찌, SK 바람 망토, SL 사냥꾼 허리띠, SG 날랜 장갑
- DV 룬 갑옷, DK 별 수놓은 망토, DL 마력 허리띠, DG 점쟁이 장갑
- CC 넘치는 술통, CV 성직자 사슬, CK 은빛 성배, CL 여관 앞치마, CG 술꾼의 반지
- VK 수호자 망토, VG 가죽 손목대, KL 순례자 허리띠, KG 그림자 장갑, LG 투사의 허리띠

Ids are kebab-case English. The implementer picks them, stable thereafter.

**Summons** (`kind: 'summon'`, cost 1, no traits):
- `masterwork` 대작 기계: hp 700, ad 45, armor 30, mr 30, asMilli 600, range 1, maxMana 0
- `wraith-knight` 망령 기사: hp 900, ad 70, armor 40, mr 40, asMilli 700, range 1, maxMana 0
- `tree-spirit` 나무 정령: hp 500, ad 40, armor 25, mr 25, asMilli 650, range 1, maxMana 0
- Skill for both: `{ name: '없음', target: 'self', effects: [], text: '' }`

**Creeps** (`kind: 'creep'`):
- `sewer-rat` 시궁쥐: hp 300, ad 25, as 700, range 1
- `thief-goblin` 좀도둑: hp 450, ad 35, as 750, range 1
- `barrel-golem` 술통 골렘: hp 1400, ad 60, armor 40, as 550, range 1

Creep teams:
- 1-2: 2 rats
- 1-3: 3 rats
- 1-4: 2 rats + 1 goblin
- 2-7: 2 golems
- 3-7: 3 golems
- 4-7: 3 golems, 2★
- 5-7: 4 golems, 2★
- 6-7: 3 golems, 3★
- Stage ≥ 7 reuses 6-7.
- Creeps stand in local rows 0–1, centred.

**Test roster.** 20 provisional guests, 5 per stage-1 faction:

| Faction | Units (cost: jobs) |
|---|---|
| gearworks | 1: shieldbearer · 1: artillery · 2: commander · 3: marksman · 4: artillery |
| elderwood | 1: duelist · 2: sage · 2: berserker · 3: herbalist · 4: shieldbearer |
| frostfang | 1: blademaster · 1: marksman · 2: bard · 3: berserker · 4: marksman |
| backalley | 1: blademaster · 2: duelist · 2: bard · 3: sage · 4: commander |

- Stat bands by cost 1..5: hp 550/700/850/1000/1150 (±10%), ad 45/55/65/75/90 (±10%).
- Front units: armor and mr 35, asMilli 650, range 1. Back units: armor and mr 20, asMilli 750, range 3–4.
- maxMana 60–100, startMana 0–30.
- Each unit has one skill built from the Task 4 primitives. Across the roster, each effect kind is used at least once.
- Names are Korean, prefixed `시험-`, to mark them provisional.

Tests:
- `testContent()` builds without error.
- There are exactly 20 traits: 10 factions and 10 jobs.
- Every implemented trait has params whose arrays match its breakpoints.
- There are 8 components and 36 completed items, covering all 36 pairs exactly once.
- Every job appears on at least 2 test units.
- Every effect kind appears in some test-roster skill.
- No string anywhere in the content matches the forbidden-term list in Global Constraints.
- Every `name` and `text` of a trait, item or non-test unit contains at least one Hangul syllable.

- [ ] **Step 1:** Write `content.test.ts` with the assertions above → FAIL.
- [ ] **Step 2:** Write the data and `index.ts` → PASS + typecheck.
- [ ] **Step 3:** Commit `feat(content): traits, items, summons, creeps and the provisional test roster`.

### Task 6: Stat derivation

**Files:** Create `packages/sim/src/battle/stats.ts` and `test/stats.test.ts`.

**Interfaces:**
- Produces:
  - `type Stats = StatBlock & { asBp: number }` — `asBp` is the bonus attack speed
  - `deriveStats(def: UnitDef, star: 1|2|3, items: readonly string[], db: ContentDb): Stats` — stars scale hp and ad; item stats are added
  - `attackIntervalTicks(s: Stats): number` = `max(4, floor(20000 / floor(asMilli × (10000 + asBp) / 10000)))`

- [ ] **Step 1:** Tests:
  - A 2★ unit with hp 500 and ad 50 → hp 900, ad 90.
  - A 3★ unit → hp 1620.
  - Adding `iron-blade` gives +12 ad after the star scaling.
  - A completed BB item gives ad +34 (12 + 12 + 10).
  - `attackIntervalTicks` at asMilli 700 is 28; with asBp 10000 it is 14; at asMilli 100000 it is 4.
- [ ] **Step 2–4:** FAIL → implement → PASS.
- [ ] **Step 5:** Commit `feat(sim): unit stat derivation`.

### Task 7: Battle core

**Files:** Create `battle/types.ts`, `init.ts`, `sim.ts`, `targeting.ts`, `movement.ts`, `combat.ts` and `traits/index.ts` (empty registry), with tests `test/battle-core.test.ts`.

**Interfaces:**
- Consumes: Tasks 2–6.
- Produces:
  - `BattleInput = { seed: number; stage: number; sides: [BattleSideInput, BattleSideInput] }`, where `BattleSideInput = { units: PlacedUnit[]; gearParts: number }` and `PlacedUnit = { iid: number; unitId: string; star: 1|2|3; items: string[]; local: Hex }`.
  - `BattleUnit = { id; iid: number | null; unitId; side: 0|1; star; hex; hp; maxHp; mana; stats: Stats; targetId: number | null; nextAttackTick; busyUntil; castLockUntil; attackCount; statuses: { stunUntil; frozenUntil; frost; healReduceBp; healReduceUntil; ccImmuneUntil }; shields: { amount; until }[]; buffs: { stat; amount; until }[]; summoned: boolean; alive: boolean }`.
  - `BattleEvent` — a union keyed `k`, each with tick `t`:
    - `spawn {id, iid, unitId, side, hex, summoned}`, `move {id, to, ticks}`, `leap {id, to}`
    - `attack {id, target, hitAt}`, `damage {id, src, amount, dmg, crit, absorbed}`, `heal {id, src, amount}`, `shield {id, amount, until}`
    - `mana {id, value}`, `cast {id, skill}`, `status {id, status: 'stun'|'frozen'|'frost'|'shatter', value, until}`
    - `death {id, killer}`, `trait {side, trait, detail}`, `end {outcome}`
  - `BattleResult = { outcome: 'side0' | 'side1' | 'draw'; ticks: number; survivors: [Survivor[], Survivor[]]; activeTraits: [Record<string, number>, Record<string, number>]; hash: string; events?: BattleEvent[] }`. `Survivor = { iid: number | null; unitId; star; summoned }`. In `activeTraits`, the value is the reached breakpoint index (0-based), and inactive traits are omitted.
  - `simulateBattle(input: BattleInput, db: ContentDb, opts?: { record?: boolean }): BattleResult`. The hash always covers every emitted event; `record` only keeps them.
  - `simulateBattleDebug(input, db): { result: BattleResult; units: BattleUnit[] }`, exported for tests only (from `battle/sim.ts`, not from `index.ts`).
  - `BattleCtx` exposes `t`, `units` (indexed by id), `rng`, `stage`, `side traits`, and:
    - `emit(e)`, `schedule(atTick, fn)` (FIFO within a tick)
    - `dealDamage(src, target, raw, dmg, opts?: { isBasic?: boolean; crit?: boolean }): number` — returns the amount dealt, including the shield-absorbed part
    - `heal(src, target, amount)`, `addShield(target, amount, ticks)`, `applyStun(target, ticks, kind: 'stun' | 'frozen')`
    - `summon(side, unitId, origin: Hex, powerBp: number): BattleUnit | null`
    - `nearestEmptyHex(origin): Hex | null` — BFS in neighbour order over all 56 hexes, skipping occupied or reserved hexes
  - `BattleHooks`, all optional: `preBattle(ctx)` (positional setup, R22a), `battleStart(ctx)`, `tick(ctx)`, `modifyBasicAttack(ctx, atk: AttackInfo)` (with `AttackInfo = { attacker; target; raw; crit; bonusBp; isCounter }`), `afterBasicHit(ctx, atk, dealt)`, `afterDamage(ctx, target, src, dealt, dmg)`, `afterCast(ctx, caster)`, `onDeath(ctx, dead, killer)`. `traits/index.ts` exports `traitHooks: Record<string, (level: number) => BattleHooks>` and `itemHooks: Record<string, BattleHooks>`. Both are empty for now.

**Rules this task pins:**
- Ids: side 0 units sorted by local (row, col) get 0..n−1; side 1 continues; summons take the next id.
- Trait counting: distinct `unitId`s among non-summoned units per side. Only traits with `implemented: true` get hooks, but `activeTraits` lists every reached trait.
- Tick order:
  1. scheduled callbacks
  2. deaths
  3. hook `tick` (side 0 then side 1, trait ids in sorted order)
  4. each living unit acts, in id order
  5. deaths
  6. end check
- A unit's action:
  - Skip if stunned, frozen or `t < busyUntil`.
  - Cast if `maxMana > 0 && mana ≥ maxMana` and a target exists (skills arrive in Task 8; here, cast only resets mana and emits `cast`).
  - Otherwise keep the current target if it is alive and within range; else retarget to the nearest enemy (ties → lowest id).
  - If the target is in range and `t ≥ nextAttackTick`: attack. Mana +10 goes to the attacker at the start. A melee hit lands at `t + 4`; a ranged hit lands at `t + 2 × distance`. A melee hit is cancelled if the attacker dies first; a hit on a dead target fizzles.
  - Otherwise move: BFS from the unit's hex to the nearest hex within range of the target, over hexes that are not occupied or reserved. Take one step: occupy the destination immediately, free the origin, set `busyUntil = t + 10` and emit `move`. If there is no path, wait 5 ticks.
- Crit uses `ctx.rng.chance(critBp)`; crit raw = `mulBp(ad, critDmgBp)`.
- Damage order: overtime amp → shields absorb → hp. The target gains mana from the damage dealt. At hp ≤ 0, the unit dies at the next death phase.
- Until that death phase, the unit keeps `alive: true`. Hits and callbacks it scheduled for the same tick still land, so two units that kill each other in one tick both die. Neither side gains an edge from processing order.
- End: a side with no living units loses; both empty at the same check is a draw. Past tick 900 it is a draw.

- [ ] **Step 1:** Write tests, using `tinyDb()`:
  - (a) `simulateBattle` with an empty side 1 and a non-empty side 0 → `outcome 'side0'`, `ticks 0`. Both empty → `'draw'`.
  - (b) Two melee units facing each other two rows apart → one `move` event before the first `attack`, and never two units on one hex. Assert this through events: rebuild occupancy from spawn/move/leap/death events and check that it is unique at each tick.
  - (c) The same input run twice → same hash; the input after a JSON round trip → same hash.
  - (d) A 1v1 between identical mirrored units with seeds 1..50 → side 0 and side 1 each win at least once. This shows that processing order does not hand side 0 every mirror match.
  - (e) Two tanky units that cannot kill each other in 900 ticks → `'draw'`, `ticks === 900`. An overtime `damage` event is larger than the same hit before tick 600.
  - (f) `survivors` exclude dead units.
  - (g) After the battle, every number in every `BattleUnit` is an integer (expose `simulateBattleDebug` returning the final units, test-only).
- [ ] **Step 2:** FAIL → **Step 3:** implement → **Step 4:** PASS + typecheck.
- [ ] **Step 5:** Commit `feat(sim): deterministic hex auto-battle core`.

### Task 8: Skills and statuses

**Files:** Create `battle/skills.ts` and `battle/status.ts`, and modify `sim.ts` (casting). Tests: `test/skills.test.ts`.

**Interfaces:**
- Consumes: Task 7's `BattleCtx`.
- Produces: `castSkill(ctx, caster: BattleUnit): void`, which resolves `SkillDef` targets and effects as defined below.
  - **Targets:**
    - `current`: the caster's target
    - `farthest`: the enemy at maximum distance (ties → lowest id)
    - `lowestHpAlly`: the living ally with the lowest hp × 10000 / maxHp (ties → lowest id)
    - `self`
    - `densest`: the enemy hex with the most enemies within radius 1 (ties → lowest row, then col)
  - **Areas:**
    - `radius` counts hex distance ≤ r from its center
    - `line` uses `line(casterHex, targetHex, length)`
    - `allAllies` covers every living ally
  - **Amounts:** use the caster's star (index star − 1).
  - **Effects:**
    - Magic damage `ap` scaling uses the caster's current ap, including buffs.
    - `leap`: teleport to the empty hex nearest to the destination (`behindTarget` = the hex one step beyond the target along the caster→target line), then emit `leap`.
    - `chain`: hit the target, then bounce to the nearest enemy not yet hit, up to `bounces`.
    - `summon`: call `ctx.summon` at the caster's hex with powerBp 10000.
    - `buff`: adds `{ stat, amount, until }`; derived stats read buffs live.
    - A stunned or frozen unit's `busyUntil` must not shorten an existing stun.
    - CC immunity (`ccImmuneUntil`) blocks stun and frozen.
    - Heal is reduced by `healReduceBp` while it is active.
  - Casting sets mana 0 and `castLockUntil = t + 10` (no mana gain until then), sets `busyUntil = t + 10`, then calls hook `afterCast`.

- [ ] **Step 1:** Write tests, one `it` per effect kind, each with a 2–4 unit battle from `tinyDb` variants:
  - A radius-1 magic damage at the target hits exactly the adjacent enemies.
  - `line` length 3 hits only the enemies on that line.
  - Stun stops attacks for its ticks: no `attack` event from the stunned id between `t` and `until`.
  - A shield absorbs before hp: the `damage` event `absorbed > 0` and hp unchanged.
  - Heal never exceeds maxHp.
  - `buff` asBp shortens the attack interval while active.
  - `leap behindTarget` lands adjacent to the target.
  - `chain` hits `bounces + 1` distinct enemies when available.
  - `summon` spawns a `summoned: true` unit.
  - `mana` to all allies raises their mana.
  - No mana is gained during cast lock.
  - The CC-immune unit is not stunned.
- [ ] **Step 2–4:** FAIL → implement → PASS.
- [ ] **Step 5:** Commit `feat(sim): skill effects and statuses`.

### Task 9: Job traits (all 10)

**Files:** Create `battle/traits/jobs.ts` and register it in `traits/index.ts`. Tests: `test/jobs.test.ts`.

**Interfaces:**
- Consumes: Task 7 hooks and the Task 5 params (read by name from `db.traits[id].params[name][level]`).
- Produces: hooks for `shieldbearer`, `duelist`, `berserker`, `blademaster`, `marksman`, `artillery`, `sage`, `bard`, `herbalist` and `commander`, with these behaviours. "Job units" means the side's units that carry the trait.
  - **shieldbearer:** at battleStart, each job unit shields itself and every ally on its 6 neighbours with `shield` for `shieldTicks`. Shields from several shieldbearers stack.
  - **duelist:** after a job unit takes basic-attack damage, survives, and the attacker is within its range: roll `counterBp`. On success, hit the attacker immediately with a basic attack that has `isCounter: true`, is not on cooldown and gives +10 mana. A counter never triggers a counter.
  - **berserker:** in `modifyBasicAttack`, for job attackers: bonus AS for the next interval = `maxAsBp × (maxHp − hp) / maxHp`; lifesteal on that hit = `maxLifestealBp × (maxHp − hp) / maxHp`.
  - **blademaster:** each attack adds an `asPerAttackBp` stack, up to `maxStacks`.
  - **marksman:** basic attack `bonusBp += dmgPerHexBp × max(0, distance − 1)`.
  - **artillery:** after a basic hit, deal `splashBp` of the raw hit as the same damage type to each enemy adjacent to the target. A splash never re-splashes.
  - **sage:** at battleStart, job units get ap + `apBonus`.
  - **bard:** every `pulseTicks` ticks while a job unit lives, every living ally gains `manaPerPulse`. There is one pulse per side, however many bards there are.
  - **herbalist:** every `pulseTicks` ticks, each living job unit heals the lowest-hp% ally for `healPerPulse`. Job units' basic hits apply `healReduceBp` for `healReduceTicks`.
  - **commander:** at battleStart, every ally whose battle row equals any commander's row gets +`adBonusBp` ad once (no stacking).

- [ ] **Step 1:** Write one test per job. Build a battle where the job is active at level 0 and one where it is inactive (1 unit), and assert the observable difference in events. For example: shieldbearer → `shield` events at t=0 on the neighbours only; marksman → a damage ratio at distance 4 vs distance 1 within ±1 of `(10000 + 3 × 600) / 10000`. Add a level-2 case for one job to prove the param index.
- [ ] **Step 2–4:** FAIL → implement → PASS.
- [ ] **Step 5:** Commit `feat(sim): ten job traits`.

### Task 10: Stage-1 faction traits and summons

**Files:** Create `battle/traits/gearworks.ts`, `elderwood.ts`, `frostfang.ts` and `backalley.ts`, and register them. Tests: `test/factions.test.ts`.

**Interfaces:**
- Consumes: Tasks 7–8 and the Task 5 params.
- Produces hooks:
  - **gearworks:** at preBattle (R22b), summon `masterwork` at `nearestEmptyHex(toBattle(side, {row: 3, col: 3}))`. powerBp = `10000 + partStepBp × gearParts` (from `BattleSideInput.gearParts`), times the stage scaling. Weapon tiers by `gearParts` ≥ 4 / 8 / 12:
    - tier 1: its basic hits splash 3000bp to adjacent enemies (same rule as artillery)
    - tier 2: +4000 asBp
    - tier 3: range 2
    - Emit `trait {detail: 'parts:<n>|tier:<k>'}`.
  - **elderwood** (R16): at preBattle (R22b), summon `spirits[level]` `tree-spirit` units. Placement: go round-robin over the side's non-summoned elderwood units in ascending `BattleUnit.id` order; each spirit goes to `nearestEmptyHex(guest.hex, side)`. powerBp = `spiritPowerBp[level]` times the stage scaling. Emit `trait {detail: 'spirits:<n>'}` with the number actually placed.
  - **frostfang:** each basic hit by a job unit adds 1 frost (emit `status frost`). At `stacksToFreeze`, `applyStun(frozen, freezeTicks)` and frost goes to 0. In `afterDamage`, and at freeze start: if the target is frozen and `hp × 10000 ≤ maxHp × shatterBp`, it dies at once (emit `status shatter`).
  - **backalley:** at preBattle (R22b), each job unit leaps to `nearestEmptyHex(farthest enemy's hex)`, choosing the farthest enemy from that unit (ties → lowest id). Every 4th basic attack of a job unit rolls `ctx.rng.int(6)`; on 5 (a six), add true damage `mulBp(ad, diceBp)` to that hit. `lootBp` is used by the match layer (Task 14), not here.
- A summon with no empty hex: return `null` and emit `trait {detail: 'summonFailed'}`.

- [ ] **Step 1:** Tests:
  - gearworks with gearParts 0 vs 8 → the masterwork's maxHp ratio matches `(10000 + 8 × 800) / 10000` at level 0; tier detail `tier:2`.
  - elderwood at level 0 → exactly 2 `tree-spirit` spawns at t=0, each adjacent to an elderwood unit; at level 1 → 3.
  - frostfang → a `frozen` status after N hits; a frozen low-hp unit gets `shatter`.
  - backalley → at t=0 the leaping units stand adjacent to the enemy back row.
  - Review Focus 5 → a full board (28 + 28 units are impossible, so fill every empty hex reachable with fixture units) gives `summonFailed`, and the battle still ends.
- [ ] **Step 2–4:** FAIL → implement → PASS.
- [ ] **Step 5:** Commit `feat(sim): stage-1 faction traits and summons`.

### Task 11: Item effects

**Files:** Create `battle/items.ts` and register it in `itemHooks`. Tests: `test/items.test.ts`.

**Interfaces:**
- Produces hooks for the 10 effect keys in Task 5: `bonusAttackDamage`, `everyThirdDouble`, `extraManaOnAttack`, `manaAfterCast`, `reflect`, `startShield`, `ccImmuneEarly`, `regen`, `manaOnCrit`, `lifesteal`. (`duel-dagger` and `archmage-hat` are stat-only.)
- Several copies of one item on a unit stack additively.
- Item hooks run after trait hooks, in unit id order, then item slot order.

- [ ] **Step 1:** One test per effect, with the observable difference vs. no item. For example, `everyThirdDouble` → the 3rd, 6th and 9th attacks each produce two `damage` events from the holder; `ccImmuneEarly` → a stun at tick 50 is ignored, and one at tick 250 lands.
- [ ] **Step 2–4:** FAIL → implement → PASS.
- [ ] **Step 5:** Commit `feat(sim): item effects`.

### Task 12: Match: creation, pool, shop, units, star-ups

**Files:** Create `match/types.ts`, `create.ts`, `pool.ts`, `shop.ts`, `units.ts` and `intents.ts` (buy, sell, move, refresh, buyXp, lock and pickOpening for now). Tests: `test/match-units.test.ts`.

**Interfaces:**
- Produces:
  - `UnitInstance = { iid: number; unitId: string; star: 1|2|3; items: string[] }`
  - `Loc = { zone: 'board'; row: number; col: number } | { zone: 'bench'; slot: number }`
  - `PlayerState = { seat; name; hp; gold; xp; level; streak; lastWonPvp: boolean; alive; placement: number | null; board: (UnitInstance | null)[][] /* 4×7 local */; bench: (UnitInstance | null)[]; items: string[]; shop: (string | null)[]; locked: boolean; opening: string[] | null; gearParts: number; recentOpponents: number[] }`
  - `MatchState = { seed; rng: RngState; nextIid; stage; round; phase: 'opening' | 'prep' | 'battle' | 'ended'; players: PlayerState[]; pool: Record<string, number>; pending: { id: number; a: number; b: number | { ghostOf: number } | 'creeps' }[] | null }`. `pending` is set by `startBattles` (Task 14) and cleared by `finishBattles`.
  - `createMatch(cfg: { seats: number /* 2..8 */; seed: number; names?: string[] }, db: ContentDb): MatchState` — phase `'opening'`, 1-1. Each player is offered 3 one-cost guests, reserved from the pool.
  - `type Intent = { kind: 'buy'; slot } | { kind: 'sell'; from: Loc } | { kind: 'move'; from: Loc; to: Loc } | { kind: 'refresh' } | { kind: 'buyXp' } | { kind: 'lock'; locked: boolean } | { kind: 'equip'; item: number; to: Loc } | { kind: 'pickOpening'; index: number }` (equip is implemented in Task 13)
  - `type IntentResult = { ok: true } | { ok: false; error: 'wrongPhase' | 'notAlive' | 'notEnoughGold' | 'emptySlot' | 'benchFull' | 'boardFull' | 'badLoc' | 'maxLevel' | 'noSuchItem' | 'itemSlotsFull' | 'noRecipe' }`
  - `applyIntent(s: MatchState, seat: number, intent: Intent, db: ContentDb): IntentResult`
  - `rollShop(s, seat, db, opts?: { respectLock?: boolean }): void` — returns the old shop units to the pool, then rolls 5 slots. With `respectLock` and `locked`, it does nothing.
  - `copiesOwned(p, unitId): number`
  - `countBoard(p): number`
  - `poolInvariant(s, db): boolean` — pool + shops + openings + owned copies (1★ = 1, 2★ = 3, 3★ = 9) = POOL_COPIES per guest

**Rules this task pins:**
- **Shop slot roll:** pick a cost by `SHOP_ODDS_BP[level − 1]`, restricted to costs with copies left. Renormalize; if none are left, the slot is `null`. Then pick a guest of that cost weighted by its remaining copies. Offered units leave the pool until refreshed or bought.
- **Buy:** needs gold ≥ cost. The unit goes to the first empty bench slot. If the bench is full, the buy is allowed only when it completes a combine.
- **Combine:** after every acquisition, merge three `(unitId, star)` copies. The result keeps the board position of a board copy if any (the first in row-major order), else the first bench slot. Items are merged in iid order, up to 3; the excess goes to `items`. Then check the next star.
- **Move:** swaps two locations. Moving a bench unit onto an empty board hex fails with `boardFull` when `countBoard === level`.
- **Sell:** gold += `sellValue`, copies return to the pool, items go to `items` (may exceed the loot cap).
- **XP:** `buyXp` fails with `maxLevel` at level 10. XP carries over across levels.
- **Opening:** `pickOpening` is valid only in `'opening'`. The chosen unit goes to the bench; the other offers return to the pool.

- [ ] **Step 1:** Tests:
  - `createMatch` with 8 seats → 8 players with hp 100, gold 0, level 1; `poolInvariant` holds; each opening has 3 one-cost ids.
  - Buy deducts the cost and fills the bench.
  - Three buys of the same guest → one 2★ and `poolInvariant` holds.
  - Review Focus 1, part 1: bench full (9) with 2 copies owned → a third buy succeeds and merges.
  - Review Focus 1, part 2: copies split board/bench with the board at the level cap → the 2★ lands on the board hex.
  - Sell of a 2★ 3-cost → +8 gold and 3 copies back.
  - Review Focus 2: drain cost 1 entirely, set level 1 → `rollShop` gives all `null` slots without throwing. At level 3 with cost 1 drained → every slot is cost 2.
  - Lock keeps the shop across `rollShop` calls made by round flow (assert via a helper call with `respectLock: true`).
  - Moving a bench unit to the board beyond the level cap → `boardFull`.
- [ ] **Step 2–4:** FAIL → implement → PASS.
- [ ] **Step 5:** Commit `feat(sim): match state, shared pool, shop and star-ups`.

### Task 13: Match: items

**Files:** Create `match/items.ts` and extend `intents.ts` (`equip`). Tests: `test/match-items.test.ts`.

**Interfaces:**
- Produces:
  - the `equip` intent
  - `addLoot(p, componentIds: string[], gold: number): void`, which applies the loot cap (each overflow component → +2 gold)
- Rules:
  - Equipping a component on a unit that holds a lone component combines them via `db.recipe`. A unit counts each completed item or lone component as one slot; max 3.
  - Equipping a completed item, or a component when the unit holds no lone component, takes a new slot (`itemSlotsFull` past 3).
  - A unit never holds two lone components.

- [ ] **Step 1:** Tests:
  - B then B onto one unit → one `twin-greatsword`.
  - B then S → `repeater-crossbow`.
  - A unit with 3 completed items rejects a 4th (`itemSlotsFull`).
  - `addLoot` with the inventory at 10 → the component becomes +2 gold.
  - Selling a unit with 2 items → `items` grows by 2.
- [ ] **Step 2–4:** FAIL → implement → PASS.
- [ ] **Step 5:** Commit `feat(sim): item inventory and recipes`.

### Task 14: Match: round flow

**Files:** Create `match/economy.ts`, `pairing.ts`, `loot.ts`, `rounds.ts` and `run.ts`. Tests: `test/match-rounds.test.ts`.

**Interfaces:**
- Consumes: Tasks 7, 12 and 13.
- Produces:
  - `closeOpening(s, db): void` — auto-picks index 0 for players who did not pick, then starts prep for 1-2
  - `startBattles(s, db): BattleJob[]`, where `BattleJob = { id: number; input: BattleInput; a: number /* seat */; b: number | { ghostOf: number } | 'creeps' }`
  - `finishBattles(s, results: BattleResult[], db): RoundReport`, where `RoundReport = { stage; round; outcomes: { seat; result: 'win' | 'loss' | 'draw'; damage: number }[]; eliminated: number[]; ended: boolean }`
  - `runRound(s, db): RoundReport` — `startBattles` + `simulateBattle` for each job + `finishBattles`
  - `pairPlayers(alive: number[], recent: Record<number, number[]>, rng: Rng): { a: number; b: number | { ghostOf: number } }[]`

**Rules:**
- **startBattles:**
  - Auto-fill: while `countBoard < level` and the bench has units, place the first bench unit on the first empty board hex. Fill rows front to back (row 0 first); columns in the order 3, 2, 4, 1, 5, 0, 6.
  - Creep rounds pit each alive player (side 0) against the round's creep team (side 1).
  - PvP uses `pairPlayers`. It makes up to 50 shuffles and takes the first with no pair repeating a meeting from the last 2 rounds, else the one with the fewest repeats. With an odd number of players, the leftover seat fights a ghost copy of a random other alive seat.
  - Battle seed = `deriveSeed(s.seed, stage, round, jobId)`.
- **finishBattles:**
  - Damage per the Values section. A ghost's owner takes nothing.
  - Streaks and `lastWonPvp` update (PvP only, real players only).
  - backalley loot: if a player won PvP with `activeTraits.backalley` present, roll `lootBp[level]`; on success, add 1 random component.
  - gearworks: `gearParts += partsPerBattle[level]` for each player whose battle had gearworks active.
  - Creep rounds give the loot listed in Values to every alive player.
  - Eliminations: hp ≤ 0. Placements are assigned from the worst free place upward, ordered by hp before this round's damage (higher keeps the better place), ties by match rng. Their units, shops and openings return to the pool.
  - If ≤ 1 alive, the survivor (if any) gets placement 1, phase `'ended'`.
  - Otherwise advance the round. At the start of prep: income + interest + streak + win bonus per Values, AUTO_XP (from 1-2), and `rollShop` unless locked (then unlock).
  - Stage 10 round 1 → end by hp (Values safety cap).

- [ ] **Step 1:** Tests:
  - A 2-seat match driven by `runRound` reaches `'ended'` within the cap, and placements are {1, 2}.
  - Income at 2-1 for a player with 37 gold and a 4-loss streak = 5 + 3 + 2 = +10.
  - A creep round gives every player exactly the listed loot.
  - `pairPlayers` over 6 seats for 3 consecutive rounds never repeats a pair when that is avoidable.
  - 3 alive → exactly one ghost pairing, and its owner's hp is unchanged by it.
  - Review Focus 3: a player with zero units loses and takes stage damage.
  - Review Focus 4: two players at hp 3 drawing at stage 4 → both eliminated in one round, distinct placements, the match ended, every seat has a placement.
  - `poolInvariant` holds after every round of a 4-seat match.
- [ ] **Step 2–4:** FAIL → implement → PASS.
- [ ] **Step 5:** Commit `feat(sim): round flow, pairing, damage, loot and eliminations`.

### Task 15: Normal bot and the headless match harness

**Files:** Create `packages/ai/src/bot.ts`, `harness.ts` and `index.ts`. Tests: `test/bot.test.ts` and `test/harness.test.ts`.

**Interfaces:**
- Consumes: `@big-tavern/sim` match API and `@big-tavern/content/testing`.
- Produces:
  - `pickOpening(s, seat, db, rng): number`
  - `planPrep(s, seat, db, rng): Intent[]` — intents are applied in order; failures are ignored
  - `runBotMatch(opts: { seed: number; seats: number; db: ContentDb }): MatchSummary`, where `MatchSummary = { placements: number[] /* by seat */; rounds: number; gameClockSeconds: number; finalTraits: Record<string, number>[] /* per seat, at elimination or end */; winnerUnits: string[] }`
  - Game clock per round: prep 30 s (20 s in stage 1, 15 s for the opening) + the longest battle's ticks / 20 + 3 s.

**Normal bot behaviour:**
1. **Focus:** the 2 traits with the highest summed cost among owned units.
2. **Level targets:** 4 by 2-1, 5 by 2-5, 6 by 3-2, 7 by 4-1, 8 by 5-1. Buy XP toward the target while gold − 4 ≥ reserve.
3. **Reserve:** 0 when hp < 40; else 30 in stage 2, 50 in stage ≥ 3; else 0.
4. **Buying:** score each slot (+3 if a copy is owned, +2 if it shares a focus trait, +1 if cost ≥ stage − 1). Buy when the score ≥ 2 and gold − cost ≥ reserve, and bench room exists or the buy completes a combine.
5. **Refreshing:** when hp < 40 and gold − 2 ≥ 4, refresh and rebuy, at most 10 times per prep.
6. **Board:** take the top `level` units by value (cost × star × 10 + 5 per focus trait). Front role goes to rows 0–1 and back role to row 3, columns in the order 3, 2, 4, 1, 5, 0, 6.
7. **Items:** offensive components (B, S, D, C, G) go to the highest-value back unit, defensive ones (V, K, L) to the highest-value front unit.
8. **Bench overflow:** sell the lowest-value unit that is not part of a pair.

- [ ] **Step 1:** Tests:
  - `planPrep` returns only intents that `applyIntent` accepts in at least 90% of cases over 200 random states (sampled from bot matches).
  - The same seed gives the same `MatchSummary` (deep equal).
  - 20 matches (seeds 1..20, 8 seats) each end with placements as a permutation of 1..8.
  - The median `gameClockSeconds` across those 20 is between 900 and 2400. This is a loose stage-1 sanity band; the spec's 20–30 minute target is tuned in stage 3.
- [ ] **Step 2–4:** FAIL → implement → PASS.
- [ ] **Step 5:** Commit `feat(ai): normal bot and headless match harness`.

### Task 16: Engine-wide checks and the balance CLI

**Files:** Create `tools/balance/src/cli.ts` and `tools/balance/test/engine.test.ts`.

**Interfaces:**
- Produces: `pnpm balance -- --matches <n> --seed <s> --seats <k>`, which prints JSON `{ matches, avgRounds, medianGameMinutes, traits: Record<string, { boards: number; top4Rate: number }>, topWinnerUnits: [unitId, count][] }` and exits 0.

- [ ] **Step 1:** Write `engine.test.ts`:
  - **Fuzz:** 30 matches with 4–8 seats. On every prep, every seat applies 0–12 random intents (random kinds and random locations, including invalid ones), then `runRound`. After every intent and every round, check:
    - `poolInvariant`
    - gold ≥ 0, 0 < level ≤ 10, `countBoard ≤ level`
    - every unit has ≤ 3 item slots
    - every number in the state is an integer
    - `JSON.parse(JSON.stringify(s))` deep-equals `s`
    - every match ends before the safety cap
  - **Golden:** `runBotMatch({ seed: 7, seats: 8, db: testContent() })` → `toMatchSnapshot()` of `{ placements, rounds }` plus `hashJson` of the final state. Any later change is deliberate.
  - **Performance:** 200 `simulateBattle` calls on 9v9 boards from bot matches take under 6 s in total. Print the average.
- [ ] **Step 2:** Implement the CLI.
- [ ] **Step 3:** Run `pnpm test` → all PASS; `pnpm typecheck` → clean; `pnpm balance -- --matches 50 --seed 1 --seats 8` prints JSON.
- [ ] **Step 4:** Commit `test: engine fuzz, golden determinism and performance; balance cli`.
