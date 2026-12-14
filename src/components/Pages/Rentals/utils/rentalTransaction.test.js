import { onValue, runTransaction } from 'firebase/database';
import { runRentalTransaction } from './rentalTransaction';

jest.mock('firebase/database', () => ({ onValue: jest.fn(), runTransaction: jest.fn() }));
let desk;
const stop = jest.fn();
beforeEach(() => {
    jest.resetAllMocks();
    desk = {
        group: { 0: { name: 'One', createRequestId: 'first' }, 2: { name: 'Two', createRequestId: 'second' } },
        options: { mask: { value: 'mask', stock: 2 } },
        birthdayHolds: { early: { revision: 'a' }, late: { revision: 'b' } },
    };
    runTransaction.mockImplementation(async (_, update) => {
        const next = update(desk);
        if (next !== undefined) desk = next;
        return { committed: next !== undefined };
    });
});

test.each([
    ['delete the desk', () => null],
    ['clear all groups', value => ({ ...value, group: {} })],
    ['lose a sibling', value => ({ ...value, group: { 2: value.group[2] } })],
    ['replace a form', value => ({ ...value, group: { ...value.group, 2: value.group[0] } })],
    ['silently close a form', value => ({ ...value, group: { ...value.group, 0: { ...value.group[0], returned: true } } })],
    ['drop a party hold', value => ({ ...value, birthdayHolds: null })],
    ['remove the equipment catalog', value => ({ ...value, options: [] })],
    ['send an invalid array entry', value => ({ ...value, items: [{}, undefined] })],
    ['send a non-finite quantity', value => ({ ...value, count: NaN })],
])('aborts before Firebase can %s', async (_, change) => {
    const saved = JSON.stringify(desk);
    await expect(runRentalTransaction('rentals', change)).rejects.toThrow(/protect existing rentals/);
    expect(JSON.stringify(desk)).toEqual(saved);
});

test('a reviewed close or hold release can remove only its specified slot', async () => {
    const close = { closeForm: 0 };
    const release = { releaseHold: 'early' };
    await expect(runRentalTransaction('rentals', value => ({ ...value, group: {} }), close)).rejects.toThrow(/protect/);
    await expect(runRentalTransaction('rentals', value => ({ ...value, birthdayHolds: {} }), release)).rejects.toThrow(/protect/);
    await runRentalTransaction('rentals', value => ({ ...value, group: { 2: value.group[2] } }), close);
    await runRentalTransaction('rentals', value => ({ ...value, birthdayHolds: { late: value.birthdayHolds.late } }), release);
    expect(Object.keys(desk.group)).toEqual(['2']);
    expect(Object.keys(desk.birthdayHolds)).toEqual(['late']);
});

test('a missing desk cannot be recreated from an old gear edit', async () => {
    desk = null;
    const change = jest.fn();
    onValue.mockImplementation((_, receive) => {
        receive({ exists: () => false });
        return stop;
    });
    await expect(runRentalTransaction('rentals', change)).resolves.toMatchObject({ committed: false });
    expect(change).not.toHaveBeenCalled();
    expect(desk).toBeNull();
    expect(stop).toHaveBeenCalledTimes(1);
});

test('a denied read after a cold start cannot send a replacement or leave an active listener', async () => {
    desk = null;
    const change = jest.fn();
    onValue.mockImplementation((_, receive, fail) => {
        fail(new Error('Permission denied'));
        return stop;
    });
    await expect(runRentalTransaction('rentals', change)).rejects.toThrow('Permission denied');
    expect(change).not.toHaveBeenCalled();
    expect(stop).toHaveBeenCalledTimes(1);
});
