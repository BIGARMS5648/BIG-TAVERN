import { describe, expect, it } from 'vitest';
import type { EffectDef, Tri } from '@big-tavern/sim';
import { STAGE1_FACTIONS, stage1Content, stage1Roster } from '../src/index';

const DRAFT_IDS = [
  'gw-gnome-mechanic', 'gw-goblin-sapper', 'gw-brass-inventor', 'gw-drill-rider', 'gw-gauntlet-girl', 'gw-walker-gunner',
  'ew-toad-warrior', 'ew-beetle-guard', 'ew-flytrap', 'ew-moss-witch', 'ew-bear-forester', 'ew-forest-wyvern',
  'ff-horned-axe', 'ff-north-brawler', 'ff-snow-bear', 'ff-crystal-wolf', 'ff-werewolf', 'ff-frost-troll',
  'ba-bouncer', 'ba-sewer-rat', 'ba-jester', 'ba-smuggler', 'ba-crow-fiend', 'ba-smuggler-boss',
];
const FRONT_JOBS = new Set(['shieldbearer', 'duelist', 'berserker', 'blademaster', 'commander']);
const FORBIDDEN = [
  '증강', '회전초밥', '전설이',
  '무한의 대검', '정령의 형상', '구인수의 격노검', '워모그', '가시갑옷', '가시 갑옷', '거인의 허리띠', '피바라기',
  'BF 대검', '곡궁', '쓸데없이 큰 지팡이', '여신의 눈물', '쇠사슬 조끼', '음전자 망토', '연습용 장갑', '뒤집개',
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
      }
    }
  });

  it('no forbidden term appears in the roster', () => {
    const all = strings(stage1Roster).map((s) => s.toLowerCase());
    for (const term of FORBIDDEN) expect(all.filter((s) => s.includes(term.toLowerCase())), term).toEqual([]);
  });

  it('back-line guests attack from range, front-line guests are melee or gun-armed', () => {
    for (const u of stage1Roster) {
      if (u.role === 'back') expect(u.stats.range, u.id).toBeGreaterThanOrEqual(2);
      else expect(u.stats.range, u.id).toBeLessThanOrEqual(u.id === 'gw-walker-gunner' ? 4 : 1);
    }
  });
});
