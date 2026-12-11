import { describe, expect, it } from 'vitest';
import { recipeKey } from '@big-tavern/sim';
import type { EffectDef } from '@big-tavern/sim';
import { baseContent, STAGE1_FACTIONS } from '../src/index';
import { testContent, testRoster } from '../src/testing/test-roster';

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

describe('content', () => {
  const db = testContent();

  it('builds', () => {
    expect(Object.keys(db.units).length).toBe(20 + 3 + 3);
  });

  it('has 20 traits: 10 factions and 10 jobs', () => {
    const traits = Object.values(db.traits);
    expect(traits.length).toBe(20);
    expect(traits.filter((t) => t.kind === 'faction').length).toBe(10);
    expect(traits.filter((t) => t.kind === 'job').length).toBe(10);
  });

  it('implemented traits have params matching breakpoints; others have none', () => {
    for (const t of Object.values(db.traits)) {
      expect(t.breakpoints).toEqual([2, 4, 6]);
      if (t.implemented) {
        expect(Object.keys(t.params).length).toBeGreaterThan(0);
        for (const arr of Object.values(t.params)) expect(arr.length).toBe(t.breakpoints.length);
      } else {
        expect(t.params).toEqual({});
      }
    }
    const implementedFactions = Object.values(db.traits)
      .filter((t) => t.kind === 'faction' && t.implemented)
      .map((t) => t.id)
      .sort();
    expect(implementedFactions).toEqual([...STAGE1_FACTIONS].sort());
  });

  it('has 8 components and 36 completed items covering all pairs once', () => {
    expect(db.components.length).toBe(8);
    const completed = Object.values(db.items).filter((i) => i.kind === 'completed');
    expect(completed.length).toBe(36);
    const keys = new Set<string>();
    for (const c of completed) {
      const [a, b] = c.from ?? ['', ''];
      keys.add(recipeKey(a, b));
    }
    expect(keys.size).toBe(36);
    for (let i = 0; i < 8; i++) {
      for (let j = i; j < 8; j++) {
        const a = db.components[i] as string;
        const b = db.components[j] as string;
        expect(db.recipe[recipeKey(a, b)], `${a}+${b}`).toBeDefined();
      }
    }
  });

  it('stat-only items follow the 20% rule', () => {
    const stat = Object.values(db.items).filter((i) => i.kind === 'completed' && i.effect === null);
    const dd = db.items['archmage-hat'];
    expect(dd?.stats.ap).toBe(12 * 2 + 30);
    for (const it of stat) {
      if (it.id === 'archmage-hat' || it.id === 'duel-dagger') continue;
      const [a, b] = it.from as [string, string];
      const sa = db.items[a]?.stats ?? {};
      const sb = db.items[b]?.stats ?? {};
      const keys = new Set([...Object.keys(sa), ...Object.keys(sb)]) as Set<keyof typeof sa>;
      for (const k of keys) {
        const sum = (sa[k] ?? 0) + (sb[k] ?? 0);
        expect(it.stats[k], `${it.id}.${k}`).toBe(sum + Math.floor((sum * 20) / 100));
      }
    }
  });

  it('every job appears on at least 2 test units', () => {
    const jobs = Object.values(db.traits).filter((t) => t.kind === 'job');
    const guests = Object.values(db.units).filter((u) => u.kind === 'guest');
    expect(guests.length).toBe(20);
    for (const j of jobs) {
      expect(guests.filter((u) => u.traits.includes(j.id)).length, j.id).toBeGreaterThanOrEqual(2);
    }
    for (const f of STAGE1_FACTIONS) {
      expect(guests.filter((u) => u.traits.includes(f)).length, f).toBe(5);
    }
    for (const g of guests) expect(g.name.startsWith('시험-')).toBe(true);
  });

  it('every effect kind appears in a test-roster skill', () => {
    const kinds = new Set<EffectDef['kind']>();
    for (const u of Object.values(db.units)) {
      if (u.kind !== 'guest') continue;
      for (const e of u.skill.effects) kinds.add(e.kind);
    }
    const all: EffectDef['kind'][] = ['damage', 'heal', 'shield', 'stun', 'buff', 'leap', 'chain', 'summon', 'mana'];
    for (const k of all) expect(kinds.has(k), k).toBe(true);
  });

  it('no forbidden term appears anywhere', () => {
    const all = strings(db).map((s) => s.toLowerCase());
    for (const term of FORBIDDEN) {
      const t = term.toLowerCase();
      expect(all.filter((s) => s.includes(t)), term).toEqual([]);
    }
  });

  it('names and texts are Korean', () => {
    for (const t of Object.values(db.traits)) {
      expect(HANGUL.test(t.name), t.id).toBe(true);
      expect(HANGUL.test(t.text), t.id).toBe(true);
    }
    for (const i of Object.values(db.items)) {
      expect(HANGUL.test(i.name), i.id).toBe(true);
      expect(HANGUL.test(i.text), i.id).toBe(true);
    }
    for (const u of Object.values(baseContent.units)) expect(HANGUL.test(u.name), u.id).toBe(true);
  });

  it('creep teams exist, with distinct hexes', () => {
    for (const key of ['1-2', '1-3', '1-4', '2-7', '3-7', '4-7', '5-7', '6-7']) {
      const team = db.creepTeams[key];
      expect(team, key).toBeDefined();
      const hexes = new Set((team?.units ?? []).map((u) => `${u.local.row},${u.local.col}`));
      expect(hexes.size).toBe(team?.units.length);
    }
  });

  it('summon effects target summon units', () => {
    for (const u of Object.values(db.units)) {
      for (const e of u.skill.effects) {
        if (e.kind === 'summon') expect(db.units[e.unitId]?.kind).toBe('summon');
      }
    }
  });

  it('stage-1 swap: elderwood implemented, oathbound parked, tree-spirit summon exists', () => {
    const ew = db.traits['elderwood'];
    expect(ew?.implemented).toBe(true);
    expect(ew?.params['spirits']).toEqual([2, 3, 5]);
    const ob = db.traits['oathbound'];
    expect(ob?.implemented).toBe(false);
    expect(ob?.params).toEqual({});
    const ts = db.units['tree-spirit'];
    expect(ts?.kind).toBe('summon');
    expect(ts?.stats.hp).toBe(500);
    expect(ts?.stats.maxMana).toBe(0);
    expect(testRoster.filter((u) => u.traits.includes('oathbound')).length).toBe(0);
    expect(testRoster.filter((u) => u.traits.includes('elderwood')).length).toBe(5);
  });
});
