# Stage 1C: Art Prompts and Art Intake Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Generate one-paste ChatGPT prompt files for the 60 stage-1 cards, two tokens and two heroes in the chosen inked cel-shaded style, and turn the PNGs the owner uploads to the `art-inbox` branch into checked, cropped, game-ready images.

**Owner workflow (decided 2026-12-12: "나한테 귀찮은 작업 시키지마", "한번에 그냥 붙여넣기 할 수 있게 md파일을 만들라고"):** the owner pastes a whole prompt file once into a new ChatGPT chat, types "계속" if ChatGPT stops, downloads every image and drops them all at once into one upload folder. No renaming, no per-image pasting. Matching each upload to its card is our job (by upload order and by looking).

**Architecture:** A new workspace package `tools/art` (`@big-tavern/art`). A paste file is assembled from data — a work-order header, one style template with the file's rim light, the file's palette, a world block, shared rules, then one numbered `ArtBrief` item per image — and written as an all-English Markdown file under `art-prompts/` that is itself the paste payload. An intake CLI extracts `origin/art-inbox` into a git-ignored folder, checks names, sizes and duplicates, and writes WebP outputs plus a manifest to `assets/game/`, which the battle-client plan consumes. Frames and UI sheets arrive with flat magenta (#FF00FF) areas that intake keys out to transparency and measures.

**Tech Stack:** Node 22, pnpm 10 workspaces, TypeScript 7.0.2 (strict), Vitest 5.1.2, tsx 4.23.15, sharp (latest 0.x from npm; prebuilt Linux binaries come from the npm registry).

**Spec:** `docs/superpowers/specs/2026-12-11-big-tavern-design.md` (section 10 in full; section 12 stages 0 and 1; section 13 risks on output volume, style drift and frame precision).

**Already done outside this plan:** `art-prompts/01-frames.md` (the 11 frame, board and UI-piece images) was written by hand in the same one-paste format and handed over on 2026-12-12; intake handles its images through the UI id table in Task 3.

**Out of scope here:** the battle client and the card renderer (next plan), the assembled stage-0 sample screenshot (next plan), free sound/particle/font/icon assets (next plan), cards of the other four theme groups (stage 2).

## Global Constraints

- A prompt file is the paste payload: English only from the first line to the last (the single Korean word allowed is `계속` inside the quoted resume instruction). Usage instructions for the owner go in the chat, not in the file. Follow the layout of `art-prompts/01-frames.md`.
- One prompt file = one palette (one theme group), so the style's rim light is fixed per file.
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
- Uploads: every image goes to one folder, `uploads/` on branch `art-inbox` (link `https://github.com/bigarms5648/big-tavern/upload/art-inbox/uploads`), with ChatGPT's own file names. Items inside a paste file carry only a number, never a card id or name.
- Intake never draws: it only extracts, crops, resizes, re-encodes, keys out magenta, splits sheets along keyed gaps, and colour-grades.
- Every commit message ends with:
  ```
  Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
  Claude-Session: https://claude.ai/code/session_01JKP9zL8z2oczpn3yDgzWXi
  ```

## Review Focus

1. **Uploads keep ChatGPT's own file names** (e.g. `ChatGPT Image 2026년 12월 12일 오후 03_12_45.png`, including 오전/오후 and 12-hour clocks): ordering by the time in the name puts them in generation order; a name with no time sorts last and is never silently assigned. Test in Task 3.
2. **A wrong-shaped or wrong-format upload** (a square card image, a JPEG or WebP): the check reports the aspect mismatch; any format sharp can read is accepted. Test in Task 3.
3. **The same picture uploaded twice** (the owner re-uploads a batch): the check reports the duplicate pair and the proposal assigns only one of them. Test in Task 3.
4. **Magenta that is not exactly #FF00FF** (ChatGPT adds noise and soft edges): keying uses a tolerance and a soft edge, and a frame whose window cannot be found is reported, not output. Test in Task 4.
5. **A Korean card name, a card id or a quoted word leaking into a paste file** (it invites lettering on the image): no Hangul except the resume word, no ids, no double quotes inside items. Test in Task 1.

---

## File Structure

```
tools/art/
  package.json               @big-tavern/art; deps: @big-tavern/cards, @big-tavern/engine, sharp
  src/types.ts               ArtBrief, Shot, Aspect, Palette, ExpectedImage
  src/blocks.ts              STYLE template, WORLD, CARD_RULES, UI_RULES, PALETTES, BANNED_WORDS
  src/paste.ts               renderPasteFile(file), checkBrief(brief)
  src/files.ts               PASTE_FILES (02-machine, 03-tavern) and UI_IMAGES (the 01-frames ids)
  src/briefs/machine.ts      MACHINE_BRIEFS (30 cards + tok-cog + hero-machine + its ability)
  src/briefs/tavern.ts       TAVERN_BRIEFS (30 cards + tok-welcome + hero-tavern + its ability)
  src/intake/pull.ts         pullInbox(repoRoot)
  src/intake/order.ts        uploadTime(name), sortUploads(names)
  src/intake/check.ts        checkUploads(dir, mapping), proposeMapping(...)
  tools/art/mapping.json     committed: upload file name -> image id (written by us after looking)
  src/intake/key.ts          keyMagenta(input), findWindows(alpha)
  src/intake/build.ts        buildCards, buildFrames, splitSheet
  src/cli.ts                 pnpm art prompts | pull | check | propose <file> | build
  test/*.test.ts
art-prompts/01-frames.md     hand-written (already handed over)
art-prompts/02-machine.md    generated, committed
art-prompts/03-tavern.md     generated, committed
assets/game/                 intake output (committed): cards/*.webp, ui/*.webp|png, manifest.json
.art-inbox/                  git-ignored extraction of origin/art-inbox
```

Root changes: `package.json` script `"art": "tsx tools/art/src/cli.ts"`; `.gitignore` adds `.art-inbox/`.

---

### Task 1: Paste-file model and renderer

**Files:**
- Create: `tools/art/package.json`, `src/types.ts`, `src/blocks.ts`, `src/paste.ts`, `src/files.ts`, `src/cli.ts` (`prompts` command)
- Modify: root `package.json` (script `art`), `.gitignore` (`.art-inbox/`)
- Test: `tools/art/test/paste.test.ts`

**Interfaces:**
- Produces:
  ```ts
  type Aspect = '3:2' | '2:3' | '1:1';
  type Shot = 'bust' | 'waist' | 'knee' | 'full' | 'object' | 'scene';
  type PaletteId = 'machine' | 'tavern' | 'undead' | 'beast' | 'arcane' | 'rogue' | 'neutral';
  interface Palette { rim: 'warm' | 'cold'; text: string }
  interface ArtBrief { id: string; aspect: Aspect; shot: Shot; subject: string; background: string; focus?: string }  // focus required for object/scene
  interface PasteFile { file: string; palette: PaletteId; briefs: ArtBrief[] }
  interface ExpectedImage { id: string; aspect: Aspect }
  const PALETTES: Record<PaletteId, Palette>;
  const BANNED_WORDS: string[];
  function checkBrief(b: ArtBrief): void;            // throws Error('brief <id>: <reason>')
  function renderPasteFile(f: PasteFile): string;
  function expectedImages(f: PasteFile): ExpectedImage[];
  const PASTE_FILES: PasteFile[];                    // empty here; Tasks 2 and 3 add entries
  // cli: `pnpm art prompts` writes every PASTE_FILES entry to art-prompts/<file> and prints `<n> files written`
  ```
- `renderPasteFile` output, in order (mirror `art-prompts/01-frames.md`):
  1. `I need <N> illustrations for a fantasy trading card game. Create them one at a time, in the numbered order below, starting with #1 right now.`
  2. The `How to work:` block — the four bullets of `01-frames.md`, verbatim.
  3. `Shared style for every image:` + the style template with `{rim}` = the palette's rim and `{focus}` = `subject`.
  4. `Palette for every image:` + the palette text.
  5. `World:` + the world block.
  6. `Shared rules for every image:` + the card-art rules block as bullets, plus the bullet `Unless an item says otherwise: one clear focal subject, centred, fully inside the middle 70% of the image, with background visible on every side; the illustration fills the whole image edge to edge.`
  7. Per brief, numbered from 1: `#<n> — <landscape 3:2 | portrait 2:3 | square 1:1>`, then `Shot: <shot line>`, `Subject: <subject>` (prefixed `No characters. ` for object/scene), `Background: <background>.` (one final full stop).
  8. `Start with #1 now.`
- Shot lines (exact): bust `head-and-shoulders shot.`; waist `waist-up medium shot from a slightly low angle, to give a sense of weight.`; knee `knee-up medium shot from a slightly low angle, to give a sense of weight.`; full `full-body shot with the feet visible, from a slightly low angle.`; object and scene `no characters; one clear focal point: <focus>.`
- Palettes (first values; the stage-0 sample may tune them):
  - machine, warm: `Brass, copper, blackened iron and oiled oak; amber furnace glow against soot-dark shadows.`
  - tavern, warm: `Honey-coloured candlelight and hearth fire, worn oak, pewter and deep red wine tones; warm and lived-in.`
  - undead, cold: `Moonlit grey-blue and bone white, with pale blue soul-fire as the only strong light; cold mist.`
  - beast, warm: `Deep forest greens, earthy browns and storm-grey sky, lit by low golden sunlight.`
  - arcane, cold: `Midnight indigo and violet with crisp cyan-white spell light; starlit stone.`
  - rogue, cold: `Wet cobblestone and smoky teal shadows, lit by a single lantern of sickly yellow light.`
  - neutral, warm: `Earthy crossroads tones at dusk, balanced warm lamplight and cool evening shadow.`
- `BANNED_WORDS` (proper names only, so ordinary words such as blizzard, riot or valve stay usable): `hearthstone, warcraft, blizzard entertainment, magic: the gathering, mtg, wizards of the coast, yu-gi-oh, konami, league of legends, riot games, teamfight tactics, dota, valve corporation, gwent, legends of runeterra, marvel snap, disney, pixar, ghibli, artstation, greg rutkowski, in the style of`. Case-insensitive, whole words or phrases.
- `checkBrief` rejects: an object/scene brief without `focus`; Hangul in any field; a double quote in any field; a banned word; the brief's own id (or any `xx-` card-id-like token matching `/\b[a-z]{2,4}-[a-z0-9-]+\b/`) in any field; a subject outside 30–90 words. `renderPasteFile` calls it for every brief and also throws on duplicate ids.

- [ ] **Step 1: Write the failing tests**

```ts
const inventor: ArtBrief = { id: 'mc-wandering-inventor', aspect: '3:2', shot: 'waist', background: 'a rainy crossroads at dusk, a warmly lit tavern far behind',
  subject: 'A weathered travelling dwarf inventor in his fifties, stocky and broad-shouldered, with a braided grey beard and brass goggles pushed up on his forehead, carrying a towering brass-and-oak backpack workshop and holding up a heavy spiral drill attachment with a proud, crooked grin.' };
const valve: ArtBrief = { id: 'mc-burst-safety-valve', aspect: '3:2', shot: 'object', focus: 'the bursting valve', background: 'a dark workshop lit from below by a furnace',
  subject: 'A riveted copper boiler at the exact instant its brass safety valve blows off, a violent jet of white steam and orange sparks erupting diagonally, the valve cap spinning away and a pressure gauge with plain tick marks jammed against the red end.' };
const file: PasteFile = { file: 'test.md', palette: 'machine', briefs: [inventor, valve] };
it('renders the work order, shared blocks and numbered items', () => {
  const md = renderPasteFile(file);
  expect(md.startsWith('I need 2 illustrations for a fantasy trading card game.')).toBe(true);
  expect(md).toContain('When I write "continue" or "계속", carry on with the next number.');
  expect(md).toContain('A warm rim light separates the subject from a darker, simplified background.');
  expect(md).toContain('Palette for every image:\nBrass, copper, blackened iron and oiled oak;');
  expect(md).toContain('#1 — landscape 3:2\nShot: waist-up medium shot from a slightly low angle, to give a sense of weight.\nSubject: A weathered');
  expect(md).toContain('#2 — landscape 3:2\nShot: no characters; one clear focal point: the bursting valve.\nSubject: No characters. A riveted');
  expect(md.trimEnd().endsWith('Start with #1 now.')).toBe(true);
});
it('keeps ids, quotes and Hangul (except the resume word) out of the file', () => {
  for (const f of [file, ...PASTE_FILES]) { const md = renderPasteFile(f);
    expect(md.replace('"계속"', '')).not.toMatch(/[ㄱ-힝]/);
    for (const b of f.briefs) expect(md).not.toContain(b.id); }
});
it.each([
  ['Hangul', { ...inventor, subject: inventor.subject + ' 발명가' }],
  ['a double quote', { ...inventor, background: 'a sign reading "BIG TAVERN"' }],
  ['a banned word', { ...inventor, background: 'a tavern in the style of Hearthstone' }],
  ['an object shot without focus', { ...valve, focus: undefined }],
  ['a card id', { ...inventor, background: 'next to mc-cog-bomb' }],
  ['a short subject', { ...inventor, subject: 'A dwarf inventor.' }],
])('rejects %s', (_, b) => expect(() => checkBrief(b as ArtBrief)).toThrow(/^brief mc-/));
it('rejects duplicate ids and is deterministic', () => {
  expect(() => renderPasteFile({ ...file, briefs: [inventor, inventor] })).toThrow(/mc-wandering-inventor/);
  expect(renderPasteFile(file)).toBe(renderPasteFile(file));
  expect(expectedImages(file)).toEqual([{ id: 'mc-wandering-inventor', aspect: '3:2' }, { id: 'mc-burst-safety-valve', aspect: '3:2' }]);
});
```

- [ ] **Step 2: Run them to see them fail**

Run: `pnpm vitest run tools/art/test/paste.test.ts`
Expected: FAIL (module not found).

- [ ] **Step 3: Implement the package, `types.ts`, `blocks.ts`, `paste.ts`, `files.ts` (`PASTE_FILES = []`), the `prompts` command, the root script and the ignore line**

- [ ] **Step 4: Run them to see them pass**

Run: `pnpm vitest run tools/art/test && pnpm typecheck && pnpm art prompts`
Expected: PASS; the CLI prints `0 files written`.

- [ ] **Step 5: Commit**

```bash
git add tools/art package.json .gitignore pnpm-lock.yaml
git commit -m "feat(art): one-paste prompt files from art briefs"
```

---

### Task 2: Machine briefs → `art-prompts/02-machine.md`

**Files:**
- Create: `tools/art/src/briefs/machine.ts`
- Modify: `tools/art/src/files.ts` (add `{ file: '02-machine.md', palette: 'machine', briefs: MACHINE_BRIEFS }`), generate `art-prompts/02-machine.md`
- Test: `tools/art/test/machine-briefs.test.ts`

**Interfaces:**
- Consumes: `MACHINE`, `TOKENS`, `HEROES` from `@big-tavern/cards`; `checkBrief`, `renderPasteFile` (Task 1).
- Produces `MACHINE_BRIEFS: ArtBrief[]` in this order: the hero `hero-machine` (1:1, bust — the gearworks master tinker who owns the workshop), `hero-machine-ability` (1:1, object — a fresh cog piece clattering out of a workshop press), `tok-cog` (3:2), then every card of `MACHINE` in set order (3:2).
- Authoring rules (the reviewer checks them against `packages/cards/src/sets/machine.ts`): each subject shows what the card does (a part card shows the part being bolted onto a machine; a wind-up card shows a key, spring or sleeping machine; an overheat card shows heat, steam or a bursting boiler; a trap shows the moment it springs); shot `object` or `scene` for spells, traps and parts, a character shot for minions; the gearworks constraint from Global Constraints; tinkers of varied species across the set; backgrounds varied across workshop, street, foundry, rooftop, crossroads and tavern settings; nothing the card does not do (no extra creatures on a single-minion card unless the card summons them). Keep the two subjects already handed over in `art-prompts/00-style-test.md` (C1 떠돌이 발명가, C3 안전밸브 파열), shortened to the word range.

- [ ] **Step 1: Write the failing tests**

```ts
it('covers the hero, its ability, the cog token and every machine card once, in order', () => {
  expect(MACHINE_BRIEFS.map(b => b.id)).toEqual(['hero-machine', 'hero-machine-ability', 'tok-cog', ...MACHINE.map(c => c.id)]);
});
it('passes checkBrief and uses square art for the hero images only', () => {
  for (const b of MACHINE_BRIEFS) { expect(() => checkBrief(b)).not.toThrow(); expect(b.aspect).toBe(b.id.startsWith('hero-') ? '1:1' : '3:2'); }
});
it('uses object or scene shots for non-minions and character shots for minions', () => {
  for (const c of MACHINE) expect(['object', 'scene'].includes(MACHINE_BRIEFS.find(b => b.id === c.id)!.shot), c.id).toBe(c.type !== 'minion');
});
it('uses no background on more than 6 briefs', () => {
  const uses = new Map<string, number>(); for (const b of MACHINE_BRIEFS) uses.set(b.background, (uses.get(b.background) ?? 0) + 1);
  expect(Math.max(...uses.values())).toBeLessThanOrEqual(6);
});
it('shows a tinker on at least half of the machine-tribe minions', () => {
  const machines = MACHINE.filter(c => c.type === 'minion' && c.tribe === 'machine');
  const withTinker = machines.filter(c => /\b(tinker|engineer|mechanic|inventor|driver|rider|operator)\b/i.test(MACHINE_BRIEFS.find(b => b.id === c.id)!.subject));
  expect(withTinker.length * 2).toBeGreaterThanOrEqual(machines.length);
});
it('the generated file is up to date', () => {
  const f = PASTE_FILES.find(f => f.file === '02-machine.md')!;
  expect(readFileSync('art-prompts/02-machine.md', 'utf8')).toBe(renderPasteFile(f));
});
```

- [ ] **Step 2: Run them to see them fail**

Run: `pnpm vitest run tools/art/test/machine-briefs.test.ts`
Expected: FAIL.

- [ ] **Step 3: Write `MACHINE_BRIEFS`, add the file, run `pnpm art prompts`**

- [ ] **Step 4: Run them to see them pass**

Run: `pnpm vitest run tools/art/test && pnpm typecheck`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add tools/art art-prompts/02-machine.md
git commit -m "feat(art): machine art briefs and the 02-machine paste file"
```

---

### Task 3: Tavern briefs → `art-prompts/03-tavern.md`

**Files:**
- Create: `tools/art/src/briefs/tavern.ts`
- Modify: `tools/art/src/files.ts` (add `{ file: '03-tavern.md', palette: 'tavern', briefs: TAVERN_BRIEFS }`), generate `art-prompts/03-tavern.md`
- Test: `tools/art/test/tavern-briefs.test.ts`

**Interfaces:**
- Produces `TAVERN_BRIEFS: ArtBrief[]` in this order: `hero-tavern` (1:1, bust — the regular everyone knows, the tavern's unofficial boss), `hero-tavern-ability` (1:1, object — a raised tankard in a fist, cheering a comrade on), `tok-welcome` (3:2, object — 환영주, a welcome drink slid across the bar), then every card of `TAVERN` in set order (3:2).
- The same authoring rules as Task 2, with the gearworks rule replaced by: 건배 cards read as company and celebration, 팁 cards show coins changing hands, 취기 cards show bruised, roaring brawlers who look stronger for it; never gore, vomit or slapstick.

- [ ] **Step 1: Write the failing tests** — the same kinds as Task 2 against `TAVERN` and `03-tavern.md`, the tinker test replaced by:

```ts
it('stays clear of gore and slapstick words', () => {
  for (const b of TAVERN_BRIEFS) expect(`${b.subject} ${b.background}`, b.id).not.toMatch(/\b(blood|bloody|gore|vomit|corpse|puke)\b/i);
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
git add tools/art art-prompts/03-tavern.md
git commit -m "feat(art): tavern art briefs and the 03-tavern paste file"
```

---

### Task 4: Intake — pull, order, check and propose

**Files:**
- Create: `tools/art/src/intake/pull.ts`, `src/intake/order.ts`, `src/intake/check.ts`, `tools/art/mapping.json` (`{}`); add `pull`, `check` and `propose <file>` to `src/cli.ts`; add `UI_IMAGES` to `src/files.ts`
- Test: `tools/art/test/order.test.ts`, `test/check.test.ts`, `test/pull.test.ts`

**Interfaces:**
- Consumes: `PASTE_FILES`, `expectedImages` (Task 1).
- Produces:
  ```ts
  const UI_IMAGES: ExpectedImage[];   // the 01-frames items, in its order: frame-minion 2:3, frame-spell 2:3, frame-trap 2:3, frame-equipment 2:3, card-back 2:3, board 3:2, hero-frame 1:1, sheet-gems 3:2, sheet-marks 1:1, sheet-buttons 3:2, sheet-hud 3:2
  function pullInbox(repoRoot: string): string;   // git fetch origin art-inbox; replace <root>/.art-inbox with `git archive origin/art-inbox`; returns <root>/.art-inbox/uploads
  function uploadTime(name: string): number | null;   // ms since epoch parsed from a ChatGPT download name, else null
  function sortUploads(names: string[]): string[];    // by uploadTime ascending; names without a time after them, in name order
  type Mapping = Record<string, string>;              // upload file name -> image id (tools/art/mapping.json)
  interface CheckReport {
    assigned: { id: string; file: string; width: number; height: number }[];
    unassigned: string[];                                  // readable images not in the mapping, in sortUploads order
    missing: string[];                                     // ids of every PASTE_FILES image and UI_IMAGES with no assigned file
    wrongAspect: { id: string; file: string; ratio: number }[];   // |w/h − aspect| / aspect > 0.03
    tooSmall: { id: string; file: string }[];              // shorter side < 1000 px
    duplicates: [string, string][];                        // file pairs with dHash Hamming distance ≤ 4 (sortUploads order inside a pair)
    unreadable: string[];
  }
  function checkUploads(dir: string, mapping: Mapping): Promise<CheckReport>;
  function proposeMapping(report: CheckReport, images: ExpectedImage[]): Mapping;   // pairs report.unassigned (minus the later file of each duplicate pair) with the images of `images` still missing, both in order, as far as the shorter list goes
  ```
- `uploadTime` understands `ChatGPT Image 2026년 12월 12일 오후 03_12_45.png` (오전/오후 with a 12-hour clock: 오전 12 → 0 h, 오후 12 → 12 h, 오후 1–11 → 13–23 h) and `ChatGPT Image Dec 12, 2026, 03_12_45 PM.png`; any other name → null. Times are local wall-clock; only their order matters.
- A file is assigned when the mapping names it, or when its base name without extension equals an expected id exactly. Any extension sharp reads is accepted; `README.md` is ignored. dHash: resize to 9×8 greyscale with sharp, compare adjacent pixels per row → 64 bits.
- CLI: `pnpm art pull` extracts the inbox; `pnpm art check` pulls, checks, and prints a Korean summary (`배정 N / 미배정 N / 아직 없음 N / 비율 틀림 N / 작음 N / 중복 N / 못 읽음 N`) and the files or ids of each non-empty group; `pnpm art propose <file>` (`01-frames.md`, `02-machine.md` or `03-tavern.md`) prints the proposed pairs as `<upload> -> <id>` and writes them to `.art-inbox/proposed.json`. Accepting a proposal (copying pairs into `mapping.json`) is done by hand after looking at the images, never by the tool.

- [ ] **Step 1: Write the failing tests** (image fixtures generated in a temp dir with sharp)

```ts
// order.test.ts
it('reads ChatGPT download times in Korean and English, 12-hour clock included', () => {
  const t = (n: string) => uploadTime(n)!;
  expect(t('ChatGPT Image 2026년 12월 12일 오전 12_05_00.png')).toBeLessThan(t('ChatGPT Image 2026년 12월 12일 오전 01_00_00.png'));
  expect(t('ChatGPT Image 2026년 12월 12일 오후 12_30_00.png')).toBeLessThan(t('ChatGPT Image 2026년 12월 12일 오후 01_10_00.png'));
  expect(t('ChatGPT Image Dec 12, 2026, 03_12_45 PM.png')).toBe(t('ChatGPT Image 2026년 12월 12일 오후 03_12_45.png'));
  expect(uploadTime('board.png')).toBeNull();
});
it('sorts uploads by time and puts untimed names last', () => {
  expect(sortUploads(['x.png', 'ChatGPT Image 2026년 12월 12일 오후 01_10_00.png', 'ChatGPT Image 2026년 12월 12일 오후 12_30_00.png']))
    .toEqual(['ChatGPT Image 2026년 12월 12일 오후 12_30_00.png', 'ChatGPT Image 2026년 12월 12일 오후 01_10_00.png', 'x.png']);
});
// check.test.ts — uploads: three timed 1536x1024 gradients A(12:01) B(12:02) C(12:03) where C is B re-encoded as JPEG q80 under a .png name;
// a timed 1024x1024 square S(12:04); tok-cog.png 1536x1024 (exact id); tiny.png 600x400 mapped to mc-auto-toolbox; broken.png (garbage bytes)
it('assigns by mapping and exact name, and reports the rest', async () => {
  const r = await checkUploads(dir, { 'tiny.png': 'mc-auto-toolbox', [S]: 'mc-cog-bomb' });
  expect(r.assigned.map(a => a.id).sort()).toEqual(['mc-auto-toolbox', 'mc-cog-bomb', 'tok-cog']);
  expect(r.unassigned).toEqual([A, B, C]);
  expect(r.wrongAspect.map(w => w.id)).toEqual(['mc-cog-bomb']);
  expect(r.tooSmall.map(t => t.id)).toEqual(['mc-auto-toolbox']);
  expect(r.duplicates).toEqual([[B, C]]);
  expect(r.unreadable).toEqual(['broken.png']);
});
it('proposes pairs in order, skipping the later duplicate', async () => {
  const r = await checkUploads(dir, {});
  expect(proposeMapping(r, [{ id: 'p1', aspect: '3:2' }, { id: 'p2', aspect: '3:2' }, { id: 'p3', aspect: '3:2' }])).toEqual({ [A]: 'p1', [B]: 'p2', [S]: 'p3' });
});
// pull.test.ts: a bare temp repo as origin with an art-inbox branch holding uploads/a.png → pullInbox(clone) returns <clone>/.art-inbox/uploads and a.png exists there.
```

- [ ] **Step 2: Run them to see them fail**

Run: `pnpm vitest run tools/art/test/order.test.ts tools/art/test/check.test.ts tools/art/test/pull.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implement `pull.ts`, `order.ts`, `check.ts`, `UI_IMAGES`, the empty `mapping.json` and the three CLI commands**

- [ ] **Step 4: Run them to see them pass**

Run: `pnpm vitest run tools/art/test && pnpm typecheck`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add tools/art
git commit -m "feat(art): pull the art inbox, order uploads, check and propose a mapping"
```

---

### Task 5: Intake — build game images

**Files:**
- Create: `tools/art/src/intake/key.ts`, `src/intake/build.ts`; add `build` to `src/cli.ts`
- Test: `tools/art/test/key.test.ts`, `test/build.test.ts`

**Interfaces:**
- Consumes: `checkUploads`, `Mapping`, `UI_IMAGES` (Task 4).
- Produces:
  ```ts
  interface Rect { x: number; y: number; w: number; h: number }
  function keyMagenta(input: Buffer): Promise<{ png: Buffer; width: number; height: number; alpha: Uint8Array }>;
  function findWindows(alpha: Uint8Array, width: number, height: number, minAreaRatio?: number): Rect[];   // transparent regions not touching the image edge, ≥ minAreaRatio (default 0.01) of the image, largest first
  function findPieces(alpha: Uint8Array, width: number, height: number): Rect[];  // opaque connected regions ≥ 0.2% of the image, sorted top-to-bottom by row (rows split where pieces' vertical spans do not overlap), then left-to-right
  function buildAll(dir: string, mapping: Mapping, outDir: string): Promise<BuildResult>;   // builds every assigned image by its id
  interface BuildResult { written: string[]; problems: string[] }
  // manifest at <outDir>/manifest.json, merged across runs:
  // { cards: Record<id, { file: string }>, frames: Record<id, { file: string; width: number; height: number; windows: Rect[] }>, pieces: Record<pieceId, { file: string; width: number; height: number }> }
  ```
- Keying: alpha ramps linearly from 0 where the RGB distance to (255, 0, 255) is ≤ 60 to 255 where it is ≥ 120 (soft edge). Despill: every pixel with alpha < 255 gets R and B each clamped to at most G + 60.
- Cards (every assigned id that is a card or token id): centre-crop to 4:3 (full height, trim the sides), resize to 640×480, WebP quality 82 → `<outDir>/cards/<id>.webp`. Hero portraits and hero-ability images: centre square, 512×512 → `<outDir>/cards/<id>.webp`.
- Frames (`frame-*`, `hero-frame`): key, then `windows = findWindows(...)`; a frame with no window → problem `창을 찾지 못함: <id>` and no output; otherwise keep full resolution, write `<outDir>/ui/<id>.png` (alpha) and record the manifest entry.
- `card-back`, `board`: no keying; card back 1024×1536 PNG → WebP quality 90; board resized to 1920 wide WebP quality 85.
- Sheets: key, `findPieces`; the piece count must equal the sheet's name list or the sheet gets problem `조각 수가 맞지 않음: <id> (<found>/<expected>)`; pieces are cropped with 4 px padding and written as `<outDir>/ui/<pieceId>.png`. Name lists: `sheet-gems` → `gem-common, gem-rare, gem-epic, gem-legendary`; `sheet-marks` → `mark-machine, mark-tavern, mark-undead, mark-beast, mark-arcane, mark-rogue, mark-neutral`; `sheet-buttons` → `button-end-turn, button-ability, button-menu`; `sheet-hud` → `coin, coin-spent, borrow-tally, hourglass, armor`.
- Per-theme colour grading of frames is not done here: the next plan decides it with the frame on screen.
- CLI `pnpm art build` pulls, checks (prints the Task 4 summary), builds every assigned image into `assets/game/`, prints written files and problems.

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
  const r = await buildAll(uploads, { 'ChatGPT Image 2026년 12월 12일 오후 03_12_45.png': 'mc-wandering-inventor' }, out);   // that upload is a 1536x1024 gradient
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
