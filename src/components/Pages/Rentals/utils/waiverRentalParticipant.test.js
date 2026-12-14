import { runTransaction } from 'firebase/database';
import { normalizeRentalGroups } from '../../../constants/CameraModule.utils';
import { appendWaiverParticipant, selectWaiverRental } from './waiverRentalParticipant';

jest.mock('firebase/database', () => ({ runTransaction: jest.fn() }));
const firebase = { rentalGroup: key => 'rentals/group/' + key };
const base = { name: 'Jamie', createRequestId: 'stable', size: 3, participants: {
    8: { name: 'Riley', rentals: { gearSlot: { number: '', id: 'vest' } } },
} };
const selection = selectWaiverRental({ 0: base }, '0');
const signed = { name: 'Taylor', ref: '-waiver-0001', date: 123, rentals: [] };
const scanned = { name: 'Taylor(11-30-2026:12:22:33:44)', gamepass: false };
let latest;
beforeEach(() => {
    latest = base;
    runTransaction.mockImplementation(async (ref, apply) => {
        expect(ref).toBe('rentals/group/0');
        expect(apply(null)).toBeUndefined();
        latest = apply(latest);
        return { committed: true };
    });
});

test.each([signed, scanned])('waiver attachment keeps a concurrent armory handoff and exact sparse person/unit keys on retries', async participant => {
    const issued = { name: 'Riley', rentals: { gearSlot: { number: 'V07', id: 'vest', issuedAt: 1234 } } };
    latest = { ...base, participants: { ...base.participants, 8: issued, later: { name: 'Avery' } } };
    await appendWaiverParticipant(firebase, selection, participant);
    expect(latest.participants).toMatchObject({ 8: issued, later: { name: 'Avery' } });
    expect(Object.values(latest.participants)).toHaveLength(3);
    expect(Object.values(latest.participants)).toContainEqual(participant);
    const committed = latest;
    await appendWaiverParticipant(firebase, selection, participant);
    expect(latest).toBe(committed);
});

test('refuses a concurrently filled/closed or reused rental without recreating its roster', async () => {
    latest = { ...base, size: 1 };
    await expect(appendWaiverParticipant(firebase, selection, signed)).rejects.toThrow(/full/);
    latest = { ...base, returned: true };
    await expect(appendWaiverParticipant(firebase, selection, signed)).rejects.toThrow(/changed/);
    latest = { ...base, createRequestId: 'replacement' };
    await expect(appendWaiverParticipant(firebase, selection, signed)).rejects.toThrow(/changed/);
    latest = null;
    await expect(appendWaiverParticipant(firebase, selection, signed)).rejects.toThrow(/no longer available/);
});

test('two same-name rental groups keep separate choices and an already selected legacy group keeps its reviewed receipt', async () => {
    const legacy = { name: 'Jamie', size: 2, transaction: 'R11' };
    const groups = normalizeRentalGroups({ 0: legacy, 3: base });
    expect(groups.groups).toEqual(['Jamie (rental 0)', 'Jamie (rental 3)']);
    const reviewed = selectWaiverRental(groups.groupsObject, groups.groupIndex['Jamie (rental 0)']);
    latest = { ...legacy, transaction: 'R22' };
    await expect(appendWaiverParticipant(firebase, reviewed, signed)).rejects.toThrow(/changed/);
});
