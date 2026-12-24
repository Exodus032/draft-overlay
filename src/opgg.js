'use strict';
// Loads your ranked record and global champion data from OP.GG.
//  - champions page: season totals and same-lane records per champion
//  - games API: full recent matches (OP.GG keeps roughly the last six weeks, we keep what we saw)
//  - champion pages: win rate per role and per lane matchup

const fs = require('node:fs/promises');
const path = require('node:path');
const { ROLES, championPool, metaPool } = require('./engine');
const matchups = require('./matchups.json');

const API = 'https://lol-api-summoner.op.gg/api';
const HEADERS = {
  'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0 Safari/537.36',
  Origin: 'https://op.gg',
  Referer: 'https://op.gg/',
};
const REGIONS = ['euw', 'eune', 'na', 'kr', 'br', 'jp', 'lan', 'las', 'oce', 'tr', 'ru', 'me', 'sg', 'tw', 'vn'];
const SEASON_STATS = '{"game_type":"RANKED","season_id":';
const HOUR = 3600e3;
const META_TTL = 24 * HOUR;
const META_VERSION = 2; // raise when fetchMeta stores something new
const COUNTER_TTL = 72 * HOUR;
const PAGE_LIMIT = 60;

async function get(url) {
  const res = await fetch(url, { headers: HEADERS, signal: AbortSignal.timeout(30e3) });
  if (!res.ok) throw new Error(`OP.GG answered ${res.status} for ${new URL(url).pathname}`);
  return res;
}

/** OP.GG pages ship their data as escaped chunks inside script tags. */
async function pageData(url) {
  const html = await (await get(url)).text();
  let out = '';
  for (const m of html.matchAll(/self\.__next_f\.push\(\[1,("(?:[^"\\]|\\.)*")\]\)/g)) out += JSON.parse(m[1]);
  return out;
}

/** Parses the JSON object or array that starts at `start`. */
function jsonAt(text, start) {
  let depth = 0, inString = false;
  for (let i = start; i < text.length; i++) {
    const ch = text[i];
    if (inString) {
      if (ch === '\\') i++;
      else if (ch === '"') inString = false;
    } else if (ch === '"') inString = true;
    else if (ch === '{' || ch === '[') depth++;
    else if ((ch === '}' || ch === ']') && --depth === 0) return JSON.parse(text.slice(start, i + 1));
  }
  throw new Error('OP.GG page data was cut off');
}

function find(text, marker, what) {
  const i = text.indexOf(marker);
  if (i < 0) throw new Error(`OP.GG page layout changed: ${what} not found`);
  return i;
}

/** Null when the account has no ranked games that season. */
function parseChampionStats(text) {
  const at = text.indexOf(SEASON_STATS);
  return at < 0 ? null : jsonAt(text, at);
}

/** Splits "Name#TAG". Returns null when either half is missing. */
function parseRiotId(text) {
  const at = text.lastIndexOf('#');
  const gameName = text.slice(0, at).trim();
  const tagLine = text.slice(at + 1).trim();
  return at > 0 && gameName && tagLine ? { gameName, tagLine } : null;
}

function parseSeasons(text) {
  const i = find(text, '"seasons":[', 'season list');
  return jsonAt(text, i + '"seasons":'.length);
}

/**
 * This season's games that OP.GG has not added to its season totals yet, given newest first.
 * The totals lag behind and carry no reliable date, but they always cover a run of games
 * from the season start, so the first game they have no room for marks where they stop.
 */
function missingFromTotals(games, champs) {
  const seen = {};
  const count = (key) => (seen[key] = (seen[key] ?? 0) + 1);
  for (let i = games.length - 1; i >= 0; i--) {
    const { c, win, lane } = games[i];
    const total = champs[c] ?? { w: 0, n: 0, vs: {} };
    const room = win ? total.w : total.n - total.w;
    if (count(`${c} ${win}`) > room || (lane && count(`${c} vs ${lane}`) > (total.vs[lane]?.n ?? 0))) return games.slice(0, i + 1);
  }
  return [];
}

function parseGame(raw, puuid) {
  if (raw.is_remake) return null;
  const me = raw.participants.find((p) => p.summoner.puuid === puuid);
  if (!me?.position) return null;
  const foes = raw.participants.filter((p) => p.team_key !== me.team_key);
  return {
    id: raw.id,
    t: Date.parse(raw.created_at),
    major: Number.parseInt(raw.version, 10), // 16 for every 2026 patch
    c: me.champion_id,
    r: me.position,
    win: me.stats.result === 'WIN',
    score: me.stats.op_score,
    lane: foes.find((p) => p.position === me.position)?.champion_id ?? null,
    enemies: foes.map((p) => p.champion_id),
  };
}

const record = (s) => ({ w: s.win, n: s.play });
const add = (map, id, win) => {
  const r = (map[id] ??= { w: 0, n: 0 });
  r.n++;
  if (win) r.w++;
};

/** Looks an account up. Returns null when OP.GG does not know it. */
async function findSummoner({ gameName, tagLine, region }) {
  const riotId = encodeURIComponent(`${gameName}#${tagLine}`);
  const { data } = await (await get(`${API}/v3/${region}/summoners?riot_id=${riotId}&hl=en_US`)).json();
  const same = (a, b) => a.replace(/\s/g, '').toLowerCase() === b.replace(/\s/g, '').toLowerCase();
  return data.find((s) => same(s.game_name, gameName) && same(s.tagline, tagLine)) ?? null;
}

class OpGG {
  constructor({ gameName, tagLine, region }, cacheDir) {
    Object.assign(this, { gameName, tagLine, region });
    const name = encodeURIComponent(`${region}-${gameName}-${tagLine}`.toLowerCase());
    this.cacheFile = path.join(cacheDir, `${name}.json`);
    this.cache = null;
    this.model = null;
    this.pending = null;
    this.saving = Promise.resolve();
  }

  /** Reads the last saved data, so picks are ready before any request finishes. */
  async open() {
    try {
      this.cache = JSON.parse(await fs.readFile(this.cacheFile, 'utf8'));
    } catch (e) {
      if (e.code !== 'ENOENT' && !(e instanceof SyntaxError)) throw e;
    }
    this.cache ??= { games: [], counters: {} };
    if (this.cache.stats && this.cache.meta) this.model = this.build();
    return this.model;
  }

  /** Saves one after another, since several loads can finish together. */
  save() {
    return (this.saving = this.saving.catch(() => {}).then(() => this.write()));
  }

  async write() {
    await fs.mkdir(path.dirname(this.cacheFile), { recursive: true });
    await fs.writeFile(this.cacheFile + '.tmp', JSON.stringify(this.cache));
    await fs.rename(this.cacheFile + '.tmp', this.cacheFile);
  }

  /** Fetches whatever is newer than the cache. Concurrent calls share one run. */
  refresh() {
    return (this.pending ??= this.load().finally(() => { this.pending = null; }));
  }

  async load() {
    const summoner = await findSummoner(this);
    if (!summoner) throw new Error(`${this.gameName}#${this.tagLine} was not found on ${this.region.toUpperCase()}`);

    const [stats, games] = await Promise.all([this.fetchStats(), this.fetchGames(summoner), this.fetchMeta()]);
    this.cache.stats = stats;
    this.cache.games = games;
    this.cache.fetchedAt = Date.now();
    this.model = this.build();
    await this.save();
    return this.model;
  }

  async fetchStats() {
    const url = `https://op.gg/lol/summoners/${this.region}/${encodeURIComponent(this.gameName)}-${encodeURIComponent(this.tagLine)}/champions`;
    const text = await pageData(url);
    const list = parseSeasons(text);
    const seasons = list.map((s) => s.value);
    const current = parseChampionStats(text) ?? { season_id: seasons[0] };
    const past = seasons.slice(seasons.indexOf(current.season_id) + 1).slice(0, 2);
    const old = this.cache.stats;
    const reuse = old?.current.season_id === current.season_id && old.previous.length === past.length;
    const previous = reuse ? old.previous : await Promise.all(past.map(async (id) => {
      return slim(parseChampionStats(await pageData(`${url}?season_id=${id}`)) ?? { season_id: id });
    }));
    const year = Number(/20\d\d/.exec(list.find((s) => s.value === current.season_id)?.label)?.[0]);
    return { current: slim(current), previous, major: year ? year - 2010 : null };
  }

  async fetchGames({ summoner_id: id, puuid }) {
    const known = new Map(this.cache.games.map((g) => [g.id, g]));
    let before = '';
    for (let page = 0; page < PAGE_LIMIT; page++) {
      const { data, meta } = await (await get(`${API}/${this.region}/summoners/${id}/games?limit=20&game_type=ranked&hl=en_US${before}`)).json();
      const reachedKnown = data.some((g) => known.has(g.id));
      for (const raw of data) {
        const game = parseGame(raw, puuid);
        if (game) known.set(game.id, game);
      }
      if (!data.length || (reachedKnown && this.cache.complete)) break;
      before = `&ended_at=${encodeURIComponent(meta.last_game_created_at)}`;
    }
    this.cache.complete = true;
    return [...known.values()].sort((a, b) => b.t - a.t);
  }

  async fetchMeta() {
    const old = this.cache.meta;
    if (old?.version === META_VERSION && Date.now() - old.at < META_TTL) return;
    const pages = await Promise.all(ROLES.map((r) => pageData(`https://op.gg/lol/champions?position=${r.toLowerCase()}`)));
    const champs = {}, idByKey = {}, roles = {};
    for (const c of jsonAt(pages[0], find(pages[0], '[{"key":"aatrox","id":', 'champion list'))) {
      champs[c.id] = { key: c.key, name: c.name, img: c.image_url };
      idByKey[c.key] = c.id;
    }
    ROLES.forEach((role, i) => {
      const at = pages[i].search(/\[\{"key":"[^"]+","name":"[^"]+","image_url":"[^"]+","positionName":/);
      if (at < 0) throw new Error(`OP.GG page layout changed: ${role} tier list not found`);
      roles[role] = {};
      for (const c of jsonAt(pages[i], at)) {
        roles[role][idByKey[c.key]] = {
          wr: c.positionWinRate / 100, rate: c.positionRoleRate, rank: c.positionRank, pick: c.positionPickRate,
        };
      }
    });
    this.cache.meta = { version: META_VERSION, at: Date.now(), champs, idByKey, roles };
  }

  /** Global lane matchups for the champions that could be suggested in a role. */
  async loadCounters(role) {
    const model = this.model;
    const own = championPool(model, role).filter((c) => c.games >= 3).slice(0, 14);
    const wanted = own.length >= 6 ? own : [...own, ...metaPool(model, role).slice(0, 8)];
    const stale = wanted
      .map((c) => c.id)
      .filter((id) => Date.now() - (this.cache.counters[`${id}:${role}`]?.at ?? 0) > COUNTER_TTL);
    if (!stale.length) return false;

    const { champs, idByKey } = this.cache.meta;
    const queue = [...new Set(stale)];
    let failure = null;
    await Promise.all(Array.from({ length: 4 }, async () => {
      for (let id = queue.pop(); id; id = queue.pop()) {
        try {
          const text = await pageData(`https://op.gg/lol/champions/${champs[id].key}/counters/${role.toLowerCase()}`);
          const at = text.indexOf('{"data":[{"play":');
          const vs = {};
          if (at >= 0) for (const c of jsonAt(text, at).data) vs[idByKey[c.champion.key]] = { w: c.win, n: c.play };
          this.cache.counters[`${id}:${role}`] = { at: Date.now(), vs };
        } catch (e) { failure = e; }
      }
    }));
    this.model = this.build();
    await this.save();
    if (failure) throw failure;
    return true;
  }

  build() {
    const { stats, meta, counters } = this.cache;
    const games = this.cache.games.map((g) => ({ ...g, thisSeason: !stats.major || g.major === stats.major }));
    const model = {
      fetchedAt: this.cache.fetchedAt,
      season: { ...stats.current.total },
      champs: structuredClone(stats.current.champs),
      enemy: structuredClone(stats.current.enemy),
      games, meta, matchups,
      counters: Object.fromEntries(Object.entries(counters).map(([k, v]) => [k, v.vs])),
    };
    const champ = (id) => (model.champs[id] ??= { w: 0, n: 0, score: 0, vs: {} });

    for (const g of missingFromTotals(games.filter((x) => x.thisSeason), stats.current.champs)) {
      const c = champ(g.c);
      c.score = (c.score * c.n + g.score) / (c.n + 1);
      c.n++;
      model.season.n++;
      if (g.win) { c.w++; model.season.w++; }
      if (g.lane) { add(c.vs, g.lane, g.win); add(model.enemy, g.lane, g.win); }
    }
    stats.previous.forEach((season, i) => {
      for (const id of Object.keys(season.champs)) champ(id);
      for (const [id, c] of Object.entries(model.champs)) {
        const old = season.champs[id];
        (c.prev ??= [])[i] = { w: old?.w ?? 0, n: old?.n ?? 0 };
        c.vsPrev ??= {};
        for (const [e, r] of Object.entries(old?.vs ?? {})) {
          const sum = (c.vsPrev[e] ??= { w: 0, n: 0 });
          sum.w += r.w;
          sum.n += r.n;
        }
      }
    });
    for (const c of Object.values(model.champs)) { c.prev ??= []; c.vsPrev ??= {}; }
    return model;
  }
}

function slim(stats) {
  const champs = {}, enemy = {};
  for (const c of stats.my_champion_stats ?? []) {
    if (!c.id) continue;
    champs[c.id] = {
      ...record(c),
      score: c.op_score,
      vs: Object.fromEntries((c.match_up_stats ?? []).map((m) => [m.id, record(m)])),
    };
  }
  for (const c of stats.opponent_champion_stats ?? []) if (c.id) enemy[c.id] = record(c);
  return { season_id: stats.season_id, total: { w: stats.win ?? 0, n: stats.play ?? 0 }, champs, enemy };
}

module.exports = { OpGG, REGIONS, findSummoner, missingFromTotals, parseRiotId };
