// Shared by both staff check-in screens. These are local inventory labels, never Skirmesh IDs.
const number = band => 'R' + String(band).padStart(3, '0');
const team = side => side === 'camo' ? 'Camo · Yellow' : 'Solid · Blue';
const flags = { saved: 'Callsign saved', review: 'Check callsign', none: 'No callsign' };
const states = { needed: 'Rental needed', own: 'Own band', returned: 'Returned' };
const holds = { missing: 'Missing', service: 'Out of service' };
// A saved preference is a prompt, never a confirmed handoff. Guests and
// unanswered choices follow the usual rental workflow regardless of gear.
function preference(row) {
  if (row.membershipStatus === 'guest' || row.playerId?.startsWith('guest:')) return null;
  return ['own', 'rental'].includes(row.wristbandPreference) ? row.wristbandPreference : null;
}

export function wristbandPreferenceLabel(row) {
  const choice = preference(row);
  return choice === 'own' ? 'Bringing own · verify' : choice === 'rental' ? 'Rental requested' : null;
}

// Staff previews are separate from the organizer's roster. Match the
// account as well as the seat before showing the private check-in hint.
export function groupWristbandPreferenceLabel(entry, assignment) {
  if (!assignment || assignment.side || assignment.otherGroup || entry.kind === 'guest' ||
      !entry.playerId || entry.playerId !== (assignment.memberId ?? assignment.playerId)) return null;
  return wristbandPreferenceLabel(assignment);
}

function status(row) {
  if (row.status === 'needed') return wristbandPreferenceLabel(row) || states.needed;
  return row.status === 'rental' ? number(row.band) : states[row.status];
}

export function validWristbands(data) {
  if (!data || typeof data.date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(data.date) ||
      typeof data.version !== 'string' || !data.version || !Number.isInteger(data.capacity) ||
      data.capacity < 1 || data.capacity > 999 || !Array.isArray(data.players) ||
      !Array.isArray(data.outstanding) || !Array.isArray(data.unavailable)) return false;
  const valid = item => item && Number.isInteger(item.band) && item.band >= 1 && item.band <= data.capacity;
  const loans = new Map(), stock = new Set();
  for (const row of data.outstanding) {
    if (!valid(row) || loans.has(row.band) || typeof row.displayName !== 'string' || !row.displayName ||
        typeof row.date !== 'string' || !['solid','camo'].includes(row.side)) return false;
    loans.set(row.band, row.playerId);
  }
  for (const row of data.unavailable) {
    if (!valid(row) || loans.has(row.band) || stock.has(row.band) || !Object.hasOwn(holds, row.reason)) return false;
    stock.add(row.band);
  }
  return data.players.every(row => row && typeof row.playerId === 'string' && row.playerId &&
    typeof row.displayName === 'string' && row.displayName && ['solid','camo'].includes(row.side) &&
    Object.hasOwn(flags, row.link) && (row.status === 'rental'
      ? valid(row) && loans.get(row.band) === row.playerId
      : Object.hasOwn(states, row.status) && row.band === null));
}

export function wristbandLabel(snapshot, playerId) {
  const row = Array.isArray(snapshot?.players) && snapshot.players.find(p => p?.playerId === playerId);
  return row ? status(row) + ' · ' + flags[row.link] : null;
}

function el(tag, value, cls) {
  const node = document.createElement(tag);
  if (value != null) node.textContent = value;
  if (cls) node.className = 'swb-' + cls;
  return node;
}

function button(text, handle, cls, label) {
  const node = el('button', text, cls);
  node.type = 'button';
  if (label) node.setAttribute('aria-label', label);
  node.addEventListener('click', handle);
  return node;
}

function validBand(value, capacity) {
  const raw = value.trim();
  if (!/^r?[0-9]{1,3}$/i.test(raw)) return null;
  const n = Number(raw.replace(/^r/i, ''));
  return n >= 1 && n <= capacity ? n : null;
}

// Another desk can work in parallel. Keep an in-progress handoff only if the
// roster, holder and selected number still match. Send the original revision
// so the server can also detect a band changed and changed back between polls.
function sameReview(before, after, action) {
  if (!after || before.date !== after.date || before.capacity !== after.capacity) return false;
  if (before.version !== after.version && (!/^\d+:/.test(before.version) ||
      before.version.split(':')[1] !== after.version.split(':')[1])) return false;
  const selection = snapshot => JSON.stringify([
    action.playerId && snapshot.players.find(row => row.playerId === action.playerId),
    snapshot.outstanding.find(row => row.band === action.band),
    snapshot.unavailable.find(row => row.band === action.band),
  ]);
  return selection(before) === selection(after);
}

export function mountWristbands(root, { save, onRefresh }) {
  const panel = el('section', null, 'desk');
  panel.setAttribute('aria-label', 'Skirmesh wristbands');
  const heading = el('header', null, 'bar');
  const toggle = button('Manage bands', () => expand(body.hidden), 'primary');
  const counts = el('div', null, 'counts');
  const notice = el('p', '', 'notice');
  notice.setAttribute('role', 'status');
  const body = el('div', null, 'body');
  body.hidden = true;
  toggle.setAttribute('aria-expanded', 'false');
  const title = el('h2', 'Skirmesh wristbands');
  title.id = 'skirmesh-wristband-title';
  title.tabIndex = -1;
  heading.append(title, toggle);
  const controls = el('div', null, 'bar');
  const filters = el('div', null, 'buttons');
  const views = { players: 'Players', returns: 'Returns', stock: 'Inventory' };
  const refresh = button('Refresh bands', () => onRefresh());
  controls.append(filters, refresh);
  const search = el('input');
  search.type = 'search';
  search.autocomplete = 'off';
  search.placeholder = 'Name, team or R number';
  search.setAttribute('aria-label', 'Search wristbands by player, team or number');
  const list = el('div', null, 'list');
  const editor = el('div', null, 'editor');
  editor.hidden = true;
  const hint = el('p', 'Issue a rental to everyone without a personal band, even if they brought their gear. Players tap for their team before each Skirmesh game.', 'hint');
  body.append(hint, controls, search, list, editor);
  panel.append(heading, counts, notice, body);
  root.replaceChildren(panel);

  let data, loans, blocked, stock, available, selected, pending, view = 'players', limit = 8;
  let busy = false, destroyed = false;
  function say(text = '', error = false) {
    notice.textContent = text;
    notice.classList.toggle('swb-error', error);
  }
  function expand(open) {
    if (busy) return;
    body.hidden = !open;
    toggle.setAttribute('aria-expanded', String(open));
    toggle.textContent = open ? 'Close bands' : 'Manage bands';
    cancelEdit();
    if (open) {
      draw();
      if (!data) onRefresh();
    }
  }
  function cancelEdit() {
    pending = null;
    editor.hidden = true;
    editor.replaceChildren();
    list.hidden = false;
    controls.hidden = false;
    search.hidden = false;
  }
  function chooseView(next) {
    view = next;
    selected = null;
    search.value = '';
    limit = 8;
    say();
    draw();
  }
  const tabs = Object.entries(views).map(([key, label]) => {
    const tab = button(label, () => chooseView(key));
    filters.append(tab);
    return [key, tab];
  });
  function summary() {
    counts.replaceChildren();
    if (!data) {
      counts.append(el('span', 'Open to load inventory.'));
      return;
    }
    const pending = data.players.filter(p => p.status === 'needed');
    const verifyOwn = pending.filter(p => preference(p) === 'own').length;
    for (const [count, label] of [
      [pending.length - verifyOwn, 'Need a rental'],
      ...(verifyOwn ? [[verifyOwn, 'Verify own']] : []),
      [available.length, 'Available'], [loans.size, 'Out'], [blocked.size, 'Set aside'],
    ]) {
      const cell = el('span');
      cell.append(el('strong', count), label);
      counts.append(cell);
    }
  }
  function bandProblem(n) {
    if (!n) return 'Enter a number from 1 to ' + data.capacity + '.';
    if (loans.has(n)) return number(n) + ' is already out.';
    if (blocked.has(n)) return number(n) + ' is ' + holds[blocked.get(n)].toLowerCase() + '.';
    return '';
  }

  async function commit(payload, message) {
    if (busy || !data || destroyed || payload !== pending || payload.date !== data.date) return;
    const beforeSave = data.version;
    busy = true;
    toggle.disabled = true;
    editor.querySelectorAll('input, button').forEach(item => { item.disabled = true; });
    say('Saving wristband…');
    try {
      const snapshot = await save(payload);
      if (destroyed) return;
      if (!validWristbands(snapshot) || snapshot.date !== payload.date) throw Error('Refresh bands to verify this change.');
      if (!data || data.version === beforeSave || data.version === snapshot.version) update(snapshot);
      else { say('The desk changed. Refresh bands before continuing.', true); return; }
      selected = null;
      search.value = '';
      say(message);
    } catch (error) {
      if (!destroyed) say((error?.message || 'Could not verify the wristband change.') + ' Refresh bands to check the latest inventory.', true);
    } finally {
      busy = false;
      if (!destroyed) {
        toggle.disabled = false;
        cancelEdit();
        draw();
        search.focus();
      }
    }
  }

  function review(op, row, band, trigger) {
    if (!data || busy) return;
    const { date, version } = data;
    const action = { action: 'wristband', op, date, version };
    pending = action;
    const previous = band ? number(band) : '';
    const who = row?.displayName;
    const owner = who ? ' from ' + who : '';
    const isIssue = op === 'issue';
    const swap = isIssue && band;
    const checkPlan = row?.status === 'needed' && preference(row) === 'own';
    const copy = {
      issue: [swap ? 'Swap rental' : 'Issue rental', checkPlan
        ? 'This player planned to bring a band. Confirm they need a rental and check the printed number before handing it over.'
        : (swap ? 'Collect ' + previous + ' first. ' : '') + 'Check the printed number before handing it over.'],
      own: ['Use personal band', band ? 'Collect ' + previous + ' before switching to a personal band.' : 'Check that the player has their personal wristband. No rental will be issued.'],
      return: ['Return ' + previous, 'Confirm you collected ' + previous + owner + '. It will be available again.'],
      missing: ['Mark ' + previous + ' missing', 'Remove ' + previous + ' from available rentals until it is found.'],
      service: ['Set aside ' + previous, 'Keep ' + previous + ' out of service until it is ready to use.'],
      restore: ['Restore ' + previous, 'Confirm ' + previous + ' is back and ready to issue.'],
    };
    const [title, instructions] = copy[op];
    if (isIssue || op === 'own') action.playerId = row.playerId;
    else action.band = band;
    list.hidden = true;
    search.hidden = true;
    controls.hidden = true;
    editor.hidden = false;
    say();
    const headline = el('h3', title);
    headline.tabIndex = -1;
    editor.replaceChildren(headline);
    if (row) editor.append(el('strong', who + ' · ' + team(row.side) + (row.date ? ' · ' + row.date : '')));
    editor.append(el('p', instructions));
    if (row && (op === 'service' || op === 'missing')) {
      editor.append(el('p', 'This closes the loan. Issue a replacement if the player is still playing.'));
    }
    const buttons = el('div', null, 'buttons');
    const cancel = button('Cancel', () => {
      cancelEdit();
      draw();
      const match = Array.from(list.querySelectorAll('button')).find(b =>
        b.getAttribute('aria-label') === trigger.getAttribute('aria-label'));
      (match || search).focus();
    });
    const confirmText = {
      own: 'Confirm own band', return: 'Confirm return ' + previous, missing: 'Confirm missing ' + previous,
      service: 'Confirm set aside ' + previous, restore: 'Confirm restore ' + previous,
    };
    const submit = button(confirmText[op], () => {
      if (isIssue && bandProblem(action.band)) return;
      let message = title + ' saved.';
      if (isIssue) message = number(action.band) + ' issued to ' + who + '.';
      if (op === 'own') message = who + ' is using a personal band.';
      if (op === 'return') message = previous + ' returned' + owner + '.';
      if (op === 'missing' || op === 'service') message = previous + ' · ' + holds[op] + '.';
      if (op === 'restore') message = previous + ' is available again.';
      void commit(action, message);
    }, 'primary');
    if (isIssue) {
      const label = el('label', 'Rental number');
      const input = el('input');
      input.inputMode = 'numeric';
      input.autocomplete = 'off';
      input.maxLength = 4;
      input.value = String(available[0] ?? '');
      label.append(input);
      const reason = el('p', '', 'error');
      reason.setAttribute('role', 'status');
      const validate = () => {
        action.band = validBand(input.value, data.capacity);
        const problem = bandProblem(action.band);
        reason.textContent = problem;
        submit.disabled = Boolean(problem);
        submit.textContent = problem ? 'Confirm rental' : (swap ? 'Confirm swap to ' : 'Confirm issue ') + number(action.band);
      };
      input.addEventListener('input', validate);
      input.addEventListener('keydown', event => {
        if (event.key === 'Enter') { event.preventDefault(); submit.click(); }
      });
      editor.append(label, reason);
      validate();
    }
    buttons.append(submit, cancel);
    editor.append(buttons);
    headline.focus();
  }
  function draw() {
    if (body.hidden || !editor.hidden) return;
    for (const [key, tab] of tabs) tab.setAttribute('aria-pressed', String(view === key));
    list.replaceChildren();
    search.disabled = !data;
    if (!data) { list.append(el('p', 'Wristband inventory unavailable. Refresh bands to try again. Player check-in still works.')); return; }
    const q = search.value.trim().toLowerCase();
    const code = validBand(q, data.capacity);
    const rows = view === 'players' ? data.players : view === 'returns' ? data.outstanding : stock;
    if (selected) list.append(button('Show all players', () => chooseView('players')));
    const matches = rows.filter(row => {
      if (selected) return row.playerId === selected;
      if (!q) return true;
      if (code) return row.band === code;
      const parts = [row.displayName, row.side && team(row.side), row.band && number(row.band), holds[blocked.get(row.band)]];
      return parts.some(v => v && v.toLowerCase().includes(q));
    });
    if (!matches.length) list.append(el('p', q || selected ? 'No matching wristbands or players.' :
      view === 'returns' ? 'All rental bands accounted for.' : 'Check in a player to assign a wristband.'));
    if (view === 'players' && !available.length) list.append(el('p', 'No rentals available. Check Returns and Inventory.', 'error'));
    const playerView = view === 'players';
    const soldOut = !available.length;
    const earlier = new Map(data.outstanding.filter(item => item.date !== data.date).map(item => [item.playerId, item]));
    for (const row of matches.slice(0, limit)) {
      const {displayName, side} = row;
      const prior = playerView && earlier.get(row.playerId);
      const band = prior ? prior.band : row.band;
      const name = band ? number(band) : '';
      const held = blocked.get(band);
      const loan = loans.get(band);
      const line = el('div', null, 'bar');
      const details = el('div', null, 'name');
      if (side) details.dataset.side = side;
      const buttons = el('div', null, 'buttons');
      const add = (label, op, main = false) => {
        const btn = button(label, () => review(op, playerView && !prior ? row : loan, band, btn),
          main ? 'primary' : null, [label, displayName, name].filter(Boolean).join(' · '));
        if (op === 'issue' && soldOut) btn.disabled = true;
        buttons.append(btn);
      };
      if (prior) {
        details.append(el('strong', displayName + ' · ' + name), el('small', 'Resolve the loan from ' + prior.date + ' before issuing another band.'));
        add('Return', 'return', true);
        add('Missing', 'missing');
        add('Out of service', 'service');
      } else if (playerView) {
        details.append(el('strong', displayName + ' · ' + status(row)), el('small', team(side) + ' · ' + flags[row.link]));
        if (band) add('Return', 'return', true);
        const checkOwn = row.status === 'needed' && preference(row) === 'own';
        add(band ? 'Swap' : 'Issue rental', 'issue', !band && !checkOwn);
        if (row.status !== 'own') add('Own band', 'own', checkOwn);
      } else {
        details.append(el('strong', name + ' · ' + (displayName || holds[held] || 'Available')));
        if (loan) {
          details.append(el('small', [team(side), row.date, !row.onRoster && 'Off roster'].filter(Boolean).join(' · ')));
          add('Return', 'return', true);
        }
        if (held) add('Restore', 'restore');
        else {
          add('Missing', 'missing');
          add('Out of service', 'service');
        }
      }
      line.append(details, buttons);
      list.append(line);
    }
    if (matches.length > limit) list.append(button('Show more (' + (matches.length - limit) + ')', () => { limit += 12; draw(); }));
  }
  search.addEventListener('input', () => { selected = null; limit = 8; draw(); });
  search.addEventListener('keydown', event => { if (event.key === 'Enter') event.preventDefault(); });

  function update(snapshot) {
    if (destroyed) return;
    if (!validWristbands(snapshot)) snapshot = null;
    if (data && !busy && pending && !sameReview(data, snapshot, pending)) {
      cancelEdit();
      say('Wristbands changed. Review the latest details before trying again.', true);
    }
    if (data && snapshot?.date !== data.date) { selected = null; search.value = ''; }
    data = snapshot;
    if (data) {
      loans = new Map(data.outstanding.map(item => [item.band, item]));
      blocked = new Map(data.unavailable.map(item => [item.band, item.reason]));
      stock = Array.from({length: data.capacity}, (_, i) => loans.get(i + 1) || {band: i + 1});
      available = stock.map(row => row.band).filter(band => !loans.has(band) && !blocked.has(band));
      stock.sort((a, b) => Number(blocked.has(b.band)) - Number(blocked.has(a.band)));
    }
    summary();
    draw();
  }
  update(null);
  return {
    update,
    open(playerId) {
      if (destroyed || busy) return;
      expand(true);
      chooseView('players');
      selected = playerId || null;
      draw();
      const first = list.querySelector('.swb-primary:not(:disabled)');
      (first || toggle).focus();
      panel.scrollIntoView?.({ block: 'nearest' });
    },
    destroy() {
      destroyed = true;
      panel.remove();
    },
  };
}
