'use strict';
// Ranks champions for one draft. Everything is added up in log-odds, and every
// personal record is shrunk toward what we would expect without it, so 2-0 on a
// champion never outranks 159-136.

const ROLES = ['TOP', 'JUNGLE', 'MID', 'ADC', 'SUPPORT'];

const logit = (p) => Math.log(p / (1 - p));
const sigmoid = (x) => 1 / (1 + Math.exp(-x));
const clamp = (x, lo, hi) => Math.min(hi, Math.max(lo, x));
const shrink = (w, n, mean, k) => (w + mean * k) / (n + k);

// How many "expected" games each kind of record has to outweigh. A beta-binomial fit
// over three seasons of real records puts champions at 60 to 90 and matchups at 150 or
// more. Matchups are kept lower on purpose, so your own history into an enemy shows.
const K = { champion: 60, laneYou: 40, laneAny: 60, laneGlobal: 150, enemyTeam: 60, score: 20 };
const UNFAMILIAR = 5;
const OFF_ROLE = 0.4;
const PREV_SEASON = [0.25, 0.12];

/** Most likely role for each enemy, from how often each champion is played there. */
function assignRoles(enemies, meta, known = {}) {
  let best = -Infinity;
  let result = {};
  const current = {};
  const used = new Set();
  (function place(i, score) {
    if (i === enemies.length) {
      if (score > best) { best = score; result = { ...current }; }
      return;
    }
    const id = enemies[i];
    for (const role of ROLES) {
      if (used.has(role) || (known[id] && known[id] !== role)) continue;
      used.add(role);
      current[id] = role;
      place(i + 1, score + Math.log(Math.max(meta.roles[role]?.[id]?.rate ?? 0, 0.002)));
      used.delete(role);
      delete current[id];
    }
  })(0, 0);
  return result;
}

function tally(games, test) {
  let w = 0, n = 0, score = 0;
  for (const g of games) {
    if (!test(g)) continue;
    n++;
    if (g.win) w++;
    score += g.score;
  }
  return { w, n, score: n ? score / n : 0 };
}

/** Values that depend on the player but not on the champion. */
function playerBaseline(model) {
  const overall = shrink(model.season.w, model.season.n, 0.5, 50);
  let w = 0, n = 0, score = 0, scored = 0;
  for (const c of Object.values(model.champs)) {
    if (c.n <= UNFAMILIAR) { w += c.w; n += c.n; }
    score += c.score * c.n;
    scored += c.n;
  }
  // How you do on champions you rarely play, not counting the champion being judged.
  const unfamiliar = (champ) => {
    const own = champ && champ.n <= UNFAMILIAR ? champ : { w: 0, n: 0 };
    return shrink(w - own.w, n - own.n, overall, 40);
  };
  return { overall, unfamiliar, score: scored ? score / scored : 5 };
}

function championStrength(model, base, id, role) {
  const champ = model.champs[id];
  const mine = model.games.filter((g) => g.c === id);
  const inRole = tally(mine, (g) => g.r === role);
  const offRole = tally(mine, (g) => g.r !== role);
  const meta = model.meta.roles[role]?.[id];

  // Older games carry no role, so trust them by how often you play the champion in this role now.
  const share = mine.length ? inRole.n / mine.length : clamp(meta?.rate ?? 0, 0, 1);
  const recent = tally(mine, (g) => g.thisSeason);
  const olderWeight = OFF_ROLE + (1 - OFF_ROLE) * share;
  const olderN = Math.max(0, (champ?.n ?? 0) - recent.n);
  const olderW = clamp((champ?.w ?? 0) - recent.w, 0, olderN);

  let w = inRole.w + OFF_ROLE * offRole.w + olderWeight * olderW;
  let n = inRole.n + OFF_ROLE * offRole.n + olderWeight * olderN;
  (champ?.prev ?? []).forEach((p, i) => {
    w += PREV_SEASON[i] * olderWeight * p.w;
    n += PREV_SEASON[i] * olderWeight * p.n;
  });

  const metaDelta = meta ? clamp(logit(meta.wr), -0.15, 0.15) : -0.1;
  const prior = sigmoid(logit(base.unfamiliar(champ)) + 0.5 * metaDelta);
  const wr = shrink(w, n, prior, K.champion);

  // OP Score adds signal beyond wins, but wins already contain most of it.
  const scoreN = champ?.n ?? 0;
  const score = scoreN ? champ.score : null;
  const perf = scoreN ? clamp(0.1 * (score - base.score) * (scoreN / (scoreN + K.score)), -0.15, 0.15) : 0;

  return { strength: logit(wr) + perf, inRole, score, meta };
}

function laneMatchup(model, base, id, role, enemy, strength, meta) {
  const global = model.counters[`${id}:${role}`]?.[enemy];
  const metaWr = meta?.wr ?? 0.5;
  const globalWr = global ? shrink(global.w, global.n, metaWr, K.laneGlobal) : metaWr;
  const globalDelta = logit(globalWr) - logit(metaWr);

  const you = { w: 0, n: 0 };
  const now = model.champs[id]?.vs[enemy];
  const before = model.champs[id]?.vsPrev[enemy];
  if (now) { you.w += now.w; you.n += now.n; }
  if (before) { you.w += before.w; you.n += before.n; }
  const expected = sigmoid(strength + globalDelta);
  const youDelta = logit(shrink(you.w, you.n, expected, K.laneYou)) - logit(expected);

  // Your record into this enemy on your other champions.
  const any = model.enemy[enemy] ?? { w: 0, n: 0 };
  const restN = any.n - (now?.n ?? 0);
  const restW = any.w - (now?.w ?? 0);
  const anyDelta = logit(shrink(restW, restN, base.overall, K.laneAny)) - logit(base.overall);

  return { delta: globalDelta + youDelta + anyDelta, you, global: global ?? null };
}

/** Your results on this champion with these enemies anywhere on the other team. */
function enemyTeam(model, id, enemies, lane, wr) {
  let delta = 0;
  for (const e of enemies) {
    if (e === lane) continue;
    const rec = tally(model.games, (g) => g.c === id && g.lane !== e && g.enemies.includes(e));
    delta += logit(shrink(rec.w, rec.n, wr, K.enemyTeam)) - logit(wr);
  }
  return clamp(delta, -0.15, 0.15);
}

/** Your champions for a role, best covered first. */
function championPool(model, role) {
  const played = new Map();
  for (const g of model.games) if (g.r === role) played.set(g.c, (played.get(g.c) ?? 0) + 1);
  const total = (c) => c.n + c.prev.reduce((s, p) => s + p.n * 0.3, 0);
  return Object.entries(model.champs)
    .map(([id, c]) => ({ id: Number(id), games: total(c) }))
    // One game can be a role swap, two mean you play it there.
    .filter(({ id }) => played.get(id) >= 2 || (model.meta.roles[role]?.[id]?.rate ?? 0) >= 0.1)
    .sort((a, b) => b.games - a.games);
}

/** Popular, winning champions for the role, used only when your own pool runs dry. */
function metaPool(model, role) {
  return Object.entries(model.meta.roles[role] ?? {})
    .sort((a, b) => a[1].rank - b[1].rank)
    .slice(0, 12)
    .map(([id]) => ({ id: Number(id), games: 0 }));
}

function recommend(model, { role, enemies = [], lane = null, unavailable = new Set(), pickable = null, limit = 4 }) {
  const base = playerBaseline(model);
  const open = ({ id }) => !unavailable.has(id) && (!pickable || pickable.has(id));

  const rate = ({ id }) => {
    const { strength, inRole, score, meta } = championStrength(model, base, id, role);
    const matchup = lane ? laneMatchup(model, base, id, role, lane, strength, meta) : null;
    const total = strength + (matchup?.delta ?? 0);
    const win = sigmoid(total + enemyTeam(model, id, enemies, lane, sigmoid(strength)));
    const champ = model.champs[id];
    return {
      id,
      win,
      season: { w: champ?.w ?? 0, n: champ?.n ?? 0 },
      role: { w: inRole.w, n: inRole.n },
      score,
      lane: matchup && { you: matchup.you, global: matchup.global },
      form: model.games.filter((g) => g.c === id).slice(0, 10).map((g) => g.win).reverse(),
    };
  };
  const byWin = (a, b) => b.win - a.win;

  const pool = championPool(model, role).filter(open);
  const picks = pool.filter((c) => c.games >= 3).map(rate).sort(byWin).slice(0, limit);
  for (const more of [pool.filter((c) => c.games < 3), metaPool(model, role).filter(open)]) {
    if (picks.length >= 3) break;
    const seen = new Set(picks.map((p) => p.id));
    picks.push(...more.filter((c) => !seen.has(c.id)).map(rate).sort(byWin).slice(0, 3 - picks.length));
  }
  return picks;
}

module.exports = { ROLES, assignRoles, championPool, metaPool, recommend };
