import React from 'react';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { HelmetProvider } from 'react-helmet-async';
import { MemoryRouter } from 'react-router-dom';
import { webcrypto } from 'crypto';
import { TextEncoder } from 'util';
import { get, onValue, runTransaction } from 'firebase/database';
import { requestStaffFieldTool } from '../constants/fieldStaffApi';
import Birthday from './Birthday';
import { partyBookingKey } from '../constants/partyBookingKey';
import AuthUserContext from '../session/context';

jest.mock('../Firebase', () => ({ withFirebase: Component => Component }));
jest.mock('../session', () => ({ withAuthorization: () => Component => Component }));
jest.mock('firebase/database', () => ({ get: jest.fn(), onValue: jest.fn(), runTransaction: jest.fn(), child: (base, key) => base + '/' + key }));
jest.mock('../constants/fieldStaffApi', () => ({ ...jest.requireActual('../constants/fieldStaffApi'), requestStaffFieldTool: jest.fn() }));
// Use the real editor and save flows with explicit slot/event selections.
jest.mock('react-big-calendar', () => ({
  Views: { MONTH: 'month' },
  momentLocalizer: () => ({}),
  Calendar: ({ events, onSelectSlot, onSelectEvent, titleAccessor, tooltipAccessor, eventPropGetter, components }) => <>
    <button type="button" onClick={() => onSelectSlot({ start: new Date('2026-12-05T20:00:00.000Z'), end: new Date('2026-12-06T00:00:00.000Z') })}>Select game-day slot</button>
    {events.map(event => <button type="button" key={event.index} aria-label={event.title}
      title={titleAccessor(event)} {...eventPropGetter(event)} onClick={() => onSelectEvent(event)}>
      <span title={tooltipAccessor(event)}><components.event event={event} title={titleAccessor(event)} /></span>
    </button>)}
  </>,
}));

afterEach(() => jest.restoreAllMocks());

const ref = {};
const staff = {
  auth: { currentUser: { uid: 'fixture-staff' } }, calendar: () => ref, rentals: () => 'rentals', birthdayHolds: () => 'rentals/birthdayHolds',
  sendPartyOrganizerText: () => async () => ({ data: { status: 'unsent', lastFour: '0123', count: 0 } }),
};
const clone = value => JSON.parse(JSON.stringify(value));
const openPage = (actor = { uid: 'fixture-staff', roles: { WAIVER: true } }) => render(<AuthUserContext.Provider value={actor}><HelmetProvider><MemoryRouter future={{ v7_startTransition: true, v7_relativeSplatPath: true }}><Birthday firebase={staff} /></MemoryRouter></HelmetProvider></AuthUserContext.Provider>);
let records;
let listener;
let guardListener;
let desk;
let loseAck;

beforeAll(() => {
  Object.defineProperty(global, 'TextEncoder', { value: TextEncoder, configurable: true });
  Object.defineProperty(global, 'crypto', { value: webcrypto, configurable: true });
});

beforeEach(() => {
  records = {};
  desk = {};
  guardListener = null;
  loseAck = false;
  jest.clearAllMocks();
  jest.spyOn(window, 'confirm').mockReturnValue(true);
  get.mockImplementation(async path => ({ val: () => path.slice('rentals/'.length).split('/').reduce((obj, key) => obj?.[key], desk) ?? null }));
  onValue.mockImplementation((location, callback) => {
    if (location !== ref) {
      if (location === 'rentals/birthdayCalendarGuards') {
        guardListener = () => callback({ val: () => desk.birthdayCalendarGuards || null });
        guardListener();
        return () => { guardListener = null; };
      }
      callback({ val: () => null });
      return () => {};
    }
    listener = () => callback({ val: () => clone(records) });
    listener();
    return () => {};
  });
  runTransaction.mockImplementation(async (location, update) => {
    if (location === 'rentals') {
      const updated = update(desk);
      if (updated === undefined) return { committed: false };
      desk = updated;
      guardListener?.();
      return { committed: Boolean(desk) };
    }
    const next = update(clone(records));
    if (next === undefined) return { committed: false };
    records = next;
    listener();
    if (loseAck) {
      loseAck = false;
      throw new Error('Connection interrupted.');
    }
    return { committed: true };
  });
  requestStaffFieldTool.mockResolvedValue({ group: null });
});

test('starts a booking from a date and saves the selected start and end times', async () => {
  openPage();
  fireEvent.change(await screen.findByLabelText('Booking date'), { target: { value: '2026-12-12' } });
  fireEvent.click(screen.getByRole('button', { name: 'Add booking' }));
  fireEvent.change(screen.getByLabelText('Group Name'), { target: { value: 'Saturday party' } });
  fireEvent.change(screen.getByLabelText('Organizer first name'), { target: { value: 'Jamie' } });
  fireEvent.change(screen.getByLabelText('Organizer mobile number'), { target: { value: '(530) 555-0140' } });
  const creator = screen.getByLabelText(/Booked by \(staff name\)/i);
  expect(creator).toBeRequired();
  const create = screen.getByRole('button', { name: 'Create' });
  expect(create).toBeDisabled();
  fireEvent.change(creator, { target: { value: '   ' } });
  expect(create).toBeDisabled();
  fireEvent.change(creator, { target: { value: '  Alex R.  ' } });
  expect(create).toBeEnabled();
  expect(screen.getByLabelText('Party type')).toHaveValue('airsoft');
  fireEvent.change(screen.getByLabelText('Party type'), { target: { value: 'nerf' } });
  const start = within(screen.getByRole('group', { name: 'Start time' }));
  const end = within(screen.getByRole('group', { name: 'End time' }));
  fireEvent.change(start.getByLabelText('Hour'), { target: { value: '13' } });
  fireEvent.change(start.getByLabelText('Minutes'), { target: { value: '20' } });
  fireEvent.change(end.getByLabelText('Hour'), { target: { value: '15' } });
  fireEvent.change(end.getByLabelText('Minutes'), { target: { value: '40' } });
  fireEvent.click(screen.getByRole('button', { name: 'Create' }));
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  const [booking] = Object.values(records);
  expect(booking).toMatchObject({ partyType: 'nerf', createdByName: 'Alex R.', organizerFirstName: 'Jamie', organizerPhone: '(530) 555-0140' });
  expect(screen.getByRole('button', { name: 'Saturday party' })).toHaveAttribute('title', 'Nerf · Saturday party');
  fireEvent.click(screen.getByRole('button', { name: 'Saturday party' }));
  expect(screen.getByText('Booked by')).toHaveTextContent('Booked by Alex R.');
  expect(screen.queryByLabelText(/Booked by \(staff name\)/i)).toBeNull();
  expect(screen.getByLabelText('Organizer first name')).toHaveValue('Jamie');
  expect(screen.getByLabelText('Organizer mobile number')).toHaveValue('(530) 555-0140');
  fireEvent.change(screen.getByLabelText('Organizer mobile number'), { target: { value: '530-555-0123' } });
  expect(screen.getByLabelText('Party type')).toHaveValue('nerf');
  fireEvent.change(screen.getByLabelText('Party type'), { target: { value: 'airsoft' } });
  fireEvent.click(screen.getByRole('button', { name: 'Update' }));
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  expect(records[0].bookingId).toBe(booking.bookingId);
  expect(records[0]).toMatchObject({ partyType: 'airsoft', createdByName: 'Alex R.', organizerPhone: '530-555-0123' });
  expect(screen.getByRole('button', { name: 'Saturday party' })).toHaveAttribute('title', 'Airsoft · Saturday party');
  expect(new Date(booking.start)).toEqual(new Date('2026-12-12T21:20:00Z'));
  expect(new Date(booking.end)).toEqual(new Date('2026-12-12T23:40:00Z'));
  fireEvent.click(screen.getByRole('button', { name: 'Add booking' }));
  expect(screen.getByLabelText(/Booked by \(staff name\)/i)).toHaveValue('');
  expect(screen.getByRole('button', { name: 'Create' })).toBeDisabled();
});

test('retrying create after a lost acknowledgment keeps the original reservation', async () => {
  openPage();
  fireEvent.click(await screen.findByRole('button', { name: 'Select game-day slot' }));
  fireEvent.change(screen.getByLabelText('Group Name'), { target: { value: 'Fixture birthday' } });
  fireEvent.change(screen.getByLabelText(/Booked by \(staff name\)/i), { target: { value: 'Taylor' } });
  loseAck = true;
  fireEvent.click(screen.getByRole('button', { name: 'Create' }));
  expect(await screen.findByText('Connection interrupted.')).toBeInTheDocument();
  const saved = clone(records);
  expect(Object.values(saved)).toHaveLength(1);
  fireEvent.click(screen.getByRole('button', { name: 'Create' }));
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  expect(records).toEqual(saved);
  expect(requestStaffFieldTool.mock.calls.filter(([, , , options]) => options.method === 'POST')).toHaveLength(0);
});

test('edits the selected saved booking, retries group refresh alone, and rejects stale later edits', async () => {
  const booking = { bookingId: 'a'.repeat(64), title: 'November party', size: 12, start: '2026-11-21T18:00:00.000Z', end: '2026-11-21T20:00:00.000Z', staffOnly: 'fixture' };
  records = { 4: booking, 9: { ...booking, bookingId: 'b'.repeat(64), title: 'Other group' } };
  const refreshCalls = () => requestStaffFieldTool.mock.calls.filter(([, , path]) => path === '/api/check-in-groups');
  requestStaffFieldTool.mockImplementation(async (_firebase, _uid, path) => {
    if (path === '/api/check-in-groups' && refreshCalls().length === 1) throw new Error('Offline');
    return { group: null };
  });
  openPage();
  fireEvent.click(await screen.findByRole('button', { name: 'November party' }));
  expect(screen.getByText('Staff name not recorded')).toBeVisible();
  expect(screen.getByLabelText('Party type')).toHaveValue('');
  fireEvent.change(screen.getByLabelText('Group Name'), { target: { value: 'Updated party' } });
  fireEvent.click(screen.getByRole('button', { name: 'Update' }));
  // Rendering the calendar and waiting for the failed group refresh can take
  // longer than the default one-second DOM wait on a busy test worker.
  const retry = await screen.findByRole('button', { name: 'Retry group update' }, { timeout: 8000 });
  expect(records[4]).toMatchObject({ title: 'Updated party', staffOnly: 'fixture', bookingId: booking.bookingId });
  expect(records[4]).not.toHaveProperty('partyType');
  expect(records[4]).not.toHaveProperty('createdByName');
  expect(records[9].title).toBe('Other group');
  const writes = runTransaction.mock.calls.length;
  fireEvent.click(retry);
  await waitFor(() => expect(screen.queryByRole('button', { name: 'Retry group update' })).toBeNull());
  expect(refreshCalls()).toHaveLength(2);
  expect(refreshCalls()[1]).toEqual([staff, 'fixture-staff', '/api/check-in-groups', { method: 'POST', body: { action: 'refreshPartyCalendar', bookingId: booking.bookingId } }]);
  expect(runTransaction).toHaveBeenCalledTimes(writes);

  fireEvent.click(screen.getByRole('button', { name: 'Updated party' }));
  act(() => {
    records = { ...records, 4: { ...records[4], staffOnly: 'concurrent fixture' } };
    listener();
  });
  fireEvent.change(screen.getByLabelText('Group Name'), { target: { value: 'Stale edit' } });
  fireEvent.click(screen.getByRole('button', { name: 'Update' }));
  expect(await screen.findByText(/reopen it on the calendar/i)).toBeVisible();
  expect(records[4].title).toBe('Updated party');
  expect(records[4].staffOnly).toBe('concurrent fixture');
  expect(refreshCalls()).toHaveLength(2);
});


test('staff can create and copy a code immediately after saving, reopen it, and never see the old code after a reservation changes', async () => {
  let group = null;
  requestStaffFieldTool.mockImplementation(async (_firebase, _uid, path, options) => {
    expect(path.startsWith('/api/party-check-in')).toBe(true);
    if (options.method === 'POST') {
      expect(options.body.action).toBe('create');
      group = { id: 'group-id', name: 'Party group', date: options.body.date, code: 'Group123456789AZ' };
    }
    return { group };
  });
  openPage({ uid: 'fixture-staff', roles: { ADMIN: true } });
  fireEvent.click(await screen.findByRole('button', { name: 'Select game-day slot' }));
  fireEvent.change(screen.getByLabelText('Group Name'), { target: { value: 'Fixture birthday' } });
  fireEvent.change(screen.getByLabelText(/Booked by \(staff name\)/i), { target: { value: 'Casey' } });
  fireEvent.click(screen.getByRole('button', { name: 'Create' }));
  expect(await screen.findByRole('heading', { name: 'Party saved' })).toBeVisible();
  fireEvent.click(await screen.findByRole('button', { name: 'Create group code' }));
  expect(await screen.findByLabelText('Group code')).toHaveValue('Group123456789AZ');
  fireEvent.click(screen.getByRole('button', { name: 'Fixture birthday' }));
  expect(await screen.findByLabelText('Group code')).toHaveValue('Group123456789AZ');
  expect(screen.queryByRole('heading', { name: 'Party saved' })).toBeNull();
  act(() => { records = { 4: { ...records[0], title: 'Rescheduled fixture' } }; listener(); });
  expect(screen.queryByLabelText('Group code')).toBeNull();
  expect(screen.getByText(/reopen it on the calendar to manage its group code/i)).toBeVisible();
});

test('texting from the calendar requires current saved party details and contact', async () => {
  const booking = { bookingId: 'd'.repeat(64), title: 'Private party', size: 12,
    start: '2026-12-12T18:00:00.000Z', end: '2026-12-12T20:00:00.000Z',
    organizerFirstName: 'Jamie', organizerPhone: '5305550123' };
  records = { 0: booking };
  requestStaffFieldTool.mockResolvedValue({ group: { name: 'Private party', date: '2026-12-12',
    code: 'Group123456789AZ', organizerToken: 'f'.repeat(64) } });
  openPage({ uid: 'fixture-staff', roles: { WAIVER: true } });
  fireEvent.click(await screen.findByRole('button', { name: booking.title }));
  const send = await screen.findByRole('button', { name: 'Text organizer link' });
  await waitFor(() => expect(send).toBeEnabled());
  fireEvent.change(screen.getByLabelText('Group Name'), { target: { value: 'Different party' } });
  expect(send).toBeDisabled();
  fireEvent.change(screen.getByLabelText('Group Name'), { target: { value: booking.title } });
  fireEvent.change(screen.getByLabelText('Organizer mobile number'), { target: { value: '5305550140' } });
  expect(send).toBeDisabled();
  fireEvent.change(screen.getByLabelText('Organizer mobile number'), { target: { value: booking.organizerPhone } });
  expect(send).toBeEnabled();
  act(() => {
    records = { 0: { ...booking, organizerPhone: '5305550198' } };
    listener();
  });
  expect(screen.queryByRole('button', { name: 'Text organizer link' })).toBeNull();
});

test('reschedules a booking to a new Pacific date while preserving its field start time across DST', async () => {
  records = { 0: { bookingId: 'a'.repeat(64), title: 'Saturday birthday', start: '2027-03-13T22:00:00.000Z', end: '2027-03-14T00:00:00.000Z' } };
  openPage();
  fireEvent.click(await screen.findByRole('button', { name: 'Saturday birthday' }));
  fireEvent.change(screen.getByLabelText('Party date (Pacific)'), { target: { value: '2027-03-20' } });
  fireEvent.click(screen.getByRole('button', { name: 'Update' }));
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  expect(records[0]).toMatchObject({ start: '2027-03-20T21:00:00.000Z', end: '2027-03-20T23:00:00.000Z' });
});

test('staff can finish a canceled party hold from the calendar after reloading without the original row', async () => {
  const id = 'c'.repeat(64);
  const slot = { title: 'Canceled party', start: '2027-03-20T21:00:00.000Z', end: '2027-03-20T23:00:00.000Z' };
  desk.birthdayCalendarGuards = { [id]: { status: 'pending', operationId: 'cancel-recovery', oldBooking: slot } };
  desk.birthdayHolds = { [id]: { bookingId: id, ...slot, revision: 'hold-before-cancel', items: [] } };
  openPage({ uid: 'fixture-staff', roles: { WAIVER: true } });
  fireEvent.click(await screen.findByRole('button', { name: 'Recover interrupted change' }));
  await waitFor(() => expect(screen.queryByRole('button', { name: 'Recover interrupted change' })).toBeNull());
  expect(desk.birthdayCalendarGuards[id].status).toBe('committed');
  expect(desk.birthdayHolds[id]).toBeUndefined();
});

test('declining a move or cancellation with a hold preserves the calendar, gear, and edit dialog', async () => {
  const id = 'b'.repeat(64);
  const booking = { bookingId: id, title: 'Gear party', start: '2030-07-12T19:00:00Z', end: '2030-07-12T21:00:00Z' };
  records = { 0: booking };
  desk.birthdayHolds = { [id]: { ...booking, revision: 'first', items: [{ value: 'mask', label: 'Mask', quantity: 3, claimed: 0 }] } };
  window.confirm.mockReturnValue(false);
  openPage();
  fireEvent.click(await screen.findByRole('button', { name: 'Gear party' }));
  fireEvent.change(screen.getByLabelText('Party date (Pacific)'), { target: { value: '2030-07-13' } });
  fireEvent.click(screen.getByRole('button', { name: 'Update' }));
  await waitFor(() => expect(window.confirm).toHaveBeenCalledWith(expect.stringContaining('Mask: move 3 units held for pickup.')));
  fireEvent.click(screen.getByRole('button', { name: 'Remove' }));
  await waitFor(() => expect(window.confirm).toHaveBeenCalledWith(expect.stringContaining('release 3 units from the hold')));
  expect(runTransaction).not.toHaveBeenCalled();
  expect(records[0]).toEqual(booking);
  expect(desk.birthdayHolds[id].items[0].quantity).toBe(3);
  expect(screen.getByRole('dialog')).toBeVisible();
  window.confirm.mockImplementationOnce(() => {
    // Another desk reduces the hold between the preview and the calendar guard.
    desk.birthdayHolds[id].items[0].quantity = 2;
    return true;
  });
  fireEvent.click(screen.getByRole('button', { name: 'Remove' }));
  await screen.findByText(/Review the current birthday inventory and confirm again/);
  expect(records[0]).toEqual(booking);
  expect(desk.birthdayCalendarGuards).toBeUndefined();
});

test('the Companion date opens creation with a deposit, then records cumulative partial and full payments', async () => {
  window.history.replaceState({}, '', '/admin/birthday?newBooking=2027-01-09');
  try { openPage(); } finally { window.history.replaceState({}, '', '/'); }
  expect(await screen.findByText(/New booking · Jan 9, 2027/)).toBeVisible();
  const enter = (label, value) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
  const click = label => fireEvent.click(screen.getByLabelText(label));
  const save = async name => {
    fireEvent.click(screen.getByRole('button', { name }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  };
  const reopen = () => fireEvent.click(screen.getByRole('button', { name: 'Team birthday' }));
  enter('Group Name', 'Team birthday');
  expect(screen.getByText('Enter the party cost')).toBeVisible();
  enter(/Total party cost/, '350.25');
  expect(screen.getByText('$350.25')).toBeVisible();
  enter(/Booked by \(staff name\)/i, 'Morgan');
  expect(screen.getByLabelText('Unpaid')).toBeChecked();
  click('Deposit received');
  expect(screen.getByLabelText('Deposit only')).toBeChecked();
  expect(screen.queryByLabelText(/Total paid/)).toBeNull();
  enter(/Deposit amount/, '50');
  expect(screen.getByText('$300.25')).toBeVisible();
  enter('Receipt #', 'D-123');
  await save('Create');
  expect(records[0]).toMatchObject({ deposit: true, depositAmt: '50', receipt: 'D-123' });
  expect(records[0].paidAmountCents).toBeNull();
  expect(records[0].totalCostCents).toBe(35025);
  const { bookingId } = records[0];
  reopen();
  expect(screen.getByLabelText(/Deposit amount/)).toHaveValue('50');
  expect(screen.getByLabelText(/Total party cost/)).toHaveValue('350.25');
  expect(screen.getByText('$300.25')).toBeVisible();
  click('Partially paid');
  const update = screen.getByRole('button', { name: 'Update' });
  expect(update).toBeDisabled();
  enter(/Total paid/, '49.99');
  expect(update).toBeDisabled();
  enter(/Total paid/, '350.25');
  expect(update).toBeDisabled();
  enter(/Total paid/, '125.50');
  expect(screen.getByText('$224.75')).toBeVisible();
  await save('Update');
  expect(records[0]).toMatchObject({ bookingId, paymentStatus: 'partial', paidAmountCents: 12550, depositAmt: '50' });
  reopen();
  expect(screen.getByLabelText('Partially paid')).toBeChecked();
  expect(screen.getByLabelText(/Total paid/)).toHaveValue('125.50');
  click('Paid in full');
  expect(screen.getByLabelText(/Total paid/)).toHaveValue('');
  enter(/Total paid/, '350.24');
  expect(screen.getByText('$0.01')).toBeVisible();
  expect(screen.getByRole('button', { name: 'Update' })).toBeDisabled();
  enter(/Total paid/, '350.25');
  expect(screen.getByText('$0.00')).toBeVisible();
  await save('Update');
  expect(records[0]).toMatchObject({ bookingId, paymentStatus: 'full', paidAmountCents: 35025, receipt: 'D-123' });
  reopen();
  expect(screen.getByLabelText('Paid in full')).toBeChecked();
  expect(screen.getByLabelText(/Total paid/)).toHaveValue('350.25');
  click('Deposit only');
  expect(screen.getByText('$300.25')).toBeVisible();
  await save('Update');
  expect(records[0]).toMatchObject({ deposit: true, depositAmt: '50', receipt: 'D-123', paidAmountCents: null, paymentStatus: null });
  fireEvent.click(screen.getByRole('button', { name: 'Add booking' }));
  expect(screen.getByLabelText('Unpaid')).toBeChecked();
  expect(screen.queryByLabelText('Receipt #')).toBeNull();
});

test('matches each booking to the legend and reflects live payment changes without exposing amounts', async () => {
  const booking = { start: '2027-01-09T18:00:00Z', end: '2027-01-09T21:00:00Z', partyType: 'airsoft', size: 10 };
  const statuses = [
    ['full', 'Paid in full', { deposit: true, paymentStatus: 'full', paidAmountCents: 36025 }],
    ['partial', 'Partially paid', { deposit: true, paymentStatus: 'partial', paidAmountCents: 12025 }],
    ['deposit', 'Deposit only', { deposit: true, depositAmt: '50.00', receipt: 'private-receipt' }],
    ['unpaid', 'Unpaid', { deposit: false, depositAmt: '50.00' }],
    ['unpaid', 'Unpaid', {}],
  ];
  records = statuses.map(([, , fields], index) => ({ ...booking, title: 'Group ' + index, ...fields }));
  openPage();
  const legend = await screen.findByRole('group', { name: 'Payment legend' });
  const at = index => screen.getByRole('button', { name: 'Group ' + index });
  statuses.forEach(([kind, label], index) => {
    expect(within(legend).getByText(label)).toHaveClass('party-payment-' + kind);
    expect(at(index)).toHaveClass('party-payment-' + kind);
    expect(at(index)).toHaveTextContent(label);
    expect(at(index)).toHaveTextContent('Group ' + index + ' (10) · Airsoft');
    expect(at(index)).not.toHaveTextContent(/36025|12025|50.00|private-receipt/);
    expect(at(index).firstChild).toHaveAttribute('title', 'Airsoft · Group ' + index + ' (10) · ' + label);
  });
  act(() => {
    records[2] = { ...records[2], paymentStatus: 'full', paidAmountCents: 24500 };
    listener();
  });
  expect(at(2)).toHaveClass('party-payment-full');
  expect(at(2)).toHaveTextContent('Paid in full');
  expect(runTransaction).not.toHaveBeenCalled();
});

test('a Companion link selects the right legacy booking by date and key for a calendar name edit', async () => {
  const party = { title: 'Saved party', start: '2027-01-09T18:00:00Z', end: '2027-01-09T21:00:00Z', totalCostCents: 20525 };
  records = { 4: party, 9: { ...party, title: 'Different party' } };
  const key = await partyBookingKey(party);
  window.history.replaceState({}, '', '/admin/birthday?partyDate=2027-01-09&partyKey=' + key);
  try { openPage(); } finally { window.history.replaceState({}, '', '/'); }
  const title = await screen.findByLabelText('Group Name');
  expect(title).toHaveValue('Saved party');
  expect(screen.getByText('$205.25')).toBeVisible();
  fireEvent.change(title, { target: { value: 'New calendar name' } });
  fireEvent.click(screen.getByRole('button', { name: 'Update' }));
  await waitFor(() => expect(records[4].title).toBe('New calendar name'));
  expect(records[4].totalCostCents).toBe(20525);
  expect(records[9].title).toBe('Different party');
});
