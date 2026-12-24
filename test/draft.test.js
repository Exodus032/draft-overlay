'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { assignRoles, recommend } = require('../src/engine');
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
  assert.deepEqual(draft.enemies, [80]);
  assert.deepEqual([...draft.unavailable].sort(), [50, 80, 90, 92]);
});

test('the overlay docks right, then left, then over the client', () => {
  const size = { width: 304, height: 500 };
  const areas = [{ x: 0, y: 0, width: 1920, height: 1040 }];
  assert.equal(place({ x: 320, y: 160, width: 1280, height: 720 }, size, areas).x, 1608);
  assert.equal(place({ x: 640, y: 160, width: 1280, height: 720 }, size, areas).x, 328);
  assert.equal(place({ x: 160, y: 90, width: 1600, height: 900 }, size, areas).x, 1448);
  assert.equal(place({ x: 320, y: 160, width: 1280, height: 720 }, size, areas, { x: 100, y: 0 }).x, 420);
});
