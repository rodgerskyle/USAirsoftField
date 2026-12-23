import { createMapPlanner } from './skirmesh-planner.js';
import { mountSkirmeshGames } from './skirmesh-games-desk.js';
import { mountSkirmeshPrep } from './skirmesh-round-prep.js';
import { isLayoutMode } from './skirmesh-layouts.js';
import { mountRoundLineup } from './round-lineup-desk.js';

// Shared with the field website's round desk. Both desks submit the displayed revisions.
const day = new Intl.DateTimeFormat('en-CA', {timeZone:'America/Los_Angeles',year:'numeric',month:'2-digit',day:'2-digit'});
const time = new Intl.DateTimeFormat('en-US', {timeZone:'America/Los_Angeles',hour:'numeric',minute:'2-digit'});
const planned = new Intl.DateTimeFormat('en-US', {timeZone:'America/Los_Angeles',weekday:'short',month:'short',day:'numeric',hour:'numeric',minute:'2-digit'});
const roundConsoleNotices = {
  break:'Five-minute break started on Barracks TV.',
  briefing:'The selected briefing map is on Barracks TV.',
  start:'Round started. The field clock is running.',
  finish:'Round ended.',
};

export function roundConsoleNotice(body) {
  return body.phase === 'finish' && body.openMvpVote
    ? 'Round ended and MVP nominations are open.' : roundConsoleNotices[body.phase];
}

export function mountRoundConsole(root, { save, timingUrl, requestGames, requestLineup, scoresUrl, openBriefing, requestBriefing, mapImageUrl='https://app.usairsoftfield.com/assets/field-map.jpg' }) {
  const section = document.createElement('section');
  section.hidden = true;
  section.className = 'card lg-round-ops field-rounds-panel round-run-desk';
  section.setAttribute('aria-label', 'Run the next round');
  section.innerHTML = `<header class="round-desk-heading"><h2>Run the next round</h2><span class="round-phase" data-phase-label role="status"></span></header>
    <div class="round-map-practice" style="display:flex;flex-wrap:wrap;align-items:center;gap:.5rem .8rem">
      <button type="button" class="btn btn-secondary" data-console-planner aria-haspopup="dialog">Explore Skirmesh maps</button>
      <small>All 12 modes · Preview or show on Barracks TV without scheduling</small>
      <strong role="status" data-console-quick-status hidden></strong>
      <button type="button" class="btn btn-secondary" data-console-quick-hide hidden>Hide from TV</button>
    </div>
    <label class="field">Game round<select data-console-round></select></label>
    <p data-console-state role="status"></p>
    <button type="button" class="btn btn-secondary" data-console-briefing hidden>Skirmesh briefing map</button>
    <div class="round-phase-actions" data-prepare>
      <button type="button" class="btn btn-secondary" data-phase="break">Start 5-minute break</button>
      <button type="button" class="btn btn-secondary" data-phase="briefing">Start briefing on TV</button>
      <button type="button" class="btn btn-primary" data-phase="start">Start game</button>
    </div>
    <div class="round-phase-actions" data-finish hidden>
      <button type="button" class="btn btn-primary" data-phase="finish">End game</button>
      <button type="button" class="btn btn-secondary" data-phase="finish" data-open-mvp>End game &amp; open MVP nominations</button>
    </div><footer><a data-console-timing>See where game time goes</a></footer>`;
  section.querySelector('[data-console-timing]').href = timingUrl;
  root.append(section);
  const lineup = requestLineup && mountRoundLineup(root, {request:requestLineup, scoresUrl});
  const picker = section.querySelector('select'), state = section.querySelector('[data-console-state]');
  const mapButton = section.querySelector('[data-console-briefing]');
  const explore = section.querySelector('[data-console-planner]');
  const planner = createMapPlanner(explore,mapImageUrl,requestBriefing);
  const buttons = Array.from(section.querySelectorAll('[data-phase]'));
  let board, now, disabled, selected, optionsKey, sending = false;
  async function submit(body) {
    if (sending || disabled || !board?.isStaff) return;
    sending=true;update(board,now,disabled);
    try { await save(body); }
    finally {sending=false; if(root.isConnected)update(board,now,disabled);}
  }
  const skirmesh = mountSkirmeshPrep(section, submit);
  const gameDesk = requestGames && mountSkirmeshGames(section, requestGames);
  function update(nextBoard, currentTime, locked = false) {
    board = nextBoard; now = currentTime; disabled = locked;
    section.hidden = !board?.isStaff;
    gameDesk?.update(board?.isStaff, locked || sending);
    lineup?.update(board?.isStaff, locked || sending);
    explore.disabled = section.hidden || locked || sending;
    if(section.hidden) {
      planner.clear();
      mapButton.hidden = true;
      return skirmesh.clear();
    }
    const today = day.format(new Date(now));
    const isToday = game => day.format(new Date(game.startsAt)) === today;
    const rounds = (board.games || []).filter(game =>
      (isToday(game) || Date.parse(game.startsAt) > now) && ['queued','scheduled','delayed','live'].includes(game.status));
    const started = game => game.status === 'live' || (game.status === 'scheduled' && Date.parse(game.startsAt) <= now);
    const running = rounds.find(game => isToday(game) && started(game) && Date.parse(game.endsAt) > now);
    planner.update(board,now,locked || sending,Boolean(running));
    const todaysRounds = rounds.filter(isToday);
    selected = rounds.find(game => game.id === picker.value) || running ||
      todaysRounds.find(game => board.briefingGameId === game.id) || todaysRounds.find(game => !started(game)) ||
      todaysRounds[todaysRounds.length-1] || rounds[0];
    const future = selected && !isToday(selected);
    const key = today + JSON.stringify(rounds.map(game=>[game.id,game.title,game.startsAt,game.status]));
    if(key !== optionsKey) {
      optionsKey = key;
      const options = rounds.map(game => {
        const option = document.createElement('option');
        option.value = game.id; option.textContent = (isToday(game) ? time : planned).format(new Date(game.startsAt)) + ' · ' + game.title;
        return option;
      });
      if(!options.length) {
        const empty = document.createElement('option');
        empty.textContent = 'Schedule a round to get started'; options.push(empty);
      }
      picker.replaceChildren(...options);
    }
    if(selected) picker.value = selected.id;
    const hasStarted = selected && started(selected);
    mapButton.hidden = !openBriefing || !isLayoutMode(selected?.modeId) || (hasStarted && Date.parse(selected.endsAt) <= now);
    mapButton.disabled = sending || disabled;
    skirmesh.update(board, hasStarted ? null : selected, now, sending || disabled, running, future);
    const openPoll = board.mvpPoll && !board.mvpPoll.closed && Date.parse(board.mvpPoll.closesAt)>now;
    const selectedFinishedVote = board.mvpPastResults?.some(result => result.gameId === selected?.id) ||
      (board.mvpPoll?.gameId === selected?.id && board.mvpPoll && (board.mvpPoll.closed || Date.parse(board.mvpPoll.closesAt)<=now));
    const onMap = !!selected && board.briefingGameId === selected.id;
    const allowed = {
      break: !running && !(board.barracksClock?.kind==='break' && Date.parse(board.barracksClock.endsAt)>now),
      briefing: selected && !future && !hasStarted && !running && !onMap,
      start: selected && !future && !hasStarted && !running,
      finish: hasStarted,
    };
    for(const button of buttons) button.disabled = sending || disabled || !allowed[button.dataset.phase] ||
      (button.hasAttribute('data-open-mvp') && Boolean(openPoll || selectedFinishedVote));
    picker.disabled = sending || disabled || !rounds.length;
    const phaseLabel = section.querySelector('[data-phase-label]');
    const activeBreak = board.barracksClock?.kind === 'break' && Date.parse(board.barracksClock.endsAt) > now;
    const phase = future ? 'Plan ahead' : hasStarted ? (Date.parse(selected.endsAt) > now ? 'In play' : 'Timer elapsed')
      : onMap ? 'Briefing on TV' : activeBreak ? 'On break' : selected ? 'Next on deck' : 'No round selected';
    if (phaseLabel.textContent !== phase) phaseLabel.textContent = phase;
    phaseLabel.dataset.live = String(Boolean(hasStarted));
    section.querySelector('[data-prepare]').hidden = Boolean(hasStarted);
    section.querySelector('[data-finish]').hidden = !hasStarted;
    section.querySelector('[data-phase="briefing"]').hidden = !selected || future;
    section.querySelector('[data-phase="start"]').hidden = !selected || future;
    const info = [];
    if (future) info.push('Save the Skirmesh setup now. Registration, briefings and start controls open on game day.');
    if(board.barracksClock?.kind && Date.parse(board.barracksClock.endsAt)>now)
      info.push('TV countdown ends at ' + time.format(new Date(board.barracksClock.endsAt)) + '.');
    if (running && running.id !== selected?.id) info.push(running.title + ' is still in play.');
    if (hasStarted && Date.parse(selected.endsAt) <= now) info.push('Confirm the end of the round when play has finished.');
    if(openPoll && hasStarted) info.push('An MVP vote is already open. You can end this game now.');
    else if(selectedFinishedVote && hasStarted) info.push('Nominations for this game are closed.');
    if(state.textContent!==info.join(' ')) state.textContent=info.join(' ');
  }
  explore.addEventListener('click',()=>{
    if(board?.isStaff && !explore.disabled) planner.open(selected?.modeId);
  });
  picker.addEventListener('change', () => update(board, now, disabled));
  mapButton.addEventListener('click', () => {
    if (board?.isStaff && !mapButton.hidden && !mapButton.disabled) openBriefing(selected);
  });
  section.addEventListener('click',async event=>{
    const button = event.target.closest('button[data-phase]');
    if(!button || button.disabled || sending || disabled || !board?.isStaff) return;
    const phase=button.dataset.phase;
    const body={action:'runRoundConsole',phase,commandId:crypto.randomUUID(),
      clockRevision:board.barracksClock?.revision ?? 0, displayRevision:planner.displayRevision ?? board.briefingDisplayRevision ?? 0};
    if(phase!=='break') Object.assign(body,{gameId:selected.id,revision:selected.revision});
    if(phase==='finish') {
      const openMvpVote = button.hasAttribute('data-open-mvp');
      if(!window.confirm('End '+selected.title+(openMvpVote ? ' and invite players to nominate an MVP?' : '?'))) return;
      if(openMvpVote) body.openMvpVote = true;
    }
    await submit(body);
  });
  return { update, reviewLineup: gameId => lineup?.open(gameId, true), destroy() { planner.clear(); gameDesk?.destroy(); lineup?.destroy(); section.remove(); } };
}
