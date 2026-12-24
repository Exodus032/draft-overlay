'use strict';
// Rebuilds src/matchups.json from the last 30 days of Emerald+ ranked games on LoLalytics:
// how every champion does against every enemy and next to every ally, in any role.
// Run it after a patch that changes a lot: npm run research

const fs = require('node:fs');
const path = require('node:path');
const { OpGG } = require('../src/opgg');

const OUT = path.join(__dirname, '../src/matchups.json');
const LANE = { TOP: 'top', JUNGLE: 'jungle', MID: 'middle', ADC: 'bottom', SUPPORT: 'support' };
const ROLES = Object.keys(LANE);
const SLUG = { monkeyking: 'wukong' };
const PLAYED = 0.08;  // share of a champion's games a role needs to be looked up
const MIN_GAMES = 50;
const NOISE = 2500;   // variance of one game's result, in points squared
const SMALLEST = 3;   // tenths of a point, anything below is left out
const PARALLEL = 5;

async function ask(query, tries = 4) {
  const url = `https://a1.lolalytics.com/mega/?v=1&patch=30&tier=emerald_plus&queue=ranked&region=all&${query}`;
  for (let i = 0; ; i++) {
    try {
      const res = await fetch(url, { headers: { 'User-Agent': 'Mozilla/5.0' }, signal: AbortSignal.timeout(20e3) });
      const data = await res.json();
      if (data.counters || data.team) return data;
      throw new Error(`unexpected answer ${JSON.stringify(data).slice(0, 80)}`);
    } catch (e) {
      if (i >= tries) throw new Error(`${query}: ${e.message}`);
      await new Promise((done) => setTimeout(done, 1500 * (i + 1)));
    }
  }
}

/** Points above or below what both champions' own win rates predict, averaging to zero. */
function centre(rows) {
  const kept = rows.filter((r) => r.n >= MIN_GAMES);
  const games = kept.reduce((sum, r) => sum + r.n, 0);
  const mean = kept.reduce((sum, r) => sum + r.n * r.d, 0) / games;
  return kept.map((r) => ({ ...r, d: r.d - mean }));
}

/** Pulls every number toward zero by how much of the spread in its group is luck. */
function shrinkAll(groups) {
  const byRoles = {};
  for (const g of groups) (byRoles[`${g.role} ${g.other}`] ??= []).push(g);
  const out = {};
  for (const same of Object.values(byRoles)) {
    const rows = same.flatMap((g) => g.rows);
    const games = rows.reduce((sum, r) => sum + r.n, 0);
    const real = Math.max(0, rows.reduce((sum, r) => sum + r.n * (r.d ** 2 - NOISE / r.n), 0) / games);
    for (const { id, role, other, rows: own } of same) {
      const values = own
        .map((r) => [r.id, Math.round(10 * r.d * real / (real + NOISE / r.n))])
        .filter(([, v]) => Math.abs(v) >= SMALLEST);
      if (values.length) ((out[`${id}:${role}`] ??= {})[other] = Object.fromEntries(values));
    }
  }
  return out;
}

async function main() {
  const source = new OpGG({ gameName: '', tagLine: '', region: 'euw' }, '');
  source.cache = {};
  await source.fetchMeta();
  const { champs, roles } = source.cache.meta;
  const played = ROLES.flatMap((role) => Object.entries(roles[role])
    .filter(([, c]) => c.rate >= PLAYED)
    .map(([id]) => ({ id: Number(id), role, slug: SLUG[champs[id].key] ?? champs[id].key })));

  const foes = [], mates = [];
  const queue = played.flatMap((p) => [...ROLES.map((other) => ({ ...p, other })), p]);
  const total = queue.length;
  let done = 0;
  await Promise.all(Array.from({ length: PARALLEL }, async () => {
    for (let job = queue.pop(); job; job = queue.pop()) {
      const { id, role, slug, other } = job;
      if (other) {
        const { counters } = await ask(`ep=counter&c=${slug}&lane=${LANE[role]}&vslane=${LANE[other]}`);
        foes.push({ id, role, other, rows: centre(counters.map((c) => ({ id: c.cid, n: c.n, d: c.d2 }))) });
      } else {
        const { team } = await ask(`ep=build-team&c=${slug}&lane=${LANE[role]}`);
        for (const r of ROLES) {
          const rows = (team[LANE[r]] ?? []).map(([mate, , , d, , n]) => ({ id: mate, n, d }));
          mates.push({ id, role, other: r, rows: centre(rows) });
        }
      }
      if (++done % 300 === 0) console.log(`${done} of ${total}`);
    }
  }));

  // Same order every time, so a rerun only shows what changed.
  const byChampion = (a, b) => a.id - b.id || ROLES.indexOf(a.role) - ROLES.indexOf(b.role) || ROLES.indexOf(a.other) - ROLES.indexOf(b.other);
  foes.sort(byChampion);
  mates.sort(byChampion);
  const text = JSON.stringify({ date: new Date().toISOString().slice(0, 10), foes: shrinkAll(foes), mates: shrinkAll(mates) });
  fs.writeFileSync(OUT, text.replace(/("\d+:[A-Z]+":)/g, '\n$1') + '\n');
  console.log(`${played.length} champion roles, ${(text.length / 1024).toFixed(0)} KB`);
}

main().catch((e) => { console.error(e.message); process.exitCode = 1; });
