import type { Ability, Amount, CardDb, CardDef, Condition, Effect, HeroDef, Keyword, TargetSpec, Tribe } from '@big-tavern/engine';
import { josa } from './josa';
import type { JosaPair } from './josa';

const KEYWORD_ORDER: readonly Keyword[] = ['guard', 'charge', 'shield', 'poison', 'stealth', 'lifesteal'];
const KEYWORD_NAME: Record<Keyword, string> = { guard: '막아서기', charge: '급습', shield: '방패', poison: '맹독', stealth: '은신', lifesteal: '흡혈' };
const TRIGGER_LABEL: Record<Ability['on'], string> = {
  play: '**등장**:', death: '**퇴장**:', turnStart: '내 턴이 시작될 때:', turnEnd: '내 턴이 끝날 때:', wake: '**깨어날 때**:',
  explode: '**폭발**:', complete: '**완성**:', attached: '', cast: '',
};
const TRAP_LABEL: Record<NonNullable<CardDef['trap']>, string> = {
  enemyAttacks: '**함정** 적 손님이 공격할 때:', enemyAttacksHero: '**함정** 적이 내 영웅을 공격할 때:',
  enemyPlaysMinion: '**함정** 상대가 손님을 낼 때:', enemyCastsSpell: '**함정** 상대가 주문을 쓴 뒤:',
  friendlyMinionDies: '**함정** 내 손님이 죽을 때:',
};
const TARGET_PHRASE: Record<TargetSpec, string> = {
  chooseEnemyMinion: '적 손님 하나', chooseMinion: '손님 하나', chooseAny: '대상 하나', chooseEnemy: '적 하나',
  chooseFriendlyMinion: '내 손님 하나', chooseFriendlyMachine: '내 기계 하나', allEnemyMinions: '적 손님 모두', allMinions: '모든 손님',
  allOtherFriendlyMinions: '내 다른 손님 모두', allEnemies: '모든 적', enemyHero: '적 영웅', friendlyHero: '내 영웅',
  randomEnemyMinion: '무작위 적 손님 하나', randomEnemy: '무작위 적 하나', self: '이 손님', host: '붙은 기계', triggerSource: '그 손님',
};
const PER_PHRASE = { friendlyMinions: '내 손님 수', partsOnHost: '붙은 부품 수', enemyMinions: '적 손님 수' } as const;
const TRIBE_NAME: Record<Tribe, string> = { machine: '기계', tavern: '단골' };
const TOAST = '**건배**:';

/** Id of the card or hero being rendered; every error names it so card-set tests catch bad data. */
type Owner = string;

const own = (o: Owner, what: string): Error => new Error(`card text for ${o}: ${what}`);
const bold = (s: string): string => `**${s}**`;
const withJosa = (word: string, pair: JosaPair): string => word + josa(word, pair);
const signed = (n: number): string => (n < 0 ? `${n}` : `+${n}`);

function int(o: Owner, n: number): number {
  if (!Number.isFinite(n)) throw own(o, `bad number ${String(n)}`);
  return n;
}

function amountText(o: Owner, n: Amount): { text: string; perAmount: boolean } {
  if (typeof n === 'number') return { text: String(int(o, n)), perAmount: false };
  const per = PER_PHRASE[n.per] as string | undefined;
  if (per === undefined) throw own(o, `unknown amount ${JSON.stringify(n)}`);
  let text = per;
  if (n.times !== undefined) text += `×${int(o, n.times)}`;
  if (n.plus !== undefined) text += signed(int(o, n.plus));
  return { text, perAmount: true };
}

function targetText(o: Owner, fx: Effect, ability: Ability): string {
  const spec = (fx as { to?: TargetSpec }).to ?? ability.target;
  if (spec === undefined) throw own(o, `effect ${fx.k} has no target`);
  const phrase = TARGET_PHRASE[spec] as string | undefined;
  if (phrase === undefined) throw own(o, `unknown target ${String(spec)}`);
  return phrase;
}

function cardName(o: Owner, db: CardDb, id: string): string {
  try { return db.card(id).name; } catch { throw own(o, `unknown card ${id}`); }
}

function effectText(o: Owner, fx: Effect, ability: Ability, db: CardDb): string {
  switch (fx.k) {
    case 'damage': {
      const to = targetText(o, fx, ability);
      const a = amountText(o, fx.n);
      return a.perAmount ? `${to}에게 ${a.text}만큼 피해를 줍니다.` : `${to}에게 ${withJosa(`피해 ${a.text}`, '을/를')} 줍니다.`;
    }
    case 'heal': {
      const to = targetText(o, fx, ability);
      const a = amountText(o, fx.n);
      return `${to}의 체력을 ${a.text}${a.perAmount ? '만큼' : ''} 회복합니다.`;
    }
    case 'buff': {
      const to = targetText(o, fx, ability);
      if (fx.untilTurnEnd) return `${to}에게 ${withJosa(`이번 턴 동안 공격력 ${signed(int(o, fx.atk))}`, '을/를')} 줍니다.`;
      return `${to}에게 ${withJosa(`${signed(int(o, fx.atk))}/${signed(int(o, fx.hp))}`, '을/를')} 줍니다.`;
    }
    case 'grant': {
      const to = targetText(o, fx, ability);
      const name = KEYWORD_NAME[fx.keyword] as string | undefined;
      if (name === undefined) throw own(o, `unknown keyword ${String(fx.keyword)}`);
      return `${to}에게 ${withJosa(bold(name), '을/를')} 줍니다.`;
    }
    case 'draw': return `카드를 ${int(o, fx.n)}장 뽑습니다.`;
    case 'summon': {
      const name = cardName(o, db, fx.card);
      return (fx.n ?? 1) > 1 ? `${withJosa(`${name} ${int(o, fx.n ?? 1)}개`, '을/를')} 소환합니다.` : `${withJosa(name, '을/를')} 소환합니다.`;
    }
    case 'destroy': return `${withJosa(targetText(o, fx, ability), '을/를')} 파괴합니다.`;
    case 'freeze': return `${withJosa(targetText(o, fx, ability), '을/를')} 얼립니다.`;
    case 'armor': return `방어도를 ${int(o, fx.n)} 얻습니다.`;
    case 'tip': return bold(`팁 ${int(o, fx.n)}`);
    case 'windDown': return `${targetText(o, fx, ability)}의 태엽을 ${int(o, fx.n)} 줄입니다.`;
    case 'addHeat': return `${targetText(o, fx, ability)}의 열을 ${int(o, fx.n)} 올립니다.`;
    case 'addToHand': {
      const name = cardName(o, db, fx.card);
      return (fx.n ?? 1) > 1 ? `${withJosa(`${name} ${int(o, fx.n ?? 1)}장`, '을/를')} 손패에 넣습니다.` : `${withJosa(name, '을/를')} 손패에 넣습니다.`;
    }
    case 'cancelAttack': return '그 공격을 취소합니다.';
    default: throw own(o, `unknown effect ${JSON.stringify(fx)}`);
  }
}

function conditionText(o: Owner, c: Condition): string {
  if (c.k === 'tribeCount') {
    const tribe = TRIBE_NAME[c.tribe] as string | undefined;
    if (tribe === undefined) throw own(o, `unknown tribe ${String(c.tribe)}`);
    return `내 ${tribe} 손님이 ${int(o, c.min)}명 이상이면`;
  }
  throw own(o, `unknown condition ${JSON.stringify(c)}`);
}

/** One ability as `<label> [<condition>] <effects>`; a toast replaces the label and only exists on play and cast. */
function abilityLine(o: Owner, ability: Ability, db: CardDb): string {
  const label = TRIGGER_LABEL[ability.on] as string | undefined;
  if (label === undefined) throw own(o, `unknown trigger ${String(ability.on)}`);
  if (ability.do.length === 0) throw own(o, 'ability has no effects');
  const parts: string[] = [];
  const cond = ability.if;
  if (cond?.k === 'toast') {
    if (ability.on !== 'play' && ability.on !== 'cast') throw own(o, `toast is not supported on trigger ${ability.on}`);
    parts.push(TOAST);
  } else {
    parts.push(label);
    if (cond !== undefined) parts.push(conditionText(o, cond));
  }
  parts.push(ability.do.map((fx) => effectText(o, fx, ability, db)).join(' '));
  return parts.filter((p) => p !== '').join(' ');
}

export function renderCardText(def: CardDef, db: CardDb): string {
  const o = def.id;
  const lines: string[] = [];
  const kws = KEYWORD_ORDER.filter((k) => def.keywords?.includes(k));
  if (kws.length > 0) lines.push(kws.map((k) => bold(KEYWORD_NAME[k])).join(', '));
  if (def.windup !== undefined) lines.push(bold(`태엽 ${int(o, def.windup)}`));
  if (def.overheat !== undefined) lines.push(bold(`과열 ${int(o, def.overheat)}`));
  if (def.equip) {
    if (!def.equip.part) throw own(o, 'equipment that is not a part has no text form');
    lines.push(`${bold('조립')}: 기계에 붙이면 ${signed(int(o, def.equip.atk))}/${signed(int(o, def.equip.hp))}`);
  }
  let trapLabel = '';
  if (def.trap !== undefined) {
    const t = TRAP_LABEL[def.trap] as string | undefined;
    if (t === undefined) throw own(o, `unknown trap trigger ${String(def.trap)}`);
    trapLabel = t;
  }
  for (const ability of def.abilities ?? []) {
    const line = abilityLine(o, ability, db);
    lines.push(trapLabel !== '' ? `${trapLabel} ${line}` : line);
  }
  const wd = def.whileDamaged;
  if (wd) {
    const bits: string[] = [];
    if (wd.atk !== undefined) bits.push(`공격력 ${signed(int(o, wd.atk))}`);
    for (const k of KEYWORD_ORDER) if (wd.keywords?.includes(k)) bits.push(bold(KEYWORD_NAME[k]));
    if (bits.length > 0) lines.push(`${bold('취기')}: 피해를 입은 동안 ${bits.join(', ')}`);
  }
  return lines.join('\n');
}

/** A hero ability reads like a spell's cast ability. */
export function renderHeroText(h: HeroDef, db: CardDb): string {
  return abilityLine(h.id, h.ability, db);
}
