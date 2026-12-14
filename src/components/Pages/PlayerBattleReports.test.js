import React from 'react';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import PlayerBattleReports from './PlayerBattleReports';

const originalFetch = global.fetch;
const endpoint = 'https://app.usairsoftfield.com/api/round-result-receipts';
const first = {
  id: '00000000-0000-4000-a000-000000000001', at: 1797203700000,
  mode: 'Control', side: 'solid', outcome: 'win', voided: false,
};
const second = {
  ...first, id: '00000000-0000-4000-a000-000000000002', mode: 'Relay', side: 'camo', outcome: 'loss',
};
const reply = data => ({ ok: true, json: async () => data });
const button = name => screen.getByRole('button', { name });
const click = name => fireEvent.click(button(name));
let player, auth;
const panel = () => <PlayerBattleReports auth={auth} uid={auth.currentUser?.uid} />;

beforeEach(() => {
  player = { uid: 'test-player', getIdToken: jest.fn().mockResolvedValue('sample-token') };
  auth = { currentUser: player };
  global.fetch = jest.fn();
});

afterEach(() => { global.fetch = originalFetch; });

test('keeps reads private and on demand, shows field time and team, and returns to the selected result', async () => {
  const battleReport = { receiptId: second.id, points: 3, day: { wins: 1, losses: 1, outcomes: ['win', 'loss'] } };
  global.fetch.mockResolvedValueOnce(reply({ receipts: [first, second], syncDelayed: true }))
    .mockResolvedValueOnce(reply({ receipts: [second], battleReport, syncDelayed: true }))
    .mockResolvedValueOnce(reply({ receipts: [second], battleReport }));
  render(panel());
  expect(player.getIdToken).not.toHaveBeenCalled();
  expect(global.fetch).not.toHaveBeenCalled();
  click('View reports');
  expect(await screen.findByText('Control')).toBeVisible();
  expect(button(/Pending Control/)).toHaveTextContent(/Dec 13, 2026, 3:15 PM PTSolid/);
  expect(button(/Pending Relay/)).toHaveTextContent('Camo');
  expect(screen.getByText(/Sync is delayed/)).toBeVisible();
  expect(screen.queryByRole('article')).toBeNull();
  click(/Pending Relay/);
  expect(await screen.findByRole('article')).toHaveTextContent('Sync delayed');
  expect(screen.queryByText('+3')).toBeNull();
  click('Refresh report');
  expect(await screen.findByRole('article')).toHaveTextContent('Defeat');
  expect(screen.getByText('+3')).toBeVisible();
  expect(screen.getByText('1 win · 1 loss')).toBeVisible();
  expect(screen.getByRole('link')).toHaveAttribute('href', 'https://app.usairsoftfield.com/#round-receipts/' + second.id);
  const detail = endpoint + '?id=' + second.id + '&report=1';
  expect(global.fetch.mock.calls.map(([url]) => url)).toEqual([endpoint, detail, detail]);
  for (const [, options] of global.fetch.mock.calls) {
    expect(options).toMatchObject({
      headers: { Authorization: 'Bearer sample-token' }, credentials: 'omit', cache: 'no-store', redirect: 'error',
    });
    expect(options.method || 'GET').toBe('GET');
  }
  click(/All rounds/);
  expect(button(/Loss Relay/)).toHaveFocus();
  expect(screen.queryByRole('article')).toBeNull();
  expect(global.fetch).toHaveBeenCalledTimes(3);
  click('Hide reports');
  expect(screen.queryByText('Relay')).toBeNull();
});

test('loads older results across empty windows, avoids repeats, and refreshes the inbox', async () => {
  global.fetch.mockResolvedValueOnce(reply({ receipts: [], nextCursor: 'older_1' }))
    .mockResolvedValueOnce(reply({ receipts: [first], nextCursor: 'older_2' }))
    .mockResolvedValueOnce(reply({ receipts: [first, second], nextCursor: 'older_1' }))
    .mockResolvedValueOnce(reply({ receipts: [] }));
  render(panel());
  click('View reports');
  expect(await screen.findByText(/No recent results/)).toBeVisible();
  click('Older rounds');
  await screen.findByText('Control');
  click('Older rounds');
  await screen.findByText('Relay');
  expect(screen.getAllByRole('listitem')).toHaveLength(2);
  expect(screen.queryByText('Older rounds')).toBeNull();
  click('Refresh rounds');
  expect(await screen.findByText(/No reports to show/)).toBeVisible();
  expect(screen.queryByText('Control')).toBeNull();
  expect(global.fetch.mock.calls.map(([url]) => url)).toEqual([
    endpoint, endpoint + '?cursor=older_1', endpoint + '?cursor=older_2', endpoint,
  ]);
});

test('never renders mismatched receipts, and carries a staff correction back to the list', async () => {
  const corrected = { ...first, voided: true };
  global.fetch.mockResolvedValueOnce(reply({ receipts: [first] }))
    .mockResolvedValueOnce(reply({ receipts: [second] }))
    .mockResolvedValueOnce(reply({ receipts: [corrected] }));
  render(panel());
  click('View reports');
  await screen.findByText('Control');
  click(/Win Control/);
  expect(await screen.findByRole('alert')).toHaveTextContent('Couldn’t load this report');
  expect(screen.queryByRole('article')).toBeNull();
  click('Try again');
  expect(await screen.findByRole('article')).toHaveTextContent('Score removed');
  expect(screen.queryByRole('link')).toBeNull();
  click(/All rounds/);
  expect(button(/Voided Control/)).toHaveFocus();
  expect(screen.queryByText('Win')).toBeNull();
});

test('rejects malformed results and does not display server error details', async () => {
  global.fetch.mockResolvedValueOnce(reply({ receipts: [{ ...first, id: 'bad' }] }))
    .mockResolvedValueOnce({ status: 403, ok: false, json: async () => ({ error: 'private text' }) });
  render(panel());
  click('View reports');
  expect(await screen.findByRole('alert')).toHaveTextContent('Couldn’t load your rounds');
  click('Try again');
  expect(await screen.findByRole('alert')).toHaveTextContent('Sign in');
  expect(screen.queryByText(/private text|Control/)).toBeNull();
});

test('aborts detail requests and ignores late replies on sign out', async () => {
  let resolve;
  global.fetch.mockResolvedValueOnce(reply({ receipts: [first] }))
    .mockImplementationOnce(() => new Promise(done => { resolve = done; }));
  const view = render(panel());
  click('View reports');
  await screen.findByText('Control');
  click(/Win Control/);
  await waitFor(() => expect(global.fetch).toHaveBeenCalledTimes(2));
  auth.currentUser = null;
  view.rerender(panel());
  expect(global.fetch.mock.calls[1][1].signal.aborted).toBe(true);
  await act(async () => resolve(reply({ receipts: [first] })));
  expect(screen.queryByRole('article')).toBeNull();
  expect(screen.queryByText('Battle reports')).toBeNull();
});

test('closing during token refresh cancels the request before it can be sent', async () => {
  let resolve;
  player.getIdToken.mockImplementationOnce(() => new Promise(done => { resolve = done; }));
  render(panel());
  click('View reports');
  click('Hide reports');
  await act(async () => resolve('stale-token'));
  expect(global.fetch).not.toHaveBeenCalled();
});

test('a stalled request can be retried without allowing the original response to take over', async () => {
  jest.useFakeTimers();
  try {
    let resolve;
    global.fetch.mockImplementationOnce(() => new Promise(done => { resolve = done; }))
      .mockResolvedValueOnce(reply({ receipts: [second] }));
    render(panel());
    await act(async () => { click('View reports'); });
    act(() => { jest.advanceTimersByTime(15000); });
    expect(global.fetch.mock.calls[0][1].signal.aborted).toBe(true);
    await act(async () => { click('Try again'); });
    await act(async () => resolve(reply({ receipts: [first] })));
    expect(screen.getByText('Relay')).toBeVisible();
    expect(screen.queryByText('Control')).toBeNull();
  } finally {
    jest.useRealTimers();
  }
});

test('a valid receipt never borrows points or Skirmesh stats from another round', async () => {
  const stats = { receiptId: second.id, points: 700, verified: true };
  global.fetch.mockResolvedValueOnce(reply({ receipts: [first] }))
    .mockResolvedValueOnce(reply({ receipts: [first], battleReport: { receiptId: second.id, points: 999, skirmesh: stats } }))
    .mockResolvedValueOnce(reply({ receipts: [first], battleReport: { receiptId: first.id, points: 10, skirmesh: stats } }));
  render(panel());
  click('View reports');
  await screen.findByText('Control');
  click(/Win Control/);
  expect(await screen.findByRole('article')).not.toHaveTextContent(/Victory|999|700/);
  click('Refresh report');
  expect(await screen.findByRole('article')).toHaveTextContent('Victory');
  expect(screen.getByText('+10')).toBeVisible();
  expect(screen.queryByText('Skirmesh points')).toBeNull();
});
