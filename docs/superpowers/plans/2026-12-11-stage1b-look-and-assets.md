# Stage 1B: Look Checkpoints, Asset Pipeline and Stage-1 Roster — Implementation Plan

> **For agentic workers:** This plan is executed by the controller session itself (executing-plans style), because most steps end in a visual judgment or a user checkpoint. Research and tooling steps may be delegated to subagents with a narrow brief. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Get the user's approval on the three looks the spec says must be approved before any screen is built (HUD skin, board treatment, stage-1 unit models), and produce the asset pipeline and the ~20-guest stage-1 roster that plan 1C will put on screen.

**Architecture:** Mocks are throwaway pages in the scratchpad, rendered with Playwright (Chromium is pre-installed) and judged by screenshots through a render → defect list → fix → re-render loop before the user sees anything. Only approved results and the pipeline code enter the repo: `tools/assets` (Node + three.js, or headless Blender if the retarget trial says so), `assets/manifest.json`, processed `.glb` files, and the stage-1 roster in `packages/content`.

**Tech Stack:** three 0.187, Node 22 + tsx, `@gltf-transform/*` for glTF processing, Playwright/Chromium for screenshots, Python 3 + Pillow for contact sheets (scratch only).

**Spec:** `docs/superpowers/specs/2026-12-11-big-tavern-autochess-design.md` (§7.3 roster rules, §8 screen, §9 asset pipeline, §11 quality, §12 stage 1, §14 open items).

## Global Constraints

- Free assets only; login-required sources are allowed. Licences: CC0, CC-BY, CC-BY-SA, OGA-BY, CC-BY-NC. Never ND, never "no redistribution" licences (the repo is public), never Mixamo, never fan art or characters from existing works, never assets ripped from commercial games.
- Never draw anything beyond basic geometry. Allowed in code (user answer "나", 2026-12-11): flat translucent panels, 1–2px hairlines, hexagon outlines and fills, one 4px chamfer, plain bars — no gradients, shadows, procedural vignettes or drawn bevels. Icons, ornaments, textures, portraits, card art and fonts are always assets. Allowed processing: crop, resize, recolour, combine pieces, glow/outline/toon shaders on assets, particles from asset textures. If a slot has no asset, leave it visibly empty and say so.
- HUD direction (confirmed 2026-12-11, "확정"): the modern v3 mock — navy translucent panels, brass hairlines on main panels, hex trait badges, full-bleed portrait shop cards with cost-tier borders, Pretendard with tabular numerals; contrast ≥ 8:1 for names/numbers and ≥ 5.5:1 for labels on rendered pixels. See spec §14.
- Art bar: stylized hand-painted look at the level of a top commercial auto-battler; unified and weighty; not cute, not low-poly, not realistic scans, nothing that reads as AI-generated. Rejected before: KayKit/Quaternius-style chunky models, 2000s RTS models, realistic sculpts, the hand-made CSS HUD, Ravenmore glossy icons and card frame, JardsonJean metal frame.
- Unit treatment (approved: "카툰렌더링 좋다"): `reference/look-prototype/unit.js` — 4-step toon ramp, inverted-hull ink outline, warm rim light — identical on every unit.
- Shop cards and unit info panels may show renders of the toon-treated models (user answer "2a").
- Model reuse (user answer "1b"): last resort after requesting packs; one model for at most 2 guests, only across different factions or costs, with clearly changed colour and weapon/props.
- Unit model budget: ≤ 15,000 triangles, textures ≤ 1024², processed file ≤ 1.5 MB; required clips idle, move, attack (≥1), death; optional cast, hit, victory. Standard clip names: idle, move, attack, cast, hit, death, victory.
- Every asset gets a manifest entry: source URL, author, licence, changes made, where used. CC-BY attribution is mandatory and feeds the credits screen.
- Never label an asset as fitting a theme it does not visibly read as.
- Screenshots for every screen check: PC 1920×1080 and phone landscape 844×390. The user only sees results that went through the self-improvement loop.
- Downloads are untrusted: each in its own new directory; scripts elsewhere; Python with `-I`. User-Agent `asset-research/1.0`; no personal details in any request.
- All user-facing text in Korean. No TFT-specific names.
- Stage-1 factions (plan 1A implements their trait code): gearworks 톱니 공방, elderwood 천년 숲, frostfang 서리 송곳니, backalley 뒷골목 노름판. Elderwood replaced oathbound on 2026-12-11 after the ten-faction model survey (user: "그렇게해" to switching to better-supplied factions); starspire 성좌 마탑 is the fallback if backalley's contact sheet is rejected.

## Review Focus

- A HUD mock that only works at 1920×1080: the phone landscape layout (844×390) must keep the board readable and every control reachable by thumb.
- A UI kit that covers most pieces but not all: missing pieces must be shown as gaps and reported, never drawn.
- Models whose clips exist but are broken (foot sliding, T-pose frame, root motion drifting off the hex): check clips by playing them, not by listing names.
- Retargeted animation on a model with non-standard proportions (very short legs, huge weapon): check silhouettes in the contact sheet, not only the skeleton mapping.
- Licence drift: a Sketchfab model whose licence changed or whose author marks it fan art — re-check the page at download time and record the licence string in the manifest.

---

### Task 1: UI kit and Korean font survey

- [x] Delegate a survey of free UI kits on reachable hosts (opengameart, kenney, GitHub, Wikimedia) and manual-download candidates (itch.io etc.), scored on 18 HUD pieces, with contact sheets and licence quotes; and 3–5 OFL Korean fonts with a specimen sheet. Output: `scratchpad/1b/ui-survey/REPORT.md`.
- [x] Read the sheets myself; keep the 2–3 kits that can carry the whole HUD. If no reachable kit clears the bar, prepare a pack list with links for the user to download by hand (asset-sourcing rule 3a) and ask.

### Task 2: HUD mock (checkpoint A)

- [x] Build the §8.2 layout once as a mock page fed by fixed sample data (round 2-3 combat, 18 s, 4 traits, 8 players, 5 shop cards with model renders, bench of 9, level 5, 37 coins), skinnable per kit.
- [x] Skin it with each shortlisted kit + font pair, over the same board screenshot.
- [x] Loop: screenshot PC and phone → defect list (alignment, number sockets centred, legibility at phone size, missing pieces, anything drawn) → fix → re-screenshot, until clean.
- [x] Show the user the candidates side by side (PC + phone each) with kit names, licences and gaps. Record the choice in the design doc §14 and in the manifest.

### Task 3: Board treatment pair (checkpoint B)

- [x] Rebuild the prototype tavern scene (table, board, props from Poly Haven CC0) in two versions: (i) realistic PBR as in the prototype, (ii) the same assets with a light version of the unit treatment (toon ramp + thin outline).
- [x] Same camera, same units, same lighting; PC screenshots; loop until both are at their best.
- [x] Show both to the user; record the choice in §14.

### Task 4: Model supply and retarget trial

- [x] Inventory the 31 downloaded Sketchfab models (re-download from `reference/look-prototype/units.json` if scratch was wiped): clips, triangle count, texture sizes, licence, which stage-1 faction each visibly reads as (or none).
- [x] Search Sketchfab (API, licence filter) for more animated stylized candidates per stage-1 faction until each faction has ≥ 7 candidates, ≥ 2 of them non-humanoid. Exclude fan art.
- [x] Retarget trial: put the CC0 Universal Animation Library clips on 2 humanoid candidates without clips, once with a Node three.js retarget and once with headless Blender (`bpy` wheel), and compare by rendered frames. Pick one; record why.
  - Decision (2026-12-11): Node + three.js. World-rotation bone map with per-bone rest correction, two-bone foot IK and a floor clamp. Both methods gave the same frames (within 0.5°) on Steampunk Character (ljungman) and Druke (Zorry), but the Node route takes about 1.2 s per model and adds no dependency. The Blender route needs a 1.1 GB Python 3.13-only venv (GPL), its own glTF export lost spec-gloss materials and collapsed Biped rigs, and it hid rest-pose bugs. Foot slip after planting matches the source clips (about 14%). Known limits: models without finger bones keep open hands; horned heads can prop up a death pose. Task 5 reuses this logic (bone maps for Rigify DEF-*, Unreal, HumanIK and Biped names).
  - Supply after the strict re-check: elderwood and frostfang each have 9 usable (3 non-humanoid). Backalley has 9 usable, but only 1 is non-humanoid. Gearworks has 9 on paper, but all 5 ready models are VGDC uploads whose Sketchfab field says CC-BY while every description says "Free for personal use". Under the spec's "unclear licence" rule that leaves 4 humanoid retargets and no non-humanoid. These went to the user as the pack request below.
- [x] If a faction cannot reach 5 usable guests, prepare a pack request (links, licences) for the user before using the reuse rule.
  - User decisions (2026-12-12, "추천안대로 진행"): (1) the five VGDC/MooKorea robots are excluded (unclear licence). (2) Gearworks is filled with the borderline steam machines that lack clips (Steampunk Mech by erictheblock, Steampunk Spiderbot by s4306270, Sphere Bot Rusty by dennish2010 [CC-BY-NC]; SteamBot by Meleagors as a spare). Their missing attack (and death, if missing) clips are made in code as whole-body keyframe motion; the faction contact sheet (checkpoint C) decides whether they pass. (3) Backalley's second non-humanoid: check the CC0 "Evil Giant Rat" from opengameart and use it if it fits.
- [x] Follow-up: inspect the gearworks machines' takes (usable idle/move time ranges), prototype the code-made attack and death motions on them, and convert and check the Evil Giant Rat (.blend → glb with scripts disabled). Output feeds Task 5c.

### Task 5: `tools/assets` pipeline (in repo, TDD)

- [x] `tools/assets` package: `normalize` (height class small/normal/large/huge, feet at y = 0, facing +Z), `renameClips` (per-model map from the manifest), `prune`, texture resize ≤ 1024 + compression, mesh compression, `budget` check; CLI `pnpm assets build <id>`.
- [x] `assets/manifest.json` schema + validation test (required fields, licence whitelist, clip map covers the 4 required clips).
- [x] Tests on a small CC0 sample model checked into `tools/assets/test/fixtures/`.
- [x] Clip map entries can name a time range inside a take (`{ take, start, end }`), for models whose clips come as one long take.
- [x] 5b: a `retarget` step that ports the Task 4 Node + three.js retarget (bone maps for Rigify DEF-*, Unreal, HumanIK and Biped names; per-bone rest correction; two-bone foot IK; floor clamp) and applies the CC0 Universal Animation Library clips named in the manifest.
- [x] 5c: a `synthClips` step for models without an attack or death clip (user-approved 2026-12-12 for gearworks): whole-body keyframe tracks on the root node (attack: wind-up, lunge toward +Z and recoil; death: roll about the bounds centre and come to rest on the floor, optional flip onto the back), parameters per model in the manifest, and a `synth` flag so the credits and the contact sheet can tell them apart.

### Task 6: Faction contact sheets (checkpoint C)

- [x] For each stage-1 faction, render one sheet: every candidate toon-treated at the same scale on a hex, idle and attack frames, name/author/licence under each. (2026-12-12: every candidate built through `tools/assets` at normal limits; one shared camera for all four sheets.)
- [x] My defect pass per §9.5: unity of style, weight, reads as the faction, clips healthy. Drop or replace failures, re-render. (Two rounds. Tool defects found on the way were fixed in Task 5d. frost-predator dropped: its rig and animation alone exceed 1.5 MB.)
- [x] Show the user the four sheets; get approval per faction (never skip — three looks were rejected before). (2026-12-12. Gearworks: the user rejected bare machines — "고블린들이 기계를 다루는 땜장이 느낌" — then widened it to any species that reads as a tinkerer, approved the goblin+drill-machine and goblin+mech combinations, and approved a code-made rider lean. Resemblance to other games' characters is fine; only fan art of one specific character is out. On the four final sheets and the open questions the user answered "너 알아서 해"; the picks below are my rulings.)

Rulings after checkpoint C (2026-12-12, user: "너 알아서 해"):
- Six guests per faction, not five: faction breakpoints are 2/4/6 (`packages/content/src/traits.ts`) and spec §7.3 says about six per faction.
- gearworks: Ara (SmugglersStudio), goblin driving the Goblin Azerite Excavator (combination), Steampunk Character (ljungman), 3DRT goblin sapper, goblin gunner on the Steampunk Mech (combination), He Gnome Clockwork-Mechanic male (milakpro). The two combinations are the faction's two non-humanoids. Masterwork summon: Combat Steampunk Robot. Reserves: the female gnome mechanic, the Steampunk Spiderbot.
- elderwood: Witch, Toad Warrior, Forester, Pteran (humanoid beetle), Plant Monster, Magic Forest Dragon. Reserves: Deer, Hawley the Archer, Mushroom Warrior.
- frostfang: Bear (cel shading), Frost Troll, Werewolf Stylized Animated, Stylized viking, Magic Wolf, Girl barbarian. Reserves: Stylized Nightmarish Werewolf, armoured Werewolf.
- backalley: Old Veteran, Jester, Pirate Captain, Nautical Adventurer, Big bad Crow, Evil Giant Rat (fit on its length, larger class). The crow-fiend counts as non-humanoid (beast head and wings). Reserves: Human Male Assassin, Goblin (bagatir). The indieptr goblin is not a backalley guest: its body is already used by the two gearworks combinations (reuse cap 2).
- Code-made whole-body death (the tool's `synth` death) is allowed for non-humanoid guests that have no death clip: Plant Monster, Magic Wolf, Big bad Crow.

### Task 7: Stage-1 roster

- [x] 7a (tools, TDD): a `combine` step in `tools/assets` that seats a rider unit on a node or bone of a machine unit (offset, rotation, scale), plays the rider's and the machine's clips together under the standard names, adds the approved code-made rider lean on attack and spin of a named machine part, and fits the combined file to the budget; plus clip grounding so no clip's lowest point goes below the floor and death clips can lock their horizontal drift.

- [x] Map approved models to 24 guests (6 per faction, see the rulings above): Korean name, cost (each faction ≥ 3 cost tiers, front and back present), jobs (every job on ≥ 2 guests), role, one skill from the plan-1A effect primitives with Korean text showing its numbers. Apply §7.3.
- [x] Add the roster to `packages/content` (alongside, not replacing, the `시험-` test roster that sim tests use), with the content tests extended to it.
- [x] Processed `.glb` files and manifest entries for every guest committed under `assets/`.
