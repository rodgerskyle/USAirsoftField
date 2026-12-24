import { webcrypto } from 'crypto';
import { TextEncoder } from 'util';
import { runTransaction } from 'firebase/database';
import { mutatePartyCalendar, newPartyBookingId, normalizeOrganizerPhone } from './partyCalendarRecords';
import { partyBalance, partyPaymentDraft, partyPaymentError, samePartyPayment } from './partyPayment';
import { partyBookingIdentity } from './partyBookingKey';

jest.mock('firebase/database', () => ({ runTransaction: jest.fn() }));
const ref = {};
const start = '2026-11-20T19:00:00.000Z';
const end = '2026-11-20T22:00:00.000Z';
const one = { title: 'Fixture party', size: '12', start, end, internal: { contact: 'fixture', audit: [2, 7] } };
const two = { ...one, title: 'Other fixture', notes: 'staff only' };

let server;
let retry;
const clone = value => JSON.parse(JSON.stringify(value));

beforeAll(() => {
  Object.defineProperty(global, 'TextEncoder', { value: TextEncoder, configurable: true });
  Object.defineProperty(global, 'crypto', { value: webcrypto, configurable: true });
});

beforeEach(() => {
  server = {};
  retry = null;
  runTransaction.mockReset();
  runTransaction.mockImplementation(async (location, update, options) => {
    expect(location).toBe(ref);
    expect(options).toEqual({ applyLocally: false });
    // RTDB compares the server revision and repeats the callback on conflict.
    let next = update(null);
    if (next === undefined) return { committed: false };
    next = update(clone(server));
    if (retry && next !== undefined) {
      server = retry(server);
      next = update(clone(server));
    }
    if (next === undefined) return { committed: false };
    server = clone(next);
    return { committed: true };
  });
});

test('a staff name is required before any new calendar entry can be written', async () => {
  for (const createdByName of [undefined, null, 3, ' ', '\u200b', '12', 'A\nB', 'a'.repeat(81)]) {
    await expect(mutatePartyCalendar(ref, { action: 'create', values: { ...one, createdByName } }))
      .rejects.toThrow(/staff member/);
  }
  expect(runTransaction).not.toHaveBeenCalled();
});

test('only creation sets the staff name and it does not change the booking identity', async () => {
  await mutatePartyCalendar(ref, { action: 'create', values: { ...one, createdByName: '  Renée O’Neill  ' } });
  const original = clone(server[0]);
  expect(original.createdByName).toBe('Renée O’Neill');
  expect(await partyBookingIdentity({ ...one, createdByName: 'Renée O’Neill' })).toBe(await partyBookingIdentity(one));
  await mutatePartyCalendar(ref, { action: 'edit', index: 0, original, values: { createdByName: 'Someone else', size: '14' } });
  expect(server[0]).toMatchObject({ createdByName: 'Renée O’Neill', bookingId: original.bookingId, size: '14' });
});

test('concurrent creates append after sparse numeric keys, preserve other fields and replay one request safely', async () => {
  server = { 0: one, 8: two, metadata: 'retain' };
  retry = rows => ({ ...rows, 9: { ...two, title: 'Concurrent booking' } });
  const bookingId = newPartyBookingId();
  expect(bookingId).toMatch(/^[a-f0-9]{64}$/);
  const action = { action: 'create', values: { ...one, title: 'New party', createdByName: 'Taylor' }, bookingId };
  const saved = await mutatePartyCalendar(ref, action);
  expect(saved).toEqual({ key: '10', bookingId, refreshBookingIds: [] });
  expect(server['0']).toEqual(one);
  expect(server['8']).toEqual(two);
  expect(server['9'].title).toBe('Concurrent booking');
  expect(server.metadata).toBe('retain');
  expect(server['10'].bookingId).toBe(bookingId);
  expect(server['10']).not.toHaveProperty('internal');
  retry = null;
  const committed = clone(server);
  expect(await mutatePartyCalendar(ref, action)).toEqual(saved);
  expect(server).toEqual(committed);
  await expect(mutatePartyCalendar(ref, { ...action, values: { ...two, createdByName: 'Taylor' } })).rejects.toThrow(/reopen/i);
  expect(server).toEqual(committed);
});

test('upgrades a unique legacy booking without losing private fields or unrelated simultaneous changes', async () => {
  server = [one, two];
  const prev = clone(server);
  const expected = await partyBookingIdentity(one);
  retry = rows => ({ ...rows, 1: { ...rows[1], notes: 'updated by another staff member' } });
  const saved = await mutatePartyCalendar(ref, { action: 'edit', index: 0, original: one, originalCalendar: prev, values: { title: 'Updated' } });
  expect(saved).toEqual({ key: '0', bookingId: expected, refreshBookingIds: [expected] });
  expect(server['0']).toEqual({ ...one, title: 'Updated', bookingId: expected });
  expect(server['1'].notes).toBe('updated by another staff member');
});

test('does not overwrite a concurrent edit, including a change to a private field', async () => {
  server = [one, two];
  const prev = clone(server);
  retry = rows => ({ ...rows, 0: { ...rows[0], internal: { ...rows[0].internal, audit: [2, 7, 9] } } });
  await expect(mutatePartyCalendar(ref, { action: 'edit', index: 0, original: one, originalCalendar: prev, values: { title: 'Mine' } })).rejects.toThrow(/reopen/i);
  expect(server['0'].title).toBe(one.title);
  expect(server['0'].internal.audit).toEqual([2, 7, 9]);
});

test('a moved durable booking is followed by ID while moved legacy rows must be reopened', async () => {
  const identified = { ...one, bookingId: newPartyBookingId() };
  const prev = [two, identified];
  server = [identified];
  const saved = await mutatePartyCalendar(ref, { action: 'remove', index: 1, original: identified, originalCalendar: prev });
  expect(saved.key).toBe('0');
  expect(server).toEqual({});
  server = [one];
  await expect(mutatePartyCalendar(ref, { action: 'remove', index: 1, original: one, originalCalendar: [two, one] })).rejects.toThrow(/reopen/i);
  expect(server[0]).toEqual(one);
});

test('distinguishes identical twins by immutable saved index, retires every ambiguous legacy ID and preserves fields', async () => {
  const last = { ...one, internal: { contact: 'other fixture', audit: [3] } };
  server = { 1: one, 3: clone(one), 5: last, 8: two };
  const oldIdentity = await partyBookingIdentity(one);
  const saved = await mutatePartyCalendar(ref, { action: 'edit', index: 3, original: clone(one), originalCalendar: clone(server), values: { title: 'Edited twin' } });
  const storedIds = ['1', '3', '5'].map(key => server[key].bookingId);
  expect(storedIds.every(id => /^[a-f0-9]{64}$/.test(id) && id !== oldIdentity)).toBe(true);
  expect(new Set(storedIds).size).toBe(3);
  expect(saved.refreshBookingIds).toEqual([oldIdentity, storedIds[1]]);
  expect(server['1']).toEqual({ ...one, bookingId: storedIds[0] });
  expect(server['3']).toEqual({ ...one, title: 'Edited twin', bookingId: storedIds[1] });
  expect(server['5']).toEqual({ ...last, bookingId: storedIds[2] });
  expect(server['8']).toEqual(two);
});

test('removing a legacy twin gives its survivor a new ID and never shifts an unrelated index', async () => {
  server = [one, clone(one), two];
  const oldIdentity = await partyBookingIdentity(one);
  const saved = await mutatePartyCalendar(ref, { action: 'remove', index: 0, original: one, originalCalendar: clone(server) });
  expect(saved.refreshBookingIds).toEqual([oldIdentity]);
  expect(server['0']).toBeUndefined();
  expect(server['1'].bookingId).toMatch(/^[a-f0-9]{64}$/);
  expect(server['1'].bookingId).not.toBe(oldIdentity);
  expect(server['2']).toEqual(two);
});

test('aborts when a concurrent legacy splice puts an indistinguishable sibling at the old index', async () => {
  server = [one, one, two];
  const prev = clone(server);
  retry = () => [one, two];
  await expect(mutatePartyCalendar(ref, { action: 'remove', index: 0, original: one, originalCalendar: prev })).rejects.toThrow(/reopen/i);
  expect(server).toEqual([one, two]);
});

test('legacy rows with invalid times remain repairable or removable', async () => {
  const damaged = { ...one, start: 'no time', end: null };
  server = { 4: damaged, 9: two };
  const repaired = await mutatePartyCalendar(ref, { action: 'edit', index: '4', original: damaged, originalCalendar: clone(server), values: { start, end } });
  expect(repaired.bookingId).toMatch(/^[a-f0-9]{64}$/);
  expect(server['4'].internal).toEqual(damaged.internal);
  expect(server['9']).toEqual(two);
  server = { 4: damaged, 9: two };
  const removed = await mutatePartyCalendar(ref, { action: 'remove', index: '4', original: damaged, originalCalendar: clone(server) });
  expect(removed).toEqual({ key: '4', bookingId: null, refreshBookingIds: [] });
  expect(server).toEqual({ 9: two });
});

test('rejects missing records and conflicting duplicate durable IDs', async () => {
  server = null;
  await expect(mutatePartyCalendar(ref, { action: 'remove', index: 0, original: one })).rejects.toThrow(/reopen/i);
  const identified = { ...one, bookingId: newPartyBookingId() };
  server = [identified, { ...two, bookingId: identified.bookingId }];
  await expect(mutatePartyCalendar(ref, { action: 'remove', index: 0, original: identified })).rejects.toThrow(/reopen/i);
  expect(server).toHaveLength(2);
});

test('a legacy shadow of a renamed identified booking cannot inherit its group when that booking is removed', async () => {
  const originalId = await partyBookingIdentity(one);
  const renamed = { ...one, title: 'New title', bookingId: originalId };
  server = { 0: renamed, 1: two };
  const before = clone(server);
  // This shadow was added after the editor opened and matches the OLD title.
  server[4] = { ...one, staffOnly: 'another family' };
  const removed = await mutatePartyCalendar(ref, { action: 'remove', index: 0, original: renamed, originalCalendar: before });
  expect(removed.refreshBookingIds).toEqual([originalId]);
  expect(server[0]).toBeUndefined();
  expect(server[1]).toEqual(two);
  expect(server[4].staffOnly).toBe('another family');
  expect(server[4].bookingId).toMatch(/^[a-f0-9]{64}$/);
  expect(server[4].bookingId).not.toBe(originalId);
});

test('normalizes formatted organizer numbers and rejects malformed numbers before saving', async () => {
  expect(normalizeOrganizerPhone('(530) 555-0140')).toBe('+15305550140');
  expect(normalizeOrganizerPhone('1-530-555-0140')).toBe('+15305550140');
  expect(normalizeOrganizerPhone('+44 7700 900123')).toBe('+447700900123');
  expect(normalizeOrganizerPhone('530-555-0140 ext 4')).toBeNull();
  await expect(mutatePartyCalendar(ref, { action: 'create', values: { ...one, createdByName: 'Taylor', organizerPhone: '530-555' } }))
    .rejects.toThrow(/mobile number/);
  expect(runTransaction).not.toHaveBeenCalled();
});

const payment = { deposit: false, depositAmt: '', receipt: 'R-17', paymentStatus: 'partial', paidAmount: '125.50' };

test.each(['partial', 'full'])('creates a %s payment with no separate deposit and stores exact cents', async paymentStatus => {
  await mutatePartyCalendar(ref, { action: 'create', values: { ...one, createdByName: 'Casey',
    payment: { ...payment, paymentStatus, paidAmount: '$1,023.01' } } });
  expect(server[0]).toMatchObject({ deposit: false, depositAmt: 0, receipt: 'R-17', paymentStatus, paidAmountCents: 102301 });
  expect(server[0]).not.toHaveProperty('payment');
});

test('blocks invalid totals before a calendar write, including deposit double entry', async () => {
  for (const paidAmount of ['', '0', '-1', '3.005', '1e3', 'oops', '1,50', '9007199254740992', '25.00', '50.00']) {
    const values = { ...one, createdByName: 'Casey', payment: { ...payment, deposit: true, depositAmt: '50', paidAmount } };
    await expect(mutatePartyCalendar(ref, { action: 'create', values })).rejects.toThrow(/total paid|deposit/i);
  }
  expect(runTransaction).not.toHaveBeenCalled();
});

test('protects an old receipt and deposit on an unrelated edit and rejects a stale payment', async () => {
  const legacy = { ...one, deposit: true, depositAmt: 50, receipt: 714 };
  server = [legacy];
  const draft = { deposit: true, depositAmt: '50', receipt: '714', paymentStatus: 'basic', paidAmount: '' };
  await mutatePartyCalendar(ref, { action: 'edit', original: legacy, index: 0, values: { notes: 'Revised', payment: draft } });
  expect(server[0]).toMatchObject({ depositAmt: 50, receipt: 714, notes: 'Revised' });
  retry = rows => ({ ...rows, 0: { ...rows[0], paymentStatus: 'full', paidAmountCents: 24000 } });
  await expect(mutatePartyCalendar(ref, { action: 'edit', original: server[0], index: 0,
    values: { payment: { ...draft, paymentStatus: 'partial', paidAmount: '120' } } })).rejects.toThrow(/reopen/i);
  expect(server[0]).toMatchObject({ paymentStatus: 'full', paidAmountCents: 24000 });
});

test('party cost is optional and the live balance subtracts the cumulative amount exactly once', () => {
  const draft = { ...payment, totalCost: '$1,250.01', deposit: true, depositAmt: '50' };
  expect(partyBalance(payment)).toBeNull();
  expect(partyBalance(draft)).toBe('$1,124.51');
  expect(partyBalance({ ...draft, paymentStatus: 'basic' })).toBe('$1,200.01');
  expect(partyBalance({ ...draft, paymentStatus: 'basic', deposit: false })).toBe('$1,250.01');
  expect(partyBalance({ ...draft, paidAmount: '1250.01', paymentStatus: 'full' })).toBe('$0.00');
  expect(partyBalance({ ...draft, totalCost: '125.51' })).toBe('$0.01');
  expect(partyBalance({ ...draft, totalCost: '120' })).toBeNull();
  expect(partyBalance({ ...draft, paidAmount: '' })).toBeNull();
  expect(samePartyPayment(draft, { ...draft, totalCost: '875' })).toBe(false);
});

test('a cost cannot contradict the recorded payment, status or deposit', () => {
  for (const totalCost of ['0', '-1', '4.001', '1.2.0', '$', '1e3', {}, 500, '125.49', '125.50']) {
    expect(partyPaymentError({ ...payment, totalCost })).toBeTruthy();
  }
  expect(partyPaymentError({ ...payment, totalCost: '400', paymentStatus: 'full' })).toMatch(/must equal/);
  expect(partyPaymentError({ ...payment, totalCost: '125.50', paymentStatus: 'full' })).toBe('');
  expect(partyPaymentError({ ...payment, totalCost: '49', paymentStatus: 'basic', deposit: true, depositAmt: '50' })).toMatch(/deposit/i);
});

test('a staff member can add, revise and clear the cost without changing the booking identity', async () => {
  const bookingId = 'c'.repeat(64);
  server = { 0: { ...one, bookingId, deposit: true, depositAmt: '50' } };
  const edit = totalCost => mutatePartyCalendar(ref, { action: 'edit', original: server[0], index: 0,
    values: { payment: { ...partyPaymentDraft(server[0]), totalCost } } });
  await edit('400');
  expect(server[0]).toMatchObject({ bookingId, totalCostCents: 40000, depositAmt: '50' });
  expect(partyBalance(partyPaymentDraft(server[0]))).toBe('$350.00');
  await edit('375.25');
  expect(partyBalance(partyPaymentDraft(server[0]))).toBe('$325.25');
  await edit('');
  expect(server[0].totalCostCents).toBeNull();
  expect(partyBalance(partyPaymentDraft(server[0]))).toBeNull();
});
