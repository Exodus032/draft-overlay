'use strict';

const $ = (id) => document.getElementById(id);
const ROLE_NAME = { TOP: 'top', JUNGLE: 'jungle', MID: 'mid', ADC: 'bot', SUPPORT: 'support' };

function el(tag, className, ...children) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  node.append(...children);
  return node;
}

function image(src, className, alt = '') {
  const node = el('img', className);
  node.alt = alt;
  if (src) node.src = src;
  return node;
}

const percent = (x) => `${Math.round(x * 100)}%`;
const tone = (rate) => (rate >= 0.52 ? 'good' : rate <= 0.48 ? 'bad' : '');

/** Your season on the champion, then how you play it and your recent record in this role. */
function recordLines(pick, role) {
  const { w, n } = pick.season;
  if (!n) return [el('p', 'line', 'New to you this season')];
  const { w: rw, n: rn } = pick.role;
  const inRole = rn ? `, ${ROLE_NAME[role]} ${rw}–${rn - rw}` : '';
  const detail = el('p', 'line', `Score ${pick.score.toFixed(1)}${inRole}`);
  detail.title = `Average OP Score this season${rn ? ', and your recent record in this role' : ''}`;
  return [el('p', 'line', `${w}–${n - w} (${percent(w / n)}) this season`), detail];
}

/** Your own record into the lane opponent, or everyone's when you have none. */
function matchupLine(pick, lane) {
  if (!lane) return '';
  const { you, global } = pick.lane;
  if (you.n) return el('p', 'line', 'You ', el('span', tone(you.w / you.n), `${you.w}–${you.n - you.w}`), ` vs ${lane.name}`);
  if (global) return el('p', 'line', 'Everyone ', el('span', tone(global.w / global.n), percent(global.w / global.n)), ` vs ${lane.name}`);
  return el('p', 'line', `No data vs ${lane.name}`);
}

function form(results) {
  const node = el('div', 'form', ...results.map((win) => el('i', win ? '' : 'loss')));
  node.title = 'Last ten games, newest on the right';
  return node;
}

/** Why this draft suits the champion or not, strongest first. */
function reasonList(reasons) {
  if (!reasons.length) return '';
  return el('ul', 'reasons', ...reasons.map(({ good, text }) => el('li', good ? 'plus' : 'minus', text)));
}

/** Shown while it is your turn to ban. */
function banRows(bans) {
  if (!bans?.length) return [];
  return [el('p', 'side-name', 'Worth a ban'), ...bans.map((ban) => {
    const reason = el('p', 'line', ban.text);
    reason.title = ban.text;
    return el('div', 'ban', image(ban.img, '', ban.name), reason);
  })];
}

/** Your lanes when you jungle, and how both teams compare on crowd control. */
function planLines({ plan, control }) {
  const line = (label, text) => el('p', 'line', el('span', 'side-name', label), ` ${text}`);
  const lines = [];
  if (plan?.strong) lines.push(line(`Strong side ${plan.strong.lane}`, plan.strong.why));
  if (plan?.weak) lines.push(line(`Weak side ${plan.weak.lane}`, plan.weak.why));
  if (control) {
    const catchable = control.slippery ? `, ${control.slippery} hard to catch` : '';
    lines.push(line('Crowd control', `${control.ours} of yours, ${control.theirs} of theirs${catchable}`));
  }
  return lines;
}

function pickCard(pick, index, view) {
  const first = index === 0;
  const card = el('article', `pick${first ? ' first' : ''}${pick.hovered ? ' hovered' : ''}`);
  const text = el('div', 'text', el('h2', 'name', pick.name), ...recordLines(pick, view.role), matchupLine(pick, view.lane));
  const win = el('div', 'win', percent(pick.win));
  win.title = 'Estimated chance to win';
  const side = el('div', 'side', first ? el('p', 'line', 'Est. win chance') : '', win, form(pick.form));
  if (first) card.append(image(pick.splash, 'art'), el('div', 'shade'), text, side, reasonList(pick.reasons));
  else card.append(image(pick.img, 'face'), text, side, reasonList(pick.reasons));
  return card;
}

function enemyRow(view) {
  if (!view.enemies?.length) return [];
  const label = el('p', '', view.lane ? `Lane vs ${view.lane.name}` : 'Click your opponent');
  return [label, ...view.enemies.map((enemy) => {
    const button = el('button', '', image(enemy.img, '', enemy.name));
    button.type = 'button';
    button.title = enemy.lane ? `${enemy.name}, your lane opponent` : `Set ${enemy.name} as your lane opponent`;
    button.setAttribute('aria-pressed', enemy.lane);
    button.onclick = () => draft.setLane(enemy.id);
    return button;
  })];
}

function note(view) {
  if (view.error && !view.picks?.length) return view.error;
  if (view.noAccount) return 'Add your Riot ID to see picks';
  if (view.loading) return 'Loading your ranked games from OP.GG';
  if (!view.role) return 'Choose your role to see picks';
  return 'No champion left to suggest';
}

let current = null;
function render() {
  const view = current;
  for (const button of $('roles').children) button.setAttribute('aria-pressed', button.dataset.role === view.role);
  $('enemies').replaceChildren(...enemyRow(view));
  $('bans').replaceChildren(...banRows(view.bans));
  $('plan').replaceChildren(...planLines(view));
  $('picks').replaceChildren(...(view.picks?.length
    ? view.picks.map((pick, i) => pickCard(pick, i, view))
    : [el('p', 'note', note(view))]));
  $('refresh').disabled = Boolean(view.refreshing);
  renderStatus();
}

function renderStatus() {
  const view = current;
  if (!view?.fetchedAt) return $('status').replaceChildren();
  const minutes = Math.floor((Date.now() - view.fetchedAt) / 60e3);
  const age = minutes < 1 ? 'just now' : minutes < 60 ? `${minutes} min ago` : `${Math.floor(minutes / 60)} h ago`;
  $('status').textContent = view.error ?? (view.refreshing ? 'Updating your games' : `${view.games} ranked games, updated ${age}`);
}

draft.onView((view) => { current = view; render(); });
$('roles').onclick = (e) => e.target.dataset.role && draft.setRole(e.target.dataset.role);
$('home').onclick = () => draft.openHome();
$('refresh').onclick = () => draft.refresh();
setInterval(renderStatus, 30e3);
new ResizeObserver(() => draft.setHeight($('panel').offsetHeight)).observe($('panel'));
