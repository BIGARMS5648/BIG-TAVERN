import type { ContentDb, ContentInput, EffectDef, UnitDef } from './types';

export class ContentError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ContentError';
  }
}

export function recipeKey(a: string, b: string): string {
  return a < b ? `${a}+${b}` : `${b}+${a}`;
}

function checkTri(value: unknown, where: string): void {
  if (!Array.isArray(value) || value.length !== 3) {
    throw new ContentError(`${where}: expected 3 values, one per star`);
  }
}

function checkEffect(e: EffectDef, where: string, unitIds: Set<string>): void {
  switch (e.kind) {
    case 'damage':
    case 'heal':
    case 'shield':
    case 'buff':
    case 'chain':
      checkTri(e.amount.base, `${where}: amount.base`);
      if (e.kind === 'chain') checkTri(e.bounces, `${where}: bounces`);
      break;
    case 'stun':
      checkTri(e.ticks, `${where}: ticks`);
      break;
    case 'summon':
      checkTri(e.count, `${where}: count`);
      if (!unitIds.has(e.unitId)) throw new ContentError(`${where}: unknown summon unit ${e.unitId}`);
      break;
    case 'mana':
      checkTri(e.amount, `${where}: amount`);
      break;
    case 'leap':
      break;
  }
}

function collect<T>(list: T[], keyOf: (t: T) => string, label: string): Record<string, T> {
  const out: Record<string, T> = {};
  for (const t of list) {
    const k = keyOf(t);
    if (Object.hasOwn(out, k)) throw new ContentError(`duplicate ${label} ${k}`);
    out[k] = t;
  }
  return out;
}

export function buildContentDb(input: ContentInput): ContentDb {
  const units = collect(
    input.units.map((u): UnitDef => ({ ...u, stats: { ...u.stats, ap: u.stats.ap ?? 100 } })),
    (u) => u.id,
    'unit',
  );
  const traits = collect(input.traits, (t) => t.id, 'trait');
  const items = collect(input.items, (i) => i.id, 'item');
  const creepTeams = collect(input.creepTeams, (c) => c.key, 'creep team');
  const unitIds = new Set(Object.keys(units));

  for (const u of Object.values(units)) {
    if (u.kind === 'guest' && !(Number.isInteger(u.cost) && u.cost >= 1 && u.cost <= 5)) {
      throw new ContentError(`unit ${u.id}: cost ${u.cost} outside 1..5`);
    }
    for (const t of u.traits) {
      if (!Object.hasOwn(traits, t)) throw new ContentError(`unit ${u.id}: unknown trait ${t}`);
    }
    u.skill.effects.forEach((e, i) => checkEffect(e, `unit ${u.id} effect ${i}`, unitIds));
  }

  for (const t of Object.values(traits)) {
    for (const [name, arr] of Object.entries(t.params)) {
      if (arr.length !== t.breakpoints.length) {
        throw new ContentError(`trait ${t.id}: param ${name} length ${arr.length} != ${t.breakpoints.length} breakpoints`);
      }
    }
  }

  for (const c of Object.values(creepTeams)) {
    for (const cu of c.units) {
      if (!unitIds.has(cu.unitId)) throw new ContentError(`creep team ${c.key}: unknown unit ${cu.unitId}`);
    }
  }

  const recipe: Record<string, string> = {};
  for (const item of Object.values(items)) {
    if (item.kind === 'component') {
      if (item.from !== undefined) throw new ContentError(`item ${item.id}: component must not have from`);
      continue;
    }
    if (item.from === undefined) throw new ContentError(`item ${item.id}: completed item needs from`);
    for (const f of item.from) {
      const src = Object.hasOwn(items, f) ? items[f] : undefined;
      if (src === undefined) throw new ContentError(`item ${item.id}: unknown item ${f}`);
      if (src.kind !== 'component') throw new ContentError(`item ${item.id}: ${f} is not a component`);
    }
    const key = recipeKey(item.from[0], item.from[1]);
    if (Object.hasOwn(recipe, key)) throw new ContentError(`item ${item.id}: duplicate recipe ${key}`);
    recipe[key] = item.id;
  }

  const components = Object.values(items)
    .filter((i) => i.kind === 'component')
    .map((i) => i.id)
    .sort();

  const guestsByCost: string[][] = [[], [], [], [], []];
  for (const u of Object.values(units)) {
    if (u.kind === 'guest') guestsByCost[u.cost - 1]?.push(u.id);
  }
  for (const g of guestsByCost) g.sort();

  return { units, traits, items, recipe, components, guestsByCost, creepTeams };
}
