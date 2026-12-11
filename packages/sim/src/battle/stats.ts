import type { ContentDb, StatBlock, UnitDef } from '../content/types';
import { mulBp } from '../core/math';
import { STAR_MULT_BP } from '../rules';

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
  const effMilli = Math.floor((s.asMilli * (10000 + s.asBp)) / 10000);
  return Math.max(4, Math.floor(20000 / Math.max(1, effMilli)));
}
