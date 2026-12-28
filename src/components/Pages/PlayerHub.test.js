import React from 'react';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { HelmetProvider } from 'react-helmet-async';
import PlayerHub from './PlayerHub';

jest.mock('./PlayerHubAccount', () => () => <section aria-label="Current player account">Current player</section>);

const originalFetch = global.fetch;
beforeEach(() => {
  global.fetch = jest.fn().mockResolvedValue({ ok: true, json: async () => ({ url: '' }) });
});
afterEach(() => { global.fetch = originalFetch; });

function openHub() {
  return render(<HelmetProvider><MemoryRouter future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
    <PlayerHub />
  </MemoryRouter></HelmetProvider>);
}

test('headlines the branded app install link and QR before a signed-in player card', () => {
  openHub();
  const install = screen.getByRole('region', { name: 'Install the USAW Field Companion' });
  const account = screen.getByRole('region', { name: 'Current player account' });
  expect(install.compareDocumentPosition(account) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  expect(screen.getByRole('link', { name: 'Install the app' })).toHaveAttribute('href', 'https://app.usairsoftfield.com/#install');
  expect(screen.getByRole('link', { name: 'Open the USAW app installation page' })).toHaveAttribute('href', 'https://app.usairsoftfield.com/#install');
  expect(screen.getByAltText('Scan to install the USAW Field Companion on your phone')).toHaveAttribute('src', '/assets/usaw-companion-install-qr.png');
  expect(screen.getByText(/iPhone · Add to Home Screen/)).toBeInTheDocument();
  expect(screen.getByRole('link', { name: /Compare players/ })).toHaveAttribute('href', '/player-comparison');
  expect(screen.getByRole('link', { name: 'My missions' })).toHaveAttribute('href', '/missions');
  expect(screen.getByRole('link', { name: /Group check-in/ })).toHaveAttribute('href', '/group-check-in');
  expect(screen.getByRole('link', { name: 'USAW Skirmesh results' })).toHaveAttribute('href', 'https://play.skirmesh.net/public/past-games?field=530');
  expect(screen.getByRole('link', { name: 'Skirmesh player sign-in' })).toHaveAttribute('href', 'https://play.skirmesh.net/');
});

const game = 'https://play.skirmesh.net/public/past-games?gameID=42&field=530&gameMode=2';

test('opens the configured USAW game without sending member credentials', async () => {
  global.fetch.mockResolvedValue({ ok: true, json: async () => ({ url: game }) });
  openHub();
  expect(await screen.findByRole('link', { name: 'Featured USAW game' })).toHaveAttribute('href', game);
  expect(global.fetch).toHaveBeenCalledWith('https://app.usairsoftfield.com/api/skirmesh/scoreboard',
    expect.objectContaining({ credentials: 'omit', redirect: 'error', cache: 'no-store' }));
});

test.each([
  '', game.replace('field=530', 'field=73'), game + '&gameID=84', game + '#stats',
  game.replace('play.skirmesh.net', 'play.skirmesh.net.invalid'), game.replace('gameID=42', 'gameID=x'),
])('keeps the field archive available with no usable featured link (%s)', async url => {
  global.fetch.mockResolvedValue({ ok: true, json: async () => ({ url }) });
  await act(async () => { openHub(); });
  expect(screen.queryByRole('link', { name: 'Featured USAW game' })).not.toBeInTheDocument();
  expect(screen.getByRole('link', { name: 'USAW Skirmesh results' })).toBeVisible();
});

test('keeps the field links available offline', async () => {
  global.fetch.mockRejectedValue(new Error('offline'));
  await act(async () => { openHub(); });
  expect(screen.queryByRole('link', { name: 'Featured USAW game' })).not.toBeInTheDocument();
  expect(screen.getByRole('link', { name: 'Skirmesh player sign-in' })).toBeVisible();
});

const boardUrl = 'https://app.usairsoftfield.com/api/skirmesh/leaderboard?period=';
const standingsReply = (period, players) => ({ ok: true, json: async () => ({ period, players }) });
const leaders = [
  { rank: 1, callSign: 'Tempest', clanTag: 'TEST', points: 1450, gamesPlayed: 5 },
  { rank: 2, callSign: 'Bluff', clanTag: null, points: 730, gamesPlayed: 4 },
  { rank: 2, callSign: 'Ghost', clanTag: null, points: 730, gamesPlayed: 2 },
  { rank: 4, callSign: 'Willow', clanTag: null, points: 0, gamesPlayed: 0 },
  { rank: 5, callSign: 'Acorn', clanTag: 'TAG', points: -4, gamesPlayed: 2 },
  { rank: 5, callSign: 'Bolt', clanTag: null, points: -4, gamesPlayed: 1 },
  { rank: 7, callSign: 'Cascade', clanTag: null, points: -5, gamesPlayed: 4 },
];

test('requests public standings only on demand, preserving Skirmesh rank ties and showing all players', async () => {
  await act(async () => { openHub(); });
  const board = within(screen.getByRole('region', { name: 'Skirmesh leaderboard' }));
  expect(global.fetch).toHaveBeenCalledTimes(1);
  global.fetch.mockResolvedValueOnce(standingsReply('weekly', leaders));
  fireEvent.click(board.getByRole('button', { name: 'Show standings' }));
  const table = within(await board.findByRole('table', { name: 'Weekly Skirmesh standings' }));
  expect(global.fetch).toHaveBeenLastCalledWith(boardUrl + 'weekly&limit=25', {
    credentials: 'omit', cache: 'no-store', redirect: 'error', signal: expect.any(AbortSignal), headers: { Accept: 'application/json' },
  });
  expect(board.getByText(/midnight UTC seven days ago/)).toBeVisible();
  expect(table.getByRole('rowheader', { name: 'Tempest [TEST]' })).toBeVisible();
  expect(table.getByText('1,450')).toBeVisible();
  expect(table.getAllByRole('row').slice(1).map(row => row.cells[0].textContent)).toEqual(['1', '2', '2', '4', '5', '5']);
  expect(table.queryByText('Cascade')).not.toBeInTheDocument();
  fireEvent.click(board.getByRole('button', { name: 'Show all 7 players' }));
  expect(table.getByText('Cascade')).toBeVisible();
  fireEvent.click(board.getByRole('button', { name: 'Hide standings' }));
  expect(board.queryByRole('table')).not.toBeInTheDocument();
});

const partialNotice = 'Some entries are unavailable. Ranks are shown as reported by Skirmesh.';
const provider = { name: 'View standings on Skirmesh' };

test('shows the available ranks and ties on a partial board without a misleading top-five toggle', async () => {
  await act(async () => { openHub(); });
  const players = [leaders[1], leaders[2], leaders[6]];
  global.fetch.mockResolvedValueOnce({ ok: true, json: async () => ({ period: 'weekly', partial: true, players }) });
  fireEvent.click(screen.getByRole('button', { name: 'Show standings' }));
  expect(await screen.findByText(partialNotice)).toBeVisible();
  const table = within(screen.getByRole('table', { name: 'Weekly Skirmesh standings' }));
  expect(table.getAllByRole('row').slice(1).map(row => row.cells[0].textContent)).toEqual(['2', '2', '7']);
  expect(screen.queryByRole('button', { name: /Show all .*players|Show top five/ })).toBeNull();
});

test('distinguishes unavailable rows from an empty scoring period', async () => {
  await act(async () => { openHub(); });
  global.fetch.mockResolvedValueOnce({ ok: true, json: async () => ({ period: 'weekly', partial: true, players: [] }) })
    .mockResolvedValueOnce(standingsReply('daily', []));
  fireEvent.click(screen.getByRole('button', { name: 'Show standings' }));
  expect(await screen.findByText(partialNotice)).toBeVisible();
  expect(screen.getByRole('link', provider)).toHaveAttribute('href', 'https://play.skirmesh.net/public/leader-board');
  expect(screen.queryByText(/No scores recorded/)).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Daily' }));
  expect(await screen.findByText(/No scores recorded/)).toBeVisible();
  expect(screen.queryByText(partialNotice)).toBeNull();
  expect(screen.queryByRole('link', provider)).toBeNull();
});

test('switches periods, discards an obsolete response and handles an empty board', async () => {
  await act(async () => { openHub(); });
  let finish;
  global.fetch.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }))
    .mockResolvedValueOnce(standingsReply('daily', []))
    .mockResolvedValueOnce(standingsReply('monthly', [leaders[0]]));
  fireEvent.click(screen.getByRole('button', { name: 'Show standings' }));
  expect(screen.getByText('Loading standings…')).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: 'Daily' }));
  expect(global.fetch.mock.calls[1][1].signal.aborted).toBe(true);
  expect(global.fetch.mock.calls[2][0]).toBe(boardUrl + 'daily&limit=25');
  expect(await screen.findByText(/No scores recorded/)).toBeVisible();
  expect(screen.getByText(/before 18:00 UTC/)).toBeVisible();
  await act(async () => { finish(standingsReply('weekly', leaders)); });
  expect(screen.queryByRole('table')).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Monthly' }));
  expect(global.fetch.mock.calls[3][0]).toBe(boardUrl + 'monthly&limit=25');
  expect(await screen.findByRole('table', { name: 'Monthly Skirmesh standings' })).toBeVisible();
  expect(screen.getByText(/first of this month/)).toBeVisible();
});

test('keeps the archive when unconfigured and allows recovery after invalid or busy responses', async () => {
  await act(async () => { openHub(); });
  global.fetch.mockResolvedValueOnce({ ok: false, status: 503, json: async () => ({ code: 'unconfigured' }) })
    .mockResolvedValueOnce(standingsReply('weekly', [{ ...leaders[0], gamesPlayed: -1 }]))
    .mockResolvedValueOnce({ ok: false, status: 429, json: async () => ({}) })
    .mockResolvedValueOnce(standingsReply('weekly', leaders));
  fireEvent.click(screen.getByRole('button', { name: 'Show standings' }));
  expect(await screen.findByText(/not connected yet/)).toBeVisible();
  expect(screen.getByRole('link', provider)).toHaveAttribute('href', 'https://play.skirmesh.net/public/leader-board');
  expect(screen.getByRole('link', { name: 'USAW Skirmesh results' })).toBeVisible();
  for (let i = 0; i < 2; i++) {
    fireEvent.click(screen.getByRole('button', { name: 'Retry standings' }));
    expect(await screen.findByText(/temporarily unavailable/)).toBeVisible();
    expect(screen.getByRole('link', provider)).toBeVisible();
    expect(screen.queryByRole('table')).not.toBeInTheDocument();
  }
  fireEvent.click(screen.getByRole('button', { name: 'Retry standings' }));
  expect(await screen.findByRole('table', { name: 'Weekly Skirmesh standings' })).toBeVisible();
  expect(screen.queryByRole('link', provider)).toBeNull();
});

describe('Skirmesh standings synchronization', () => {
  const sync = { asOf: '2026-12-14T20:14:00.000Z', stale: true, retryAfterSeconds: 4 };
  const cached = { ok: true, json: async () => ({ period: 'weekly', players: leaders, sync }) };
  const click = name => fireEvent.click(screen.getByRole('button', { name }));
  const advance = ms => act(async () => { jest.advanceTimersByTime(ms); });
  beforeEach(async () => {
    jest.useFakeTimers();
    await act(async () => { openHub(); });
  });
  afterEach(() => { jest.useRealTimers(); });

  test('shows saved partial standings below rank five and removes the notice after recovery', async () => {
    global.fetch.mockResolvedValueOnce({ ok: true, json: async () => ({
      period: 'weekly', players: [leaders[6]], partial: true, sync,
    }) }).mockResolvedValueOnce(standingsReply('weekly', leaders));
    click('Show standings');
    await advance(0);
    expect(screen.getByText(/Showing saved standings/)).toBeVisible();
    expect(screen.getByText(partialNotice)).toBeVisible();
    expect(screen.getByRole('row', { name: /^7 Cascade / })).toBeVisible();
    expect(screen.queryByRole('button', { name: /Show all .*players|Show top five/ })).toBeNull();
    await advance(4000);
    expect(screen.queryByText(partialNotice)).toBeNull();
    expect(screen.getByRole('button', { name: 'Show all 7 players' })).toBeVisible();
  });

  test('keeps saved rows while a refresh is in flight and cancels retries on period change and close', async () => {
    let finish;
    global.fetch.mockResolvedValueOnce(cached).mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }))
      .mockResolvedValueOnce(standingsReply('daily', []))
      .mockResolvedValueOnce(cached);
    click('Show standings');
    await advance(0);
    expect(screen.getByText(/Showing saved standings/).querySelector('time')).toHaveAttribute('datetime', sync.asOf);
    await advance(4000);
    expect(screen.getByText(/Updating standings/)).toBeVisible();
    expect(screen.getByText('1,450')).toBeVisible();
    await act(async () => finish(cached));
    click('Daily');
    await advance(0);
    await advance(8000);
    expect(screen.getByText(/No scores recorded/)).toBeVisible();
    expect(screen.queryByText('1,450')).toBeNull();
    expect(global.fetch).toHaveBeenCalledTimes(4);
    click('Weekly');
    await advance(0);
    click('Hide standings');
    await advance(8000);
    expect(global.fetch).toHaveBeenCalledTimes(5);
  });

  test.each([429, 503])('uses the %i retry window, then checks the fresh empty board on a normal schedule', async status => {
    const fresh = { asOf: new Date(Date.now() + 7000).toISOString(), stale: false };
    global.fetch.mockResolvedValueOnce({ ok: false, status, json: async () => ({ sync: { asOf: null, stale: false, retryAfterSeconds: 7 } }) })
      .mockResolvedValueOnce({ ok: true, json: async () => ({ period: 'weekly', players: [], sync: fresh }) })
      .mockResolvedValueOnce(standingsReply('weekly', leaders));
    click('Show standings');
    await advance(0);
    expect(screen.getByText(/Skirmesh is busy/)).toHaveTextContent('We’ll check again automatically.');
    expect(screen.getByRole('link', provider)).toBeVisible();
    expect(screen.queryByText(/Last synced|No scores recorded/)).toBeNull();
    await advance(6999);
    expect(global.fetch).toHaveBeenCalledTimes(2);
    await advance(1);
    expect(screen.getByText(/Last synced/).querySelector('time')).toHaveAttribute('datetime', fresh.asOf);
    expect(screen.getByText(/No scores recorded/)).toBeVisible();
    await advance(300000);
    expect(global.fetch).toHaveBeenCalledTimes(3);
    await advance(12000);
    expect(global.fetch).toHaveBeenCalledTimes(4);
    expect(screen.getByText('1,450')).toBeVisible();
  });

  const board = (period = 'weekly', age = 0) => ({ ok: true, json: async () => ({
    period, players: leaders, sync: { asOf: new Date(Date.now() - age).toISOString(), stale: false },
  }) });

  test('rechecks the public board when its original snapshot expires and stops on authorization failure', async () => {
    let finish;
    global.fetch.mockResolvedValueOnce(board('weekly', 120000))
      .mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
    click('Show standings');
    await advance(0);
    expect(screen.getByText(/Skirmesh posts scores after games end/)).toBeVisible();
    expect(screen.getByText(/about every five minutes/)).toBeVisible();
    click('Show all 7 players');
    await advance(180000);
    expect(global.fetch).toHaveBeenCalledTimes(2);
    await advance(12000);
    expect(screen.getByText('Cascade')).toBeVisible();
    expect(screen.getByText('Updating standings…')).toBeVisible();
    expect(global.fetch).toHaveBeenLastCalledWith(boardUrl + 'weekly&limit=25', expect.objectContaining({
      signal: expect.any(AbortSignal), credentials: 'omit', cache: 'no-store', redirect: 'error',
    }));
    await act(async () => finish({ ok: false, status: 401, json: async () => ({ sync: { retryAfterSeconds: 1 } }) }));
    expect(screen.queryByText('Cascade')).toBeNull();
    expect(screen.getByRole('button', { name: 'Retry standings' })).toBeVisible();
    await advance(600000);
    expect(global.fetch).toHaveBeenCalledTimes(3);
  });

  test('pauses in a hidden tab, resumes once and clears scheduled reads on period changes and close', async () => {
    const visibility = jest.spyOn(document, 'visibilityState', 'get');
    try {
      global.fetch.mockResolvedValueOnce(board()).mockResolvedValueOnce(board('daily')).mockResolvedValueOnce(board('daily'));
      click('Show standings');
      await advance(0);
      click('Daily');
      await advance(0);
      visibility.mockReturnValue('hidden');
      fireEvent(document, new Event('visibilitychange'));
      await advance(900000);
      expect(global.fetch).toHaveBeenCalledTimes(3);
      visibility.mockReturnValue('visible');
      fireEvent(document, new Event('visibilitychange'));
      fireEvent(document, new Event('visibilitychange'));
      await advance(0);
      expect(global.fetch).toHaveBeenCalledTimes(4);
      expect(global.fetch.mock.calls[3][0]).toBe(boardUrl + 'daily&limit=25');
      click('Hide standings');
      await advance(600000);
      expect(global.fetch).toHaveBeenCalledTimes(4);
    } finally {
      visibility.mockRestore();
    }
  });

  test('caps unattended rechecks and leaves a manual refresh on the open board', async () => {
    global.fetch.mockResolvedValue(board());
    click('Show standings');
    await advance(0);
    for (let check = 0; check < 24; check += 1) await advance(312000);
    expect(global.fetch).toHaveBeenCalledTimes(26);
    expect(screen.queryByText(/about every five minutes/)).toBeNull();
    await advance(600000);
    expect(global.fetch).toHaveBeenCalledTimes(26);
    click('Refresh standings');
    await advance(0);
    expect(global.fetch).toHaveBeenCalledTimes(27);
    expect(global.fetch.mock.calls.slice(1).every(([url]) => url === boardUrl + 'weekly&limit=25')).toBe(true);
  });
});
