import React from 'react';
import { render } from '@testing-library/react';
import { mountPlayerMissions } from './player-missions';
import PlayerBattleReports from './PlayerBattleReports';
import PlayerMissions from './PlayerMissions';

jest.mock('./player-missions', () => ({ mountPlayerMissions: jest.fn() }));

const originalFetch = global.fetch;
let player, auth, dispose, controller;
const panel = () => <PlayerMissions auth={auth} uid={player.uid} />;
const options = () => mountPlayerMissions.mock.calls[0][1];

beforeEach(() => {
  player = { uid: 'fixture-player', getIdToken: jest.fn().mockResolvedValue('fixture-token') };
  auth = { currentUser: player };
  global.fetch = jest.fn();
  dispose = jest.fn();
  controller = new AbortController();
  mountPlayerMissions.mockReset().mockReturnValue(dispose);
});

afterEach(() => { global.fetch = originalFetch; });

test('reads only on demand, authenticates the owner and links to the adjacent reports panel', async () => {
  const data = { date: '2026-12-14', days: [{ date: '2026-12-14', rounds: 2, wins: 1 }] };
  global.fetch.mockResolvedValue({ ok: true, json: async () => data });
  const { rerender } = render(panel());
  rerender(panel());
  expect(mountPlayerMissions).toHaveBeenCalledTimes(1);
  expect(options().reportsUrl).toBe('#battle-reports');
  expect(options().skirmeshUrl).toBe('/account?section=skirmesh');
  expect(options().skirmeshReportsUrl).toBe('/account?section=skirmesh&reports=1');
  expect(options().expanded).toBe(false);
  expect(options().isCurrent()).toBe(true);
  expect(player.getIdToken).not.toHaveBeenCalled();
  expect(global.fetch).not.toHaveBeenCalled();
  await expect(options().read(controller.signal)).resolves.toEqual(data);
  expect(global.fetch).toHaveBeenCalledWith('https://app.usairsoftfield.com/api/player-missions', {
    headers: { Authorization: 'Bearer fixture-token' },
    cache: 'no-store', credentials: 'omit', redirect: 'error', signal: controller.signal,
  });
});

test('requests the previous week only on demand and with the current player token', async () => {
  global.fetch.mockResolvedValue({ ok:true, json: async () => ({}) });
  render(panel());
  await options().read(controller.signal, true);
  expect(global.fetch).toHaveBeenCalledTimes(1);
  expect(global.fetch).toHaveBeenCalledWith('https://app.usairsoftfield.com/api/player-missions?period=previous', {
    headers: { Authorization: 'Bearer fixture-token' },
    cache: 'no-store', credentials: 'omit', redirect: 'error', signal: controller.signal,
  });
});

test('the reports link targets the signed-in player’s reports panel without a page change', () => {
  const { container } = render(<>{panel()}<PlayerBattleReports auth={auth} uid={player.uid} /></>);
  expect(container.querySelector(options().reportsUrl)).toHaveAccessibleName('Battle reports');
  expect(global.fetch).not.toHaveBeenCalled();
});

test('never mounts for an absent, mismatched or unauthenticated user', () => {
  auth.currentUser = null;
  const { rerender } = render(panel());
  auth.currentUser = { ...player, uid: 'someone-else' };
  rerender(panel());
  auth.currentUser = { uid: player.uid };
  rerender(panel());
  expect(mountPlayerMissions).not.toHaveBeenCalled();
});

test('rejects stale credentials across reauthentication even with the same player ID', async () => {
  const { rerender, unmount } = render(panel());
  const first = options();
  const pending = first.read(controller.signal);
  auth.currentUser = { ...player };
  await expect(pending).rejects.toMatchObject({ name: 'AbortError' });
  expect(global.fetch).not.toHaveBeenCalled();
  rerender(panel());
  expect(dispose).toHaveBeenCalledTimes(1);
  expect(first.isCurrent()).toBe(false);
  expect(mountPlayerMissions).toHaveBeenCalledTimes(2);
  unmount();
  expect(dispose).toHaveBeenCalledTimes(2);
  expect(mountPlayerMissions.mock.calls[1][1].isCurrent()).toBe(false);
});

test('drops stale bodies and already canceled requests', async () => {
  render(panel());
  global.fetch.mockResolvedValue({ ok: true, json: async () => {
    auth.currentUser = null;
    return { days: [] };
  } });
  await expect(options().read(controller.signal)).rejects.toMatchObject({ name: 'AbortError' });
  auth.currentUser = player;
  controller.abort();
  await expect(options().read(controller.signal)).rejects.toMatchObject({ name: 'AbortError' });
  expect(player.getIdToken).toHaveBeenCalledTimes(1);
  expect(global.fetch).toHaveBeenCalledTimes(1);
});

test('blocks missing credentials and returns status codes without exposing error payloads', async () => {
  render(panel());
  player.getIdToken.mockResolvedValueOnce('');
  await expect(options().read(controller.signal)).rejects.toThrow('Sign in');
  expect(global.fetch).not.toHaveBeenCalled();
  const json = jest.fn();
  for (const status of [401, 403, 503]) {
    global.fetch.mockResolvedValueOnce({ ok: false, status, json });
    await expect(options().read(controller.signal)).rejects.toMatchObject({ status, message: 'Missions unavailable.' });
  }
  expect(json).not.toHaveBeenCalled();
});
