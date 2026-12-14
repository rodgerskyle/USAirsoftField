import React from 'react';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { onValue, runTransaction } from 'firebase/database';
import PartyRentalHold from './PartyRentalHold';

jest.mock('firebase/database', () => ({
  onValue: jest.fn(), runTransaction: jest.fn(), child: (ref, path) => ref + '/' + path,
}));

afterEach(() => jest.restoreAllMocks());

const id = 'b'.repeat(64);
const booking = { bookingId: id, title: 'Birthday', start: '2030-07-12T19:00:00Z', end: '2030-07-12T21:00:00Z' };
const firebase = { rentals: () => 'rentals', rentalOptions: () => 'options', rentalGroups: () => 'group', birthdayHolds: () => 'birthdayHolds' };
const group = { id: 'party-group', readiness: { rentalsRequested: 7 } };
let desk;
let watchers;
const snap = path => ({ val: () => path.split('/').reduce((node, key) => node?.[key], desk) ?? null });
const emit = () => watchers.forEach(watcher => watcher.fn(snap(watcher.path)));
const show = props => <PartyRentalHold firebase={firebase} booking={booking} {...props} />;

beforeEach(() => {
  desk = { options: { 0: { value: 'mask', label: 'Mask', max: 4, stock: 0 } } };
  watchers = [];
  jest.clearAllMocks();
  jest.spyOn(window, 'confirm').mockReturnValue(true);
  onValue.mockImplementation((path, fn) => {
    const watcher = { path, fn };
    watchers.push(watcher);
    fn(snap(path));
    return () => { watchers = watchers.filter(item => item !== watcher); };
  });
  runTransaction.mockImplementation(async (ref, update) => {
    expect(ref).toBe('rentals');
    const next = update(desk);
    if (next === undefined) return { committed: false };
    desk = next;
    emit();
    return { committed: true };
  });
});

test('confirms available stock before a guest roster exists and preserves the unfilled request', async () => {
  const view = render(show({}));
  fireEvent.click(screen.getByRole('button', { name: 'Manage rental hold' }));
  fireEvent.change(await screen.findByLabelText('Requested Mask'), { target: { value: '7' } });
  expect(screen.getByLabelText('Confirm Mask')).toHaveValue(4);
  expect(screen.getByText('Short by 3')).toBeVisible();
  window.confirm.mockReturnValueOnce(false);
  fireEvent.click(screen.getByRole('button', { name: 'Confirm rental hold' }));
  expect(window.confirm).toHaveBeenCalledWith(expect.stringContaining('Mask: 0 → 4 confirmed'));
  expect(runTransaction).not.toHaveBeenCalled();
  expect(screen.getByLabelText('Requested Mask')).toHaveValue(7);
  fireEvent.click(screen.getByRole('button', { name: 'Confirm rental hold' }));
  await waitFor(() => expect(desk.birthdayHolds[id].items[0]).toMatchObject({ requested: 7, quantity: 4, claimed: 0 }));
  expect(desk.birthdayHolds[id].groupId).toBeUndefined();
  view.rerender(show({ group, showRentalLinks: true }));
  await waitFor(() => expect(desk.birthdayHolds[id].groupId).toBe('party-group'));
  expect(desk.birthdayHolds[id].items[0].quantity).toBe(4);
  expect(await screen.findByText(/Rental requests changed from 0 to 7/)).toBeVisible();
  expect(await screen.findByText(/Rental pickup opens/)).toBeVisible();
  expect(screen.queryByRole('link', { name: 'Open rental form' })).toBeNull();
});

test('flags a guest count change and releases the hold without modifying its open gear', async () => {
  desk.birthdayHolds = { [id]: { ...booking, groupId: group.id, revision: 'first-revision',
    guestRequestsAtConfirmation: 4, items: [{ value: 'mask', requested: 4, quantity: 4, claimed: 1 }] } };
  desk.group = { 0: { name: 'Existing rental', participants: [{ name: 'Guest', rentals: [{ value: 'mask', number: '4' }] }] } };
  const originalForm = JSON.stringify(desk.group);
  render(show({ group }));
  expect(await screen.findByText(/Rental requests changed from 4 to 7/)).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: 'Manage rental hold' }));
  const release = await screen.findByRole('button', { name: 'Release unused rental hold' });
  window.confirm.mockReturnValueOnce(false);
  fireEvent.click(release);
  expect(window.confirm).toHaveBeenCalledWith(expect.stringContaining('release 3 units from the hold. 1 unit already counted toward rental forms.'));
  expect(runTransaction).not.toHaveBeenCalled();
  await act(async () => fireEvent.click(release));
  expect(desk.birthdayHolds[id]).toBeUndefined();
  expect(JSON.stringify(desk.group)).toBe(originalForm);
});

test('requires approval before an existing party form takes units from an unallocated hold', async () => {
  desk.birthdayHolds = { [id]: { ...booking, revision: 'before-link', items: [{value: 'mask', quantity: 3, claimed: 0}] } };
  desk.options[0].stock = 1;
  desk.group = {0: { checkInGroup: {id: group.id, date: '2030-07-12'}, available: [{value: 'mask', amount: 1}] }};
  render(show({ group }));
  const link = await screen.findByRole('button', { name: 'Link existing rental gear to hold' });
  expect(desk.birthdayHolds[id].groupId).toBeUndefined();
  expect(window.confirm).not.toHaveBeenCalled();
  window.confirm.mockReturnValueOnce(false);
  fireEvent.click(link);
  expect(desk.group[0].birthdayClaims).toBeUndefined();
  fireEvent.click(link);
  await waitFor(() => expect(desk.birthdayHolds[id].items[0].claimed).toBe(1));
});
