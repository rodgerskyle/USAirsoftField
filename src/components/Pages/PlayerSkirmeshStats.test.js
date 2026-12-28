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
  expect(await screen.findByText('Public USAW field totals aren’t available yet.')).toBeVisible();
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

test('keeps verified field titles and categories separate from linked private activity, including after sign-out', async () => {
  const desk = ownerDesk([response({
    ...linked, player: { ...linked.player, careerTitles: ['Sample private title'], actions: { 'Private action': 7 } },
  })], response({
    ...ready, careerTitles: ['Sample field title', 'Second title'], actions: { 'Field action': 0, 'New category': 3 },
  }));
  expect(await screen.findByText('Sample private title')).toBeVisible();
  expect(screen.getByLabelText('Private career titles')).toHaveTextContent('Sample private title');
  expect(screen.getByLabelText('Verified USAW career titles')).toHaveTextContent('Second title');
  expect(screen.getByLabelText('Actions from synced games')).toHaveTextContent('Private action7');
  expect(screen.getByLabelText('Verified USAW actions')).toHaveTextContent('New category3100.00%Field action00.00%');
  expect(screen.queryByText('Captures')).toBeNull();
  expect(screen.getByText('1,200')).toBeVisible();
  desk.signOut();
  expect(screen.queryByText('Private action')).toBeNull();
  expect(screen.queryByText('Sample private title')).toBeNull();
  expect(screen.getByText('Sample field title')).toBeVisible();
  expect(screen.getByText('Field action')).toBeVisible();
});

test('shows action shares and confirmed career cards with the Skirmesh ratios', async () => {
  ownerDesk([response({ ...linked, player: { ...linked.player,
    careerTitles: ['Assaulter', 'Deathwish', 'Nomad'],
    actions: { Capture: 1, Control: 1, Death: 24, 'Sites visited': 1 },
  } })]);
  expect(await screen.findByText('3 titles earned')).toBeVisible();
  const cards = within(screen.getByLabelText('Private career titles'));
  for (const text of ['Capture to Control', '100.0%', '1 / 1', 'Deaths per game', '4.0', '24 / 6',
    'Sites visited per game', '0.2', '1 / 6']) expect(cards.getByText(text)).toBeVisible();
  expect(screen.queryByText('Title stats')).toBeNull();
  expect(screen.getByText('88.89%')).toBeVisible();
});

test('separates calculated statistics from earned titles and excludes summary metrics from shares', async () => {
  global.fetch.mockResolvedValue(response({ ...ready, stats: {
    gamesPlayed: 6, survivalPoints: 40, points: 370, interactions: 8, deaths: 6, captures: 2,
  } }));
  render(<PlayerSkirmeshStats playerId={firstId} />);
  expect(await screen.findByText('75.00%')).toBeVisible();
  expect(screen.getByText('1.0')).toBeVisible();
  expect(screen.getByText('Stats from verified USAW games. Skirmesh tracks official titles.')).toBeVisible();
  expect(screen.queryByText('Title stats')).toBeNull();
  expect(screen.queryByText(/titles earned/)).toBeNull();
});

test('keeps zero categories and a title guide available without invented progress', async () => {
  ownerDesk([response({ ...linked, player: { ...linked.player, gamesPlayed: 0,
    actions: { Capture: 0, Control: 0, Death: 0, Example: 0, Assist: 0 },
  } })]);
  expect(await screen.findByText('No actions synced yet.')).toBeVisible();
  expect(screen.getByText('Captures')).not.toBeVisible();
  fireEvent.click(screen.getByText('Other categories (5)'));
  expect(screen.getByText('Captures')).toBeVisible();
  fireEvent.click(screen.getByText('View career titles'));
  const guide = within(screen.getByLabelText('Title guide'));
  expect(guide.getAllByRole('listitem')).toHaveLength(5);
  for (const name of ['Assaulter', 'Survivalist', 'Deathwish', 'Nomad', 'Questmaster']) {
    expect(guide.getByText(name)).toBeVisible();
  }
  expect(screen.queryByText(/%/)).toBeNull();
});

test('distinguishes unavailable title data from no titles earned and never guesses from points', async () => {
  const desk = ownerDesk([response(linked), response({ ...linked, player: { ...linked.player, careerTitles: [] } })]);
  expect(await screen.findByText('View career titles')).toBeVisible();
  expect(screen.queryByText(/hasn’t shared|No titles earned|titles earned/)).toBeNull();
  expect(screen.getByRole('link', { name: 'Skirmesh player guide' })).toHaveAttribute('href', 'https://play.skirmesh.net/public/player-info');
  expect(screen.getAllByText('Career titles')).toHaveLength(1);
  expect(screen.getAllByText('Action breakdown')).toHaveLength(1);
  click('Refresh totals');
  expect(await screen.findByText(/No titles earned yet/)).toBeVisible();
  expect(desk.requests()).toEqual(['GET', 'GET']);
});

test('pending profiles load only public category names on demand and retry without inventing player counts', async () => {
  global.fetch.mockResolvedValueOnce(response(pending))
    .mockResolvedValueOnce(response(null, 503))
    .mockResolvedValueOnce(response({ actionNames: ['Action A', 'Medics', 'Respawns', 'Action A'] }));
  render(<PlayerSkirmeshStats playerId={firstId} />);
  expect(await screen.findByText('Career titles')).toBeVisible();
  expect(screen.getByText('Action breakdown')).toBeVisible();
  expect(global.fetch).toHaveBeenCalledTimes(1);
  click('View action categories');
  fireEvent.click(await screen.findByRole('button', { name: 'Retry categories' }));
  expect(await screen.findByText('Respawns')).toBeVisible();
  expect(screen.queryByText('Medics')).toBeNull();
  expect(screen.getByText('Action A')).toBeVisible();
  expect(screen.queryByRole('definition')).toBeNull();
  for (const [url, options] of global.fetch.mock.calls.slice(1)) {
    expect(url).toBe('https://app.usairsoftfield.com/api/skirmesh/actions');
    expect(options.credentials).toBe('omit');
    expect(options.headers).toEqual({ Accept: 'application/json' });
  }
  click('Hide action categories');
  expect(screen.queryByText('Action A')).toBeNull();
  click('View action categories');
  expect(screen.getByText('Action A')).toBeVisible();
  expect(global.fetch).toHaveBeenCalledTimes(3);
});

test('unlinked owner can browse categories without creating a link and setup cancels the lookup', async () => {
  const desk = ownerDesk([response(unlinked), new Promise(() => {})]);
  fireEvent.click(await screen.findByRole('button', { name: 'View action categories' }));
  expect(desk.privateRequests[1][0]).toBe('https://app.usairsoftfield.com/api/skirmesh/actions');
  expect(desk.privateRequests[1][1].headers.Authorization).toBeUndefined();
  click('Link my Skirmesh account');
  expect(desk.privateRequests[1][1].signal.aborted).toBe(true);
  expect(screen.getByRole('textbox', { name: 'Skirmesh callsign' })).toBeVisible();
  expect(screen.queryByRole('definition')).toBeNull();
});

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
  expect(screen.queryByRole('link', { name: 'View lifetime stats on Skirmesh' })).toBeNull();
  expect(desk.requests()).toEqual(['GET', { action: 'preview', callSign: 'Blue Star' }]);
  expect(screen.queryByText('New objective')).toBeNull();
  click('Confirm callsign');
  expect(await screen.findByText('New objective')).toBeVisible();
  expect(screen.getByText('Callsign saved')).toBeVisible();
  expect(screen.getByText(/Totals can take up to 5 minutes/)).toBeVisible();
  expect(screen.getByText('Verified USAW field totals')).toBeVisible();
  expect(screen.getByLabelText('Actions from synced games')).toHaveTextContent('New objective5100.00%Captures00.00%');
  expect(screen.getByText('-14')).toBeVisible();
  expect(screen.getByText('Dec 6, 2026')).toBeVisible();
  expect(screen.getByText('1,200')).toBeVisible();
  expect(within(within(screen.getByLabelText('Actions from synced games')).getByText('Captures').parentElement).getByText('0')).toBeVisible();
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
  await screen.findByText('Public USAW field totals aren’t available yet.');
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
  await screen.findByText(/No games synced yet/);
  expect(screen.getByText('Callsign saved')).toBeVisible();
  expect(screen.getByText('Public USAW field totals aren’t available yet.')).toBeVisible();
  expect(screen.queryByText('Actions from synced games')).toBeNull();
  expect(screen.getAllByRole('definition')).toHaveLength(2);
  expect(desk.requests()[2]).toEqual({ action: 'confirm', revision: 'first', callSign: 'Scout', clanTag: null });
  expect(screen.queryByText('Blue Star')).toBeNull();
});

describe('Skirmesh totals synchronization', () => {
  const asOf = '2026-12-14T20:14:00.000Z';
  const saved = { ...linked, sync: { asOf, stale: true, retryAfterSeconds: 5 } };
  const waiting = {
    status: 'unavailable', callSign: preview.callSign, clanTag: preview.clanTag, revision: linked.revision,
    sync: { asOf: null, stale: false, retryAfterSeconds: 2 },
  };
  const current = {
    ...linked, player: { ...linked.player, points: 208 },
    sync: { asOf: '2026-12-14T20:20:00.000Z', stale: false },
  };
  const advance = ms => act(async () => { jest.advanceTimersByTime(ms); });
  beforeEach(() => { jest.useFakeTimers(); });
  afterEach(() => { jest.restoreAllMocks(); jest.useRealTimers(); });

  test('warns only the linked owner about a lower game count and keeps the synced totals unchanged', async () => {
    const reduced = { ...current, previousGamesPlayed: 13, player: { ...current.player, gamesPlayed: 7 } };
    const desk = ownerDesk([response(reduced), response(reduced)], response(ready));
    await advance(0);
    const totals = screen.getByLabelText('Synced Skirmesh games');
    expect(totals).toHaveTextContent('Skirmesh points208Games played7');
    const notice = screen.getByText(/A previous sync showed/);
    expect(totals.nextElementSibling).toBe(notice);
    expect(notice).toHaveAttribute('role', 'status');
    expect(notice).toHaveTextContent('Skirmesh is showing 7 games. A previous sync showed 13 for this link. Check your lifetime stats before relying on these totals.');
    expect(screen.getByRole('link', { name: 'View lifetime stats on Skirmesh' })).toBeVisible();
    fireEvent(window, new Event('offline'));
    fireEvent(window, new Event('online'));
    expect(screen.queryByText(/A previous sync showed/)).toBeNull();
    click('Refresh totals');
    await advance(0);
    expect(screen.getByText(/A previous sync showed/)).toBeVisible();
    desk.signOut();
    expect(screen.queryByText(/A previous sync showed/)).toBeNull();
    expect(screen.getByText('1,200')).toBeVisible();
  });

  test('ignores missing, invalid, equal and smaller prior counts, even after a points drop', async () => {
    const counts = [undefined, null, 6, 4, -1, 8.5, '13', Number.MAX_SAFE_INTEGER + 1];
    ownerDesk(counts.map((previousGamesPlayed, index) => response({
      ...current, previousGamesPlayed, player: { ...current.player, points: 100 - index, previousGamesPlayed: 42 },
    })));
    for (let i = 0; i < counts.length; i++) {
      if (i) click('Refresh totals');
      await advance(0);
      expect(screen.getByLabelText('Synced Skirmesh games')).toHaveTextContent('Skirmesh points' + (100 - i));
      expect(screen.queryByText(/A previous sync showed/)).toBeNull();
    }
  });

  test('hides history comparisons offline and on missing, delayed, invalid or stale syncs', async () => {
    const online = jest.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    const syncs = [current.sync, undefined, { stale: false, asOf: 'invalid' },
      { ...current.sync, retryAfterSeconds: 30 }, saved.sync];
    ownerDesk(syncs.map(sync => response({ ...current, sync, previousGamesPlayed: 13 })));
    for (let i = 0; i < syncs.length; i++) {
      if (i) click('Refresh totals');
      await advance(0);
      expect(screen.getByLabelText('Synced Skirmesh games')).toBeVisible();
      expect(screen.queryByText(/A previous sync showed/)).toBeNull();
      online.mockReturnValue(true);
    }
    expect(screen.getByText(/Showing saved totals/)).toBeVisible();
  });

  test('a comparison disappears when the count recovers or a refresh fails', async () => {
    const reduced = { ...current, previousGamesPlayed: 13, player: { ...current.player, gamesPlayed: 1 } };
    ownerDesk([response(reduced), response({ ...current, player: { ...current.player, gamesPlayed: 13 } }),
      response(reduced), response(null, 503)]);
    await advance(0);
    expect(screen.getByText(/Skirmesh is showing 1 game\./)).toBeVisible();
    click('Refresh totals');
    await advance(0);
    expect(screen.queryByText(/A previous sync showed/)).toBeNull();
    click('Refresh totals');
    await advance(0);
    expect(screen.getByText(/A previous sync showed/)).toBeVisible();
    click('Refresh totals');
    await advance(0);
    expect(screen.queryByText(/A previous sync showed/)).toBeNull();
    expect(screen.getByRole('alert')).toHaveTextContent('Skirmesh is temporarily unavailable');
  });

  test('waits without inventing a score, preserves saved totals during a read, then stops once fresh', async () => {
    let finish;
    const desk = ownerDesk([response(waiting), response(saved), new Promise(resolve => { finish = resolve; })]);
    await advance(0);
    expect(screen.getByText(/Skirmesh is busy/)).toHaveTextContent('We’ll check again automatically.');
    expect(screen.queryByText(/Last synced|Skirmesh points/)).toBeNull();
    expect(button('Reload Skirmesh link')).toBeDisabled();
    await advance(1999);
    expect(desk.requests()).toEqual(['GET']);
    await advance(1);
    expect(screen.getByText(/Showing saved totals/).querySelector('time')).toHaveAttribute('datetime', asOf);
    expect(screen.getByText('-14')).toBeVisible();
    expect(button('Refresh totals')).toBeDisabled();
    await advance(5000);
    expect(desk.requests()).toEqual(['GET', 'GET', 'GET']);
    expect(screen.getByText('-14')).toBeVisible();
    await act(async () => finish(response(current)));
    expect(screen.getByText('208')).toBeVisible();
    expect(screen.queryByText(/Showing saved totals/)).toBeNull();
    expect(screen.getByText(/Last synced/).querySelector('time')).toHaveAttribute('datetime', current.sync.asOf);
    expect(button('Refresh totals')).toBeEnabled();
    await advance(600000);
    expect(desk.requests()).toHaveLength(3);
  });

  test('waits in the background, resumes once and clears private data on sign-out', async () => {
    const hidden = jest.spyOn(document, 'hidden', 'get').mockReturnValue(false);
    const desk = ownerDesk([response(saved), response(saved)]);
    await advance(0);
    hidden.mockReturnValue(true);
    fireEvent(document, new Event('visibilitychange'));
    await advance(6000);
    expect(desk.requests()).toHaveLength(1);
    hidden.mockReturnValue(false);
    fireEvent(document, new Event('visibilitychange'));
    fireEvent(document, new Event('visibilitychange'));
    await advance(0);
    expect(desk.requests()).toHaveLength(2);
    desk.signOut();
    await advance(12000);
    expect(desk.requests()).toHaveLength(2);
    expect(screen.queryByText(/Last synced|Blue Star|-14/)).toBeNull();
  });

  test('does not interrupt callsign changes, retry a write or retain a revoked identity', async () => {
    const desk = ownerDesk([response(saved), response({ ...preview, revision: 'first' }),
      response(current), response(saved), response(null, 403)]);
    await advance(0);
    click('Change callsign');
    await advance(5100);
    click('Find callsign');
    await advance(6000);
    expect(desk.requests()).toHaveLength(2);
    click('Confirm callsign');
    await advance(5000);
    expect(screen.getByText(/Last synced/).querySelector('time')).toHaveAttribute('datetime', current.sync.asOf);
    expect(desk.requests()).toHaveLength(3);
    click('Refresh totals');
    await advance(0);
    click('Unlink');
    await advance(6000);
    expect(desk.requests()).toHaveLength(4);
    click('Cancel');
    await advance(5000);
    expect(desk.requests().slice(3)).toEqual(['GET', 'GET']);
    expect(screen.getByRole('alert')).toHaveTextContent(/sign in with your USAW player account/i);
    expect(screen.queryByText(/Last synced|Blue Star|-14/)).toBeNull();
  });

  test('bounds retries, honors long cooldowns and leaves manual reload available', async () => {
    const desk = ownerDesk([...Array(9).fill(response(waiting)),
      response({ ...waiting, sync: { ...waiting.sync, retryAfterSeconds: 601 } }), response(current)]);
    await advance(0);
    for (let i = 0; i < 10; i++) await advance(2000);
    expect(desk.requests()).toHaveLength(9);
    expect(screen.getByText(/Skirmesh is busy/)).toHaveTextContent('Try refreshing later.');
    click('Reload Skirmesh link');
    await advance(0);
    await advance(601000);
    expect(desk.requests()).toHaveLength(10);
    click('Reload Skirmesh link');
    await advance(0);
    expect(screen.getByText('208')).toBeVisible();
  });
});

test('shows Medics as Respawns in verified and private breakdowns without changing counts or shares', async () => {
  const actions = { Captures: 1, Medics: 24, 'Sites visited': 1 };
  ownerDesk([response({ ...linked, player: { ...linked.player, actions } })], response({ ...ready, actions }));
  await screen.findByLabelText('Actions from synced games');
  await screen.findByLabelText('Verified USAW actions');
  expect(screen.getAllByText('Respawns')).toHaveLength(2);
  for (const label of screen.getAllByText('Respawns')) {
    const card = within(label.parentElement);
    expect(card.getByText('24')).toBeVisible();
    expect(card.getByText('92.31%')).toBeVisible();
  }
  expect(screen.queryByText('Medics')).toBeNull();
  expect(actions.Medics).toBe(24);
});

test('an empty action map keeps the verified legacy activity visible', async () => {
  global.fetch.mockResolvedValue(response({ ...ready, actions: {}, stats: { captures: 1 } }));
  render(<PlayerSkirmeshStats playerId={firstId} />);
  expect(await screen.findByText('Captures')).toBeVisible();
  expect(screen.getByText('100.00%')).toBeVisible();
});

test('uses synced counts for private title stats without granting titles and links only the signed-in player to lifetime totals', async () => {
  const desk = ownerDesk([response({ ...linked, player: {
    ...linked.player, callSign: 'Blue Star & Co', gamesPlayed: 7,
    actions: { 'CAPTURE COMPLETE': 4, CAPTURE: 5, RESPAWN: 23 },
  } })]);
  const cards = within(await screen.findByLabelText('Private title stats'));
  for (const text of ['Assaulter', 'Completed captures / capture scans', '80.0%', '4 / 5',
    'Deathwish', 'Respawns per game', '3.3', '23 / 7']) expect(cards.getByText(text)).toBeVisible();
  expect(screen.getByText('Stats from synced games. See your Skirmesh profile for official titles.')).toBeVisible();
  expect(screen.queryByLabelText('Private career titles')).toBeNull();
  expect(screen.queryByText(/titles earned/)).toBeNull();
  expect(screen.getByLabelText('Synced Skirmesh games')).toHaveTextContent('Games played7');
  expect(screen.getByText('Earlier games may be missing. Reviewed USAW reports are shown separately.')).toBeVisible();
  const link = screen.getByRole('link', { name: 'View lifetime stats on Skirmesh' });
  expect(link).toHaveAttribute('href', 'https://play.skirmesh.net/secure/dashboard?viewForUser=Blue%20Star%20%26%20Co');
  expect(link).toHaveAttribute('target', '_blank');
  expect(link).toHaveAttribute('rel', 'noopener noreferrer');
  desk.signOut();
  expect(screen.queryByRole('link', { name: 'View lifetime stats on Skirmesh' })).toBeNull();
});

test('shows all five synced cards once when the title list is missing and a task has no mission start', async () => {
  const desk = ownerDesk([response({ ...linked, player: {
    ...linked.player, actions: { CAPTURE: 8, 'CAPTURE COMPLETE': 6, SURVIVAL: 2, RESPAWN: 8, VISITED: 12,
      'TASK COMPLETE': 5, 'STARTED MISSION': 0, 'MISSION COMPLETE': 1 },
  } })]);
  const cards = within(await screen.findByLabelText('Private title stats'));
  const items = cards.getAllByRole('listitem');
  expect(items).toHaveLength(5);
  ['Assaulter', 'Survivalist', 'Deathwish', 'Nomad', 'Questmaster'].forEach((name, i) => {
    expect(within(items[i]).getByText(name)).toBeVisible();
  });
  for (const text of ['Survivals / respawns', '25.0%', '2 / 8', 'Tasks completed', '5', '0 missions started']) {
    expect(cards.getByText(text)).toBeVisible();
  }
  expect(screen.queryByText(/Title stats|hasn’t shared|hasn’t confirmed|titles earned|NaN|Infinity/)).toBeNull();
  expect(screen.queryByLabelText('Private career titles')).toBeNull();
  desk.signOut();
  expect(screen.queryByLabelText('Private title stats')).toBeNull();
  expect(screen.queryByText('0 missions started')).toBeNull();
});

test('uses explicit title names only once and separates confirmed titles from other synced stats', async () => {
  ownerDesk([response({ ...linked, player: {
    ...linked.player, careerTitles: ['Quest Master', 'Questmaster', 'Survivalist'],
    actions: { SURVIVAL: 1, DEATH: 4, RESPAWN: 8, 'TASK COMPLETE': 5, 'STARTED MISSION': 2 },
  } })]);
  const earned = within(await screen.findByLabelText('Private career titles'));
  expect(screen.getByText('2 titles earned')).toBeVisible();
  expect(earned.getAllByRole('listitem')).toHaveLength(2);
  for (const text of ['Questmaster', 'Tasks per mission started', '2.5', '5 / 2', 'Survivalist', 'Survivals / deaths', '25.0%', '1 / 4']) {
    expect(earned.getByText(text)).toBeVisible();
  }
  expect(screen.getByText('Title stats')).toBeVisible();
  const other = within(screen.getByLabelText('Private title stats'));
  expect(other.getAllByRole('listitem')).toHaveLength(3);
  expect(other.queryByText(/Questmaster|Survivalist/)).toBeNull();
});

test('prefers explicit controls and deaths even when alternative counters are present', async () => {
  ownerDesk([response({ ...linked, player: {
    ...linked.player, actions: { 'CAPTURE COMPLETE': 4, CAPTURE: 5, CONTROL: 10, RESPAWN: 23, DEATH: 0 },
  } })]);
  const cards = within(await screen.findByLabelText('Private title stats'));
  for (const text of ['Capture to Control', '50.0%', '5 / 10', 'Deaths per game', '0.0', '0 / 6']) {
    expect(cards.getByText(text)).toBeVisible();
  }
});

test('keeps partner-derived ratios and the lifetime link off public profiles', async () => {
  global.fetch.mockResolvedValue(response({
    ...ready, previousGamesPlayed: 13, stats: { gamesPlayed: 7, points: 50 }, actions: { 'CAPTURE COMPLETE': 4, CAPTURE: 5, RESPAWN: 23 },
  }));
  render(<PlayerSkirmeshStats playerId={firstId} />);
  await screen.findByLabelText('Verified USAW actions');
  expect(screen.queryByText(/A previous sync showed/)).toBeNull();
  expect(screen.queryByRole('link', { name: 'View lifetime stats on Skirmesh' })).toBeNull();
  expect(screen.queryByText('Respawns per game')).toBeNull();
  expect(screen.queryByText('Completed captures / capture scans')).toBeNull();
});

test('maps the live partner category names and keeps station events separate', async () => {
  const actions = { RESPAWN: 24, CAPTURE: 1, VISITED: 1, 'ADD RESPAWN': 0 };
  ownerDesk([response({ ...linked, player: { ...linked.player, actions } })]);
  const cards = within(await screen.findByLabelText('Actions from synced games'));
  for (const label of ['Respawns','Captures','Sites visited','ADD RESPAWN','92.31%']) expect(cards.getByText(label)).toBeVisible();
  expect(screen.getByText('1 / 6')).toBeVisible();
  expect(screen.getByText('Respawns per game')).toBeVisible();
  expect(screen.getByText('4.0')).toBeVisible();
});

const gameReport = {
  id: 811, name: 'Demo game', startTime: '2026-12-16T18:01:00Z', endTime: '2026-12-16T18:31:00Z',
  team: 'Blue', points: 11, rank: 2, actions: { Medics: 4, Capture: 2 },
  objectives: 2, assists: 1, impact: 7, locations: [{ name: 'Example corner', count: 2 }], patches: ['objective-mvp'],
};
const reviewed = {
  status: 'linked', callSign: 'Blue Star', wristbands: 2,
  games: [gameReport, { ...gameReport, id: 810, name: 'Previous', points: 8, impact: 6, actions: {}, locations: [], patches: [] }], next: 810,
  missions: [{ period: 'daily', name: 'Capture 2', count: 2, target: 2 }],
  bests: { points: 11, objectives: 2, rank: 2 },
};
test('private game reports are opt-in, paged, and removed on sign-out', async () => {
  const desk = ownerDesk([
    response({ ...linked, player: { ...linked.player, wristbands: 2 } }),
    response(reviewed),
    response({ ...reviewed, games: [{ ...gameReport, id: 809, name: 'Earlier game' }], next: null }),
  ]);
  expect(await screen.findByText('2 linked wristbands')).toBeVisible();
  expect(desk.requests()).toEqual(['GET']);
  fireEvent.click(screen.getByText('My Skirmesh games'));
  fireEvent.click(await screen.findByText('Demo game'));
  expect(screen.getByText('Example corner')).toBeVisible();
  expect(screen.getByText('Respawns')).toBeVisible();
  expect(screen.getByText('Objective MVP')).toBeVisible();
  expect(screen.getByText('+3 pts · +1 impact')).toBeVisible();
  expect(screen.getByText('Today · Capture 2')).toBeVisible();
  click('Older games');
  expect(await screen.findByText('Earlier game')).toBeVisible();
  expect(desk.privateRequests[2][0]).toBe('https://app.usairsoftfield.com/api/skirmesh/history?before=810');
  expect(desk.privateRequests[2][1]).toMatchObject({
    headers: { Authorization: 'Bearer fixture' }, cache: 'no-store', credentials: 'omit', redirect: 'error',
  });
  desk.signOut();
  expect(screen.queryByText('2 linked wristbands')).toBeNull();
  expect(screen.queryByText('Example corner')).toBeNull();
  expect(screen.queryByText('Earlier game')).toBeNull();
});

test('a changed callsign including case never exposes a previous or mismatched report', async () => {
  ownerDesk([response(linked), response({ ...reviewed, callSign: 'Blue star' })]);
  fireEvent.click(await screen.findByText('My Skirmesh games'));
  expect(await screen.findByText(/Couldn’t load your games/)).toBeVisible();
  expect(screen.queryByText('Demo game')).toBeNull();
});

test('the report shortcut opens a linked report instead of callsign setup and drops a late read on logout', async () => {
  const original = window.location.href;
  try {
    window.history.replaceState(null, '', '/account?section=skirmesh&reports=1');
    let resolve;
    const desk = ownerDesk([response(linked), new Promise(done => { resolve = done; })]);
    expect(await screen.findByText('Loading your games…')).toBeVisible();
    expect(screen.queryByRole('button', { name: 'Find callsign' })).toBeNull();
    expect(desk.privateRequests[1][0]).toBe('https://app.usairsoftfield.com/api/skirmesh/history');
    desk.signOut();
    expect(desk.privateRequests[1][1].signal.aborted).toBe(true);
    await act(async () => resolve(response(reviewed)));
    expect(screen.queryByText('Demo game')).toBeNull();
  } finally {
    window.history.replaceState(null, '', original);
  }
});
