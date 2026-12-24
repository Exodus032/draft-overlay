'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { assignRoles, recommend } = require('../src/engine');
const { junglePlan, countControl, banTargets, readDraft } = require('../src/draft');
const { TRAITS, BEATS, SUITS, CLASHES, PINS } = require('../src/knowledge');
const { readSession } = require('../src/lcu');
const { place } = require('../src/dock');
const { missingFromTotals, parseRiotId } = require('../src/opgg');

const MAIN = 1, LUCKY = 2, SIDE = 3, META = 4, FOE = 10, JUNGLER = 11;
const champ = (w, n, vs = {}) => ({ w, n, score: 5, vs, prev: [], vsPrev: {} });
const role = (rate, wr = 0.5, rank = 1) => ({ rate, wr, rank });

function model(over = {}) {
  return {
    season: { w: 100, n: 200 },
    champs: { [MAIN]: champ(66, 120), [LUCKY]: champ(3, 3), [SIDE]: champ(20, 40) },
    enemy: {},
    games: [],
    meta: {
      roles: {
        MID: { [MAIN]: role(0.9), [LUCKY]: role(0.9), [SIDE]: role(0.9), [META]: role(0.9), [FOE]: role(0.6) },
        JUNGLE: { [JUNGLER]: role(0.95), [FOE]: role(0.4) },
      },
    },
    counters: {},
    matchups: { foes: {}, mates: {} },
    ...over,
  };
}
const ids = (picks) => picks.map((p) => p.id);

test('a long winning record beats a short perfect one', () => {
  assert.deepEqual(ids(recommend(model(), { role: 'MID' })), [MAIN, LUCKY, SIDE]);
});

test('a bad personal record into the lane opponent moves a champion down', () => {
  const m = model({ enemy: { [FOE]: { w: 1, n: 12 } } });
  m.champs[MAIN].vs[FOE] = { w: 1, n: 12 };
  const picks = recommend(m, { role: 'MID', enemies: [FOE], lane: FOE });
  assert.notEqual(picks[0].id, MAIN);
  assert.deepEqual(picks.find((p) => p.id === MAIN).lane.you, { w: 1, n: 12 });
});

test('banned and unowned champions are never suggested, and the list refills', () => {
  const picks = recommend(model(), { role: 'MID', unavailable: new Set([MAIN]), pickable: new Set([MAIN, SIDE, META]) });
  assert.deepEqual(ids(picks), [SIDE, META]);
});

test('an account without ranked games still gets suggestions', () => {
  const picks = recommend(model({ season: { w: 0, n: 0 }, champs: {} }), { role: 'MID', enemies: [FOE], lane: FOE });
  assert.equal(picks.length, 3);
  assert.ok(picks.every((p) => p.win > 0.4 && p.win < 0.6));
});

test('games OP.GG has not counted yet are found without its dates', () => {
  const game = (id, c, win, lane) => ({ id, c, win, lane });
  const newestFirst = [game('d', MAIN, true, FOE), game('c', SIDE, false, FOE), game('b', MAIN, true, FOE), game('a', MAIN, false, null)];
  const totals = { [MAIN]: champ(5, 9, { [FOE]: { w: 1, n: 1 } }) };
  assert.deepEqual(missingFromTotals(newestFirst, totals).map((g) => g.id), ['d', 'c']);
  totals[MAIN].vs[FOE].n = 2;
  totals[SIDE] = champ(0, 1, { [FOE]: { w: 0, n: 1 } });
  assert.deepEqual(missingFromTotals(newestFirst, totals), []);
});

test('Riot IDs keep spaces in the name and need a tag', () => {
  assert.deepEqual(parseRiotId(' Yuta okkotsu #oxy '), { gameName: 'Yuta okkotsu', tagLine: 'oxy' });
  assert.equal(parseRiotId('Yuta okkotsu'), null);
  assert.equal(parseRiotId('Yuta#'), null);
  assert.equal(parseRiotId('#oxy'), null);
});

test('a flex pick moves role once the enemy jungler is known', () => {
  const { meta } = model();
  assert.equal(assignRoles([FOE], meta)[FOE], 'MID');
  assert.deepEqual(assignRoles([FOE, JUNGLER], meta), { [FOE]: 'MID', [JUNGLER]: 'JUNGLE' });
  assert.deepEqual(assignRoles([FOE], meta, { [FOE]: 'JUNGLE' }), { [FOE]: 'JUNGLE' });
});

test('session: bans and locked picks are taken, own and hovered picks are not', () => {
  const draft = readSession({
    localPlayerCellId: 2,
    myTeam: [
      { cellId: 1, championId: 50, assignedPosition: 'top' },
      { cellId: 2, championId: 60, assignedPosition: 'utility' },
      { cellId: 3, championId: 70, assignedPosition: 'middle' },
    ],
    theirTeam: [{ cellId: 5, championId: 80, assignedPosition: '' }, { cellId: 6, championId: 0 }],
    actions: [
      [{ type: 'ban', completed: true, championId: 90, actorCellId: 1 }, { type: 'ban', completed: false, championId: 91, actorCellId: 2 }],
      [{ type: 'pick', completed: true, championId: 50, actorCellId: 1 }, { type: 'pick', completed: true, championId: 60, actorCellId: 2 }],
      [{ type: 'pick', completed: false, championId: 70, actorCellId: 3 }],
    ],
    bans: { myTeamBans: [], theirTeamBans: [92, 0] },
  });
  assert.equal(draft.role, 'SUPPORT');
  assert.equal(draft.current, 60);
  assert.equal(draft.banning, true);
  assert.deepEqual(draft.enemies, [80]);
  assert.deepEqual(draft.allies, [50, 70]);
  assert.deepEqual(draft.allyRoles, { 50: 'TOP', 70: 'MID' });
  assert.deepEqual([...draft.unavailable].sort(), [50, 80, 90, 92]);
});

const NAMED = {
  khazix: "Kha'Zix", xinzhao: 'Xin Zhao', yuumi: 'Yuumi', leona: 'Leona', jinx: 'Jinx', ornn: 'Ornn', malphite: 'Malphite',
  yasuo: 'Yasuo', sylas: 'Sylas', ahri: 'Ahri', ezreal: 'Ezreal', garen: 'Garen', katarina: 'Katarina', lucian: 'Lucian',
  zed: 'Zed', newcomer: 'Newcomer',
};
const ID = Object.fromEntries(Object.keys(NAMED).map((key, i) => [key, 100 + i]));

/** `foes` and `mates` are rows like ['sylas MID', 'malphite TOP', 50], in tenths of a point. */
function league({ foes = [], mates = [], roles = {} } = {}) {
  const table = (rows) => {
    const out = {};
    for (const [a, b, value] of rows) {
      const [[ka, ra], [kb, rb]] = [a.split(' '), b.split(' ')];
      ((out[`${ID[ka]}:${ra}`] ??= {})[rb] ??= {})[ID[kb]] = value;
    }
    return out;
  };
  const champs = Object.fromEntries(Object.entries(NAMED).map(([key, name]) => [ID[key], { key, name }]));
  return { counters: {}, meta: { roles, champs }, matchups: { foes: table(foes), mates: table(mates) } };
}

const side = (picks) => ({ ids: Object.values(picks).map((key) => ID[key]), roles: Object.fromEntries(Object.entries(picks).map(([r, key]) => [ID[key], r])) });
function draftOf(role, ours, theirs, rest = {}) {
  const a = side(ours), e = side(theirs);
  return { role, allies: a.ids, allyRoles: a.roles, enemies: e.ids, enemyRoles: e.roles, ...rest };
}
const judge = (model, key, ...draft) => {
  const { delta, reasons } = readDraft(model, draftOf(...draft))(ID[key]);
  return { delta, text: reasons.map((r) => r.text).join('\n') };
};

test("Kha'Zix is great into Xin Zhao until the enemy has Yuumi", () => {
  const alone = judge(league(), 'khazix', 'JUNGLE', {}, { JUNGLE: 'xinzhao' });
  const guarded = judge(league(), 'khazix', 'JUNGLE', {}, { JUNGLE: 'xinzhao', SUPPORT: 'yuumi' });
  assert.ok(alone.delta > 0.15);
  assert.match(alone.text, /catches Xin Zhao alone/i);
  assert.ok(guarded.delta < -0.2);
  assert.doesNotMatch(guarded.text, /catches Xin Zhao/i);
  assert.match(guarded.text, /Yuumi leaves nobody isolated/);
});

test('a counter the enemy can still pick is priced in, and gone once banned', () => {
  const model = league({ roles: { SUPPORT: { [ID.yuumi]: { pick: 5 }, [ID.leona]: { pick: 10 } } } });
  const open = judge(model, 'khazix', 'JUNGLE', {}, { JUNGLE: 'xinzhao' });
  const banned = judge(model, 'khazix', 'JUNGLE', {}, { JUNGLE: 'xinzhao' }, { unavailable: new Set([ID.yuumi]) });
  assert.match(open.text, /Still open: Yuumi/);
  assert.doesNotMatch(banned.text, /Still open/);
  assert.ok(open.delta < banned.delta);
});

test('enemies in other roles count, whichever side the games were looked up from', () => {
  const direct = judge(league({ foes: [['sylas MID', 'malphite TOP', 50]] }), 'sylas', 'MID', {}, { TOP: 'malphite' });
  const mirrored = judge(league({ foes: [['malphite TOP', 'sylas MID', -50]] }), 'sylas', 'MID', {}, { TOP: 'malphite' });
  assert.ok(Math.abs(direct.delta - 0.2) < 1e-9);
  assert.equal(direct.delta, mirrored.delta);
  assert.match(direct.text, /Steals the ult of Malphite/);
});

test('a written reason is dropped when real games disagree with it', () => {
  const read = judge(league({ foes: [['sylas MID', 'malphite TOP', -50]] }), 'sylas', 'MID', {}, { TOP: 'malphite' });
  assert.doesNotMatch(read.text, /Steals/);
  assert.match(read.text, /Malphite/);
});

test('the lane opponent is explained but not counted twice', () => {
  const model = league({ foes: [['sylas MID', 'ahri MID', 50]] });
  const read = judge(model, 'sylas', 'MID', {}, { MID: 'ahri' }, { lane: ID.ahri });
  assert.equal(read.delta, 0);
  assert.match(read.text, /Ahri/);
});

test('allies change a pick: Yuumi suits Lucian and not Ezreal', () => {
  const model = league({ mates: [['lucian ADC', 'yuumi SUPPORT', 40], ['ezreal ADC', 'yuumi SUPPORT', -40]] });
  const lucian = judge(model, 'lucian', 'ADC', { SUPPORT: 'yuumi' }, {});
  const ezreal = judge(model, 'ezreal', 'ADC', { SUPPORT: 'yuumi' }, {});
  assert.ok(lucian.delta > 0 && ezreal.delta < 0);
  assert.match(lucian.text, /With Yuumi: rides a carry/);
});

test('crowd control matters when your team has little and they are hard to catch', () => {
  const lacking = { MID: 'katarina', ADC: 'lucian' };
  const dashers = { TOP: 'yasuo', MID: 'ahri', ADC: 'ezreal' };
  const leona = judge(league(), 'leona', 'SUPPORT', lacking, dashers);
  const few = judge(league(), 'leona', 'SUPPORT', lacking, { TOP: 'garen', MID: 'ahri' });
  const covered = judge(league(), 'leona', 'SUPPORT', { TOP: 'ornn', JUNGLE: 'malphite' }, dashers);
  assert.match(leona.text, /Crowd control to catch Yasuo and 2 more/);
  assert.ok(leona.delta > 0);
  assert.equal(few.delta, 0);
  assert.equal(covered.delta, 0);
  assert.match(judge(league(), 'zed', 'TOP', lacking, dashers).text, /No crowd control to catch/);
});

test('crowd control is counted per team, with the champion you hover', () => {
  const draft = draftOf('SUPPORT', { TOP: 'ornn', ADC: 'lucian' }, { MID: 'ahri', TOP: 'malphite', JUNGLE: 'khazix' });
  assert.deepEqual(countControl(league(), draft), { ours: 1, theirs: 2, slippery: 2 });
  assert.equal(countControl(league(), { ...draft, current: ID.leona }).ours, 2);
  assert.equal(countControl(league(), draftOf('SUPPORT', {}, {})), null);
});

test('strong and weak side follow the lane matchups, bot lane as two against two', () => {
  const model = league({ foes: [['ornn TOP', 'garen TOP', -30], ['lucian ADC', 'jinx ADC', 20], ['leona SUPPORT', 'jinx ADC', 30]] });
  const draft = draftOf('JUNGLE', { TOP: 'ornn', ADC: 'lucian', SUPPORT: 'leona' }, { TOP: 'garen', ADC: 'jinx' });
  const plan = junglePlan(model, draft);
  assert.equal(plan.strong.lane, 'bot');
  assert.equal(plan.weak.lane, 'top');
  assert.equal(junglePlan(model, { ...draft, enemies: [] }), null);
});

test('a team without AP damage wants some', () => {
  const allies = { TOP: 'yasuo', JUNGLE: 'khazix', ADC: 'lucian', SUPPORT: 'leona' };
  const ahri = judge(league(), 'ahri', 'MID', allies, {});
  const zed = judge(league(), 'zed', 'MID', allies, {});
  assert.ok(ahri.delta > 0 && zed.delta < 0);
  assert.match(zed.text, /no AP damage/);
});

test('bans weigh how often a champion shows up, how good it is and how it hurts your pick', () => {
  const roles = {
    SUPPORT: { [ID.yuumi]: { pick: 5, wr: 0.5 }, [ID.leona]: { pick: 12, wr: 0.505 } },
    MID: { [ID.ahri]: { pick: 0.2, wr: 0.54 }, [ID.zed]: { pick: 10, wr: 0.47 } },
  };
  const bans = (draft, picks) => banTargets(league({ roles }), { role: 'JUNGLE', ...draft }, picks);
  const forKhazix = bans({}, [ID.khazix]);
  assert.equal(forKhazix[0].id, ID.yuumi);
  assert.match(forKhazix[0].text, /isolated/);
  assert.equal(bans({}, [ID.garen])[0].id, ID.leona);
  assert.ok(!forKhazix.some((b) => b.id === ID.zed));
  assert.notEqual(bans({ unavailable: new Set([ID.yuumi]) }, [ID.khazix])[0].id, ID.yuumi);
  assert.deepEqual(bans({}, []), []);
});

test('champions newer than the knowledge table stay neutral, as themselves or as enemies', () => {
  assert.deepEqual(readDraft(league(), draftOf('MID', {}, { MID: 'yasuo' }))(ID.newcomer), { delta: 0, reasons: [] });
  assert.equal(judge(league(), 'yasuo', 'MID', {}, { MID: 'newcomer' }).delta, 0);
});

test('the knowledge table is well formed and its groups name real champions', () => {
  for (const c of Object.values(TRAITS)) {
    assert.match(c.damage, /^(AD|AP|MIX)$/);
    for (const stat of ['front', 'cc', 'peel', 'mobile', 'burst', 'early', 'gank', 'shred']) {
      assert.ok(c[stat] >= 0 && c[stat] <= 3, `${c.key} ${stat}`);
    }
  }
  for (const [key, , others] of [...BEATS, ...SUITS, ...CLASHES]) {
    for (const k of [key, ...others.split(' ')]) assert.ok(TRAITS[k], k);
  }
  for (const [a, b] of PINS) assert.ok(TRAITS[a] && TRAITS[b], `${a} ${b}`);
});

test('the overlay docks right, then left, then over the client', () => {
  const size = { width: 304, height: 500 };
  const areas = [{ x: 0, y: 0, width: 1920, height: 1040 }];
  assert.equal(place({ x: 320, y: 160, width: 1280, height: 720 }, size, areas).x, 1608);
  assert.equal(place({ x: 640, y: 160, width: 1280, height: 720 }, size, areas).x, 328);
  assert.equal(place({ x: 160, y: 90, width: 1600, height: 900 }, size, areas).x, 1448);
  assert.equal(place({ x: 320, y: 160, width: 1280, height: 720 }, size, areas, { x: 100, y: 0 }).x, 420);
});
