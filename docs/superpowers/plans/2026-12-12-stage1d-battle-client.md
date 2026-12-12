# Stage 1D: Free Assets and the Battle Client Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A browser battle screen where one person plays the two stage-1 starter decks against the easy or normal AI, with ChatGPT frames and card art from `assets/game/`, free particles, sounds, music, fonts and icons, built as a static page that can be published as a private Claude artifact and played on PC and phone in landscape.

**Architecture:** A new workspace tool `tools/assets` fetches pinned free assets from allowed hosts, processes them (subset, convert, recolour, normalise) into `assets/free/` with a manifest and a credits list. A new app `apps/client` (Vite + PixiJS 8) runs the engine in the page and the AI in a Web Worker through one `MatchController`; the battle screen is a Pixi scene laid out by pure layout functions and animated from the engine's event log; menus are DOM overlays built from flat panels and ChatGPT button pieces. The build is a folder of relative-path files with no runtime request outside the page.

**Tech Stack:** Node 22, pnpm 10, TypeScript 7.0.2 (strict), Vitest 5.1.2, tsx 4.23.15, Vite 8.4.2, pixi.js 8.23.0, sharp (already in the workspace), subset-font 2.10.0, fontkit (latest 2.x, tests only), ffmpeg (installed at `/usr/bin/ffmpeg`), the pre-installed Playwright and Chromium (`require('playwright')`, never `playwright install`).

**Spec:** `docs/superpowers/specs/2026-12-11-big-tavern-design.md` — sections 2 (no drawn graphics), 5 (match pace, screens), 8 (AI match), 9 (client, hidden information, offline play, performance), 10 (assets, 10.5 frame, 10.6 licences, 10.7 slots), 11 (quality loop, screenshot sizes), 12 stages 0 ③ and 1.

**Already done outside this plan:** the engine, the 60 stage-1 cards, tokens, heroes and starter decks (`packages/engine`, `packages/cards`), the easy and normal AI (`packages/ai`), the art intake (`tools/art`, writes `assets/game/` and `assets/game/manifest.json`, see Interfaces in Task 3), and the frames prompt file `art-prompts/01-frames.md` (11 images, handed over 2026-12-12, not yet uploaded).

**Out of scope here:** online play and the server (stage 3), deck editing and the card collection (stage 2), the hard AI, campaign and challenge modes, texture atlases (stage 2: 64 card images stay under the file budget), menu background art (stage 7). Publishing the artifact is controller work after Task 9, not a task.

## Global Constraints

- **Nothing is drawn** (spec 2, owner's rule): every visible thing is an image from `assets/game/` (ChatGPT art through intake) or `assets/free/` (free assets), text set in one of the two asset fonts, or a flat panel. A flat panel is a plain translucent rectangle with at most a 1–2px solid line, used only for menus, info windows, the mulligan and zoom backdrops and the empty art window. Forbidden: CSS gradients, `clip-path` shapes, Pixi `Graphics` or canvas used to draw icons, frames, badges, arrows, glows or ornaments. Allowed processing (spec 10.1): crop, scale, tint, colour matrix, glow/outline filters on asset images, masks, particles made from asset textures, text stroke and shadow. Pixi `Graphics` is allowed only for flat panels, masks, invisible hit areas and dev-only overlays.
- **A missing image stays empty** (spec 10.1, 12.1): no stand-in picture. Missing card art → the art window shows a flat panel; missing frame (before the owner's upload) → the card is a flat panel with its text (dev fallback, never published); missing UI piece → the slot is left out and the text that goes with it still shows. Each run logs the missing image ids once to the console with `console.info`.
- **Free assets** (spec 3, 10.6; owner): free only. Licences allowed: `CC0-1.0`, `CC-BY-3.0`, `CC-BY-4.0`, `CC-BY-SA-3.0`, `CC-BY-SA-4.0`, `CC-BY-NC-4.0`, `OFL-1.1`. No ND licence, no unclear licence, no store re-uploads. Every file under `assets/free/` (except `manifest.json` and `credits.json`) has a credits entry with title, author, licence and source URL. Hosts the environment allows: `kenney.nl`, `opengameart.org`, `raw.githubusercontent.com`, the npm registry. Use no other host (a new host needs the owner's approval; stop and report instead).
- **Fonts:** names, titles and numbers in Hahmlet (`@fontsource/hahmlet`, OFL-1.1); body text in Pretendard (`pretendard` npm package, OFL-1.1). Subset to the 2,350 KS X 1001 Hangul syllables + printable ASCII + `·…→×–—“”‘’` + every character of every card name, card text, hero name and hero text in `DB` + every character of `apps/client/src/strings.ts`; WOFF2.
- **Korean UI:** every player-visible string is Korean and lives in `apps/client/src/strings.ts` under a key (spec 2: strings keyed so other languages can come later). Card names and texts come from `DB` (`renderCardText`).
- **Screens** (spec 5, 11): one landscape layout for PC and phone; every screen is checked at 1280×720 and 844×390 (phone: `isMobile`, `hasTouch`).
- **Match** (spec 5): 30-card decks, hero health 30, 75-second turn limit for the person; the AI has no limit but never stalls the game.
- **Hidden information** (spec 9): the screen reads only `viewFor(state, human)`; the AI reads only `viewFor(state, ai)` (inside `chooseAction`).
- **Performance** (spec 9): 60 fps target, 45 minimum on a mid-range Android phone; first load ≤ 5 MB (title screen and everything it requests); card art and music load when a match or screen needs them.
- **Artifact page rules** (claude-artifacts `pages` guide): relative paths only (Vite `base: './'`); no request to any other host at runtime; images PNG or WebP, audio MP3; no `alert`, `confirm`, `prompt`, `window.open` or downloads; audio starts only from a user gesture; `localStorage`/`sessionStorage` wrapped in try/catch with an in-memory fallback; routes only as a plain `#name` (ASCII letters, digits, hyphens; never `settings`, `sidebar`, `customize`, `upgrade`, `downloads` or `comment-*`, which claude.ai reserves); at most 256 files in the build.
- **Visual work:** the implementer of Tasks 3, 4, 6, 7 and 9 invokes the `frontend-design:frontend-design` skill before laying out a screen (spec 11, plugin use).
- Every commit message ends with:
  ```
  Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
  Claude-Session: https://claude.ai/code/session_01JKP9zL8z2oczpn3yDgzWXi
  ```

## Review Focus

1. **Input during an animation or on the AI's turn** (double taps, a drag released as the AI moves): nothing is sent, or the controller answers `{ error }` and the screen resyncs to the current view with a short Korean notice; never a thrown `IllegalAction` or a frozen screen. Tests in Tasks 2 and 5.
2. **Frames, card art or UI pieces not uploaded yet** (true today: `pnpm art check` prints `아직 없음 77`): every screen still renders and the match is playable, with empty slots as the constraint above says. Tests in Tasks 3 and 4 (render with an empty manifest), QA run in Task 8 with the real (empty) manifest.
3. **Resizing or turning the phone mid-match** (844×390 ↔ 1280×720, or the address bar showing): layout recomputes from the new size, cards keep their places, an open drag or zoom is cancelled cleanly. Test in Task 4 (layout for both sizes) and a resize step in the Task 8 QA run.
4. **The sandboxed artifact frame** (storage throws, audio blocked until a tap, no network): the game starts and plays silently and without errors; sound starts after the first tap. Tests in Tasks 6 and 7, QA in Task 8 with storage disabled.
5. **An AI that throws, rejects or takes too long, and a tab hidden during the person's turn**: the AI's turn ends with `endTurn` (or an empty mulligan) after 10 s or an error, and the 75-second timer pauses while the page is hidden. Tests in Task 2.

---

## File Structure

```
tools/assets/
  package.json              @big-tavern/assets; deps: @big-tavern/cards, sharp, subset-font; dev: fontkit
  src/keys.ts               SFX_KEYS, MUSIC_KEYS, PARTICLE_KEYS, ICON_KEYS (the roles the client uses)
  src/sources.ts            FREE_SOURCES: pinned downloads with sha256, licence, author, picked files
  src/fetch.ts              fetchSources(cacheDir) — download + verify into .asset-cache/
  src/process.ts            buildFreeAssets(cacheDir, outDir) — subset, convert, recolour, normalise
  src/glyphs.ts             glyphSet(extraText) — KS X 1001 + ASCII + DB texts + client strings
  src/cli.ts                pnpm assets fetch | build
  test/*.test.ts
assets/free/                committed output: fonts/ sfx/ music/ particles/ icons/ manifest.json credits.json
apps/client/
  package.json              @big-tavern/client; deps: engine, cards, ai, pixi.js; dev: vite, fontkit
  index.html, vite.config.ts, tsconfig.json (DOM lib)
  src/main.ts               boot: fonts, manifests, Pixi app, router
  src/strings.ts            S: every Korean UI string by key
  src/assets/load.ts        loadManifests(), texture/sound lookup with "missing" reporting
  src/match/controller.ts   MatchController, AiPort, Clock
  src/match/ai.worker.ts    AiPort over a Web Worker; src/match/local-ai.ts for tests
  src/match/storage.ts      safeStorage (try/catch + memory fallback)
  src/card/layout.ts        FrameLayout, DEFAULT_LAYOUTS, fitText, centreIn
  src/card/face.ts          CardFace (Pixi) — frame + art + text + numbers + gem + mark
  src/card/grades.ts        FACTION_GRADES (colour matrices per faction)
  src/battle/layout.ts      layoutBattle, boardSlots, handFan, insertIndex
  src/battle/scene.ts       BattleScene.render(view) — static picture of a view
  src/battle/input.ts       pure gesture → action mapping; pressTracker (long press)
  src/battle/interact.ts    Pixi pointer wiring, targeting arrow, zoom, mulligan overlay
  src/battle/timeline.ts    stepsFor(event), planUpdate(events)
  src/battle/animator.ts    runs steps on the scene; particles.ts; shake
  src/audio.ts              Web Audio: unlock, play(key), music loop, volumes
  src/ui/*.ts + ui.css      DOM screens: title, setup, match menu, result, options, credits
  src/dev/fixtures.ts       fixture views; dev routes (card-sheet, fixture-*, frame-calibrate)
  scripts/shots.ts          Playwright screenshots (pnpm client shots …)
  scripts/check-dist.ts     build budget checks
  scripts/qa.ts             Playwright QA run (pnpm client qa)
  test/*.test.ts            node tests (pure logic)
```

Root changes: `pnpm-workspace.yaml` adds `apps/*`; `vitest.config.ts` include adds `apps/*/test/**/*.test.ts`; `package.json` scripts `"assets": "tsx tools/assets/src/cli.ts"`, `"client": "pnpm --filter @big-tavern/client"`, and `typecheck` becomes `tsc --noEmit -p tsconfig.json && tsc --noEmit -p apps/client` (`tools/assets` is already covered by the root include `tools/*/src`, `tools/*/test`); `.gitignore` adds `.asset-cache/`, `apps/client/dist/`, `apps/client/shots/`.

---

### Task 1: Free assets — fetch, process, credit

**Files:**
- Create: `tools/assets/package.json`, `tools/assets/src/{keys,sources,fetch,process,glyphs,cli}.ts`, `tools/assets/test/{sources,glyphs,output}.test.ts`
- Create (generated, committed): `assets/free/**`
- Modify: root `package.json`, `.gitignore`

**Interfaces:**
- Consumes: `DB` from `@big-tavern/cards` (card and hero names and texts).
- Produces: `assets/free/manifest.json` of type
  ```ts
  interface FreeManifest {
    fonts: { title: string; body: string };            // files relative to assets/free/
    sfx: Record<SfxKey, string>; music: Record<MusicKey, string>;
    particles: Record<ParticleKey, string>; icons: Record<IconKey, string>;
  }
  ```
  `assets/free/credits.json`: `{ file: string; title: string; author: string; licence: string; source: string }[]`.
  `glyphSet(extraText: string): string` (sorted unique characters) — Task 7 calls the subset again with `strings.ts` through `pnpm assets build`.

The key lists (exact; the client refers to these names):
- `SFX_KEYS`: `card-draw`, `card-play`, `minion-land`, `attack`, `hit`, `hit-heavy`, `shield-pop`, `death`, `heal`, `buff`, `freeze`, `trap-set`, `trap-spring`, `wind-tick`, `wake`, `heat`, `explode`, `attach`, `complete`, `coin`, `borrow`, `burn`, `fatigue`, `turn-start`, `end-turn`, `button`, `victory`, `defeat`.
- `MUSIC_KEYS`: `menu`, `battle`.
- `PARTICLE_KEYS`: `spark`, `smoke`, `flame`, `star`, `glow`, `dot`, `ring`, `debris`, `flare`.
- `ICON_KEYS`: `guard`, `charge`, `shield`, `poison`, `stealth`, `lifesteal`, `windup`, `heat`, `frozen`, `part`, `arrow-head`, `replace`, `sound-on`, `sound-off`, `options`.

Sources (decided): particles from Kenney "Particle Pack" (CC0); sound effects from Kenney audio packs (CC0: "Casino Audio" for cards and coins, "Impact Sounds", "Interface Sounds", "RPG Audio"), plus OpenGameArt CC0/CC-BY files where Kenney has nothing that fits (steam hiss, clockwork ticking); two music tracks from OpenGameArt (CC0 or CC-BY, tavern/folk feel for `menu`, a livelier one for `battle`); icons from game-icons.net through `https://raw.githubusercontent.com/game-icons/icons/master/<author>/<name>.svg` (CC-BY-3.0, the folder name is the author); fonts from the two npm packages. Kenney downloads: GET the asset page, then `https://kenney.nl/download-link/<data-download-id>` returns a signed zip URL; pin the zip's sha256, not the URL.

- [ ] **Step 1: Write the failing tests**

`sources.test.ts`:
- `every source has an allowed licence and host` — licence ∈ the allowed list; URL host ∈ `kenney.nl`, `opengameart.org`, `raw.githubusercontent.com`, `registry.npmjs.org`.
- `every key is picked exactly once` — the picked files cover `SFX_KEYS`, `MUSIC_KEYS`, `PARTICLE_KEYS`, `ICON_KEYS` and both fonts, no key twice.

`glyphs.test.ts`:
- `includes the 2350 KS X 1001 syllables, printable ASCII and the listed punctuation` — counts and spot checks (`가`, `힝`, `~`, `→`).
- `includes every character of DB names and texts` — for every `DB.cards()` and `DB.heroes()` entry.

`output.test.ts` (reads the committed `assets/free/`):
- `manifest lists every key and each file exists`.
- `every asset file has one credits entry and every credits entry a file`.
- `sfx and music are MP3, particles and icons PNG, fonts WOFF2`.
- `budgets`: fonts total ≤ 1.2 MB, sfx total ≤ 1.5 MB, each music file ≤ 4 MB, particles total ≤ 0.5 MB, icons total ≤ 0.3 MB.
- `fonts cover the glyph set` — fontkit opens each WOFF2; every character of `glyphSet('')` has a glyph.
- `icons are white silhouettes on transparency` — every opaque pixel has r, g, b ≥ 240 (sharp raw read), so the client tints them.

- [ ] **Step 2: Run them to see them fail** — `pnpm vitest run tools/assets` → FAIL (modules missing).

- [ ] **Step 3: Implement `keys.ts`, `glyphs.ts`, `sources.ts`, `fetch.ts`**

`fetchSources(cacheDir: string): Promise<void>` downloads each source once into `.asset-cache/<id>/`, verifies sha256, extracts zips (`unzip` or a small zip reader), and skips sources already verified. Pick sound files by name, duration and loudness (`ffmpeg -af volumedetect`), and particles and icons by looking at a contact sheet; record each pick in `sources.ts` with the role it fills.

- [ ] **Step 4: Implement `process.ts` and `cli.ts`**

`buildFreeAssets(cacheDir: string, outDir: string): Promise<void>`:
- fonts: `subset-font` to WOFF2 with `glyphSet(readFileSync('apps/client/src/strings.ts') if it exists)`; Hahmlet weight 700 → `fonts/title.woff2`, Pretendard weight 600 → `fonts/body.woff2`.
- sfx: `ffmpeg` → mono 44.1 kHz MP3 96 kbps, leading/trailing silence trimmed, loudness normalised to −16 LUFS (`loudnorm`), at most 2.5 s.
- music: stereo MP3 128 kbps, −20 LUFS, a seamless loop point is not required (crossfade in the client).
- particles: PNG, longest side ≤ 128 px.
- icons: SVG → 128×128 PNG, white fill on transparency.
- writes `manifest.json` and `credits.json` (sorted by file).

CLI: `pnpm assets fetch` and `pnpm assets build` print one Korean summary line each (`받음 N / 건너뜀 M`, `파일 N개, 총 X MB`).

- [ ] **Step 5: Run fetch and build, then the tests** — `pnpm assets fetch && pnpm assets build && pnpm vitest run tools/assets` → PASS. Put a contact sheet of particles and icons (sharp composite, not committed) at `.asset-cache/contact.png` and name it in the report for the controller's eye check.

- [ ] **Step 6: Commit** — `git add tools/assets assets/free package.json .gitignore pnpm-lock.yaml` and commit `feat(assets): fetch and process free fonts, sounds, music, particles and icons`.

---

### Task 2: Client shell and match controller

**Files:**
- Create: `apps/client/{package.json,index.html,vite.config.ts,tsconfig.json}`, `apps/client/src/{main.ts,strings.ts}`, `apps/client/src/assets/load.ts` (`loadAssets`), `apps/client/src/match/{controller,ai.worker,local-ai,storage}.ts`, `apps/client/test/{controller,storage}.test.ts`
- Modify: `pnpm-workspace.yaml`, `vitest.config.ts`, root `package.json`, `.gitignore`

**Interfaces:**
- Consumes: `createGame`, `applyAction`, `legalActions`, `viewFor`, `IllegalAction`, `stateHash`, types `Action`, `GameEvent`, `PlayerView`, `PlayerId` from `@big-tavern/engine`; `DB`, `STARTER_DECKS`, `HEROES` from `@big-tavern/cards`; `chooseAction`, `AiLevel` from `@big-tavern/ai`. Legal `play` actions carry no `pos` (the right end); the client adds `pos` 0..board length.
- Produces:
  ```ts
  interface MatchSetup { seed: number; human: PlayerId; decks: [string[], string[]]; heroes: [string, string]; aiLevel: AiLevel; first?: PlayerId }
  interface MatchUpdate { view: PlayerView; events: GameEvent[]; legal: Action[] }   // legal: the person's, [] when not their move
  interface AiPort { choose(view: PlayerView, level: AiLevel, seed: number): Promise<Action> }
  interface Clock { now(): number; setTimeout(fn: () => void, ms: number): number; clearTimeout(id: number): void }
  class MatchController {
    constructor(setup: MatchSetup, ai: AiPort, clock: Clock, log?: Action[]);   // log: replay after reload
    start(): MatchUpdate;
    submit(action: Action): MatchUpdate | { error: string };
    onUpdate(cb: (u: MatchUpdate) => void): () => void;   // AI moves and timer expiry
    readyForNext(): void;      // the screen finished animating the last update
    pause(): void; resume(): void;   // page hidden / shown
    timeLeft(): number;        // ms left in the person's turn
    actions(): Action[];       // the log, for sessionStorage
    dispose(): void;
  }
  const TURN_MS = 75_000; const AI_TIMEOUT_MS = 10_000;
  function safeStorage(kind: 'local' | 'session'): { get(k: string): string | null; set(k: string, v: string): void };
  ```
  ```ts
  interface Assets {
    game: Manifest; free: FreeManifest;            // both types restated in the client (no dependency on tools/art or tools/assets)
    frame(id: string): Texture | null; piece(id: string): Texture | null;   // piece: manifest.pieces, then manifest.images (card-back, board)
    art(cardId: string): Promise<Texture | null>;  // loaded on first use
    icon(key: string): Texture; particle(key: string): Texture;
    missing: Set<string>;                          // ids asked for but not in the manifest
  }
  function loadAssets(base: string): Promise<Assets>;   // a missing assets/game/manifest.json reads as empty
  ```

- [ ] **Step 1: Write the failing tests** (`controller.test.ts`, fake clock, `localAi` = `chooseAction` in the same thread)
- `plays 50 seeded matches to the end` — the person's side picks a seeded random legal action, calls `readyForNext` after each update; every match reaches `phase: 'over'`, no throw.
- `an illegal action answers an error and changes nothing` — `stateHash` before = after.
- `legal is empty unless it is the person's move`.
- `the person's turn ends by itself after 75 seconds` — advance the fake clock 75 000 ms after the turn's update is acknowledged → an update whose events contain the person's `turnEnd`.
- `the timer does not run while paused`.
- `the AI waits for readyForNext before its next action`.
- `a throwing AI ends its turn instead of stalling`, `an AI slower than 10 seconds ends its turn`, `an AI failing in the mulligan keeps its hand`.
- `replaying the action log gives the same view` — `new MatchController(setup, ai, clock, log)` → same `stateHash`.
`storage.test.ts`: `works when storage throws` (stub that throws on access).

- [ ] **Step 2: Run them to see them fail** — `pnpm vitest run apps/client` → FAIL.
- [ ] **Step 3: Implement** the controller (engine in the calling thread; AI through `AiPort`; AI seed per decision = `(setup.seed ^ (actionIndex * 0x9E3779B1)) >>> 0`), `ai.worker.ts` (posts `{ view, level, seed }`, answers the action), `local-ai.ts`, `storage.ts`, `load.ts`, `strings.ts` (start with the keys this task needs), and a `main.ts` that creates the Pixi `Application` (`preference: 'webgl'`, `resolution: Math.min(devicePixelRatio, 2)`, `autoDensity`, `resizeTo: window`, background black), waits for both fonts with `document.fonts.load`, and calls `loadAssets`. Vite: `base: './'`, the build copies `assets/game/` and `assets/free/` to `dist/game/` and `dist/free/` and dev serves them at the same paths.
- [ ] **Step 4: Run tests, typecheck and a build** — `pnpm vitest run apps/client && pnpm typecheck && pnpm client build` → PASS; `apps/client/dist/index.html` references only relative paths.
- [ ] **Step 5: Commit** `feat(client): app shell and match controller with the AI in a worker`.

---

### Task 3: Card renderer

**Files:**
- Create: `apps/client/src/card/{layout,face,grades}.ts`, `apps/client/src/dev/card-sheet.ts`, `apps/client/scripts/shots.ts`, `apps/client/test/card-layout.test.ts`

**Interfaces:**
- Consumes: `Manifest` from intake (`tools/art/src/intake/build.ts`):
  ```ts
  interface Manifest {
    cards: Record<string, { file: string }>;                                        // cards/<id>.webp, 720×480 (3:2, uncropped) or 512×512 (heroes, abilities)
    frames: Record<string, { file: string; width: number; height: number; windows: Rect[] }>;  // frame-minion|spell|trap|equipment, hero-frame
    pieces: Record<string, { file: string; width: number; height: number }>;      // gem-*, mark-*, button-*, coin, coin-spent, borrow-tally, hourglass, armor
    images: Record<string, { file: string; width: number; height: number }>;      // card-back, board (whole images)
  }
  interface Rect { x: number; y: number; w: number; h: number }
  ```
  Frame shapes (from `art-prompts/01-frames.md`): minion — name banner on top with a round cost socket top-left, art window over about the upper 55 %, type-line banner under it, pale text panel over about the lower 30 %, round attack socket bottom-left, shield-shaped health socket bottom-right; spell — pointed-arch window, no stat sockets, a ribbon across the bottom; trap — jagged outline, clipped-corner window, no stat sockets; equipment — as minion with cog-toothed round sockets.
- Produces:
  ```ts
  type Slot = 'art' | 'name' | 'cost' | 'typeLine' | 'text' | 'atk' | 'hp' | 'gem' | 'mark';
  type FrameLayout = Partial<Record<Slot, Rect>>;            // fractions 0..1 of the frame image
  const DEFAULT_LAYOUTS: Record<CardType, FrameLayout>;       // first values from the shapes above
  function layoutFor(type: CardType, game: Manifest, calibrated?: Record<CardType, FrameLayout>): FrameLayout;  // art = the frame's largest window when present
  function fitText(text: string, box: { w: number; h: number }, measure: (s: string, size: number) => number, sizes: { min: number; max: number; lineHeight: number }): { size: number; lines: string[] } | null;
  function centreIn(box: Rect, textW: number, textH: number): { x: number; y: number };
  const FACTION_GRADES: Record<FactionId | 'neutral', number[] | null>;   // 5×4 colour matrices; null = none
  class CardFace extends Container {
    constructor(def: CardDef, assets: Assets, size: { w: number; h: number });
    setStats(s: { atk?: number; hp?: number; maxHp?: number; cost?: number }): void;  // green above base, red below base or damaged
  }
  ```
  Korean line breaking in `fitText`: break at spaces (keep words whole), break inside a word only when the word alone is wider than the box. `calibrated` comes from `assets/game/frame-layout.json` (written in Task 9; absent until then).

- [ ] **Step 1: Write the failing tests** (`card-layout.test.ts`, `measure` = 1 unit per Hangul syllable and 0.55 per ASCII character times size)
- `default layouts stay inside the frame and art does not overlap text` for all four types.
- `minion and equipment have atk and hp slots; spell and trap have none`.
- `the art slot follows the frame's largest window when the manifest has the frame`.
- `fitText keeps words whole` and `breaks a word only when it alone is too wide`.
- `every card text in DB fits its type's text box at zoom size (300×450) at size ≥ 13`.
- `fitText returns null when even the minimum size overflows`.
- `centreIn centres` (exact numbers).
- `every faction in DB has a grade entry`.
- `a card renders with an empty manifest` — `CardFace` constructed under Pixi's DOM-free test adapter or, if Pixi cannot run in node, the same check moves to the shots script below (say which in the report).

- [ ] **Step 2: Run them to see them fail.**
- [ ] **Step 3: Implement** `layout.ts`, `grades.ts` (first values: machine warm brass, tavern warm amber, neutral `null`; Task 9 tunes them on screen), `face.ts` (frame sprite graded by faction; art sprite (the whole 3:2 image) cover-fit and masked to the measured art window; name, type line (종족/종류, e.g. `하수인 · 기계`) and text in the asset fonts sized by `fitText`; cost, atk and hp numbers in Hahmlet with a dark stroke, centred with `centreIn`; rarity gem on the type line; theme mark at the type line's right end; keywords shown in the text only). Static parts are rendered once to a texture per card and size; numbers stay live.
- [ ] **Step 4: Card sheet and shots** — dev route `#card-sheet` shows every card in `DB` at board size, hand size and zoom size; `pnpm client shots cards` (Playwright, deviceScaleFactor 1) writes `apps/client/shots/cards-1280.png` and `cards-844.png`. Run it and name the files in the report.
- [ ] **Step 5: Run tests and typecheck; commit** `feat(client): card renderer with measured frame slots and fitted text`.

---

### Task 4: Battle scene layout and static rendering

**Files:**
- Create: `apps/client/src/battle/{layout,scene}.ts`, `apps/client/src/dev/fixtures.ts`, `apps/client/test/battle-layout.test.ts`
- Modify: `apps/client/scripts/shots.ts` (`pnpm client shots battle`)

**Interfaces:**
- Consumes: `CardFace`, `layoutFor` (Task 3); the engine's limits, restated as client constants because the engine package exports only `.` and `./testing`: board 7, hand 10, traps 3, coins 10.
- Produces:
  ```ts
  type Zone = 'oppHand' | 'oppHero' | 'oppAbility' | 'oppCoins' | 'oppDeck' | 'oppTraps' | 'oppBoard'
            | 'myBoard' | 'myHero' | 'myAbility' | 'myCoins' | 'myDeck' | 'myTraps' | 'myHand' | 'endTurn' | 'timer';
  interface BattleLayout { w: number; h: number; zones: Record<Zone, Rect>; boardCard: { w: number; h: number }; handCard: { w: number; h: number } }
  function layoutBattle(w: number, h: number): BattleLayout;
  function boardSlots(n: number, row: Rect, card: { w: number; h: number }): Rect[];   // centred row
  function handFan(n: number, zone: Rect, card: { w: number; h: number }): { x: number; y: number; angle: number }[];
  function insertIndex(x: number, n: number, row: Rect, card: { w: number; h: number }): number;  // 0..n
  class BattleScene extends Container { constructor(assets: Assets, layout: BattleLayout); render(view: PlayerView): void; resize(layout: BattleLayout): void; spriteOf(entity: EntityId): Container | undefined }
  function fixtureViews(): Record<string, PlayerView>;   // 'early', 'mid', 'full', 'mulligan', 'over'
  ```
  Cards on the board are whole cards (spec 10.2), at 2:3.

- [ ] **Step 1: Write the failing tests** (`battle-layout.test.ts`, for 1280×720 and 844×390)
- `every zone lies inside the screen`; `no two zones overlap` except `myHand` with `myBoard` (raised hand cards may cover the board edge).
- `a board row holds 7 cards with gaps of at least 4 px`.
- `board cards are at least 180 px tall at 1280×720 and at least 96 px tall at 844×390`.
- `the hand fan of 10 cards stays inside the screen width`.
- `insertIndex` returns 0 left of the first card, `n` right of the last, and the gap index between cards.
- `fixture 'full' has 7 minions a side, 10 cards in the person's hand, 3 traps a side, 10 coins, debt 2, armor 5, and at least one minion each with guard, shield, stealth, frozen, windup, heat and a part`.

- [ ] **Step 2: Run them to see them fail.**
- [ ] **Step 3: Implement** `layout.ts`, `fixtures.ts` (seeded games driven to a turn, plus a hand-built `full` state run through `viewFor`) and `scene.ts`: `board` piece cover-fit as the background; heroes as the hero art inside `hero-frame` (masked to its window) with hp in the health socket and `armor` piece + number when armor > 0; coins as up to 10 `coin`/`coin-spent` pieces with `n/m` text, debt as `borrow-tally` + number; deck as `card-back` + count; traps as small `card-back`s; minions as `CardFace` with keyword and status icons (tinted icons from `assets/free/icons`: guard, shield, stealth as a translucent tint, frozen, windup + count, heat + `n/max`, part + count); the person's hand face up in a fan, the opponent's as `card-back`s; `button-end-turn` with `S.endTurn` / `S.enemyTurn`; the hero ability as `button-ability` with the hero's ability art in its centre and its cost; `hourglass` + seconds (tinted red under 15 s). Dev routes `#fixture-early` … `#fixture-over`.
- [ ] **Step 4: Shots** — `pnpm client shots battle` writes `battle-<fixture>-1280.png` and `-844.png` for every fixture; also with an empty manifest (`battle-full-empty-*.png`). Name them in the report.
- [ ] **Step 5: Run tests and typecheck; commit** `feat(client): battle layout and scene for both screen sizes`.

---

### Task 5: Interaction — play, attack, target, zoom, mulligan

**Files:**
- Create: `apps/client/src/battle/{input,interact}.ts`, `apps/client/test/input.test.ts`, `apps/client/scripts/e2e.ts`

**Interfaces:**
- Consumes: `MatchController` (Task 2), `BattleScene.spriteOf`, `insertIndex` (Task 4), `scenario` helpers from `@big-tavern/engine/testing` for tests.
- Produces:
  ```ts
  function playChoices(legal: Action[], card: EntityId): { needsTarget: boolean; targets: EntityId[] } | null;   // null: not playable
  function attackTargets(legal: Action[], attacker: EntityId): EntityId[];
  function abilityChoice(legal: Action[]): { needsTarget: boolean; targets: EntityId[] } | null;
  function canBorrow(legal: Action[]): boolean;
  function playAction(p: PlayerId, card: EntityId, pos: number, target?: EntityId): Action;
  function pressTracker(longMs: number): { down(t: number, x: number, y: number): void; move(x: number, y: number): void; up(t: number): 'tap' | 'long' | 'drag' | null; poll(t: number): 'long' | null };
  const LONG_PRESS_MS = 450; const DRAG_PX = 8;
  ```

Behaviour (decided): drag a hand card onto the board to play it at the drop position (spells and traps anywhere on the board area); a card that needs a target starts the targeting arrow after the drop; drag from a ready minion to an enemy to attack; click-to-select then click-to-target works the same on PC. Long press (phone) or hover for 450 ms (PC) opens the zoom: the card at 300×450 on a flat panel with each keyword's Korean explanation from `strings.ts`. Playable cards, ready attackers and valid targets glow (glow filter on the asset sprite). The targeting arrow is a row of `dot` particles along a curve with the `arrow-head` icon at the end, tinted. The mulligan is an overlay: the opening hand at zoom size, tap marks a card to replace (`replace` icon, darker tint), `S.confirm` on a `button-menu` piece. Borrowing is a tap on the `borrow-tally` next to the coins when `canBorrow`. Input is off while an update animates or when `legal` is empty; a `{ error }` from `submit` re-renders the current view and shows `S.cannotNow` for 1.5 s on a flat panel.

- [ ] **Step 1: Write the failing tests** (`input.test.ts`, real engine states from `scenario`)
- `a targeted spell lists exactly the targets legalActions allows`.
- `a minion without a battlecry target needs no target`; `an unplayable card returns null`.
- `guard limits attack targets` and `a minion that attacked has no targets`.
- `playAction adds pos` and the engine accepts it at 0 and at the right end.
- `pressTracker`: tap under 450 ms without moving; long at 450 ms; drag after moving 8 px; no long press once dragging.
- [ ] **Step 2: Run them to see them fail.**
- [ ] **Step 3: Implement** `input.ts` and `interact.ts`.
- [ ] **Step 4: E2E** — `pnpm client e2e` (Playwright, `vite preview`, 1280×720 then 844×390 touch): starts a match against easy AI with seed 7, finishes the mulligan, drags the first playable card to the board, attacks if a ready attacker exists, ends the turn, waits for the AI's turn to finish; fails on any console error or page error. Run it.
- [ ] **Step 5: Run tests and typecheck; commit** `feat(client): play, attack, targeting, zoom and mulligan`.

---

### Task 6: Animation, effects and sound

**Files:**
- Create: `apps/client/src/battle/{timeline,animator,particles}.ts`, `apps/client/src/audio.ts`, `apps/client/test/{timeline,audio}.test.ts`

**Interfaces:**
- Consumes: `GameEvent` (every kind listed in `packages/engine/src/types.ts`), the sound, music and particle keys of Task 1 (restated in the client as `SfxKey`, `MusicKey`, `ParticleKey` unions; a test checks they equal the keys in `assets/free/manifest.json`), `BattleScene.spriteOf`.
- Produces:
  ```ts
  interface AnimStep { kind: GameEvent['e'] | 'banner'; target?: EntityId; ms: number; sfx?: SfxKey; particles?: ParticleKey; shake?: boolean }
  interface StepContext { human: PlayerId; viewBefore: PlayerView; speed: keyof typeof SPEED }
  function stepsFor(ev: GameEvent, ctx: StepContext): AnimStep[];
  function planUpdate(events: GameEvent[], ctx: StepContext): AnimStep[][];   // steps inside a group run together; groups run in order
  const SPEED = { normal: 1, fast: 0.6, reduced: 0.3 } as const;
  class Animator { play(update: MatchUpdate): Promise<void>; skip(): void }   // then calls controller.readyForNext()
  interface SoundBoard { unlock(): void; play(key: SfxKey): void; music(key: MusicKey | null): void; setVolumes(v: { sfx: number; music: number }): void }
  function createSoundBoard(assets: Assets): SoundBoard;
  ```
- Durations at speed `normal` (ms; first values, may be tuned in the screenshot loop): draw 350, play 450, summon 350, attack 550, damage 400, heal 400, buff 350, shieldPop 350, freeze 400, death 600, trapSet 400, trapSprung 800, windTick 250, wake 450, heat 250, explode 700, attach 450, complete 700, coins 200, burn 500, fatigue 500, summonFailed 300, gain 350, turnStart banner 900 (`S.yourTurn` / `S.enemyTurn`), turnEnd 0, loopGuard 0, gameOver 1500. Damage events that share a source and arrive together play in one group (area damage). Heavy hit = damage ≥ 5 or explode → `shake` (never at `reduced`).

- [ ] **Step 1: Write the failing tests**
- `timeline.test.ts`: `every GameEvent kind has steps` (exhaustive list typed with `satisfies Record<GameEvent['e'], …>`); `the client's SfxKey, MusicKey and ParticleKey unions equal the keys in assets/free/manifest.json`; `area damage plays as one group`; `reduced speed has no shake and scales durations by 0.3`; `over 20 seeded normal-vs-normal matches, the 95th percentile of one AI action's planned time is at most 2500 ms at normal speed`.
- `audio.test.ts`: `play before unlock does nothing and does not throw`; `a sound that fails to decode stays silent` (stub `AudioContext`).
- [ ] **Step 2: Run them to see them fail.**
- [ ] **Step 3: Implement** `timeline.ts`, `particles.ts` (a small emitter on a `ParticleContainer`: sparks on hits, smoke on death, `star` tinted green on heal, `star`/`flare` tinted pale cyan on freeze, flame + smoke + debris on explode, `glow` on buffs, `ring` on shield pop), `animator.ts` (moves `CardFace`s between zones, lunges, damage numbers in Hahmlet with stroke, a tap during an AI update skips to the end of the current group), `audio.ts` (Web Audio, unlocked on the first `pointerdown`; music crossfades 1 s; volumes from options).
- [ ] **Step 4: Watch it** — run `pnpm client e2e` again, then `pnpm client shots anim`, which captures 6 frames across one attack and one death at 1280×720. Name them in the report.
- [ ] **Step 5: Run tests and typecheck; commit** `feat(client): animations, particles and sound from the event log`.

---

### Task 7: Menus, options and the match flow

**Files:**
- Create: `apps/client/src/ui/{router,title,setup,match-menu,result,options,credits}.ts`, `apps/client/src/ui/ui.css`, `apps/client/test/{router,strings}.test.ts`
- Modify: `apps/client/src/strings.ts`, `apps/client/src/main.ts`; re-run `pnpm assets build` so the fonts cover the new strings

**Interfaces:**
- Consumes: `MatchController`, `Animator`, `SoundBoard`, `safeStorage`, `STARTER_DECKS`, `HEROES`, `credits.json`.
- Produces: routes `#title`, `#setup`, `#match`, `#options`, `#credits` (dev builds also `#card-sheet`, `#fixture-*`, `#frame-calibrate`; the production build does not register them). `function route(hash: string): Route` (unknown → `title`).

Screens (decided): **title** — `BIG TAVERN` in Hahmlet over the `board` image (darkened), buttons `AI 대전`, `설정`, `만든 사람들` on `button-menu` pieces. **setup** — my deck (톱니 공방 / 선술집 단골, each with its hero portrait in `hero-frame`), opponent (무작위 / one of the two), difficulty (쉬움 / 보통), `시작`. **match** — the battle; a small menu (`options` icon) with `계속`, `설정`, `항복`. **result** — 승리 / 패배 / 무승부 with turn count, `다시 하기` (same setup, new seed), `처음으로`. **options** — 효과음 and 음악 volume sliders, 애니메이션 속도 (보통 / 빠름), 움직임 줄이기, saved with `safeStorage('local')`. **credits** — every `credits.json` entry (title, author, licence, source as plain text and a link), plus one line that card and UI art was generated by the owner. A match in progress is kept in `safeStorage('session')` (setup + action log) and resumes after a reload. The page title and `<meta name="claude:search">` follow the pages guide.

- [ ] **Step 1: Write the failing tests**
- `router.test.ts`: `known hashes route to their screen`, `unknown and reserved names go to title`, `dev routes are absent when dev is false`.
- `strings.test.ts`: `every string is non-empty Korean or a number format`; `every character in strings.ts has a glyph in both fonts` (fontkit on `assets/free/fonts/*.woff2`).
- [ ] **Step 2: Run them to see them fail.**
- [ ] **Step 3: Implement** the screens (flat panels and `button-menu` pieces only; slider thumb and track are flat panels), the flow from title to result and back, resume after reload, and `visibilitychange` → `controller.pause()/resume()`.
- [ ] **Step 4: Shots** — `pnpm client shots menus` for every screen at both sizes; name them in the report.
- [ ] **Step 5: Run tests and typecheck; commit** `feat(client): title, setup, options, credits and result screens`.

---

### Task 8: Build budget and QA run

**Files:**
- Create: `apps/client/scripts/{check-dist,qa}.ts`
- Modify: `apps/client/package.json` scripts `build` (then `check-dist`), `qa`

**Interfaces:**
- Consumes: everything above; a QA hook `window.__bt` present only when built with `VITE_QA=1`: `{ startMatch(setup), autoplay(level), state(): { phase, turn }, speed(x) }`.
- Produces: `pnpm client build` fails when a budget fails; `pnpm client qa` writes `apps/client/shots/qa-*.png` and `apps/client/shots/qa-report.json` (`{ viewport, matches, consoleErrors, pageErrors, offOriginRequests, fps: { avg, p5 }, frameJsMs: { p95 } }[]`).

- [ ] **Step 1: `check-dist.ts`** — fails unless: at most 256 files; every reference in HTML/CSS/JS is relative (no `http:`/`https:` URL that the page would request; licence comments allowed); images only PNG/WebP, audio only MP3, fonts only WOFF2; the title screen's first load (index.html, entry JS and CSS, fonts, the pieces and the board image the title uses) ≤ 5 MB; card images are not in the entry chunk.
- [ ] **Step 2: `qa.ts`** — `vite preview` of a `VITE_QA=1` build; for 1280×720 and 844×390 (touch): with `localStorage` and `sessionStorage` throwing (init script), play 3 matches to the end with both sides on the easy AI through `__bt.autoplay` at speed ×3, resize once mid-match to the other size and back, take a screenshot of title, setup, a mid-match turn, the zoom, the mulligan and the result; record console errors, page errors and requests to any other origin; measure fps over 20 s of animation and JS time per frame (`performance` marks around the ticker), once more with CPU throttled 4× (CDP `Emulation.setCPUThrottlingRate`). Gate: zero console errors, zero page errors, zero off-origin requests, every match ends, `frameJsMs.p95 ≤ 12` at 4× throttle. fps is reported, not gated (headless Chromium renders WebGL in software).
- [ ] **Step 3: Run** `pnpm client build && pnpm client qa` → PASS; put the report numbers in the task report.
- [ ] **Step 4: Commit** `test(client): build budget and QA run in both screen sizes`.

---

### Task 9: Stage-0 sample with the owner's frames (runs when they are uploaded)

Starts only when `pnpm art check` shows the 11 images of `01-frames.md` assigned and `pnpm art build` has put `frame-*`, `hero-frame`, `card-back`, `board` and the sheet pieces into `assets/game/manifest.json`. Until then the plan is complete without it.

**Files:**
- Create: `assets/game/frame-layout.json` (`Record<CardType, FrameLayout>`), `apps/client/src/dev/frame-calibrate.ts`, `apps/client/test/frame-layout.test.ts`
- Modify: `apps/client/src/card/grades.ts`, `apps/client/package.json` (dev dependency `sharp`, for the alpha read in the test)

- [ ] **Step 1: Calibrate** — `#frame-calibrate` shows each frame at 600 px tall with every slot of its layout outlined (dev-only `Graphics`) and its numbers; adjust `frame-layout.json` until the cost, attack and health numbers sit in the middle of their sockets and the name, type line and text sit inside their bands, checked on screenshots at deviceScaleFactor 2. Add a test: `calibrated layouts stay inside the frame, art does not overlap text, and every number slot lies inside the frame's opaque area` (alpha read of the keyed frame PNG at the slot centre).
- [ ] **Step 2: Grade** — set `FACTION_GRADES` for machine (brass and forge light) and tavern (warm amber), looking at the card sheet; neutral stays ungraded.
- [ ] **Step 3: Sample** — `pnpm client shots sample` writes, at deviceScaleFactor 2: `stage0-card.png` (one machine and one tavern card at zoom size, with art if uploaded, else the empty window) and `stage0-battle-1280.png`, `stage0-battle-844.png` (fixture `mid`).
- [ ] **Step 4: Run all tests, typecheck, build and QA; commit** `feat(client): calibrate frame slots and theme grades on the owner's frames`.

The controller sends the three sample images to the owner for confirmation (spec 12 stage 0 ③) and, after stage-1 art arrives, publishes `apps/client/dist` as a private artifact (spec 12 stage 1).
