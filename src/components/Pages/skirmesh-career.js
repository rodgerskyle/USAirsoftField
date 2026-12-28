// Keep this display-only calculation identical on both USAW clients.
// Stats can be computed even when the partner omits the earned-title list.
// Only a title explicitly supplied by Skirmesh is marked as earned.
const format = new Intl.NumberFormat('en-US');
const normalize = value => value.trim().toLowerCase().replace(/[\s_-]+/g, '');
const isCount = count => Number.isSafeInteger(count) && count >= 0;
function metric(name, icon, subtitle, count, denominator, percent = false) {
  const card = {name, icon, subtitle, value:null, ratio:null, bar:null};
  if (!isCount(count) || !isCount(denominator) || !denominator) return card;
  const fraction = count / denominator;
  return {...card,
    value:percent ? (100 * fraction).toFixed(1) + '%' : fraction.toFixed(1),
    ratio:format.format(count) + ' / ' + format.format(denominator),
    bar:Math.min(100, fraction * 100),
  };
}

// Rename only the displayed category. Keep the original action identifiers
// for stats, title calculations and sync, including separate check-in counters.
export function actionLabel(name) {
  const label = name.trim();
  if (/^(medics?|respawns?)$/i.test(label)) return 'Respawns';
  if (/^captures?$/i.test(label)) return 'Captures';
  if (/^(visited|sites visited)$/i.test(label)) return 'Sites visited';
  return label;
}

export function actionCards(actions) {
  const entries = actions.filter(([,count]) => isCount(count));
  const total = entries.reduce((sum,[,count]) => sum + count, 0);
  // Keep every recorded count, but skip duplicate empty catalogue aliases.
  const active = new Set(entries.filter(([,n]) => n > 0).map(([key]) => actionLabel(key)));
  const seen = new Set();
  const cards = [];
  for (const [key,count] of entries) {
    const label = actionLabel(key);
    if (count === 0 && (active.has(label) || seen.has(label))) continue;
    let name = label;
    // Keep distinct nonzero counters if the partner supplies both names.
    if (seen.has(name)) name = label + ' (Skirmesh)';
    for (let i = 2; seen.has(name); i++) name = label + ' (' + i + ')';
    seen.add(name);
    const bar = total > 0 && Number.isSafeInteger(total) ? count / total * 100 : null;
    cards.push({name, count, bar, share:bar === null ? null : bar.toFixed(2) + '%'});
  }
  return cards;
}

export function careerCards({titles, actions = [], gamesPlayed, stats = {}, privateTotals = false} = {}) {
  const lookup = (field, labels) => {
    if (isCount(stats?.[field])) return stats[field];
    const matches = actions.filter(([key]) => labels.includes(normalize(key)));
    // The catalog fills unused aliases with zero. Only one positive
    // counter can be selected safely. Never add two names together.
    if (!matches.length) return undefined;
    if (matches.some(([,n]) => !isCount(n))) return null;
    const positive = matches.filter(([,n]) => n > 0);
    return positive.length > 1 ? null : positive[0]?.[1] ?? 0;
  };
  const games = isCount(gamesPlayed) ? gamesPlayed : stats?.gamesPlayed;
  const captures = lookup('captures',['capture','captures']);
  const controls = lookup('controls',['control','controls']);
  const deaths = lookup('deaths',['death','deaths']);
  // Only the private export has this action catalog. Label its alternative
  // ratios literally, without treating a respawn as a verified death or
  // a capture scan as a verified control in a USAW field record.
  const fromScans = privateTotals && controls === undefined;
  const fromRespawns = privateTotals && deaths === undefined;
  const attempts = fromScans ? captures : controls;
  const completed = fromScans ? lookup('completedCaptures',['capturecomplete']) : captures;
  const losses = fromRespawns ? lookup('respawns',['respawn','respawns']) : deaths;
  const survivals = lookup('survivals',['survival','survivals']);
  const tasks = lookup('tasksCompleted',['taskcomplete','taskcompleted','taskscompleted','completedtasks']);
  const missions = lookup('missionsStarted',['startedmission','missionstarted','missionsstarted','startedmissions']);
  const survival = metric('Survivalist', 'shield', fromRespawns ? 'Survivals / respawns' : 'Survivals / deaths',
    survivals, losses, true);
  const quest = metric('Questmaster', 'tasks', 'Tasks per mission started', tasks, missions);
  // Standalone tasks can be completed without starting a mission. Show
  // the actual counts instead of dividing by zero or inventing a mission.
  if (tasks > 0 && (missions === 0 || missions === undefined)) {
    quest.subtitle = 'Tasks completed';
    quest.value = format.format(tasks);
    if (missions === 0) quest.ratio = '0 missions started';
  }
  if (survivals > 0 && (losses === 0 || losses === undefined)) {
    survival.subtitle = 'Survivals';
    survival.value = format.format(survivals);
    if (losses === 0) survival.ratio = fromRespawns ? '0 respawns' : '0 deaths';
  }
  const known = [
    metric('Assaulter', 'crosshair', fromScans ? 'Completed captures / capture scans' : 'Capture to Control',
      completed > attempts ? null : completed, attempts, true),
    survival,
    metric('Deathwish', 'skull', fromRespawns ? 'Respawns per game' : 'Deaths per game', losses, games),
    metric('Nomad', 'compass', 'Sites visited per game',
      lookup('sitesVisited',['visited','sitesvisited','sitevisited','visitsite','sitevisit','sitevisits']), games),
    quest,
  ];
  const earned = new Map();
  if (Array.isArray(titles)) {
    for (const title of titles) {
      if (typeof title !== 'string' || !title.trim()) continue;
      const key = normalize(title);
      if (earned.has(key)) continue;
      const card = known.find(item => normalize(item.name) === key);
      earned.set(key, {...(card || {icon:'star', subtitle:'', value:null, ratio:null, bar:null}),
        name:card?.name ?? title.trim(), earned:true});
    }
  }
  return [...earned.values(), ...known.filter(card => !earned.has(normalize(card.name))).map(card => ({...card, earned:false}))];
}
