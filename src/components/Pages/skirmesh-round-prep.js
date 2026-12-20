import { SKIRMESH_MODES, SKIRMESH_CHECK } from './skirmesh-modes.js';

// Shared by both Round Controls desks. All checks are manual staff confirmations.
const time = new Intl.DateTimeFormat('en-US', {timeZone:'America/Los_Angeles',hour:'numeric',minute:'2-digit'});

function registerSummary(counts) {
  const unknown = {status:'Register unavailable', tests:'Equipment counts unavailable. Check the register before play.', notes:''};
  const labels = {hub:'Hub', station:'Stations', tag:'Prop tags', ...(counts?.target && {target:'Target nodes'}), hopper:'Hopper'};
  let total = 0, received = 0, tested = 0;
  const groups = [];
  for (const [key, label] of Object.entries(labels)) {
    const item = counts?.[key];
    if (!item || ![item.total, item.received, item.tested].every(Number.isSafeInteger) ||
        item.tested < 0 || item.received < item.tested || item.total < item.received ||
        (key !== 'hopper' && !item.total)) return unknown;
    if (!item.total) continue;
    groups.push(label + ' ' + item.tested + '/' + item.total);
    total += item.total;
    received += item.received;
    tested += item.tested;
  }
  const missing = counts.missingIds;
  if (!Number.isSafeInteger(missing) || missing < 0 || missing > received) return unknown;
  return {
    status: tested < total || missing ? 'Review equipment' : '',
    tests: groups.join(' · '),
    notes: [
      total > received && (total - received) + ' awaiting delivery',
      received > tested && (received - tested) + ' awaiting tests',
      missing && missing + (missing === 1 ? ' received device needs an ID' : ' received devices need IDs'),
    ].filter(Boolean).join(' · '),
  };
}

export function mountSkirmeshPrep(section, submit) {
  const panel = document.createElement('details');
  panel.className = 'round-skirmesh';
  panel.hidden = true;
  panel.innerHTML = `<summary>Skirmesh setup <span data-progress></span></summary>
    <p data-unavailable hidden>Skirmesh setup is unavailable. Refresh Round Controls to try again.</p>
    <fieldset>
      <details data-mission-guide hidden>
        <summary data-mission-title></summary>
        <p data-mission-area></p><ul data-mission-stations></ul>
        <p data-mission-setup></p><p data-mission-check></p>
        <p data-mission-win></p><p data-mission-reset></p>
      </details>
      <label><input type="checkbox" data-use>Use Skirmesh for this round</label>
      <div data-steps hidden>
        <p data-revised hidden>The round changed. Recheck the setup before play.</p>
        <label class="field">Skirmesh game name (optional, staff only)
          <input type="text" autocomplete="off" maxlength="64" data-config>
        </label>
        <div class="round-desk-heading">
          <strong>Staff test records</strong>
          <a class="btn btn-secondary" href="https://app.usairsoftfield.com/#staff-skirmesh" target="_blank" rel="noopener noreferrer">Open equipment register</a>
        </div>
        <div>
          <p data-tests></p>
          <p data-equipment-notes hidden></p>
        </div>
        <p>Check connections and team registration in Skirmesh before confirming below. USAW can’t see live device status or wristband taps.</p>
        <div class="round-skirmesh-list">
          <label><input type="checkbox" value="game">Game loaded in Skirmesh</label>
          <label><input type="checkbox" value="devices">Hub and stations tested</label>
          <label data-team="camo"><input type="checkbox" value="camo">Camo (yellow) registered</label>
          <label data-team="solid"><input type="checkbox" value="solid">Solid (blue) registered</label>
        </div>
        <p data-bands></p>
        <p>Give a rental wristband to everyone without their own. Have every player re-tap at their team station before each Skirmesh game.</p>
        <p data-tv-state></p>
      </div>
      <div class="round-phase-actions">
        <button type="button" class="btn btn-secondary" data-save>Save setup</button>
        <button type="button" class="btn btn-primary" data-tv></button>
      </div>
    </fieldset>`;
  section.querySelector('[data-console-state]').after(panel);
  const find = selector => panel.querySelector(selector);
  const fields = find('fieldset'), use = find('[data-use]'), config = find('[data-config]');
  const checks = Array.from(panel.querySelectorAll('.round-skirmesh-list input'));
  const tv = find('[data-tv]'), save = find('[data-save]');
  let game, prep, locked, key, showing, tvBlocked, equipmentStatus;
  function fieldGuide(modeId) {
    const mission = SKIRMESH_MODES.find(item => item.id === modeId);
    const guide = find('[data-mission-guide]');
    guide.hidden = !mission;
    guide.open = false;
    find('[data-mission-title]').textContent = mission ? mission.name + ' · Referee setup' : '';
    find('[data-mission-area]').textContent = mission?.area || '';
    const stations = find('[data-mission-stations]');
    stations.replaceChildren();
    for (const {name, role} of mission?.stations || []) {
      const row = document.createElement('li');
      row.textContent = name + ' · ' + role;
      stations.append(row);
    }
    find('[data-mission-setup]').textContent = mission?.setup || '';
    find('[data-mission-check]').textContent = mission ? SKIRMESH_CHECK : '';
    find('[data-mission-win]').textContent = mission?.win || '';
    find('[data-mission-reset]').textContent = mission ? 'Reset · ' + mission.reset : '';
  }
  const ticked = () => checks.filter(item => item.checked).map(item => item.value);

  function refresh() {
    const enabled = use.checked;
    const count = ticked().length;
    const dirty = enabled !== Boolean(prep?.enabled) || (enabled &&
      (prep?.revised || config.value.trim() !== prep?.configLabel ||
        checks.some(item => item.checked !== prep?.checks.includes(item.value))));
    find('[data-steps]').hidden = !enabled;
    const manual = enabled ? count + ' of ' + checks.length + ' checked' : 'Off';
    find('[data-progress]').textContent = [manual, dirty && 'Unsaved', enabled && equipmentStatus, showing && 'TV on'].filter(Boolean).join(' · ');
    save.disabled = locked || !dirty;
    save.textContent = enabled || !prep?.enabled ? 'Save setup' : 'Turn off and clear setup';
    tv.hidden = !enabled;
    tv.disabled = locked || !enabled || (!showing && tvBlocked);
    tv.textContent = (dirty ? 'Save & ' : '') + (showing ? 'Hide TV reminder' : 'Show registration on TV');
  }

  function send(command) {
    if (!game || locked) return;
    const enabled = use.checked;
    submit({action:'saveSkirmeshPrep', gameId:game.id, revision:game.revision,
      prepRevision:prep?.revision ?? 0, enabled, configLabel:enabled ? config.value.trim() : '',
      checks:enabled ? ticked() : [], tv:enabled ? command : 'hide'});
  }
  panel.addEventListener('input', refresh);
  panel.addEventListener('change', refresh);
  save.addEventListener('click', () => send('keep'));
  tv.addEventListener('click', () => send(showing ? 'hide' : 'show'));

  function clear() {
    panel.hidden = true;
    fieldGuide();
    game = prep = key = undefined;
    config.value = '';
    use.checked = false;
    for (const check of checks) check.checked = false;
    equipmentStatus = '';
    find('[data-tests]').textContent = '';
    find('[data-equipment-notes]').textContent = '';
    find('[data-bands]').textContent = '';
    find('[data-tv-state]').textContent = '';
    find('[data-progress]').textContent = '';
  }

  function update(board, selected, now, disabled, running, future) {
    if (!board?.isStaff || !selected) return clear();
    panel.hidden = false;
    const unavailable = !!board.skirmeshPrepUnavailable;
    fields.hidden = unavailable;
    find('[data-unavailable]').hidden = !unavailable;
    locked = fields.disabled = disabled || unavailable;
    if (game?.id !== selected.id || game?.modeId !== selected.modeId) fieldGuide(selected.modeId);
    game = selected;
    prep = board.skirmeshPrep?.[game.id];
    const nextKey = [game.id, game.revision, prep?.revision, unavailable].join('/');
    if (key !== nextKey) {
      key = nextKey;
      use.checked = !!prep?.enabled;
      config.value = prep?.configLabel || '';
      checks.forEach(item => { item.checked = !!prep?.checks.includes(item.value); });
      find('[data-revised]').hidden = !prep?.revised;
    }
    for (const item of checks) item.disabled = future && (item.value === 'camo' || item.value === 'solid');
    // A register refresh must not replace unsaved setup edits for this game.
    const register = registerSummary(board.skirmeshEquipment);
    equipmentStatus = register.status;
    find('[data-tests]').textContent = register.tests;
    find('[data-equipment-notes]').textContent = register.notes;
    find('[data-equipment-notes]').hidden = !register.notes;
    const stats = board.skirmeshBands;
    find('[data-bands]').hidden = !!future;
    find('[data-bands]').textContent = stats
      ? 'All check-ins today · ' + stats.needed + ' need a band · ' + stats.own + ' personal · ' +
        stats.rental + ' rented · ' + stats.returned + ' returned · ' + stats.available + ' available'
      : 'Check wristband availability at player check-in.';
    const reminder = board.skirmeshReminder;
    const active = reminder && Date.parse(reminder.until) > now;
    showing = active && reminder.gameId === game.id;
    tvBlocked = !!(future || running || board.briefingGameId || active);
    find('[data-tv-state]').textContent = future ? 'Confirm both teams and show the TV reminder on game day.'
      : showing
      ? 'Reminder set until ' + time.format(new Date(reminder.until)) + ' or game start. Briefings take priority.'
      : active ? 'Another round has the TV reminder. Select that round to hide it first.'
      : running || board.briefingGameId ? 'Show the reminder between rounds when the briefing map is closed.'
      : 'The TV reminder runs for up to 10 minutes and clears at game start.';
    refresh();
  }
  return {update, clear};
}
