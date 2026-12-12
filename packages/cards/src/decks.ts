/** Two copies of each id, in order. */
const twice = (ids: string[]): string[] => ids.flatMap((id) => [id, id]);

/**
 * 톱니 공방 starter: cheap windup and overheat machines with their enablers, a few card-draw spells,
 * three epics and every legendary once. Curve (cost: count): 1:8 2:10 3:5 4:2 5:3 6:2.
 */
const MACHINE_STARTER: string[] = [
  ...twice([
    'mc-desk-alarm-clock', 'mc-little-boiler', 'mc-auto-toolbox', 'mc-wind-the-spring', // 1
    'mc-sentry-automaton', 'mc-steam-mender', 'mc-cog-bomb', 'mc-rivet-gun-shot', 'mc-blueprint-bundle', // 2
    'mc-punchcard-calculator', 'mc-eccentric-clockmaker', // 3
    'mc-runaway-locomotive', // 5
  ]),
  'mc-chain-igniter', 'mc-brass-windup-knight', 'mc-high-pressure-boiler', // epics, 3 / 4 / 4
  'mc-unfinished-masterwork', 'mc-dawn-clock-tower', 'mc-phoenix-furnace', // legendaries, 5 / 6 / 6
];

/**
 * 선술집 단골 starter: cheap toast and tipsy minions, draw from the storyteller, a bouncer and a mercenary
 * to hold the board, three epics and every legendary once. Curve (cost: count): 1:6 2:8 3:9 4:3 5:1 6:1 7:1 9:1.
 */
const TAVERN_STARTER: string[] = [
  ...twice([
    'tv-pot-boy', 'tv-angry-drunk', 'tv-mug-toss', // 1
    'tv-busy-barmaid', 'tv-old-storyteller', 'tv-twin-brewers', 'tv-snake-wine-hunter', // 2
    'tv-wandering-bard', 'tv-pack-peddler', 'tv-bloody-nosed-brawler', 'tv-tavern-bouncer', // 3
    'tv-veteran-mercenary', // 4
  ]),
  'tv-firewater-sailor', 'tv-ledger-noble', 'tv-head-cook', // epics, 3 / 4 / 5
  'tv-one-eyed-brawl-king', 'tv-table-pounding-giant', 'tv-disguised-dragon', // legendaries, 6 / 7 / 9
];

export const STARTER_DECKS: Record<'machine-starter' | 'tavern-starter', { hero: string; cards: string[] }> = {
  'machine-starter': { hero: 'hero-machine', cards: MACHINE_STARTER },
  'tavern-starter': { hero: 'hero-tavern', cards: TAVERN_STARTER },
};
