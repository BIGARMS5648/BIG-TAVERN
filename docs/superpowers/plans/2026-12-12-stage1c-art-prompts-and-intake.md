# Stage 1C: Art Prompts and Art Intake Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Generate the ChatGPT prompt files the owner uses to make every stage-1 image (card frames, board, UI pieces, the 60 stage-1 cards, two tokens, two heroes) in the chosen inked cel-shaded style, and turn the PNGs the owner uploads to the `art-inbox` branch into checked, cropped, game-ready images.

**Architecture:** A new workspace package `tools/art` (`@big-tavern/art`). Prompt text is assembled from data — one style template, per-theme palette guides, a world block, a rules block and one `ArtBrief` per image — and rendered into Korean-instructed Markdown files under `art-prompts/`. An intake CLI extracts `origin/art-inbox` into a git-ignored folder, checks names, sizes and duplicates, and writes WebP outputs plus a manifest to `assets/game/`, which the battle-client plan consumes. Frames and UI sheets arrive with flat magenta (#FF00FF) areas that intake keys out to transparency and measures.

**Tech Stack:** Node 22, pnpm 10 workspaces, TypeScript 7.0.2 (strict), Vitest 5.1.2, tsx 4.23.15, sharp (latest 0.x from npm; prebuilt Linux binaries come from the npm registry).

**Spec:** `docs/superpowers/specs/2026-12-11-big-tavern-design.md` (section 10 in full; section 12 stages 0 and 1; section 13 risks on output volume, style drift and frame precision).

**Out of scope here:** the battle client and the card renderer (next plan), the assembled stage-0 sample screenshot (next plan), free sound/particle/font/icon assets (next plan), cards of the other four theme groups (stage 2).

## Global Constraints

- Every prompt block is English; every instruction, heading and label around it is Korean.
- Style template (exact, from `art-prompts/00-style-test.md` style C, chosen by the owner 2026-12-12), with `{rim}` = the palette's `warm` or `cold` and `{focus}` = `subject` for character shots or `focal object` for object and scene shots:
  `Premium cel-shaded fantasy illustration in a mature graphic-novel look. Confident dark ink outlines of varying weight. Two-to-three-step toon shading with soft ramps between the steps. Flat graphic colour areas with a few painted texture accents. A {rim} rim light separates the {focus} from a darker, simplified background. Heavy, solid forms. Not cute, not chibi, not anime.`
- World block (exact): `An original fantasy world of crossroads taverns, guilds and steam-and-clockwork workshops. Late-medieval fantasy with early steam technology. No modern objects.`
- Card-art rules block (exact): `No text, letters, numbers, logos, watermark or signature. No border, frame, card layout, comic panels, speech bubbles or user interface. Hands, faces and equipment anatomically and structurally correct. Avoid cluttered, meaningless ornament.`
- Aspect lines (exact first line of each prompt): `Create an image in landscape 3:2 aspect ratio.` / `Create an image in portrait 2:3 aspect ratio.` / `Create an image in square 1:1 aspect ratio.`
- Card art: landscape 3:2, one focal subject inside the middle 70% of the image. Hero portraits and hero-ability art: square 1:1. Frames and card back: portrait 2:3. Board: landscape 3:2. UI sheets: square 1:1 or landscape 3:2.
- Key colour: flat pure magenta `#FF00FF` for art windows, portrait windows and sheet backgrounds.
- No names of existing games, studios, artists or characters anywhere in a prompt (the banned list in Task 1 is enforced by a test).
- Gearworks (톱니 공방) must read as tinkerers operating machines, not bare machines: at least half of the machine-tribe minion briefs show a tinker (any species: human, dwarf, gnome, goblin) driving, riding, winding or repairing the machine; tinker minions show the person.
- Tone of all subjects: weighty and characterful; never cute, slapstick or gory.
- File names the owner uploads: the image id + `.png` (card id, hero id, or the fixed UI ids of Task 3). Upload folders on branch `art-inbox`: `01-frames/` and `02-stage1/`. Upload link format: `https://github.com/bigarms5648/big-tavern/upload/art-inbox/<folder>`.
- Intake never draws: it only extracts, crops, resizes, re-encodes, keys out magenta, splits sheets along keyed gaps, and colour-grades.
- Every commit message ends with:
  ```
  Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
  Claude-Session: https://claude.ai/code/session_01JKP9zL8z2oczpn3yDgzWXi
  ```

## Review Focus

1. **An upload keeps ChatGPT's own file name** (e.g. `ChatGPT Image 2026년 12월 12일 오후 03_12_45.png`): the check lists it as unmatched and keeps going; it never guesses a card for it. Test in Task 6.
2. **A wrong-shaped or wrong-format upload** (a square card image, a JPEG or WebP): the check reports the aspect mismatch; any format sharp can read is accepted. Test in Task 6.
3. **The same picture uploaded under two names**: the check reports both names as a duplicate pair. Test in Task 6.
4. **Magenta that is not exactly #FF00FF** (ChatGPT adds noise and soft edges): keying uses a tolerance and a soft edge, and a frame whose window cannot be found is reported, not output. Test in Task 7.
5. **A Korean card name or a stray word that invites lettering leaking into a prompt**: no Hangul and no quoted words inside any prompt block. Test in Task 2.

---

## File Structure

```
tools/art/
  package.json               @big-tavern/art; deps: @big-tavern/cards, @big-tavern/engine, sharp
  src/types.ts               ArtBrief, Shot, Aspect, Palette, ExpectedImage
  src/blocks.ts              STYLE template, WORLD, CARD_RULES, UI_RULES, PALETTES, BANNED_WORDS
  src/prompt.ts              buildPrompt(brief)
  src/render.ts              renderPromptFile(file)
  src/stages.ts              PROMPT_FILES: the two files, their briefs and upload folders
  src/briefs/ui.ts           UI_BRIEFS (frames, card back, board, hero frame, sheets)
  src/briefs/machine.ts      MACHINE_BRIEFS (30 cards + tok-cog + hero-machine + its ability)
  src/briefs/tavern.ts       TAVERN_BRIEFS (30 cards + tok-welcome + hero-tavern + its ability)
  src/intake/pull.ts         pullInbox(repoRoot)
  src/intake/check.ts        checkFolder(dir, expected)
  src/intake/key.ts          keyMagenta(input), findWindows(alpha)
  src/intake/build.ts        buildCards, buildFrames, splitSheet
  src/cli.ts                 pnpm art prompts | pull | check <folder> | build <folder>
  test/*.test.ts
art-prompts/01-frames.md     generated, committed
art-prompts/02-stage1.md     generated, committed
assets/game/                 intake output (committed): cards/*.webp, ui/*.webp|png, manifest.json
.art-inbox/                  git-ignored extraction of origin/art-inbox
```

Root changes: `package.json` script `"art": "tsx tools/art/src/cli.ts"`; `.gitignore` adds `.art-inbox/`.

---

### Task 1: Prompt model and `buildPrompt`

**Files:**
- Create: `tools/art/package.json`, `src/types.ts`, `src/blocks.ts`, `src/prompt.ts`
- Modify: root `package.json` (script `art`), `.gitignore` (`.art-inbox/`)
- Test: `tools/art/test/prompt.test.ts`

**Interfaces:**
- Produces:
  ```ts
  type Aspect = '3:2' | '2:3' | '1:1';
  type Shot = 'bust' | 'waist' | 'knee' | 'full' | 'object' | 'scene';
  type PaletteId = 'machine' | 'tavern' | 'undead' | 'beast' | 'arcane' | 'rogue' | 'neutral';
  interface Palette { rim: 'warm' | 'cold'; text: string }
  type ArtBrief =
    | { kind: 'art'; id: string; label: string; palette: PaletteId; aspect: Aspect; shot: Shot;
        subject: string; background: string; focus?: string }      // focus required for object/scene
    | { kind: 'ui'; id: string; label: string; aspect: Aspect; asset: string; materials: string; extraRules?: string };
  interface ExpectedImage { id: string; aspect: Aspect }
  const PALETTES: Record<PaletteId, Palette>;
  const BANNED_WORDS: string[];   // lower-case
  function buildPrompt(brief: ArtBrief): string;
  ```
  `label` is the Korean heading shown above the prompt (card name, or a UI piece name). `id` is the upload file name without `.png`.
- Prompt layout, sections separated by one blank line:
  - art: aspect line; `STYLE: ` + style template; `SUBJECT: ` + (`No characters. ` when shot is object or scene) + subject + ` Background: ` + background (ensure one final full stop); `PALETTE: ` + palette text; `WORLD: ` + world block; `COMPOSITION: ` + composition by shot; `RULES: ` + card rules.
  - ui: aspect line; `STYLE: ` + style template (`warm`, `focal object`); `ASSET: ` + asset; `MATERIALS: ` + materials; `RULES: ` + UI rules + (` ` + extraRules).
- Composition by shot (exact). Prefix for bust/waist/knee/full: `One clear focal subject, centred, fully inside the middle 70% of the image, with background visible on every side. `; then bust `Head-and-shoulders shot.`, waist `Waist-up medium shot from a slightly low angle to give a sense of weight.`, knee `Knee-up medium shot from a slightly low angle to give a sense of weight.`, full `Full-body shot with the feet visible, from a slightly low angle.`; object and scene: `One clear focal point ({focus}), centred, fully inside the middle 70% of the image, with background visible on every side.`; every composition ends with ` The illustration fills the whole image edge to edge.`
- UI rules (exact): `No text, letters, numbers, runes or symbols that look like writing, no logos, watermark or signature. Flat front view with no perspective and no tilt. Perfectly symmetrical left to right unless the asset says otherwise. No drop shadow outside the asset.`
- Palettes (first values; the stage-0 sample may tune them):
  - machine, warm: `Brass, copper, blackened iron and oiled oak; amber furnace glow against soot-dark shadows.`
  - tavern, warm: `Honey-coloured candlelight and hearth fire, worn oak, pewter and deep red wine tones; warm and lived-in.`
  - undead, cold: `Moonlit grey-blue and bone white, with pale blue soul-fire as the only strong light; cold mist.`
  - beast, warm: `Deep forest greens, earthy browns and storm-grey sky, lit by low golden sunlight.`
  - arcane, cold: `Midnight indigo and violet with crisp cyan-white spell light; starlit stone.`
  - rogue, cold: `Wet cobblestone and smoky teal shadows, lit by a single lantern of sickly yellow light.`
  - neutral, warm: `Earthy crossroads tones at dusk, balanced warm lamplight and cool evening shadow.`
- `BANNED_WORDS` (proper names only, so ordinary words such as blizzard, riot or valve stay usable): `hearthstone, warcraft, blizzard entertainment, magic: the gathering, mtg, wizards of the coast, yu-gi-oh, konami, league of legends, riot games, teamfight tactics, dota, valve corporation, gwent, legends of runeterra, marvel snap, disney, pixar, ghibli, artstation, greg rutkowski, in the style of`. Matching is case-insensitive on whole words or phrases.
- `buildPrompt` throws `Error('brief <id>: <reason>')` when: an object/scene brief has no `focus`; any field contains Hangul (`/[ㄱ-힝]/`); any field contains a double quote; the built prompt contains a banned word (case-insensitive, whole phrase).

- [ ] **Step 1: Write the failing tests**

```ts
const inventor: ArtBrief = { kind: 'art', id: 'mc-wandering-inventor', label: '떠돌이 발명가', palette: 'machine', aspect: '3:2', shot: 'waist',
  subject: 'A weathered travelling dwarf inventor holding up a heavy spiral drill attachment.', background: 'a rainy crossroads at dusk' };
it('builds an art prompt in the fixed section order', () => {
  const p = buildPrompt(inventor);
  expect(p.split('\n\n').map(s => s.split(':')[0])).toEqual(['Create an image in landscape 3', 'STYLE', 'SUBJECT', 'PALETTE', 'WORLD', 'COMPOSITION', 'RULES']);
  expect(p).toContain('A warm rim light separates the subject from');
  expect(p).toContain('Background: a rainy crossroads at dusk.');
  expect(p).toContain('Waist-up medium shot from a slightly low angle to give a sense of weight. The illustration fills the whole image edge to edge.');
});
it('object shots say no characters and name the focal point; cold palettes use a cold rim', () => {
  const p = buildPrompt({ ...inventor, palette: 'undead', shot: 'object', focus: 'the cracked urn', subject: 'A cracked funeral urn leaking blue mist.' });
  expect(p).toContain('SUBJECT: No characters. A cracked funeral urn');
  expect(p).toContain('One clear focal point (the cracked urn), centred');
  expect(p).toContain('A cold rim light separates the focal object from');
});
it('builds a ui prompt', () => {
  const p = buildPrompt({ kind: 'ui', id: 'card-back', label: '카드 뒷면', aspect: '2:3', asset: 'The back of a trading card.', materials: 'Dark oak and brass.' });
  expect(p.startsWith('Create an image in portrait 2:3 aspect ratio.\n\nSTYLE: ')).toBe(true);
  expect(p).toContain('RULES: No text, letters, numbers, runes or symbols that look like writing');
});
it.each([
  ['Hangul', { ...inventor, subject: '떠돌이 발명가' }],
  ['a double quote', { ...inventor, subject: 'A sign reading "BIG TAVERN".' }],
  ['a banned word', { ...inventor, background: 'a tavern in the style of Hearthstone' }],
  ['an object shot without focus', { ...inventor, shot: 'object' as const }],
])('rejects %s', (_, b) => expect(() => buildPrompt(b as ArtBrief)).toThrow(/brief mc-wandering-inventor/));
```

- [ ] **Step 2: Run them to see them fail**

Run: `pnpm vitest run tools/art/test/prompt.test.ts`
Expected: FAIL (module not found).

- [ ] **Step 3: Implement `types.ts`, `blocks.ts`, `prompt.ts`, the package file, the root script and the ignore line**

- [ ] **Step 4: Run them to see them pass**

Run: `pnpm vitest run tools/art/test && pnpm typecheck`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add tools/art package.json .gitignore pnpm-lock.yaml
git commit -m "feat(art): prompt model and buildPrompt"
```

---

### Task 2: Prompt files — render, stages and CLI

**Files:**
- Create: `tools/art/src/render.ts`, `src/stages.ts`, `src/cli.ts`
- Test: `tools/art/test/render.test.ts`

**Interfaces:**
- Consumes: `ArtBrief`, `buildPrompt` (Task 1); `DB` from `@big-tavern/cards` (card names, types, rarities, costs, factions).
- Produces:
  ```ts
  interface PromptFile { file: string; folder: string; title: string; intro: string; groups: { heading: string; briefs: ArtBrief[] }[] }
  function renderPromptFile(f: PromptFile): string;
  const PROMPT_FILES: PromptFile[];          // Task 3 adds 01-frames, Task 5 adds 02-stage1
  function expectedImages(f: PromptFile): ExpectedImage[];   // { id, aspect }
  // cli: `pnpm art prompts` writes every PROMPT_FILES entry to art-prompts/<file>
  ```
- Rendered Markdown (Korean), in order: `# <title>`; intro paragraph; a bullet `- 만들 그림: N장`; section `## 만드는 방법` with these four numbered lines — `ChatGPT에서 새 대화를 열고, 회색 상자 하나를 통째로 붙여넣어 보냅니다. 상자 하나가 그림 한 장입니다.`, `나온 그림을 저장하고 파일 이름을 상자 위의 영문 이름으로 바꿉니다. 예: <first id>.png`, `마음에 안 드는 그림은 같은 상자로 다시 만듭니다.`, `이름을 못 바꾼 그림도 그대로 올려 주세요. 제가 그림을 보고 맞춥니다.`; section `## 올리는 곳` with the upload link for the file's folder and the line `링크를 열어 파일을 끌어다 놓고 **Commit changes**를 누릅니다. 한 번에 100개까지 올릴 수 있습니다.`; then per group `## <heading> (N장)` and per brief `### <id> — <label>`, an optional meta line, and the prompt in a ```` ```text ```` fence.
- The meta line for a card brief (id found in `DB.cards()`): `<type ko> · <rarity ko> · <cost>코인` with type ko 손님/주문/함정/장비 and rarity ko 일반/희귀/영웅/전설; for a hero id (`DB.heroes()`): `영웅`; for ui briefs: none.
- `renderPromptFile` throws when two briefs share an id, and is deterministic (same input, same string).

- [ ] **Step 1: Write the failing tests**

```ts
const file: PromptFile = { file: 'test.md', folder: '99-test', title: '시험 프롬프트', intro: '시험용입니다.',
  groups: [{ heading: '톱니 공방', briefs: [inventorBrief /* id mc-wandering-inventor */, cardBackBrief] }] };
it('renders the Korean frame around English prompt blocks', () => {
  const md = renderPromptFile(file);
  expect(md.startsWith('# 시험 프롬프트\n')).toBe(true);
  expect(md).toContain('- 만들 그림: 2장');
  expect(md).toContain('https://github.com/bigarms5648/big-tavern/upload/art-inbox/99-test');
  expect(md).toContain('## 톱니 공방 (2장)');
  expect(md).toContain('### mc-wandering-inventor — 떠돌이 발명가\n손님 · 희귀 · 3코인\n\n```text\nCreate an image in landscape 3:2');
  expect(md).toContain('예: mc-wandering-inventor.png');
});
it('keeps Hangul out of every prompt block', () => {
  for (const f of [file, ...PROMPT_FILES]) for (const block of renderPromptFile(f).split('```text\n').slice(1).map(s => s.split('```')[0]!))
    expect(block).not.toMatch(/[ㄱ-힝]/);
});
it('rejects duplicate ids and is deterministic', () => {
  expect(() => renderPromptFile({ ...file, groups: [{ heading: 'x', briefs: [inventorBrief, inventorBrief] }] })).toThrow(/mc-wandering-inventor/);
  expect(renderPromptFile(file)).toBe(renderPromptFile(file));
});
it('lists expected images with their aspect', () => {
  expect(expectedImages(file)).toEqual([{ id: 'mc-wandering-inventor', aspect: '3:2' }, { id: 'card-back', aspect: '2:3' }]);
});
```

- [ ] **Step 2: Run them to see them fail**

Run: `pnpm vitest run tools/art/test/render.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implement `render.ts`, `stages.ts` (`PROMPT_FILES` starts empty), `cli.ts` with the `prompts` command**

- [ ] **Step 4: Run them to see them pass**

Run: `pnpm vitest run tools/art/test && pnpm typecheck && pnpm art prompts`
Expected: PASS; the CLI prints `0 files written` while `PROMPT_FILES` is empty.

- [ ] **Step 5: Commit**

```bash
git add tools/art
git commit -m "feat(art): render Korean prompt files with upload links"
```

---

### Task 3: Frame, board and UI-piece briefs → `art-prompts/01-frames.md`

**Files:**
- Create: `tools/art/src/briefs/ui.ts`
- Modify: `tools/art/src/stages.ts` (add the `01-frames` file), generate `art-prompts/01-frames.md`
- Test: `tools/art/test/ui-briefs.test.ts`

**Interfaces:**
- Produces `UI_BRIEFS: ArtBrief[]` (all `kind: 'ui'`) with exactly these ids, aspects and Korean labels, and the `PromptFile` `{ file: '01-frames.md', folder: '01-frames', title: '카드 틀과 화면 조각 프롬프트 (01)' }` in two groups, `카드` (first five) and `대전 화면` (the rest):

| id | aspect | label | asset must specify |
|---|---|---|---|
| `frame-minion` | 2:3 | 손님 카드 틀 | name banner across the top with a round cost socket at the top-left corner; a large rectangular art window over roughly the upper 55%; a narrow type-line banner under the window; a smooth plain parchment text panel over roughly the lower 30%; a round attack socket at the bottom-left corner and a shield-shaped health socket at the bottom-right corner; art window filled with flat pure magenta (#FF00FF); banners, panel and sockets empty and plain |
| `frame-spell` | 2:3 | 주문 카드 틀 | same reading order; art window with a pointed-arch top; no attack or health sockets — a brass ribbon across the bottom edge instead |
| `frame-trap` | 2:3 | 함정 카드 틀 | same reading order; jagged, snare-like outer edges; art window with clipped corners; no attack or health sockets |
| `frame-equipment` | 2:3 | 장비 카드 틀 | same as the minion frame, but both bottom sockets are round and cog-toothed |
| `card-back` | 2:3 | 카드 뒷면 | the back of the card: dark oak planks with iron bands, a centred brass emblem of two crossing roads inside a ring, matching corner ornaments; symmetrical in both directions |
| `board` | 3:2 | 대전판 | top-down view of a heavy tavern table; a worn brass inlay strip across the middle divides the two players' halves; both halves plain and uncluttered for cards; props (candle stubs, a tankard, scattered coins, a folded map) only along the far left and far right edges, none in the top or bottom 12% |
| `hero-frame` | 1:1 | 영웅 테두리 | a heavy round portrait frame with a circular window filled with flat pure magenta; a shield-shaped health socket at the bottom-right, empty and plain |
| `sheet-gems` | 3:2 | 희귀도 보석 4종 | four faceted gems in one evenly spaced row on a flat pure magenta background, each in a small brass bezel, same size, wide magenta gaps between them: plain grey-white stone, blue sapphire, violet amethyst, blazing orange-gold topaz |
| `sheet-marks` | 1:1 | 테마군 표시 7종 | seven round brass-and-enamel medallions of equal size on a flat pure magenta background, four on the top row and three centred on the bottom row, wide magenta gaps: a cog with a wrench; a foaming tankard; a skull before a crypt door; a snarling wolf head; an open book under a floating star; a dagger through a half mask; a crossroads signpost |
| `sheet-buttons` | 3:2 | 버튼 3종 | on a flat pure magenta background with wide gaps, left to right: a large oval brass plaque with a green enamel face (end turn); a round brass button frame with an empty magenta centre (hero ability); a wide rectangular brass plaque with a dark enamel face (menu button); all faces empty and plain |
| `sheet-hud` | 3:2 | 대전 표시 조각 5종 | on a flat pure magenta background with wide gaps, left to right: a gold coin stamped with a tankard; the same coin dull and dark (spent); a notched wooden tally stick tied with string (borrowed coin); a small brass hourglass (turn timer); a small iron shield (armour) |

- `materials` for frames, card back, hero frame and buttons: `Dark blackened iron with brass trim and rivets, worn but solid; the parchment panel is pale and smooth.` (card back: `Dark oak planks, blackened iron bands and polished brass.`; board: `Scarred dark oak, worn brass and candle wax.`; sheets: the asset's own materials).
- `extraRules` on every frame, the hero frame and every sheet: `Fill every magenta area with one flat pure magenta colour (#FF00FF) with no texture, gradient, glow or shading, and keep it away from the outer edges of the image.` On `frame-trap`: also `The outline may be asymmetric where the jagged edges require it.`

- [ ] **Step 1: Write the failing tests**

```ts
it('has the eleven ui briefs in order', () => expect(UI_BRIEFS.map(b => b.id)).toEqual(['frame-minion', 'frame-spell', 'frame-trap', 'frame-equipment', 'card-back', 'board', 'hero-frame', 'sheet-gems', 'sheet-marks', 'sheet-buttons', 'sheet-hud']));
it('asks for flat magenta wherever intake keys it out', () => {
  for (const b of UI_BRIEFS.filter(b => b.id !== 'card-back' && b.id !== 'board')) expect(buildPrompt(b)).toContain('#FF00FF');
});
it('matches the aspect table', () => expect(Object.fromEntries(UI_BRIEFS.map(b => [b.id, b.aspect]))).toMatchObject({ 'frame-minion': '2:3', board: '3:2', 'hero-frame': '1:1', 'sheet-marks': '1:1', 'sheet-hud': '3:2' }));
it('the generated file is up to date', () => {
  const f = PROMPT_FILES.find(f => f.file === '01-frames.md')!;
  expect(readFileSync('art-prompts/01-frames.md', 'utf8')).toBe(renderPromptFile(f));
});
```

- [ ] **Step 2: Run them to see them fail**

Run: `pnpm vitest run tools/art/test/ui-briefs.test.ts`
Expected: FAIL.

- [ ] **Step 3: Write `UI_BRIEFS` from the table, add the file to `PROMPT_FILES`, run `pnpm art prompts`**

The `intro` (Korean) says: these 11 images make up the card frames and the battle screen; the frames are used for every theme group (colours are adjusted in processing, so make them in the neutral iron-and-brass look); generate several candidates of each frame and upload the best, or upload up to three numbered candidates as `frame-minion-1.png`, `frame-minion-2.png` … to choose from in the sample screenshot.

- [ ] **Step 4: Run them to see them pass**

Run: `pnpm vitest run tools/art/test && pnpm typecheck`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add tools/art art-prompts/01-frames.md
git commit -m "feat(art): frame, board and ui-piece prompts (01-frames)"
```

---

### Task 4: Machine briefs

**Files:**
- Create: `tools/art/src/briefs/machine.ts`
- Test: `tools/art/test/machine-briefs.test.ts`

**Interfaces:**
- Consumes: `MACHINE`, `TOKENS`, `HEROES` from `@big-tavern/cards`; `buildPrompt`.
- Produces `MACHINE_BRIEFS: ArtBrief[]`, all `kind: 'art'`, palette `machine`: one per card of `MACHINE` (aspect 3:2), `tok-cog` (3:2), `hero-machine` (1:1, bust — the gearworks master tinker who owns the workshop), `hero-machine-ability` (1:1, object — the hero ability: a fresh cog piece clattering out of a workshop press). `label` = the card or hero name; `hero-machine-ability` label `톱니 공방 영웅 기술`.
- Authoring rules (the reviewer checks them against `packages/cards/src/sets/machine.ts`): each subject shows what the card does (a part card shows the part being bolted onto a machine; a wind-up card shows a key, spring or sleeping machine; an overheat card shows heat, steam or a bursting boiler; a trap shows the moment it springs); shot `object` or `scene` for spells, traps and parts, a character shot for minions; the gearworks constraint from Global Constraints; species of tinkers varied across the set; backgrounds varied across workshop, street, foundry, rooftop, crossroads and tavern settings (no single background on more than 6 briefs); subject 30–90 words; nothing the card does not do (no extra creatures on a single-minion card unless the card summons them).

- [ ] **Step 1: Write the failing tests**

```ts
it('covers every machine card, the cog token, the hero and its ability exactly once', () => {
  expect(MACHINE_BRIEFS.map(b => b.id).sort()).toEqual([...MACHINE.map(c => c.id), 'tok-cog', 'hero-machine', 'hero-machine-ability'].sort());
});
it('builds every prompt, uses the machine palette and the right aspect', () => {
  for (const b of MACHINE_BRIEFS) {
    expect(() => buildPrompt(b)).not.toThrow();
    expect(b.kind === 'art' && b.palette).toBe('machine');
    expect(b.aspect).toBe(b.id.startsWith('hero-') ? '1:1' : '3:2');
  }
});
it('uses object or scene shots for non-minions and character shots for minions', () => {
  for (const b of MACHINE_BRIEFS) { const c = MACHINE.find(c => c.id === b.id); if (!c || b.kind !== 'art') continue;
    expect(['object', 'scene'].includes(b.shot), b.id).toBe(c.type !== 'minion'); }
});
it('keeps subjects 30–90 words and no background on more than 6 briefs', () => {
  const art = MACHINE_BRIEFS.filter(b => b.kind === 'art');
  for (const b of art) { const n = b.subject.split(/\s+/).length; expect(n, b.id).toBeGreaterThanOrEqual(30); expect(n, b.id).toBeLessThanOrEqual(90); }
  const uses = new Map<string, number>(); for (const b of art) uses.set(b.background, (uses.get(b.background) ?? 0) + 1);
  expect(Math.max(...uses.values())).toBeLessThanOrEqual(6);
});
it('shows a tinker on at least half of the machine-tribe minions', () => {
  const machines = MACHINE.filter(c => c.type === 'minion' && c.tribe === 'machine');
  const withTinker = machines.filter(c => /\b(tinker|engineer|mechanic|inventor|driver|rider|operator)\b/i.test((MACHINE_BRIEFS.find(b => b.id === c.id) as { subject: string }).subject));
  expect(withTinker.length * 2).toBeGreaterThanOrEqual(machines.length);
});
```

- [ ] **Step 2: Run them to see them fail**

Run: `pnpm vitest run tools/art/test/machine-briefs.test.ts`
Expected: FAIL.

- [ ] **Step 3: Write `MACHINE_BRIEFS`**

Start from the two subjects already handed to the owner in `art-prompts/00-style-test.md` (C1 떠돌이 발명가, C3 안전밸브 파열) and keep them, shortened to the word range.

- [ ] **Step 4: Run them to see them pass**

Run: `pnpm vitest run tools/art/test && pnpm typecheck`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add tools/art
git commit -m "feat(art): machine set art briefs"
```

---

### Task 5: Tavern briefs → `art-prompts/02-stage1.md`

**Files:**
- Create: `tools/art/src/briefs/tavern.ts`
- Modify: `tools/art/src/stages.ts` (add the `02-stage1` file), generate `art-prompts/02-stage1.md`
- Test: `tools/art/test/tavern-briefs.test.ts`

**Interfaces:**
- Produces `TAVERN_BRIEFS: ArtBrief[]`, palette `tavern`: one per card of `TAVERN` (3:2), `tok-welcome` (3:2, object — 환영주, a welcome drink being slid across the bar), `hero-tavern` (1:1, bust — the regular everyone knows, the tavern's unofficial boss), `hero-tavern-ability` (1:1, object — a raised tankard in a hand, cheering a comrade on), labels as in Task 4.
- The same authoring rules as Task 4, with the gearworks rule replaced by: 건배 cards read as company and celebration, 팁 cards show coins changing hands, 취기 cards show bruised, roaring brawlers who look stronger for it — never gore, never vomit or slapstick.
- `PromptFile` `{ file: '02-stage1.md', folder: '02-stage1', title: '1단계 카드 그림 프롬프트 (02)' }` with groups `톱니 공방` (`MACHINE_BRIEFS`) and `선술집 단골` (`TAVERN_BRIEFS`), 66 images. Its `intro` (Korean) says: these are the 60 cards, two tokens, two heroes and their ability images of stage 1; the style text is the same in every box, so do not edit it; if ChatGPT refuses a box, copy its id into the chat with Claude.

- [ ] **Step 1: Write the failing tests** — the same five kinds as Task 4 against `TAVERN` (the tinker test replaced by: no brief contains `blood`, `gore`, `vomit` or `corpse`), plus:

```ts
it('the generated stage-1 file is up to date and lists 66 images', () => {
  const f = PROMPT_FILES.find(f => f.file === '02-stage1.md')!;
  expect(expectedImages(f)).toHaveLength(66);
  expect(readFileSync('art-prompts/02-stage1.md', 'utf8')).toBe(renderPromptFile(f));
});
```

- [ ] **Step 2: Run them to see them fail**

Run: `pnpm vitest run tools/art/test/tavern-briefs.test.ts`
Expected: FAIL.

- [ ] **Step 3: Write `TAVERN_BRIEFS`, add the file, run `pnpm art prompts`**

- [ ] **Step 4: Run them to see them pass**

Run: `pnpm vitest run tools/art/test && pnpm typecheck`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add tools/art art-prompts/02-stage1.md
git commit -m "feat(art): tavern set art briefs and the stage-1 prompt file"
```

---

### Task 6: Intake — pull and check

**Files:**
- Create: `tools/art/src/intake/pull.ts`, `src/intake/check.ts`; add `pull` and `check <folder>` to `src/cli.ts`
- Test: `tools/art/test/check.test.ts`, `test/pull.test.ts`

**Interfaces:**
- Consumes: `expectedImages` (Task 2).
- Produces:
  ```ts
  function pullInbox(repoRoot: string): string;   // git fetch origin art-inbox; replace <root>/.art-inbox with `git archive origin/art-inbox`; returns the dir
  interface CheckReport {
    matched: { id: string; file: string; width: number; height: number }[];
    missing: string[];                                   // expected ids with no file
    unmatched: string[];                                 // files whose base name is no expected id
    wrongAspect: { id: string; file: string; ratio: number }[];   // |w/h − aspect| / aspect > 0.03
    tooSmall: { id: string; file: string }[];            // shorter side < 1000 px
    duplicates: [string, string][];                      // file pairs with dHash Hamming distance ≤ 4
    unreadable: string[];
  }
  function checkFolder(dir: string, expected: ExpectedImage[]): Promise<CheckReport>;
  ```
- Matching: a file matches an id when its base name without extension, lower-cased and trimmed, equals the id (an exact match always wins), or equals the id plus `-<n>` (numbered candidates, Task 3). Candidates of one id all land in `matched`. Any extension sharp reads (`.png`, `.jpg`, `.jpeg`, `.webp`) is accepted; `README.md` is ignored.
- dHash: resize to 9×8 greyscale with sharp, compare adjacent pixels per row → 64 bits.
- CLI `pnpm art check <folder>` pulls, checks the folder against the prompt file whose `folder` matches, prints a Korean summary (`맞음 N / 빠짐 N / 이름 모름 N / 비율 틀림 N / 작음 N / 중복 N / 못 읽음 N`) followed by the ids or files in each non-empty group, and exits 0.

- [ ] **Step 1: Write the failing tests** (fixtures generated in a temp dir with sharp: solid-colour and gradient PNGs)

```ts
it('matches ids, numbered candidates and reports everything else', async () => {
  // a.png 1536x1024, b-2.png 1536x1024, ChatGPT Image 2026년 12월 12일 오후 03_12_45.png, c.png 1024x1024, d.jpg 1536x1024, e.png 600x400, broken.png (garbage bytes)
  const r = await checkFolder(dir, ['a', 'b', 'c', 'd', 'e', 'f'].map(id => ({ id, aspect: '3:2' as const })));
  expect(r.matched.map(m => m.file).sort()).toEqual(['a.png', 'b-2.png', 'c.png', 'd.jpg', 'e.png']);
  expect(r.missing).toEqual(['f']);
  expect(r.unmatched).toEqual(['ChatGPT Image 2026년 12월 12일 오후 03_12_45.png']);
  expect(r.wrongAspect.map(w => w.id)).toEqual(['c']);
  expect(r.tooSmall.map(t => t.id)).toEqual(['e']);
  expect(r.unreadable).toEqual(['broken.png']);
});
it('flags the same picture uploaded under two names', async () => {
  // x.png and y.png: the same gradient image, y re-encoded as JPEG quality 80 and saved with a .png name
  expect((await checkFolder(dir2, [{ id: 'x', aspect: '3:2' }, { id: 'y', aspect: '3:2' }])).duplicates).toEqual([['x.png', 'y.png']]);
});
// pull.test.ts: a bare temp repo as origin with an art-inbox branch holding 02-stage1/a.png → pullInbox(clone) returns <clone>/.art-inbox and the file exists there.
```

- [ ] **Step 2: Run them to see them fail**

Run: `pnpm vitest run tools/art/test/check.test.ts tools/art/test/pull.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implement `pull.ts`, `check.ts` and the two CLI commands**

- [ ] **Step 4: Run them to see them pass**

Run: `pnpm vitest run tools/art/test && pnpm typecheck`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add tools/art
git commit -m "feat(art): pull the art inbox and check uploads"
```

---

### Task 7: Intake — build game images

**Files:**
- Create: `tools/art/src/intake/key.ts`, `src/intake/build.ts`; add `build <folder>` to `src/cli.ts`
- Test: `tools/art/test/key.test.ts`, `test/build.test.ts`

**Interfaces:**
- Consumes: `checkFolder` (Task 6); `UI_BRIEFS` ids (Task 3).
- Produces:
  ```ts
  interface Rect { x: number; y: number; w: number; h: number }
  function keyMagenta(input: Buffer): Promise<{ png: Buffer; width: number; height: number; alpha: Uint8Array }>;
  function findWindows(alpha: Uint8Array, width: number, height: number, minAreaRatio?: number): Rect[];   // transparent regions not touching the image edge, ≥ minAreaRatio (default 0.01) of the image, largest first
  function findPieces(alpha: Uint8Array, width: number, height: number): Rect[];  // opaque connected regions ≥ 0.2% of the image, sorted top-to-bottom by row (rows split where pieces' vertical spans do not overlap), then left-to-right
  function buildFolder(dir: string, folder: '01-frames' | '02-stage1', outDir: string): Promise<BuildResult>;
  interface BuildResult { written: string[]; problems: string[] }
  // manifest at <outDir>/manifest.json, merged across runs:
  // { cards: Record<id, { file: string }>, frames: Record<id, { file: string; width: number; height: number; windows: Rect[] }>, pieces: Record<pieceId, { file: string; width: number; height: number }> }
  ```
- Keying: alpha ramps linearly from 0 where the RGB distance to (255, 0, 255) is ≤ 60 to 255 where it is ≥ 120 (soft edge). Despill: every pixel with alpha < 255 gets R and B each clamped to at most G + 60.
- Cards (`02-stage1`, every matched non-candidate id): centre-crop to 4:3 (full height, trim the sides), resize to 640×480, WebP quality 82 → `<outDir>/cards/<id>.webp`. Hero portraits and hero-ability images: centre square, 512×512 → `<outDir>/cards/<id>.webp`.
- Frames (`frame-*`, `hero-frame`): key, then `windows = findWindows(...)`; a frame with no window → problem `창을 찾지 못함: <id>` and no output; otherwise keep full resolution, write `<outDir>/ui/<id>.png` (alpha) and record the manifest entry. When candidates `-1`, `-2` … exist, build each as `<id>-<n>` and leave choosing to the sample review.
- `card-back`, `board`: no keying; card back 1024×1536 PNG → WebP quality 90; board resized to 1920 wide WebP quality 85.
- Sheets: key, `findPieces`; the piece count must equal the sheet's name list or the sheet gets problem `조각 수가 맞지 않음: <id> (<found>/<expected>)`; pieces are cropped with 4 px padding and written as `<outDir>/ui/<pieceId>.png`. Name lists: `sheet-gems` → `gem-common, gem-rare, gem-epic, gem-legendary`; `sheet-marks` → `mark-machine, mark-tavern, mark-undead, mark-beast, mark-arcane, mark-rogue, mark-neutral`; `sheet-buttons` → `button-end-turn, button-ability, button-menu`; `sheet-hud` → `coin, coin-spent, borrow-tally, hourglass, armor`.
- Per-theme colour grading of frames is not done here: the next plan decides it with the frame on screen.
- CLI `pnpm art build <folder>` pulls, checks (prints the Task 6 summary), builds into `assets/game/`, prints written files and problems.

- [ ] **Step 1: Write the failing tests** (fixtures drawn with sharp in a temp dir: a 1024×1536 dark frame with a noisy magenta rectangle at x 100–924, y 160–860; a 1536×1024 magenta sheet with four grey circles in a row; a 1536×1024 gradient card)

```ts
it('keys noisy magenta and finds the art window', async () => {
  const k = await keyMagenta(noisyFrame);
  const [w] = findWindows(k.alpha, k.width, k.height);
  expect(w).toBeDefined();
  expect(Math.abs(w!.x - 100)).toBeLessThanOrEqual(3); expect(Math.abs(w!.w - 824)).toBeLessThanOrEqual(6);
  expect(Math.abs(w!.y - 160)).toBeLessThanOrEqual(3); expect(Math.abs(w!.h - 700)).toBeLessThanOrEqual(6);
});
it('ignores magenta touching the image edge and specks', async () => { /* frame with a magenta border strip and a 5x5 magenta speck → only the window */ });
it('splits a sheet into named pieces in reading order', async () => { /* four circles → findPieces length 4, x ascending */ });
it('builds cards, frames and sheets and merges the manifest', async () => {
  const r = await buildFolder(inbox, '02-stage1', out);   // inbox/02-stage1 holds mc-wandering-inventor.png (1536x1024)
  expect(r.problems).toEqual([]);
  expect((await sharp(join(out, 'cards/mc-wandering-inventor.webp')).metadata())).toMatchObject({ width: 640, height: 480, format: 'webp' });
  expect(JSON.parse(readFileSync(join(out, 'manifest.json'), 'utf8')).cards['mc-wandering-inventor']).toEqual({ file: 'cards/mc-wandering-inventor.webp' });
});
it('reports a frame without a window and a sheet with the wrong piece count', async () => { /* frame-spell with no magenta; sheet-gems with three circles → two problems, no output for either */ });
```

- [ ] **Step 2: Run them to see them fail**

Run: `pnpm vitest run tools/art/test/key.test.ts tools/art/test/build.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implement `key.ts`, `build.ts` and the `build` command**

- [ ] **Step 4: Run them to see them pass**

Run: `pnpm test && pnpm typecheck`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add tools/art
git commit -m "feat(art): build game images from the art inbox"
```
