import { runTransaction } from 'firebase/database';
import { requestStaffFieldTool } from '../../../constants/fieldStaffApi';
import { assignLatePartyRental } from './latePartyRental';
import { armoryFieldDay, armoryQueue } from './armoryQueue';
import { issueRentalGear, reservationQuantity } from './rentalGear';

jest.mock('firebase/database', () => ({ runTransaction: jest.fn(), serverTimestamp: () => Date.now() }));
jest.mock('../../../constants/fieldStaffApi', () => ({ requestStaffFieldTool: jest.fn() }));

const now = Date.now();
const date = armoryFieldDay(now);
const groupId = '10000000-0000-4000-a000-000000000001';
const entryId = '10000000-0000-4000-a000-000000000002';
const firebase = { auth: { currentUser: { uid: 'staff' } }, rentals: () => 'rentals' };
const proof = { status: 'signed', ref: 'late-waiver', signedAt: now - 100000, expiresAt: now + 86400000 };
const player = { groupId, groupEntryId: entryId, displayName: 'Riley', playerId: 'guest:' + 'b'.repeat(64),
    date, checkedInAt: new Date(now - 5000).toISOString() };
const selections = [{ value: 'mask', quantity: 2 }];
const reserved = { value: 'mask', id: 'pooled-mask', label: 'Mask', number: '', checked: false };
const first = { name: 'Riley', groupId, groupEntryId: '10000000-0000-4000-a000-000000000003',
    armoryIssuedAt: now - 60000, armoryIssueId: 'prior-handoff',
    waiverProof: { ...proof, ref: 'first-waiver' },
    rentals: { original: { ...reserved, id: 'issued-mask', checked: false, number: 'M4', issuedAt: now - 60000 } } };
const firstHistory = { action: 'issue', at: first.armoryIssuedAt };
const waiting = { name: 'Another guest', groupId, groupEntryId: '10000000-0000-4000-a000-000000000004' };
const group = { id: groupId, name: 'Birthday', kind: 'party', date };
const other = { name: 'Other rental', available: [ { ...reserved, id: 'other-mask' } ] };
let desk;
let reviewed;

function snapshot(value) {
    return { exists: () => value != null, val: () => value,
        child: path => snapshot(path.split('/').reduce((current, key) => current?.[key], value)) };
}

function assign(overrides) {
    return assignLatePartyRental({ firebase, uid: 'staff', form: reviewed, player, selections,
        birthdayHolds: {}, ...overrides });
}

beforeEach(() => {
    jest.clearAllMocks();
    const form = { name: 'Birthday rental', createRequestId: 'party-instance', complete: true,
        armoryVersion: 1, activatedAt: now - 90000, size: 2, checkInGroup: group, transaction: 'Receipt-22',
        depositHold: { reference: 'Receipt-22', confirmedBy: 'staff', confirmedAt: now - 80000 },
        participants: { first, waiting }, gearHistory: { 'prior-handoff': firstHistory }, available: [reserved] };
    reviewed = { ...form, key: '9' };
    desk = { group: { 9: form, 10: { ...other } }, options: { mask: { value: 'mask', id: 'catalog-mask', label: 'Mask', max: 7, stock: 3 } } };
    requestStaffFieldTool.mockResolvedValue({ proofs: [proof] });
    runTransaction.mockImplementation(async (ref, transform) => {
        expect(ref).toBe('rentals');
        const next = transform(desk);
        if (next !== undefined) desk = next;
        return { committed: next !== undefined, snapshot: snapshot(desk) };
    });
});

test('assigns a pooled and an extra mask to one late guest, then hands them out through the usual pickup', async () => {
    await assign();
    expect(requestStaffFieldTool).toHaveBeenCalledWith(firebase, 'staff', '/api/rental-waivers', {
        method: 'POST', body: { renters: [{ kind: 'group', groupId, entryId, date }] },
    });
    const form = { ...desk.group[9], key: '9' };
    const people = Object.values(form.participants);
    const late = people.find(person => person.groupEntryId === entryId);
    expect(people).toHaveLength(3);
    expect(form).toMatchObject({ size: 3, transaction: reviewed.transaction, depositHold: reviewed.depositHold,
        gearHistory: reviewed.gearHistory, participants: { first, waiting }, activatedAt: reviewed.activatedAt });
    expect(Object.values(form.available || {})).toHaveLength(0);
    expect(Object.values(late.rentals)).toHaveLength(2);
    expect(late.waiverProof).toMatchObject(proof);
    expect(late.armoryIssuedAt).toBeFalsy();
    expect(desk.options.mask.stock).toBe(4);
    expect(desk.group[10]).toEqual(other);

    const queue = armoryQueue([form], { date, players: [player] });
    expect(queue.unassigned).toEqual([]);
    const pickup = queue.cards.find(card => card.admission?.playerId === player.playerId);
    expect(pickup.stage).toBe('waiting');
    const numbers = Object.fromEntries(pickup.person.rows.map((row, index) => [row.unitKey, 'late-' + index]));
    await issueRentalGear(firebase, form, pickup.person.personKey, numbers, 'late-pickup', player, {});
    expect(desk.group[9].participants.first).toEqual(first);
    expect(desk.group[9].gearHistory['prior-handoff']).toEqual(firstHistory);
    expect(desk.group[9].participants[pickup.person.personKey].armoryIssueId).toBe('late-pickup');
    expect(desk.options.mask.stock).toBe(4);
});

test('fills the existing roster slot and preserves a legacy bulk reservation', async () => {
    const form = desk.group[9];
    delete form.createRequestId;
    delete form.armoryVersion;
    form.available = [{ ...reserved, id: 'catalog-mask', amount: 3 }];
    form.participants.late = { name: 'Riley', ref: player.playerId, groupId, groupEntryId: entryId, note: 'Existing roster entry' };
    form.size = 3;
    desk.options.mask.stock = 5;
    reviewed = { ...form, key: '9' };
    await assign();
    const saved = desk.group[9];
    expect(Object.keys(saved.participants).sort()).toEqual(['first', 'late', 'waiting']);
    expect(saved.participants.late.note).toBe('Existing roster entry');
    expect(Object.values(saved.participants.late.rentals)).toHaveLength(2);
    expect(Object.values(saved.available).reduce((count, item) => count + reservationQuantity(saved, item, desk.options.mask), 0)).toBe(1);
    expect(desk.options.mask.stock).toBe(5);
    expect(saved.participants.first).toEqual(first);
    expect(saved.armoryVersion).toBeUndefined();
});

test('two desks assigning the same late guest only reserve their gear once', async () => {
    const results = await Promise.allSettled([assign(), assign()]);
    expect(results.some(result => result.status === 'fulfilled')).toBe(true);
    const late = Object.values(desk.group[9].participants).filter(person => person.groupEntryId === entryId);
    expect(late).toHaveLength(1);
    expect(Object.values(late[0].rentals)).toHaveLength(2);
    expect(desk.options.mask.stock).toBe(4);
});

test.each([
    ['closed', form => ({ ...form, returned: true })],
    ['cleanup started', form => ({ ...form, cardCleanupRequested: true })],
    ['another party', form => ({ ...form, checkInGroup: { ...group, id: 'another-party' } })],
    ['reused form key', form => ({ ...form, createRequestId: 'replacement' })],
    ['changed receipt hold', form => ({ ...form, transaction: 'Different-receipt' })],
    ['waiver on another renter', form => ({ ...form, participants: { ...form.participants, waiting: { ...waiting, waiverProof: proof } } })],
])('rejects the late assignment if the current form has %s', async (_, update) => {
    desk.group[9] = update(desk.group[9]);
    const before = JSON.stringify(desk);
    await expect(assign()).rejects.toThrow();
    expect(JSON.stringify(desk)).toBe(before);
});

test('rejects an unsigned waiver or exhausted stock without a partial assignment', async () => {
    requestStaffFieldTool.mockResolvedValueOnce({ proofs: [{ status: 'missing' }] });
    const before = JSON.stringify(desk);
    await expect(assign()).rejects.toThrow();
    expect(JSON.stringify(desk)).toBe(before);
    desk.options.mask.max = desk.options.mask.stock;
    const soldOut = JSON.stringify(desk);
    await expect(assign()).rejects.toThrow();
    expect(JSON.stringify(desk)).toBe(soldOut);
});

test('preserves gear promised to another participant who is waiting for a waiver', async () => {
    const pending = { ...waiting, requestedItems: [{ value: 'mask', quantity: 1 }] };
    desk.group[9].participants.waiting = pending;
    await assign();
    expect(desk.group[9].available).toEqual([reserved]);
    expect(desk.group[9].participants.waiting).toEqual(pending);
    expect(desk.options.mask.stock).toBe(5);
});

test('keeps the last unreserved mask for a different birthday with an overlapping hold', async () => {
    desk.options.mask.max = 4;
    desk.birthdayHolds = { next: { bookingId: 'next', groupId: 'other-party', revision: 'one',
        start: new Date(now).toISOString(), end: new Date(now + 3600000).toISOString(),
        items: [{ value: 'mask', quantity: 1, label: 'Mask' }] } };
    const before = JSON.stringify(desk);
    await expect(assign()).rejects.toThrow();
    expect(JSON.stringify(desk)).toBe(before);
});

describe('party created manually at the rental desk', () => {
    const manual = { displayName: 'Riley', waiverRef: proof.ref, isDigital: true };
    beforeEach(() => {
        const form = desk.group[9];
        delete form.checkInGroup;
        form.playDate = date;
        form.participants = { 2: { name: 'Riley', rentals: first.rentals, armoryIssuedAt: first.armoryIssuedAt,
            isDigital: true, ref: 'other-waiver', waiverProof: first.waiverProof } };
        form.size = 1;
        reviewed = { ...form, key: '9' };
    });

    test.each([false, true])('assigns directly to the selected signed waiver on a manual form, existing roster slot %s', async hasSlot => {
        const existing = desk.group[9].participants[2];
        if (hasSlot) {
            desk.group[9].participants[17] = { name: manual.displayName, isDigital: true, ref: manual.waiverRef, note: 'Counter note' };
            desk.group[9].size = 2;
        }
        await assign({ player: manual });
        const saved = desk.group[9];
        expect(requestStaffFieldTool).toHaveBeenCalledWith(firebase, 'staff', '/api/rental-waivers', {
            method: 'POST', body: { renters: [{ kind: 'waiver', ref: manual.waiverRef }] },
        });
        expect(saved.checkInGroup).toBeUndefined();
        expect(saved.participants[2]).toEqual(existing);
        expect(saved.size).toBe(2);
        expect(Object.values(saved.participants)).toHaveLength(2);
        const late = Object.values(saved.participants).find(person => person.waiverProof?.ref === proof.ref);
        expect(late).toMatchObject({ isDigital: true, name: manual.displayName });
        expect(late.groupEntryId).toBeUndefined();
        if (hasSlot) expect(saved.participants[17]).toEqual({ ...late, note: 'Counter note' });
        expect(desk.options.mask.stock).toBe(4);
        const cards = armoryQueue([{ ...saved, key: '9' }], { date, players: [] }).cards;
        expect(cards.find(card => card.person.personKey !== '2')).toMatchObject({ stage: 'waiting', checkInRequired: false });
    });

    test.each([
        ['picked waiver on another open form', () => {
            desk.group[10].participants = [{ waiverProof: proof, name: 'Different label' }];
        }],
        ['waiver verifier returned someone else’s proof', () => {
            requestStaffFieldTool.mockResolvedValueOnce({ proofs: [{ ...proof, ref: 'different-ref' }] });
        }],
        ['different scheduled field day', () => { desk.group[9].playDate = '2099-10-05'; }],
    ])('rejects a manual assignment for %s', async (_, change) => {
        change();
        const before = JSON.stringify(desk);
        await expect(assign({ player: manual })).rejects.toThrow();
        expect(JSON.stringify(desk)).toBe(before);
    });

    test('a typed guest added by another desk must be matched explicitly before allocating stock', async () => {
        const current = desk.group[9];
        current.participants = { ...current.participants, 8: { name: '  rIlEy ', renterKey: 'late-guest' } };
        current.size = 2;
        const before = JSON.stringify(desk);
        await expect(assign({ player: manual })).rejects.toThrow(/Match a signed waiver for rIlEy/);
        expect(JSON.stringify(desk)).toBe(before);
    });
});
