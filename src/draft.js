'use strict';
// Reads a draft the way a player would: who counters whom in any role, who works together,
// what the team is missing, which lanes a jungler can play through, and what the enemy can
// still pick to ruin it. Sizes come from real games (matchups.json), reasons from
// knowledge.js. Values are log-odds, a reason is { delta, text }.

const { TRAITS, whyBeats, whySuits, whyClashes, pinned } = require('./knowledge');
const { logit, sigmoid, clamp, shrink } = require('./odds');

const ROLES = ['TOP', 'JUNGLE', 'MID', 'ADC', 'SUPPORT'];
const LANES = [
  { name: 'top', roles: ['TOP'] },
  { name: 'mid', roles: ['MID'] },
  { name: 'bot', roles: ['ADC', 'SUPPORT'] },
];
const TENTHS = 0.004;       // one tenth of a point of win rate in log-odds
// How much of a measured pair carries over to who wins, fitted on 45,000 full Emerald+ games.
const BOT_FOES = 0.5;       // bot lane against bot lane decides less than its lane stats suggest
const BOT_DUO = 1.3;
const DUO = 1.9;
const LANE_GAMES = 850;     // games a live lane record has to outweigh, lane matchups differ by about 1.7 points
const LIMIT = 0.6;          // the most a draft can move a pick, about 15 points
const WORTH_SAYING = 0.04;  // one point of win rate
const STRONG_LANE = 0.06;
const THREAT = -0.1;        // a possible enemy pick this bad gets a warning
const COUNTERPICKED = 0.15; // how often the enemy finds the worst answer on purpose

const upper = (s) => s[0].toUpperCase() + s.slice(1);
const list = (team) => (team.length > 2 ? `${team[0].name} and ${team.length - 1} more` : team.map((c) => c.name).join(' and '));
const points = (delta) => Math.max(1, Math.round(Math.abs(delta) * 25));
const sum = (items, value) => items.reduce((total, item) => total + value(item), 0);

// ---------- what real games say ----------

const isBot = (role) => role === 'ADC' || role === 'SUPPORT';
const foeWeight = (a, b) => (isBot(a) && isBot(b) ? BOT_FOES : 1);

/** How `a` does against `b`, whichever of the two was looked up. */
function versus({ matchups }, a, b) {
  const seen = matchups.foes[`${a.id}:${a.role}`]?.[b.role]?.[b.id];
  return foeWeight(a.role, b.role) * TENTHS * (seen ?? -(matchups.foes[`${b.id}:${b.role}`]?.[a.role]?.[a.id] ?? 0));
}

/** How `a` does with `b` on the same team. */
function beside({ matchups }, a, b) {
  const weight = isBot(a.role) && isBot(b.role) ? BOT_DUO : DUO;
  return weight * TENTHS * (matchups.mates[`${a.id}:${a.role}`]?.[b.role]?.[b.id] ?? matchups.mates[`${b.id}:${b.role}`]?.[a.role]?.[a.id] ?? 0);
}

/** A lane matchup: the long-term number, updated with OP.GG's current record when it is loaded. */
function laneEdge(model, id, role, enemy) {
  const global = model.counters[`${id}:${role}`]?.[enemy] ?? null;
  const known = versus(model, { id, role }, { id: enemy, role });
  if (!global) return { global, delta: known };
  const usual = logit(model.meta.roles[role]?.[id]?.wr ?? 0.5);
  const weight = foeWeight(role, role);
  return { global, delta: weight * (logit(shrink(global.w, global.n, sigmoid(usual + known / weight), LANE_GAMES)) - usual) };
}

const against = (model, a, b) => (a.role === b.role ? laneEdge(model, a.id, a.role, b.id).delta : versus(model, a, b));

// ---------- why ----------

const isAssassin = (c) => c.burst === 3 && c.melee && c.mobile >= 2;
const isSlippery = (c) => c.mobile >= 2 || c.dash;
/** Squishy, no escape, and nothing to save itself with. */
const isStuck = (c) => c.front === 0 && c.mobile === 0 && c.peel < 3;

/** Why `a` beats `b`, best explanation first. Only asked when real games say that it does. */
function explainWin(a, b) {
  const written = whyBeats(a.key, b.key);
  if (written) return written;
  if (a.antidash && b.dash) return 'stops the dashes of {e}';
  if (a.spellshield && b.hook) return 'ignores the catch of {e}';
  if (a.shred === 3 && b.front === 3) return 'melts {e}';
  if (a.antiauto && b.autos) return 'shuts off the attacks of {e}';
  if (a.windwall && b.shot) return 'blocks the shots of {e}';
  if ((a.antimagic && b.damage === 'AP') || (a.armor && b.damage === 'AD')) return 'takes little damage from {e}';
  if (isAssassin(a) && isStuck(b)) return 'gets to {e} with no way out';
  if (a.peel === 3 && isAssassin(b)) return 'saves whoever {e} jumps on';
  if (a.front === 3 && isAssassin(b)) return 'is too tanky for {e}';
  if (a.role === 'JUNGLE' && b.role === 'JUNGLE' && a.invade && b.early <= 1) return 'can invade {e} early';
  if (a.role === 'JUNGLE' && a.gank === 3 && isStuck(b)) return 'ganks {e} with ease';
  if (!a.melee && b.melee && b.mobile === 0 && b.front < 3) return 'kites {e} from range';
  return null;
}

function matchupText(me, enemy, delta) {
  const [winner, loser] = delta > 0 ? [me, enemy] : [enemy, me];
  const why = explainWin(winner, loser)?.replace('{e}', loser.name);
  if (why) return winner === me ? upper(why) : `${enemy.name} ${why}`;
  return `Wins ${points(delta)}% ${delta > 0 ? 'more' : 'less'} into ${enemy.name}`;
}

function duoText(me, ally, delta) {
  const both = (test) => test(me) && test(ally);
  const either = (one, other) => (one(me) && other(ally)) || (one(ally) && other(me));
  let why;
  if (delta > 0) {
    why = whySuits(me.key, ally.key);
    if (!why && either((c) => c.airborne, (c) => c.knockup)) why = 'knock-ups start the ult';
    if (!why && either((c) => c.hyper, (c) => c.peel === 3)) why = 'keeps the carry alive';
    if (!why && either((c) => c.damage === 'AD', (c) => c.damage === 'AP')) why = 'mixes AD and AP damage';
  } else {
    why = whyClashes(me.key, ally.key);
    if (!why && both((c) => c.front === 3)) why = 'two tanks, little damage';
    if (!why && me.damage === ally.damage && me.damage !== 'MIX' && both((c) => c.front < 3)) why = `both deal ${me.damage}`;
  }
  return why ? `With ${ally.name}: ${why}` : `Wins ${points(delta)}% ${delta > 0 ? 'more' : 'less'} with ${ally.name}`;
}

// ---------- champions and lanes ----------

/** A champion with everything we know about it. Null for champions newer than the knowledge table. */
function describe(model, id, role) {
  const champ = model.meta.champs?.[id];
  const traits = TRAITS[champ?.key];
  return traits ? { ...traits, id: Number(id), name: champ.name, role } : null;
}

const team = (model, ids, roles) => ids.map((id) => describe(model, id, roles[id] ?? null)).filter(Boolean);

/** Lanes where both sides are known, with how far they lean your way. */
function readLanes(model, allies, enemies) {
  return LANES.map(({ name, roles }) => {
    const ours = allies.filter((c) => roles.includes(c.role));
    const theirs = enemies.filter((c) => roles.includes(c.role));
    const fights = ours.flatMap((a) => theirs.map((e) => ({ a, e, delta: against(model, a, e) })));
    const pair = (side) => (side.length === 2 ? beside(model, side[0], side[1]) : 0);
    return { name, ours, theirs, fights, edge: sum(fights, (f) => f.delta) + pair(ours) - pair(theirs) };
  }).filter((lane) => lane.fights.length);
}

/** Where a jungler should play this game, in words. */
function junglePlan(model, { allies = [], allyRoles = {}, enemies = [], enemyRoles = {} }) {
  const lanes = readLanes(model, team(model, allies, allyRoles), team(model, enemies, enemyRoles));
  if (!lanes.length) return null;
  const strong = lanes.reduce((a, b) => (b.edge > a.edge ? b : a));
  const weak = lanes.reduce((a, b) => (b.edge < a.edge ? b : a));
  const say = ({ name, ours, theirs, fights, edge }) => {
    const { a, e, delta } = fights.reduce((x, y) => (y.delta * edge > x.delta * edge ? y : x));
    const [winner, loser] = edge > 0 ? [a, e] : [e, a];
    const why = delta * edge > 0 && explainWin(winner, loser)?.replace('{e}', loser.name);
    const [ahead, behind] = edge > 0 ? [ours, theirs] : [theirs, ours];
    return { lane: name, why: why ? `${winner.name} ${why}` : `${list(ahead)} should beat ${list(behind)}` };
  };
  const plan = {
    strong: strong.edge >= STRONG_LANE ? say(strong) : null,
    weak: weak.edge <= -STRONG_LANE ? say(weak) : null,
  };
  return plan.strong || plan.weak ? plan : null;
}

// ---------- one champion against one draft ----------

/** One enemy. A pinned judgement counts when it is stronger than the numbers. */
function readEnemy(model, me, enemy, attached) {
  const measured = against(model, me, enemy);
  const pin = pinned(me.key, enemy.key);
  let delta = measured;
  if (pin && !(pin.alone && attached)) delta = pin.delta > 0 ? Math.max(measured, pin.delta) : Math.min(measured, pin.delta);
  return { delta, extra: delta - measured, text: matchupText(me, enemy, delta) };
}

function readPick(model, me, allies, enemies, lane) {
  const reasons = [];
  let total = 0;
  const add = (delta, text, worth = 0) => {
    total += delta;
    if (Math.abs(delta) >= worth) reasons.push({ delta, text });
  };

  const attached = enemies.some((c) => c.attach);
  for (const e of enemies) {
    const { delta, extra, text } = readEnemy(model, me, e, attached);
    add(delta, text, WORTH_SAYING);
    if (e.id === lane) total -= delta - extra; // the engine already counts the lane matchup itself
  }
  for (const a of allies) {
    const delta = beside(model, me, a);
    add(delta, duoText(me, a, delta), WORTH_SAYING);
  }

  countTeams(me, allies, enemies, add);
  return { total, reasons };
}

/**
 * What only shows once you count both teams. Other ideas were tested on the same 45,000 games
 * and made no difference once matchups are counted: no front line, no engage, divers without peel.
 */
function countTeams(me, allies, enemies, add) {
  // Little crowd control only costs games against three or more champions that are hard to catch.
  const slippery = enemies.filter(isSlippery);
  if (slippery.length >= 3 && allies.length >= 2 && sum(allies, (c) => c.cc) <= 1.25 * allies.length) {
    const need = 0.03 * (slippery.length - 2);
    if (me.cc >= 2) add(need, `Crowd control to catch ${list(slippery)}`);
    else if (me.cc === 0) add(-need, `No crowd control to catch ${list(slippery)}`);
  }
  if (allies.length < 3) return;

  const has = (type) => allies.some((c) => c.front < 3 && c.damage === type);
  const missing = ['AP', 'AD'].filter((type) => !has(type));
  if (missing.length === 1) {
    const brings = me.front < 3 && me.damage === missing[0];
    if (brings) add(0.05, `Your team has no ${missing[0]} damage yet`);
    else add(allies.length === 4 ? -0.1 : -0.05, `Your team would have no ${missing[0]} damage`);
  }
  if (allies.length === 4 && allies.every((c) => !c.melee)) {
    if (me.melee) add(0.04, 'The only melee champion on your team');
    else add(-0.08, 'Your team would be all ranged');
  }
}

/** Champions with reliable crowd control on each side, and enemies that are hard to catch. */
function countControl(model, { allies = [], current = null, enemies = [] }) {
  const ours = team(model, current ? [...allies, current] : allies, {});
  const theirs = team(model, enemies, {});
  if (!ours.length || !theirs.length) return null;
  const count = (side) => side.filter((c) => c.cc >= 2).length;
  return { ours: count(ours), theirs: count(theirs), slippery: theirs.filter(isSlippery).length };
}

/** The lane this jungler fits best, unless that is the strong side the plan already names. */
function bestLane(model, me, lanes) {
  const rated = lanes.map((lane) => ({
    name: lane.name,
    value: lane.edge + sum(lane.ours, (a) => beside(model, me, a)) + sum(lane.theirs, (e) => versus(model, me, e)),
  }));
  const best = rated.reduce((a, b) => (b.value > a.value ? b : a), { value: 0 });
  const strong = lanes.reduce((a, b) => (b.edge > a.edge ? b : a), { edge: STRONG_LANE });
  if (best.name === strong.name) return null;
  return best.value >= 1.5 * STRONG_LANE ? { delta: best.value / 2, text: `Best played through ${best.name}` } : null;
}

/** Every champion the enemy may still pick, with its chance to show up in that role. */
function openPicks(model, enemyRoles, taken) {
  const filled = new Set(Object.values(enemyRoles));
  const open = [];
  for (const role of ROLES) {
    if (filled.has(role)) continue;
    const pool = Object.entries(model.meta.roles[role] ?? {}).filter(([id, c]) => c.pick > 0 && !taken.has(Number(id)));
    const total = sum(pool, ([, c]) => c.pick);
    for (const [id, c] of pool) {
      const champ = describe(model, id, role);
      if (champ) open.push({ champ, chance: c.pick / total });
    }
  }
  return open;
}

/**
 * Prepares a draft once and returns a function that judges any champion in it:
 * { delta, reasons }, with the reasons that matter most first.
 */
function readDraft(model, draft) {
  const { role, lane = null, allies = [], allyRoles = {}, enemies = [], enemyRoles = {}, unavailable = new Set() } = draft;
  const ours = team(model, allies, allyRoles);
  const theirs = team(model, enemies, enemyRoles);
  const lanes = role === 'JUNGLE' ? readLanes(model, ours, theirs) : [];
  const futures = enemies.length < 5 ? openPicks(model, enemyRoles, new Set([...unavailable, ...allies, ...enemies])) : [];

  return (id) => {
    const me = describe(model, id, role);
    if (!me) return { delta: 0, reasons: [] };
    const { total, reasons } = readPick(model, me, ours, theirs, lane);
    const through = bestLane(model, me, lanes);
    if (through) reasons.push(through);

    let ahead = 0, worst = null;
    for (const { champ, chance } of futures) {
      if (champ.id === me.id) continue;
      const change = readPick(model, me, ours, [...theirs, champ], lane).total - total;
      ahead += chance * change;
      // A rare champion has to be a much worse surprise to be the one worth a warning.
      const weight = change * Math.sqrt(chance);
      if (change <= THREAT && (!worst || weight < worst.weight)) worst = { change, weight, champ };
    }
    if (worst) {
      ahead += COUNTERPICKED * worst.change;
      reasons.push({ delta: worst.change / 2, text: `Still open: ${readEnemy(model, me, worst.champ, worst.champ.attach).text}` });
    }
    reasons.sort((a, b) => Math.abs(b.delta) - Math.abs(a.delta));
    return { delta: clamp(total + ahead, -LIMIT, LIMIT), reasons };
  };
}

/**
 * Bans that help most: how often you would face a champion, times how strong it is and how
 * much it hurts the champions you are likely to play.
 */
function banTargets(model, { role, allies = [], enemies = [], enemyRoles = {}, unavailable = new Set() }, picks, limit = 3) {
  const mine = team(model, picks, Object.fromEntries(picks.map((id) => [id, role])));
  if (!mine.length) return [];
  const filled = new Set(Object.values(enemyRoles));
  const taken = new Set([...unavailable, ...allies, ...enemies, ...picks]);
  const bans = new Map();
  for (const other of ROLES) {
    if (filled.has(other)) continue;
    for (const [id, { wr, pick }] of Object.entries(model.meta.roles[other] ?? {})) {
      const champ = pick > 0 && !taken.has(Number(id)) ? describe(model, id, other) : null;
      if (!champ) continue;
      const hits = mine.map((me) => ({ me, ...readEnemy(model, me, champ, champ.attach) }));
      const worst = hits.reduce((a, b) => (b.delta < a.delta ? b : a));
      const harm = logit(wr) - sum(hits, (h) => h.delta) / hits.length;
      const ban = bans.get(champ.id) ?? { id: champ.id, value: 0, most: 0 };
      ban.value += (pick / 100) * harm;
      if (pick > ban.most) {
        ban.most = pick;
        ban.text = worst.delta <= -WORTH_SAYING ? worst.text : `${champ.name} wins ${(100 * wr).toFixed(0)}% of all games`;
      }
      bans.set(champ.id, ban);
    }
  }
  return [...bans.values()]
    .filter((b) => b.value > 0)
    .sort((a, b) => b.value - a.value)
    .slice(0, limit)
    .map(({ id, text }) => ({ id, text }));
}

module.exports = { ROLES, laneEdge, junglePlan, countControl, banTargets, readDraft };
