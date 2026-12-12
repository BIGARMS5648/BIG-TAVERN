import { describe, expect, it } from 'vitest';
import type { EffectDef, Tri } from '@big-tavern/sim';
import { FORBIDDEN } from './forbidden';
import { FRONT_JOBS, STAGE1_FACTIONS, stage1Content, stage1Roster } from '../src/index';

const DRAFT_IDS = [
  'gw-gnome-mechanic', 'gw-goblin-sapper', 'gw-brass-inventor', 'gw-drill-rider', 'gw-gauntlet-girl', 'gw-walker-gunner',
  'ew-toad-warrior', 'ew-beetle-guard', 'ew-flytrap', 'ew-moss-witch', 'ew-bear-forester', 'ew-forest-wyvern',
  'ff-horned-axe', 'ff-north-brawler', 'ff-snow-bear', 'ff-crystal-wolf', 'ff-werewolf', 'ff-frost-troll',
  'ba-bouncer', 'ba-sewer-rat', 'ba-jester', 'ba-smuggler', 'ba-crow-fiend', 'ba-smuggler-boss',
];
const HANGUL = /[가-힣]/;

function strings(v: unknown, out: string[] = []): string[] {
  if (typeof v === 'string') out.push(v);
  else if (Array.isArray(v)) for (const x of v) strings(x, out);
  else if (v !== null && typeof v === 'object') {
    for (const [k, x] of Object.entries(v)) {
      out.push(k);
      strings(x, out);
    }
  }
  return out;
}

/** Every star-tier triple an effect carries, as shown in the skill text (adBp amounts show as percent). */
function tiers(e: EffectDef): Tri[] {
  switch (e.kind) {
    case 'damage':
    case 'heal':
    case 'shield':
    case 'buff':
    case 'chain':
      return [e.amount.scale === 'adBp' ? (e.amount.base.map((n) => n / 100) as Tri) : e.amount.base, ...(e.kind === 'chain' ? [e.bounces] : [])];
    case 'stun':
      return [e.ticks];
    case 'summon':
      return [e.count];
    case 'mana':
      return [e.amount];
    case 'leap':
      return [];
  }
}

describe('stage-1 roster', () => {
  const db = stage1Content();

  it('has the 24 drafted guests, 6 per faction', () => {
    expect(stage1Roster.map((u) => u.id)).toEqual(DRAFT_IDS);
    expect(new Set(stage1Roster.map((u) => u.id)).size).toBe(24);
    for (const u of stage1Roster) expect(u.kind).toBe('guest');
    for (const f of STAGE1_FACTIONS) expect(stage1Roster.filter((u) => u.traits[0] === f).length, f).toBe(6);
  });

  it('each faction spans 3+ costs and both lines', () => {
    for (const f of STAGE1_FACTIONS) {
      const us = stage1Roster.filter((u) => u.traits[0] === f);
      expect(new Set(us.map((u) => u.cost)).size, f).toBeGreaterThanOrEqual(3);
      expect(us.some((u) => u.role === 'front'), f).toBe(true);
      expect(us.some((u) => u.role === 'back'), f).toBe(true);
    }
  });

  it('every job is on 2+ guests and every trait exists', () => {
    const jobs = Object.values(db.traits).filter((t) => t.kind === 'job');
    for (const j of jobs) expect(stage1Roster.filter((u) => u.traits.includes(j.id)).length, j.id).toBeGreaterThanOrEqual(2);
    for (const u of stage1Roster) for (const t of u.traits) expect(db.traits[t], `${u.id}:${t}`).toBeDefined();
  });

  it('role follows the job rule', () => {
    for (const u of stage1Roster) {
      const front = u.traits.slice(1).some((t) => FRONT_JOBS.has(t));
      expect(u.role, u.id).toBe(front ? 'front' : 'back');
    }
  });

  it('content builds and summons name real summon units', () => {
    for (const u of stage1Roster) {
      expect(db.units[u.id]).toBeDefined();
      for (const e of u.skill.effects) {
        if (e.kind === 'summon') expect(db.units[e.unitId]?.kind, u.id).toBe('summon');
      }
    }
  });

  it('names and skill texts are Korean and show their star-tier numbers', () => {
    for (const u of stage1Roster) {
      expect(HANGUL.test(u.name), u.id).toBe(true);
      expect(HANGUL.test(u.skill.name), u.id).toBe(true);
      expect(HANGUL.test(u.skill.text), u.id).toBe(true);
      expect(u.skill.effects.length, u.id).toBeGreaterThan(0);
      for (const e of u.skill.effects) {
        for (const tri of tiers(e)) expect(u.skill.text, `${u.id} ${tri.join('/')}`).toContain(tri.join('/'));
        if (e.kind === 'shield' || e.kind === 'buff') expect(u.skill.text, `${u.id} ticks`).toContain(`${e.ticks}틱`);
      }
    }
  });

  it('no forbidden term appears in the roster', () => {
    const all = strings(stage1Roster).map((s) => s.toLowerCase());
    for (const term of FORBIDDEN) expect(all.filter((s) => s.includes(term.toLowerCase())), term).toEqual([]);
  });

  it('each guest has its expected attack range', () => {
    // Melee 1; ranged 3-4; documented exceptions: bite attackers (sages) at 2, the walker gunner (a gun-armed front liner) at 4,
    // throwers and casters at 3, the bear forester (melee commander) at 1.
    const expected: Record<string, number> = {
      'gw-gnome-mechanic': 1, 'gw-goblin-sapper': 3, 'gw-brass-inventor': 4, 'gw-drill-rider': 1, 'gw-gauntlet-girl': 3, 'gw-walker-gunner': 4,
      'ew-toad-warrior': 1, 'ew-beetle-guard': 1, 'ew-flytrap': 2, 'ew-moss-witch': 3, 'ew-bear-forester': 1, 'ew-forest-wyvern': 4,
      'ff-horned-axe': 1, 'ff-north-brawler': 1, 'ff-snow-bear': 1, 'ff-crystal-wolf': 2, 'ff-werewolf': 1, 'ff-frost-troll': 1,
      'ba-bouncer': 1, 'ba-sewer-rat': 1, 'ba-jester': 3, 'ba-smuggler': 4, 'ba-crow-fiend': 1, 'ba-smuggler-boss': 1,
    };
    expect(Object.keys(expected).sort()).toEqual([...DRAFT_IDS].sort());
    for (const u of stage1Roster) expect(u.stats.range, u.id).toBe(expected[u.id]);
  });

  it('no two guests share the same skill effects', () => {
    const seen = new Map<string, string>();
    for (const u of stage1Roster) {
      const key = JSON.stringify(u.skill.effects);
      expect(seen.get(key), `${u.id} duplicates ${seen.get(key)}`).toBeUndefined();
      seen.set(key, u.id);
    }
  });
});
