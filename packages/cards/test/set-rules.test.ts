import { describe, expect, it } from 'vitest';
import type { Ability, CardDef, TargetSpec } from '@big-tavern/engine';
import { ALL_CARDS } from '../src/index';

const CHOOSE: readonly TargetSpec[] = [
  'chooseAny', 'chooseEnemy', 'chooseMinion', 'chooseEnemyMinion', 'chooseFriendlyMinion', 'chooseFriendlyMachine',
];

/** Every target an ability names: its own and each effect's override. */
const targetsOf = (ab: Ability): TargetSpec[] =>
  [ab.target, ...ab.do.map((fx) => ('to' in fx ? fx.to : undefined))].filter((t): t is TargetSpec => t !== undefined);

/** The player picks a target only when playing a minion or casting a spell; traps and every other trigger resolve on their own. */
const picksAtPlayTime = (c: CardDef, ab: Ability): boolean =>
  (c.type === 'minion' && ab.on === 'play') || (c.type === 'spell' && ab.on === 'cast');

/** `<id> on <trigger>` for each ability that names a choose target where no choice is ever made. */
function chooseWithoutChoice(cards: CardDef[]): string[] {
  return cards.flatMap((c) => (c.abilities ?? [])
    .filter((ab) => !picksAtPlayTime(c, ab) && targetsOf(ab).some((t) => CHOOSE.includes(t)))
    .map((ab) => `${c.id} on ${ab.on}`));
}

describe('set rules over ALL_CARDS', () => {
  it('no whileDamaged keyword is shield or stealth (consumable keywords cannot be derived)', () => {
    const bad = ALL_CARDS.filter((c) => c.whileDamaged?.keywords?.some((k) => k === 'shield' || k === 'stealth')).map((c) => c.id);
    expect(bad).toEqual([]);
  });

  it('choose targets appear only where the player picks at play time', () => {
    expect(chooseWithoutChoice(ALL_CARDS)).toEqual([]);
  });

  it('the choose-target rule flags wake, death, attached and trap abilities', () => {
    const base = { name: 'x', faction: 'machine', rarity: 'common', cost: 1 } as const;
    const cards: CardDef[] = [
      { ...base, id: 'ok-play', type: 'minion', abilities: [{ on: 'play', target: 'chooseEnemyMinion', do: [{ k: 'damage', n: 1 }] }] },
      { ...base, id: 'ok-cast', type: 'spell', abilities: [{ on: 'cast', do: [{ k: 'damage', n: 1, to: 'chooseAny' }] }] },
      { ...base, id: 'bad-wake', type: 'minion', abilities: [{ on: 'wake', target: 'chooseEnemyMinion', do: [{ k: 'damage', n: 4 }] }] },
      { ...base, id: 'bad-death', type: 'minion', abilities: [{ on: 'death', do: [{ k: 'freeze', to: 'chooseEnemy' }] }] },
      { ...base, id: 'bad-part', type: 'equipment', equip: { atk: 1, hp: 1, part: true }, abilities: [{ on: 'attached', target: 'chooseFriendlyMachine', do: [{ k: 'windDown', n: 1 }] }] },
      { ...base, id: 'bad-trap', type: 'trap', trap: 'enemyAttacks', abilities: [{ on: 'cast', target: 'chooseEnemyMinion', do: [{ k: 'destroy' }] }] },
    ];
    expect(chooseWithoutChoice(cards)).toEqual(['bad-wake on wake', 'bad-death on death', 'bad-part on attached', 'bad-trap on cast']);
  });
});
