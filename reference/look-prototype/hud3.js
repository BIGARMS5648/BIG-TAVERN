// HUD v3 — data-driven mock. Icons: game-icons.net (CC BY 3.0). Borders: Kenney Fantasy UI Borders (CC0).
const ico = n => `/page/icons/${n}.svg`;
const ROUNDS = [
  { k: 'creep', r: 'won' }, { k: 'pvp', r: 'won' }, { k: 'pvp', r: 'lost' }, { k: 'pvp', r: 'now' }, { k: 'loot' }, { k: 'pvp' }, { k: 'creep' },
];
const RICON = { pvp: 'sword-clash', creep: 'dragon-head', loot: 'locked-chest' };
const TRAITS = [
  { i: 'crown', n: '왕국', c: 4, bp: [2, 4, 6], tier: 'gold' },
  { i: 'gears', n: '기계', c: 3, bp: [2, 4], tier: 'silver' },
  { i: 'crossed-swords', n: '전사', c: 3, bp: [3, 6], tier: 'bronze' },
  { i: 'horse-head', n: '기병', c: 1, bp: [2, 4] },
  { i: 'pocket-bow', n: '사수', c: 1, bp: [2, 4] },
  { i: 'high-shot', n: '공성', c: 1, bp: [2] },
];
const PLAYERS = [
  { n: '밤올빼미', hp: 92, a: 'owl' }, { n: '곰발바닥', hp: 84, a: 'paw', me: 1 }, { n: '호박술', hp: 77, a: 'pumpkin' }, { n: '달빛주막', hp: 61, a: 'moon', foe: 1 },
  { n: '깡통대장', hp: 55, a: 'opened-food-can' }, { n: '맥주요정', hp: 38, a: 'beer-horn' }, { n: '늑대굴', hp: 12, a: 'wolf-head' }, { n: '철수네', hp: 0, a: 'house' },
];
const SHOP = [
  { u: 'technician', name: '떠돌이 땜장이', cost: 1, tags: [['gears', '기계'], ['spanner', '수리공']] },
  { u: 'mummy', name: '붕대 감은 망자', cost: 2, tags: [['crowned-skull', '망자'], ['crossed-swords', '전사']] },
  { u: 'archmage', name: '회색 대마법사', cost: 3, tags: [['wizard-staff', '비전'], ['crystal-wand', '마법사']] },
  { u: 'machine', name: '강철 보행병기', cost: 4, tags: [['gears', '기계'], ['crossed-swords', '전사']] },
  { u: 'thor', name: '천둥 망치 군주', cost: 5, tags: [['viking-helmet', '북방'], ['anvil', '투사']] },
];
const ITEMS = [['broadsword', 3], ['bordered-shield', 2], ['cloak-dagger', 1], ['gem-pendant', 4], null, null];

window.__hud = async ({ portrait, NOUNITS }) => {
  const $ = id => document.getElementById(id);
  $('stage').innerHTML = `
    <div class="no"><b>2-3</b><span>전투</span></div>
    <ol class="rounds">${ROUNDS.map(r => `<li class="${r.k} ${r.r || ''}"><img src="${ico(RICON[r.k])}" alt=""></li>`).join('')}</ol>
    <div class="clock"><b>18</b><span>초</span></div>
    <div class="timer"><i style="width:62%"></i></div>`;

  $('traits').innerHTML = TRAITS.map(t => `
    <div class="trait ${t.tier || 'off'}">
      <div class="hex"><i></i><img src="${ico(t.i)}" alt=""></div>
      <b class="cnt">${t.c}</b>
      <div class="tx"><span class="nm">${t.n}</span><span class="bp">${t.bp.map(b => `<em class="${t.c >= b ? 'on' : ''}">${b}</em>`).join('<s></s>')}</span></div>
    </div>`).join('');

  $('players').innerHTML = PLAYERS.map((p, i) => `
    <div class="pl ${p.me ? 'me' : ''} ${p.foe ? 'foe' : ''} ${p.hp <= 0 ? 'out' : ''}">
      <span class="nm">${p.n}</span><span class="hp">${p.hp}</span>
      <div class="av" style="--hp:${p.hp}"><img src="${ico(p.a)}" alt=""></div>
    </div>`).join('');

  $('items').innerHTML = ITEMS.map(it => it ? `<div class="slot q${it[1]}"><img src="${ico(it[0])}" alt=""></div>` : `<div class="slot"></div>`).join('');

  const cards = [];
  for (const it of SHOP) {
    let art = `<img class="ph" src="${ico(it.tags[0][0])}" alt="">`;
    if (!NOUNITS) { try { art = `<img src="${await portrait(it.u)}" alt="">`; } catch (e) { /* keep placeholder */ } }
    cards.push(`
    <button class="card c${it.cost}">
      <div class="art">${art}</div>
      <ul class="tags">${it.tags.map(([i, n]) => `<li><span class="h"><img src="${ico(i)}" alt=""></span>${n}</li>`).join('')}</ul>
      <div class="foot"><span class="nm">${it.name}</span><span class="cost"><i></i>${it.cost}</span></div>
    </button>`);
  }
  $('shop').innerHTML = `
    <div class="purse">
      <span class="streak"><img src="${ico('small-fire')}" alt="">3연승</span>
      <span class="gold"><i></i><b>23</b></span>
      <span class="interest"><u class="on"></u><u class="on"></u><u></u><u></u><u></u></span>
    </div>
    <div class="tray">
      <section class="lv">
        <div class="lvrow"><span class="badge"><b>5</b></span><div class="xp"><div class="t"><span>레벨 5</span><span>6 / 12</span></div><div class="track"><i style="width:50%"></i></div></div></div>
        <button class="act xpb"><img src="${ico('upgrade')}" alt=""><span>경험치 구매</span><em><i></i>4</em></button>
        <button class="act rr"><img src="${ico('cycle')}" alt=""><span>새로고침</span><em><i></i>2</em></button>
      </section>
      <section class="cards">${cards.join('')}</section>
      <section class="side"><button class="lock" title="상점 잠금"><img src="${ico('padlock-open')}" alt=""></button><div class="odds"><span class="o1">35</span><span class="o2">35</span><span class="o3">25</span><span class="o4">5</span><span class="o5">0</span></div></section>
    </div>`;
};
