import React from 'react';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { TechDesk } from './TechDesk';
import { createExistingTechOrder, listTechOrders, updateTechOrder } from './techApi';

jest.mock('./techApi', () => ({
    ...jest.requireActual('./techApi'), createExistingTechOrder: jest.fn(), listTechOrders: jest.fn(), updateTechOrder: jest.fn(),
}));

const stamp = new Date('2026-12-06T22:00:00.000Z').getTime();
const first = { id: 'TW-123-A', revision: 1, customerName: 'Sam Ortiz', email: 'sam@example.com', phone: '',
    serviceType: 'repair', replica: 'Blue AEG', request: 'Please check the feed issue.', accessories: 'Canvas case',
    createdAt: stamp, updatedAt: stamp, notes: [], history: [], binNumber: null, status: 'submitted' };
const second = { ...first, id: 'TW-234-B', customerName: 'Kai Watts', replica: 'Outdoor replica', status: 'received',
    revision: 4, binNumber: 24, notes: [{ text: 'Case stored with replica.', at: stamp }], history: [] };
const archived = { ...first, id: 'TW-345-C', replica: 'Indoor replica', status: 'picked_up',
    history: [{ binNumber: 12, status: 'ready', at: stamp }, { binNumber: null, status: 'picked_up', at: stamp }] };
const firebase = {};
function openDesk() {
    return render(<MemoryRouter><TechDesk firebase={firebase} uid="staff-fixture" /></MemoryRouter>);
}
function button(name) { return screen.getByRole('button', {name}); }
const choose = (name, value) => fireEvent.change(screen.getByLabelText(name), { target: { value } });
beforeEach(() => {
    createExistingTechOrder.mockReset();
    listTechOrders.mockReset().mockResolvedValue({ orders: [first, second, archived] });
    updateTechOrder.mockReset();
});

test('finds open work by customer or tote, opens an occupied tote and keeps returned orders in history', async () => {
    openDesk();
    expect(await screen.findByRole('button', { name: /Blue AEG/ })).toBeVisible();
    expect(screen.queryByRole('button', {name:/Indoor replica/})).toBeNull();
    expect(screen.getByRole('link', { name: 'Open iPad intake' })).toHaveAttribute('href', '/tech-work/ipad');
    choose('Find a work order', 'bin #024');
    expect(button(/Kai Watts/)).toBeVisible();
    expect(screen.queryByRole('button', { name: /Sam Ortiz/ })).toBeNull();
    choose('Show', 'picked_up');
    choose('Find a work order', 'Tote 12');
    expect(button(/Indoor replica/)).toBeVisible();
    fireEvent.click(button('Tote board'));
    expect(screen.getAllByText('Free')).toHaveLength(89);
    fireEvent.click(button('Tote 24 · Kai Watts · Outdoor replica'));
    expect(screen.getByText('Case stored with replica.')).toBeVisible();
    expect(screen.getByRole('link', {name: second.email})).toHaveAttribute('href', 'mailto:' + second.email);
});

test('assigns a newly received replica to an available tote while saving a staff note', async () => {
    openDesk();
    fireEvent.click(await screen.findByRole('button', {name:/Blue AEG/}));
    const options = within(screen.getByLabelText('Tote number'));
    expect(options.queryByRole('option', { name: 'Tote 24' })).toBeNull();
    choose('Tote number', '90');
    choose('Add a staff note', 'Customer left an extra mag.');
    updateTechOrder.mockResolvedValue({order:{...first, revision:2, binNumber:90, status:'received',
        notes:[{text:'Customer left an extra mag.',at:stamp}] }});
    fireEvent.click(button('Receive into Tote 90'));
    expect(await screen.findByText('Work order saved.')).toBeVisible();
    expect(updateTechOrder).toHaveBeenCalledWith(firebase,{id:first.id, revision:1, requestId:expect.any(String),
        status:'received',binNumber:90,note:'Customer left an extra mag.'});
    fireEvent.click(button('Back to work orders'));
    fireEvent.click(button('Tote board'));
    expect(button('Tote 90 · Sam Ortiz · Blue AEG')).toBeVisible();
});

test('a pickup releases the tote after confirmation and keeps the closed work order', async () => {
    openDesk();
    fireEvent.click(await screen.findByRole('button', { name: /Outdoor replica/ }));
    choose('Status','picked_up');
    fireEvent.click(button('Record pickup'));
    expect(updateTechOrder).not.toHaveBeenCalled();
    expect(screen.getByText(/This releases Tote 24/)).toBeVisible();
    fireEvent.click(button('Cancel'));
    expect(updateTechOrder).not.toHaveBeenCalled();
    fireEvent.click(button('Record pickup'));
    updateTechOrder.mockResolvedValue({order:{...second, revision:5, status:'picked_up',binNumber:null,
        history:[{status:'received',binNumber:24,at:stamp},{status:'picked_up',binNumber:null,at:stamp}]}});
    fireEvent.click(button('Confirm pickup'));
    expect(await screen.findByText('Pickup recorded. Tote 24 is available.')).toBeVisible();
    expect(updateTechOrder.mock.calls[0][1]).toMatchObject({ id: second.id, revision:4, status:'picked_up', binNumber:null });
    expect(screen.queryByLabelText('Add a staff note')).toBeNull();
    fireEvent.click(button('Back to work orders'));
    fireEvent.click(button('Tote board'));
    expect(screen.getAllByText('Free')).toHaveLength(90);
});

test('stale work updates preserve the draft note and require review of another staff member’s move', async () => {
    openDesk();
    fireEvent.click(await screen.findByRole('button', { name: /Outdoor replica/ }));
    choose('Tote number','23');
    choose('Add a staff note','Customer called.');
    fireEvent.click(button('Move tote'));
    expect(updateTechOrder).not.toHaveBeenCalled();
    updateTechOrder.mockRejectedValueOnce(Object.assign(Error('This order changed.'), {status:409}));
    listTechOrders.mockResolvedValue({orders:[first,{...second, revision:5,binNumber:25}]});
    fireEvent.click(button('Confirm tote move'));
    fireEvent.click(await screen.findByRole('button', {name:'Use latest details and keep my note'}));
    expect(screen.getByLabelText('Tote number')).toHaveValue('25');
    expect(screen.getByLabelText('Add a staff note')).toHaveValue('Customer called.');
    updateTechOrder.mockResolvedValue({order:{...second,binNumber:25,revision:6,notes:[{text:'Customer called.',at:stamp}]}});
    fireEvent.click(button('Save update'));
    await waitFor(() => expect(updateTechOrder.mock.calls[1][1]).toMatchObject({revision:5,binNumber:25,note:'Customer called.'}));
});

test('retries a network failure with the same request ID and removes customer records when refresher loses authorization', async () => {
    openDesk();
    fireEvent.click(await screen.findByRole('button', { name: /Outdoor replica/ }));
    choose('Add a staff note','Ready for review');
    updateTechOrder.mockRejectedValueOnce(Error('Disconnected')).mockResolvedValueOnce({order:{...second,revision:5}});
    fireEvent.click(button('Save update'));
    expect(await screen.findByRole('alert')).toHaveTextContent('Disconnected');
    fireEvent.click(button('Save update'));
    await waitFor(() => expect(updateTechOrder).toHaveBeenCalledTimes(2));
    expect(updateTechOrder.mock.calls[0][1].requestId).toBe(updateTechOrder.mock.calls[1][1].requestId);
    listTechOrders.mockRejectedValueOnce(Object.assign(Error('Sign in again.'), {status:403}));
    fireEvent.click(button('Refresh'));
    await screen.findByText('Sign in again.');
    expect(screen.queryByText('Kai Watts')).toBeNull();
});

test('focuses the opened order and copies the public website address from the staff desk', async () => {
    const previous = Object.getOwnPropertyDescriptor(navigator, 'clipboard');
    const clipboard = jest.fn().mockResolvedValue();
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: clipboard } });
    try {
        openDesk();
        const open = await screen.findByRole('button', { name: /Outdoor replica/ });
        fireEvent.click(open);
        expect(screen.getByRole('heading', {name: second.replica})).toHaveFocus();
        fireEvent.click(button('Copy customer link'));
        await screen.findByText('Customer form link copied.');
        expect(clipboard).toHaveBeenCalledWith('https://www.usairsoftfield.com/tech-work');
        clipboard.mockRejectedValue(new Error('Clipboard unavailable'));
        fireEvent.click(button('Copy customer link'));
        expect(await screen.findByLabelText('Customer form link')).toHaveValue('https://www.usairsoftfield.com/tech-work');
    } finally {
        if (previous) Object.defineProperty(navigator, 'clipboard', previous);
        else delete navigator.clipboard;
    }
});

const existingJob = {
    ...first, id: 'TW-SHOP-42', customerName: 'Alex Kim', email: '', replica: 'Loaner AEG',
    request: 'Replace the broken selector.', serviceType: 'repair', status: 'received', binNumber: 42, accessories: '',
};

async function enterExistingJob(binNumber = existingJob.binNumber) {
    fireEvent.click(await screen.findByRole('button', { name: 'Add existing job' }));
    choose(/^Customer name/i, existingJob.customerName);
    choose(/^Replica make and model/i, existingJob.replica);
    choose(/^Work requested/i, existingJob.request);
    choose(/^Tote number/i, String(binNumber));
}

test('enters an existing repair and upgrade from the tote board and opens it with its original drop-off date', async () => {
    openDesk();
    await screen.findByRole('button', { name: /Outdoor replica/ });
    fireEvent.click(button('Tote board'));
    await enterExistingJob();
    expect(within(screen.getByLabelText(/^Tote number/i)).queryByRole('option', { name: 'Tote 24' })).toBeNull();
    choose(/^Service type/i, 'both');
    choose(/^Current status/i, 'in_progress');
    choose(/^Accessories/i, 'Soft case');
    choose(/^Original drop-off date/i, '2026-11-24');
    choose(/^Staff note/i, 'Paper ticket 117');
    const saved = { ...existingJob, serviceType: 'both', status: 'in_progress', receivedDate: '2026-11-24',
        accessories: 'Soft case', notes: [{ text: 'Paper ticket 117', at: stamp }] };
    createExistingTechOrder.mockResolvedValue({ order: saved });
    listTechOrders.mockResolvedValue({ orders: [first, second, archived, saved] });
    fireEvent.click(button('Save existing job'));
    expect(await screen.findByRole('heading', { name: saved.replica })).toBeVisible();
    expect(createExistingTechOrder).toHaveBeenCalledWith(firebase, {
        requestId: expect.any(String), customerName: existingJob.customerName, phone: '', email: '',
        replica: existingJob.replica, serviceType: 'both', request: existingJob.request, accessories: 'Soft case',
        receivedDate: '2026-11-24', status: 'in_progress', binNumber: 42, note: 'Paper ticket 117',
    });
    expect(screen.getByText('Paper ticket 117')).toBeVisible();
    expect(screen.getByText(/Nov(?:ember)? 24, 2026|11\/24\/2026|2026-11-24/)).toBeVisible();
    expect(screen.getByRole('status')).toHaveTextContent('Added Loaner AEG to Tote 42.');
    fireEvent.click(button('Add another job'));
    expect(screen.getByLabelText(/^Customer name/i)).toHaveValue('');
    expect(screen.getByLabelText(/^Staff note/i)).toHaveValue('');
    expect(within(screen.getByLabelText(/^Tote number/i)).queryByRole('option', { name: 'Tote 42' })).toBeNull();
});

test('keeps the existing job draft when another staff member claims the selected tote', async () => {
    openDesk();
    await screen.findByRole('button', { name: /Outdoor replica/ });
    await enterExistingJob(89);
    choose(/^Phone/i, '555-010-0123');
    const otherOwner = { ...second, id: 'TW-OTHER', binNumber: 89 };
    listTechOrders.mockResolvedValue({ orders: [first, second, otherOwner] });
    createExistingTechOrder.mockRejectedValueOnce(Object.assign(new Error('Tote 89 is in use.'), { status: 409 }));
    fireEvent.click(button('Save existing job'));
    await waitFor(() => expect(listTechOrders).toHaveBeenCalledTimes(2));
    expect(screen.getByLabelText(/^Phone/i)).toHaveValue('555-010-0123');
    expect(screen.getByLabelText(/^Work requested/i)).toHaveValue(existingJob.request);
    await waitFor(() => expect(within(screen.getByLabelText(/^Tote number/i)).queryByRole('option', { name: 'Tote 89' })).toBeNull());
    choose(/^Tote number/i, '90');
    const saved = { ...existingJob, phone: '555-010-0123', binNumber: 90 };
    createExistingTechOrder.mockResolvedValueOnce({ order: saved });
    listTechOrders.mockResolvedValue({ orders: [first, second, otherOwner, saved] });
    fireEvent.click(button('Save existing job'));
    expect(await screen.findByRole('heading', { name: existingJob.replica })).toBeVisible();
    expect(createExistingTechOrder.mock.calls[1][1]).toMatchObject({ status: 'received', binNumber: 90, phone: saved.phone });
    fireEvent.click(button('Back to work orders'));
    fireEvent.click(button('Tote board'));
    expect(button('Tote 90 · Alex Kim · Loaner AEG')).toBeVisible();
    expect(button('Tote 89 · Kai Watts · Outdoor replica')).toBeVisible();
});

test('retrying an unconfirmed save reuses the request ID and blocks duplicate submissions', async () => {
    openDesk();
    await screen.findByRole('button', { name: /Outdoor replica/ });
    await enterExistingJob();
    let resolveRetry;
    createExistingTechOrder.mockRejectedValueOnce(new Error('Connection lost.'))
        .mockImplementationOnce(() => new Promise(resolve => { resolveRetry = resolve; }));
    fireEvent.click(button('Save existing job'));
    expect(await screen.findByRole('alert')).toHaveTextContent('Connection lost.');
    const save = button('Save existing job');
    fireEvent.click(save);
    fireEvent.click(save);
    expect(createExistingTechOrder).toHaveBeenCalledTimes(2);
    const initial = createExistingTechOrder.mock.calls[0][1];
    expect(initial).toMatchObject({ requestId: expect.any(String), status: 'received', serviceType: 'repair', receivedDate: '' });
    expect(createExistingTechOrder.mock.calls[1][1]).toEqual(initial);
    listTechOrders.mockResolvedValue({ orders: [first, second, existingJob] });
    resolveRetry({ order: existingJob });
    expect(await screen.findByRole('heading', { name: existingJob.replica })).toBeVisible();
});

test('starting from a free tote preselects that tote and cancel leaves it available', async () => {
    openDesk();
    await screen.findByRole('button', { name: /Outdoor replica/ });
    fireEvent.click(button('Tote board'));
    fireEvent.click(button('Add existing job to Tote 12'));
    expect(screen.getByLabelText(/^Tote number/i)).toHaveValue('12');
    fireEvent.click(button('Cancel'));
    expect(button('Add existing job to Tote 12')).toBeVisible();
    expect(createExistingTechOrder).not.toHaveBeenCalled();
});

test('a full tote board explains why an existing job cannot be saved', async () => {
    const orders = Array.from({ length: 90 }, (_, index) => ({ ...second, id: 'TW-FULL-' + index, binNumber: index + 1 }));
    listTechOrders.mockResolvedValue({ orders });
    openDesk();
    fireEvent.click(await screen.findByRole('button', { name: 'Add existing job' }));
    expect(screen.getByRole('status')).toHaveTextContent('All totes are in use.');
    expect(within(screen.getByLabelText(/^Tote number/i)).getAllByRole('option')).toHaveLength(1);
    expect(button('Save existing job')).toBeDisabled();
    fireEvent.click(button('Save existing job'));
    expect(createExistingTechOrder).not.toHaveBeenCalled();
});
