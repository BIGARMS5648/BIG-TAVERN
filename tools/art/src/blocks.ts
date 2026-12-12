import type { Palette, PaletteId, Shot } from './types';

export const PALETTES: Record<PaletteId, Palette> = {
  machine: { rim: 'warm', text: 'Brass, copper, blackened iron and oiled oak; amber furnace glow against soot-dark shadows.' },
  tavern: { rim: 'warm', text: 'Honey-coloured candlelight and hearth fire, worn oak, pewter and deep red wine tones; warm and lived-in.' },
  undead: { rim: 'cold', text: 'Moonlit grey-blue and bone white, with pale blue soul-fire as the only strong light; cold mist.' },
  beast: { rim: 'warm', text: 'Deep forest greens, earthy browns and storm-grey sky, lit by low golden sunlight.' },
  arcane: { rim: 'cold', text: 'Midnight indigo and violet with crisp cyan-white spell light; starlit stone.' },
  rogue: { rim: 'cold', text: 'Wet cobblestone and smoky teal shadows, lit by a single lantern of sickly yellow light.' },
  neutral: { rim: 'warm', text: 'Earthy crossroads tones at dusk, balanced warm lamplight and cool evening shadow.' },
};

/** Proper names only, so ordinary words such as blizzard, riot or valve stay usable. */
export const BANNED_WORDS: string[] = [
  'hearthstone', 'warcraft', 'blizzard entertainment', 'magic: the gathering', 'mtg', 'wizards of the coast',
  'yu-gi-oh', 'konami', 'league of legends', 'riot games', 'teamfight tactics', 'dota', 'valve corporation',
  'gwent', 'legends of runeterra', 'marvel snap', 'disney', 'pixar', 'ghibli', 'artstation', 'greg rutkowski',
  'in the style of',
];

/** Id prefixes of the cards in the repo; later sets append their own. */
export const CARD_ID_PREFIXES = ['mc', 'tv', 'tok', 'hero', 'sys'] as const;

export const SHOT_LINES: Record<Exclude<Shot, 'object' | 'scene'>, string> = {
  bust: 'head-and-shoulders shot.',
  waist: 'waist-up medium shot from a slightly low angle, to give a sense of weight.',
  knee: 'knee-up medium shot from a slightly low angle, to give a sense of weight.',
  full: 'full-body shot with the feet visible, from a slightly low angle.',
};

export const HOW_TO_WORK = [
  'Make exactly one image per number. Never combine two numbers in one image.',
  'Do not ask me questions, do not describe or summarise the images, and do not wait for my confirmation. After each image, go straight on to the next number.',
  'If you have to stop, stop after a finished image. When I write "continue" or "계속", carry on with the next number.',
  'Every image follows the shared style, world and rules below exactly. Only each item\'s own lines change.',
];

export const STYLE_TEMPLATE =
  'Premium cel-shaded fantasy illustration in a mature graphic-novel look. Confident dark ink outlines of varying weight. Two-to-three-step toon shading with soft ramps between the steps. Flat graphic colour areas with a few painted texture accents. A {rim} rim light separates the {focus} from a darker, simplified background. Heavy, solid forms. Not cute, not chibi, not anime.';

export const WORLD =
  'An original fantasy world of crossroads taverns, guilds and steam-and-clockwork workshops. Late-medieval fantasy with early steam technology. No modern objects.';

export const CARD_ART_RULES = [
  'No text, letters, numbers, logos, watermark or signature.',
  'No border, frame, card layout, comic panels, speech bubbles or user interface.',
  'Hands, faces and equipment anatomically and structurally correct.',
  'Avoid cluttered, meaningless ornament.',
  'Unless an item says otherwise: one clear focal subject, centred, fully inside the middle 70% of the image, with background visible on every side; the illustration fills the whole image edge to edge.',
];
