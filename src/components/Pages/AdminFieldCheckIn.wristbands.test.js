import React from 'react';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import AdminFieldCheckIn from './AdminFieldCheckIn';
import { StaffCardScanner } from './StaffCardScanner';

jest.mock('./StaffCardScanner', () => ({ StaffCardScanner: jest.fn() }));
jest.mock('./MemberWaiverSync', () => () => null);
jest.mock('./DeskWaiting', () => () => null);
beforeEach(() => StaffCardScanner.mockReturnValue(null));

const date = '2026-11-20';
const path = '/api/game-day-check-in';
const member = {
  playerId: 'member-one-001', displayName: 'Oak', side: 'solid', revision: 1,
  membershipStatus: 'active', waiverStatus: 'signed', rentalIntent: 'bringing',
};
const guest = {
  ...member, playerId: 'guest:' + 'a'.repeat(64), displayName: 'Pine',
  membershipStatus: 'guest', groupEntryId: 'guest-one', rentalIntent: 'requested',
};
function board(players, version = '0:initial') {
  const outstanding = players.filter(row => row.band).map(row => ({ ...row, date, onRoster: true }));
  return {
    date, rosterVersion: 'initial', counts: { total: players.length, camo: 0, solid: players.length }, players,
    wristbands: { date, version, capacity: 100, outstanding, unavailable: [], players: players.map(row => ({
      status: row.band ? 'rental' : 'needed', band: null, link: row.membershipStatus === 'guest' ? 'none' : 'saved', ...row,
    })) },
  };
}
// The arrival queue polls independently of the admission and wristband calls.
// Keep it out of the sequence of responses for a player's check-in.
function renderDesk(request) {
  const deskRequest = (url, options) => url === '/api/staff-groups?waiting=1'
    ? Promise.resolve({ waiting: [] }) : request(url, options);
  return render(<AdminFieldCheckIn request={deskRequest} />);
}

const byButton = name => screen.getByRole('button', { name });
const roster = () => within(screen.getByRole('list', { name: 'Checked-in players' }));

test('a player with their own gear can get a band from the confirmation without a gear rental or extra lookup', async () => {
  const admission = { ...board([member]), player: member, outcome: 'checked-in' };
  const request = jest.fn().mockResolvedValueOnce(board([]))
    .mockResolvedValueOnce({ date, rosterVersion: 'initial', player: { ...member, side: null } })
    .mockResolvedValueOnce(admission)
    .mockResolvedValueOnce(board([{ ...member, band: 1 }], '1:initial').wristbands)
    .mockResolvedValueOnce(admission);
  renderDesk(request);
  await screen.findByText('No players have checked in today.');
  fireEvent.change(screen.getByLabelText('Member name, ID or card link'), { target: { value: member.displayName } });
  fireEvent.click(byButton('Search members'));
  fireEvent.click(await screen.findByRole('button', { name: 'Check in as Solid' }));
  await screen.findByText('1 checked in');
  const selection = within(await screen.findByRole('region', { name: 'Oak' }));
  fireEvent.click(await selection.findByRole('button', { name: /Skirmesh wristband for Oak · Rental needed · Callsign saved/ }));
  fireEvent.click(byButton('Issue rental · Oak'));
  expect(request).toHaveBeenCalledTimes(3);
  expect(request.mock.calls[2][1].body).not.toHaveProperty('needsRental');
  fireEvent.click(byButton('Confirm issue R001'));
  const saved = /Skirmesh wristband for Oak · R001 · Callsign saved/;
  await selection.findByRole('button', { name: saved });
  expect(roster().getByRole('button', { name: saved })).toBeEnabled();
  expect(request.mock.calls[3]).toEqual([path, expect.objectContaining({ method: 'POST', body: {
    action: 'wristband', op: 'issue', playerId: member.playerId, band: 1, date, version: '0:initial',
  } })]);
  // Simulate a delayed poll that read the previous snapshot before the issue.
  await act(async () => fireEvent.click(byButton('Refresh')));
  expect(roster().getByRole('button', { name: saved })).toBeEnabled();
});

test('rapid admission resumes scanning and a conflicting issue refreshes the band without repeating admission', async () => {
  const request = jest.fn().mockResolvedValueOnce(board([]))
    .mockResolvedValueOnce({ date, rosterVersion: 'initial', player: { ...member, side: null } })
    .mockResolvedValueOnce({ ...board([member]), player: member, outcome: 'checked-in' })
    .mockRejectedValueOnce(Object.assign(new Error('That band is already out.'), { status: 409 }))
    .mockResolvedValueOnce(board([{ ...member, status: 'own', link: 'review' }], '3:initial').wristbands);
  renderDesk(request);
  await screen.findByText('No players have checked in today.');
  const camera = () => StaffCardScanner.mock.calls.at(-1)[0];
  await act(async () => camera().onScan({ playerId: member.playerId }));
  fireEvent.click(await screen.findByRole('button', { name: 'Check in as Blue / Solid' }));
  const intake = within(screen.getByRole('region', { name: 'Player intake' }));
  const quick = await intake.findByRole('button', { name: /Skirmesh wristband for Oak/ });
  expect(camera().paused).toBe(false);
  fireEvent.click(quick);
  fireEvent.click(byButton('Issue rental · Oak'));
  fireEvent.click(byButton('Confirm issue R001'));
  await screen.findByText(/That band is already out/);
  expect(request.mock.calls[4][0]).toBe(path + '?view=wristbands');
  expect(quick).toHaveTextContent('Own band · Check callsign');
  expect(request).toHaveBeenCalledTimes(5);
});

test('the party row and roster share the admitted guest ID, even when there is no linked account', async () => {
  const group = {
    id: '00000000-0000-4000-8000-000000000001', name: 'Family game', date, code: 'abcdefgh12345678',
    entries: [
      { id: 'guest-one', displayName: 'Pine', kind: 'guest' }, { id: 'late', displayName: 'Ash', kind: 'guest' },
      { id: 'before', displayName: 'Oak', kind: 'player', playerId: member.playerId },
      { id: 'other', displayName: 'Elm', kind: 'player', playerId: 'another' },
    ],
  };
  const saved = board([guest]);
  const request = jest.fn().mockResolvedValueOnce(saved)
    .mockResolvedValueOnce({ groups: [group], page: 1, totalPages: 1 })
    .mockResolvedValueOnce({ group, today: date })
    .mockResolvedValueOnce({ ...saved, groupAssignments: { version: 'v1', entries: [
      { ...guest, entryId: 'guest-one' }, { entryId: 'late', waiverStatus: 'missing', wristbandPreference: 'own' },
      { entryId: 'before', memberId: member.playerId, waiverStatus: 'signed', wristbandPreference: 'rental' },
      { entryId: 'other', memberId: 'another', otherGroup: true, wristbandPreference: 'own' },
    ] } });
  renderDesk(request);
  await screen.findByText('1 checked in');
  fireEvent.change(screen.getByLabelText('Group name or code'), { target: { value: 'Family' } });
  fireEvent.click(byButton('Find group'));
  const party = within((await screen.findByText('Ash')).closest('ul'));
  expect(party.queryByRole('button', { name: /Skirmesh wristband for Ash/ })).toBeNull();
  expect(await party.findByText('Wristband · Rental requested')).toBeVisible();
  expect(party.queryByText(/Bringing own/)).toBeNull();
  expect(party.queryByRole('button', { name: /Skirmesh wristband for Oak/ })).toBeNull();
  const action = /Skirmesh wristband for Pine · Rental needed · No callsign/;
  fireEvent.click(await party.findByRole('button', { name: action }));
  expect(byButton('Issue rental · Pine')).toHaveFocus();
  expect(roster().getByRole('button', { name: action })).toBeEnabled();
  expect(request).toHaveBeenCalledTimes(4);
});

test('missing inventory leaves intake available, a manual refresh recovers and teardown cancels the session', async () => {
  const request = jest.fn().mockResolvedValueOnce({ ...board([member]), wristbands: null })
    .mockRejectedValueOnce(new Error('Offline'))
    .mockResolvedValueOnce(board([member]).wristbands);
  const view = renderDesk(request);
  await screen.findByText('1 checked in');
  await act(async () => fireEvent.click(byButton('Manage bands')));
  expect(byButton('Search members')).toBeEnabled();
  expect(roster().queryByRole('button', { name: /Skirmesh wristband/ })).toBeNull();
  fireEvent.click(byButton('Refresh bands'));
  await roster().findByRole('button', { name: /Skirmesh wristband for Oak/ });
  view.unmount();
  expect(request.mock.calls[2][1].signal.aborted).toBe(true);
});

test('a handoff response from before a roster reset cannot bring the player back into the desk', async () => {
  let finish;
  const reset = { ...board([], '1:reset'), rosterVersion: 'reset' };
  const loan = board([{ ...member, band: 1 }], '1:initial').wristbands;
  reset.wristbands.outstanding = [{ ...loan.outstanding[0], onRoster: false }];
  const request = jest.fn().mockResolvedValueOnce(board([member]))
    .mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }))
    .mockResolvedValueOnce(reset)
    .mockResolvedValueOnce(reset.wristbands);
  renderDesk(request);
  fireEvent.click(await screen.findByRole('button', { name: /Skirmesh wristband for Oak/ }));
  fireEvent.click(byButton('Issue rental · Oak'));
  fireEvent.click(byButton('Confirm issue R001'));
  fireEvent.click(byButton('Refresh'));
  await screen.findByText('No players have checked in today.');
  await act(async () => { finish(loan); });
  await screen.findByText(/Check the latest inventory/);
  expect(screen.queryByRole('button', { name: /Issue rental · Oak/ })).toBeNull();
  fireEvent.click(byButton('Returns'));
  expect(byButton(/Return · Oak · R001/)).toBeEnabled();
  expect(screen.getByText(/Off roster/)).toBeVisible();
});

test.each([
  ['own', 'Bringing own · verify', 'Own band', 'Confirm own band'],
  ['rental', 'Rental requested', 'Issue rental', 'Confirm issue R001'],
])('a saved %s wristband choice guides check-in without opening gear rentals or assigning a band', async (choice, hint, action, confirm) => {
  const player = { ...member, wristbandPreference: choice };
  const request = jest.fn().mockResolvedValueOnce(board([]))
    .mockResolvedValueOnce({ date, rosterVersion: 'initial', player: { ...player, side: null } })
    .mockResolvedValueOnce({ ...board([player]), player, outcome: 'checked-in' });
  renderDesk(request);
  await screen.findByText('No players have checked in today.');
  fireEvent.change(screen.getByLabelText('Member name, ID or card link'), { target: { value: member.displayName } });
  fireEvent.click(byButton('Search members'));
  expect(await screen.findByText('Wristband · ' + hint)).toBeVisible();
  const packageOptions = within(screen.getByRole('group', { name: 'Rental package?' }));
  expect(packageOptions.getByRole('radio', { name: 'No' })).toBeChecked();
  expect(packageOptions.getByRole('radio', { name: 'Yes' })).not.toBeChecked();
  fireEvent.click(byButton('Check in as Solid'));
  await screen.findByText('1 checked in');
  const label = 'Skirmesh wristband for Oak · ' + hint + ' · Callsign saved';
  fireEvent.click(await roster().findByRole('button', { name: label }));
  expect(byButton(action + ' · Oak')).toHaveFocus();
  expect(screen.getByText('Oak · ' + hint)).toBeVisible();
  expect(screen.getByText('Available')).toHaveTextContent('100');
  expect(screen.getByText('Need a rental')).toHaveTextContent(choice === 'own' ? '0' : '1');
  if (choice === 'own') {
    expect(screen.getByText('Verify own')).toHaveTextContent('1');
    fireEvent.click(byButton('Issue rental · Oak'));
    expect(screen.getByText(/Confirm they need a rental/)).toBeVisible();
    fireEvent.click(byButton('Cancel'));
  }
  fireEvent.click(byButton(action + ' · Oak'));
  expect(byButton(confirm)).toBeEnabled();
  expect(request).toHaveBeenCalledTimes(3);
  expect(request.mock.calls[2][1].body).not.toHaveProperty('wristbandPreference');
  expect(request.mock.calls[2][1].body).not.toHaveProperty('needsRental');
});

test('issued, confirmed and returned bands override plans, guests and unsupported choices default to rental', async () => {
  const rows = [
    { ...member, wristbandPreference: 'own', band: 4 },
    { ...member, playerId: 'another', displayName: 'Birch', status: 'own', wristbandPreference: 'rental' },
    { ...member, playerId: 'third', displayName: 'Spruce', status: 'returned', wristbandPreference: 'own' },
    { ...member, playerId: 'last', displayName: 'Elm', wristbandPreference: 'bogus' },
    { ...guest, wristbandPreference: 'own' },
  ];
  render(<AdminFieldCheckIn request={jest.fn().mockResolvedValue(board(rows))} />);
  await screen.findByText('5 checked in');
  for (const label of ['Oak · R004', 'Birch · Own band', 'Spruce · Returned', 'Elm · Rental needed', 'Pine · Rental needed']) {
    expect(roster().getByRole('button', { name: new RegExp('Skirmesh wristband for ' + label) })).toBeEnabled();
  }
  expect(screen.queryByText('Verify own')).toBeNull();
  expect(screen.getByText('Need a rental')).toHaveTextContent('2');
});
