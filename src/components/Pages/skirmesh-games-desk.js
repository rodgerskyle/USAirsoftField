// Shared staff-only Round Controls desk. A callsign and a linked band count
// are independent of USAW membership and today's physical wristband issue.
const stamp = new Intl.DateTimeFormat('en-US', {
  timeZone:'America/Los_Angeles', month:'short', day:'numeric', year:'numeric', hour:'numeric', minute:'2-digit',
});
const count = n => Number.isSafeInteger(n) && n >= 0;
const id = n => count(n) && n > 0;
const when = value => stamp.format(Date.parse(value));
const e = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const number = value => Number.isFinite(value) ? value.toLocaleString('en-US', {maximumFractionDigits: 3}) : '—';
const views = {live:'Live game',past:'Finished games',archive:'Saved games',awards:'Auto awards',bands:'Wristbands'};
const btn = (action, label, primary = false, gameId = null) => '<button class="btn btn-' + (primary ? 'primary' : 'secondary') +
  '" type="button" data-sg="' + action + '"' + (gameId ? ' data-game-number="' + gameId + '"' : '') + '>' + label + '</button>';

function stampLine(sync) {
  if (!sync?.asOf) return '';
  return '<p class="sg-meta">' + (sync.stale ? 'Delayed · Last checked ' : 'Checked ') + when(sync.asOf) + ' PT</p>';
}

function teams(list, live) {
  const total = list.reduce((sum,t) => sum + t.players, 0);
  return '<div class="sg-teams">' + list.map(t => {
    const stripe = /^#[0-9a-f]{6}$/i.test(t.color) ? ' style="border-inline-start-color:' + t.color + '"' : '';
    return '<div' + stripe + '><strong>' + (live ? '' : '#' + number(t.rank) + ' · ') + e(t.name) + '</strong>' +
      '<b>' + number(live ? t.players : t.points) + (live ? ' registered' : ' pts') + '</b>' +
      (live ? '' : '<small>' + number(t.players) + ' players · ' + number(t.unnamedPlayers) + ' unnamed</small>') + '</div>';
  }).join('') + '</div>' + (live ? '<p>' + number(total) + ' registered across all teams. Check each player’s tap in Skirmesh.</p>' : '');
}

function livePanel({live, game, sync}) {
  if (typeof live !== 'boolean' || (live ? !id(game?.id) || typeof game.isPaused !== 'boolean' ||
      !game.teams?.every(t => count(t.players)) : game !== null)) throw Error();
  return '<div class="round-desk-heading"><h3>' + (live ? e(game.name) + ' · #' + game.id : 'No game running') +
    '</h3>' + (live ? '<strong class="sg-state">' + (game.isPaused ? 'Paused' : 'In play') + '</strong>' : '') + '</div>' +
    (live ? '<p class="sg-meta">Started ' + when(game.startTime) + ' PT</p>' + teams(game.teams, true) : '') +
    '<p class="sg-meta">Registration counts update every five minutes while this view is open. Scores arrive after play.</p>' + stampLine(sync);
}

function gameList({games, sync}, saved) {
  if (!Array.isArray(games) || games.some(g => !id(g.id))) throw Error();
  return '<p>' + (saved ? 'Saved USAW reports are available even when Skirmesh is offline.' :
    'Opening the latest list imports up to three games from the last 48 hours. Choose any finished game to save and review its report. Check Auto awards for member MVP patches and mission Battle Badges.') + '</p>' +
    (games.length ? '<ul class="sg-list">' + games.map(game => {
      const label = game.reviewed ? 'View review' : game.imported ? 'Review report' : 'Import report';
      return '<li><span><b>' + e(game.name) + ' · #' + game.id + '</b><small>' + when(game.startTime) + ' PT' +
        (game.reviewed ? ' · Reviewed' : game.imported ? ' · Saved' : '') +
        '</small></span>' + btn('open', label + '<span class="sg-a11y"> for game #' + game.id + '</span>',false,game.id) + '</li>';
    }).join('') + '</ul>' : '<p>' + (saved ? 'No saved games here yet. Check Finished games to import one.' : 'No finished games on this page.') + '</p>') + stampLine(sync);
}

function awardList({awards}) {
  if (!Array.isArray(awards)) throw Error();
  if (!awards.length) return '<p>No automatic awards on this page. Check Finished games to import recent results.</p>';
  const games = new Map();
  const grants = new Set();
  awards.forEach((award,index) => {
    const {gameId,mode,playedAt,grantId,callSign,kind,name,reason,announced} = award;
    if (!id(gameId) || typeof playedAt !== 'string' || !Number.isFinite(Date.parse(playedAt)) || !['virtual','battle'].includes(kind) ||
        ![mode,grantId,callSign,name,reason].every(v => typeof v === 'string' && v.trim()) ||
        typeof announced !== 'boolean' || grants.has(grantId)) throw Error();
    grants.add(grantId);
    if (!games.has(gameId)) games.set(gameId,{mode,playedAt,rows:[]});
    const label = (kind === 'virtual' ? 'MVP patch' : 'Battle Badge') + ' · ' + e(name);
    games.get(gameId).rows.push('<li><span><b>' + e(callSign) + '</b><small class="sg-state">' + label +
      '</small><small>' + e(reason) + '</small></span>' +
      '<button type="button" class="btn btn-secondary" data-sg="announce" data-award-index="' + index + '"' +
      (announced ? ' disabled>Queued for TV' : '>Show on Barracks TV') +
      '<span class="sg-a11y"> · ' + e(callSign) + ' · ' + label + '</span></button></li>');
  });
  return '<p><strong>Open the Barracks TV first.</strong> Choose one award at a time. Each callout shows the player’s callsign and award once.</p>' +
    Array.from(games,([gameId,{mode,playedAt,rows}]) =>
      '<div class="round-desk-heading"><h3>' + e(mode) + ' · #' + gameId + '</h3><small>' +
      when(playedAt) + ' PT</small></div><ul class="sg-list">' + rows.join('') + '</ul>').join('');
}

function bandList({players,sync}) {
  if (!Array.isArray(players) || players.some(p => !p.callSign || !(p.wristbands === null || count(p.wristbands)))) throw Error();
  return '<p>Checked-in members with saved callsigns · Up to 50 at a time</p>' +
    '<p class="sg-meta">Skirmesh counts linked bands of any type. Confirm each physical band at check-in and offer a rental to anyone without one.</p>' +
    (players.length ? '<ul class="sg-list">' + players.map(p => '<li><b>' + e(p.callSign) + '</b><span>' +
      (p.wristbands === null ? 'Unavailable' : number(p.wristbands) + ' linked') + '</span></li>').join('') +
      '</ul>' : '<p>No linked players on this page.</p>') + stampLine(sync);
}

function profileHint(link) {
  if (!link) return 'No USAW match';
  if (link.status === 'ambiguous') return 'Multiple USAW profiles use this callsign';
  if (link.status === 'reconfirm') return 'Player must confirm this callsign again in their USAW profile';
  const reason = link.status === 'no-check-in' ? 'No USAW check-in for this date' :
    link.status === 'late' ? 'Checked in after this game ended' :
    link.status === 'inactive' ? 'No active membership at check-in' : 'Verify the USAW check-in';
  return 'USAW profile linked' + (link.displayName ? ' · ' + e(link.displayName) : '') + ' · ' + reason;
}

function playerList(report, editable) {
  if (!report.players.length) return '<p>No named players. Unnamed actions can contribute to team totals only.</p>';
  const selected = new Set(report.eligible);
  const matches = new Map(report.matches.map(m => [m.callSign, m.playerName]));
  const links = new Map((report.profileLinks || []).map(link => [link.callSign, link]));
  return '<ol class="sg-ranks" aria-label="Player standings">' + report.players.map((p,i) => {
    const name = e(p.callSign);
    const playerName = matches.get(p.callSign);
    const match = playerName ? 'USAW · ' + e(playerName) : profileHint(links.get(p.callSign)) + ' · Preview only';
    const label = playerName ? 'Eligible' : 'Include in preview';
    const actions = Object.entries(p.actions).filter(([,n]) => n > 0).map(([key,n]) =>
      e(/^(medics?|respawns?)$/i.test(key) ? 'Respawns' : key) + ' × ' + number(n));
    const locations = p.locations.map(row => e(row.name) + ' × ' + number(row.count));
    const included = selected.has(p.callSign);
    return '<li><div class="sg-player"><strong>#' + number(p.rank) + '</strong><span><b>' + name + '</b><small>' +
      e(p.team || 'No team') + '</small>' + (report.reviewed ? '' : '<small>' + match + '</small>') +
      '</span><strong>' + number(p.points) + ' pts</strong>' +
      (editable ? '<label><input type="checkbox" data-member-index="' + i + '" aria-label="' + label + ' · ' + name + ' · ' + match + '"' +
        (included ? ' checked' : '') + '> ' + label + '</label>' : included ? '<strong>Selected</strong>' : '') + '</div>' +
      '<details><summary>' + number(p.objectives) + ' objectives · ' + number(p.assists) + ' assists · ' +
      number(p.impact) + ' impact</summary><p>' + (actions.join(' · ') || 'No recorded actions') + '</p>' +
      (locations.length ? '<p>Locations · ' + locations.join(' · ') + '</p>' : '') + '</details></li>';
  }).join('') + '</ol>';
}

function reviewSummary({awards,eligible,modes,reviewed,reviewedAt,modeId,matches}) {
  const titles = new Map(modes.map(m => [m.id,m.name]));
  titles.set('objective-mvp','Objective MVP');
  const selected = new Set(eligible);
  const sharing = matches.filter(m => selected.has(m.callSign));
  const unmatched = eligible.length - sharing.length;
  const rotation = modes.some(m => m.id === modeId && m.rotation);
  const reportOnly = modeId === 'report-only' || awards.reason === 'unsupported';
  const heading = rotation ? 'Skirmesh member reports' : {tie:'Tie for first in impact',empty:'No qualifying member score',
    unsupported:'Report only · No award suggestions for this mode',review:'Review the game with a referee',
    winner:'Impact leader · ' + e(awards.winner)}[awards.reason];
  const patches = awards.players.filter(p => selected.has(p.callSign) && p.patches?.length);
  return '<div class="sg-proposal" tabindex="-1"><h3>' + (reviewed ? 'Referee review saved' : 'Review preview') + '</h3><strong>' +
    (heading || 'Review needed') + '</strong><p>' + eligible.length + ' selected' +
    (rotation || reportOnly ? '' : ' · Impact across both teams') + '</p>' +
    (patches.length ? '<ul class="sg-list">' + patches.map(p => '<li><b>' + e(p.callSign) + '</b><span>' +
      p.patches.map(key => e(titles.get(key) || key)).join(' · ') + '</span></li>').join('') + '</ul>' : '') +
    '<p>Saving verified player reports can unlock Skirmesh career patches.</p>' +
    (rotation ? '<p>Open Auto awards for verified MVP patches, mission Battle Badges and individual Barracks TV callouts.</p>' : '') +
    (reviewed ? '<p>Only checked USAW matches received private reports.</p>' :
      sharing.length ? '<h4>Saving shares private reports with</h4>' +
      '<ul class="sg-list">' + sharing.map(m => '<li><b>' + e(m.playerName) + '</b><span>' +
        e(m.callSign) + '</span></li>').join('') + '</ul>' : '<p>No private reports to share.</p>') +
    (!reviewed && unmatched ? '<p>' + unmatched + ' selected for preview only. No private history or credit for these callsigns.</p>' : '') +
    (reviewed ? '<small>' + (reviewedAt ? when(reviewedAt) + ' PT · ' : '') + 'Review locked</small>' :
      '<p>Saving locks the mode and member list for this game.</p>' +
      '<label class="sg-check"><input type="checkbox" data-verify>' + (sharing.length ?
        'I verified each callsign against the listed member and approve sharing their private report.' :
        'I confirm this review will share no private reports.') + '</label>' +
      '<div class="sg-controls">' + btn('review','Confirm and save review',true) + btn('edit','Edit selection') + '</div>') + '</div>';
}

function modeOptions(modes, modeId) {
  const options = list => list.map(m => '<option value="' + e(m.id) + '"' + (modeId === m.id ? ' selected' : '') + '>' + e(m.name) + '</option>').join('');
  const rotation = modes.filter(m => m.rotation);
  if (!rotation.length) return options(modes);
  return '<optgroup label="Skirmesh">' + options(rotation) + '</optgroup>' +
    options(modes.filter(m => m.id === 'report-only')) +
    '<optgroup label="Other USAW formats">' + options(modes.filter(m => !m.rotation && m.id !== 'report-only')) + '</optgroup>';
}

function reportView(report, preview) {
  const {game, modes, modeId, reviewed} = report;
  const editable = !preview && !reviewed;
  return '<div class="round-desk-heading"><h3 tabindex="-1">' + e(game.name) + ' · #' + game.id + '</h3>' +
    btn('back','Back to games') + '</div><p class="sg-meta">' + when(game.startTime) + ' PT · ' +
    number(Math.round((Date.parse(game.endTime) - Date.parse(game.startTime)) / 60000)) + ' min</p>' +
    teams(report.teams,false) +
    (report.unassignedPoints ? '<p>' + number(report.unassignedPoints) + ' points without a team.</p>' : '') +
    '<p class="sg-meta">Ranks use Skirmesh points. Team totals include team-only and unnamed actions. USAW wins and losses stay separate.</p>' +
    (editable ? '<label class="field">USAW game mode<select data-mode><option value="">Choose a mode</option>' +
      modeOptions(modes, modeId) +
      '</select></label><p>Verify each callsign and member name before checking Eligible. Private reports require an active USAW member check-in by the end of the game. Leave unknown players unchecked.</p>' :
      '<p>USAW mode · ' + e(modes.find(m => m.id === modeId)?.name || modeId || 'Unspecified') + '</p>' + reviewSummary(report)) +
    '<div class="round-desk-heading"><h3>Player standings</h3><small>Impact · 3 per objective, 1 per assist</small></div>' +
    playerList(report, editable) + (editable ? '<div class="sg-controls">' + btn('preview','Preview results',true) +
      '<span data-selected></span></div>' : '');
}

// Opening this desk opts in. Never run queries from the board's clock tick.
export function mountSkirmeshGames(section,request) {
  const box = document.createElement('details');
  box.className = 'sg-desk';
  box.hidden = true;
  box.innerHTML = '<summary>Skirmesh games &amp; reports</summary><fieldset>' +
    '<div class="sg-controls" role="group" aria-label="Skirmesh views">' +
    Object.entries(views).map(([key,label]) => btn(key,label)).join('') +
    '</div><div class="sg-content"></div><div class="sg-controls" data-pages></div></fieldset>' +
    '<p role="status" aria-live="polite"></p>';
  section.querySelector('footer').before(box);
  const find = q => box.querySelector(q);
  const holder = find('.sg-content'), nav = find('[data-pages]'), status = find('[role="status"]'), fields = find('fieldset');
  let allowed = false, locked = true, disposed = false, active, next, timer, controller;
  let report, preview, page, stack = [];
  function controls() {
    fields.disabled = !allowed || locked || Boolean(controller);
    fields.setAttribute('aria-busy',String(Boolean(controller)));
    for (const button of find('[role="group"]').querySelectorAll('button')) {
      button.setAttribute('aria-pressed',String(button.dataset.sg === active));
    }
  }
  function reset() {
    clearTimeout(timer);
    controller?.abort();
    controller = active = page = next = report = preview = undefined;
    stack = [];
    holder.replaceChildren();
    nav.replaceChildren();
    status.textContent = '';
    controls();
  }
  function activity() {
    return !disposed && allowed && box.open && box.isConnected;
  }
  function refreshLive() {
    if (!activity() || active !== 'live' || document.hidden) return;
    if (locked || controller) {
      timer = setTimeout(refreshLive,30000);
      return;
    }
    void load({action:'live'});
  }
  function resume() {
    if (active === 'live' && !document.hidden && Date.now() - Date.parse(page?.sync?.asOf) >= 300000) {
      clearTimeout(timer);
      refreshLive();
    }
  }
  function showPage() {
    if (active === 'live') {
      holder.innerHTML = livePanel(page);
      timer = setTimeout(refreshLive,300000);
    } else {
      holder.innerHTML = active === 'awards' ? awardList(page) :
        active === 'bands' ? bandList(page) : gameList(page,active === 'archive');
    }
    next = id(page.next) ? page.next : null;
    nav.innerHTML = (stack.length > 1 ? btn('prev','Previous page') : '') +
      (next ? btn('next',active === 'bands' ? 'Next members' : active === 'awards' ? 'Older awards' : 'Older games') : '') + btn('refresh','Refresh ' + views[active].toLowerCase());
  }
  function markCount() {
    const verify = find('[data-verify]');
    if (verify) find('[data-sg="review"]').disabled = !verify.checked;
    const label = find('[data-selected]');
    if (!label) return;
    const mode = find('[data-mode]').value;
    const checked = holder.querySelectorAll('[data-member-index]:checked').length;
    label.textContent = checked + ' selected' + (!mode ? ' · Choose a mode' : '');
    find('[data-sg="preview"]').disabled = !mode;
  }
  function showReport() {
    nav.replaceChildren();
    holder.innerHTML = reportView(report,preview);
    markCount();
  }
  const cursor = (key,value) => ({action:key,...(value != null && {[key === 'bands' ? 'offset' : 'before']:value})});

  async function load(body,trail = [],callout = null) {
    if (!activity() || locked || controller) return;
    clearTimeout(timer);
    const {action} = body;
    const isPage = Object.hasOwn(views,action);
    const opening = action === 'report';
    const connection = new AbortController();
    // Latest results can include three sequential imports of large games.
    const limit = action === 'past' && !body.before ? 95000 : opening ? 45000 : 30000;
    const timeout = setTimeout(() => connection.abort(),limit);
    controller = connection;
    if (isPage) {
      active = action;
      page = report = preview = null;
      stack = trail;
      nav.replaceChildren();
      holder.replaceChildren();
    }
    controls();
    status.removeAttribute('data-error');
    status.textContent = callout ? 'Sending callout to the Barracks TV…' :
      action === 'awards' ? 'Loading automatic awards…' : action === 'review' ? 'Saving referee review…' : opening ? 'Opening game report…' : action === 'archive' ?
      'Loading saved reports…' : action === 'past' && !body.before ? 'Checking recent results and importing finished games…' : 'Checking Skirmesh…';
    try {
      const data = await request(body,connection.signal);
      if (!activity() || controller !== connection) return;
      if (connection.signal.aborted) throw Error();
      if (callout) {
        if (data?.announced !== true || data.grantId !== body.grantId) throw Error();
        const award = page.awards[callout.dataset.awardIndex];
        award.announced = true;
        callout.disabled = true;
        callout.firstChild.textContent = 'Queued for TV';
        status.textContent = award.callSign + ' · ' + award.name + ' queued for the Barracks TV.';
        return;
      }
      if (isPage) {
        if (data.next != null && (!id(data.next) || stack.includes(data.next))) throw Error();
        page = data;
        showPage();
      } else {
        if (data.game?.id !== body.id || !Array.isArray(data.players) || !Array.isArray(data.modes) ||
            !Array.isArray(data.eligible) || !Array.isArray(data.matches) || typeof data.reviewed !== 'boolean' || (action === 'review' && !data.reviewed)) throw Error();
        const showingPreview = action === 'preview' && !data.reviewed;
        if (showingPreview && (!data.reviewVersion || data.modeId !== body.modeId ||
            data.eligible.length !== body.eligible.length || data.eligible.some(name => !body.eligible.includes(name)))) throw Error();
        const html = reportView(data,showingPreview);
        preview = showingPreview;
        report = data;
        nav.replaceChildren();
        holder.innerHTML = html;
        markCount();
        const summary = page.games.find(g => g.id === report.game.id);
        if (summary) { summary.imported = true; summary.reviewed = report.reviewed; }
        (find('.sg-proposal') || find('h3'))?.focus();
      }
      status.textContent = '';
    } catch (error) {
      if (!activity() || controller !== connection) return;
      if (error.status === 401 || error.status === 403) {
        reset();
        status.textContent = 'Verify staff access before reopening this desk.';
        return;
      }
      if (callout) {
        callout.disabled = true;
        callout.firstChild.textContent = 'Unconfirmed · Refresh auto awards';
        status.dataset.error = 'true';
        status.textContent = 'Couldn’t confirm the TV callout. Refresh auto awards before trying again.';
        return;
      }
      if (isPage) {
        holder.replaceChildren();
        nav.innerHTML = (trail.length > 1 ? btn('prev','Previous page') : '') + btn('refresh','Try again');
      }
      if (action === 'review' || (action === 'preview' && error.status === 409)) {
        preview = report = null;
        showPage();
      }
      status.dataset.error = 'true';
      status.textContent = action === 'awards' ? 'Couldn’t load automatic awards. Try again shortly.' :
        (action === 'review' || action === 'preview') && error.status === 409 ?
        'The game or linked members changed. Reopen the report before saving.' :
        action === 'review' ? 'Save unconfirmed. Reopen this game and verify the review before trying again.' :
        error.status === 429 ? 'Skirmesh is busy. Wait a few minutes before trying again.' :
        error.status === 409 ? 'This game is running, changing or being imported. Refresh the game list and reopen it shortly.' :
        error.status === 404 ? 'Game unavailable. Check the game list again.' : 'Skirmesh could not complete this check. Try again shortly.';
    } finally {
      clearTimeout(timeout);
      if (controller === connection) {
        controller = undefined;
        controls();
      }
    }
  }
  function openPage(key) { void load({action:key},[null]); }
  box.addEventListener('toggle',() => {
    if (!activity()) reset();
    else if (!locked && !active) openPage('live');
  });
  box.addEventListener('click', event => {
    const button = event.target.closest('button[data-sg]');
    if (!button || !activity() || locked || controller || button.disabled) return;
    const action = button.dataset.sg;
    if (Object.hasOwn(views,action)) openPage(action);
    else if (action === 'refresh') void load(cursor(active,stack.at(-1)),stack);
    else if (action === 'next' && next) void load(cursor(active,next),[...stack,next]);
    else if (action === 'prev' && stack.length > 1) void load(cursor(active,stack.at(-2)),stack.slice(0,-1));
    else if (action === 'announce' && active === 'awards') {
      const award = page?.awards[button.dataset.awardIndex];
      if (award && !award.announced) void load({action,grantId:award.grantId},[],button);
    } else if (action === 'open') {
      const gameId = Number(button.dataset.gameNumber);
      if (page?.games.some(g => g.id === gameId)) void load({action:'report',id:gameId});
    } else if (action === 'back') {
      report = preview = null;
      status.textContent = '';
      showPage();
    } else if (action === 'edit') {
      preview = false;
      showReport();
      find('[data-mode]').focus();
    } else if (action === 'preview' && report && !report.reviewed) {
      const eligible = Array.from(holder.querySelectorAll('[data-member-index]:checked'),input =>
        report.players[Number(input.dataset.memberIndex)].callSign);
      const modeId = find('[data-mode]').value;
      if (modeId) void load({action,id:report.game.id,eligible,modeId});
    } else if (action === 'review' && preview && !report.reviewed && find('[data-verify]')?.checked) {
      void load({action,id:report.game.id,eligible:report.eligible,modeId:report.modeId,reviewVersion:report.reviewVersion});
    }
  });
  holder.addEventListener('change', markCount);
  document.addEventListener('visibilitychange',resume);
  return {
    update(staff,disabled) {
      const previous = allowed;
      const wasLocked = locked;
      allowed = staff === true;
      locked = !!disabled;
      if (previous === allowed && locked === wasLocked) return;
      box.hidden = !allowed;
      if (!allowed) {
        box.open = false;
        reset();
      } else {
        controls();
        if (!locked && !active && box.open) openPage('live');
      }
    },
    destroy() {
      disposed = true;
      document.removeEventListener('visibilitychange',resume);
      reset();
      box.remove();
    },
  };
}
