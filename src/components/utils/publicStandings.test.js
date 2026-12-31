import { publicProfile, publicStandings, publicFieldTeams, publicFieldRoster, publicPlayerTeams } from './publicStandings';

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
  expect(player.publicAlias).toBe('Falcon');
  expect(player.points).toBe(10);
  for (const field of ['email', 'username', 'dob', 'renewal', 'freegames', 'roles', 'profilepic', 'team']) {
    expect(player).not.toHaveProperty(field);
  }
  expect(fetch).toHaveBeenCalledWith(expect.stringContaining('q=example-member-id'), expect.objectContaining({ credentials: 'omit', cache: 'no-store' }));
  expect(await publicProfile('nomatch-1234')).toBeNull();
});

test.each([null, undefined, '  ', 'hidden@example.org'])('a visible registered name is never a chosen alias when displayName is %p', async displayName => {
  global.fetch = jest.fn(async () => response([{ id: uid, name: 'Registered Name', displayName }]));
  const player = await publicProfile(uid);
  expect(player.name).toBe('Registered Name');
  expect(player).not.toHaveProperty('publicAlias');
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

test('a roster accepts only the requested team, public aliases and an eligible captain', async () => {
  const roster = (id, members) => ({ ok: true, json: async () => ({ team: { id, members, captainId: 'unknown-captain' } }) });
  const member = { id: uid, name: 'Falcon' };
  const raw = ['Registered Name', uid];
  global.fetch = jest.fn().mockResolvedValueOnce(roster('other', [member]))
    .mockResolvedValueOnce(roster('rebels', [raw]))
    .mockResolvedValueOnce(roster('rebels', [member, raw, member, { id: 'unknown-captain', name: 'hidden@example.org' },
      { id: 'invalid/id', name: 'Private' }, { id: 'removed-member', name: 'Private', roles: {} }]));
  expect(await publicFieldRoster('invalid/path')).toBeNull();
  expect(global.fetch).not.toHaveBeenCalled();
  expect(await publicFieldRoster('rebels')).toBeNull();
  expect(await publicFieldRoster('rebels')).toBeNull();
  expect(await publicFieldRoster('rebels')).toEqual({ members: [member], captainId: null });
});

test('team links work with old and new public profile responses and strip extra fields', async () => {
  const team = { id: '1ba1b987-74ae-4373-8b44-d484c1d10d50', name: 'Rebels', hasLogo: true, members: ['Private'] };
  const affiliation = { id: team.id, name: team.name, source: 'companion' };
  const result = data => ({ ok: true, json: async () => data });
  global.fetch = jest.fn().mockResolvedValueOnce(result({ team }))
    .mockResolvedValueOnce(result({ team: null }))
    .mockResolvedValueOnce(result({ team, fieldTeam: { id: 'field', name: 'Field', leader: 'Private' } }))
    .mockResolvedValueOnce(result({ team: { ...team, name: 'hidden@example.org' }, fieldTeam: { id: 'bad/path', name: 'Private' } }));
  expect(await publicPlayerTeams('bad/path')).toEqual([]);
  expect(global.fetch).not.toHaveBeenCalled();
  expect(await publicPlayerTeams(uid)).toEqual([affiliation]);
  expect(await publicPlayerTeams(uid)).toEqual([]);
  expect(await publicPlayerTeams(uid)).toEqual([{ id: 'field', name: 'Field', source: 'field' }, affiliation]);
  expect(await publicPlayerTeams(uid)).toEqual([]);
});
