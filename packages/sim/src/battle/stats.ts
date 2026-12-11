import type { ContentDb, StatBlock, UnitDef } from '../content/types';
import { BP, mulBp } from '../core/math';
import { ATTACK_INTERVAL_NUMERATOR, MIN_ATTACK_INTERVAL_TICKS, STAR_MULT_BP } from '../rules';

export type Stats = StatBlock & { asBp: number };

export function deriveStats(
  def: UnitDef,
  star: 1 | 2 | 3,
  items: readonly string[],
  db: ContentDb,
): Stats {
  const mult = STAR_MULT_BP[star - 1] as number;
  const s: Stats = {
    ...def.stats,
    hp: mulBp(def.stats.hp, mult),
    ad: mulBp(def.stats.ad, mult),
    asBp: 0,
  };
  for (const id of items) {
    const item = db.items[id];
    if (!item) throw new Error(`deriveStats: unknown item id "${id}"`);
    const st = item.stats;
    s.hp += st.hp ?? 0;
    s.ad += st.ad ?? 0;
    s.ap += st.ap ?? 0;
    s.armor += st.armor ?? 0;
    s.mr += st.mr ?? 0;
    s.asBp += st.asBp ?? 0;
    s.startMana += st.startMana ?? 0;
    s.critBp += st.critBp ?? 0;
    s.critDmgBp += st.critDmgBp ?? 0;
  }
  return s;
}

export function attackIntervalTicks(s: Stats): number {
  const effMilli = Math.floor((s.asMilli * (BP + s.asBp)) / BP);
  return Math.max(MIN_ATTACK_INTERVAL_TICKS, Math.floor(ATTACK_INTERVAL_NUMERATOR / Math.max(1, effMilli)));
}
