import React from 'react';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { HelmetProvider } from 'react-helmet-async';
import { MemoryRouter, Route, Routes } from 'react-router-dom';

import { FirebaseContext } from '../Firebase';
import { AuthUserContext } from '../session';
import AdminFieldTools from './AdminFieldTools';
import AdminLayout from '../constants/admindrawer';
import { mountOperationSeries } from './operation-series';
import { defaultObjectives, layoutModes, objectivePoints, validObjectives } from './skirmesh-layouts';

jest.mock('../Firebase', () => {
  const context = jest.requireActual('../Firebase/context');
  return { FirebaseContext: context.default, withFirebase: context.withFirebase };
});
jest.mock('./AdminFieldCheckIn', () => ({ request }) => (
  <button type="button" onClick={() => void request('/api/game-day-check-in').catch(() => {})}>Load test roster</button>
));
jest.mock('./AdminFieldMembership', () => ({ request }) => (
  <button type="button" onClick={() => void request('/api/member-card/verify?staff=1', {
    method: 'POST', body: { playerId: 'fixture-player' },
  }).catch(() => {})}>
    Verify test membership
  </button>
));
jest.mock('./AdminFieldReports', () => () => null);
jest.mock('./operation-series', () => ({ mountOperationSeries: jest.fn() }));

const admin = { uid: 'field-admin', roles: { ADMIN: true } };
const sessionEndpoint = 'https://app.usairsoftfield.com/api/staff-session';
const staffBoard = 'https://app.usairsoftfield.com/api/live-games?staff=1';
const modeCatalog = 'https://app.usairsoftfield.com/api/live-games?catalog=1';
const expiry = () => new Date(Date.now() + 60 * 60_000).toISOString();
const reply = (data, status = 200) => ({ ok: status < 400, status, json: async () => data });
const boardReply = () => reply({ serverNow: new Date().toISOString(), games: [], isStaff: true, poll: null });
const catalogReply = () => reply({ minOptions: 2, maxOptions: 7, sections: [{ name: 'Field games', modes: [] }] });
const fetchBeforeTest = global.fetch;

function openCheckIn(user, { verify = true, path = '/admin/field/check-in', reauthenticate } = {}) {
  let confirmRole;
  const firebase = {
    auth: { currentUser: user && { uid: user.uid, email: user.email, getIdToken: async () => 'firebase-field-id-token' } },
    doReauthenticate: reauthenticate,
    onAuthUserListener: success => {
      confirmRole = success;
      return () => {};
    },
  };
  render(
    <MemoryRouter initialEntries={[path]} future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
      <FirebaseContext.Provider value={firebase}>
        <AuthUserContext.Provider value={user}>
          <HelmetProvider>
            <Routes>
              <Route path="/admin" element={<AdminLayout />}>
                <Route index element={<h1>Staff overview</h1>} />
                <Route path="field/:tool" element={<AdminFieldTools />} />
              </Route>
              <Route path="/login" element={<h1>Sign in</h1>} />
            </Routes>
          </HelmetProvider>
        </AuthUserContext.Provider>
      </FirebaseContext.Provider>
    </MemoryRouter>,
  );
  const authorize = () => act(() => confirmRole(user));
  if (verify) authorize();
  return authorize;
}

beforeEach(() => {
  global.fetch = jest.fn();
  mountOperationSeries.mockReset();
});

afterEach(() => {
  global.fetch = fetchBeforeTest;
});

test('keeps a direct field tool URL behind the verified website administrator guard', () => {
  openCheckIn({ uid: 'member', roles: {} });
  expect(screen.getByRole('heading', { name: 'Sign in' })).toBeInTheDocument();
  expect(screen.queryByRole('heading', { name: 'Player Check-In' })).not.toBeInTheDocument();
  expect(fetch).not.toHaveBeenCalled();
});

test('opens the team score desk after verifying the field session without submitting any scores', async () => {
  fetch.mockResolvedValueOnce(reply({ available: true, accountStatus: 'staff', isStaff: false }))
    .mockResolvedValueOnce(reply({ isStaff: true, expiresAt: expiry() }))
    .mockResolvedValueOnce(reply({ recentGames: [], game: null }));
  openCheckIn({ ...admin, email: 'field@example.com' }, { path: '/admin/field/team-results' });
  const unlock = await screen.findByRole('button', { name: 'Use my admin account' });
  expect(fetch).toHaveBeenCalledTimes(1);
  fireEvent.click(unlock);
  expect(await screen.findByRole('heading', { name: 'Team round results' })).toBeVisible();
  await waitFor(() => expect(fetch).toHaveBeenCalledTimes(3));
  const [url, options] = fetch.mock.calls[2];
  expect(url).toBe('https://app.usairsoftfield.com/api/round-roster');
  expect(JSON.parse(options.body)).toMatchObject({ action: 'lineup' });
});

test.each(['desk-one', 'desk-two'])('unlocks an independently authorized admin %s with their own recent sign-in', async uid => {
  fetch.mockResolvedValueOnce(reply({ available: true, accountStatus: 'staff', isStaff: false }))
    .mockResolvedValueOnce(reply({ isStaff: true, expiresAt: expiry() }));
  openCheckIn({ uid, email: uid + '@example.com', roles: { ADMIN: 'ADMIN' } });
  fireEvent.click(await screen.findByRole('button', { name: 'Use my admin account' }));
  expect(await screen.findByText('Load test roster')).toBeVisible();
  expect(fetch).toHaveBeenLastCalledWith(sessionEndpoint, expect.objectContaining({
    method: 'POST', credentials: 'include', body: JSON.stringify({ action: 'unlock-account' }),
  }));
});

test('re-verifies a stale admin sign-in with Firebase before retrying the field session exchange', async () => {
  fetch.mockResolvedValueOnce(reply({ available: true, accountStatus: 'staff', isStaff: false }))
    .mockResolvedValueOnce(reply({ code: 'recent_login_required', error: 'Verify your account.' }, 401))
    .mockResolvedValueOnce(reply({ isStaff: true, expiresAt: expiry() }));
  const reauthenticate = jest.fn().mockResolvedValue({});
  openCheckIn({ ...admin, email: 'field@example.com' }, { reauthenticate });
  fireEvent.click(await screen.findByRole('button', { name: 'Use my admin account' }));
  fireEvent.change(await screen.findByLabelText('Account password'), { target: { value: 'fixture' } });
  fireEvent.click(screen.getByRole('button', { name: 'Verify account password' }));
  expect(await screen.findByText('Load test roster')).toBeVisible();
  expect(reauthenticate).toHaveBeenCalledWith('field@example.com', 'fixture');
  expect(fetch.mock.calls.slice(1).map(([, options]) => JSON.parse(options.body))).toEqual([{ action: 'unlock-account' }, { action: 'unlock-account' }]);
});

test('unlocks once, switches between in-site tools, and revokes the shared cookie session', async () => {
  fetch
    .mockResolvedValueOnce(reply({ available: true, accountStatus: 'staff', isStaff: false }))
    .mockResolvedValueOnce(reply({ isStaff: true, expiresAt: expiry() }))
    .mockImplementation(async (url, { method }) => {
      if (url === staffBoard) return boardReply();
      if (url === modeCatalog) return catalogReply();
      if (url === sessionEndpoint && method === 'DELETE') return reply({ isStaff: false });
      throw new Error('Unexpected call ' + url);
    });
  const verify = openCheckIn(admin, { verify: false });
  expect(fetch).not.toHaveBeenCalled();
  verify();
  await screen.findByRole('heading', { name: 'Unlock field tools' });
  expect(screen.queryByText('Load test roster')).not.toBeInTheDocument();
  fireEvent.change(screen.getByLabelText('Staff unlock email'), { target: { value: 'staff@example.com' } });
  fireEvent.change(screen.getByLabelText('Staff unlock password'), { target: { value: 'test-credential' } });
  fireEvent.click(screen.getByRole('button', { name: 'Unlock field tools' }));
  await screen.findByRole('button', { name: 'Load test roster' });
  expect(fetch).toHaveBeenNthCalledWith(2, sessionEndpoint, expect.objectContaining({
    method: 'POST',
    credentials: 'include',
    headers: {
      Accept: 'application/json', Authorization: 'Bearer firebase-field-id-token', 'Content-Type': 'application/json',
    },
    body: JSON.stringify({ email: 'staff@example.com', password: 'test-credential' }),
  }));

  fireEvent.click(screen.getByRole('link', { name: 'Round Controls' }));
  expect(await screen.findByRole('heading', { name: 'Current and scheduled rounds' })).toBeInTheDocument();
  expect(fetch).toHaveBeenCalledWith(staffBoard, expect.objectContaining({
    credentials: 'include', headers: { Accept: 'application/json', Authorization: 'Bearer firebase-field-id-token' },
  }));

  fireEvent.click(screen.getByRole('button', { name: 'Lock field tools' }));
  await screen.findByRole('heading', { name: 'Unlock field tools' });
  expect(screen.queryByRole('heading', { name: 'Current and scheduled rounds' })).not.toBeInTheDocument();
  expect(fetch).toHaveBeenLastCalledWith(sessionEndpoint, expect.objectContaining({
    method: 'DELETE', credentials: 'include',
  }));
});

test('returns to the unlock form for an expired desk session and reopens Round Controls after unlock', async () => {
  let valid = false;
  fetch.mockImplementation(async (url, { method }) => {
    if (url === sessionEndpoint) {
      if (method === 'POST') valid = true;
      return reply({ accountStatus: 'staff', isStaff: true, expiresAt: expiry() });
    }
    if (url === modeCatalog) return catalogReply();
    if (url === staffBoard) return valid ? boardReply() : reply({ error: 'Unlock staff tools.', code: 'staff_session_required' }, 401);
    throw new Error('Unexpected call ' + url);
  });
  openCheckIn({ ...admin, email: 'test@example.com' }, { path: '/admin/field/rounds' });
  await screen.findByRole('heading', { name: 'Unlock field tools' });
  fireEvent.click(screen.getByRole('button', { name: 'Use my admin account' }));
  expect(await screen.findByRole('heading', { name: 'Current and scheduled rounds' })).toBeVisible();
});

test.each([[403, 'staff_role_required'], [401, 'staff_account_required']])(
  'routes a %s account rejection to USAW sign-in instead of offering a desk unlock', async (status, code) => {
    fetch.mockImplementation(async url => {
      if (url === sessionEndpoint) return reply({ accountStatus: 'staff', isStaff: true, expiresAt: expiry() });
      if (url === modeCatalog) return catalogReply();
      if (url === staffBoard) return reply({ error: 'An authorized account is required.', code }, status);
      throw new Error('Unexpected call ' + url);
    });
    openCheckIn(admin, { path: '/admin/field/rounds' });
    await screen.findByRole('heading', { name: 'Sign in with your authorized USAW staff account' });
    expect(screen.getByRole('link', { name: 'Sign in to USAW' })).toHaveAttribute('href', '/login');
    expect(screen.queryByRole('heading', { name: 'Unlock field tools' })).toBeNull();
  },
);

test('an obsolete staff board request cannot lock a newer verified board', async () => {
  let finishOld;
  fetch.mockImplementation(async url => {
    if (url === sessionEndpoint) return reply({ accountStatus: 'staff', isStaff: true, expiresAt: expiry() });
    if (url === modeCatalog) return catalogReply();
    if (url === staffBoard && !finishOld) return new Promise(resolve => { finishOld = resolve; });
    if (url === staffBoard) return boardReply();
    throw new Error('Unexpected call ' + url);
  });
  openCheckIn(admin, { path: '/admin/field/rounds' });
  await waitFor(() => expect(finishOld).toBeDefined());
  fireEvent.click(screen.getByRole('button', { name: 'Refresh board' }));
  await screen.findByRole('heading', { name: 'Current and scheduled rounds' });
  await act(async () => finishOld(reply({ error: 'Staff session expired' }, 401)));
  expect(screen.getByRole('heading', { name: 'Current and scheduled rounds' })).toBeVisible();
  expect(screen.queryByRole('heading', { name: 'Unlock field tools' })).toBeNull();
});

test('removes the private tool when a protected request reports lost staff access', async () => {
  fetch
    .mockResolvedValueOnce(reply({ available: true, accountStatus: 'staff', isStaff: true, expiresAt: expiry() }))
    .mockResolvedValueOnce(reply({ error: 'Staff session expired', staffRequired: true }, 403));
  openCheckIn(admin);
  fireEvent.click(await screen.findByRole('button', { name: 'Load test roster' }));
  await waitFor(() => expect(screen.queryByText('Load test roster')).not.toBeInTheDocument());
  expect(screen.getByRole('heading', { name: 'Unlock field tools' })).toBeInTheDocument();
  expect(screen.getByRole('alert')).toHaveTextContent('USAW staff access must be verified again.');
});

test('sends the active session cookie with website membership verification', async () => {
  fetch
    .mockResolvedValueOnce(reply({ available: true, accountStatus: 'staff', isStaff: true, expiresAt: expiry() }))
    .mockResolvedValueOnce(reply({ status: 'active' }));
  openCheckIn(admin, { path: '/admin/field/membership' });
  fireEvent.click(await screen.findByRole('button', { name: 'Verify test membership' }));
  await waitFor(() => expect(fetch).toHaveBeenNthCalledWith(2,
    'https://app.usairsoftfield.com/api/member-card/verify?staff=1',
    expect.objectContaining({ method: 'POST', credentials: 'include' }),
  ));
});

test('keeps direct monitor access behind the administrator guard', () => {
  openCheckIn({ uid: 'member', roles: {} }, { path: '/admin/field/live-map' });
  expect(screen.getByRole('heading', { name: 'Sign in' })).toBeInTheDocument();
  expect(screen.queryByRole('link', { name: /Open private monitor/ })).toBeNull();
  expect(fetch).not.toHaveBeenCalled();
});

test('only offers the independent private monitor after staff unlock', async () => {
  fetch.mockResolvedValueOnce(reply({ available: true, accountStatus: 'staff', isStaff: false }))
    .mockResolvedValueOnce(reply({ isStaff: true, expiresAt: expiry() }));
  openCheckIn({ ...admin, email: 'field@example.com' }, { path: '/admin/field/live-map' });
  const unlock = await screen.findByRole('button', { name: 'Use my admin account' });
  expect(screen.queryByRole('link', { name: /Open private monitor/ })).toBeNull();
  fireEvent.click(unlock);
  const monitor = await screen.findByRole('link', { name: /Open private monitor/ });
  expect(monitor).toHaveAttribute('href', 'https://app.usairsoftfield.com/#staff/live-map');
  expect(monitor).toHaveAttribute('target', '_blank');
  expect(monitor).toHaveAttribute('rel', 'noopener noreferrer');
  expect(screen.getByRole('link', { name: /simulated players/ }))
    .toHaveAttribute('href', 'https://app.usairsoftfield.com/#live-map-demo');
  expect(fetch.mock.calls.map(([url]) => url)).toEqual([sessionEndpoint, sessionEndpoint]);
});

test('opens history after staff unlock, switches views and unmounts the event desk on lock', async () => {
  const cleanup = jest.fn();
  const operationEndpoint = 'https://app.usairsoftfield.com/api/operation-series';
  mountOperationSeries.mockReturnValue(cleanup);
  fetch.mockResolvedValueOnce(reply({ available: true, accountStatus: 'staff', isStaff: false }))
    .mockResolvedValueOnce(reply({ isStaff: true, expiresAt: expiry() }))
    .mockResolvedValueOnce(reply({ events: [] }))
    .mockResolvedValueOnce(reply({ error: 'Unlock staff access.' }, 401));
  openCheckIn({ ...admin, email: 'field@example.com' }, { path: '/admin/field/operations?view=history' });
  const unlock = await screen.findByRole('button', { name: 'Use my admin account' });
  expect(mountOperationSeries).not.toHaveBeenCalled();
  fireEvent.click(unlock);
  await waitFor(() => expect(mountOperationSeries).toHaveBeenCalledTimes(1));
  expect(screen.getByRole('heading', { name: 'USAW Operation Series' })).toBeVisible();
  const history = mountOperationSeries.mock.calls[0][1];
  expect(history.view).toBe('history');
  expect(history.links).not.toHaveProperty('rounds');
  expect(history.links).toMatchObject({
    briefing: '/admin/field/mission-tools',
    hivefall: 'https://app.usairsoftfield.com/#staff-operation-series/hivefall',
    tv: '/barracks-tv', hivefallTV: '/barracks-tv?event=hivefall',
  });
  const { signal } = new AbortController();
  await expect(history.request(null, signal)).resolves.toEqual({ events: [] });
  expect(fetch).toHaveBeenLastCalledWith(operationEndpoint, expect.objectContaining({
    method: 'GET', credentials: 'include', cache: 'no-store', body: undefined, signal,
    headers: expect.objectContaining({ Authorization: 'Bearer firebase-field-id-token' }),
  }));
  fireEvent.click(screen.getByRole('button', { name: 'All tools' }));
  expect(screen.getByRole('link', { name: 'Series history' })).toHaveAttribute('aria-current', 'page');
  fireEvent.click(screen.getByRole('link', { name: 'Event desk' }));
  expect(cleanup).toHaveBeenCalledTimes(1);
  const events = mountOperationSeries.mock.calls[1][1];
  expect(events.view).toBe('events');
  const body = { action: 'create', name: 'Sample event' };
  await act(async () => {
    await expect(events.request(body, signal)).rejects.toMatchObject({ status: 401 });
  });
  expect(fetch).toHaveBeenLastCalledWith(operationEndpoint, expect.objectContaining({
    method: 'POST', credentials: 'include', body: JSON.stringify(body), signal,
  }));
  expect(cleanup).toHaveBeenCalledTimes(2);
  expect(screen.getByRole('heading', { name: 'Unlock field tools' })).toBeVisible();
});

test('the live event desk changes phases without fetching or updating the game day board', async () => {
  mountOperationSeries.mockImplementation(jest.requireActual('./operation-series').mountOperationSeries);
  const endpoint = 'https://app.usairsoftfield.com/api/operation-series';
  const serverNow = new Date().toISOString();
  const round = { title: 'Opening sector', minutes: 25, points: 1, briefing: 'Referee notes' };
  const live = { id: 'event-1', date: '2027-01-16', title: 'Winter operation', status: 'live', revision: 3, rounds: [round] };
  const briefing = { ...live, revision: 4, rounds: [{ ...round, briefingActive: true }] };
  fetch.mockResolvedValueOnce(reply({ isStaff: true, expiresAt: expiry() }))
    .mockResolvedValueOnce(reply({ serverNow, events: [live] }))
    .mockResolvedValueOnce(reply({ serverNow, changedId: live.id, events: [briefing] }));
  openCheckIn(admin, { path: '/admin/field/operations' });
  fireEvent.click(await screen.findByRole('button', { name: 'Open event round controls' }));
  expect(screen.getByRole('button', { name: 'Start 5-minute break' })).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: 'Start briefing' }));
  await screen.findByText('Briefing', { selector: '[data-ops-state]' });
  expect(screen.getByRole('timer')).toHaveTextContent('25:00');
  expect(mountOperationSeries).toHaveBeenCalledTimes(1);
  expect(fetch.mock.calls.map(([url]) => url)).toEqual([sessionEndpoint, endpoint, endpoint]);
  expect(JSON.parse(fetch.mock.calls[2][1].body)).toEqual({ id: live.id, revision: 3, action: 'briefing', index: 0 });
});

test.each([true, false])('the public winner banner choice is saved with the event result, publish=%s', async publish => {
  mountOperationSeries.mockImplementation(jest.requireActual('./operation-series').mountOperationSeries);
  const serverNow = new Date().toISOString();
  const round = { title: 'Finale', minutes: 25, points: 1, result: 'solid', briefing: '' };
  const live = { id: 'event-1', date: '2027-01-16', title: 'Operation Cold Start', status: 'live', revision: 3, rounds: [round] };
  const finished = { ...live, revision: 4, status: 'finished', winner: 'solid', championBanner: publish };
  fetch.mockResolvedValueOnce(reply({ isStaff: true, expiresAt: expiry() }))
    .mockResolvedValueOnce(reply({ serverNow, events: [live] }))
    .mockResolvedValueOnce(reply({ serverNow, changedId: live.id, events: [finished] }));
  openCheckIn(admin, { path: '/admin/field/operations?view=rounds' });
  fireEvent.click(await screen.findByRole('button', { name: 'Solid wins' }));
  const banner = screen.getByRole('checkbox', { name: /Show Solid’s victory on Barracks TV/ });
  expect(banner).toBeChecked();
  if (!publish) fireEvent.click(banner);
  expect(fetch).toHaveBeenCalledTimes(2);
  fireEvent.click(screen.getByRole('button', { name: 'Finish event' }));
  await waitFor(() => expect(fetch).toHaveBeenCalledTimes(3));
  expect(fetch.mock.calls[2][0]).toBe('https://app.usairsoftfield.com/api/operation-series');
  expect(JSON.parse(fetch.mock.calls[2][1].body)).toEqual({
    id: live.id, revision: 3, action: 'finish', winner: 'solid', championBanner: publish,
  });
});

test('event round controls offer opt-in Skirmesh review and cancel report reads on tab changes', async () => {
  mountOperationSeries.mockImplementation(jest.requireActual('./operation-series').mountOperationSeries);
  const endpoint = 'https://app.usairsoftfield.com/api/skirmesh/games';
  let finish;
  fetch.mockResolvedValueOnce(reply({ isStaff: true, expiresAt: expiry() }))
    .mockResolvedValueOnce(reply({ serverNow: new Date().toISOString(), events: [] }))
    .mockResolvedValueOnce(reply({ live: false, game: null }))
    .mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
  openCheckIn(admin, { path: '/admin/field/operations?view=rounds' });
  await screen.findByText('No scheduled events');
  const panel = screen.getByText('Skirmesh games & reports').closest('details');
  expect(panel.open).toBe(false);
  expect(fetch.mock.calls.map(([url]) => url)).toEqual([sessionEndpoint, 'https://app.usairsoftfield.com/api/operation-series']);
  panel.open = true;
  fireEvent(panel, new Event('toggle'));
  await screen.findByText('No game running');
  expect(fetch).toHaveBeenLastCalledWith(endpoint, expect.objectContaining({
    method: 'POST', credentials: 'include', cache: 'no-store', body: JSON.stringify({ action: 'live' }),
    headers: expect.objectContaining({ Authorization: 'Bearer firebase-field-id-token' }),
  }));
  fireEvent.click(screen.getByRole('button', { name: 'Saved games' }));
  await waitFor(() => expect(fetch).toHaveBeenCalledTimes(4));
  const pending = fetch.mock.calls[3][1];
  expect(JSON.parse(pending.body)).toEqual({ action: 'archive' });
  fireEvent.click(screen.getByRole('button', { name: 'Series history' }));
  expect(pending.signal.aborted).toBe(true);
  expect(screen.queryByText('Skirmesh games & reports')).toBeNull();
  await act(async () => finish(reply({ games: [] })));
  fireEvent.click(screen.getByRole('button', { name: 'Event round controls' }));
  expect(screen.getByText('Skirmesh games & reports').closest('details').open).toBe(false);
  expect(fetch).toHaveBeenCalledTimes(4);
  expect(mountOperationSeries).toHaveBeenCalledTimes(1);
});

test('keeps event rounds on the series desk and limits the MVP award to its Hivefall view', async () => {
  const cleanup = jest.fn();
  mountOperationSeries.mockImplementation((root, { view, onViewChange }) => {
    onViewChange(view);
    return cleanup;
  });
  fetch.mockResolvedValueOnce(reply({ isStaff: true, expiresAt: expiry() }))
    .mockResolvedValueOnce(reply({ games: [] }));
  openCheckIn(admin, { path: '/admin/field/operations?view=rounds' });
  await waitFor(() => expect(mountOperationSeries).toHaveBeenCalledTimes(1));
  const rounds = mountOperationSeries.mock.calls[0][1];
  expect(rounds.view).toBe('rounds');
  expect(screen.queryByRole('region', { name: 'Hivefall awards' })).toBeNull();
  act(() => rounds.onViewChange('hivefall'));
  fireEvent.click(screen.getByRole('button', { name: 'All tools' }));
  expect(screen.getByRole('link', { name: 'Hivefall controls' })).toHaveAttribute('aria-current', 'page');
  fireEvent.click(screen.getByRole('button', { name: 'Award Heart of the Hive MVP' }));
  await screen.findByText(/Finish a game with a captured lineup/);
  expect(fetch.mock.calls.map(([url]) => url)).toEqual([sessionEndpoint, 'https://app.usairsoftfield.com/api/hivefall/awards']);
  act(() => rounds.onViewChange('rounds'));
  expect(screen.queryByRole('region', { name: 'Hivefall awards' })).toBeNull();
  expect(mountOperationSeries).toHaveBeenCalledTimes(1);
  expect(cleanup).not.toHaveBeenCalled();

  fireEvent.click(screen.getByRole('button', { name: 'All tools' }));
  expect(screen.getByRole('link', { name: 'Event round controls' })).toHaveAttribute('aria-current', 'page');
  fireEvent.click(screen.getByRole('link', { name: 'Hivefall controls' }));
  expect(cleanup).toHaveBeenCalledTimes(1);
  expect(mountOperationSeries.mock.calls[1][1].view).toBe('hivefall');
  expect(screen.getByRole('region', { name: 'Hivefall awards' })).toBeVisible();
});

test.each([
  [{}, 'Sign in'],
  [{ WAIVER: true }, 'Sign in'],
  [{ ADMIN: true, STATIC: true, WAIVER: true }, 'Staff overview'],
])('prevents unauthorized direct Operation Series access for %j', (roles, heading) => {
  openCheckIn({ uid: 'desk-test', roles }, { path: '/admin/field/operations' });
  expect(screen.getByRole('heading', { name: heading })).toBeVisible();
  expect(mountOperationSeries).not.toHaveBeenCalled();
  expect(fetch).not.toHaveBeenCalled();
});

test('offers the daytime Countdown Heist and a read-only TV preview from the event desk', async () => {
  mountOperationSeries.mockImplementation(jest.requireActual('./operation-series').mountOperationSeries);
  fetch.mockResolvedValueOnce(reply({ isStaff: true, expiresAt: expiry() }))
    .mockResolvedValueOnce(reply({ serverNow: new Date().toISOString(), events: [] }));
  openCheckIn(admin, { path: '/admin/field/operations' });
  const preview = await screen.findByRole('link', { name: 'Preview Heist TV' });
  expect(preview).toHaveAttribute('href', 'https://app.usairsoftfield.com/operation-series-tv.html?demo=1&event=countdown-heist');
  expect(screen.getByText('Fri, Jan 1, 2027 · 9 AM – 3 PM')).toBeVisible();
  expect(screen.getByRole('link', { name: /Event poster · Sponsored by HK Army/ })).toHaveAttribute('href', '/assets/series/heist-jan1-2027.jpg');
  // This jsdom predates browser UUID support used to identify a new draft.
  const prior = Object.getOwnPropertyDescriptor(window, 'crypto');
  Object.defineProperty(window, 'crypto', { configurable: true, value: { randomUUID: () => 'ed4a779c-772e-48bb-b4d6-fcbc73e8fafe' } });
  try {
    fireEvent.click(screen.getByRole('button', { name: 'Countdown Heist' }));
  } finally {
    if (prior) Object.defineProperty(window, 'crypto', prior);
    else delete window.crypto;
  }
  expect(screen.getByDisplayValue('2027-01-01')).toBeVisible();
  const jobs = [
    ['Secure the Routes', 'skirmesh-gridlock', /steady lights/],
    ['Crack the Vault', 'skirmesh-shield-down', /10:00 left, freeze relays/],
    ['The Counter-Heist', 'skirmesh-vault-shift', /Unique Loot/],
    ['Split the Score', 'skirmesh-dead-drop', /Packet 24 counts as three/],
    ['Beat the Lockdown', 'skirmesh-ghost-run', /C to D or D to C/],
  ];
  const rows = document.querySelectorAll('[data-round]');
  expect(rows).toHaveLength(6);
  jobs.forEach(([title, modeId, briefing], index) => {
    const row = rows[index];
    expect(row.querySelector('[name="roundTitle"]')).toHaveValue(title);
    expect(row.querySelector('[name="minutes"]')).toHaveValue(25);
    expect(row.querySelector('[name="modeId"]')).toHaveValue(modeId);
    expect(row.querySelector('[name="briefing"]').value).toMatch(briefing);
    expect(row.querySelector('[data-layout]')).toBeVisible();
  });
  expect(screen.getByDisplayValue('The Last Getaway')).toBeVisible();
  expect(rows[5].querySelector('[name="minutes"]')).toHaveAttribute('readonly');
  expect(rows[5].querySelector('[name="modeId"]')).toHaveValue('');
  expect(rows[5].querySelector('[data-layout]')).toBeVisible();
  expect(rows[5].querySelector('[data-op="open-map"][data-index="5"]')).toBeEnabled();
  expect(rows[5].querySelector('[name="modeId"] option').textContent).toBe('The Last Getaway · cash finale');
  expect(rows[5].querySelector('[name="briefing"]').value).toContain('Bags 01–04 start at G–J');
  expect(rows[5].querySelector('[name="briefing"]').value).toMatch(/\$10,000.*5:00 left.*\$20,000 per bag.*No win bonus/);
  expect(document.querySelectorAll('[name="points"]')).toHaveLength(0);
  expect(screen.getByText(/one random job gets the .*Golden Jackpot/i)).toBeVisible();
  expect(document.body.textContent).toContain('$25,000');
  expect(document.body.textContent).toContain('$12,500');
  expect(fetch).toHaveBeenCalledTimes(2);

  const id = 'ed4a779c-772e-48bb-b4d6-fcbc73e8fafe';
  fetch.mockImplementationOnce((url, options) => {
    const plan = JSON.parse(options.body);
    const saved = { ...plan, status: 'planned', revision: 1, jackpotJob: 3 };
    return Promise.resolve(reply({ serverNow: new Date().toISOString(), changedId: id, events: [saved] }));
  });
  fireEvent.click(screen.getByRole('button', { name: 'Save event' }));
  await screen.findByText('Skirmesh · Ghost Run');
  const plan = JSON.parse(fetch.mock.calls[2][1].body);
  expect(plan).toMatchObject({ action: 'create', id, date: '2027-01-01', format: 'heist' });
  expect(plan).not.toHaveProperty('jackpotJob');
  expect(plan.rounds).toMatchObject([
    ...jobs.map(([title, modeId]) => ({ title, modeId, minutes: 25, points: 0 })),
    { title: 'The Last Getaway', minutes: 15, points: 0 },
  ]);
  expect(plan.rounds[5]).not.toHaveProperty('modeId');
  expect(plan.rounds[5]).not.toHaveProperty('briefingMap');
});

test('the six-bag getaway map keeps its four readers and both late releases separate from ordinary games', () => {
  const id = 'heist-last-getaway';
  const objectives = defaultObjectives(id);
  expect(layoutModes.some(mode => mode.id === id)).toBe(false);
  expect(validObjectives(objectives, id)).toBe(true);
  const points = objectivePoints(objectives);
  expect(points.map(point => point.letter).join('')).toBe('ABCDEFGHIJ');
  expect(points.slice(0, 6).map(point => point.id)).toEqual([62, 63, 44, 43, 8, 9]);
  expect(points.slice(0, 4).map(point => point.device)).toEqual(['8B 1E', '8B 20', '8B 34', '8B 47']);
  expect(points.slice(4).every(point => !point.device)).toBe(true);
  expect(validObjectives({ ...objectives, j: objectives.a }, id)).toBe(false);
  expect(validObjectives({ ...objectives, g: 0 }, id)).toBe(false);
});

test('the staff website submits slip owners to the shared service and retains cash during the TV blackout', async () => {
  mountOperationSeries.mockImplementation(jest.requireActual('./operation-series').mountOperationSeries);
  const serverNow = new Date().toISOString();
  const rounds = Array.from({ length: 6 }, (_, i) => ({
    title: 'Job ' + (i + 1), minutes: i === 5 ? 15 : 25, points: 0, briefing: '',
    result: i === 5 ? null : 'draw', startedAt: serverNow, pausedSeconds: i === 5 ? 300 : null,
  }));
  const live = { id: 'heist-1', date: '2026-12-31', title: 'The Countdown Heist', format: 'heist', jackpotJob: 5,
    status: 'live', revision: 12, rounds };
  const stash = { slips: ['camo', null, null, null, null, null, null, 'solid'], jackpot: 'solid' };
  const saved = { ...live, revision: 13, rounds: [...rounds.slice(0, 5), { ...rounds[5], stash }] };
  fetch.mockResolvedValueOnce(reply({ isStaff: true, expiresAt: expiry() }))
    .mockResolvedValueOnce(reply({ serverNow, events: [live] }))
    .mockResolvedValueOnce(reply({ serverNow, changedId: live.id, events: [saved] }));
  openCheckIn(admin, { path: '/admin/field/operations?view=rounds' });
  fireEvent.click(await screen.findByRole('button', { name: 'Bank slips' }));
  for (const [name, side] of [['slip-0', 'camo'], ['slip-7', 'solid'], ['jackpot', 'solid']]) {
    fireEvent.click(document.querySelector('input[name="' + name + '"][value="' + side + '"]'));
  }
  fireEvent.click(screen.getByRole('button', { name: 'Save slips' }));
  await screen.findByRole('button', { name: 'Update slips' });
  expect(fetch.mock.calls[2][0]).toBe('https://app.usairsoftfield.com/api/operation-series');
  expect(JSON.parse(fetch.mock.calls[2][1].body)).toEqual({ action: 'stash', index: 5, id: live.id, revision: 12, stash });
  expect(document.querySelector('[data-cash="camo"]')).toHaveTextContent('$63,500');
  expect(document.querySelector('[data-cash="solid"]')).toHaveTextContent('$69,500');
});
