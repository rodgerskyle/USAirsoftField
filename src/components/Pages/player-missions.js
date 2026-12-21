// Shared by Field Companion and Player Hub. All progress comes from the signed-in
// player's read-only mission response. No client-side award or score mutations.
import { missionInsignia } from './mission-insignia.js';
import { SKIRMESH_ROUND_MISSIONS } from './skirmesh-round-rules.js';

const fieldClock = new Intl.DateTimeFormat('sv-SE', { timeZone: 'America/Los_Angeles' });
const calendar = new Intl.DateTimeFormat('en-US', { timeZone: 'UTC', month: 'short', day: 'numeric' });
const updated = new Intl.DateTimeFormat('en-US', {
  timeZone: 'America/Los_Angeles', dateStyle: 'medium', timeStyle: 'short',
});
const awardDate = new Intl.DateTimeFormat('en-US', { timeZone: 'America/Los_Angeles', dateStyle: 'medium' });
const today = () => fieldClock.format(new Date());
const dayMs = 86400000;
const stamp = date => Date.parse(date + 'T12:00:00Z');
const isoDay = time => new Date(time).toISOString().slice(0, 10);
const valid = n => Number.isSafeInteger(n) && n >= 0;

// The counters describe progress. Only the saved USAW award supplies an earned date.
const careerGoals = [
  ['captures', 'Standard Bearer', 5, 'Capture 5 objectives'],
  ['assists', 'Force Multiplier', 10, 'Record 10 assists'],
  ['propRecoveries', 'Salvage Crew', 3, 'Recover 3 props'],
];
const rotation = [
  ['rounds', 3, 'Triple play', 'Finish 3 scored rounds'],
  ['wins', 2, 'Double up', 'Win 2 rounds'],
  ['rounds', 4, 'Going the distance', 'Finish 4 scored rounds'],
  ['rounds', 2, 'Run it back', 'Finish 2 scored rounds'],
  ['wins', 3, 'Hat trick', 'Win 3 rounds'],
];

function dailyGoals(current, at) {
  const extra = rotation[Math.floor(at / dayMs) % rotation.length];
  return [
    ['rounds', 1, 'On the board', 'Finish a scored round'],
    ['wins', 1, 'First victory', 'Win a round with your team'],
    extra,
  ].map(([metric, target, title, hint]) => ({ title, hint, target, count: current?.[metric] }));
}

function missionData(data, previous) {
  const now = stamp(today());
  const sunday = now - ((new Date(now).getUTCDay() + 6) % 7 + 1) * dayMs;
  if (data?.date !== isoDay(previous ? sunday : now) || !Array.isArray(data.days)) return null;
  const end = stamp(data.date);
  const weekday = (new Date(end).getUTCDay() + 6) % 7;
  const start = end - weekday * dayMs;
  if (isoDay(start) !== data.weekStart || data.days.length !== weekday + 1) return null;
  const days = [];
  for (let index = 0; index <= weekday; index++) {
    const row = data.days[index];
    if (row?.date !== isoDay(start + index * dayMs)) return null;
    days.push(valid(row.rounds) && valid(row.wins) && row.wins <= row.rounds ? row : null);
  }
  const tasks = dailyGoals(days[weekday], end);
  const snapshot = data.skirmesh;
  const at = typeof snapshot?.updatedAt === 'string' ? Date.parse(snapshot.updatedAt) : NaN;
  const stats = Number.isFinite(at) && at > 0 && at <= Date.now() ? snapshot : null;
  return { start, end, days, tasks, stats, previous, objectives: data.objectiveProgress,
    roundMissions: data.roundMissions, careerPatches: data.careerPatches };
}

function add(parent, tag, style, text) {
  const element = document.createElement(tag);
  if (style) element.className = 'usaw-pm-' + style;
  if (text != null) element.textContent = text;
  parent.append(element);
  return element;
}

function button(parent, title, click) {
  const control = add(parent, 'button', 'button', title);
  control.type = 'button';
  control.addEventListener('click', click);
  return control;
}

function meter(parent, title, value, target) {
  if (!valid(value)) return;
  const bar = add(parent, 'progress', 'progress');
  bar.max = target;
  bar.value = Math.min(value, target);
  bar.setAttribute('aria-label', title);
  bar.setAttribute('aria-valuetext', bar.value + ' of ' + target);
}

function status(parent, value, target) {
  const complete = valid(value) && value >= target;
  const copy = complete ? 'Complete' : valid(value) ? value + ' / ' + target : 'Pending';
  add(parent, 'span', complete ? 'complete' : 'count', copy);
}

function drawDay(parent, { tasks, end }) {
  const body = add(parent, 'div', 'daily');
  const row = add(body, 'div', 'row');
  add(row, 'span', 'label', 'Today · ' + calendar.format(end));
  const done = tasks.filter(task => task.count >= task.target).length;
  add(row, 'strong', 'total', valid(tasks[0].count) ? done + ' of 3 complete' : 'Awaiting scores');
  const list = add(body, 'ol', 'goals');
  tasks.forEach(({ title, hint, target, count }, index) => {
    const goal = add(list, 'li', 'goal');
    const complete = count >= target;
    if (complete) goal.dataset.done = 'true';
    add(goal, 'span', 'number', complete ? '✓' : '0' + (index + 1)).setAttribute('aria-hidden', 'true');
    const details = add(goal, 'div', 'details');
    const line = add(details, 'div', 'row');
    add(line, 'strong', 'name', title);
    status(line, count, target);
    add(details, 'div', 'desc', hint);
    meter(details, title, count, target);
  });
  if (done === tasks.length) add(body, 'p', 'finish', 'All three missions complete. Check your battle reports for the day’s highlights.');
}

function drawWeek(parent, { days, start, previous }) {
  const week = add(parent, 'div', 'week');
  const range = calendar.format(start) + ' – ' + calendar.format(start + 6 * dayMs);
  add(week, 'div', 'label', 'Weekly challenge · ' + range);
  const title = add(week, 'div', 'row');
  add(title, 'strong', 'name', 'Back for more');
  const active = days.filter(day => day?.rounds > 0).length;
  const value = days.includes(null) && active < 2 ? null : active;
  status(title, value, 2);
  add(week, 'p', 'desc', 'Finish a scored round on 2 different days' + (previous ? '.' : ' this week.'));
  meter(week, 'Back for more', value, 2);
  const dates = add(week, 'ol', 'dates');
  ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].forEach((name, index) => {
    const entry = add(dates, 'li', 'date');
    const day = days[index];
    const state = day === undefined ? 'Upcoming' : day === null ? 'Pending' : day.rounds > 0 ? 'Played' : 'No rounds';
    if (day?.rounds > 0) entry.dataset.played = 'true';
    if (!previous && index === days.length - 1) entry.setAttribute('aria-current', 'date');
    entry.setAttribute('aria-label', name + ' ' + calendar.format(start + index * dayMs) + ', ' + state);
    add(entry, 'span', '', name);
    add(entry, 'strong', '', day?.rounds > 0 ? '✓' : day === null ? '?' : new Date(start + index * dayMs).getUTCDate());
  });
}

function validObjectives(data) {
  return data?.status === 'linked' && [data.daily, data.weekly, data.games].every(valid) &&
    data.daily <= data.weekly && (data.games > 0 || data.weekly === 0);
}

function drawHistory(parent, { start, days, objectives, previous }) {
  const stats = new Map();
  if (validObjectives(objectives) && Array.isArray(objectives.byDay)) {
    const dates = days.map((_, index) => isoDay(start + index * dayMs));
    let games = 0, total = 0;
    for (const row of objectives.byDay) {
      if (!dates.includes(row?.date) || stats.has(row.date) ||
          ![row.games, row.objectives, row.assists].every(valid) || !row.games) {
        stats.clear();
        break;
      }
      games += row.games;
      total += row.objectives + row.assists;
      stats.set(row.date, row);
    }
    if (games !== objectives.games || total !== objectives.weekly ||
        (stats.get(dates.at(-1))?.objectives ?? 0) !== objectives.daily) stats.clear();
  }
  const block = add(parent, 'section', 'history');
  add(block, 'h3', 'section-title', 'Missions by day');
  const list = add(block, 'div', 'history-list');
  const count = (n, label) => n + ' ' + label + (n === 1 ? '' : 's');
  for (let i = days.length - 1; i >= 0; i--) {
    const at = start + i * dayMs;
    const day = days[i], report = stats.get(isoDay(at));
    if (day?.rounds === 0 && !report) continue;
    const goals = dailyGoals(day, at);
    const earned = goals.filter(g => g.count >= g.target).length;
    const entry = add(list, 'details', 'history-day');
    const summary = add(entry, 'summary', 'history-summary');
    add(summary, 'strong', 'history-date', ['Mon','Tue','Wed','Thu','Fri','Sat','Sun'][i] + ', ' + calendar.format(at));
    add(summary, 'span', earned === 3 ? 'complete' : 'count', day ? earned + ' of 3 USAW goals' : 'Scores pending');
    const totals = day ? [count(day.rounds, 'round'), count(day.wins, 'win')] : [];
    if (report) totals.push(count(report.objectives, 'objective'), count(report.assists, 'assist'));
    if (totals.length) add(summary, 'span', 'history-totals', totals.join(' · '));
    for (const goal of goals) {
      const row = add(entry, 'div', 'row');
      add(row, 'span', 'desc', goal.hint);
      status(row, goal.count, goal.target);
    }
    if (report) {
      const row = add(entry, 'div', 'row');
      add(row, 'span', 'desc', 'Skirmesh · Complete an objective');
      status(row, report.objectives, 1);
    }
  }
  if (!list.childElementCount) {
    if (previous) add(block, 'p', 'desc', 'No scored rounds or reviewed objectives last week.');
    else block.remove();
  }
}

function drawObjectives(parent, { objectives, start, end, previous }, setupUrl, gamesUrl) {
  const block = add(parent, 'section', 'objectives');
  const header = add(block, 'div', 'row');
  add(header, 'h3', 'section-title', 'Skirmesh game progress');
  const state = objectives?.status;
  if (state === 'unlinked' || state === 'review') {
    const review = state === 'review';
    add(block, 'p', 'desc', review
      ? 'Confirm your callsign to see your reviewed Skirmesh games.'
      : 'Link your Skirmesh callsign to track objectives and assists in reviewed USAW games.');
    if (setupUrl) add(block, 'a', 'link', review ? 'Review my callsign' : 'Link my callsign').href = setupUrl;
    else add(block, 'p', 'note', 'Ask field staff for help with your callsign.');
    return;
  }
  if (!validObjectives(objectives)) {
    add(block, 'p', 'desc', 'Skirmesh results are temporarily unavailable. Refresh to try again.');
    return;
  }
  if (gamesUrl) add(header, 'a', 'link', 'My Skirmesh games').href = gamesUrl;
  const { games, daily, weekly, runs } = objectives;
  const periodName = previous ? 'last week' : 'this week';
  add(block, 'p', 'desc', games
    ? games + (games === 1 ? ' game reviewed ' : ' games reviewed ') + periodName + '. New results appear after staff review.'
    : 'No reviewed games ' + periodName + '. Check in at USAW and register your band before each Skirmesh game.');
  const goals = add(block, 'div', 'challenges');
  for (const [period, title, count, target] of [
    [previous ? 'Sunday · ' + calendar.format(end) : 'Today', 'Complete an objective', daily, 1],
    [previous ? 'Last week' : 'This week', 'Complete or assist on 5 objectives', weekly, 5],
  ]) {
    const goal = add(goals, 'div', 'objective');
    const row = add(goal, 'div', 'row');
    add(row, 'strong', 'label', period);
    add(row, 'span', count >= target ? 'complete' : 'count', count + ' / ' + target + (count >= target ? ' · Complete' : ''));
    add(goal, 'p', 'name', title);
    meter(goal, title, count, target);
  }
  // A checkpoint task does not establish that the player completed the entire mission.
  const recent = Array.isArray(runs) ? runs.filter(run =>
    typeof run?.name === 'string' && run.name.trim() && typeof run.day === 'string' &&
    stamp(run.day) >= start && stamp(run.day) <= end && isoDay(stamp(run.day)) === run.day &&
    [run.started, run.tasks, run.completed, run.failed].every(valid)
  ).slice(0, Math.min(games, 5)) : [];
  if (!recent.length) return;
  add(block, 'h4', 'runs-title', 'Recent missions ' + periodName);
  const list = add(block, 'ol', 'runs');
  for (const run of recent) {
    const item = add(list, 'li', 'run');
    const line = add(item, 'div', 'row');
    add(line, 'strong', 'name', run.name);
    add(line, 'span', 'label', calendar.format(stamp(run.day)));
    const results = add(item, 'div', 'results');
    for (const [label, value] of [['Started', run.started], ['Tasks', run.tasks], ['Finished', run.completed], ['Failed', run.failed]]) {
      const metric = add(results, 'span', 'metric', label);
      add(metric, 'strong', label === 'Finished' && value ? 'complete' : 'count', String(value));
    }
  }
}

// Only a verified per-game result can establish a finish or an MVP.
// Daily goals, lifetime totals and the progress text cannot confer either award.
function roundResults({ objectives, roundMissions, start, end }) {
  if (objectives?.status !== 'linked' || !Array.isArray(roundMissions)) return [];
  const games = new Map();
  for (const row of roundMissions) {
    if (!valid(row?.gameId) || !row.gameId || typeof row.day !== 'string' ||
        !SKIRMESH_ROUND_MISSIONS.some(mode => mode.id === row.modeId) ||
        typeof row.completed !== 'boolean' || typeof row.mvp !== 'boolean' ||
        typeof row.progress !== 'string' || !row.progress.trim() || row.progress.length > 180) continue;
    const at = stamp(row.day);
    if (!(at >= start && at <= end) || isoDay(at) !== row.day) continue;
    // Conflicting copies of a game must never produce two awards.
    games.set(row.gameId, games.has(row.gameId) ? null : row);
  }
  return [...games.values()].filter(Boolean).sort((a, b) => stamp(b.day) - stamp(a.day) || b.gameId - a.gameId);
}

function drawRoundMissions(parent, model, assetOrigin) {
  const block = add(parent, 'section', 'round-missions');
  const header = add(block, 'div', 'row');
  add(header, 'h3', 'section-title', 'Skirmesh member missions');
  add(header, 'span', 'label', model.previous ? 'Last week' : 'This week');
  add(block, 'p', 'desc', 'Check in on the USAW roster as an active member. Confirm your exact Skirmesh callsign and tap your wristband at spawn before each game.');
  add(block, 'p', 'desc', 'Complete a mission in one game to earn a Battle Badge automatically after verification. Open a mode for MVP rules and your results.');
  const results = roundResults(model);
  const list = add(block, 'div', 'modes');
  for (const mode of SKIRMESH_ROUND_MISSIONS) {
    const rounds = results.filter(game => game.modeId === mode.id);
    const panel = add(list, 'details', 'mode');
    const summary = add(panel, 'summary', 'mode-summary');
    const art = add(summary, 'img', 'mode-art');
    art.alt = '';
    art.width = art.height = 56;
    art.loading = 'lazy';
    art.decoding = 'async';
    art.src = assetOrigin + '/assets/badges/' + mode.id + '.webp';
    const copy = add(summary, 'span', 'mode-copy');
    add(copy, 'strong', 'name', mode.name);
    add(copy, 'span', 'desc', mode.mission);
    if (rounds.length) {
      const labels = [rounds.length + (rounds.length === 1 ? ' game' : ' games')];
      if (rounds.some(game => game.completed)) labels.push('Battle Badge');
      if (rounds.some(game => game.mvp)) labels.push('MVP patch');
      add(copy, 'span', labels.length > 1 ? 'complete' : 'count', labels.join(' · '));
    }
    const detail = add(panel, 'div', 'mode-body');
    add(detail, 'strong', 'label', 'MVP patch');
    add(detail, 'p', 'desc', mode.mvp);
    add(detail, 'p', 'note', 'The highest positive score among eligible members earns the patch. Tied leaders each earn one.');
    if (!rounds.length) {
      if (Array.isArray(model.roundMissions) && model.objectives?.status === 'linked') {
        add(detail, 'p', 'note', 'No verified results for this mode ' + (model.previous ? 'last week.' : 'this week.'));
      }
      continue;
    }
    const games = add(detail, 'ol', 'mode-games');
    for (const game of rounds) {
      const item = add(games, 'li', 'mode-game');
      const row = add(item, 'div', 'row');
      add(row, 'time', 'count', calendar.format(stamp(game.day)) + ' · Game #' + game.gameId).dateTime = game.day;
      const earned = [];
      if (game.completed) earned.push('Battle Badge earned');
      if (game.mvp) earned.push('MVP patch earned');
      if (earned.length) add(row, 'strong', 'complete', earned.join(' · '));
      add(item, 'p', 'desc', game.progress);
    }
  }
}

function verifiedDate(value) {
  if (typeof value !== 'string') return null;
  const time = Date.parse(value);
  if (!Number.isFinite(time) || time <= 0 || time > Date.now()) return null;
  const iso = new Date(time).toISOString();
  return iso === value || iso.replace('.000Z', 'Z') === value ? time : null;
}

function drawCareerPatches(parent, { stats, objectives, careerPatches }, setupUrl, gamesUrl) {
  const block = add(parent, 'section', 'career');
  const header = add(block, 'div', 'row');
  add(header, 'h3', 'section-title', 'Skirmesh career patches');
  add(block, 'p', 'desc', 'Your verified USAW stats carry over each week. Patches unlock automatically the first time you reach each goal.');
  const grid = add(block, 'div', 'patches');
  let earned = 0, missing = 0, pending = false;
  for (const [key, name, target, hint] of careerGoals) {
    const patch = add(grid, 'div', 'patch');
    patch.dataset.metric = key;
    patch.append(missionInsignia(key));
    const copy = add(patch, 'div', 'patch-copy');
    add(copy, 'strong', 'name', name);
    const value = stats?.[key];
    const known = valid(value);
    const at = verifiedDate(careerPatches?.earned?.[key]);
    add(copy, 'span', 'desc', at && known ? hint + ' · ' + value + ' total' : hint);
    if (at) {
      earned++;
      patch.dataset.earned = 'true';
      const date = add(copy, 'time', 'patch-state', 'Earned ' + awardDate.format(at));
      date.dateTime = new Date(at).toISOString();
    } else if (known) {
      const next = value >= target ? 'Goal met' : (target - value) + ' to go';
      if (value >= target) pending = true;
      add(copy, 'span', 'patch-state', value + ' / ' + target + ' · ' + next);
      meter(copy, name, value, target);
    } else {
      missing++;
      if (stats) add(copy, 'span', 'patch-state', 'Count unavailable');
    }
  }
  if (earned) add(header, 'span', 'complete', earned + ' of ' + careerGoals.length + ' earned');
  const games = careerPatches?.reviewedGames;
  if (stats) {
    const source = valid(games) && games ? games + (games === 1 ? ' reviewed game' : ' reviewed games') : 'Verified field stats';
    add(block, 'p', 'note', source + ' · Updated ' + updated.format(new Date(stats.updatedAt)) + ' PT');
  }
  if (!careerPatches) {
    add(block, 'p', 'pending', 'Patch records are temporarily unavailable. Refresh to try again.');
  } else if (pending) {
    add(block, 'p', 'note', 'Refresh to check for newly earned patches. If a patch is missing, ask field staff to check your results.');
  } else if (missing && (objectives?.status === 'unlinked' || objectives?.status === 'review')) {
    const review = objectives.status === 'review';
    add(block, 'p', 'note', 'Use the callsign you played under so field staff can verify your games.');
    if (setupUrl) add(block, 'a', 'link', review ? 'Review my callsign' : 'Link my callsign').href = setupUrl;
    else add(block, 'p', 'note', 'Ask field staff to check your callsign.');
  } else if (missing && !stats && games === 0 && objectives?.status === 'linked') {
    add(block, 'p', 'note', 'No reviewed games yet. Register your wristband before each game. Your counts appear after staff review.');
  } else if (missing) {
    add(block, 'p', 'note', 'Refresh to check for missing counts. Ask staff to verify your report if a result is still missing.');
    if (gamesUrl && games > 0) add(block, 'a', 'link', 'My Skirmesh games').href = gamesUrl;
  }
}

function draw(parent, model, reportsUrl, skirmeshUrl, skirmeshReportsUrl, assetOrigin) {
  const board = add(parent, 'div', 'board');
  if (model.previous) drawHistory(board, model);
  else drawDay(board, model);
  drawWeek(board, model);
  const caption = add(parent, 'div', 'caption');
  if (model.days.includes(null)) {
    add(caption, 'p', 'pending', 'Some scores are still being verified. Refresh after staff review.');
  }
  add(caption, 'p', 'note', 'Only verified USAW rounds count. Bonus credits don’t count as rounds. Daily missions reset at midnight Pacific and the week starts Monday.');
  add(caption, 'a', 'link', 'View battle reports').href = reportsUrl;
  drawObjectives(parent, model, skirmeshUrl, skirmeshReportsUrl);
  drawRoundMissions(parent, model, assetOrigin);
  if (!model.previous) {
    drawHistory(parent, model);
    drawCareerPatches(parent, model, skirmeshUrl, skirmeshReportsUrl);
  }
}

export function mountPlayerMissions(root, { read, isCurrent, reportsUrl, skirmeshUrl, skirmeshReportsUrl, expanded = false, assetOrigin = '' }) {
  let open = expanded, disposed = false, active = null, lastRead = 0, visibleDay = null;
  const card = add(root, 'section', 'card');
  card.setAttribute('aria-label', 'Player missions');
  const header = add(card, 'div', 'header');
  const intro = add(header, 'div', 'intro');
  const title = add(intro, 'h2', 'title', 'Daily missions');
  add(intro, 'p', 'subtitle', 'Track your rounds, weekly challenge and Skirmesh objectives.');
  const controls = add(header, 'div', 'controls');
  const toggle = expanded ? null : button(controls, 'View missions', () => setOpen(!open));
  const refresh = button(controls, 'Refresh', load);
  let previous = false;
  const switchWeek = button(controls, 'Last week', () => {
    if (active) return;
    previous = !previous;
    load();
  });
  const statusText = add(card, 'div', 'message');
  statusText.setAttribute('role', 'status');
  const body = add(card, 'div', 'body');

  function cancel() {
    active?.abort();
    active = null;
    body.replaceChildren();
    statusText.replaceChildren();
    refresh.disabled = false;
    switchWeek.disabled = false;
    visibleDay = null;
  }

  function setOpen(next) {
    cancel();
    open = next;
    previous = false;
    switchWeek.hidden = refresh.hidden = !open;
    title.textContent = 'Daily missions';
    body.hidden = !open;
    if (toggle) {
      toggle.textContent = open ? 'Hide missions' : 'View missions';
      toggle.setAttribute('aria-expanded', String(open));
    }
    if (open) load();
  }

  function fail(denied) {
    refresh.hidden = true;
    switchWeek.hidden = denied || !previous;
    statusText.textContent = denied ? 'Sign in with a registered USAW player account to view missions.'
      : 'Missions couldn’t load. Your scores are safe.';
    if (!denied) button(statusText, 'Try again', load);
  }

  async function load() {
    if (!open || disposed || active) return;
    cancel();
    if (!isCurrent()) { fail(true); return; }
    const request = new AbortController();
    active = request;
    lastRead = Date.now();
    title.textContent = previous ? 'Last week’s missions' : 'Daily missions';
    switchWeek.textContent = previous ? 'This week' : 'Last week';
    switchWeek.hidden = false;
    switchWeek.disabled = true;
    refresh.hidden = false;
    refresh.disabled = true;
    statusText.textContent = 'Checking your results…';
    const timer = setTimeout(() => {
      if (active !== request) return;
      cancel();
      fail(false);
    }, 15000);
    request.signal.addEventListener('abort', () => clearTimeout(timer), { once: true });
    try {
      const data = await read(request.signal, previous);
      if (active !== request) return;
      if (!isCurrent()) { fail(true); return; }
      const model = missionData(data, previous);
      if (!model) { fail(false); return; }
      const view = document.createDocumentFragment();
      draw(view, model, reportsUrl, skirmeshUrl, skirmeshReportsUrl, assetOrigin);
      body.replaceChildren(view);
      visibleDay = today();
      statusText.textContent = '';
    } catch (error) {
      if (active === request) fail(!isCurrent() || error?.status === 401 || error?.status === 403);
    } finally {
      clearTimeout(timer);
      if (active === request) {
        active = null;
        refresh.disabled = false;
        switchWeek.disabled = false;
      }
    }
  }

  function checkDate() {
    if (!open || disposed) return;
    if (!isCurrent()) { cancel(); fail(true); return; }
    if (visibleDay && visibleDay !== today()) load();
  }
  function onVisibility() {
    if (!open || disposed || document.hidden) return;
    checkDate();
    if (visibleDay && Date.now() - lastRead >= 60000) load();
  }

  // Check the Pacific date without polling the score service while the board sits idle.
  const clock = setInterval(checkDate, 30000);
  document.addEventListener('visibilitychange', onVisibility);
  window.addEventListener('pageshow', onVisibility);
  setOpen(expanded);
  return () => {
    disposed = true;
    clearInterval(clock);
    document.removeEventListener('visibilitychange', onVisibility);
    window.removeEventListener('pageshow', onVisibility);
    cancel();
    card.remove();
  };
}
