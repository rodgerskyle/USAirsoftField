// Keep this display-only calculation identical on both USAW clients.
// These three examples describe ratios on the Skirmesh profile. They are not
// unlock rules. Only a title explicitly supplied by Skirmesh can be earned.
const format = new Intl.NumberFormat('en-US');
const normalize = value => value.trim().toLowerCase().replace(/[\s_-]+/g, '');
const isCount = count => Number.isSafeInteger(count) && count >= 0;
const ratioCards = [
  {name:'Assaulter', subtitle:'Capture to Control', icon:'crosshair'},
  {name:'Deathwish', subtitle:'Deaths per game', icon:'skull'},
  {name:'Nomad', subtitle:'Sites visited per game', icon:'compass'},
];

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
    if (!matches.length || matches.some(([,n]) => !isCount(n))) return null;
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
  const fromScans = privateTotals && controls == null;
  const fromRespawns = privateTotals && deaths == null;
  const pairs = [
    fromScans ? [lookup('completedCaptures',['capturecomplete']), captures, 'Completed captures / capture scans'] : [captures, controls],
    fromRespawns ? [lookup('respawns',['respawn','respawns']), games, 'Respawns per game'] : [deaths, games],
    [lookup('sitesVisited',['visited','sitesvisited','sitevisited','visitsite','sitevisit','sitevisits']), games],
  ];
  const known = ratioCards.map((card, index) => {
    const [count, denominator, subtitle] = pairs[index];
    const percent = index === 0;
    if (!isCount(count) || !isCount(denominator) || denominator === 0 || (percent && count > denominator)) {
      return {...card, value:null, ratio:null, bar:null};
    }
    const fraction = count / denominator;
    return {...card, ...(subtitle && {subtitle}),
      value:percent ? (100 * fraction).toFixed(1) + '%' : fraction.toFixed(1),
      ratio:format.format(count) + ' / ' + format.format(denominator),
      // A per-game value may exceed one. The bar fills at one per game.
      bar:Math.min(100, fraction * 100),
    };
  });
  const earned = new Map();
  if (Array.isArray(titles)) {
    for (const title of titles) {
      if (typeof title !== 'string' || !title.trim()) continue;
      const key = normalize(title);
      const card = known.find(item => normalize(item.name) === key);
      earned.set(key, {...(card || {icon:'star', subtitle:'', value:null, ratio:null, bar:null}),
        name:title.trim(), earned:true});
    }
  }
  return [...earned.values(), ...known.filter(card => !earned.has(normalize(card.name))).map(card => ({...card, earned:false}))];
}
