// Shared by the website and Field Companion. Only an explicit selection can
// enter a scheduled result. Switching dates must never fall back to score-now.
const zone = 'America/Los_Angeles';
const calendar = new Intl.DateTimeFormat('sv-SE', { timeZone: zone, year: 'numeric', month: '2-digit', day: '2-digit' });
const dateTime = new Intl.DateTimeFormat('en-US', {
  timeZone: zone, year: 'numeric', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', timeZoneName: 'short',
});
const time = new Intl.DateTimeFormat('en-US', { timeZone: zone, hour: 'numeric', minute: '2-digit', timeZoneName: 'short' });
const gameKey = game => game.gameId + ':' + game.roundNumber;
const gameName = game => game.title + (game.mode === game.title ? '' : ' (' + game.mode + ')');

export function scheduledLabel(game) {
  return dateTime.format(new Date(game.startedAt)) + ' · Round ' + game.roundNumber + ' · ' + gameName(game);
}

export function scheduledScoreBody(game, { playerId, result, side, operationId, operationAt, correction }, checkOnly = false) {
  const { gameId, roundNumber, startedAt, mode } = game;
  return { action: checkOnly ? 'status' : 'record', playerId, result, side, operationId, operationAt,
    gameId, roundNumber, startedAt, mode, ...(correction && { correction }) };
}

function choices(data, day) {
  if (data?.date !== day || !Array.isArray(data.games) || data.games.some(g =>
    !g || typeof g.gameId !== 'string' || !g.gameId || !Number.isSafeInteger(g.roundNumber) || g.roundNumber < 1 ||
    typeof g.title !== 'string' || !g.title || typeof g.mode !== 'string' || !g.mode ||
    !Number.isFinite(Date.parse(g.startedAt)) || calendar.format(new Date(g.startedAt)) !== day)) {
    throw new Error('The schedule did not match this day. Refresh the games.');
  }
  return data.games;
}

export function mountScheduledScorePicker(root, { request, onChange }) {
  root.innerHTML = '<div class="usaw-schedule-score">' +
    '<div class="uss-tabs" role="group" aria-label="Result timing">' +
    '<button type="button" data-now aria-pressed="true">Score now</button>' +
    '<button type="button" data-past aria-pressed="false">Past scheduled game</button></div>' +
    '<section data-schedule hidden aria-label="Past game selection">' +
    '<div class="uss-fields"><label>Game date (Pacific)<input type="date" data-date></label>' +
    '<label>Scheduled game and time<select data-games disabled></select></label>' +
    '<button data-reload type="button">Refresh games</button></div>' +
    '<p data-hint role="status" aria-live="polite"></p></section></div>';
  const get = name => root.querySelector('[data-' + name + ']');
  const now = get('now'), past = get('past'), panel = get('schedule'), day = get('date');
  const select = get('games'), reload = get('reload'), hint = get('hint');
  let active = false, locked = false, disposed = false, controller = null, games = [];
  function controls() {
    now.disabled = past.disabled = day.disabled = locked;
    reload.disabled = locked || !!controller;
    select.disabled = locked || !games.length;
  }
  function reset() {
    if (disposed || locked || !active) return;
    controller?.abort();
    controller = null;
    active = false;
    games = [];
    now.setAttribute('aria-pressed', 'true');
    past.setAttribute('aria-pressed', 'false');
    panel.hidden = true;
    controls();
    onChange(false, null);
  }
  async function refresh() {
    if (!active || locked || disposed) return;
    controller?.abort();
    controller = null;
    games = [];
    select.innerHTML = '<option value="">Choose a game</option>';
    onChange(true, null);
    const date = day.value;
    day.max = calendar.format(new Date());
    if (!date || date > day.max || !day.validity.valid) {
      hint.textContent = 'Choose today or an earlier field day.';
      controls();
      return;
    }
    hint.textContent = 'Loading scheduled games…';
    const load = new AbortController();
    controller = load;
    controls();
    const timer = setTimeout(() => load.abort(), 15000);
    try {
      const data = await request({ action: 'list', date }, load.signal);
      if (disposed || controller !== load || load.signal.aborted || day.value !== date) return;
      games = choices(data, date);
      for (const game of games) {
        const option = document.createElement('option');
        option.value = gameKey(game);
        option.textContent = time.format(new Date(game.startedAt)) + ' · Round ' + game.roundNumber + ' · ' + gameName(game);
        select.append(option);
      }
      hint.textContent = games.length ? 'Choose the round the player took part in. Only finished games are listed.'
        : 'No finished games on this date. Try another field day.';
    } catch (error) {
      if (!disposed && controller === load) hint.textContent = error?.message || 'Could not load games. Try Refresh games.';
    } finally {
      clearTimeout(timer);
      if (!disposed && controller === load) {
        if (load.signal.aborted) hint.textContent = 'The schedule timed out. Try Refresh games.';
        controller = null;
        controls();
      }
    }
  }
  now.addEventListener('click', reset);
  past.addEventListener('click', () => {
    if (disposed || locked || active) return;
    active = true;
    now.setAttribute('aria-pressed', 'false');
    past.setAttribute('aria-pressed', 'true');
    panel.hidden = false;
    const today = calendar.format(new Date());
    day.value = new Date(Date.parse(today + 'T12:00:00Z') - 86400000).toISOString().slice(0, 10);
    void refresh();
  });
  day.addEventListener('change', refresh);
  reload.addEventListener('click', refresh);
  select.addEventListener('change', () => {
    if (!active || locked || disposed) return;
    const game = games.find(g => gameKey(g) === select.value) || null;
    hint.textContent = game ? 'Results will count for ' + scheduledLabel(game) + '.' : 'Choose a finished game.';
    onChange(true, game);
  });
  return {
    setLocked(value) { locked = !!value; controls(); },
    reset,
    destroy() { disposed = true; controller?.abort(); root.innerHTML = ''; },
  };
}
