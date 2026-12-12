// Shared by both Round Controls desks. All checks are manual staff confirmations.
const time = new Intl.DateTimeFormat('en-US', {timeZone:'America/Los_Angeles',hour:'numeric',minute:'2-digit'});

export function mountSkirmeshPrep(section, submit) {
  const panel = document.createElement('details');
  panel.className = 'round-skirmesh';
  panel.hidden = true;
  panel.innerHTML = `<summary>Skirmesh setup <span data-progress></span></summary>
    <p data-unavailable hidden>Skirmesh setup is unavailable. Refresh Round Controls to try again.</p>
    <fieldset>
      <label><input type="checkbox" data-use>Use Skirmesh for this round</label>
      <div data-steps hidden>
        <p data-revised hidden>The round changed. Recheck the setup before play.</p>
        <label class="field">Skirmesh game name (optional, staff only)
          <input type="text" autocomplete="off" maxlength="64" data-config>
        </label>
        <p>Use the Skirmesh controls to set up the game. Confirm each step here by hand. USAW can’t see wristband taps.</p>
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
  let game, prep, locked, key, showing, tvBlocked;
  const ticked = () => checks.filter(item => item.checked).map(item => item.value);

  function refresh() {
    const enabled = use.checked;
    const count = ticked().length;
    const dirty = enabled !== Boolean(prep?.enabled) || (enabled &&
      (prep?.revised || config.value.trim() !== prep?.configLabel ||
        checks.some(item => item.checked !== prep?.checks.includes(item.value))));
    find('[data-steps]').hidden = !enabled;
    const saved = !enabled ? 'Off' : count === checks.length ? 'Ready' : count + ' of 4 checked';
    find('[data-progress]').textContent = [saved, showing && 'TV on', dirty && 'Unsaved'].filter(Boolean).join(' · ');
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
    game = prep = key = undefined;
    config.value = '';
    use.checked = false;
    for (const check of checks) check.checked = false;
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
