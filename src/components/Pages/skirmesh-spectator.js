// Shared by the USAW website and Field Companion. The server selects the
// field and current game. Never read either from a page URL or a saved link.
const clock = new Intl.DateTimeFormat('en-US', {
  timeZone:'America/Los_Angeles', hour:'numeric', minute:'2-digit',
});
const label = value => typeof value === 'string' && value.trim();
const validField = value => value === undefined || value === 530 || value === '530';
const usaw = row => validField(row.fieldId) && validField(row.fieldID) &&
  (validField(row.field) || (row.field?.id != null && validField(row.field.id)));

function currentGame(data) {
  if (!data || !usaw(data) || data.sync?.stale !== false ||
      !Number.isFinite(Date.parse(data.sync.asOf))) throw Error('Unavailable game status');
  const game = data.game;
  if (data.live === false && game === null) return null;
  if (data.live !== true || !game || !usaw(game) || !Number.isSafeInteger(game.id) || game.id < 1 ||
      !label(game.name) || typeof game.isPaused !== 'boolean' || !Number.isFinite(Date.parse(game.startTime)) ||
      !Array.isArray(game.teams) || !game.teams.every(team => label(team?.name) &&
        Number.isSafeInteger(team.players) && team.players >= 0 && /^#[a-f\d]{6}$/i.test(team.color))) {
    throw Error('Unavailable game');
  }
  return game;
}

function showMap(game,link,screen) {
  // Public match-specific viewer. Inert keeps Skirmesh's all-fields navigation
  // out of the embedded experience. Only the dedicated external link is active.
  const url = 'https://play.skirmesh.net/public/live-games?gameid=' + game.id +
    '&layout=map&rosters=false&feed=false';
  const frame = document.createElement('iframe');
  frame.title = 'USAW · ' + game.name + ' map and scores';
  frame.setAttribute('sandbox', 'allow-scripts allow-same-origin');
  frame.setAttribute('credentialless', '');
  frame.setAttribute('inert','');
  frame.tabIndex = -1;
  frame.setAttribute('referrerpolicy','no-referrer');
  frame.src = url;
  link.href = url;
  screen.replaceChildren(frame);
}

const dateAtField = new Intl.DateTimeFormat('en-US', {
  timeZone:'America/Los_Angeles', month:'short', day:'numeric', year:'numeric',
});

function finishedGames(data) {
  const now = Date.parse(data?.serverNow);
  if (!data || !usaw(data) || data.sync?.stale !== false || !Number.isFinite(now) ||
      !Array.isArray(data.games) || data.games.length > 20) throw Error('Unavailable games');
  const ids = new Set();
  return data.games.filter(row => {
    const start = Date.parse(row?.startTime), end = Date.parse(row?.endTime);
    if (!row || !usaw(row) || !Number.isSafeInteger(row.id) || row.id < 1 || ids.has(row.id) ||
        row.private || row.isPrivate || row.isPublic === false || row.live || !label(row.name) ||
        (row.visibility !== undefined && String(row.visibility).toLowerCase() !== 'public') ||
        !(start <= end && end <= now) || !Array.isArray(row.teams) ||
        !row.teams.every(t => label(t?.name) && /^#[a-f\d]{6}$/i.test(t.color))) return false;
    ids.add(row.id);
    return true;
  }).sort((a,b) => Date.parse(b.endTime) - Date.parse(a.endTime) || b.id - a.id);
}

function element(tag, cls, text) {
  const el = document.createElement(tag);
  el.className = cls;
  if (text !== undefined) el.textContent = text;
  return el;
}

function mountPast(section, endpoint, beforeOpen) {
  const toggle = section.querySelector('.uw-past');
  const body = section.querySelector('.uw-archive');
  const status = body.querySelector('[role=status]');
  const list = body.querySelector('ol');
  const more = body.querySelector('.uw-more');
  const refresh = body.querySelector('.uw-reload');
  const archive = body.querySelector('.uw-all');
  let reading, games = [], shown = 0, selected;
  const viewer = element('div','uw-final');
  const bar = element('div','uw-bar');
  const title = element('strong','uw-final-title');
  const link = element('a','uw-external','Open on Skirmesh');
  link.target = '_blank';
  link.rel = 'noopener noreferrer';
  const screen = element('div','uw-screen');
  bar.append(title,link);
  viewer.append(bar,screen);

  function clearFinal() {
    if (selected) {
      selected.setAttribute('aria-expanded','false');
      selected.textContent = 'Map & scores';
      selected.setAttribute('aria-label',selected.dataset.showLabel);
      selected = null;
    }
    viewer.remove();
    screen.replaceChildren();
    link.removeAttribute('href');
  }

  function showFinal(game, button, item) {
    const closing = selected === button;
    clearFinal();
    if (closing) return;
    selected = button;
    button.setAttribute('aria-expanded','true');
    button.textContent = 'Hide results';
    button.setAttribute('aria-label','Hide results for ' + game.name + ' game ' + game.id);
    title.textContent = game.name + ' · Final';
    item.append(viewer);
    showMap(game,link,screen);
    item.scrollIntoView?.({block:'start'});
  }

  function showMore() {
    const rows = games.slice(shown,shown+5);
    for (const game of rows) {
      const item = element('li','uw-result');
      const row = element('div','uw-result-row');
      const info = element('div','uw-when');
      const start = Date.parse(game.startTime);
      const minutes = Math.round((Date.parse(game.endTime) - start) / 60000);
      const duration = minutes > 0 ? minutes + ' min' : 'Under 1 min';
      info.append(element('strong','uw-game-name',game.name),
        element('span','uw-time',dateAtField.format(start) + ' · ' + clock.format(start) + ' PT · ' + duration));
      const sides = element('div','uw-sides');
      for (const team of game.teams) {
        const label = element('span','uw-side',team.name);
        label.style.borderLeftColor = team.color;
        sides.append(label);
      }
      const button = element('button','uw-result-button','Map & scores');
      button.type = 'button';
      button.setAttribute('aria-expanded','false');
      button.dataset.showLabel = 'Map & scores for ' + game.name + ' game ' + game.id;
      button.setAttribute('aria-label',button.dataset.showLabel);
      button.onclick = () => showFinal(game,button,item);
      row.append(info,sides,button);
      item.append(row);
      list.append(item);
    }
    shown += rows.length;
    more.hidden = shown >= games.length;
    more.textContent = 'Show more games';
    status.textContent = games.length === 1 ? '1 recent USAW game'
      : games.length ? shown + ' of ' + games.length + ' recent USAW games'
      : 'No finished USAW games available yet.';
  }

  async function load() {
    if (reading) return;
    const controller = reading = new AbortController();
    const timeout = setTimeout(() => controller.abort(),14000);
    clearFinal();
    list.replaceChildren();
    games = [];
    shown = 0;
    archive.removeAttribute('href');
    archive.hidden = more.hidden = true;
    refresh.disabled = true;
    status.textContent = 'Loading past USAW games…';
    try {
      const response = await fetch(new URL('recent',endpoint).href,{credentials:'omit',redirect:'error',
        cache:'no-store',headers:{Accept:'application/json'},signal:controller.signal});
      if (!response.ok) throw Error('Unavailable');
      const data = await response.json();
      if (reading !== controller) return;
      if (controller.signal.aborted) throw Error('Timeout');
      games = finishedGames(data);
      showMore();
      refresh.textContent = 'Refresh results';
      archive.hidden = false;
      archive.href = 'https://play.skirmesh.net/public/past-games?field=530';
    } catch {
      if (reading !== controller) return;
      status.textContent = 'Past games are temporarily unavailable.';
      refresh.textContent = 'Try again';
    } finally {
      clearTimeout(timeout);
      if (reading === controller) {
        reading = null;
        refresh.disabled = false;
      }
    }
  }

  function close() {
    reading?.abort();
    reading = null;
    clearFinal();
    list.replaceChildren();
    archive.removeAttribute('href');
    body.hidden = true;
    toggle.setAttribute('aria-expanded','false');
    toggle.textContent = 'Past games';
  }
  function open() {
    beforeOpen();
    body.hidden = false;
    toggle.setAttribute('aria-expanded','true');
    toggle.textContent = 'Hide past games';
    void load();
  }
  toggle.onclick = () => body.hidden ? open() : close();
  refresh.onclick = load;
  more.onclick = showMore;
  return {open,close};
}

const panel = `<section class="usaw-watch" aria-label="Live Skirmesh at USAW">
  <div class="uw-row">
    <svg class="uw-mark" viewBox="0 0 52 52" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="2" aria-hidden="true">
      <path d="m5 16 13-5 15 5 14-5v28l-14 5-15-5-13 5zM18 11v28m15-23v28" stroke="#94b6d8"/>
      <path d="M34 13.5c0 7-9 15-9 15s-9-8-9-15a9 9 0 1 1 18 0Z" fill="#d52a40" stroke="#122942" stroke-width="3"/>
      <circle cx="25" cy="13.5" r="3" fill="white" stroke="none"/>
    </svg>
    <div class="uw-copy">
      <div class="uw-heading">USAW <span>·</span> Skirmesh <b hidden></b></div>
      <h2 aria-live="polite">Live game map</h2>
      <p class="uw-meta">See the current match and scores.</p>
    </div>
    <div class="uw-teams" hidden aria-label="Registered players"></div>
    <div class="uw-actions">
      <button type="button" class="uw-map" hidden aria-expanded="false">Watch live map</button>
      <button type="button" class="uw-past" aria-expanded="false">Past games</button>
      <button type="button" class="uw-check">Check for a game</button>
    </div>
  </div>
  <div class="uw-view" hidden>
    <div class="uw-bar"><span>Map &amp; scores · View only</span><a target="_blank" rel="noopener noreferrer">Open on Skirmesh</a></div>
    <div class="uw-screen"></div>
  </div>
  <div class="uw-archive" hidden>
    <div class="uw-archive-head">
      <div><h3>Past games</h3><p role="status"></p></div>
      <button type="button" class="uw-reload">Refresh results</button>
    </div>
    <ol aria-label="Finished USAW games"></ol>
    <div class="uw-footer">
      <button type="button" class="uw-more" hidden>Show more games</button>
      <a class="uw-all" hidden target="_blank" rel="noopener noreferrer">USAW archive on Skirmesh</a>
    </div>
  </div>
</section>`;

export function mountSpectator(root, endpoint, initialView = '') {
  root.innerHTML = panel;
  const find = selector => root.querySelector(selector);
  const section = find('.usaw-watch'), title = find('h2'), state = find('.uw-heading b');
  const teams = find('.uw-teams'), meta = find('.uw-meta'), watch = find('.uw-map');
  const check = find('.uw-check'), view = find('.uw-view'), link = find('.uw-bar a'), screen = find('.uw-screen');
  let game, reading, timer, observer, disposed = false, visible = false, due = 0;

  let openOnArrival = initialView === 'skirmesh';
  const past = mountPast(section,endpoint,() => {
    openOnArrival = false;
    closeMap();
  });

  function closeMap() {
    screen.replaceChildren();
    link.removeAttribute('href');
    view.hidden = true;
    watch.setAttribute('aria-expanded','false');
    watch.textContent = 'Watch live map';
  }

  function toggleMap() {
    if (!view.hidden) return closeMap();
    if (!game || Date.now() >= due) return refresh();
    past.close();
    showMap(game,link,screen);
    view.hidden = false;
    watch.setAttribute('aria-expanded','true');
    watch.textContent = 'Hide map';
  }

  function display(next, stamp) {
    if (!next || next.id !== game?.id) closeMap();
    game = next;
    const mode = next ? next.isPaused ? 'Paused' : 'Live' : '';
    state.hidden = teams.hidden = watch.hidden = !next;
    state.textContent = mode;
    section.dataset.state = mode;
    const heading = next?.name || (stamp ? 'No game in progress' : 'Live status unavailable');
    if (title.textContent !== heading) title.textContent = heading;
    const started = next ? 'Started ' + clock.format(Date.parse(next.startTime)) + ' PT · ' : '';
    meta.textContent = stamp ? started + 'Checked ' + clock.format(stamp) + ' PT · Auto-refresh on'
      : 'We’ll check again automatically.';
    check.textContent = stamp ? 'Refresh' : 'Try again';
    teams.replaceChildren();
    for (const team of next?.teams || []) {
      const entry = document.createElement('div');
      const name = document.createElement('strong');
      entry.style.borderLeftColor = team.color;
      name.textContent = team.name;
      entry.append(name, team.players + (team.players === 1 ? ' player' : ' players'));
      teams.append(entry);
    }
  }

  function schedule() {
    clearTimeout(timer);
    if (disposed || document.hidden || !visible || reading) return;
    if (Date.now() >= due) void refresh();
    else timer = setTimeout(schedule, due - Date.now());
  }

  async function refresh() {
    if (disposed || reading || document.hidden) return;
    clearTimeout(timer);
    const controller = reading = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 14000);
    check.disabled = true;
    check.textContent = 'Checking…';
    if (!game) meta.textContent = 'Checking USAW’s game status…';
    try {
      const response = await fetch(endpoint, {headers:{Accept:'application/json'}, credentials:'omit',
        cache:'no-store', redirect:'error', signal:controller.signal});
      if (!response.ok) throw Error('Unavailable');
      const data = await response.json();
      if (disposed || reading !== controller) return;
      const next = currentGame(data);
      // Compare server times when available, so a phone with an incorrect
      // local clock still ages out the snapshot at the shared cache boundary.
      const stamp = Date.parse(data.sync.asOf);
      const serverTime = Date.parse(data.serverNow ?? response.headers?.get('date'));
      const age = (Number.isFinite(serverTime) ? serverTime : Date.now()) - stamp;
      if (controller.signal.aborted || age < -60000 || age > 95000) throw Error('Expired');
      due = Date.now() + Math.max(3000, 91000 - Math.max(0,age));
      display(next, stamp);
      if (openOnArrival) {
        openOnArrival = false;
        if (next) toggleMap();
      }
    } catch {
      if (disposed || reading !== controller) return;
      due = Date.now() + 90000;
      display(null);
    } finally {
      clearTimeout(timeout);
      if (reading === controller) {
        reading = null;
        check.disabled = false;
        schedule();
      }
    }
  }

  function pause() {
    clearTimeout(timer);
    reading?.abort();
    reading = null;
    closeMap();
    due = 0;
  }
  function resume() {
    if (document.hidden) pause();
    else schedule();
  }
  check.onclick = () => { visible = true; void refresh(); };
  watch.onclick = toggleMap;
  document.addEventListener('visibilitychange', resume);
  window.addEventListener('pagehide', pause);
  window.addEventListener('pageshow', resume);
  if (typeof window.IntersectionObserver !== 'undefined') {
    observer = new window.IntersectionObserver(([entry]) => {
      visible = entry.isIntersecting;
      schedule();
    });
    observer.observe(section);
  }
  if (initialView === 'past') past.open();
  if (initialView === 'past' || initialView === 'skirmesh') {
    section.tabIndex = -1;
    visible = true;
    schedule();
    window.requestAnimationFrame?.(() => {
      if (disposed) return;
      section.focus({preventScroll:true});
      section.scrollIntoView?.({block:'start'});
    });
  }
  return () => {
    disposed = true;
    past.close();
    observer?.disconnect();
    document.removeEventListener('visibilitychange', resume);
    window.removeEventListener('pagehide', pause);
    window.removeEventListener('pageshow', resume);
    pause();
    root.replaceChildren();
  };
}
