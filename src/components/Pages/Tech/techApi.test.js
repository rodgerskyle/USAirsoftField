import { createExistingTechOrder, listTechOrders, submitTechOrder, updateTechOrder } from './techApi';

const originalFetch = global.fetch;
const intake = { requestId: 'idempotent-test', customerName: 'Test customer', replica: 'Sample replica' };
const admin = { uid: 'test-admin', getIdToken: jest.fn() };
function reply(data, status = 200) {
    return { ok: status >= 200 && status < 300, status, json: async () => data };
}

beforeEach(() => {
    global.fetch = jest.fn();
    admin.getIdToken.mockResolvedValue('test-token');
});

test('adding an existing job sends the received replica and tote to the admin endpoint', async () => {
    const payload = { ...intake, receivedDate: '2026-11-30', status: 'in_progress', binNumber: 17, note: 'Customer left a case.' };
    const order = { id: 'TW-TEST', ...payload };
    global.fetch.mockResolvedValue(reply({ order }));
    await expect(createExistingTechOrder({ auth: { currentUser: admin } }, payload)).resolves.toEqual({ order });
    expect(global.fetch).toHaveBeenCalledWith('https://app.usairsoftfield.com/api/tech-work', expect.objectContaining({
        method: 'POST', headers: expect.objectContaining({ Authorization: 'Bearer test-token' }),
        body: JSON.stringify({ ...payload, action: 'createExisting' }),
    }));
    await expect(createExistingTechOrder({ auth: { currentUser: null } }, payload)).rejects.toThrow(/sign in/i);
    expect(global.fetch).toHaveBeenCalledTimes(1);
});
afterEach(() => {
    global.fetch = originalFetch;
});

test('public intake sends the same request ID without website credentials and returns just the receipt', async () => {
    global.fetch.mockResolvedValue(reply({ id: 'TW-TEST', customerName: 'Fixture' }));
    const deskDevice = { auth: { currentUser: admin } };
    await expect(submitTechOrder(deskDevice, intake)).resolves.toEqual({ id: 'TW-TEST' });
    expect(global.fetch).toHaveBeenCalledWith('https://app.usairsoftfield.com/api/tech-intake', {
        method: 'POST', credentials: 'omit', cache: 'no-store', redirect: 'error',
        headers: { Accept: 'application/json', 'Content-Type': 'application/json' }, body: JSON.stringify(intake),
    });
    expect(admin.getIdToken).not.toHaveBeenCalled();
});

test('an unconfirmed public submission never becomes a success receipt', async () => {
    global.fetch.mockResolvedValueOnce(reply({ id: 'TW-TEST', error: 'Please retry later.' }, 503));
    await expect(submitTechOrder(null, intake)).rejects.toMatchObject({ status: 503 });
    global.fetch.mockResolvedValueOnce(reply({}));
    await expect(submitTechOrder(null, intake)).rejects.toThrow(/confirm/i);
});

test('the staff desk retrieves later orders and their occupied totes with a bearer on each page', async () => {
    const firebase = { auth: { currentUser: admin } };
    const first = { id: 'one', binNumber: 1 };
    const last = { id: 'two', binNumber: 90 };
    global.fetch.mockResolvedValueOnce(reply({ orders: [first], nextCursor: 'next/page+one' }))
        .mockResolvedValueOnce(reply({ orders: [last], nextCursor: null }));
    await expect(listTechOrders(firebase)).resolves.toEqual({ orders: [first, last] });
    expect(global.fetch.mock.calls.map(([url]) => url)).toEqual([
        'https://app.usairsoftfield.com/api/tech-work', 'https://app.usairsoftfield.com/api/tech-work?cursor=next%2Fpage%2Bone',
    ]);
    for (const [, options] of global.fetch.mock.calls) {
        expect(options).toMatchObject({ method: 'GET', headers: { Authorization: 'Bearer test-token' }, cache: 'no-store', credentials: 'omit' });
    }
    expect(admin.getIdToken).toHaveBeenCalledTimes(2);
});

test('staff orders and edits need a signed-in account and a conflicting update is reported', async () => {
    const firebase = { auth: { currentUser: null } };
    const update = { id: 'TW-TEST', requestId: 'retry-id', revision: 1, status: 'received', binNumber: 90 };
    await expect(listTechOrders(firebase)).rejects.toMatchObject({ status: 401 });
    await expect(updateTechOrder(firebase, update)).rejects.toMatchObject({ status: 401 });
    expect(global.fetch).not.toHaveBeenCalled();
    firebase.auth.currentUser = admin;
    global.fetch.mockResolvedValueOnce(reply({ error: 'Tote is occupied.' }, 409));
    await expect(updateTechOrder(firebase, update)).rejects.toMatchObject({ status: 409, message: 'Tote is occupied.' });
    expect(global.fetch).toHaveBeenCalledWith('https://app.usairsoftfield.com/api/tech-work', expect.objectContaining({
        method: 'POST', credentials: 'omit', headers: expect.objectContaining({ Authorization: 'Bearer test-token' }),
        body: JSON.stringify(update),
    }));
});
