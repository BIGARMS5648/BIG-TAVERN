import type { HeroDef } from '@big-tavern/engine';
import { COG } from './tokens';

export const HEROES: HeroDef[] = [
  { id: 'hero-machine', name: '톱니 공방', faction: 'machine', abilityCost: 2, ability: { on: 'cast', do: [{ k: 'summon', card: COG }] } },
  {
    id: 'hero-tavern', name: '선술집 단골', faction: 'tavern', abilityCost: 2,
    ability: { on: 'cast', target: 'chooseFriendlyMinion', do: [{ k: 'buff', atk: 2, hp: 0, untilTurnEnd: true }] },
  },
];
