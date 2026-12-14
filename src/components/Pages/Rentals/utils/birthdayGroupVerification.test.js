import { TextEncoder } from 'util';
import { webcrypto } from 'crypto';
import { get, runTransaction } from 'firebase/database';
import { requestStaffFieldTool } from '../../../constants/fieldStaffApi';
import { partyBookingKey } from '../../../constants/partyBookingKey';
import { readBirthdayGroupProof, verifyBirthdayGroup, synchronizeBirthdayGroup } from './birthdayGroupVerification';

jest.mock('../../../constants/fieldStaffApi', () => ({ requestStaffFieldTool: jest.fn() }));
jest.mock('firebase/database', () => ({ get: jest.fn(), runTransaction: jest.fn() }));
const firebase = { auth: { currentUser: { uid: 'staff' } }, rentals: () => 'rentals', birthdayHolds: () => 'holds' };
const group = { id: 'group-new', kind: 'party', date: '2031-12-13' };
const id = 'b'.repeat(64);
const twin = 'e'.repeat(64);
const booking = { bookingId: id, start: '2031-12-13T19:00:00Z', end: '2031-12-13T23:00:00Z', title: 'Jamie' };
const hold = { ...booking, revision: 'r1', items: [{ value: 'kit', requested: 3, quantity: 2, claimed: 0 }] };
let data;
let confirmed;

beforeAll(() => {
    Object.defineProperty(global, 'TextEncoder', { value: TextEncoder, configurable: true });
    Object.defineProperty(global, 'crypto', { value: webcrypto, configurable: true });
});
beforeEach(async () => {
    jest.clearAllMocks();
    data = { birthdayHolds: { [id]: { ...hold, groupId: 'old' }, [twin]: { ...hold, bookingId: twin } }, options: { kit: { max: 2, stock: 0 } } };
    const party = { ...booking, size: 5 };
    confirmed = { ...group, partyStatus: 'confirmed', party, partyKey: await partyBookingKey(party) };
    requestStaffFieldTool.mockResolvedValue({ group: confirmed });
    get.mockImplementation(async () => ({ val: () => data.birthdayHolds }));
    runTransaction.mockImplementation(async (ref, apply) => {
        expect(ref).toBe('rentals');
        expect(apply(null)).toBeUndefined();
        data = apply(data);
        return { committed: true };
    });
});

test('verified same-slot twins stay separate when a linked party claims its pre-roster hold', async () => {
    const proof = await readBirthdayGroupProof(firebase, group, data.birthdayHolds);
    expect(requestStaffFieldTool).toHaveBeenCalledWith(firebase, 'staff', '/api/check-in-groups?staff=1&id=group-new&arrival=1');
    const next = verifyBirthdayGroup(data, group, proof);
    expect(next.birthdayHolds[id]).toMatchObject({ groupId: group.id, items: hold.items });
    expect(next.birthdayHolds[twin]).toBe(data.birthdayHolds[twin]);
    expect(next.options).toBe(data.options);
    expect(() => verifyBirthdayGroup({ ...data, birthdayHolds: { [id]: { ...hold, revision: 'changed' } } }, group, proof)).toThrow(/refresh/i);
});

test('unlinked groups, reviewed schedules and previously issued gear cannot consume a stale promise', async () => {
    data.birthdayHolds[id].groupId = group.id;
    for (const live of [{ ...group, party: null, partyKey: null }, { ...confirmed, partyStatus: 'review' }]) {
        requestStaffFieldTool.mockResolvedValueOnce({ group: live });
        expect(() => verifyBirthdayGroup(data, group, null)).toThrow(/refresh/i);
        const proof = await readBirthdayGroupProof(firebase, group, data.birthdayHolds);
        expect(() => verifyBirthdayGroup(data, group, proof)).toThrow(/refresh/i);
    }
    data.birthdayHolds[id] = { ...data.birthdayHolds[id], groupId: 'old', items: [{ value: 'kit', claimed: 1 }] };
    const proof = await readBirthdayGroupProof(firebase, group, data.birthdayHolds);
    expect(() => verifyBirthdayGroup(data, group, proof)).toThrow(/another group/i);
});

test('ordinary walk-ons and other dates work without a Companion lookup', async () => {
    const ordinary = { id: 'walk-on', date: group.date, kind: 'group' };
    for (const visit of [null, ordinary, { ...group, date: '2032-01-01' }]) {
        expect(await readBirthdayGroupProof(firebase, visit, data.birthdayHolds)).toBeNull();
        expect(verifyBirthdayGroup(data, visit, null)).toBe(data);
    }
    expect(requestStaffFieldTool).not.toHaveBeenCalled();
});

test('staff group check-in links, then unlinks, without changing equipment or allowing an old proof to be replayed', async () => {
    await synchronizeBirthdayGroup(firebase, confirmed);
    expect(data.birthdayHolds[id].groupId).toBe(group.id);
    const proof = await readBirthdayGroupProof(firebase, group, data.birthdayHolds);
    requestStaffFieldTool.mockResolvedValue({ group: { ...group, party: null, partyKey: null } });
    // The older successful POST can arrive after the next desk already unlinked.
    await synchronizeBirthdayGroup(firebase, confirmed);
    expect(data.birthdayHolds[id]).not.toHaveProperty('groupId');
    expect(data.birthdayHolds[id].items).toEqual(hold.items);
    expect(() => verifyBirthdayGroup(data, group, proof)).toThrow(/refresh/i);
});

test('a previously claimed form must still match the active reservation and its instance before handout', () => {
    const previous = { ...hold, instance: 'previous' };
    data.birthdayHolds[id] = { ...previous, groupId: 'other' };
    expect(() => verifyBirthdayGroup(data, group, null, id, 'previous')).toThrow(/refresh/i);
    expect(() => verifyBirthdayGroup(data, group, { groupId: group.id, date: group.date, bookingId: id, revision: 'r1' }, id, 'replaced'))
        .toThrow(/refresh/i);
    expect(verifyBirthdayGroup({ birthdayHolds: {} }, group, null, id, 'previous')).toEqual({ birthdayHolds: {} });
});

test('a waiver desk without a Companion admin session verifies the group through the live Party Calendar', async () => {
    const desk = { ...firebase, calendar: () => 'calendar' };
    get.mockResolvedValue({ val: () => ({ 4: { ...booking, size: 5 }, 6: { ...booking, size: 5, bookingId: twin } }) });
    const liveKey = confirmed.partyKey;
    requestStaffFieldTool.mockImplementation(async (_, uid, path) => {
        expect(uid).toBe('staff');
        if (path.startsWith('/api/check-in-groups?')) throw Object.assign(new Error('Admin session required'), { status: 403 });
        const url = new URL(path, 'https://example.test');
        expect(url.pathname).toBe('/api/party-check-in');
        expect(url.searchParams.get('date')).toBe(group.date);
        return { group: url.searchParams.get('partyKey') === liveKey ? { id: group.id, date: group.date } : null };
    });
    const proof = await readBirthdayGroupProof(desk, group, data.birthdayHolds);
    expect(proof.bookingId).toBe(id);
    expect(verifyBirthdayGroup(data, group, proof).birthdayHolds[id].groupId).toBe(group.id);
    expect(get).toHaveBeenCalledWith('calendar');
});
