import React from 'react';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import AdminFieldCheckIn from './AdminFieldCheckIn';
import { StaffCardScanner } from './StaffCardScanner';

jest.mock('./StaffCardScanner', () => ({ StaffCardScanner: jest.fn() }));
jest.mock('./MemberWaiverSync', () => () => null);
jest.mock('./DeskWaiting', () => () => null);
// Keep the independent 1.5s arrival poll from consuming the desk's scripted responses.
jest.mock('./PartyArrivalQueue', () => () => null);

beforeEach(() => { StaffCardScanner.mockReturnValue(null); });

const date = '2026-11-16';
const estimates = { unrated: 100, limited: 95, regular: 108, veteran: 125, elite: 155 };
const initialRoster = {
  date, counts: { camo: 1, solid: 1, total: 2 },
  balance: {
    camo: { elite: 1, veteran: 0, regular: 0, limited: 0, unrated: 0, strength: 155 },
    solid: { elite: 0, veteran: 0, regular: 1, limited: 0, unrated: 0, strength: 108 },
  },
  classifications: {
    camo: { a: 1, b: 0, c: 0, d: 0, unrated: 0 },
    solid: { a: 0, b: 0, c: 1, d: 0, unrated: 0 },
  },
  players: [],
};
const guest = {
  waiverStatus: 'signed', playerId: 'guest:field', displayName: 'Field Guest', membershipStatus: 'guest', side: null,
  experienceBand: 'unrated', assignedExperienceBand: null, balanceScore: 100,
  classificationBand: 'unrated', assignedClassificationBand: null, gamesLogged: 0,
  canSetExperience: true, experienceOptions: estimates,
};
const checkedInPlayer = {
  playerId: 'RegisteredMember1', displayName: 'Registered Member', membershipStatus: 'active',
  experienceBand: 'elite', balanceScore: 150, side: 'camo', revision: 1,
  classificationBand: 'a', gamesLogged: 300,
};
const versionedRoster = { ...initialRoster, rosterVersion: 'initial', players: [checkedInPlayer] };
const emptyTierCounts = { a: 0, b: 0, c: 0, d: 0, unrated: 0 };
const emptyStrength = { elite: 0, veteran: 0, regular: 0, limited: 0, unrated: 0, strength: 0 };
const clearedRoster = {
  date, rosterVersion: 'after-reset', counts: { camo: 0, solid: 0, total: 0 }, players: [], clearedCount: 2,
  balance: { camo: emptyStrength, solid: emptyStrength },
  classifications: { camo: emptyTierCounts, solid: emptyTierCounts },
};

test('puts both intake actions first and focuses the chosen field without submitting a check-in', async () => {
  let finishSearch;
  const request = jest.fn().mockResolvedValueOnce(versionedRoster)
    .mockImplementationOnce(() => new Promise(resolve => { finishSearch = resolve; }));
  render(<AdminFieldCheckIn request={request} />);
  await screen.findByText('2 checked in');
  const actions = screen.getByRole('group', { name: 'Player check-in options' });
  const find = within(actions).getByRole('button', { name: 'Find a member', pressed: true });
  const create = within(actions).getByRole('button', { name: 'Create a walk-in', pressed: false });
  const member = screen.getByRole('searchbox', { name: 'Member name, ID or card link' });
  const sections = screen.getByRole('navigation', { name: 'Check-in sections' });
  expect(actions.compareDocumentPosition(sections) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  expect(screen.queryByRole('textbox', { name: 'Player name or callsign' })).toBeNull();
  fireEvent.click(find);
  expect(member).toHaveFocus();
  fireEvent.change(member, { target: { value: 'Harper' } });
  fireEvent.click(create);
  const guestName = screen.getByRole('textbox', { name: 'Player name or callsign' });
  expect(guestName).toHaveFocus();
  expect(create).toHaveAttribute('aria-pressed', 'true');
  expect(member).not.toBeVisible();
  fireEvent.change(guestName, { target: { value: 'Wolf' } });
  fireEvent.click(find);
  expect(member).toHaveFocus();
  expect(member).toHaveValue('Harper');
  expect(request).toHaveBeenCalledTimes(1);

  fireEvent.click(screen.getByRole('button', { name: 'Search members' }));
  expect(create).toBeDisabled();
  fireEvent.click(create);
  await act(async () => { finishSearch({ date, matches: [checkedInPlayer] }); });
  const matches = screen.getByRole('list', { name: 'Matching players' });
  expect(member.compareDocumentPosition(matches) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  expect(matches.compareDocumentPosition(sections) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  fireEvent.click(create);
  expect(guestName).toHaveFocus();
  expect(guestName).toHaveValue('Wolf');
  expect(matches).not.toBeInTheDocument();
  expect(request).toHaveBeenCalledTimes(2);
});

test('opening a member from the roster in walk-in mode returns to member intake and focuses their details', async () => {
  const request = jest.fn().mockResolvedValueOnce(versionedRoster)
    .mockResolvedValueOnce({ ...versionedRoster, player: checkedInPlayer });
  render(<AdminFieldCheckIn request={request} />);
  const roster = await screen.findByRole('list', { name: 'Checked-in players' });
  fireEvent.click(screen.getByRole('button', { name: 'Create a walk-in' }));
  fireEvent.click(within(roster).getByRole('button', { name: /^Registered Member/ }));
  const member = await screen.findByRole('heading', { name: checkedInPlayer.displayName });
  expect(member).toHaveFocus();
  expect(screen.queryByText(/Suggested side/)).not.toBeInTheDocument();
  expect(screen.queryByLabelText('Preferred side')).not.toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Find a member', pressed: true })).toBeVisible();
  expect(screen.getByRole('searchbox', { name: 'Member name, ID or card link' })).toBeVisible();
});

test('honors a preference on an even field without saving or carrying it to the next player', async () => {
  const roster = { ...clearedRoster, rosterVersion: 'one' };
  const first = { ...guest, playerId: 'guest:first', displayName: 'First arrival' };
  const second = { ...guest, playerId: 'guest:second', displayName: 'Next arrival' };
  const request = jest.fn().mockResolvedValueOnce(roster)
    .mockResolvedValueOnce({ ...roster, player: first })
    .mockResolvedValueOnce({ ...roster, player: second });
  render(<AdminFieldCheckIn request={request} />);
  await screen.findByText('0 checked in');
  fireEvent.click(screen.getByRole('button', { name: 'Create a walk-in' }));
  fireEvent.change(screen.getByLabelText('Player name or callsign'), { target: { value: first.displayName } });
  fireEvent.click(screen.getByRole('button', { name: 'Continue' }));
  const preference = await screen.findByLabelText('Preferred side');
  expect(preference).toHaveValue('');
  fireEvent.change(preference, { target: { value: 'camo' } });
  expect(screen.getByText('Suggested side · Camo · honors the requested side')).toBeVisible();
  expect(screen.getByText('After check-in · Camo 1 · Solid 0')).toBeVisible();
  expect(screen.getByRole('button', { name: 'Check in as Solid' })).toBeEnabled();
  expect(request).toHaveBeenCalledTimes(2);
  fireEvent.click(screen.getByRole('button', { name: 'Back to search' }));
  fireEvent.click(screen.getByRole('button', { name: 'Create a walk-in' }));
  fireEvent.change(screen.getByLabelText('Player name or callsign'), { target: { value: second.displayName } });
  fireEvent.click(screen.getByRole('button', { name: 'Continue' }));
  expect(await screen.findByLabelText('Preferred side')).toHaveValue('');
  expect(screen.getByText('Staff can choose either side.')).toBeVisible();
  expect(request).toHaveBeenCalledTimes(3);
});

test('refreshing a pending arrival already admitted at another desk shows the saved side', async () => {
  const admitted = { ...guest, side: 'solid', revision: 1 };
  const request = jest.fn().mockResolvedValueOnce(clearedRoster)
    .mockResolvedValueOnce({ ...clearedRoster, player: guest })
    .mockResolvedValueOnce({ ...clearedRoster, counts: { camo: 0, solid: 1, total: 1 }, players: [admitted] });
  render(<AdminFieldCheckIn request={request} />);
  await screen.findByText('0 checked in');
  fireEvent.click(screen.getByRole('button', { name: 'Create a walk-in' }));
  fireEvent.change(screen.getByLabelText('Player name or callsign'), { target: { value: guest.displayName } });
  fireEvent.click(screen.getByRole('button', { name: 'Continue' }));
  await screen.findByLabelText('Preferred side');
  fireEvent.click(screen.getByRole('button', { name: 'Refresh', exact: true }));
  expect(await screen.findByText('Checked in · Solid')).toBeVisible();
  expect(screen.queryByRole('button', { name: /Check in as/ })).not.toBeInTheDocument();
  expect(screen.queryByText(/Suggested side/)).not.toBeInTheDocument();
  expect(request).toHaveBeenCalledTimes(3);
});

test('shows the checked-in walk-on experience while keeping the separate logged-game tier', async () => {
  const saved = { ...guest, side: 'solid', experienceBand: 'veteran', balanceScore: 125, revision: 1 };
  const withGuest = {
    ...initialRoster,
    rosterVersion: 'initial',
    counts: { camo: 1, solid: 2, total: 3 },
    balance: {
      ...initialRoster.balance,
      solid: { ...initialRoster.balance.solid, veteran: 1, strength: 233 },
    },
    classifications: {
      ...initialRoster.classifications,
      solid: { ...initialRoster.classifications.solid, unrated: 1 },
    },
  };
  const request = jest.fn()
    .mockResolvedValueOnce(versionedRoster)
    .mockResolvedValueOnce({ ...versionedRoster, player: guest })
    .mockResolvedValueOnce({ ...withGuest, players: [saved], player: saved, outcome: 'checked-in' })
    .mockResolvedValueOnce({ ...versionedRoster, players: [{ ...saved, side: 'camo' }], player: { ...saved, side: 'camo', revision: 2 }, outcome: 'reassigned' });

  render(<AdminFieldCheckIn request={request} />);
  await screen.findByText('2 checked in');
  fireEvent.click(screen.getByRole('button', { name: 'Create a walk-in' }));
  fireEvent.change(screen.getByLabelText('Player name or callsign'), { target: { value: 'Field Guest' } });
  fireEvent.click(screen.getByRole('button', { name: 'Continue' }));

  const assessment = await screen.findByLabelText('Walk-on experience');
  expect(request.mock.calls[1][1].body).toEqual({ action: 'guestPreview', displayName: 'Field Guest' });
  expect(screen.getByText('0 games logged')).toBeTruthy();
  fireEvent.change(assessment, { target: { value: 'veteran' } });
  expect(screen.getByText('Suggested side · Camo · closer estimated team strength')).toBeTruthy();

  fireEvent.click(screen.getByRole('button', { name: 'Check in as Solid' }));
  await screen.findByText('Field Guest checked in as Solid.');
  expect(request.mock.calls[2][1].body).toEqual({
    action: 'guestCheckIn', date, side: 'solid', displayName: 'Field Guest', experienceBand: 'veteran', rosterVersion: 'initial',
  });
  expect(within(screen.getByRole('list', { name: 'Checked-in players' })).getByText('Walk-on · Experience: Experienced')).toBeVisible();
  expect(screen.getByText('Logged-game tier · Unrated')).toBeVisible();
  expect(screen.getByRole('progressbar', { name: 'Solid estimated strength share' })).toHaveValue(60);

  fireEvent.click(screen.getByRole('button', { name: 'Move to Camo' }));
  await screen.findByText('Field Guest moved to Camo.');
  expect(request.mock.calls[3][1].body).toEqual({
    action: 'reassign', date, side: 'camo', playerId: guest.playerId, revision: 1, experienceBand: 'veteran', rosterVersion: 'initial',
  });
});

test('saves an existing walk-on’s experience on the same side and retains it after refreshing the roster', async () => {
  const checkedIn = { ...guest, side: 'solid', revision: 1, assignedExperienceBand: 'unrated' };
  const saved = { ...checkedIn, experienceBand: 'elite', assignedExperienceBand: 'elite', balanceScore: 155, revision: 2 };
  const before = { ...versionedRoster, players: [checkedIn] };
  const after = { ...before, players: [saved] };
  const request = jest.fn().mockResolvedValueOnce(before)
    .mockResolvedValueOnce({ ...before, player: checkedIn })
    .mockResolvedValueOnce({ ...after, player: saved, outcome: 'updated' })
    .mockResolvedValueOnce(after);
  render(<AdminFieldCheckIn request={request} />);
  const roster = within(await screen.findByRole('list', { name: 'Checked-in players' }));
  fireEvent.click(roster.getByRole('button', { name: /Field Guest.*Experience: No estimate/ }));
  fireEvent.change(await screen.findByLabelText('Walk-on experience'), { target: { value: 'elite' } });
  expect(roster.getByText('Walk-on · Experience: No estimate')).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: 'Save experience' }));
  await screen.findByText('Walk-on experience saved for Field Guest.');
  expect(request.mock.calls[2][1].body).toEqual({ action: 'reassign', playerId: guest.playerId,
    revision: 1, rosterVersion: 'initial', date, side: 'solid', experienceBand: 'elite' });
  expect(roster.getByText('Walk-on · Experience: Highly experienced')).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: 'Refresh' }));
  await waitFor(() => expect(screen.getByRole('button', { name: 'Refresh' })).toBeEnabled());
  expect(request).toHaveBeenCalledTimes(4);
  expect(roster.getByText('Walk-on · Experience: Highly experienced')).toBeVisible();
});

test('recent check-ins and search matches show their individual waiver status', async () => {
  const matches = [
    { playerId: 'registered-one', displayName: 'Sam Lee', waiverStatus: 'signed' },
    { playerId: 'registered-two', displayName: 'Sam Lane', waiverStatus: 'missing' },
  ];
  const request = jest.fn().mockResolvedValueOnce(versionedRoster)
    .mockResolvedValueOnce({ date, matches });
  render(<AdminFieldCheckIn request={request} />);
  const roster = await screen.findByRole('list', { name: 'Checked-in players' });
  expect(within(roster).getByText('Verification pending')).toBeVisible();
  const search = screen.getByRole('search', { name: 'Member search' });
  fireEvent.change(within(search).getByRole('searchbox', { name: 'Member name, ID or card link' }), { target: { value: 'Sam' } });
  fireEvent.click(screen.getByRole('button', { name: 'Search members' }));
  const results = await screen.findByRole('list', { name: 'Matching players' });
  expect(within(results).getByRole('button', { name: /Sam Lee.*Waiver verified/ })).toBeVisible();
  expect(within(results).getByRole('button', { name: /Sam Lane.*Waiver needed/ })).toBeVisible();
});

test('opens staff check-in from a connected member ID, a legacy printed name or an official card link', async () => {
  const playerId = 'Wi23kdJBktOzimVScc29CA728S4k';
  const cardToken = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdef';
  const player = {
    playerId, displayName: 'Registered Member', membershipStatus: 'active',
    experienceBand: 'elite', balanceScore: 150, side: null,
    classificationBand: 'a', gamesLogged: 300,
  };
  const request = jest.fn()
    .mockResolvedValueOnce(initialRoster)
    .mockResolvedValue({ ...initialRoster, player });

  render(<AdminFieldCheckIn request={request} />);
  await screen.findByText('2 checked in');
  expect(screen.queryByRole('button', { name: 'Clear players' })).not.toBeInTheDocument();
  const input = screen.getByLabelText('Member name, ID or card link');
  const search = screen.getByRole('button', { name: 'Search members' });

  fireEvent.change(input, { target: { value: ']C0' + playerId } });
  fireEvent.click(search);
  const selection = (await screen.findByRole('heading', { name: 'Registered Member' })).closest('section');
  expect(within(selection).getByText('A Tier')).toBeTruthy();
  expect(within(selection).getByText('300 games logged')).toBeTruthy();
  expect(within(selection).getByText('Suggested side · Solid · closer estimated team strength')).toBeTruthy();
  expect(request.mock.calls[1][1].body).toEqual({ action: 'lookup', includeBalance: true, playerId });

  fireEvent.change(input, { target: { value: 'https://app.usairsoftfield.com/#verify/' + cardToken } });
  fireEvent.click(search);
  await screen.findByRole('heading', { name: 'Registered Member' });
  expect(request.mock.calls[2][1].body).toEqual({ action: 'lookup', includeBalance: true, cardToken });
  for (const [value, expected] of [
    [']C0FoxRiver', { barcodeValue: 'FoxRiver' }],
    ['https://www.usairsoftfield.com/profilelookup/' + playerId, { playerId }],
  ]) {
    fireEvent.change(input, { target: { value } });
    fireEvent.click(search);
    await screen.findByRole('heading', { name: 'Registered Member' });
    expect(request.mock.calls.at(-1)[1].body).toEqual({ action: 'lookup', includeBalance: true, ...expected });
  }
  const scanner = StaffCardScanner.mock.calls.at(-1)[0];
  expect(scanner.verifyLegacyCards).toBe(true);
  await act(async () => { scanner.onScan({ barcodeValue: 'FoxRiver' }); });
  expect(request.mock.calls.at(-1)[1].body).toEqual({ action: 'lookup', includeBalance: true, barcodeValue: 'FoxRiver', deskScan: true });

});

test('shows the five official tier ranges and leaves an unverified prior check-in out of those counts', async () => {
  const priorCheckIn = {
    playerId: 'PreviousMember', displayName: 'Previous Member', membershipStatus: 'active', side: 'camo',
    experienceBand: 'elite', balanceScore: 155, classificationBand: null, gamesLogged: null,
  };
  const request = jest.fn().mockResolvedValue({
    ...initialRoster,
    classifications: {
      ...initialRoster.classifications,
      camo: { a: 0, b: 0, c: 0, d: 0, unrated: 0 },
    },
    players: [priorCheckIn],
  });
  render(<AdminFieldCheckIn request={request} />);
  await screen.findByText('1 player without a verified tier');

  const camo = screen.getByRole('heading', { name: 'Camo' }).closest('section');
  expect(within(camo).getAllByRole('term').map(term => term.textContent))
    .toEqual(['A Tier', 'B Tier', 'C Tier', 'D Tier', 'Unrated']);
  expect(within(camo).getAllByRole('definition').map(definition => definition.textContent))
    .toEqual(['0', '0', '0', '0', '0']);
  fireEvent.click(screen.getByText('How team balance works'));
  expect(screen.getByText(/Unrated has 0 logged games/)).toHaveTextContent(
    'D Tier covers 1–99, C Tier 100–199, B Tier 200–299, and A Tier 300 or more.',
  );
  expect(screen.getByText('Membership active · Classification unavailable')).toBeTruthy();
});

test('requires confirmation to clear players and restores focus when cancelled', async () => {
  const request = jest.fn().mockResolvedValueOnce(versionedRoster);
  render(<AdminFieldCheckIn request={request} />);

  const trigger = await screen.findByRole('button', { name: 'Clear players' });
  fireEvent.click(trigger);
  const confirmation = screen.getByRole('region', { name: 'Clear today’s check-ins?' });
  expect(confirmation).toHaveAccessibleDescription(/every Camo and Solid check-in for today/);
  const cancel = within(confirmation).getByRole('button', { name: 'Cancel' });
  expect(cancel).toHaveFocus();
  expect(request).toHaveBeenCalledTimes(1);

  fireEvent.click(cancel);
  expect(screen.queryByRole('region', { name: 'Clear today’s check-ins?' })).not.toBeInTheDocument();
  expect(trigger).toHaveFocus();
  expect(screen.getByText('2 checked in')).toBeInTheDocument();
  expect(request).toHaveBeenCalledTimes(1);
});

test('clears both sides and the current lookup without letting an older refresh restore players', async () => {
  let finishRefresh;
  const pendingRefresh = new Promise(resolve => { finishRefresh = resolve; });
  const request = jest.fn()
    .mockResolvedValueOnce(versionedRoster)
    .mockResolvedValueOnce({ ...versionedRoster, player: checkedInPlayer })
    .mockReturnValueOnce(pendingRefresh)
    .mockResolvedValueOnce(clearedRoster);
  render(<AdminFieldCheckIn request={request} />);

  const trigger = await screen.findByRole('button', { name: 'Clear players' });
  const input = screen.getByLabelText('Member name, ID or card link');
  fireEvent.change(input, { target: { value: 'Registered Member' } });
  fireEvent.click(screen.getByRole('button', { name: 'Search members' }));
  await screen.findByRole('heading', { name: checkedInPlayer.displayName });
  fireEvent.click(screen.getByRole('button', { name: 'Create a walk-in' }));
  const walkOn = screen.getByLabelText('Player name or callsign');
  fireEvent.change(walkOn, { target: { value: 'A draft walk-on' } });
  fireEvent.click(screen.getByRole('button', { name: 'Refresh' }));
  fireEvent.click(trigger);
  fireEvent.click(screen.getByRole('button', { name: 'Clear check-ins' }));

  await screen.findByText('Cleared 2 check-ins for today.');
  expect(request.mock.calls[3][1].body).toEqual({ action: 'clearPlayers', date, rosterVersion: 'initial' });
  await act(async () => { finishRefresh(versionedRoster); });

  expect(screen.getByText('No players have checked in today.')).toBeInTheDocument();
  expect(screen.getByText('0 checked in')).toBeInTheDocument();
  expect(screen.getAllByText('0 players')).toHaveLength(2);
  expect(screen.getAllByRole('definition').map(definition => definition.textContent)).toEqual(Array(10).fill('0'));
  expect(screen.queryByText(checkedInPlayer.displayName)).not.toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Clear players' })).not.toBeInTheDocument();
  expect(input).toHaveValue('');
  expect(walkOn).toHaveValue('');
  expect(input).toHaveFocus();
});

test('shows the current roster after a stale clear and requires a new confirmation', async () => {
  const newPlayer = { ...checkedInPlayer, playerId: 'RegisteredMember2', displayName: 'New Check-in', side: 'solid' };
  const currentRoster = { ...versionedRoster, rosterVersion: 'other-reset', players: [newPlayer] };
  const failure = Object.assign(new Error('Another device cleared the roster.'), { status: 409, data: currentRoster });
  const request = jest.fn()
    .mockResolvedValueOnce(versionedRoster)
    .mockRejectedValueOnce(failure)
    .mockResolvedValueOnce(clearedRoster);
  render(<AdminFieldCheckIn request={request} />);

  fireEvent.click(await screen.findByRole('button', { name: 'Clear players' }));
  fireEvent.click(screen.getByRole('button', { name: 'Clear check-ins' }));
  expect(await screen.findByRole('alert')).toHaveTextContent('Another device cleared the roster.');
  expect(screen.getByText(newPlayer.displayName)).toBeInTheDocument();
  expect(screen.queryByText(checkedInPlayer.displayName)).not.toBeInTheDocument();
  expect(screen.queryByRole('region', { name: 'Clear today’s check-ins?' })).not.toBeInTheDocument();
  expect(request).toHaveBeenCalledTimes(2);

  fireEvent.click(screen.getByRole('button', { name: 'Clear players' }));
  fireEvent.click(screen.getByRole('button', { name: 'Clear check-ins' }));
  await screen.findByText('0 checked in');
  expect(request.mock.calls[2][1].body).toEqual({ action: 'clearPlayers', date, rosterVersion: 'other-reset' });
});

test('loads the current board when a reset races a lookup', async () => {
  const failure = Object.assign(new Error('The roster was cleared. Look up the player again.'), {
    status: 409, data: clearedRoster,
  });
  const request = jest.fn().mockResolvedValueOnce(versionedRoster).mockRejectedValueOnce(failure);
  render(<AdminFieldCheckIn request={request} />);
  await screen.findByText(checkedInPlayer.displayName);

  fireEvent.click(screen.getByRole('button', { name: /^Registered Member/ }));
  expect(await screen.findByRole('alert')).toHaveTextContent('The roster was cleared. Look up the player again.');
  expect(screen.getByText('0 checked in')).toBeInTheDocument();
  expect(screen.queryByText(checkedInPlayer.displayName)).not.toBeInTheDocument();
});

test.each(['veteran', 'unrated'])('keeps an explicit %s walk-on estimate through waiver lookup and admission', async band => {
  const request = jest.fn().mockResolvedValueOnce(versionedRoster)
    .mockResolvedValueOnce({ ...versionedRoster, player: { ...guest, experienceBand: 'regular', waiverStatus: 'missing' } })
    .mockResolvedValueOnce({ matches: [{ ref: 'signed-ref', name: 'Jordan Smith', signedAt: Date.now() }] })
    .mockImplementationOnce(async (_, { body }) => ({ ...versionedRoster, player: { ...guest, waiverRef: 'signed-ref',
      experienceBand: body.experienceBand || 'regular' } }))
    .mockResolvedValueOnce({ ...versionedRoster, player: { ...guest, experienceBand: band, side: 'solid' }, outcome: 'checked-in' });
  render(<AdminFieldCheckIn request={request} />);
  await screen.findByText('2 checked in');
  fireEvent.click(screen.getByRole('button', { name: 'Create a walk-in' }));
  fireEvent.change(screen.getByLabelText('Player name or callsign'), { target: { value: 'Field Guest' } });
  fireEvent.click(screen.getByRole('button', { name: 'Continue' }));
  expect(await screen.findByRole('button', { name: 'Check in as Solid' })).toBeDisabled();
  fireEvent.change(screen.getByLabelText('Walk-on experience'), { target: { value: band } });
  fireEvent.change(screen.getByLabelText(/Participant.*(name|waiver)/i), { target: { value: 'Jordan' } });
  fireEvent.click(screen.getByRole('button', { name: 'Find a signed waiver' }));
  fireEvent.click(await screen.findByRole('button', { name: /Jordan Smith/ }));
  expect(await screen.findByText('Waiver verified')).toBeVisible();
  expect(request.mock.calls[3][1].body).toMatchObject({ action: 'guestPreview', displayName: guest.displayName, waiverRef: 'signed-ref', experienceBand: band });
  expect(screen.getByLabelText('Walk-on experience')).toHaveValue(band);
  fireEvent.click(screen.getByRole('button', { name: 'Check in as Solid' }));
  await screen.findByText('Field Guest checked in as Solid.');
  expect(request.mock.calls[4][1].body).toMatchObject({ action: 'guestCheckIn', waiverRef: 'signed-ref', experienceBand: band });
});

const waiverMatch = { ref: 'official-waiver', name: 'Jordan Smith', signedAt: 1700000000000 };

async function chooseWaiver() {
  const input = screen.getByLabelText('Participant name or waiver reference');
  fireEvent.change(input, { target: { value: waiverMatch.name } });
  fireEvent.keyDown(input, { key: 'Enter' });
  fireEvent.click(await screen.findByRole('button', { name: /Jordan Smith ·/ }));
}

test('starts an individual walk-on from a waiver even when no account matches', async () => {
  const pending = { ...guest, displayName: waiverMatch.name, waiverRef: waiverMatch.ref, waiverStatus: 'unavailable', experienceBand: 'regular' };
  const request = jest.fn().mockResolvedValueOnce(initialRoster)
    .mockResolvedValueOnce({ date, matches: [] })
    .mockResolvedValueOnce({ matches: [waiverMatch] })
    .mockResolvedValueOnce({ date, player: pending })
    .mockResolvedValueOnce({ date, player: { ...pending, waiverStatus: 'signed' } })
    .mockResolvedValueOnce({ date, player: { ...pending, waiverStatus: 'signed', side: 'camo' } });
  render(<AdminFieldCheckIn request={request} />);
  await screen.findByText('2 checked in');
  fireEvent.change(screen.getByLabelText('Member name, ID or card link'), { target: { value: waiverMatch.name } });
  fireEvent.click(screen.getByRole('button', { name: 'Search members' }));
  expect(await screen.findByText(/No matching player/)).toBeVisible();
  const field = screen.getByLabelText('Participant name or waiver reference');
  expect(field).toHaveValue(waiverMatch.name);
  expect(field).toHaveFocus();
  fireEvent.click(await screen.findByRole('button', { name: /Jordan Smith ·/ }));
  const selected = await screen.findByRole('region', { name: waiverMatch.name });
  expect(screen.getByRole('button', { name: 'Create a walk-in', pressed: true }).compareDocumentPosition(selected) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  expect(selected.compareDocumentPosition(screen.getByText('Find an arriving group')) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  expect(within(selected).getByText('Verification pending')).toBeVisible();
  expect(within(selected).getByLabelText('Walk-on experience')).toHaveValue('regular');
  expect(within(selected).getByRole('button', { name: 'Check in as Camo' })).toBeDisabled();
  fireEvent.click(within(selected).getByRole('button', { name: 'Retry waiver check' }));
  expect(await screen.findByText('Waiver verified')).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: 'Check in as Camo' }));
  await screen.findByText('Jordan Smith checked in as Camo.');
  expect(request.mock.calls.slice(3).map(([, options]) => options.body)).toEqual([
    { action: 'guestPreview', displayName: waiverMatch.name, waiverRef: waiverMatch.ref },
    { action: 'guestPreview', displayName: waiverMatch.name, waiverRef: waiverMatch.ref },
    { action: 'guestCheckIn', date, side: 'camo', displayName: waiverMatch.name, waiverRef: waiverMatch.ref },
  ]);
});

test('selected member waiver search uses their registered name and keeps their account', async () => {
  const member = { ...checkedInPlayer, legalName: waiverMatch.name, side: null, waiverStatus: 'missing' };
  const request = jest.fn().mockResolvedValueOnce(initialRoster)
    .mockResolvedValueOnce({ date, player: member }).mockResolvedValueOnce({ matches: [waiverMatch] })
    .mockResolvedValueOnce({ date, player: { ...member, waiverStatus: 'signed', waiverRef: waiverMatch.ref } });
  render(<AdminFieldCheckIn request={request} />);
  await screen.findByText('2 checked in');
  const field = screen.getByLabelText('Member name, ID or card link');
  fireEvent.change(field, { target: { value: member.playerId } });
  fireEvent.click(screen.getByRole('button', { name: 'Search members' }));
  expect(await screen.findByLabelText('Participant name or waiver reference')).toHaveValue(waiverMatch.name);
  expect(screen.queryByRole('button', { name: 'Find a waiver' })).toBeNull();
  await chooseWaiver();
  expect(await screen.findByText('Waiver verified')).toBeVisible();
  expect(request.mock.calls[3][1].body).toEqual({ action: 'lookup', includeBalance: true, playerId: member.playerId, waiverRef: waiverMatch.ref });
  fireEvent.change(field, { target: { value: 'A different player' } });
  expect(screen.queryByRole('heading', { name: member.displayName })).toBeNull();
  expect(screen.queryByRole('button', { name: 'Check in as Camo' })).toBeNull();
});

test.each(['guest', 'active'])('links a checked-in %s in place, refreshing the same attendance ID on conflict', async membershipStatus => {
  const seated = { ...checkedInPlayer, playerId: membershipStatus === 'guest' ? 'guest:legacy' : checkedInPlayer.playerId,
    membershipStatus, waiverStatus: 'missing' };
  const failure = Object.assign(new Error('The attendance record changed.'), { status: 409 });
  const request = jest.fn().mockResolvedValueOnce({ ...versionedRoster, players: [seated] })
    .mockResolvedValueOnce({ ...versionedRoster, player: seated })
    .mockResolvedValueOnce({ matches: [waiverMatch] }).mockRejectedValueOnce(failure)
    .mockResolvedValueOnce({ ...versionedRoster, player: { ...seated, revision: 2 } })
    .mockResolvedValueOnce({ matches: [waiverMatch] })
    .mockResolvedValueOnce({ ...versionedRoster, player: { ...seated, revision: 3, waiverStatus: 'signed' } });
  render(<AdminFieldCheckIn request={request} />);
  fireEvent.click(await screen.findByRole('button', { name: /^Registered Member/ }));
  await screen.findByRole('heading', { name: seated.displayName });
  await chooseWaiver();
  expect(await screen.findByRole('alert')).toHaveTextContent('The attendance record changed.');
  expect(request.mock.calls[4][1].body).toEqual({ action: 'lookup', includeBalance: true, playerId: seated.playerId });
  await chooseWaiver();
  expect(await screen.findByText('Waiver linked to ' + seated.displayName + '.')).toBeVisible();
  expect(request.mock.calls[6][1].body).toEqual({ action: 'linkPlayerWaiver', playerId: seated.playerId,
    date, rosterVersion: 'initial', revision: 2, waiverRef: waiverMatch.ref });
  expect(within(screen.getByRole('region', { name: seated.displayName })).getByText('Checked in · Camo')).toBeVisible();
  expect(request.mock.calls.some(([, options]) => ['guestPreview', 'reassign', 'guestCheckIn', 'checkIn'].includes(options.body?.action))).toBe(false);
});

test('edits a checked-in walk-on in place and starts the next player without leaving the desk', async () => {
  const saved = { ...guest, side: 'solid', revision: 3 };
  const renamed = { ...saved, displayName: 'River Fox', revision: 4 };
  const request = jest.fn().mockResolvedValueOnce({ ...versionedRoster, players: [saved] })
    .mockResolvedValueOnce({ ...versionedRoster, player: saved })
    .mockResolvedValueOnce({ ...versionedRoster, players: [renamed], player: renamed });
  render(<AdminFieldCheckIn request={request} />);
  const roster = await screen.findByRole('list', { name: 'Checked-in players' });
  fireEvent.click(within(roster).getByRole('button', { name: /^Field Guest/ }));
  fireEvent.click(await screen.findByText('Edit walk-on name'));
  fireEvent.change(screen.getByLabelText('Walk-on name or callsign'), { target: {value:'River Fox'} });
  fireEvent.click(screen.getByRole('button', { name:'Save walk-on name' }));
  await screen.findByText('Walk-on name saved.');
  expect(request.mock.calls[2][1].body).toEqual({ action:'renameWalkOn', date, playerId:saved.playerId, revision:3, rosterVersion:'initial', displayName:'River Fox' });
  expect(within(roster).getByText('River Fox')).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name:'Check in next player' }));
  expect(screen.getByLabelText('Member name, ID or card link')).toHaveFocus();
  expect(screen.queryByRole('region', { name:'River Fox' })).toBeNull();
});

test('queues a standard package only after a signed walk-on check-in and stays at the desk', async () => {
  const saved = { ...guest, playerId: 'guest:' + 'ab'.repeat(32), side: 'solid', revision: 1 };
  const request = jest.fn().mockResolvedValueOnce(versionedRoster)
    .mockResolvedValueOnce({ ...versionedRoster, player: guest })
    .mockRejectedValueOnce(new Error('Check-in interrupted'))
    .mockResolvedValueOnce({ ...versionedRoster, player: saved, players: [saved], outcome: 'checked-in', rentalPackage: 'standard' });
  const original = Object.getOwnPropertyDescriptor(window, 'location');
  const assign = jest.fn();
  Object.defineProperty(window, 'location', { configurable: true, value: { ...window.location, assign } });
  try {
    render(<AdminFieldCheckIn request={request} />);
    await screen.findByText('2 checked in');
    fireEvent.click(screen.getByRole('button', { name: 'Create a walk-in' }));
    expect(screen.getByRole('textbox', { name: 'Player name or callsign' })).toHaveFocus();
    fireEvent.change(screen.getByLabelText('Player name or callsign'), { target: { value: guest.displayName } });
    fireEvent.click(screen.getByRole('button', { name: 'Continue with rental' }));
    const rental = within(await screen.findByRole('group', { name: 'Rental package?' }));
    expect(rental.getByRole('radio', { name: 'Yes' })).toBeChecked();
    expect(rental.getByText(/Rental gun, vest with 2 magazines and a loader, and mask/)).toBeVisible();
    const submit = screen.getByRole('button', { name: 'Check in as Solid' });
    fireEvent.click(submit);
    await screen.findByText('Check-in interrupted');
    expect(screen.queryByText(/sent to Rental Pick Up/)).toBeNull();
    expect(rental.getByRole('radio', { name: 'Yes' })).toBeChecked();
    expect(assign).not.toHaveBeenCalled();
    fireEvent.click(submit);
    const link = await screen.findByRole('link', { name: 'Open rental form' });
    const destination = '/admin/rentalform?view=new&walkOn=' + encodeURIComponent(saved.playerId) + '&date=' + date;
    expect(link).toHaveAttribute('href', destination);
    expect(assign).not.toHaveBeenCalled();
    expect(screen.getByText(/Package sent to Rental Pick Up/)).toBeVisible();
    expect(screen.getByRole('button', { name: 'Check in next player' })).toBeVisible();
    expect(screen.queryByRole('group', { name: 'Rental package?' })).toBeNull();
    expect(request.mock.calls[3][1].body).toMatchObject({
      action: 'guestCheckIn', side: 'solid', needsRental: true, rentalPackage: 'standard',
    });
  } finally {
    Object.defineProperty(window, 'location', original);
  }
});

test('the rental handoff is available only on a signed and assigned walk-on', async () => {
  const saved = { ...guest, playerId: 'guest:' + '12'.repeat(32), side: 'camo', revision: 1 };
  const request = jest.fn().mockResolvedValueOnce({ ...versionedRoster, players: [saved] })
    .mockResolvedValueOnce({ ...versionedRoster, player: { ...saved, waiverStatus: 'missing' } })
    .mockResolvedValueOnce({ ...versionedRoster, player: saved });
  render(<AdminFieldCheckIn request={request} />);
  const roster = await screen.findByRole('list', { name: 'Checked-in players' });
  fireEvent.click(within(roster).getByRole('button', { name: /^Field Guest/ }));
  await screen.findByRole('button', { name: 'Retry waiver check' });
  expect(screen.queryByRole('link', { name: 'Open rental form' })).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Retry waiver check' }));
  expect(await screen.findByRole('link', { name: 'Open rental form' })).toHaveAttribute('href',
    '/admin/rentalform?view=new&walkOn=' + encodeURIComponent(saved.playerId) + '&date=' + date);
});

test('a returned player is rechecked once by ID and field day without another check-in', async () => {
  const player = { ...checkedInPlayer, membershipStatus: 'expired', waiverStatus: 'signed' };
  window.history.replaceState(null, '', '/admin/field/check-in?player=' + player.playerId + '&date=' + date);
  try {
    const request = jest.fn().mockResolvedValueOnce(versionedRoster).mockResolvedValueOnce({ ...versionedRoster, player });
    render(<AdminFieldCheckIn request={request} />);
    const region = await screen.findByRole('region', { name: player.displayName });
    expect(within(region).getByRole('link', { name: 'Renew this membership' })).toHaveAttribute('href',
      '/admin/renewal/' + player.playerId + '?from=check-in&date=' + date);
    expect(within(region).getByRole('link', { name: 'Open rental form' })).toHaveAttribute('href',
      '/admin/rentalform?view=new&member=' + player.playerId + '&date=' + date);
    expect(request.mock.calls.map(([,opts])=>opts.body?.action)).toEqual([undefined,'lookup']);
    expect(request.mock.calls[1][1].body.playerId).toBe(player.playerId);
    fireEvent.click(within(region).getByRole('button', { name:'Check in next player' }));
    expect(window.location.search).toBe('');
  } finally { window.history.replaceState(null, '', '/'); }
});

test.each(['wrong day','wrong player'])('rejects a returned player for the %s', async reason => {
  const id = checkedInPlayer.playerId;
  window.history.replaceState(null, '', '/admin/field/check-in?player=' + id + '&date=' + date);
  try {
    const request = jest.fn().mockResolvedValueOnce({ ...versionedRoster, date: reason === 'wrong day' ? '2026-11-17' : date })
      .mockResolvedValueOnce({ ...versionedRoster, player: { ...checkedInPlayer, playerId: 'DifferentMember10' } });
    render(<AdminFieldCheckIn request={request} />);
    expect(await screen.findByRole('alert')).toHaveTextContent(/different field day|could not be confirmed/);
    expect(request).toHaveBeenCalledTimes(reason === 'wrong day' ? 1 : 2);
    expect(screen.queryByRole('button', { name:'Check in next player' })).toBeNull();
  } finally { window.history.replaceState(null, '', '/'); }
});

test('a scanned member sends a package to pickup and leaves the desk ready for another card', async () => {
  const saved = { ...checkedInPlayer, waiverStatus:'signed' };
  const request = jest.fn().mockResolvedValueOnce(versionedRoster)
    .mockResolvedValueOnce({ ...versionedRoster, player: { ...saved, side:null } })
    .mockResolvedValueOnce({ ...versionedRoster, player:saved, outcome:'checked-in', rentalPackage:'standard' });
  const original = Object.getOwnPropertyDescriptor(window, 'location');
  const assign = jest.fn();
  Object.defineProperty(window, 'location', {configurable:true,value:{ ...window.location,assign }});
  try {
    render(<AdminFieldCheckIn request={request} />);
    await screen.findByText('2 checked in');
    act(() => StaffCardScanner.mock.calls.at(-1)[0].onScan({playerId:saved.playerId}));
    expect(await screen.findByRole('radio', {name: 'No'})).toBeChecked();
    const choice = screen.getByRole('radio', {name: 'Yes'});
    fireEvent.click(choice);
    fireEvent.click(screen.getByRole('button',{name:'Check in as Yellow / Camo'}));
    expect(await screen.findByText(/Package sent to Rental Pick Up.*Ready for the next card/)).toBeVisible();
    expect(screen.queryByText(/Barracks for briefing/)).toBeNull();
    expect(assign).not.toHaveBeenCalled();
    expect(request.mock.calls[2][1].body).toMatchObject({ rapid: true, needsRental: true, rentalPackage: 'standard' });
    expect(request.mock.calls.map(([,opts])=>opts.body?.action)).toEqual([undefined,'lookup','checkIn']);
  } finally { Object.defineProperty(window, 'location', original); }
});

test.each(['checked-in','already-checked-in'])('does not claim an unconfirmed package on %s', async outcome => {
  const saved = { ...guest, side: 'camo', revision: 1 };
  const request = jest.fn().mockResolvedValueOnce(versionedRoster)
    .mockResolvedValueOnce({ ...versionedRoster, player: guest })
    .mockResolvedValueOnce({ ...versionedRoster, player: saved, outcome });
  await previewWalkOn(request, true);
  clickButton('Check in as Camo');
  expect(await screen.findByText(/Package unconfirmed/)).toBeVisible();
  expect(screen.queryByText(/sent to Rental Pick Up|Barracks for briefing/)).toBeNull();
});

test('No preserves party gear and never upgrades the request to a package', async () => {
  const saved = { ...guest, side: 'solid', revision: 1 };
  const request = jest.fn().mockResolvedValueOnce(versionedRoster)
    .mockResolvedValueOnce({ ...versionedRoster, player: { ...guest, rentalIntent: 'requested' } })
    .mockResolvedValueOnce({ ...versionedRoster, player: saved, outcome: 'checked-in' });
  await previewWalkOn(request);
  expect(screen.getByRole('radio', { name: 'No' })).toBeChecked();
  expect(screen.getByText(/Gear requested on the party checklist/)).toBeVisible();
  fireEvent.click(screen.getByRole('radio', { name: 'Yes' }));
  fireEvent.click(screen.getByRole('radio', { name: 'No' }));
  clickButton('Check in as Solid');
  await screen.findByText('Field Guest checked in as Solid.');
  expect(request.mock.calls[2][1].body).not.toHaveProperty('rentalPackage');
  expect(request.mock.calls[2][1].body).not.toHaveProperty('needsRental');
  expect(screen.queryByText(/sent to Rental Pick Up|Barracks for briefing/)).toBeNull();
});

test('browser Back from renewal rechecks the selected member before resuming', async () => {
  const player = {...checkedInPlayer,side:null,membershipStatus:'expired',waiverStatus:'signed'};
  const request = jest.fn().mockResolvedValueOnce(versionedRoster)
    .mockResolvedValueOnce({...versionedRoster,player})
    .mockResolvedValueOnce({...versionedRoster,player:{...player,membershipStatus:'active'}});
  render(<AdminFieldCheckIn request={request} />);
  await screen.findByText('2 checked in');
  act(() => StaffCardScanner.mock.calls.at(-1)[0].onScan({playerId:player.playerId}));
  await screen.findByRole('link',{name:'Renew this membership'});
  const show = new Event('pageshow');
  Object.defineProperty(show,'persisted',{value:true});
  act(() => { window.dispatchEvent(show); });
  await screen.findByText('Membership active', {selector:'span'});
  expect(screen.queryByRole('link',{name:'Renew this membership'})).toBeNull();
  expect(request.mock.calls.slice(1).map(([,opts])=>opts.body)).toEqual([
    {action:'lookup',includeBalance:true,playerId:player.playerId,deskScan:true},
    {action:'lookup',includeBalance:true,playerId:player.playerId},
  ]);
});

const rosterGuest = { ...guest, playerId: 'guest:' + 'a'.repeat(64), side: 'solid', revision: 3 };
const mixedRoster = { ...versionedRoster, players: [checkedInPlayer, rosterGuest] };

const rentalGuest = { ...rosterGuest, checkedInAt: date + 'T19:00:00.000Z' };
const rentalMember = { ...checkedInPlayer, checkedInAt: date + 'T19:30:00.000Z', waiverStatus: 'signed' };
const packageRoster = { ...mixedRoster, players: [rentalGuest, rentalMember] };

test('sends a missed walk-on package from the roster once and restores the button after removal at pickup', async () => {
  let finish;
  const request = jest.fn().mockResolvedValueOnce(packageRoster)
    .mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }))
    .mockResolvedValueOnce(packageRoster);
  render(<AdminFieldCheckIn request={request} />);
  const roster = within(await screen.findByRole('list', { name: 'Checked-in players' }));
  const name = 'Add rental package for Field Guest';
  const add = roster.getByRole('button', { name });
  fireEvent.click(add);
  expect(add).toBeDisabled();
  fireEvent.click(add);
  const { playerId, checkedInAt } = rentalGuest;
  expect(request.mock.calls[1][1].body).toEqual({ action: 'addRentalPackage', playerId, date, checkedInAt });
  await act(async () => finish({ date, playerId, checkedInAt, rentalPackage: 'standard', alreadyRequested: false }));
  expect(request).toHaveBeenCalledTimes(2);
  expect(roster.getByText('Package waiting at Rental Pick Up')).toBeVisible();
  expect(roster.queryByRole('button', { name })).toBeNull();
  expect(screen.getByText('2 checked in')).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: 'Refresh' }));
  expect(await roster.findByRole('button', { name })).toBeEnabled();
});

test.each([false, true])('adds a member package after a saved check-in (rapid scan %s) and respects issued gear', async rapid => {
  const { playerId, checkedInAt } = rentalMember;
  const issued = { ...rentalMember, rentalStatus: 'issued' };
  const request = jest.fn().mockResolvedValueOnce(packageRoster)
    .mockResolvedValueOnce({ ...packageRoster, player: rentalMember })
    .mockResolvedValueOnce({ date, playerId, checkedInAt, rentalPackage: 'standard', alreadyRequested: true })
    .mockResolvedValueOnce({ ...packageRoster, players: [rentalGuest, issued] });
  render(<AdminFieldCheckIn request={request} />);
  const roster = within(await screen.findByRole('list', { name: 'Checked-in players' }));
  if (rapid) act(() => StaffCardScanner.mock.calls.at(-1)[0].onScan({ playerId }));
  else fireEvent.click(roster.getByRole('button', { name: /^Registered Member/ }));
  fireEvent.click(await screen.findByRole('button', { name: 'Add rental package' }));
  expect(await screen.findByText(/already has a package in Rental Pick Up/)).toBeVisible();
  expect(request.mock.calls[2][1].body).toEqual({ action: 'addRentalPackage', playerId, date, checkedInAt });
  expect(screen.queryByRole('button', { name: 'Add rental package' })).toBeNull();
  if (!rapid) expect(screen.getByRole('link', { name: 'Open rental form' })).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: 'Refresh' }));
  expect(await roster.findByText('Gear picked up')).toBeVisible();
  expect(screen.queryByText('Package waiting at Rental Pick Up')).toBeNull();
  expect(roster.queryByRole('button', { name: 'Add rental package for Registered Member' })).toBeNull();
});

test('rejects a mismatched package confirmation and never offers a package without a current signed waiver', async () => {
  const roster = { ...packageRoster, players: [rentalGuest, { ...rentalMember, waiverStatus: 'missing' }] };
  const request = jest.fn().mockResolvedValueOnce(roster)
    .mockResolvedValueOnce({ date, playerId: rentalGuest.playerId, checkedInAt: rentalMember.checkedInAt, rentalPackage: 'standard' })
    .mockResolvedValueOnce(roster);
  render(<AdminFieldCheckIn request={request} />);
  const add = await screen.findByRole('button', { name: 'Add rental package for Field Guest' });
  expect(screen.queryByRole('button', { name: 'Add rental package for Registered Member' })).toBeNull();
  fireEvent.click(add);
  expect(await screen.findByText(/Package unconfirmed/)).toBeVisible();
  expect(screen.queryByText('Package waiting at Rental Pick Up')).toBeNull();
  expect(request.mock.calls.map(([, options]) => options.body?.action)).toEqual([undefined, 'addRentalPackage', undefined]);
});

function rosterWithOnly(player, rosterVersion) {
  return { ...clearedRoster, rosterVersion, players: [player], counts: { camo: 0, solid: 0, [player.side]: 1, total: 1 } };
}

test('edits a walk-on directly on the roster without issuing a member lookup or changing sides', async () => {
  const updated = { ...rosterGuest, displayName: 'Blue Fox', revision: 4 };
  const request = jest.fn().mockResolvedValueOnce(mixedRoster)
    .mockResolvedValueOnce({ ...mixedRoster, players: [checkedInPlayer, updated], player: updated, outcome: 'renamed' });
  render(<AdminFieldCheckIn request={request} />);
  const roster = await screen.findByRole('list', { name: 'Checked-in players' });
  expect(within(roster).queryByRole('button', { name: 'Edit name for Registered Member' })).toBeNull();
  const edit = within(roster).getByRole('button', { name: 'Edit name for Field Guest' });
  fireEvent.click(edit);
  const input = within(roster).getByRole('textbox', { name: 'New walk-on name or callsign' });
  expect(input).toHaveValue('Field Guest');
  expect(input).toHaveFocus();
  fireEvent.change(input, { target: { value: '   ' } });
  fireEvent.submit(input.form);
  expect(request).toHaveBeenCalledTimes(1);
  fireEvent.change(input, { target: { value: ' Blue Fox ' } });
  fireEvent.click(within(roster).getByRole('button', { name: 'Save name' }));
  await screen.findByText('Walk-on name saved as Blue Fox.');
  expect(request.mock.calls.map(([, options]) => options.body)).toEqual([undefined,
    { action: 'renameWalkOn', date, playerId: rosterGuest.playerId, revision: 3, rosterVersion: 'initial', displayName: 'Blue Fox' }]);
  expect(within(roster).getByRole('button', { name: /^Blue Fox/ })).toHaveTextContent('Solid');
  expect(within(roster).getByRole('button', { name: 'Edit name for Blue Fox' })).toHaveFocus();
  expect(screen.queryByRole('heading', { name: 'Blue Fox' })).toBeNull();
});

test('requires named confirmation to remove one member and keeps the unrelated walk-on selected with the fresh board version', async () => {
  const request = jest.fn().mockResolvedValueOnce(mixedRoster)
    .mockResolvedValueOnce({ ...mixedRoster, player: rosterGuest })
    .mockResolvedValueOnce({ ...rosterWithOnly(rosterGuest, 'after-removal'), outcome: 'removed' })
    .mockResolvedValueOnce({ ...rosterWithOnly({ ...rosterGuest, side: 'camo' }, 'after-removal'),
      player: { ...rosterGuest, side: 'camo', revision: 4 }, outcome: 'reassigned' });
  render(<AdminFieldCheckIn request={request} />);
  const roster = await screen.findByRole('list', { name: 'Checked-in players' });
  fireEvent.click(within(roster).getByRole('button', { name: /^Field Guest/ }));
  await screen.findByRole('heading', { name: 'Field Guest' });
  const remove = within(roster).getByRole('button', { name: 'Remove Registered Member from roster' });
  fireEvent.click(remove);
  expect(within(roster).getByRole('heading', { name: 'Remove Registered Member from today’s Camo roster?' })).toBeVisible();
  const cancel = within(roster).getByRole('button', { name: 'Cancel' });
  expect(cancel).toHaveFocus();
  fireEvent.click(cancel);
  expect(remove).toHaveFocus();
  expect(request).toHaveBeenCalledTimes(2);
  fireEvent.click(remove);
  fireEvent.click(within(roster).getByRole('button', { name: 'Confirm removal' }));
  await screen.findByText('Registered Member removed from today’s check-in roster.');
  expect(request.mock.calls[2][1].body).toEqual({ action: 'removePlayer', playerId: checkedInPlayer.playerId, date, revision: 1, rosterVersion: 'initial' });
  expect(within(roster).queryByText('Registered Member')).toBeNull();
  expect(screen.getByText('1 checked in')).toBeVisible();
  expect(screen.getByRole('heading', { name: 'Check-in roster' })).toHaveFocus();
  fireEvent.click(screen.getByRole('button', { name: 'Move to Camo' }));
  await screen.findByText('Field Guest moved to Camo.');
  expect(request.mock.calls[3][1].body).toMatchObject({ action: 'reassign', playerId: rosterGuest.playerId, rosterVersion: 'after-removal', revision: 3 });
});

test('removing the selected walk-on clears the rental return selection', async () => {
  const location = window.location.href;
  window.history.replaceState(null, '', '/admin/field/check-in?' + new URLSearchParams({ player: rosterGuest.playerId, date }));
  try {
    const request = jest.fn().mockResolvedValueOnce(mixedRoster)
      .mockResolvedValueOnce({ ...mixedRoster, player: rosterGuest })
      .mockResolvedValueOnce({ ...rosterWithOnly(checkedInPlayer, 'after-removal'), outcome: 'removed' });
    render(<AdminFieldCheckIn request={request} />);
    await screen.findByRole('heading', { name: 'Field Guest' });
    fireEvent.click(screen.getByRole('button', { name: 'Remove Field Guest from roster' }));
    fireEvent.click(screen.getByRole('button', { name: 'Confirm removal' }));
    await screen.findByText('Field Guest removed from today’s check-in roster.');
    expect(screen.queryByRole('heading', { name: 'Field Guest' })).toBeNull();
    expect(screen.queryByRole('link', { name: 'Open rental form' })).toBeNull();
    expect(window.location.search).toBe('');
  } finally { window.history.replaceState(null, '', location); }
});

test('a changed check-in closes the old confirmation and requires staff to review the updated side', async () => {
  const updated = { ...rosterGuest, side: 'camo', revision: 4 };
  const failure = Object.assign(new Error('This check-in changed on another device.'),
    { status: 409, data: rosterWithOnly(updated, 'initial') });
  const request = jest.fn().mockResolvedValueOnce(mixedRoster).mockRejectedValueOnce(failure);
  render(<AdminFieldCheckIn request={request} />);
  const remove = await screen.findByRole('button', { name: 'Remove Field Guest from roster' });
  fireEvent.click(remove);
  fireEvent.click(screen.getByRole('button', { name: 'Confirm removal' }));
  expect(await screen.findByRole('alert')).toHaveTextContent('This check-in changed on another device.');
  expect(screen.queryByRole('button', { name: 'Confirm removal' })).toBeNull();
  fireEvent.click(remove);
  expect(screen.getByRole('heading', { name: 'Remove Field Guest from today’s Camo roster?' })).toBeVisible();
  expect(request).toHaveBeenCalledTimes(2);
});

test('staff round actions from a roster row refresh the playing headcounts while retaining both check-ins', async () => {
  const player = { ...checkedInPlayer, objectivePlayer: true };
  const buddy = { ...guest, displayName: 'Walk-on teammate', side: 'solid', revision: 2 };
  const round = { id: 'round-example', title: 'Round example' };
  const balance = {
    camo: { ...initialRoster.balance.camo, objectivePlayers: 1 },
    solid: { ...initialRoster.balance.solid, objectivePlayers: 0 },
  };
  const before = { ...versionedRoster, players: [player, buddy], balance };
  const after = {
    ...before, players: [{ ...player, sittingOut: true, revision: 2 }, buddy], playingCounts: { camo: 0, solid: 1, total: 1 },
    playingBalance: { ...balance, camo: { ...emptyStrength, objectivePlayers: 0 } },
    playingClassifications: { ...before.classifications, camo: emptyTierCounts },
  };
  const request = jest.fn().mockResolvedValueOnce(before)
    .mockResolvedValueOnce({ ...before, round })
    .mockResolvedValueOnce({ ...after, round })
    .mockResolvedValueOnce(after);
  render(<AdminFieldCheckIn request={request} />);
  fireEvent.click(await screen.findByRole('button', { name: 'Round status and Battle Buddy for ' + player.displayName }));
  expect(await screen.findByText(round.title)).toBeVisible();
  expect(screen.getByLabelText('Camo Objective Players playing this round')).toHaveTextContent('Objective Players 1');
  expect(screen.getByLabelText('Solid Objective Players playing this round')).toHaveTextContent('Objective Players 0');
  fireEvent.click(screen.getByRole('button', { name: 'Sit out this round' }));
  expect(await screen.findByText('1 playing · 1 sitting out this round')).toBeVisible();
  expect(screen.getByLabelText('Camo Objective Players playing this round')).toHaveTextContent('Objective Players 0');
  expect(screen.getByText('2 checked in')).toBeVisible();
  expect(request.mock.calls[2][1].body).toEqual({ rosterVersion: 'initial', action: 'availability', date, gameId: round.id, playerId: player.playerId, revision: 1, sittingOut: true });
  expect(screen.getByRole('button', { name: 'Back in this round' })).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: 'Close round controls' }));
  expect(screen.queryByText(round.title)).toBeNull();
});

const memberWarning = {
  matches: [{ playerId: checkedInPlayer.playerId, displayName: 'Scout', legalName: 'Sam Stone', guestName: guest.displayName }],
  confirmation: 'match-token',
};
const conflict = warning => ({ status: 409, data: { memberWarning: warning } });
const clickButton = name => fireEvent.click(screen.getByRole('button', { name }));

async function previewWalkOn(request, rental = false) {
  render(<AdminFieldCheckIn request={request} />);
  await screen.findByText('2 checked in');
  clickButton('Create a walk-in');
  fireEvent.change(screen.getByLabelText('Player name or callsign'), {target: {value: guest.displayName}});
  clickButton(rental ? 'Continue with rental' : 'Continue');
  await screen.findByLabelText('Walk-on experience');
}

test('a possible member blocks both sides and can be reviewed with the signed waiver and rental choice', async () => {
  const request = jest.fn().mockResolvedValueOnce(initialRoster)
    .mockResolvedValueOnce({ ...initialRoster, player: { ...guest, waiverRef: 'signed-ref' }, memberWarning })
    .mockResolvedValueOnce({ ...initialRoster, player: { ...checkedInPlayer, side: null, waiverStatus: 'signed' } });
  await previewWalkOn(request, true);
  expect(screen.getByRole('region', { name: 'Active membership found' })).toHaveTextContent('Sam Stone');
  expect(screen.getByRole('button', { name: /Check in as Camo/ })).toBeDisabled();
  expect(screen.getByRole('button', { name: /Check in as Solid/ })).toBeDisabled();
  clickButton('Review member · Scout');
  await screen.findByText('Membership active');
  expect(screen.getByRole('radio', { name: 'Yes' })).toBeChecked();
  expect(request.mock.calls[2][1].body).toEqual({
    action: 'lookup', includeBalance: true, playerId: checkedInPlayer.playerId, waiverRef: 'signed-ref',
  });
  expect(request).toHaveBeenCalledTimes(3);
});

test('a fresh server warning requires another confirmation and a new guest never inherits it', async () => {
  const request = jest.fn().mockResolvedValueOnce(initialRoster)
    .mockResolvedValueOnce({ ...initialRoster, player: guest, memberWarning })
    .mockRejectedValueOnce(conflict({ matches: [], unavailable: true, confirmation: 'unverified-token' }))
    .mockResolvedValueOnce({ ...initialRoster, player: { ...guest, side: 'solid' }, outcome: 'checked-in' })
    .mockResolvedValueOnce({ ...initialRoster, player: guest, memberWarning });
  await previewWalkOn(request);
  const confirm = () => fireEvent.click(screen.getByLabelText('I verified this player should be a walk-on'));
  confirm();
  clickButton('Check in as Solid');
  await screen.findByText('Check membership manually');
  expect(request.mock.calls[2][1].body.memberConfirmation).toBe('match-token');
  expect(screen.getByRole('button', { name: 'Check in as Solid' })).toBeDisabled();
  confirm();
  clickButton('Check in as Solid');
  await screen.findByText('Field Guest checked in as Solid.');
  expect(request.mock.calls[3][1].body.memberConfirmation).toBe('unverified-token');
  clickButton('Check in next player');
  clickButton('Create a walk-in');
  fireEvent.change(screen.getByLabelText('Player name or callsign'), {target: {value: guest.displayName}});
  clickButton('Continue');
  expect(await screen.findByLabelText('I verified this player should be a walk-on')).not.toBeChecked();
});

test.each(['arriveGroup', 'assignGroup'])('a flagged %s can be cancelled or confirmed for that selection only', async action => {
  const group = { id: 'group', name: 'Family', date, entries: [{ id: 'first', kind: 'guest', displayName: guest.displayName }] };
  const position = { entryId: 'first', arrivedAt: 'now', waiverStatus: 'signed' };
  const request = jest.fn().mockResolvedValueOnce(versionedRoster)
    .mockResolvedValueOnce({ groups: [group], page: 1, totalPages: 1 })
    .mockResolvedValueOnce({ group, today: date })
    .mockResolvedValueOnce({ ...versionedRoster, groupAssignments: { version: 'v1', entries: [position] } })
    .mockRejectedValueOnce(conflict(memberWarning)).mockRejectedValueOnce(conflict(memberWarning))
    .mockResolvedValueOnce({ ...versionedRoster, checkedInCount: 1, groupAssignments: { version: 'v2', entries: [{ ...position, side: 'solid' }] } });
  render(<AdminFieldCheckIn request={request} />);
  await screen.findByText('2 checked in');
  fireEvent.change(screen.getByLabelText('Group name or code'), {target: {value: 'Family'}});
  clickButton('Find group');
  const here = await screen.findByRole('checkbox', { name: /Here now/ });
  if (action === 'arriveGroup') fireEvent.click(here);
  const assign = action === 'arriveGroup' ? 'Check in 1 ready to Solid' : 'Assign Field Guest to Solid';
  clickButton(assign);
  const dialog = within(await screen.findByRole('dialog'));
  expect(dialog.getByRole('button', { name: /Continue group/ })).toBeDisabled();
  fireEvent.click(dialog.getByRole('button', { name: 'Cancel' }));
  await screen.findByText(/Group check-in paused/);
  expect(request).toHaveBeenCalledTimes(5);
  clickButton(assign);
  const review = within(await screen.findByRole('dialog'));
  fireEvent.click(review.getByRole('checkbox'));
  fireEvent.click(review.getByRole('button', { name: /Continue group/ }));
  await screen.findByText(/1 checked in to Solid|Field Guest assigned to Solid/);
  expect(request.mock.calls[5][1].body.action).toBe(action);
  expect(request.mock.calls[6][1].body).toEqual({ ...request.mock.calls[5][1].body, memberConfirmation: 'match-token' });
});

test('objective play is tagged on each verified member row and the selected player has separate outcome stats', async () => {
  const tagged = { ...checkedInPlayer, objectivePlayer: true, wins: 3, losses: 5 };
  const untagged = { ...tagged, playerId: 'NewMember234', displayName: 'Unbeaten member', objectivePlayer: false, wins: 18, losses: 0 };
  const roster = { ...versionedRoster, players: [tagged, { ...guest, side: 'solid', objectivePlayer: true }] };
  const request = jest.fn().mockResolvedValueOnce(roster)
    .mockResolvedValueOnce({ date, matches: [tagged, untagged] })
    .mockResolvedValueOnce({ ...roster, player: tagged })
    .mockResolvedValueOnce({ ...roster, players: [checkedInPlayer] });
  render(<AdminFieldCheckIn request={request} />);
  const saved = await screen.findByRole('list', { name: 'Checked-in players' });
  expect(within(saved).getAllByText('Objective Player')).toHaveLength(1);
  expect(within(saved).getByText('Objective Player')).toHaveAttribute('title', expect.stringContaining('60%'));
  fireEvent.change(screen.getByRole('searchbox', { name: 'Member name, ID or card link' }), { target: { value: 'member' } });
  fireEvent.click(screen.getByRole('button', { name: 'Search members' }));
  const matches = await screen.findByRole('list', { name: 'Matching players' });
  expect(within(matches).getAllByText('Objective Player')).toHaveLength(1);
  fireEvent.click(within(matches).getByRole('button', { name: /Registered Member/ }));
  const selected = (await screen.findByRole('heading', { name: tagged.displayName })).closest('section');
  expect(within(selected).getByText('Objective Player')).toBeVisible();
  expect(within(selected).getByText('Win rate').nextElementSibling).toHaveTextContent('37.5%');
  expect(within(selected).getByText('W/L ratio').nextElementSibling).toHaveTextContent('0.60');
  fireEvent.click(screen.getByRole('button', { name: 'Refresh' }));
  await waitFor(() => expect(within(selected).queryByText('Objective Player')).not.toBeInTheDocument());
  expect(within(selected).getByText('Win rate').nextElementSibling).toHaveTextContent('37.5%');
});

test('team cards distinguish missing counts from zero and suggest the side with fewer active Objective Players', async () => {
  const player = { ...checkedInPlayer, playerId: 'Wi23kdJBktOzimVScc29CA728S4k', side: null, objectivePlayer: true };
  const roster = {
    ...initialRoster,
    classifications: { camo: initialRoster.classifications.camo, solid: initialRoster.classifications.camo },
    playingBalance: {
      camo: { ...initialRoster.balance.camo, objectivePlayers: 0 },
      solid: { ...initialRoster.balance.camo, objectivePlayers: 1 },
    },
  };
  const request = jest.fn().mockResolvedValueOnce(initialRoster).mockResolvedValueOnce({ ...roster, player });
  render(<AdminFieldCheckIn request={request} />);
  await screen.findByText('2 checked in');
  const camo = within(screen.getByRole('heading', { name: 'Camo' }).closest('section'));
  const solid = within(screen.getByRole('heading', { name: 'Solid' }).closest('section'));
  expect(camo.getByRole('status')).toHaveTextContent('Objective Players —');
  expect(solid.getByRole('status')).toHaveTextContent('Objective Players —');

  fireEvent.change(screen.getByLabelText('Member name, ID or card link'), { target: { value: ']C0' + player.playerId } });
  fireEvent.click(screen.getByRole('button', { name: 'Search members' }));
  expect(await screen.findByText('Suggested side · Camo · balances Objective Players')).toBeVisible();
  expect(camo.getByRole('status')).toHaveTextContent('Objective Players 0');
  expect(solid.getByRole('status')).toHaveTextContent('Objective Players 1');
  expect(screen.getByText('After check-in · Camo 2 · Solid 1')).toBeVisible();
});

test('team cards hide invalid Objective Player totals and totals above the active headcount', async () => {
  const request = jest.fn().mockResolvedValue({
    ...initialRoster, counts: { camo: 2, solid: 2, total: 4 }, playingCounts: initialRoster.counts,
    playingBalance: {
      camo: { ...initialRoster.balance.camo, objectivePlayers: 2 },
      solid: { ...initialRoster.balance.solid, objectivePlayers: '1' },
    },
  });
  render(<AdminFieldCheckIn request={request} />);
  await screen.findByText('2 playing · 2 sitting out this round');
  expect(screen.getByLabelText('Camo Objective Players playing this round')).toHaveTextContent('Objective Players —');
  expect(screen.getByLabelText('Solid Objective Players playing this round')).toHaveTextContent('Objective Players —');
});

const swapPlayer = (displayName, side, balanceScore, extra) => ({
  ...checkedInPlayer, playerId: displayName + 'Member', displayName, side, balanceScore, grouped: false, buddyId: null,
  groupEntryId: null, objectivePlayer: side === 'camo', ...extra,
});
const swapBoard = {
  date, rosterVersion: 'swap-day', swapVersion: 'swap-one', swapLocked: false, counts: { camo: 4, solid: 3, total: 7 }, playingCounts: { camo: 3, solid: 3, total: 6 },
  balance: { camo: { strength: 580, objectivePlayers: 4 }, solid: { strength: 310, objectivePlayers: 0 } },
  playingBalance: { camo: { strength: 430, objectivePlayers: 3 }, solid: { strength: 310, objectivePlayers: 0 } },
  players: [
    swapPlayer('Falcon', 'camo', 155), swapPlayer('Robin', 'camo', 145), swapPlayer('Raven', 'camo', 130),
    swapPlayer('Bear', 'solid', 95, { revision: 7 }), swapPlayer('Wolf', 'solid', 105), swapPlayer('Fox', 'solid', 110),
    swapPlayer('Eagle', 'camo', 150, { sittingOut: true }),
  ],
};

test('staff can review three independent swaps and active team totals without moving any players', async () => {
  const request = jest.fn().mockResolvedValueOnce(swapBoard);
  render(<AdminFieldCheckIn request={request} />);
  await screen.findByText('6 playing · 1 sitting out this round');
  const toggle = screen.getByText('Suggested swaps');
  const preview = within(toggle.closest('details'));
  expect(preview.queryByText('Falcon')).toBeNull();
  fireEvent.click(toggle);
  const options = await preview.findAllByRole('listitem');
  expect(options).toHaveLength(3);
  expect(preview.getByText('Choose just one pair.')).toBeVisible();
  expect(preview.getByText(/0.5 percentage points/)).toBeVisible();
  expect(preview.queryByText('Eagle')).toBeNull();
  expect(options[0]).toHaveTextContent('Camo · Falcon → Solid');
  expect(options[0]).toHaveTextContent('Solid · Bear → Camo');
  const first = within(options[0]);
  expect(first.getAllByRole('columnheader').map(cell => cell.textContent)).toEqual(['Team', 'Strength (pts)', 'Objective Players']);
  expect(first.getAllByRole('rowheader').map(cell => cell.textContent)).toEqual(['Camo', 'Solid']);
  expect(first.getAllByRole('cell').map(cell => cell.textContent)).toEqual(['430 → 370', '3 → 2', '310 → 370', '0 → 1']);
  expect(within(options[1]).getAllByRole('cell')[0]).toHaveTextContent(/^430 →/);
  expect(preview.getAllByRole('button', { name: /Swap players/ })).toHaveLength(3);
  fireEvent.click(toggle);
  await waitFor(() => expect(preview.queryByText('Option 1')).toBeNull());
  expect(request).toHaveBeenCalledTimes(1);
  expect(request.mock.calls[0][1].method).toBeUndefined();
});

test('swaps require fresh rows after a compact lookup or failed refresh even with an unchanged roster version', async () => {
  const compact = { ...swapBoard, players: undefined, player: swapBoard.players[0] };
  const grouped = { ...swapBoard, players: swapBoard.players.map(player => ({ ...player, grouped: true })) };
  const request = jest.fn().mockResolvedValueOnce(swapBoard).mockResolvedValueOnce(compact)
    .mockResolvedValueOnce(swapBoard).mockRejectedValueOnce(new Error('Roster failed')).mockResolvedValueOnce(grouped);
  render(<AdminFieldCheckIn request={request} />);
  await screen.findByText('7 checked in');
  fireEvent.click(screen.getByText('Suggested swaps'));
  await screen.findByText('Option 1');
  const roster = screen.getByRole('list', { name: 'Checked-in players' });
  fireEvent.click(within(roster).getByRole('button', { name: /^Falcon/ }));
  expect(await screen.findByText(/Refresh the check-in roster to compare/)).toBeVisible();
  expect(screen.queryByText('Option 1')).toBeNull();
  expect(within(roster).getByText('Falcon')).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: 'Refresh' }));
  expect(await screen.findByText('Option 1')).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: 'Refresh' }));
  expect(await screen.findByText('Roster failed')).toBeVisible();
  expect(screen.queryByText('Option 1')).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Refresh' }));
  expect(await screen.findByText(/No eligible pair/)).toBeVisible();
  expect(screen.queryByText('Option 1')).toBeNull();
});

test('swap guidance distinguishes an empty field, a partial roster and balanced teams', async () => {
  const emptySide = { strength: 0, objectivePlayers: 0 };
  const level = { strength: 125, objectivePlayers: 0 };
  const balanced = {
    ...initialRoster, balance: { camo: level, solid: level },
    players: [swapPlayer('Robin', 'camo', 125, { objectivePlayer: false }), swapPlayer('Fox', 'solid', 125)],
  };
  const request = jest.fn()
    .mockResolvedValueOnce({ ...clearedRoster, balance: { camo: emptySide, solid: emptySide } })
    .mockResolvedValueOnce({ ...swapBoard, players: swapBoard.players.slice(0, 6) })
    .mockResolvedValueOnce(balanced);
  render(<AdminFieldCheckIn request={request} />);
  await screen.findByText('0 checked in');
  fireEvent.click(screen.getByText('Suggested swaps'));
  expect(await screen.findByText(/Both teams need players/)).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: 'Refresh' }));
  expect(await screen.findByText(/Refresh the check-in roster to compare/)).toBeVisible();
  expect(screen.queryByText('Option 1')).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Refresh' }));
  expect(await screen.findByText(/already even or within one/)).toBeVisible();
  expect(screen.queryByText('Option 1')).toBeNull();
});

const swapped = {
  ...swapBoard, swapVersion: 'swap-two', outcome: 'swapped',
  undoSwap: { id: 'last-swap', camoId: 'FalconMember', solidId: 'BearMember' },
  balance: { camo: { strength: 520, objectivePlayers: 3 }, solid: { strength: 370, objectivePlayers: 1 } },
  playingBalance: { camo: { strength: 370, objectivePlayers: 2 }, solid: { strength: 370, objectivePlayers: 1 } },
  players: swapBoard.players.map(player => {
    if (player.displayName === 'Falcon') return { ...player, side: 'solid', revision: 2 };
    if (player.displayName === 'Bear') return { ...player, side: 'camo', revision: 8 };
    return player;
  }),
};

async function openSwap(request) {
  render(<AdminFieldCheckIn request={request} />);
  await screen.findByText('7 checked in');
  fireEvent.click(screen.getByText('Suggested swaps'));
  return screen.findByRole('button', { name: 'Swap players · Falcon and Bear' });
}

test('swaps need explicit confirmation of the two named moves and cancel leaves the roster alone', async () => {
  const request = jest.fn().mockResolvedValueOnce(swapBoard);
  const button = await openSwap(request);
  fireEvent.click(button);
  const review = screen.getByRole('dialog', { name: 'Swap both players?' });
  expect(review).toHaveTextContent('Falcon · Camo → Solid');
  expect(review).toHaveTextContent('Bear · Solid → Camo');
  fireEvent.click(within(review).getByRole('button', { name: 'Cancel' }));
  expect(review).not.toBeInTheDocument();
  expect(button).toBeEnabled();
  fireEvent.click(button);
  expect(screen.getByRole('dialog')).toBeVisible();
  fireEvent.click(screen.getByText('Suggested swaps'));
  await waitFor(() => expect(screen.queryByRole('dialog', { hidden:true })).toBeNull());
  fireEvent.click(screen.getByText('Suggested swaps'));
  expect(await screen.findByRole('button', { name: 'Swap players · Falcon and Bear' })).toBeEnabled();
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(request).toHaveBeenCalledTimes(1);
});

test('one confirmed swap updates both roster rows, the totals and suggestions and clears a stale selection', async () => {
  let finish;
  const request = jest.fn().mockResolvedValueOnce(swapBoard)
    .mockResolvedValueOnce({ ...swapBoard, player: swapBoard.players[0] })
    .mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
  await openSwap(request);
  const roster = within(screen.getByRole('list', { name: 'Checked-in players' }));
  fireEvent.click(roster.getByRole('button', { name: /^Falcon/ }));
  await screen.findByRole('heading', { name: 'Falcon' });
  fireEvent.click(await screen.findByRole('button', { name: 'Swap players · Falcon and Bear' }));
  expect(request).toHaveBeenCalledTimes(2);
  const confirm = screen.getByRole('button', { name: 'Confirm swap' });
  fireEvent.click(confirm);
  fireEvent.click(confirm);
  expect(request).toHaveBeenCalledTimes(3);
  expect(request.mock.calls[2][0]).toBe('/api/game-day-check-in');
  expect(request.mock.calls[2][1].method).toBe('POST');
  expect(request.mock.calls[2][1].body).toEqual({
    action:'swapPlayers', date, rosterVersion:'swap-day', swapVersion:'swap-one', confirmed:true,
    camoId:'FalconMember', camoRevision:1, solidId:'BearMember', solidRevision:7,
  });
  expect(screen.getByRole('button', { name: 'Refresh' })).toBeDisabled();
  expect(roster.getByRole('button', { name: /^Falcon/ })).toHaveTextContent('Camo');
  await act(async () => { finish(swapped); });
  expect(await screen.findByText('Falcon moved to Solid. Bear moved to Camo.')).toBeVisible();
  expect(screen.queryByRole('heading', { name: 'Falcon' })).toBeNull();
  expect(roster.getByRole('button', { name: /^Falcon/ })).toHaveTextContent('Solid');
  expect(roster.getByRole('button', { name: /^Bear/ })).toHaveTextContent('Camo');
  expect(screen.getByLabelText('Camo Objective Players playing this round')).toHaveTextContent('Objective Players 2');
  expect(screen.getByLabelText('Solid Objective Players playing this round')).toHaveTextContent('Objective Players 1');
  expect(screen.getByText(/already even or within one/)).toBeVisible();
  expect(screen.queryByRole('button', { name: /Swap players/ })).toBeNull();
  expect(screen.getByRole('button', { name: 'Undo swap' })).toBeEnabled();
  expect(screen.getByRole('button', {name:'Refresh'})).toBeEnabled();
  expect(roster.getByRole('button', {name:/^Bear/})).toBeEnabled();
});

test('a changed swap snapshot cancels a pending choice even when the same pair remains eligible', async () => {
  const request = jest.fn().mockResolvedValueOnce(swapBoard)
    .mockResolvedValueOnce({ ...swapBoard, swapVersion:'swap-new' });
  fireEvent.click(await openSwap(request));
  expect(screen.getByRole('dialog')).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name:'Refresh' }));
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  expect(screen.getByRole('button', { name:'Swap players · Falcon and Bear' })).toBeEnabled();
  expect(request.mock.calls.every(([,options]) => !options.body)).toBe(true);
});

test('a swap conflict uses the current full roster and never retries the old confirmation', async () => {
  const failure = Object.assign(new Error('Another desk already changed these assignments.'), {status:409,data:swapped});
  const request = jest.fn().mockResolvedValueOnce(swapBoard).mockRejectedValueOnce(failure);
  fireEvent.click(await openSwap(request));
  fireEvent.click(screen.getByRole('button', { name:'Confirm swap' }));
  expect(await screen.findByRole('alert')).toHaveTextContent('Another desk already changed these assignments.');
  expect(screen.getByText(/already even or within one/)).toBeVisible();
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(request).toHaveBeenCalledTimes(2);
});

test('an interrupted swap refreshes the roster without issuing another swap', async () => {
  const request = jest.fn().mockResolvedValueOnce(swapBoard)
    .mockRejectedValueOnce(new Error('Network interrupted. Check the roster.')).mockResolvedValueOnce(swapped);
  fireEvent.click(await openSwap(request));
  fireEvent.click(screen.getByRole('button', { name:'Confirm swap' }));
  expect(await screen.findByText(/already even or within one/)).toBeVisible();
  expect(screen.getByRole('alert')).toHaveTextContent('Network interrupted');
  expect(request.mock.calls.map(([,options]) => options.body?.action)).toEqual([undefined, 'swapPlayers', undefined]);
});

test('swaps remain read-only without the current swap version or during a locked round', async () => {
  const request = jest.fn().mockResolvedValueOnce({ ...swapBoard, swapVersion:undefined })
    .mockResolvedValueOnce({ ...swapBoard, swapLocked:true });
  const button = await openSwap(request);
  expect(button).toBeDisabled();
  expect(screen.getByText('Refresh the roster to enable swaps.')).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name:'Refresh' }));
  expect(await screen.findByText(/Swaps are paused/)).toBeVisible();
  expect(screen.getByRole('button', { name:'Swap players · Falcon and Bear' })).toBeDisabled();
  expect(request).toHaveBeenCalledTimes(2);
});

test('a swap from another desk clears a selected player’s old assignment on refresh', async () => {
  const request = jest.fn().mockResolvedValueOnce(swapBoard)
    .mockResolvedValueOnce({ ...swapBoard, player: swapBoard.players[0] }).mockResolvedValueOnce(swapped);
  await openSwap(request);
  const roster = within(screen.getByRole('list', {name:'Checked-in players'}));
  fireEvent.click(roster.getByRole('button', {name:/^Falcon/}));
  await screen.findByRole('heading', {name:'Falcon'});
  fireEvent.click(screen.getByRole('button', {name:'Refresh'}));
  expect(await screen.findByText('This player’s assignment changed. Select them again from the roster.')).toBeVisible();
  expect(screen.queryByRole('heading', {name:'Falcon'})).toBeNull();
  expect(roster.getByRole('button', {name:/^Falcon/})).toHaveTextContent('Solid');
});

test('an incomplete swap response requires a roster refresh before either move is announced', async () => {
  const request = jest.fn().mockResolvedValueOnce(swapBoard)
    .mockResolvedValueOnce({ ...swapBoard, outcome:'swapped' }).mockResolvedValueOnce(swapBoard);
  fireEvent.click(await openSwap(request));
  fireEvent.click(screen.getByRole('button', { name: 'Confirm swap' }));
  await waitFor(() => expect(request).toHaveBeenCalledTimes(3));
  expect(request.mock.calls.map(([,options]) => options.body?.action)).toEqual([undefined, 'swapPlayers', undefined]);
  expect(screen.queryByText('Falcon moved to Solid. Bear moved to Camo.')).toBeNull();
  expect(await screen.findByText(/Could not verify the swap/)).toBeVisible();
});

const restored = {
  ...swapBoard, swapVersion: 'swap-three', undoSwap: null, outcome: 'swapUndone',
  players: swapBoard.players.map(player => ['Falcon', 'Bear'].includes(player.displayName)
    ? { ...player, revision: player.revision + 2 } : player),
};

test('undo from another desk clears a stale player selection even without fresh objective stats', async () => {
  const request = jest.fn().mockResolvedValueOnce(swapped).mockResolvedValueOnce({ ...swapped, player: swapped.players[0] })
    .mockResolvedValueOnce({ ...restored, swapVersion: null });
  render(<AdminFieldCheckIn request={request} />);
  await screen.findByRole('button', { name: 'Undo swap' });
  const roster = within(screen.getByRole('list', { name: 'Checked-in players' }));
  fireEvent.click(roster.getByRole('button', { name: /^Falcon/ }));
  await screen.findByRole('heading', { name: 'Falcon' });
  fireEvent.click(screen.getByRole('button', { name: 'Refresh' }));
  expect(await screen.findByText('This player’s assignment changed. Select them again from the roster.')).toBeVisible();
  expect(screen.queryByRole('heading', { name: 'Falcon' })).toBeNull();
  expect(roster.getByRole('button', { name: /^Falcon/ })).toHaveTextContent('Camo');
});

test('undo is visible with suggestions closed, reviews both return moves and can be cancelled', async () => {
  const request = jest.fn().mockResolvedValueOnce({ ...swapped, swapVersion: null });
  render(<AdminFieldCheckIn request={request} />);
  const button = await screen.findByRole('button', { name: 'Undo swap' });
  expect(button).toBeVisible();
  expect(screen.getByText('Undo returns Falcon to Camo and Bear to Solid.')).toBeVisible();
  expect(screen.getByText('Suggested swaps').closest('details')).not.toHaveAttribute('open');
  fireEvent.click(button);
  const review = screen.getByRole('dialog', { name: 'Undo the last swap?' });
  expect(review).toHaveTextContent('Falcon · Solid → Camo');
  expect(review).toHaveTextContent('Bear · Camo → Solid');
  fireEvent.click(within(review).getByRole('button', { name: 'Cancel' }));
  expect(review).not.toBeInTheDocument();
  expect(button).toBeEnabled();
  expect(request).toHaveBeenCalledTimes(1);
});

test('confirm undo submits only the saved swap once, restores both teams and updates totals and recommendations', async () => {
  let finish;
  const request = jest.fn().mockResolvedValueOnce({ ...swapped, swapVersion: null })
    .mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
  render(<AdminFieldCheckIn request={request} />);
  fireEvent.click(await screen.findByRole('button', { name: 'Undo swap' }));
  const confirm = screen.getByRole('button', { name: 'Confirm undo' });
  fireEvent.click(confirm);
  fireEvent.click(confirm);
  expect(request).toHaveBeenCalledTimes(2);
  expect(request.mock.calls[1][0]).toBe('/api/game-day-check-in');
  expect(request.mock.calls[1][1].method).toBe('POST');
  expect(request.mock.calls[1][1].body).toEqual({
    action: 'undoSwap', date, rosterVersion: 'swap-day', swapId: 'last-swap', confirmed: true,
  });
  const roster = within(screen.getByRole('list', { name: 'Checked-in players' }));
  expect(roster.getByRole('button', { name: /^Falcon/ })).toHaveTextContent('Solid');
  expect(screen.getByRole('button', { name: 'Undo swap' })).toBeDisabled();
  await act(async () => { finish(restored); });
  expect(screen.getByText('Swap undone. Falcon returned to Camo. Bear returned to Solid.')).toBeVisible();
  expect(screen.queryByRole('button', { name: 'Undo swap' })).toBeNull();
  expect(roster.getByRole('button', { name: /^Falcon/ })).toHaveTextContent('Camo');
  expect(roster.getByRole('button', { name: /^Bear/ })).toHaveTextContent('Solid');
  expect(screen.getByLabelText('Camo Objective Players playing this round')).toHaveTextContent('Objective Players 3');
  expect(screen.getByLabelText('Solid Objective Players playing this round')).toHaveTextContent('Objective Players 0');
  fireEvent.click(screen.getByText('Suggested swaps'));
  expect(await screen.findByRole('button', { name: 'Swap players · Falcon and Bear' })).toBeEnabled();
});

test('a changed or locked swap cancels the open undo', async () => {
  const request = jest.fn().mockResolvedValueOnce(swapped)
    .mockResolvedValueOnce({ ...swapped, undoSwap: { ...swapped.undoSwap, id: 'newer' } })
    .mockResolvedValueOnce({ ...swapped, swapLocked: true });
  render(<AdminFieldCheckIn request={request} />);
  const refresh = () => fireEvent.click(screen.getByRole('button', { name: 'Refresh' }));
  fireEvent.click(await screen.findByRole('button', { name: 'Undo swap' }));
  refresh();
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  fireEvent.click(screen.getByRole('button', { name: 'Undo swap' }));
  refresh();
  expect(await screen.findByText('Undo is available between rounds.')).toBeVisible();
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(screen.getByRole('button', { name: 'Undo swap' })).toBeDisabled();
  expect(request.mock.calls.every(([, options]) => !options.body)).toBe(true);
});

test.each([
  ['wrong teams', swapBoard.players],
  ['an incomplete roster', swapped.players.slice(0, -1)],
  ['an invalid revision', swapped.players.map(row => row.displayName === 'Bear' ? { ...row, revision: -1 } : row)],
  ['an incoming Battle Buddy', swapped.players.map(row => row.displayName === 'Fox' ? { ...row, buddyId: 'FalconMember' } : row)],
])('undo is hidden for %s', async (_, players) => {
  const request = jest.fn().mockResolvedValueOnce({ ...swapped, players });
  render(<AdminFieldCheckIn request={request} />);
  await screen.findByText('7 checked in');
  expect(screen.queryByRole('button', { name: 'Undo swap' })).toBeNull();
  expect(request).toHaveBeenCalledTimes(1);
});

test('undo conflict replaces stale assignments without retrying or opening suggestions', async () => {
  const conflict = Object.assign(new Error('Another desk undid that swap.'), { status: 409, data: restored });
  const request = jest.fn().mockResolvedValueOnce(swapped).mockRejectedValueOnce(conflict);
  render(<AdminFieldCheckIn request={request} />);
  fireEvent.click(await screen.findByRole('button', { name: 'Undo swap' }));
  fireEvent.click(screen.getByRole('button', { name: 'Confirm undo' }));
  expect(await screen.findByRole('alert')).toHaveTextContent('Another desk undid that swap.');
  expect(screen.queryByRole('button', { name: 'Undo swap' })).toBeNull();
  expect(screen.getByLabelText('Camo Objective Players playing this round')).toHaveTextContent('Objective Players 3');
  expect(request).toHaveBeenCalledTimes(2);
});

test('an unverified undo refreshes the roster without repeating the operation or reporting success', async () => {
  const request = jest.fn().mockResolvedValueOnce(swapped)
    .mockResolvedValueOnce({ ...restored, players: swapped.players }).mockResolvedValueOnce(swapped);
  render(<AdminFieldCheckIn request={request} />);
  fireEvent.click(await screen.findByRole('button', { name: 'Undo swap' }));
  fireEvent.click(screen.getByRole('button', { name: 'Confirm undo' }));
  expect(await screen.findByRole('alert')).toHaveTextContent(/Could not verify the undo/);
  expect(await screen.findByRole('button', { name: 'Undo swap' })).toBeEnabled();
  expect(request.mock.calls.map(([, options]) => options.body?.action)).toEqual([undefined, 'undoSwap', undefined]);
  expect(screen.queryByText(/Swap undone/)).toBeNull();
});
