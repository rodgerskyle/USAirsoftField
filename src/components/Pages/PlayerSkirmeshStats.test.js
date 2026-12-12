import React from 'react';
import { act, fireEvent, render, screen, within } from '@testing-library/react';

import PlayerSkirmeshStats from './PlayerSkirmeshStats';

const firstId = 'first-player-123';
const secondId = 'second-player-456';
const pending = { fieldId: 530, status: 'pending', stats: null, updatedAt: null };
const ready = {
  fieldId: 530, status: 'ready', updatedAt: '2026-03-01T01:30:00.000Z',
  stats: { gamesPlayed: 3, points: 1200, interactions: null, captures: 0, loot: 2, bombDefuses: 1,
    propRecoveries: null, respawns: 4, bombPlants: 5, bombDetonations: 6, deaths: 7 },
};
const response = (data, status = 200) => ({ ok: status === 200, status, json: async () => data });
const originalFetch = global.fetch;
beforeEach(() => { global.fetch = jest.fn(); });
afterEach(() => { global.fetch = originalFetch; });

test('loads only the public field summary, keeps zeroes and omits unknown metrics', async () => {
  global.fetch.mockResolvedValue(response(ready));
  render(<PlayerSkirmeshStats playerId={firstId} />);
  const card = within(screen.getByRole('region', { name: 'Skirmesh stats' }));
  expect(await card.findByText('Skirmesh points')).toBeVisible();
  expect(card.getByText('1,200')).toBeVisible();
  expect(within(card.getByText('Captures').parentElement).getByText('0')).toBeVisible();
  expect(card.queryByText('Interactions')).not.toBeInTheDocument();
  expect(card.queryByText('Prop recoveries')).not.toBeInTheDocument();
  for (const [label, value] of [['Respawns', '4'], ['Bomb plants', '5'], ['Bomb detonations', '6'], ['Deaths', '7']]) {
    expect(within(card.getByText(label).parentElement).getByText(value)).toBeVisible();
  }
  expect(card.getByText('Feb 28, 2026')).toHaveAttribute('datetime', ready.updatedAt);
  expect(card.getByRole('link')).toHaveAttribute('href', 'https://play.skirmesh.net/public/past-games?field=530');
  expect(global.fetch).toHaveBeenCalledWith(`https://app.usairsoftfield.com/api/skirmesh/player-stats?playerId=${firstId}`, {
    credentials: 'omit', cache: 'no-store', redirect: 'error', headers: { Accept: 'application/json' }, signal: expect.any(AbortSignal),
  });
});

test('keeps a missing verified result distinct from a failed request and allows retry', async () => {
  global.fetch.mockResolvedValueOnce(response(null, 503)).mockResolvedValueOnce(response(pending));
  render(<PlayerSkirmeshStats playerId={firstId} />);
  fireEvent.click(await screen.findByRole('button', { name: 'Retry Skirmesh stats' }));
  expect(await screen.findByText(/once a USAW Skirmesh game result is verified/)).toBeVisible();
  expect(screen.queryByText('0')).not.toBeInTheDocument();
  expect(global.fetch).toHaveBeenCalledTimes(2);
});

const unlinked = { status: 'unlinked', revision: null };
const preview = { status: 'preview', revision: null, callSign: 'Blue Star', clanTag: 'CORE' };
const linked = {
  status: 'linked', revision: 'first', player: {
    callSign: preview.callSign, clanTag: preview.clanTag, points: -14, gamesPlayed: 6,
    lastPlayed: '2026-12-06', actions: { 'New objective': 5, Capture: 0 },
  },
};
function ownerDesk(results, publicResult = response(pending), startSetup = false) {
  const user = { uid: firstId, getIdToken: jest.fn(async () => 'fixture') };
  let authState;
  const firebase = { auth: { currentUser: user, onAuthStateChanged(cb) { authState = cb; return () => {}; } } };
  const privateRequests = [];
  global.fetch.mockImplementation(async (url, options) => {
    if (url.includes('/player-stats?')) return publicResult;
    privateRequests.push([url, options]);
    return results.shift();
  });
  const view = render(<PlayerSkirmeshStats playerId={firstId} isOwner firebase={firebase} startSetup={startSetup} />);
  const requests = () => privateRequests.map(([, options]) => options.body ? JSON.parse(options.body) : options.method);
  function signOut() {
    firebase.auth.currentUser = null;
    act(() => authState(null));
  }
  return { view, firebase, privateRequests, requests, signOut };
}
const button = name => screen.getByRole('button', { name });
const click = name => fireEvent.click(button(name));
async function findCallsign(name = ' Blue Star ') {
  fireEvent.click(await screen.findByRole('button', { name: 'Link my Skirmesh account' }));
  fireEvent.change(screen.getByRole('textbox', { name: 'Skirmesh callsign' }), { target: { value: name } });
  click('Find callsign');
}

test('previews a callsign, requires confirmation, shows dynamic private totals and confirms unlink', async () => {
  const desk = ownerDesk([response(unlinked), response(preview), response(linked), response(unlinked)], response(ready));
  await findCallsign();
  expect(await screen.findByText('Blue Star')).toBeVisible();
  expect(screen.getByText('Clan · CORE')).toBeVisible();
  expect(desk.requests()).toEqual(['GET', { action: 'preview', callSign: 'Blue Star' }]);
  expect(screen.queryByText('New objective')).toBeNull();
  click('Confirm callsign');
  expect(await screen.findByText('New objective')).toBeVisible();
  expect(screen.getByText('Callsign saved')).toBeVisible();
  expect(screen.getByText(/Totals can take up to 5 minutes/)).toBeVisible();
  expect(screen.getByText('Verified USAW field totals')).toBeVisible();
  expect(screen.getByLabelText('Actions across all games')).toHaveTextContent('New objective5Capture0');
  expect(screen.getByText('-14')).toBeVisible();
  expect(screen.getByText('Dec 6, 2026')).toBeVisible();
  expect(screen.getByText('1,200')).toBeVisible();
  expect(within(screen.getByText('Capture').parentElement).getByText('0')).toBeVisible();
  click('Unlink');
  expect(desk.requests()).toHaveLength(3);
  click('Confirm unlink');
  await screen.findByRole('button', { name: 'Link my Skirmesh account' });
  expect(screen.queryByText('Blue Star')).toBeNull();
  expect(desk.requests().slice(2)).toEqual([
    { action: 'confirm', callSign: 'Blue Star', clanTag: 'CORE', revision: null },
    { action: 'unlink', revision: 'first' },
  ]);
  for (const [url, options] of desk.privateRequests) {
    expect(url).toBe('https://app.usairsoftfield.com/api/skirmesh/link');
    expect(options).toMatchObject({ headers: { Authorization: 'Bearer fixture' }, credentials: 'omit', redirect: 'error', cache: 'no-store' });
    expect(options.body || '').not.toContain(firstId);
  }
});

test('Player Hub setup focuses the owner panel, explains all wristbands and leaves registration separate', async () => {
  const desk = ownerDesk([response(unlinked)], response(pending), true);
  expect(await screen.findByRole('textbox', { name: 'Skirmesh callsign' })).toBeVisible();
  expect(screen.getByRole('region', { name: 'Skirmesh stats' })).toHaveFocus();
  expect(screen.getByText('USAirsoft')).toBeVisible();
  expect(screen.getByText('Optional callsign setup')).toBeVisible();
  expect(screen.queryByText(/Last checked/)).toBeNull();
  expect(screen.queryByRole('definition')).toBeNull();
  fireEvent.click(screen.getByText('Wristbands & game registration'));
  expect(screen.getByText(/Everyone without one gets a rental band/)).toBeVisible();
  expect(screen.getByText('Before each Skirmesh game')).toBeVisible();
  expect(screen.getByText(/return your rental band/)).toBeVisible();
  expect(desk.requests()).toEqual(['GET']);
});

test('does not disclose private data after sign-out or to a switched viewer', async () => {
  const desk = ownerDesk([response(linked)]);
  await screen.findByText('Blue Star');
  desk.signOut();
  expect(screen.queryByText('Blue Star')).toBeNull();
  desk.view.rerender(<PlayerSkirmeshStats playerId={secondId} firebase={desk.firebase} />);
  expect(screen.queryByRole('button', { name: 'Link my Skirmesh account' })).toBeNull();
  await act(async () => {});
  expect(desk.requests()).toEqual(['GET']);
});

test('rejects a stale owner context instead of sending a different player’s token', async () => {
  global.fetch.mockResolvedValue(response(pending));
  const getIdToken = jest.fn();
  render(<PlayerSkirmeshStats playerId={firstId} isOwner firebase={{ auth: { currentUser: { uid: secondId, getIdToken } } }} />);
  await screen.findByText(/once a USAW Skirmesh game result is verified/);
  click('Link my Skirmesh account');
  expect(screen.getByText(/Sign in to your USAW account/)).toBeVisible();
  expect(getIdToken).not.toHaveBeenCalled();
  expect(global.fetch).toHaveBeenCalledTimes(1);
});

test('explains the player account requirement without sending staff through a retry loop', async () => {
  const desk = ownerDesk([response({ error: 'Player account required.' }, 403)], response(null, 404));
  expect(await screen.findByRole('alert')).toHaveTextContent(/sign in with your USAW player account/i);
  expect(screen.queryByRole('button', { name: /Reload Skirmesh link|Link my Skirmesh account/ })).toBeNull();
  expect(desk.requests()).toEqual(['GET']);
});

test('an expired login asks for sign-in again and permits a fresh check', async () => {
  ownerDesk([response(null, 401), response(unlinked)]);
  expect(await screen.findByRole('alert')).toHaveTextContent(/sign in to your USAW account again/i);
  click('Reload Skirmesh link');
  expect(await screen.findByRole('button', { name: 'Link my Skirmesh account' })).toBeEnabled();
});

test('asks for a new confirmation after a clan change and rejects a stale save', async () => {
  const desk = ownerDesk([
    response({ ...preview, status: 'reconfirm', revision: 'first', clanTag: null }),
    response(null, 409), response(unlinked),
  ]);
  await screen.findByText(/Please check your Skirmesh details again/);
  expect(screen.getByText('Check your callsign')).toBeVisible();
  expect(screen.queryByText(/Last checked/)).toBeNull();
  expect(screen.getByText('No clan')).toBeVisible();
  expect(screen.queryByText('New objective')).toBeNull();
  click('Confirm callsign');
  await screen.findByText(/This link changed/);
  expect(desk.requests()[1]).toEqual({ action: 'confirm', callSign: 'Blue Star', clanTag: null, revision: 'first' });
  click('Reload Skirmesh link');
  await screen.findByRole('button', { name: 'Link my Skirmesh account' });
});

test('guides a missing player through home field selection and retries a preview after throttling', async () => {
  ownerDesk([response(unlinked), response(null, 404), response(null, 429), response(preview)]);
  await findCallsign();
  expect(await screen.findByText(/Check your current callsign/)).toBeVisible();
  click('Find callsign');
  await screen.findByText(/try again later/i);
  click('Find callsign');
  await screen.findByText('Blue Star');
  expect(button('Confirm callsign')).toBeEnabled();
});

test('a missing saved callsign opens the editor and a changed selection requires fresh review', async () => {
  const desk = ownerDesk([
    response({ ...preview, status: 'not_found', revision: 'first' }),
    response({ ...preview, callSign: 'Better Match', revision: 'second' }),
  ]);
  const input = await screen.findByRole('textbox', { name: 'Skirmesh callsign' });
  expect(input).toHaveValue('Blue Star');
  fireEvent.change(input, { target: { value: 'Better Match' } });
  click('Find callsign');
  await screen.findByText(/This link changed/);
  expect(desk.requests()).toHaveLength(2);
  expect(screen.queryByRole('button', { name: 'Confirm callsign' })).toBeNull();
});

test('keeps unlink available during setup without exposing placeholder results', async () => {
  ownerDesk([response({ ...preview, status: 'unconfigured', revision: 'first' }), response(unlinked)]);
  await screen.findByText(/setting up the Skirmesh connection/);
  expect(screen.queryByText('New objective')).toBeNull();
  click('Unlink');
  click('Confirm unlink');
  await screen.findByRole('button', { name: 'Link my Skirmesh account' });
});

test('shows only reported metrics when the field provides a partial summary', async () => {
  global.fetch.mockResolvedValue(response({ ...ready, stats: { points: -13.62575, survivalPoints: -2.5 } }));
  render(<PlayerSkirmeshStats playerId={firstId} />);
  expect(await screen.findByText('-13.62575')).toBeVisible();
  expect(within(screen.getByText('Survival points').parentElement).getByText('-2.5')).toBeVisible();
  expect(screen.getAllByRole('term')).toHaveLength(2);
});

test('an owner can link before they have a public game record', async () => {
  const desk = ownerDesk([response(unlinked), response(preview)], response(null, 404));
  await findCallsign();
  expect(await screen.findByText('Blue Star')).toBeVisible();
  expect(screen.queryByRole('definition')).not.toBeInTheDocument();
  desk.view.rerender(<PlayerSkirmeshStats playerId={firstId} />);
  expect(screen.queryByRole('region', { name: 'Skirmesh stats' })).not.toBeInTheDocument();
});

test.each([
  { ...ready, fieldId: 531 }, { ...ready, stats: { ...ready.stats, captures: -1 } },
  { ...ready, updatedAt: null }, { ...ready, stats: {} }, { ...pending, stats: ready.stats },
  { ...ready, stats: { ...ready.stats, points: Infinity } }, { ...ready, stats: { gamesPlayed: 0.25 } },
])('discards malformed or wrong-field summaries', async data => {
  global.fetch.mockResolvedValue(response(data));
  render(<PlayerSkirmeshStats playerId={firstId} />);
  expect(await screen.findByText(/temporarily unavailable/)).toBeVisible();
  expect(screen.queryByText('1,200')).not.toBeInTheDocument();
});

test('never shows another player’s delayed result, and hides the section for an ineligible profile', async () => {
  let finishFirst;
  let finishSecond;
  global.fetch.mockImplementationOnce(() => new Promise(resolve => { finishFirst = resolve; }))
    .mockImplementationOnce(() => new Promise(resolve => { finishSecond = resolve; }));
  const view = render(<PlayerSkirmeshStats playerId={firstId} />);
  view.rerender(<PlayerSkirmeshStats playerId={secondId} />);
  expect(global.fetch.mock.calls[0][1].signal.aborted).toBe(true);
  await act(async () => { finishFirst(response(ready)); });
  expect(screen.queryByText('1,200')).not.toBeInTheDocument();
  await act(async () => { finishSecond(response(null, 404)); });
  expect(screen.queryByRole('heading', { name: 'Skirmesh stats' })).not.toBeInTheDocument();
  view.rerender(<PlayerSkirmeshStats playerId="invalid/id" />);
  expect(global.fetch).toHaveBeenCalledTimes(2);
});

test('requires a matching revision to replace the saved identity and handles zero games', async () => {
  const desk = ownerDesk([response(linked), response({ ...preview, revision: 'first', callSign: 'Scout', clanTag: null }),
    response({ status: 'linked', revision: 'second', player: {
      callSign: 'Scout', clanTag: null, gamesPlayed: 0, points: 0, lastPlayed: null, actions: {},
    } })]);
  await screen.findByText('Blue Star');
  click('Change callsign');
  fireEvent.change(screen.getByRole('textbox', { name: 'Skirmesh callsign' }), { target: { value: 'Scout' } });
  click('Find callsign');
  await screen.findByText('Scout');
  expect(screen.queryByText('New objective')).toBeNull();
  click('Confirm callsign');
  await screen.findByText(/No games recorded yet/);
  expect(screen.getByText('Callsign saved')).toBeVisible();
  expect(screen.getByText('No verified USAW field results yet.')).toBeVisible();
  expect(screen.queryByText('Actions across all games')).toBeNull();
  expect(screen.getAllByRole('definition')).toHaveLength(2);
  expect(desk.requests()[2]).toEqual({ action: 'confirm', revision: 'first', callSign: 'Scout', clanTag: null });
  expect(screen.queryByText('Blue Star')).toBeNull();
});
