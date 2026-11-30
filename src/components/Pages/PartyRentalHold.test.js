import React from 'react';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { onValue, runTransaction } from 'firebase/database';
import PartyRentalHold from './PartyRentalHold';

jest.mock('firebase/database', () => ({
  onValue: jest.fn(), runTransaction: jest.fn(), child: (ref, path) => ref + '/' + path,
}));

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
  onValue.mockImplementation((path, fn) => {
    const watcher = { path, fn };
    watchers.push(watcher);
    fn(snap(path));
    return () => { watchers = watchers.filter(item => item !== watcher); };
  });
  runTransaction.mockImplementation(async (ref, update) => {
    expect(ref).toBe('rentals');
    desk = update(desk);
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
  await act(async () => fireEvent.click(await screen.findByRole('button', { name: 'Release unused rental hold' })));
  expect(desk.birthdayHolds[id]).toBeUndefined();
  expect(JSON.stringify(desk.group)).toBe(originalForm);
});
