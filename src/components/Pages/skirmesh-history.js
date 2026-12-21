// Shared by the website and Field Companion. Results live only inside the
// current disclosure. The server selects the account and keeps the raw game.
import { actionCards } from './skirmesh-career.js';

const count = value => Number.isSafeInteger(value) && value >= 0;
const score = value => Number.isFinite(value) && Math.abs(value) <= Number.MAX_SAFE_INTEGER;
const label = value => typeof value === 'string' && value.trim().length > 0;
const positive = value => count(value) && value > 0;
const number = new Intl.NumberFormat('en-US', {maximumSignificantDigits: 15});
const fmt = value => number.format(value);
const clock = new Intl.DateTimeFormat('en-US', {
  month:'short', day:'numeric', year:'numeric', hour:'numeric', minute:'2-digit', timeZone:'America/Los_Angeles',
});
function el(tag, text, cls) {
  const node = document.createElement(tag);
  if (cls) node.className = 'sk-log-' + cls;
  if (text !== undefined) node.textContent = text;
  return node;
}
const note = text => el('p', text, 'note');
const heading = text => el('h4', text, 'heading');
function button(text, fn) {
  const btn = el('button', text, 'button');
  btn.type = 'button';
  btn.onclick = fn;
  return btn;
}
function time(value) {
  const node = el('time', clock.format(new Date(value)) + ' PT');
  node.dateTime = value;
  return node;
}

export function bandText(n) {
  if (!count(n)) return '';
  return n === 1 ? '1 linked wristband' : fmt(n) + ' linked wristbands';
}
export const bandHelp = 'Skirmesh counts all linked bands. Staff still confirm your wristband at check-in.';

function metrics(pairs) {
  const group = el('div', undefined, 'metrics');
  for (const [name,value] of pairs) {
    const entry = el('span');
    entry.append(el('small', name), el('strong', value));
    group.append(entry);
  }
  return group;
}

function liveView(data) {
  const game = data?.game;
  if (data?.live === false && game === null) {
    if (data.sync?.stale) return note('At the last check, no Skirmesh game was running.');
    return note('No Skirmesh game is running.');
  }
  if (data?.live !== true || !label(game?.name) || typeof game.isPaused !== 'boolean' ||
      !Array.isArray(game.teams) || game.teams.some(row => !label(row?.name) || !count(row.players))) {
    throw Error('Invalid live game');
  }
  const panel = el('div', undefined, 'live');
  const state = game.isPaused ? 'Paused' : 'Playing';
  panel.append(heading((data.sync?.stale ? 'Last seen · ' : '') + state + ' · ' + game.name));
  const teams = el('div', undefined, 'teams');
  for (const row of game.teams) {
    const team = el('span');
    if (/^#[a-f0-9]{6}$/i.test(row.color)) team.style.borderLeftColor = row.color;
    team.append(el('strong', row.name), fmt(row.players) + (row.players === 1 ? ' player' : ' players'));
    teams.append(team);
  }
  panel.append(teams, note('These are team counts. Tap your wristband at the station to register.'));
  return panel;
}

function validGame(game) {
  return positive(game?.id) && label(game.name) && Number.isFinite(Date.parse(game.startTime)) &&
    Date.parse(game.endTime) >= Date.parse(game.startTime) && (game.team === null || label(game.team)) &&
    score(game.points) && positive(game.rank) && [game.objectives,game.assists,game.impact].every(count) &&
    game.actions && typeof game.actions === 'object' && !Array.isArray(game.actions) &&
    Object.entries(game.actions).every(([key,n]) => label(key) && count(n)) &&
    Array.isArray(game.locations) && game.locations.every(loc => label(loc?.name) && count(loc.count)) &&
    Array.isArray(game.patches) && game.patches.every(label);
}

function tally(title, rows) {
  const list = el('ul', undefined, 'tally');
  list.setAttribute('aria-label', title);
  for (const {name,count:n} of rows) {
    const item = el('li');
    item.append(el('span', name), el('strong', fmt(n)));
    list.append(item);
  }
  return list;
}

function patchName(id) {
  return id.split('-').map(word => ['mvp', 'vip', 'hq'].includes(word) ? word.toUpperCase()
    : word.charAt(0).toUpperCase() + word.slice(1)).join(' ');
}

function gameCard(game) {
  const card = el('details', undefined, 'game');
  const head = el('summary');
  const info = el('span');
  info.append(el('strong', game.name), time(game.startTime));
  head.append(el('span', '#' + fmt(game.rank), 'rank'), info, el('strong', fmt(game.points) + ' pts'));
  const detail = el('div', undefined, 'detail');
  const subtitle = ['Game #' + game.id, game.team].filter(Boolean).join(' · ');
  detail.append(note(subtitle), metrics([
    ['Objectives', fmt(game.objectives)], ['Assists', fmt(game.assists)], ['Impact', fmt(game.impact)],
  ]));
  detail.append(note('Each objective earns 3 impact points. Each assist earns 1. These are separate from your Skirmesh score.'));
  const actions = actionCards(Object.entries(game.actions).sort((a,b) => b[1] - a[1]));
  if (actions.length) detail.append(heading('Actions'), tally('Game actions', actions));
  else detail.append(note('No individual actions recorded.'));
  if (game.locations.length) detail.append(heading('Actions by location'), tally('Locations', game.locations));
  if (game.patches.length) {
    detail.append(heading('Patch preview'), el('strong', game.patches.map(patchName).join(' · ')),
      note('These game mode suggestions are separate from your automatic Skirmesh career patches.'));
  }
  card.append(head, detail);
  return card;
}

function trend(value, previous) {
  const delta = value - previous;
  return (delta > 0 ? '+' : '') + fmt(delta);
}

function summary(data, includeBands) {
  const panel = el('div', undefined, 'summary');
  panel.append(heading('USAW games · ' + data.callSign));
  if (includeBands && count(data.wristbands)) panel.append(el('strong', bandText(data.wristbands)), note(bandHelp));
  const [latest, previous] = data.games;
  if (latest && data.bests) {
    const best = data.bests;
    if (!score(best.points) || !count(best.objectives) || !positive(best.rank)) throw Error('Invalid bests');
    panel.append(heading('Personal bests'), metrics([
      ['Points', fmt(best.points)], ['Objectives', fmt(best.objectives)], ['Place', '#' + fmt(best.rank)],
    ]));
  }
  if (previous) {
    const change = trend(latest.points, previous.points) + ' pts · ' + trend(latest.impact, previous.impact) + ' impact';
    const delta = note('Latest game vs. previous game · ');
    delta.append(el('strong', change));
    panel.append(delta);
  }
  if (data.missions?.length) {
    panel.append(heading('Mission progress'));
    const group = el('div', undefined, 'missions');
    for (const m of data.missions) {
      if (!['daily', 'weekly'].includes(m?.period) || !label(m.name) || !count(m.count) || !positive(m.target)) {
        throw Error('Invalid mission');
      }
      const mission = el('div');
      const title = (m.period === 'daily' ? 'Today' : 'This week') + ' · ' + m.name;
      const meter = el('progress');
      meter.max = m.target;
      meter.value = Math.min(m.count, m.target);
      meter.setAttribute('aria-label', title);
      mission.append(el('span', title), el('strong', fmt(m.count) + ' / ' + fmt(m.target)), meter);
      group.append(mission);
    }
    panel.append(group, note('Reviewed USAW games count toward career patches in My missions.'));
  }
  if (latest) panel.append(heading('Game reports'), note('Rank uses Skirmesh points. Ties share a place. Select a game for actions and locations.'));
  else panel.append(note('No reviewed USAW games yet. Register with your Skirmesh callsign and check in at USAW. Staff match your callsign to your check-in for each finished game.'));
  return panel;
}

function validPage(data) {
  return data?.status === 'linked' && label(data.callSign) && Array.isArray(data.games) &&
    data.games.every(validGame) && (data.next === null || positive(data.next));
}

export function mountSkirmeshReports(root, {read, readLive, callSign, profileLink, current, openReports = false}) {
  const cleanups = [];
  const wrap = el('div', undefined, 'wrap');
  root.replaceChildren(wrap);
  let disposed = false;
  function disclosure(title, live) {
    const container = el('details', undefined, 'section');
    const view = el('div', undefined, 'view');
    const body = el('div', undefined, 'body');
    const message = note('');
    message.setAttribute('role','status');
    const tools = el('div', undefined, 'tools');
    view.append(body, message, tools);
    container.append(el('summary', title), view);
    wrap.append(container);
    let request, timer, owner;
    // Remember public counts until the field cache expires, even if the
    // member collapses the section and immediately opens it again.
    let snapshot;
    let nextCheck = 0;
    const seen = new Set();
    function clear() {
      clearTimeout(timer);
      request?.abort();
      request = null;
      owner = null;
      seen.clear();
      body.replaceChildren();
      tools.replaceChildren();
      message.textContent = '';
      view.removeAttribute('aria-busy');
    }
    function valid() {
      return !disposed && current() && container.open && container.isConnected;
    }
    function displayHistory(data, before) {
      if (['unlinked','review'].includes(data?.status)) {
        clear();
        const link = el('a', 'Check my callsign', 'button');
        link.href = profileLink;
        body.append(note('Save your exact Skirmesh callsign to view game reports. Capitalization matters.'),link);
        return;
      }
      if (!validPage(data) || (callSign && data.callSign !== callSign) || (owner && data.callSign !== owner) ||
          (data.next && before && data.next >= before)) throw Error('Unexpected history');
      owner = data.callSign;
      if (!before) body.append(summary(data, Boolean(readLive)));
      for (const game of data.games) {
        if (seen.has(game.id)) continue;
        body.append(gameCard(game));
        seen.add(game.id);
      }
      if (data.next) tools.append(button('Older games', () => load(data.next)));
      tools.append(button('Refresh reports', () => load()));
    }
    function renderLive(data) {
      body.replaceChildren(liveView(data));
      message.textContent = '';
      if (Number.isFinite(Date.parse(data.sync?.asOf))) {
        message.append(data.sync.stale ? 'Saved team counts · ' : 'Last checked · ', time(data.sync.asOf));
      }
      timer = setTimeout(resume, Math.max(0, nextCheck - Date.now()));
    }
    function resume() {
      if (!document.hidden && valid() && Date.now() >= nextCheck) void load();
    }
    async function load(before) {
      if (request || !valid()) return;
      if (!before) clear();
      if (live && snapshot && Date.now() < nextCheck) {
        renderLive(snapshot);
        return;
      }
      const active = new AbortController();
      request = active;
      view.setAttribute('aria-busy','true');
      const timeout = setTimeout(() => active.abort(), 16000);
      tools.replaceChildren();
      message.textContent = live ? 'Checking the game…' : 'Loading your games…';
      try {
        const data = await (live ? readLive(active.signal) :
          read('/api/skirmesh/history' + (before ? '?before=' + before : ''), active.signal));
        if (request !== active || !valid()) return;
        if (active.signal.aborted) throw Error('Timed out');
        message.textContent = '';
        if (live) {
          nextCheck = Date.now() + 300000;
          renderLive(data);
          snapshot = data;
        } else displayHistory(data, before);
      } catch (failure) {
        if (request !== active || !valid()) return;
        clear();
        snapshot = null;
        message.textContent = failure?.status === 401 || failure?.status === 403 ?
          'Sign in to your USAW member account to view game reports.' : live ?
            'Live team counts are unavailable. Follow the referee’s instructions.' :
            'Couldn’t load your games. Try refreshing the page or check your saved callsign.';
        tools.append(button('Try again', () => load()));
      } finally {
        clearTimeout(timeout);
        if (request === active) {
          request = null;
          view.removeAttribute('aria-busy');
        }
      }
    }
    function handleToggle() { if (container.open) void load(); else clear(); }
    function close() { clear(); container.open = false; }
    container.addEventListener('toggle', handleToggle);
    window.addEventListener('pagehide', close);
    if (live) document.addEventListener('visibilitychange', resume);
    if (!live && openReports) {
      container.open = true;
      container.scrollIntoView?.({block:'start'});
    }
    cleanups.push(() => {
      container.removeEventListener('toggle', handleToggle);
      window.removeEventListener('pagehide', close);
      if (live) document.removeEventListener('visibilitychange', resume);
      clear();
    });
  }
  if (readLive) disclosure('Live Skirmesh teams', true);
  if (read) disclosure('My Skirmesh games', false);
  function cleanup() {
    disposed = true;
    cleanups.forEach(stop => stop());
    wrap.remove();
  }
  return cleanup;
}
