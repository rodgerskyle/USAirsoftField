const endpoint = 'https://app.usairsoftfield.com/api/leaderboard';
const validId = value => typeof value === 'string' && /^[A-Za-z0-9_-]{10,128}$/.test(value);
const text = value => typeof value === 'string' && !value.includes('@') ? value.trim() : '';

// Never forward credentials, expose an entire account record or retry against
// the Firebase users tree. Select only fields needed on public pages.
export async function publicStandings({ month, page = 1, query = '', signal } = {}) {
  const params = new URLSearchParams({ view: month ? 'monthly' : 'all', page: String(page) });
  if (month) params.set('month', month);
  if (query) params.set('q', query);
  const response = await fetch(endpoint + '?' + params, {
    headers: { Accept: 'application/json' }, credentials: 'omit', cache: 'no-store', signal,
  });
  if (!response.ok) throw new Error('Standings unavailable.');
  const data = await response.json();
  if (!Array.isArray(data.players) || !Number.isInteger(data.totalPlayers) || !Number.isInteger(data.totalPages)
    || !Number.isInteger(data.page) || !Number.isInteger(data.rankedPlayers)) throw new Error('Invalid standings.');
  return {
    page: data.page, pages: data.totalPages, total: data.totalPlayers, ranked: data.rankedPlayers,
    players: data.players.filter(row => validId(row?.id)).map(row => ({
      uid: row.id, name: text(row.displayName) || text(row.name) || 'USAW player',
      position: row.rank, careerPoints: row.careerPoints, points: row.points,
      wins: row.wins, losses: row.losses, prestigeCount: row.prestigeCount, featuredBadgeId: row.featuredBadgeId,
    })),
  };
}

export async function publicProfile(id, signal, month) {
  if (!validId(id)) return null;
  const result = await publicStandings({ query: id, signal, month });
  return result.players.find(player => player.uid === id) || null;
}

// The team directory API mixes legacy field and member-only Companion teams.
// Keep only field summaries here. Companion membership tools have their own API.
export async function publicFieldTeams(signal, teamId) {
  const teams = new Map();
  let pages = 1;
  for (let page = 1; page <= pages; page++) {
    const response = await fetch('https://app.usairsoftfield.com/api/team-leaderboard?division=casual&page=' + page, {
      headers: { Accept: 'application/json' }, credentials: 'omit', cache: 'no-store', redirect: 'error', signal,
    });
    if (!response.ok) throw new Error('Team directory unavailable.');
    const data = await response.json();
    if (data.unavailableSources?.includes('field') || !Array.isArray(data.teams)
      || data.page !== page || !Number.isInteger(data.totalPages) || data.totalPages < 1) {
      throw new Error('Field team directory unavailable.');
    }
    if (page === 1) pages = data.totalPages;
    for (const row of data.teams) {
      if (row?.source !== 'field' || typeof row.id !== 'string' || !row.id || /[.#$[\]/]/.test(row.id)) continue;
      const summary = { id: row.id, name: text(row.name) || 'Field team', source: 'field', points: row.points, rank: row.rank };
      if (teamId && teamId === row.id.toLowerCase()) return summary;
      teams.set(row.id, summary);
    }
  }
  return teamId ? null : [...teams.values()];
}
