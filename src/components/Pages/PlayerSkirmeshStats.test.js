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

test('opens and closes the owner’s linking instructions without collecting or sending an ID', async () => {
  global.fetch.mockResolvedValue(response(pending));
  const view = render(<PlayerSkirmeshStats playerId={firstId} isOwner />);
  await screen.findByText(/once a USAW Skirmesh game result is verified/);
  const toggle = screen.getByRole('button', { name: 'Link my Skirmesh account' });
  const details = document.getElementById(toggle.getAttribute('aria-controls'));
  expect(toggle).toHaveAttribute('aria-expanded', 'false');
  expect(details).not.toBeVisible();
  fireEvent.click(toggle);
  expect(toggle).toHaveAttribute('aria-expanded', 'true');
  expect(within(details).getByText(/account linking is coming soon/i)).toBeVisible();
  expect(within(details).getByRole('link', { name: 'Open Skirmesh' })).toHaveAttribute('href', 'https://play.skirmesh.net/');
  expect(within(details).queryByRole('textbox')).not.toBeInTheDocument();
  fireEvent.click(toggle);
  expect(details).not.toBeVisible();
  expect(global.fetch).toHaveBeenCalledTimes(1);
  fireEvent.click(toggle);
  view.rerender(<PlayerSkirmeshStats playerId={firstId} />);
  expect(screen.queryByRole('button', { name: 'Link my Skirmesh account' })).not.toBeInTheDocument();
  expect(screen.queryByRole('link', { name: 'Open Skirmesh' })).not.toBeInTheDocument();
});

test('shows only reported metrics when the field provides a partial summary', async () => {
  global.fetch.mockResolvedValue(response({ ...ready, stats: { points: -13.62575, survivalPoints: -2.5 } }));
  render(<PlayerSkirmeshStats playerId={firstId} />);
  expect(await screen.findByText('-13.62575')).toBeVisible();
  expect(within(screen.getByText('Survival points').parentElement).getByText('-2.5')).toBeVisible();
  expect(screen.getAllByRole('term')).toHaveLength(2);
});

test('an owner can open linking instructions before they have a public game record', async () => {
  global.fetch.mockResolvedValue(response(null, 404));
  const view = render(<PlayerSkirmeshStats isOwner playerId={firstId} />);
  await act(async () => {});
  const card = within(screen.getByRole('region', { name: 'Skirmesh stats' }));
  fireEvent.click(card.getByRole('button', { name: 'Link my Skirmesh account' }));
  expect(card.getByText(/account linking is coming soon/i)).toBeVisible();
  expect(card.queryByRole('definition')).not.toBeInTheDocument();
  view.rerender(<PlayerSkirmeshStats playerId={firstId} />);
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
