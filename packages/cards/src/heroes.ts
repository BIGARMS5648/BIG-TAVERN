import type { HeroDef } from '@big-tavern/engine';
import { COG } from './tokens';

export const HEROES: HeroDef[] = [
  { id: 'hero-machine', name: '톱니 공방', faction: 'machine', abilityCost: 2, ability: { on: 'cast', do: [{ k: 'summon', card: COG }] } },
];
