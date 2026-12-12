/** Two copies of each id, in order. */
const twice = (ids: string[]): string[] => ids.flatMap((id) => [id, id]);

/**
 * 톱니 공방 starter: all three archetypes. 조립 (4 part types x2 plus frames and the legendary masterwork),
 * 태엽 (cheap windup machines with their enablers), 과열 (boilers and bombs), plus core removal and tools.
 * Curve (cost: count): 1:8 2:11 3:6 4:2 5:1 6:2. Archetypes: build 9, windup 10, overheat 6, core 5.
 */
const MACHINE_STARTER: string[] = [
  ...twice([
    'mc-spyglass-lens', 'mc-desk-alarm-clock', 'mc-little-boiler', 'mc-auto-toolbox', // 1
    'mc-copper-shield-plate', 'mc-prototype-one', 'mc-sentry-automaton', 'mc-cog-bomb', 'mc-steam-mender', // 2
    'mc-spiral-drill', 'mc-punchcard-calculator', 'mc-eccentric-clockmaker', // 3
  ]),
  'mc-rivet-gun-shot', // 2
  'mc-brass-windup-knight', 'mc-high-pressure-boiler', // epics, 4
  'mc-unfinished-masterwork', 'mc-dawn-clock-tower', 'mc-phoenix-furnace', // legendaries, 5 / 6 / 6
];

/**
 * 선술집 단골 starter: 건배 (pot boys, barmaids, bards), 팁 (jars, peddlers, high rollers, ledger noble)
 * and 취기 (drunks, snake-wine hunters, brawlers), with a storyteller and bouncers as core.
 * Curve (cost: count): 0:2 1:4 2:8 3:9 4:3 5:1 6:1 7:1 9:1. Archetypes: toast 10, tip 8, tipsy 8, core 4.
 */
const TAVERN_STARTER: string[] = [
  ...twice([
    'tv-tip-jar', // 0
    'tv-pot-boy', 'tv-angry-drunk', // 1
    'tv-busy-barmaid', 'tv-twin-brewers', 'tv-snake-wine-hunter', 'tv-old-storyteller', // 2
    'tv-wandering-bard', 'tv-pack-peddler', 'tv-bloody-nosed-brawler', 'tv-tavern-bouncer', // 3
    'tv-high-roller', // 4
  ]),
  'tv-firewater-sailor', 'tv-ledger-noble', 'tv-head-cook', // epics, 3 / 4 / 5
  'tv-one-eyed-brawl-king', 'tv-table-pounding-giant', 'tv-disguised-dragon', // legendaries, 6 / 7 / 9
];

export const STARTER_DECKS: Record<'machine-starter' | 'tavern-starter', { hero: string; cards: string[] }> = {
  'machine-starter': { hero: 'hero-machine', cards: MACHINE_STARTER },
  'tavern-starter': { hero: 'hero-tavern', cards: TAVERN_STARTER },
};
