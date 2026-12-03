// Read-only Barracks broadcast. The referee's controls own the published state.
const teamName = {camo:'Camo', solid:'Solid'};
const sectorCount = 5;
const pollDelay = 3500;
const revealDuration = 3200;

function loadSectorStyles(origin) {
  if (document.querySelector('link[data-hive-sectors-css]')) return;
  const link = document.createElement('link');
  link.rel = 'stylesheet';
  link.href = origin + '/hive-sectors-display.css';
  link.setAttribute('data-hive-sectors-css', '');
  document.head.appendChild(link);
}

function validBoard(value) {
  return value && Number.isSafeInteger(value.revision) && value.revision >= 0 &&
    typeof value.active === 'boolean' && Array.isArray(value.sectors) && value.sectors.length === sectorCount &&
    value.sectors.every((sector, index) => sector?.id === index + 1 &&
      (sector.owner === null || sector.owner === 'camo' || sector.owner === 'solid') &&
      Number.isSafeInteger(sector.revision) && sector.revision >= 0 && sector.revision <= value.revision);
}

function broadcastCaption(sector) {
  return sector.owner ? teamName[sector.owner] + ' captured Sector ' + sector.id :
    'Sector ' + sector.id + ' returned to neutral';
}

function buildBoard(assetOrigin) {
  loadSectorStyles(assetOrigin);
  const screen = document.createElement('section');
  screen.className = 'hsc-screen';
  screen.setAttribute('aria-label', 'Operation Hivefall sector control board');
  screen.innerHTML = `
    <img class="hsc-arena" alt="">
    <div class="hsc-surface">
      <header class="hsc-header">
        <div class="hsc-title"><div class="hsc-operation"><i aria-hidden="true"></i>Operation</div><h2>Hivefall</h2></div>
        <div class="hsc-score" aria-label="Sectors held">
          <div class="hsc-team-score" data-team="camo"><div><strong>Camo</strong><small>Yellow team</small></div><b data-count="camo">0</b></div>
          <div class="hsc-team-score" data-team="solid"><div><strong>Solid</strong><small>Blue team</small></div><b data-count="solid">0</b></div>
        </div>
      </header>
      <div class="hsc-map-caption"><strong>Sector control</strong><i aria-hidden="true"></i><span data-unclaimed></span></div>
      <ol class="hsc-plan" aria-label="Five sectors"></ol>
      <footer class="hsc-footer"><div class="hsc-bulletin" role="status" aria-live="polite" aria-atomic="true"></div><span class="hsc-connection" hidden>Reconnecting · Last confirmed board</span></footer>
    </div>`;
  screen.querySelector('.hsc-arena').src = assetOrigin + '/assets/hivefall/arena.webp';
  const plan = screen.querySelector('.hsc-plan');
  const cells = [];
  for (let id = 1; id <= sectorCount; id++) {
    const cell = document.createElement('li');
    cell.className = 'hsc-sector';
    cell.dataset.sector = String(id);
    cell.innerHTML = `<span class="hsc-wash" aria-hidden="true"></span>
      <div class="hsc-sector-name"><span>Sector</span><b>0${id}</b></div>
      <strong class="hsc-owner"></strong><span class="hsc-sweep" aria-hidden="true"></span>`;
    plan.appendChild(cell);
    cells.push(cell);
  }
  const bulletin = screen.querySelector('.hsc-bulletin');
  function caption(message) {
    if (bulletin.textContent !== message) bulletin.textContent = message;
  }
  function paint(state) {
    let camo = 0, solid = 0;
    state.sectors.forEach((sector, i) => {
      const owner = sector.owner || 'neutral';
      if (owner === 'camo') camo++;
      if (owner === 'solid') solid++;
      const cell = cells[i];
      if (cell.dataset.owner === owner) return;
      cell.dataset.owner = owner;
      cell.querySelector('.hsc-owner').textContent = teamName[owner] || 'Neutral';
      cell.setAttribute('aria-label', 'Sector ' + sector.id + ': ' + (teamName[owner] || 'Neutral'));
    });
    screen.querySelector('[data-count="camo"]').textContent = String(camo);
    screen.querySelector('[data-count="solid"]').textContent = String(solid);
    const neutral = sectorCount - camo - solid;
    screen.querySelector('[data-unclaimed]').textContent = neutral ? neutral + ' neutral' : 'All sectors held';
  }
  return {screen, cells, paint, caption, bulletin, connection:screen.querySelector('.hsc-connection')};
}

export function mountHiveSectorsTV(container, {request, onActive, onCue, assetOrigin = ''} = {}) {
  if (!container) return {refresh() {}, setCovered() {}, destroy() {}};
  container.hidden = true;
  container.classList.add('hsc-tv-host');
  let stopped = false, covered = false, visible = false, pending = null, last = null, board = null;
  let quietRefresh = true, lastRead = 0, failures = 0;
  let queue = [], showing = null, finishTimer = null;

  function restCaption() {
    if (!board || !last?.active) return;
    const newest = last.sectors.reduce((latest, next) => next.revision > latest.revision ? next : latest);
    board.caption(newest.revision > 0 ? broadcastCaption(newest) : 'Awaiting the first capture');
  }
  function clearReveal() {
    clearTimeout(finishTimer);
    finishTimer = null;
    if (board && showing) {
      onCue?.(null);
      board.cells[showing.id - 1].classList.remove('hsc-revealing');
      board.bulletin.classList.remove('hsc-announcing');
      delete board.bulletin.dataset.owner;
    }
    showing = null;
  }
  function playNext() {
    if (showing || !board || !visible || document.visibilityState === 'hidden') return;
    showing = queue.shift() || null;
    if (!showing) { restCaption(); return; }
    const cell = board.cells[showing.id - 1];
    // Restart the reveal when a referee immediately corrects this same sector.
    void cell.offsetWidth;
    cell.classList.add('hsc-revealing');
    board.bulletin.dataset.owner = showing.owner || 'neutral';
    board.bulletin.classList.add('hsc-announcing');
    board.caption(broadcastCaption(showing));
    finishTimer = setTimeout(() => { clearReveal(); playNext(); }, revealDuration);
    onCue?.(showing.owner || 'neutral');
  }
  function syncVisibility() {
    const next = Boolean(last?.active && !covered && !stopped);
    if (next === visible) return;
    if (next) {
      if (!board) { board = buildBoard(assetOrigin); container.appendChild(board.screen); }
      board.paint(last);
      board.connection.hidden = failures < 2;
      restCaption();
    } else {
      queue = [];
      clearReveal();
    }
    visible = next;
    container.hidden = !visible;
    onActive?.(visible);
  }
  function apply(state) {
    if (!validBoard(state)) throw Error('Incomplete sector board');
    if (last && state.revision < last.revision) return;
    const previous = last;
    const announce = visible && previous?.active && !quietRefresh &&
      document.visibilityState !== 'hidden' && Date.now() - lastRead < 4 * pollDelay;
    last = state;
    lastRead = Date.now();
    failures = 0;
    quietRefresh = covered || document.visibilityState === 'hidden';
    syncVisibility();
    if (!visible) return;
    board.connection.hidden = true;
    if (state.revision === previous?.revision) return;
    board.paint(state);
    const current = sector => state.sectors[sector.id - 1].revision === sector.revision;
    queue = queue.filter(current);
    if (showing && !current(showing)) clearReveal();
    if (announce) {
      const changed = state.sectors.filter((sector, i) => sector.revision > previous.sectors[i].revision &&
        sector.owner !== previous.sectors[i].owner);
      queue.push(...changed.sort((a,b) => a.revision - b.revision));
    }
    playNext();
  }
  async function refresh() {
    if (stopped || pending || document.visibilityState === 'hidden') return;
    const controller = new AbortController();
    pending = controller;
    const timeout = setTimeout(() => controller.abort(), 8000);
    try {
      const state = await request({signal:controller.signal});
      if (!stopped && !controller.signal.aborted) apply(state);
    } catch {
      if (!stopped && document.visibilityState !== 'hidden') {
        failures++;
        if (board && failures >= 2) board.connection.hidden = false;
      }
    } finally {
      clearTimeout(timeout);
      if (pending === controller) pending = null;
    }
  }
  function visibilityChanged() {
    quietRefresh = true;
    queue = [];
    clearReveal();
    restCaption();
    if (document.visibilityState === 'hidden') pending?.abort();
    else refresh();
  }
  const interval = setInterval(refresh, pollDelay);
  document.addEventListener('visibilitychange', visibilityChanged);
  window.addEventListener('online', refresh);
  refresh();
  return {refresh, setCovered(value) {
    if (stopped || covered === Boolean(value)) return;
    covered = Boolean(value);
    quietRefresh = true;
    syncVisibility();
    if (!covered) refresh();
  }, destroy() {
    stopped = true;
    clearInterval(interval);
    pending?.abort();
    clearReveal();
    document.removeEventListener('visibilitychange', visibilityChanged);
    window.removeEventListener('online', refresh);
    syncVisibility();
    container.textContent = '';
    board = null;
  }};
}
