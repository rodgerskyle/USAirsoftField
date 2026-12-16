import React from 'react';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { todayAtField } from '../constants/gameDayRecap';
import MyGameDay from './MyGameDay';

const originalFetch = global.fetch;
const url = 'https://app.usairsoftfield.com/api/my-game-day';
const schedule = 'https://app.usairsoftfield.com/api/live-games';
const date = todayAtField();
const time = hhmm => date + 'T' + hhmm + ':00Z';
const day = {
  date, checkedIn: true, side: 'camo', band: { status: 'rental', number: 7 },
  record: { wins: 3, losses: 1 },
};
const game = { id: 'one', title: 'Hivefall', status: 'scheduled', startsAt: time('19:10'), endsAt: time('19:35'),
  briefingLocation: 'The Hive', camoSpawn: 'Bravo', solidSpawn: 'Charlie',
  mapPins: { briefing: { x: .25, y: .5 }, camoSecondary: { label: 'Corner' } } };
const board = { games: [game], serverNow: time('19:00') };
const success = body => ({ ok: true, json: async () => body });
const auth = { currentUser: { uid: 'demo', getIdToken: async () => 'demo-token' } };

function mount(player = day, rounds = board) {
  global.fetch = jest.fn(async path => {
    if (path === url) return success(player);
    if (path === schedule && rounds) return success(rounds);
    throw new Error('Unavailable');
  });
  return render(<MemoryRouter><MyGameDay auth={auth} uid="demo" /></MemoryRouter>);
}

afterEach(() => { global.fetch = originalFetch; });

const beforeArrival = { date, checkedIn: false, wristbandPlan: { choice: null, revision: null } };
const rentalPlan = { choice: 'rental', revision: '117d9941-ca1f-4c34-ad86-d94be50633e7' };
const ownPlan = { choice: 'own', revision: '7f624e20-518e-42e1-811a-786dea6a9a71' };
const clearedPlan = { choice: null, revision: '29bb3aea-36aa-4760-a26c-0943a9ce7cca' };
const ownButton = () => screen.getByRole('button', { name: 'I have my own wristband' });
const rentalButton = () => screen.getByRole('button', { name: 'I need a rental' });

test('a pre-arrival choice, change and reset each save only the choice and its current revision', async () => {
  mount(beforeArrival);
  expect(await screen.findByText(/Skirmesh wristband/)).toBeVisible();
  expect(screen.getByText(/doesn’t check you in or reserve/)).toBeVisible();
  expect(ownButton()).toHaveAttribute('aria-pressed', 'false');
  expect(rentalButton()).toHaveAttribute('aria-pressed', 'false');
  expect(screen.queryByText('Clear choice')).toBeNull();
  expect(global.fetch).toHaveBeenCalledTimes(1);
  global.fetch.mockResolvedValueOnce(success({ wristbandPlan: rentalPlan }));
  fireEvent.click(rentalButton());
  expect(await screen.findByText(/Saved. Pick up/)).toBeVisible();
  expect(rentalButton()).toHaveAttribute('aria-pressed', 'true');
  expect(screen.queryByText(/R0\d\d|Today’s team/)).toBeNull();
  global.fetch.mockResolvedValueOnce(success({ wristbandPlan: ownPlan }));
  fireEvent.click(ownButton());
  expect(await screen.findByText(/Saved. Show your wristband/)).toBeVisible();
  expect(ownButton()).toHaveAttribute('aria-pressed', 'true');
  global.fetch.mockResolvedValueOnce(success({ wristbandPlan: clearedPlan }));
  fireEvent.click(screen.getByRole('button', { name: 'Clear choice' }));
  expect(await screen.findByText(/Choice cleared/)).toBeVisible();
  expect(screen.queryByText('Clear choice')).toBeNull();
  expect(global.fetch.mock.calls.slice(1).map(([path, options]) => {
    expect(path).toBe(url);
    expect(options).toMatchObject({ method: 'POST', cache: 'no-store', credentials: 'omit', redirect: 'error',
      headers: { Authorization: 'Bearer demo-token', 'Content-Type': 'application/json' } });
    return JSON.parse(options.body);
  })).toEqual([
    { choice: 'rental', revision: null }, { choice: 'own', revision: rentalPlan.revision },
    { choice: null, revision: ownPlan.revision },
  ]);
});

test('a saved choice is loaded privately and a conflict rechecks without replaying the save', async () => {
  mount({ ...beforeArrival, wristbandPlan: ownPlan });
  await screen.findByText(/Saved. Show/);
  global.fetch.mockResolvedValueOnce({ status: 409, ok: false })
    .mockResolvedValueOnce(success({ ...beforeArrival, wristbandPlan: rentalPlan }));
  fireEvent.click(screen.getByText('Clear choice'));
  expect(await screen.findByText(/choice changed elsewhere/)).toBeVisible();
  expect(rentalButton()).toHaveAttribute('aria-pressed', 'true');
  expect(global.fetch.mock.calls.map(([, options]) => options.method || 'GET')).toEqual(['GET', 'POST', 'GET']);
  expect(global.fetch.mock.calls[2][1].body).toBeUndefined();
});

test('staff check-in replaces choices with the assignment even during a conflicting save', async () => {
  mount(beforeArrival);
  await screen.findByText(/Skirmesh wristband/);
  global.fetch.mockResolvedValueOnce({ status: 409, ok: false })
    .mockResolvedValueOnce(success({ ...day, wristbandPlan: ownPlan }));
  fireEvent.click(ownButton());
  expect(await screen.findByText('R007', { selector: 'dd' })).toBeVisible();
  expect(screen.queryByText('I need a rental')).toBeNull();
  expect(screen.queryByText(/choice changed elsewhere/)).toBeNull();
});

test('polls and extra taps wait during a save and leaving aborts it', async () => {
  const { unmount } = mount(beforeArrival);
  await screen.findByText(/Skirmesh wristband/);
  let finish;
  global.fetch.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
  fireEvent.click(ownButton());
  expect(screen.getByText('Saving your choice…')).toBeVisible();
  expect(rentalButton()).toBeDisabled();
  fireEvent.click(rentalButton());
  act(() => { window.dispatchEvent(new Event('online')); });
  await act(async () => {});
  expect(global.fetch).toHaveBeenCalledTimes(2);
  unmount();
  expect(global.fetch.mock.calls[1][1].signal.aborted).toBe(true);
  await act(async () => finish(success({ wristbandPlan: ownPlan })));
  expect(screen.queryByText(/Saved. Show/)).toBeNull();
});

test.each([
  [{ ok: false, status: 503 }, /Couldn’t confirm/],
  [success({ wristbandPlan: ownPlan }), /Couldn’t confirm/],
  [{ ok: false, status: 401 }, /Sign in again/],
  [{ ok: false, status: 403 }, /Use your USAW player account/],
])('save failures do not falsely confirm the pending choice %#', async (failure, message) => {
  mount(beforeArrival);
  await screen.findByText(/Skirmesh wristband/);
  global.fetch.mockResolvedValueOnce(failure);
  fireEvent.click(rentalButton());
  expect(await screen.findByText(message)).toBeVisible();
  expect(screen.queryByText(/Saved\./)).toBeNull();
  expect(global.fetch).toHaveBeenCalledTimes(2);
});

test.each([undefined, { choice: 'rental', revision: null }, { choice: 'invalid', revision: ownPlan.revision }])(
  'legacy or incomplete plans keep the existing check-in instructions %#', async wristbandPlan => {
    mount({ ...beforeArrival, wristbandPlan });
    expect(await screen.findByText(/Check in at the field/)).toBeVisible();
    expect(screen.queryByText('I need a rental')).toBeNull();
  }
);

test('shows a private rental assignment, USAW record, briefing and vote with a public clock', async () => {
  mount(day, { ...board, poll: { closesAt: time('19:06') }, skirmeshReminder: { gameId: 'one', until: time('19:20') } });
  expect(await screen.findByText('Hivefall')).toBeVisible();
  expect(screen.getByText('Camo · Yellow')).toBeVisible();
  expect(screen.getByText('3 W · 1 L')).toBeVisible();
  expect(screen.getByText(/return band/)).toHaveTextContent('return band R007');
  expect(screen.getByText('yellow Camo station')).toBeVisible();
  expect(screen.getByText('Register for Hivefall.')).toBeVisible();
  expect(screen.getByText('Bravo')).toBeVisible();
  expect(screen.getByText(/Secondary respawn · Corner/)).toBeVisible();
  expect(screen.queryByText('Charlie')).toBeNull();
  expect(screen.getByRole('timer', { name: 'Starts in' })).toHaveTextContent('10:00');
  expect(screen.getByText(/Briefing · The Hive/)).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: /Show Briefing/ }));
  expect(screen.getByRole('list', { name: 'Map pin locations' })).toBeVisible();
  expect(screen.getByRole('link', { name: 'Vote now' })).toHaveAttribute('href', '/live-polls');
  expect(screen.getByRole('link', { name: 'Day recap' })).toHaveAttribute('href', '#game-day-recap');
  expect(global.fetch).toHaveBeenCalledTimes(2);
  const [[privateUrl, options], [publicUrl, publicOptions]] = global.fetch.mock.calls;
  expect(privateUrl).toBe(url);
  expect(options).toMatchObject({ cache: 'no-store', redirect: 'error', credentials: 'omit',
    headers: { Authorization: 'Bearer demo-token' } });
  expect(publicUrl).toBe(schedule);
  expect(publicOptions.headers.Authorization).toBeUndefined();
});

test('personal band shows the right team, live game and next game, without rental reminders', async () => {
  mount({ ...day, side: 'solid', band: { status: 'own', number: null }, record: null }, {
    ...board, games: [{ ...game, title: 'First', startsAt: time('18:55'), endsAt: time('19:05') }, game],
  });
  expect(await screen.findByText('First')).toBeVisible();
  expect(screen.getByText('Up next · Hivefall')).toBeVisible();
  expect(screen.getByRole('timer', { name: 'Time left' })).toHaveTextContent('05:00');
  expect(screen.getByText('Solid · Blue')).toBeVisible();
  expect(screen.getByText('Personal')).toBeVisible();
  expect(screen.getByText('Charlie')).toBeVisible();
  expect(screen.queryByText('Bravo')).toBeNull();
  expect(screen.getByText('blue Solid station')).toBeVisible();
  expect(screen.queryByText(/return band|0 W|Registration open/)).toBeNull();
});

test.each([
  [{ status: 'needed' }, /pick up a rental at check-in/i],
  [{ status: 'returned' }, /back at the desk/],
  [{ status: 'rental', number: 101 }, /Check your wristband/],
  [{ status: 'unavailable' }, /Check your wristband/],
])('provides a useful step without instructions to tap an unassigned band %j', async (band, message) => {
  mount({ ...day, band }, null);
  expect(await screen.findByText(/Round updates unavailable/)).toBeVisible();
  expect(screen.getByText(message)).toBeVisible();
  expect(screen.queryByText(/Tap your band|return band|R101/)).toBeNull();
  expect(screen.queryByRole('timer')).toBeNull();
});

test('refresh after check-in respects delayed games, breaks and the field day boundary', async () => {
  const admission = { ...day, checkedIn: false };
  mount(admission, { ...board, games: [
    { ...game, startsAt: time('18:55'), status: 'delayed' },
    { ...game, id: 'tomorrow', title: 'Tomorrow', startsAt: new Date(Date.parse(game.startsAt) + 86400000).toISOString() },
  ], barracksClock: { kind: 'lunch', endsAt: time('19:30') } });
  expect(await screen.findByText(/Check in at the field/)).toBeVisible();
  expect(global.fetch).toHaveBeenCalledTimes(1);
  expect(screen.queryByText('R007')).toBeNull();
  admission.checkedIn = true;
  fireEvent.click(screen.getByRole('button', { name: 'Refresh my game day' }));
  expect(await screen.findByText(/Waiting for staff/)).toBeVisible();
  expect(screen.queryByText(/Tomorrow/)).toBeNull();
  expect(screen.getByRole('timer', { name: 'Lunch break ends in' })).toHaveTextContent('30:00');
});

test('never displays a previous date or its assignment', async () => {
  mount({ ...day, date: '1999-01-01' });
  expect(await screen.findByText(/Couldn’t check/)).toBeVisible();
  expect(screen.queryByText('R007')).toBeNull();
  expect(global.fetch).toHaveBeenCalledTimes(1);
});

test('signing out clears private details and cancels refresh', async () => {
  const { unmount } = mount();
  await screen.findByText('Hivefall');
  let finish;
  global.fetch.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
  fireEvent.click(screen.getByRole('button', { name: 'Refresh my game day' }));
  await act(async () => {});
  unmount();
  expect(global.fetch.mock.calls[2][1].signal.aborted).toBe(true);
  await act(async () => finish(success(day)));
  expect(screen.queryByText('R007')).toBeNull();
});

test('clears band details when a player navigates away and rechecks on back navigation', async () => {
  const player = { ...day };
  mount(player);
  await screen.findByText('Hivefall');
  act(() => { window.dispatchEvent(new Event('pagehide')); });
  expect(screen.queryByText('R007')).toBeNull();
  player.band = { status: 'returned', number: null };
  act(() => { window.dispatchEvent(Object.assign(new Event('pageshow'), { persisted: true })); });
  expect(await screen.findByText('Returned')).toBeVisible();
  expect(screen.queryByText('R007')).toBeNull();
});

test.each([[401, /Sign in again/], [403, /Use your USAW player account/], [503, /Refresh to try again/]])(
  'a %i on refresh clears the last assignment and gives the right next step', async (status, guidance) => {
    mount();
    await screen.findByText('Hivefall');
    global.fetch.mockResolvedValueOnce({ ok: false, status });
    fireEvent.click(screen.getByRole('button', { name: 'Refresh my game day' }));
    expect(await screen.findByText(guidance)).toBeVisible();
    expect(screen.queryByText('R007')).toBeNull();
    expect(screen.queryByRole('timer')).toBeNull();
  }
);

test('live team counts are anonymous and separate from members’ registration and reports', async () => {
  mount(beforeArrival);
  const teams = await screen.findByText('Live Skirmesh teams');
  expect(global.fetch).toHaveBeenCalledTimes(1);
  global.fetch.mockResolvedValueOnce(success({
    live: true, game: { id: 7, name: 'Demo game', isPaused: true, teams: [{ name: 'Blue', players: 3, color: '#0000FF' }] },
    sync: { stale: false, asOf: '2026-12-16T18:00:00Z' },
  }));
  fireEvent.click(teams);
  expect(await screen.findByText('Paused · Demo game')).toBeVisible();
  expect(screen.getByText('3 players')).toBeVisible();
  const [path, options] = global.fetch.mock.calls[1];
  expect(path).toBe('https://app.usairsoftfield.com/api/skirmesh/live');
  expect(options.headers.Authorization).toBeUndefined();
  expect(options.credentials).toBe('omit');
  global.fetch.mockResolvedValueOnce(success({
    status: 'linked', callSign: 'Example', wristbands: 0, games: [], missions: [], bests: null, next: null,
  }));
  fireEvent.click(screen.getByText('My Skirmesh games'));
  expect(await screen.findByText('0 linked wristbands')).toBeVisible();
  expect(screen.getByText(/No reviewed USAW games yet/)).toBeVisible();
  expect(global.fetch.mock.calls[2][1].headers.Authorization).toBe('Bearer demo-token');
  expect(rentalButton()).toHaveAttribute('aria-pressed', 'false');
});

test('the private game alert and report are cleared immediately when membership changes', async () => {
  const local = { ...auth };
  global.fetch = jest.fn(async () => success({
    ...beforeArrival, latestReport: { id: 681, name: 'Review alert', reviewedAt: '2026-12-16T18:00:00Z' },
  }));
  const view = render(<MemoryRouter><MyGameDay auth={local} uid="demo" /></MemoryRouter>);
  expect(await screen.findByText(/Review alert/)).toBeVisible();
  fireEvent.click(screen.getByText('My Skirmesh games'));
  local.currentUser = null;
  view.rerender(<MemoryRouter><MyGameDay auth={local} uid="demo" /></MemoryRouter>);
  expect(screen.queryByText(/Review alert/)).toBeNull();
  expect(screen.queryByText('My Skirmesh games')).toBeNull();
});
