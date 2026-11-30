import { runTransaction } from 'firebase/database';
import { beginBirthdayCalendarChange, saveBirthdayHold } from '../Pages/Rentals/utils/birthdayHolds';
import { mutateCalendarWithBirthdayHold, recoverBirthdayCalendarChange } from './calendarBirthdayHold';

jest.mock('firebase/database', () => ({ runTransaction: jest.fn() }));
const bookingId = 'b'.repeat(64);
const booking = { bookingId, title: 'Saturday party', start: '2080-03-16T18:00:00.000Z', end: '2080-03-16T20:00:00.000Z' };
const moved = { ...booking, start: '2080-03-23T18:00:00.000Z', end: '2080-03-23T20:00:00.000Z' };
const firebase = { calendar: () => 'calendar', rentals: () => 'rentals' };
const hold = { ...booking, revision: 'original', items: [{ value: 'kit', label: 'Kit', quantity: 3, requested: 4, claimed: 0 }] };
const changes = { action: 'edit', index: '4', original: booking, originalCalendar: { 4: booking }, values: moved };
let data;
let beforeCalendar;
let afterCalendar;
let denyFinish;

beforeEach(() => {
  data = { calendar: { 4: booking }, rentals: {
    options: { k: { value: 'kit', label: 'Kit', stock: 0, max: 3 } }, birthdayHolds: { [bookingId]: hold },
  } };
  beforeCalendar = null;
  afterCalendar = null;
  denyFinish = false;
  runTransaction.mockImplementation(async (ref, update) => {
    if (ref === 'calendar' && beforeCalendar) {
      const action = beforeCalendar;
      beforeCalendar = null;
      await action();
    }
    // First evaluation may see an empty local cache. Only the server's
    // evaluation is allowed to change the desk.
    update(null);
    const next = update(data[ref]);
    if (next === undefined) return { committed: false };
    if (denyFinish && ref === 'rentals' && next?.birthdayCalendarGuards?.[bookingId]?.status === 'committed') {
      throw Error('temporarily offline');
    }
    data[ref] = next && Object.keys(next).length ? next : null;
    if (ref === 'calendar' && afterCalendar) {
      const action = afterCalendar;
      afterCalendar = null;
      action();
    }
    return { committed: true };
  });
});

test('a move transfers a partial confirmation and the target rejects another request while the calendar is saving', async () => {
  beforeCalendar = async () => {
    expect(data.rentals.birthdayHolds[bookingId].pendingWindow).toMatchObject({ start: moved.start });
    await expect(saveBirthdayHold('rentals', { ...moved, bookingId: 'c'.repeat(64), items: [{ value: 'kit', quantity: 1 }] }))
      .rejects.toThrow(/not enough/i);
    await expect(saveBirthdayHold('rentals', { ...booking, bookingId: 'd'.repeat(64), items: [{ value: 'kit', quantity: 1 }] }))
      .rejects.toThrow(/not enough/i);
  };
  const result = await mutateCalendarWithBirthdayHold(firebase, changes);
  expect(result.bookingId).toBe(bookingId);
  expect(data.calendar[4]).toMatchObject(moved);
  expect(data.rentals.birthdayHolds[bookingId]).toMatchObject({ start: moved.start, end: moved.end, items: hold.items });
  expect(data.rentals.birthdayHolds[bookingId].pendingWindow).toBeUndefined();
});

test('a full destination leaves the calendar and original reservation intact', async () => {
  const other = { ...hold, ...moved, bookingId: 'another' };
  data.rentals.birthdayHolds.another = other;
  const before = JSON.stringify(data);
  await expect(mutateCalendarWithBirthdayHold(firebase, changes)).rejects.toThrow(/original rental hold/i);
  expect(JSON.stringify(data)).toBe(before);
});

test('a lost calendar acknowledgment is recovered as a successful move', async () => {
  afterCalendar = () => { throw Error('acknowledgment lost'); };
  const result = await mutateCalendarWithBirthdayHold(firebase, changes);
  expect(result.bookingId).toBe(bookingId);
  expect(data.rentals.birthdayCalendarGuards[bookingId].status).toBe('committed');
  expect(data.rentals.birthdayHolds[bookingId].start).toBe(moved.start);
});

test('recovery fences a delayed calendar write from the interrupted staff device', async () => {
  beforeCalendar = async () => {
    const guard = data.rentals.birthdayCalendarGuards[bookingId];
    expect((await recoverBirthdayCalendarChange(firebase, bookingId, guard)).committed).toBe(false);
  };
  await expect(mutateCalendarWithBirthdayHold(firebase, changes)).rejects.toThrow(/reopen/i);
  expect(data.calendar[4]).toMatchObject(booking);
  expect(data.rentals.birthdayHolds[bookingId].revision).toBe('original');
  expect(data.rentals.birthdayCalendarGuards[bookingId].status).toBe('aborted');
});

test('a fresh desk finishes a cancellation after the last calendar entry disappeared and prevents stale holds', async () => {
  denyFinish = true;
  const form = { name: 'Existing pickup', checkInGroup: { id: 'group' }, available: [{ value: 'kit' }] };
  data.rentals.group = { '3': form };
  data.rentals.options.k.stock = 1;
  await expect(mutateCalendarWithBirthdayHold(firebase, { ...changes, action: 'remove' })).rejects.toThrow(/pending rental update/i);
  expect(data.calendar).toBeNull();
  const guard = data.rentals.birthdayCalendarGuards[bookingId];
  expect(guard.status).toBe('pending');
  denyFinish = false;
  expect((await recoverBirthdayCalendarChange(firebase, bookingId, guard)).committed).toBe(true);
  expect(data.rentals.birthdayHolds[bookingId]).toBeUndefined();
  expect(data.rentals.group['3']).toBe(form);
  expect(data.rentals.options.k.stock).toBe(1);
  await expect(saveBirthdayHold('rentals', { ...booking, items: [{ value: 'kit', quantity: 1 }] })).rejects.toThrow(/refresh/i);
});

test('an interrupted change stores only the booking title and interval beside gear', async () => {
  const privateBooking = { ...booking, notes: 'private notes', organizerPhone: '+15555550100', organizerToken: 'private link' };
  await beginBirthdayCalendarChange('rentals', {
    bookingId, oldBooking: privateBooking, newBooking: { ...privateBooking, ...moved }, operationId: 'test-operation',
  });
  expect(data.rentals.birthdayCalendarGuards[bookingId].oldBooking).toEqual({ title: booking.title, start: booking.start, end: booking.end });
  expect(data.rentals.birthdayCalendarGuards[bookingId].newBooking).toEqual({ title: moved.title, start: moved.start, end: moved.end });
});

test('staff can fix a local validation error without fencing their current booking edit', async () => {
  const invalid = { ...changes, values: { ...moved, organizerPhone: 'not a phone number' } };
  const before = JSON.stringify(data);
  await expect(mutateCalendarWithBirthdayHold(firebase, invalid)).rejects.toThrow(/mobile number/i);
  expect(JSON.stringify(data)).toBe(before);
  await mutateCalendarWithBirthdayHold(firebase, changes);
  expect(data.calendar[4].start).toBe(moved.start);
});
