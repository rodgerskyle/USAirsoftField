import { publicProfile, publicStandings, publicFieldTeams } from './publicStandings';

const original = global.fetch;
const uid = 'example-member-id';
const response = players => ({ ok: true, json: async () => ({ players, totalPages: 2, totalPlayers: 32, rankedPlayers: 101, page: 1 }) });
afterEach(() => { global.fetch = original; });

test('only specified fields of the exact public player are used', async () => {
  global.fetch = jest.fn(async () => response([{ id: 'other-member', name: 'Other' },
    { id: uid, name: 'Registered Name', displayName: 'Falcon', email: 'hidden@example.org', dob: '1999-01-01',
      username: 'realname', renewal: 'private', freegames: 5, roles: { ADMIN: true }, profilepic: true, team: 'private', points: 10 }]));
  const player = await publicProfile(uid);
  expect(player.name).toBe('Falcon');
  expect(player.points).toBe(10);
  for (const field of ['email', 'username', 'dob', 'renewal', 'freegames', 'roles', 'profilepic', 'team']) {
    expect(player).not.toHaveProperty(field);
  }
  expect(fetch).toHaveBeenCalledWith(expect.stringContaining('q=example-member-id'), expect.objectContaining({ credentials: 'omit', cache: 'no-store' }));
  expect(await publicProfile('nomatch-1234')).toBeNull();
});

test('unavailable, missing, or malformed public data never falls back to a raw account', async () => {
  global.fetch = jest.fn(async () => ({ ok: false, status: 503 }));
  expect(await publicProfile('bad/id')).toBeNull();
  expect(fetch).not.toHaveBeenCalled();
  await expect(publicProfile(uid)).rejects.toThrow(/unavailable/);
  expect(fetch).toHaveBeenCalledTimes(1);
  global.fetch.mockResolvedValue({ ok: true, json: async () => ({}) });
  await expect(publicStandings()).rejects.toThrow(/Invalid/);
});

test('monthly pagination and encoded search go only to the public standings endpoint', async () => {
  global.fetch = jest.fn(async () => response([{id: uid, name: 'name@example.org'}]));
  const board = await publicStandings({ month: '2026-08', page: 2, query: 'alpha & beta' });
  expect(fetch.mock.calls[0][0]).toBe('https://app.usairsoftfield.com/api/leaderboard?view=monthly&page=2&month=2026-08&q=alpha+%26+beta');
  expect(board.players[0].name).toBe('USAW player');
});

test('legacy teams use paged summaries without captains, rosters or join requests', async () => {
  const result = page => ({ ok: true, json: async () => ({ page, totalPages: 2, teams: [
    { id: 'private', source: 'companion' },
    { id: 'team' + page, name: 'Team ' + page, source: 'field', rank: page, points: 14, members: ['hidden'], leader: 'sample', requests: ['sample'] },
  ] }) });
  global.fetch = jest.fn().mockResolvedValueOnce(result(1)).mockResolvedValueOnce(result(2));
  expect(await publicFieldTeams()).toEqual([1, 2].map(page => ({
    id: 'team' + page, name: 'Team ' + page, source: 'field', rank: page, points: 14,
  })));
  global.fetch.mockResolvedValueOnce(result(1));
  expect((await publicFieldTeams(undefined, 'team1')).name).toEqual('Team 1');
  global.fetch.mockResolvedValueOnce({ ok: true, json: async () => ({ teams: [], page: 1, totalPages: 1, unavailableSources: ['field'] }) });
  await expect(publicFieldTeams()).rejects.toThrow(/unavailable/);
});
