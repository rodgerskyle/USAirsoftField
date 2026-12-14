// This view is shared by Field Companion and the USAW Player Hub.
// It never calculates round scores from changes to a player's career totals.
const fieldTime = new Intl.DateTimeFormat('en-US', {
  timeZone: 'America/Los_Angeles', dateStyle: 'medium', timeStyle: 'short',
});
const count = n => Number.isSafeInteger(n) && n >= 0;
const label = str => typeof str === 'string' && str.trim().length > 0;
const scored = result => result === 'win' || result === 'loss';

function add(parent, tag, name, copy) {
  const node = document.createElement(tag);
  if (name) node.className = 'usaw-br-' + name;
  if (copy != null) node.textContent = String(copy);
  parent.append(node);
  return node;
}

// The two halves of the shield share the team's color, even on a loss.
function crest(parent) {
  const ns = 'http://www.w3.org/2000/svg';
  const icon = document.createElementNS(ns, 'svg');
  icon.setAttribute('viewBox', '0 0 160 120');
  icon.setAttribute('class', 'usaw-br-crest');
  icon.setAttribute('aria-hidden', 'true');
  const path = (d, fill = 'currentColor', opacity = '1') => {
    const part = document.createElementNS(ns, 'path');
    part.setAttribute('d', d);
    part.setAttribute('fill', fill);
    part.setAttribute('opacity', opacity);
    icon.append(part);
  };
  path('M1 34H159L151 46H9Z M13 52H147L139 63H21Z M25 69H135L127 80H33Z', 'currentColor', '.78');
  path('M34 13H126L121 74Q120 89 80 114Q40 89 39 74Z', '#08182a');
  path('M39 18H121L116 73Q115 87 80 108Q45 87 44 73Z');
  path('M44 23H116L111 72Q110 83 80 102Q50 83 49 72Z', '#102842');
  path('M80 23H116L111 72Q110 83 80 102Z', 'currentColor', '.18');
  path('M80 29L86 46L104 47L90 58L95 75L80 65L65 75L70 58L56 47L74 46Z');
  path('M61 79L80 89L99 79L80 95Z', '#fff');
  parent.append(icon);
}

function gameDay(card, day) {
  if (!count(day?.wins) || !count(day.losses) || !count(day.wins + day.losses) || !(day.wins + day.losses)) return;
  const block = add(card, 'div', 'block');
  const head = add(block, 'div', 'row');
  add(head, 'span', 'kicker', 'Game day record');
  add(head, 'strong', 'rate', Math.round(day.wins * 100 / (day.wins + day.losses)) + '% wins');
  const result = add(block, 'div', 'row');
  add(result, 'strong', 'score', day.wins + (day.wins === 1 ? ' win' : ' wins') +
    ' · ' + day.losses + (day.losses === 1 ? ' loss' : ' losses'));
  const form = day.outcomes;
  if (Array.isArray(form) && form.every(scored) && form.length === day.wins + day.losses &&
      form.filter(value => value === 'win').length === day.wins) {
    const strip = add(result, 'div', 'form');
    strip.setAttribute('role', 'img');
    const recent = form.slice(-8);
    strip.setAttribute('aria-label', 'Last ' + recent.length + ' results, oldest first. ' + recent.join(', '));
    recent.forEach(value => add(strip, 'span', value, value === 'win' ? 'W' : 'L'));
  }
}

function bests(card, records) {
  if (!Array.isArray(records)) return;
  const valid = records.filter(r => label(r?.label) && count(r.value) && count(r.previous) && r.value > r.previous);
  if (!valid.length) return;
  const block = add(card, 'div', 'block');
  add(block, 'div', 'kicker', 'Personal best on this game day');
  valid.forEach(r => {
    const row = add(block, 'div', 'row');
    add(row, 'strong', 'highlight', r.label + ' · ' + r.value);
    add(row, 'span', 'sub', 'Previous best ' + r.previous);
  });
}

function awards(card, patches, progress) {
  const earned = Array.isArray(patches) ? patches.filter(p => label(p?.name) && count(p.count) && p.count) : [];
  if (earned.length) {
    const block = add(card, 'div', 'block');
    add(block, 'div', 'kicker', 'Patches earned this game day');
    const group = add(block, 'div', 'medals');
    earned.forEach(p => add(group, 'span', 'medal', p.name + (p.count > 1 ? ' × ' + p.count : '')));
  }
  if (label(progress?.name) && count(progress.current) && count(progress.target) && progress.current < progress.target) {
    const block = add(card, 'div', 'block');
    add(block, 'div', 'kicker', 'Current patch progress');
    const row = add(block, 'div', 'row');
    add(row, 'strong', '', progress.name);
    add(row, 'span', 'sub', progress.current + ' / ' + progress.target + (label(progress.unit) ? ' ' + progress.unit : ''));
    const bar = add(block, 'progress', 'progress');
    bar.max = progress.target;
    bar.value = progress.current;
    bar.setAttribute('aria-label', progress.name);
  }
}

// Only explicitly attributed, verified, single-round values may appear here.
// The aggregate Skirmesh profile is deliberately not a fallback.
function roundStats(card, stats, id) {
  const metrics = [];
  if (stats?.verified === true && stats.receiptId === id) {
    for (const [key, title] of [['objectives','Objectives captured'], ['assists','Assists'],
      ['respawns','Respawns'], ['points','Skirmesh points']]) {
      if (count(stats[key])) metrics.push([title, stats[key]]);
    }
    if (count(stats.teamRank) && stats.teamRank && count(stats.teamSize) && stats.teamRank <= stats.teamSize) {
      metrics.push(['Team rank', '#' + stats.teamRank + ' of ' + stats.teamSize]);
    }
  }
  if (!metrics.length) {
    add(card, 'div', 'note', 'Skirmesh stats aren’t available for this round.');
    return;
  }
  const block = add(card, 'div', 'block');
  add(block, 'div', 'kicker', 'Skirmesh · This round');
  const grid = add(block, 'dl', 'metrics');
  metrics.forEach(([name, value]) => {
    const cell = add(grid, 'div', 'metric');
    add(cell, 'dt', '', name);
    add(cell, 'dd', '', value);
  });
}

export function createBattleReport(item, report, { syncDelayed = false } = {}) {
  const card = document.createElement('article');
  card.className = 'usaw-br';
  const review = item.flagStatus === 'open';
  const ready = !item.voided && !review && !syncDelayed && scored(item.outcome) &&
    label(item.id) && report?.receiptId === item.id && count(report.points);
  const team = item.side === 'solid' ? 'Solid' : item.side === 'camo' ? 'Camo' : '';
  if (ready && team) card.dataset.side = item.side;
  const tag = add(card, 'div', 'tag');
  add(tag, 'span', 'brand', ready ? 'USAW Battle Report' : 'USAW Round Receipt');
  if (count(item.at) && item.at > 0 && Number.isFinite(new Date(item.at).getTime())) {
    add(tag, 'time', 'time', fieldTime.format(item.at) + ' PT').dateTime = new Date(item.at).toISOString();
  }
  const hero = add(card, 'div', ready ? 'hero' : 'pending');
  const text = add(hero, 'div', 'summary');
  if (team) add(text, 'span', 'team', 'Team ' + team);
  if (!ready) {
    const title = item.voided ? 'Score removed' : review ? 'Under review' : syncDelayed ? 'Sync delayed' : 'Round receipt';
    add(text, 'strong', 'status', title);
    if (label(item.mode)) add(text, 'span', 'mode', item.mode);
    if (!item.voided && !syncDelayed && scored(item.outcome)) {
      add(text, 'span', 'sub', 'Recorded as a ' + item.outcome);
    }
    const detail = item.voided ? 'This result no longer counts toward your record.' :
      review ? 'Staff are reviewing this score.' :
      syncDelayed ? 'Refresh in a moment to check this result.' :
      'A verified battle report isn’t available for this entry.';
    add(card, 'div', 'note', detail);
    return card;
  }
  add(text, 'strong', 'outcome', item.outcome === 'win' ? 'Victory' : 'Defeat');
  if (label(item.mode)) add(text, 'span', 'mode', item.mode);
  const points = add(hero, 'div', 'points');
  crest(points);
  add(points, 'strong', 'value', '+' + report.points);
  add(points, 'span', 'unit', 'USAW points');
  gameDay(card, report.day);
  bests(card, report.records);
  awards(card, report.patches, report.progress);
  roundStats(card, report.skirmesh, item.id);
  return card;
}
