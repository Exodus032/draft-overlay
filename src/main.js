'use strict';

const { app, BrowserWindow, Menu, Tray, ipcMain, nativeImage, nativeTheme, screen } = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const { ROLES, assignRoles, recommend } = require('./engine');
const { junglePlan, countControl, banTargets } = require('./draft');
const { LeagueClient, findInstall } = require('./lcu');
const { OpGG, REGIONS, findSummoner, parseRiotId } = require('./opgg');
const { clientWindow, foregroundWindow } = require('./win32');
const { place, overlaps } = require('./dock');

const WIDTH = 304;
const REFRESH_AFTER = 5 * 60e3;
const ICON = path.join(__dirname, 'ui/icon.png');
const PRELOAD = path.join(__dirname, 'preload.js');
const SAMPLE_ALLIES = { TOP: 516, JUNGLE: 254, MID: 134, ADC: 145, SUPPORT: 89 }; // Ornn, Vi, Syndra, Kai'Sa, Leona
const SAMPLE_ENEMIES = [103, 5, 222, 412]; // Ahri, Xin Zhao, Jinx, Thresh
const SAMPLE_BANS = [238, 157]; // Zed, Yasuo

let overlay, home, tray, league;
let data = null;        // the current account's games, null until an account is set
let detected = null;    // account signed in to the League client
let preview = false;
let draft = null;       // what the client shows right now
let ranked = {};        // last ranking, reused until the draft or the data changes
let choice = {};        // role and lane opponent the user clicked, for this draft only
let error = null;
let clientStatus = 'closed';
let height = 480;
let settings = {};      // { account, offset }

const settingsFile = () => path.join(app.getPath('userData'), 'settings.json');
const saveSettings = () => fs.writeFileSync(settingsFile(), JSON.stringify(settings, null, 2));

// ---------- views ----------

/** Picks and jungle plan for the current draft. The client is polled far more often than it changes. */
function rank(model, situation) {
  const { unavailable, pickable, ...rest } = situation;
  const key = JSON.stringify([rest, [...unavailable], pickable && [...pickable]]);
  if (ranked.model !== model || ranked.key !== key) {
    const plan = situation.role === 'JUNGLE' ? junglePlan(model, situation) : null;
    const picks = recommend(model, situation);
    const likely = situation.current ? [situation.current] : picks.slice(0, 3).map((p) => p.id);
    const bans = situation.banning ? banTargets(model, situation, likely) : [];
    ranked = { model, key, result: { picks, plan, bans, control: countControl(model, situation) } };
  }
  return ranked.result;
}

function overlayView() {
  const model = data?.model;
  const role = choice.role ?? draft?.role ?? null;
  if (!model || !draft) return { role, loading: Boolean(data), noAccount: !data, error };

  const { champs } = model.meta;
  const show = (id) => ({ id, name: champs[id]?.name ?? `Champion ${id}`, img: champs[id]?.img ?? null });
  const picked = choice.lane !== undefined && (choice.lane === null || draft.enemies.includes(choice.lane));
  const known = { ...draft.enemyRoles };
  if (picked && choice.lane) {
    for (const id of draft.enemies) if (known[id] === role) delete known[id];
    known[choice.lane] = role;
  }
  const enemyRoles = assignRoles(draft.enemies, model.meta, known);
  const lane = picked ? choice.lane : draft.enemies.find((id) => enemyRoles[id] === role) ?? null;
  const allyRoles = assignRoles(draft.allies, model.meta, draft.allyRoles);

  const { picks = [], bans = [], plan, control } = role ? rank(model, { ...draft, role, lane, enemyRoles, allyRoles }) : {};
  return {
    role, lane: lane && show(lane), plan, control, error,
    bans: bans.map((b) => ({ ...b, ...show(b.id) })),
    picks: picks.map((p, i) => ({
      ...p, ...show(p.id), splash: splash(champs[p.id]?.img), hovered: p.id === draft.current,
      reasons: p.reasons.slice(0, i === 0 ? 3 : 2).map(({ delta, text }) => ({ good: delta > 0, text })),
    })),
    enemies: draft.enemies.map((id) => ({ ...show(id), lane: id === lane })),
    games: model.season.n, fetchedAt: model.fetchedAt, refreshing: Boolean(data.pending),
  };
}

function homeView() {
  return {
    account: settings.account ?? null,
    detected, regions: REGIONS, preview, clientStatus, error,
    loading: Boolean(data?.pending),
    games: data?.model?.season.n ?? null,
  };
}

const splash = (img) => {
  const key = img && /\/champion\/(\w+)\.png/.exec(img)?.[1];
  return key ? `https://ddragon.leagueoflegends.com/cdn/img/champion/centered/${key}_0.jpg` : null;
};

const sent = new WeakMap();
function send(win, view) {
  if (!win || win.isDestroyed()) return;
  const text = JSON.stringify(view);
  if (sent.get(win) === text) return;
  sent.set(win, text);
  win.webContents.send('view', view);
}

function push() {
  send(overlay, overlayView());
  send(home, homeView());
  updateTray();
}

// ---------- data ----------

const loadingRoles = new Set();
async function loadCounters(role) {
  const source = data;
  if (!source?.model || !role || loadingRoles.has(role)) return;
  loadingRoles.add(role);
  try {
    if (await source.loadCounters(role)) push();
  } catch (e) {
    console.error('Matchup data:', e.message);
  } finally {
    // Retry failed pages at most once a minute, a finished role is served from the cache.
    setTimeout(() => loadingRoles.delete(role), 60e3);
  }
}

async function refresh(force = false) {
  const source = data;
  if (!source || (!force && Date.now() - (source.model?.fetchedAt ?? 0) < REFRESH_AFTER)) return;
  const run = source.refresh();
  push();
  let failure = null;
  try {
    await run;
  } catch (e) {
    console.error('OP.GG:', e);
    failure = source.model ? 'OP.GG unreachable, using saved data' : `Could not load OP.GG data: ${e.message}`;
  }
  if (source !== data) return; // account changed meanwhile
  error = failure;
  push();
}

/** Loads an account's games, then matchups for the roles it actually plays. */
async function useAccount(account) {
  data = new OpGG(account, path.join(app.getPath('userData'), 'accounts'));
  const source = data;
  error = null;
  loadingRoles.clear();
  await source.open();
  await refresh();
  if (source !== data || !source.model) return;
  const { games } = source.model;
  const share = (role) => games.filter((g) => g.r === role).length / Math.max(games.length, 1);
  for (const role of ROLES.filter((r) => share(r) >= 0.05).sort((a, b) => share(b) - share(a))) await loadCounters(role);
}

/** Checks what was typed and switches to it. Returns a message when it is not usable. */
async function setAccount({ riotId, region }) {
  const id = parseRiotId(String(riotId));
  if (!id) return 'Add the tag too, like Name#EUW';
  if (!REGIONS.includes(region)) return 'Choose your region';
  let summoner;
  try {
    summoner = await findSummoner({ ...id, region });
  } catch (e) {
    console.error('OP.GG:', e);
    return 'OP.GG did not answer, try again in a moment';
  }
  if (!summoner) return `No account with that name on ${region.toUpperCase()}`;
  settings.account = { gameName: summoner.game_name, tagLine: summoner.tagline, region };
  saveSettings();
  choice = {};
  useAccount(settings.account);
  push();
  return null;
}

// ---------- champion select ----------

function sampleDraft() {
  const counts = {};
  for (const g of data?.model?.games ?? []) counts[g.r] = (counts[g.r] ?? 0) + 1;
  const main = ROLES.reduce((a, b) => ((counts[b] ?? 0) > (counts[a] ?? 0) ? b : a), 'MID');
  const team = Object.entries(SAMPLE_ALLIES).filter(([role]) => role !== main);
  const allies = team.map(([, id]) => id);
  return {
    role: main, current: null, enemies: SAMPLE_ENEMIES, enemyRoles: {},
    allies, allyRoles: Object.fromEntries(team.map(([role, id]) => [id, role])),
    unavailable: new Set([...allies, ...SAMPLE_ENEMIES, ...SAMPLE_BANS]), pickable: null,
  };
}

async function tick() {
  let result;
  try {
    result = await league.poll();
    detected = result.status === 'closed' ? null : detected ?? await league.account();
  } catch (e) {
    if (e.code !== 'ECONNREFUSED') console.error('League client:', e.message);
    result = { status: 'closed' };
    detected = null;
  }
  const wasDrafting = clientStatus === 'draft';
  clientStatus = result.status;

  if (result.status === 'draft') {
    if (!wasDrafting) {
      preview = false;
      choice = {};
      refresh();
    }
    draft = result.draft;
  } else {
    draft = preview ? sampleDraft() : null;
  }
  if (draft) loadCounters(choice.role ?? draft.role);
  push();
  dock();
  clearTimeout(tick.timer);
  tick.timer = setTimeout(tick, clientStatus === 'draft' ? 600 : 2000);
}

function setPreview(on) {
  preview = on && clientStatus !== 'draft';
  choice = {};
  if (clientStatus !== 'draft') draft = preview ? sampleDraft() : null;
  if (draft) loadCounters(draft.role);
  push();
  dock();
}

// ---------- overlay window ----------

function dock() {
  if (!draft) return hideOverlay();
  const size = { width: WIDTH, height };

  if (clientStatus !== 'draft') {
    if (!overlay.isVisible()) {
      const { workArea: a } = screen.getPrimaryDisplay();
      overlay.setBounds({ x: a.x + a.width - WIDTH - 24, y: a.y + 24, ...size });
      overlay.showInactive();
    }
    return;
  }

  const client = clientWindow();
  if (!client) return hideOverlay();
  const areas = screen.getAllDisplays().map((d) => d.workArea);
  const bounds = place(screen.screenToDipRect(null, client.rect), size, areas, settings.offset);

  // Step aside when another app is in front of the spot we would cover.
  const front = foregroundWindow();
  const covered = front?.rect && Number(front.hwnd) !== Number(client.hwnd)
    && overlaps(screen.screenToDipRect(null, front.rect), bounds);
  if (covered) return hideOverlay();

  const now = overlay.getBounds();
  const moved = ['x', 'y', 'width', 'height'].some((k) => now[k] !== bounds[k]);
  if (moved && Date.now() - lastDrag > 500) overlay.setBounds(bounds);
  if (!overlay.isVisible()) overlay.showInactive();
}

function hideOverlay() {
  if (overlay.isVisible()) overlay.hide();
}

let lastDrag = 0;
let dragTimer;
function rememberDrag(bounds) {
  lastDrag = Date.now();
  const client = clientStatus === 'draft' && clientWindow();
  if (!client) return;
  const rect = screen.screenToDipRect(null, client.rect);
  settings.offset = { x: bounds.x - rect.x, y: bounds.y - rect.y };
  clearTimeout(dragTimer);
  dragTimer = setTimeout(saveSettings, 500);
}

function createOverlay() {
  overlay = new BrowserWindow({
    width: WIDTH, height, show: false,
    frame: false, transparent: true, resizable: false, maximizable: false, minimizable: false,
    skipTaskbar: true, focusable: false, hasShadow: false, title: 'Draft Picks overlay',
    webPreferences: { preload: PRELOAD, backgroundThrottling: false },
  });
  overlay.setAlwaysOnTop(true, 'screen-saver');
  overlay.on('will-move', (_, bounds) => rememberDrag(bounds));
  return overlay.loadFile(path.join(__dirname, 'ui/overlay.html'));
}

// ---------- account window ----------

async function showHome() {
  if (home) {
    home.show();
    home.focus();
    return;
  }
  home = new BrowserWindow({
    width: 400, height: 344, useContentSize: true, show: false, resizable: false, maximizable: false,
    autoHideMenuBar: true, backgroundColor: '#141415', icon: ICON, title: 'Draft Picks',
    webPreferences: { preload: PRELOAD },
  });
  home.removeMenu();
  home.on('closed', () => { home = null; });
  await home.loadFile(path.join(__dirname, 'ui/home.html'));
  sent.delete(home); // anything sent while the page was loading was lost
  push();
  home?.show();
}

// ---------- tray ----------

let lastTray = '';
function updateTray() {
  const status = {
    closed: 'Waiting for the League client',
    idle: 'Waiting for champion select',
    draft: 'In champion select',
  }[clientStatus];
  const { account } = settings;
  const key = JSON.stringify([status, account, preview]);
  if (key === lastTray) return;
  lastTray = key;
  tray.setToolTip(`Draft Picks\n${status}`);
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: account ? `${account.gameName}#${account.tagLine}` : 'No account yet', enabled: false },
    { label: status, enabled: false },
    { type: 'separator' },
    { label: 'Open Draft Picks', click: showHome },
    { label: 'Show a sample draft', type: 'checkbox', checked: preview, click: () => setPreview(!preview) },
    { label: 'Update my games', enabled: Boolean(account), click: () => refresh(true) },
    { label: 'Reset overlay position', click: () => { delete settings.offset; saveSettings(); } },
    { type: 'separator' },
    { label: 'Quit', click: () => app.quit() },
  ]));
}

// ---------- start ----------

function listen() {
  ipcMain.on('role', (_, role) => {
    if (!ROLES.includes(role)) return;
    choice = { role };
    loadCounters(role);
    push();
  });
  ipcMain.on('lane', (_, id) => {
    choice.lane = overlayView().lane?.id === id ? null : id;
    push();
  });
  ipcMain.on('refresh', () => refresh(true));
  ipcMain.on('home', showHome);
  ipcMain.on('preview', (_, on) => setPreview(Boolean(on)));
  ipcMain.on('height', (_, value) => {
    height = Math.min(Math.max(Math.ceil(value), 120), 880);
    if (overlay.isVisible()) overlay.setBounds({ ...overlay.getBounds(), width: WIDTH, height });
  });
  ipcMain.handle('account', (_, input) => setAccount(input));
}

async function start() {
  nativeTheme.themeSource = 'dark';
  try { settings = JSON.parse(fs.readFileSync(settingsFile(), 'utf8')); } catch { settings = {}; }
  league = new LeagueClient(process.env.LEAGUE_DIR ?? await findInstall());
  tray = new Tray(nativeImage.createFromPath(ICON).resize({ width: 16, height: 16, quality: 'best' }));
  tray.on('click', showHome);
  listen();
  await createOverlay();
  if (settings.account) useAccount(settings.account);
  tick();
  await showHome();
}

if (app.requestSingleInstanceLock()) {
  app.on('second-instance', showHome);
  app.on('window-all-closed', () => {}); // keeps running in the tray
  app.whenReady().then(start);
} else {
  app.quit();
}
