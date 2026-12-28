import React from 'react';
import { act, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { HelmetProvider } from 'react-helmet-async';
import { onValue } from 'firebase/database';

import { FirebaseContext } from '../Firebase';
import { getPlayerDisplayNames } from '../constants/playerDisplayNames';
import { usePlayerPrestige } from '../constants/playerPrestige';
import PlayerHubAccount from './PlayerHubAccount';
import PlayerMissionsPage from './PlayerMissionsPage';

jest.mock('../Firebase', () => {
  const context = jest.requireActual('../Firebase/context');
  return { FirebaseContext: context.default, withFirebase: context.withFirebase };
});
jest.mock('firebase/database', () => ({ onValue: jest.fn() }));
jest.mock('../constants/playerDisplayNames', () => ({ getPlayerDisplayNames: jest.fn() }));
jest.mock('../constants/playerPrestige', () => ({
  ...jest.requireActual('../constants/playerPrestige'),
  usePlayerPrestige: jest.fn(),
}));

const firstPlayer = { uid: 'usaw-player-001', displayName: 'First account' };
const secondPlayer = { uid: 'usaw-player-002', displayName: 'Second account' };
const companionTeam = { id: '1ba1b987-74ae-4373-8b44-d484c1d10d50', name: 'Rebels', hasLogo: false };
const originalFetch = global.fetch;

const teamResponse = team => ({ ok: true, json: async () => ({ team }) });

function renderAccount(page = <PlayerHubAccount />) {
  let changeAuth;
  const auth = {
    currentUser: null,
    onAuthStateChanged: callback => {
      changeAuth = callback;
      return jest.fn();
    },
  };
  const firebase = { auth, user: uid => `users/${uid}` };
  render(
    <MemoryRouter future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
      <FirebaseContext.Provider value={firebase}>{page}</FirebaseContext.Provider>
    </MemoryRouter>
  );
  return player => {
    auth.currentUser = player;
    act(() => changeAuth(player));
  };
}

function receiveRecord(subscription, record) {
  act(() => onValue.mock.calls[subscription][1]({ val: () => record }));
}

beforeEach(() => {
  jest.clearAllMocks();
  global.fetch = jest.fn().mockResolvedValue(teamResponse(null));
  onValue.mockImplementation(() => jest.fn());
  getPlayerDisplayNames.mockResolvedValue({});
  usePlayerPrestige.mockReturnValue({ record: null });
});

afterEach(() => { global.fetch = originalFetch; });

test('the direct Missions page opens the owner’s board while battle reports remain available on demand', async () => {
  const setPlayer = renderAccount(<HelmetProvider><PlayerMissionsPage /></HelmetProvider>);
  global.fetch.mockImplementation(() => new Promise(() => {}));
  setPlayer(null);
  expect(onValue).not.toHaveBeenCalled();
  expect(global.fetch).not.toHaveBeenCalled();
  setPlayer({ ...firstPlayer, getIdToken: async () => 'token' });
  expect(global.fetch).not.toHaveBeenCalled();
  receiveRecord(0, { username: 'Player' });
  await act(async () => {});
  expect(screen.getByRole('region', { name: 'Player missions' })).toBeVisible();
  expect(screen.queryByRole('button', { name: 'View missions' })).toBeNull();
  expect(screen.getByRole('region', { name: 'Battle reports' })).toHaveAttribute('id', 'battle-reports');
  expect(global.fetch).toHaveBeenCalledTimes(1);
  expect(global.fetch).toHaveBeenCalledWith('https://app.usairsoftfield.com/api/player-missions', expect.objectContaining({
    headers: { Authorization: 'Bearer token' }, cache: 'no-store', credentials: 'omit',
  }));
  setPlayer(null);
  expect(global.fetch.mock.calls[0][1].signal.aborted).toBe(true);
  expect(screen.queryByRole('region', { name: 'Player missions' })).toBeNull();
});

test('a linked player can follow both report links directly from their missions', async () => {
  jest.useFakeTimers('modern');
  try {
    jest.setSystemTime(new Date('2026-12-14T20:00Z'));
    const date = '2026-12-14';
    const data = {
      date, weekStart: date, days: [{ date, rounds: 2, wins: 1 }],
      objectiveProgress: { status: 'linked', games: 1, daily: 1, weekly: 1 },
    };
    global.fetch.mockResolvedValueOnce({ ok: true, json: async () => data });
    const setPlayer = renderAccount(<HelmetProvider><PlayerMissionsPage /></HelmetProvider>);
    setPlayer({ ...firstPlayer, getIdToken: async () => 'token' });
    receiveRecord(0, { name: 'Player' });
    await act(async () => {});
    expect(screen.getByRole('link', { name: 'View battle reports' })).toHaveAttribute('href', '#battle-reports');
    expect(screen.getByRole('link', { name: 'My Skirmesh games' })).toHaveAttribute('href', '/account?section=skirmesh&reports=1');
    setPlayer(null);
  } finally {
    jest.useRealTimers();
  }
});

test.each([{ roles: { ADMIN: true } }, { name: 'Desk', roles: { WAIVER: true } }, null])(
  'the direct Missions page skips private reads for a nonplayer record (%o)', async record => {
    const setPlayer = renderAccount(<HelmetProvider><PlayerMissionsPage /></HelmetProvider>);
    setPlayer({ ...firstPlayer, getIdToken: async () => 'token' });
    receiveRecord(0, record);
    await act(async () => {});
    expect(screen.getByText(/Use a registered USAW player account/)).toBeVisible();
    expect(global.fetch).not.toHaveBeenCalled();
  },
);

test('shows sign-in for a signed-out viewer and live official stats for their verified account', async () => {
  getPlayerDisplayNames.mockResolvedValue({ [firstPlayer.uid]: 'Rapid Rebel' });
  const setPlayer = renderAccount();
  expect(screen.queryByRole('link', { name: 'Sign in' })).not.toBeInTheDocument();
  setPlayer(null);
  expect(screen.getByRole('link', { name: 'Sign in' })).toHaveAttribute('href', '/login');
  expect(screen.queryByRole('button', { name: 'View recap' })).not.toBeInTheDocument();
  expect(onValue).not.toHaveBeenCalled();

  setPlayer(firstPlayer);
  expect(screen.queryByRole('link', { name: 'Sign in' })).not.toBeInTheDocument();
  expect(onValue).toHaveBeenCalledWith(`users/${firstPlayer.uid}`, expect.any(Function), expect.any(Function));
  receiveRecord(0, { username: 'Old name', points: '150', wins: 3, losses: 1, team: 'Rebels' });
  expect(await screen.findByRole('heading', { name: 'Rapid Rebel' })).toBeInTheDocument();
  expect(screen.getByText('Private First Class')).toBeInTheDocument();
  expect(screen.getByText('Rebels')).toBeInTheDocument();
  expect(screen.getByText('150')).toBeInTheDocument();
  expect(screen.getByText('75%')).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'View recap' })).toBeInTheDocument();
  expect(screen.queryByRole('link', { name: 'My account' })).not.toBeInTheDocument();
  expect(global.fetch).not.toHaveBeenCalled();

  receiveRecord(0, { points: 175, wins: 4, losses: 1 });
  expect(screen.getByText('175')).toBeInTheDocument();
  expect(screen.getByText('80%')).toBeInTheDocument();
  setPlayer(null);
  expect(screen.getByRole('link', { name: 'Sign in' })).toBeInTheDocument();
  expect(screen.queryByText('Rapid Rebel')).not.toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'View recap' })).not.toBeInTheDocument();
});

test('links to the current account Companion team when the website team is empty', async () => {
  global.fetch.mockResolvedValueOnce(teamResponse(companionTeam));
  const setPlayer = renderAccount();
  setPlayer(firstPlayer);
  receiveRecord(0, { name: 'Rapid Rebel', team: '', points: 150 });

  expect(await screen.findByRole('link', { name: 'Rebels' })).toHaveAttribute(
    'href', `/teams/${companionTeam.id}?source=companion`,
  );
  expect(global.fetch).toHaveBeenCalledTimes(1);
  const [url, options] = global.fetch.mock.calls[0];
  expect(new URL(url).searchParams.get('id')).toBe(firstPlayer.uid);
  expect(options?.credentials).toBe('omit');
});

test('discards prior stats and pending names when a different account signs in', async () => {
  let resolveFirstName;
  getPlayerDisplayNames.mockImplementationOnce(() => new Promise(resolve => {
    resolveFirstName = resolve;
  }));
  let resolveFirstTeam;
  global.fetch.mockImplementationOnce(() => new Promise(resolve => { resolveFirstTeam = resolve; }));
  const setPlayer = renderAccount();
  setPlayer(firstPlayer);
  receiveRecord(0, { name: 'First record', points: 321 });
  expect(screen.getByRole('heading', { name: 'First record' })).toBeInTheDocument();
  setPlayer(secondPlayer);
  expect(onValue.mock.results[0].value).toHaveBeenCalled();
  expect(screen.queryByText('First record')).not.toBeInTheDocument();
  receiveRecord(0, { name: 'Outdated record', points: 321 });
  await act(async () => {
    resolveFirstName({ [firstPlayer.uid]: 'Outdated alias' });
    resolveFirstTeam(teamResponse(companionTeam));
  });

  receiveRecord(1, null);
  expect(screen.getByRole('heading', { name: 'Second account' })).toBeInTheDocument();
  expect(screen.getByText('Your player stats are currently unavailable.')).toBeInTheDocument();
  expect(screen.queryByText('Outdated record')).not.toBeInTheDocument();
  expect(screen.queryByText('Outdated alias')).not.toBeInTheDocument();
  expect(screen.queryByRole('link', { name: 'Rebels' })).not.toBeInTheDocument();
  expect(screen.queryByText('321')).not.toBeInTheDocument();
  expect(screen.queryByRole('link', { name: 'Sign in' })).not.toBeInTheDocument();
});

test('shows the current profile rank and Prestige count beside lifetime points', async () => {
  usePlayerPrestige.mockReturnValue({ record: { prestigeCount: 3, cycleStartPoints: 16100 } });
  getPlayerDisplayNames.mockResolvedValue({ [firstPlayer.uid]: 'Field Veteran' });
  const setPlayer = renderAccount();
  setPlayer(firstPlayer);
  receiveRecord(0, { name: 'Original name', points: 16225, wins: 12, losses: 8 });
  expect(await screen.findByRole('heading', { name: 'Field Veteran' })).toBeInTheDocument();
  expect(screen.getByText('General Of The Army')).toBeInTheDocument();
  expect(screen.getByText('III', { selector: '.ph-player-emblem .usaw-prestige-emblem > span' })).toBeInTheDocument();
  expect(screen.getByText('Prestige 3')).toBeInTheDocument();
  expect(screen.getByText('16,225')).toBeInTheDocument();
});

test.each([
  ['saved', 'Callsign saved', 'View my Skirmesh stats'],
  ['review', 'Check your callsign', 'Review callsign'],
  ['unlinked', 'No callsign saved', 'Set up Skirmesh'],
  ['unexpected', 'Status unavailable', 'Set up Skirmesh'],
])('shows the player’s %s preference without loading a callsign or private results', async (status, text, action) => {
  global.fetch.mockResolvedValue({ ok: true, json: async () => ({ status, callSign: 'Private Name', revision: 'never display' }) });
  const setPlayer = renderAccount();
  setPlayer({ ...firstPlayer, getIdToken: async () => 'fixture' });
  receiveRecord(0, { name: 'Account', team: 'Rebels' });
  expect(await screen.findByText(new RegExp(text))).toBeVisible();
  expect(screen.getByRole('link', { name: action })).toHaveAttribute('href', '/account?section=skirmesh');
  receiveRecord(0, { name: 'Account', team: 'Rebels', points: 3 });
  expect(screen.queryByText(/Private Name|never display/)).toBeNull();
  expect(global.fetch.mock.calls.map(([url]) => url).sort()).toEqual([
    'https://app.usairsoftfield.com/api/my-game-day',
    'https://app.usairsoftfield.com/api/skirmesh/link?summary=1',
  ]);
  expect(global.fetch).toHaveBeenCalledWith('https://app.usairsoftfield.com/api/skirmesh/link?summary=1',
    expect.objectContaining({ headers: expect.objectContaining({ Authorization: 'Bearer fixture' }), cache: 'no-store', credentials: 'omit' }));
  setPlayer(null);
  expect(screen.queryByText(new RegExp(text))).toBeNull();
});

test('drops a late saved status on an account change and skips waiver accounts', async () => {
  const replies = [];
  global.fetch.mockImplementation(() => new Promise(resolve => { replies.push(resolve); }));
  const setPlayer = renderAccount();
  setPlayer({ ...firstPlayer, getIdToken: async () => 'fixture' });
  receiveRecord(0, { name: 'Player', team: 'Rebels' });
  await act(async () => {});
  setPlayer({ ...secondPlayer, getIdToken: async () => 'other' });
  receiveRecord(1, { name: 'Other', team: 'Rebels', roles: { WAIVER: true } });
  expect(global.fetch).toHaveBeenCalledTimes(2);
  expect(global.fetch.mock.calls.every(([, options]) => options.signal.aborted)).toBe(true);
  await act(async () => { replies.forEach(resolve => resolve({ ok: true, json: async () => ({ status: 'saved' }) })); });
  expect(screen.queryByText(/Skirmesh|Callsign saved|My Game Day/)).toBeNull();
});

test('staff without a player profile get guidance without loading private game day data', async () => {
  const setPlayer = renderAccount();
  setPlayer({ ...firstPlayer, displayName: 'Staff desk', getIdToken: async () => 'demo' });
  receiveRecord(0, { roles: { ADMIN: true }, username: '   ', name: '', team: 'Rebels', points: 37 });
  await act(async () => {});
  expect(screen.getByText(/Use a USAW player account with a name/)).toBeVisible();
  expect(screen.getByRole('link', { name: 'Field map' })).toHaveAttribute('href', '/map');
  expect(screen.queryByText(/Refresh|Status unavailable|Set up Skirmesh/)).toBeNull();
  expect(screen.getByText('37')).toBeVisible();
  expect(global.fetch).not.toHaveBeenCalled();

  // A staff member who also plays keeps full access to their own dashboard.
  receiveRecord(0, { roles: { ADMIN: true }, username: 'demo-player' });
  expect(await screen.findByRole('button', { name: 'Refresh my game day' })).toBeVisible();
  expect(global.fetch).toHaveBeenCalledWith('https://app.usairsoftfield.com/api/my-game-day', expect.any(Object));
});

test('account shows two result metrics and handles no games or no losses without a staff tag', async () => {
  const setPlayer = renderAccount();
  setPlayer(firstPlayer);
  const figure = label => screen.getByText(label).nextElementSibling.textContent;
  for (const [wins, losses, rate, ratio] of [[0, 0, '—', '—'], [5, 0, '100%', 'Unbeaten'],
    [0, 5, '0%', '0.00'], [2, 1, '66.7%', '2.00'], [5, 3, '62.5%', '1.67']]) {
    receiveRecord(0, { username: 'Tester', wins, losses, objectivePlayer: true });
    await screen.findByText('Win rate');
    expect(figure('Win rate')).toBe(rate);
    expect(figure('W/L ratio')).toBe(ratio);
    expect(screen.queryByText('Objective Player')).toBeNull();
  }
});
