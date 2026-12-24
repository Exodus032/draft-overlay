'use strict';
// Reads champion select from the League client's local API. Read only: it never
// picks, bans or sends anything.

const fs = require('node:fs/promises');
const http = require('node:http');
const https = require('node:https');
const path = require('node:path');

const ROLE = { top: 'TOP', jungle: 'JUNGLE', middle: 'MID', bottom: 'ADC', utility: 'SUPPORT' };
const REGION = { OC1: 'oce', LA1: 'lan', LA2: 'las' };
const SUMMONERS_RIFT = 11;

async function findInstall() {
  const file = path.join(process.env.ProgramData ?? 'C:/ProgramData', 'Riot Games/RiotClientInstalls.json');
  try {
    const { associated_client: clients = {} } = JSON.parse(await fs.readFile(file, 'utf8'));
    const dir = Object.keys(clients).find((d) => /League of Legends/i.test(d));
    if (dir) return dir;
  } catch (e) {
    if (e.code !== 'ENOENT') throw e;
  }
  return 'C:/Riot Games/League of Legends';
}

const roleOf = (player) => ROLE[player.assignedPosition?.toLowerCase()] ?? null;

/** Turns the client's session into what the ranking needs. */
function readSession(session) {
  const me = session.myTeam.find((p) => p.cellId === session.localPlayerCellId);
  const actions = session.actions.flat();
  const enemies = session.theirTeam.filter((p) => p.championId > 0);
  // Allies count from the moment they show a champion, the ranking follows when they change it.
  const allies = session.myTeam
    .filter((p) => p !== me)
    .map((p) => ({ id: p.championId || p.championPickIntent, role: roleOf(p) }))
    .filter((p) => p.id > 0);
  const unavailable = new Set([
    ...actions.filter((a) => a.type === 'ban' && a.completed).map((a) => a.championId),
    ...(session.bans?.myTeamBans ?? []),
    ...(session.bans?.theirTeamBans ?? []),
    ...actions
      .filter((a) => a.type === 'pick' && a.completed && a.actorCellId !== session.localPlayerCellId)
      .map((a) => a.championId),
    ...enemies.map((p) => p.championId),
  ]);
  unavailable.delete(0);
  unavailable.delete(-1);
  return {
    role: me ? roleOf(me) : null,
    current: me?.championId || me?.championPickIntent || null,
    banning: actions.some((a) => a.type === 'ban' && !a.completed && a.actorCellId === session.localPlayerCellId),
    allies: allies.map((p) => p.id),
    allyRoles: Object.fromEntries(allies.filter((p) => p.role).map((p) => [p.id, p.role])),
    enemies: enemies.map((p) => p.championId),
    enemyRoles: Object.fromEntries(enemies.filter(roleOf).map((p) => [p.championId, roleOf(p)])),
    unavailable,
  };
}

class LeagueClient {
  constructor(installDir) {
    this.lockfile = path.join(installDir, 'lockfile');
    this.auth = null;
    this.drafting = false;
    this.supported = false;
  }

  async connect() {
    try {
      const [, , port, password, protocol] = (await fs.readFile(this.lockfile, 'utf8')).trim().split(':');
      this.auth = { port, password, protocol };
    } catch (e) {
      if (e.code !== 'ENOENT' && e.code !== 'EBUSY') throw e;
      this.auth = null;
    }
    return this.auth;
  }

  /** Resolves to null when the client has nothing at that path. */
  request(endpoint) {
    const { port, password, protocol } = this.auth;
    return new Promise((resolve, reject) => {
      const req = (protocol === 'http' ? http : https).get({
        host: '127.0.0.1', port, path: endpoint,
        auth: `riot:${password}`,
        rejectUnauthorized: false, // the client signs its own certificate, and this only talks to localhost
        timeout: 3000,
      }, (res) => {
        let body = '';
        res.setEncoding('utf8');
        res.on('data', (d) => { body += d; });
        res.on('error', reject);
        res.on('end', () => {
          if (res.statusCode === 404) return resolve(null);
          if (res.statusCode !== 200) return reject(new Error(`League client answered ${res.statusCode}`));
          try { resolve(JSON.parse(body)); } catch (e) { reject(e); }
        });
      });
      req.on('timeout', () => req.destroy(new Error('League client did not answer')));
      req.on('error', reject);
    });
  }

  /** @returns {{status: 'closed'|'idle'|'draft', draft?: object}} */
  async poll() {
    if (!this.auth && !(await this.connect())) return { status: 'closed' };
    let session;
    try {
      session = await this.request('/lol-champ-select/v1/session');
      if (session && !this.drafting) this.supported = await this.isRift(session);
      this.drafting = Boolean(session);
      if (!session || !this.supported) return { status: 'idle' };
      const pickable = await this.request('/lol-champ-select/v1/pickable-champion-ids');
      return { status: 'draft', draft: { ...readSession(session), pickable: pickable?.length ? new Set(pickable) : null } };
    } catch (e) {
      // Client closed or restarted on another port. Read the lockfile again next time.
      this.auth = null;
      throw e;
    }
  }

  /** The account signed in to the client, null while it is closed or still logging in. */
  async account() {
    if (!this.auth) return null;
    const [me, locale] = await Promise.all([
      this.request('/lol-summoner/v1/current-summoner'),
      this.request('/riotclient/region-locale'),
    ]);
    if (!me?.gameName || !locale?.region) return null;
    return { gameName: me.gameName, tagLine: me.tagLine, region: REGION[locale.region] ?? locale.region.toLowerCase() };
  }

  async isRift(session) {
    if (session.benchEnabled) return false;
    const flow = await this.request('/lol-gameflow/v1/session');
    const map = flow?.gameData?.queue?.mapId || flow?.map?.id;
    return !map || map === SUMMONERS_RIFT;
  }
}

module.exports = { LeagueClient, findInstall, readSession };
