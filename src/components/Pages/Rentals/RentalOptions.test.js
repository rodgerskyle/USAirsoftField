import React from 'react';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { runTransaction } from 'firebase/database';
import RentalOptions from './RentalOptions';

jest.mock('../../Firebase', () => ({ withFirebase: Component => Component }));
jest.mock('../../session', () => ({ withAuthorization: () => Component => Component }));
jest.mock('firebase/database', () => ({ runTransaction: jest.fn() }));

test('an empty inventory lets an admin preview and restore only equipment from a backup', async () => {
    const firebase = { rentals: () => 'rental-desk', onAuthUserListener: cb => { cb({ roles: { ADMIN: true } }); return () => {}; } };
    const option = { id: 'r2', value: 'Mask', label: 'Full Face Mask', cost: 29.99, max: 20, stock: 9, checked: false, number: '' };
    const current = { group: {}, returnListClears: { field: 'today' } };
    let saved;
    runTransaction.mockClear();
    runTransaction.mockImplementationOnce(async (ref, update) => {
        expect(ref).toBe('rental-desk');
        saved = update(current);
        return { committed: true, snapshot: { exists: () => true } };
    });
    const view = render(<RentalOptions firebase={firebase} rentalOptions={[]} />);
    expect(screen.getByRole('heading', { name: 'Restore inventory from a backup' })).toBeVisible();
    const old = { rentals: { options: { equipment: option }, group: { oldForm: true } } };
    const backup = new File([JSON.stringify(old)], 'morning.json', { type: 'application/json' });
    fireEvent.change(screen.getByLabelText(/Rental inventory or Firebase backup/), { target: { files: [backup] } });
    await screen.findByText('1 equipment type');
    expect(runTransaction).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Restore this inventory' }));
    await waitFor(() => expect(saved).toEqual({ ...current, options: { equipment: option } }));
    view.rerender(<RentalOptions firebase={firebase} rentalOptions={saved.options} />);
    expect(await screen.findByRole('row', { name: /Full Face Mask/ })).toHaveTextContent('11');
    expect(screen.getByRole('status')).toHaveTextContent('1 equipment type is listed');
});

test('a waiver desk sees who can restore the catalog and cannot initialize it', () => {
    const firebase = { onAuthUserListener: cb => { cb({ roles: { WAIVER: true } }); return () => {}; } };
    render(<RentalOptions firebase={firebase} rentalOptions={[]} />);
    expect(screen.getByText(/An administrator can restore/)).toBeVisible();
    expect(screen.queryByRole('button', { name: /manually/i })).toBeNull();
    expect(screen.queryByLabelText(/Rental inventory or Firebase backup/)).toBeNull();
});

test('keeps inventory edits local until save and identifies the equipment and result', async () => {
    const options = [{ value: 'mask', label: 'Mask', stock: 3, max: 12 }];
    const firebase = { onAuthUserListener: callback => { callback({ roles: { ADMIN: true } }); return () => {}; }, rentals: () => 'rental-desk' };
    let saved;
    runTransaction.mockImplementationOnce(async (path, fn) => {
        expect(path).toBe('rental-desk');
        saved = fn({ options: [{ ...options[0], stock: 4, repairHolds: { tag: { number: '14' } } }] }).options;
        return { committed: true, snapshot: { exists: () => true } };
    });
    render(<RentalOptions firebase={firebase} rentalOptions={options} />);
    const capacity = screen.getByRole('spinbutton', { name: 'Maximum for Mask' });
    fireEvent.change(capacity, { target: { value: '14' } });
    expect(options[0].max).toBe(12);
    expect(runTransaction).not.toHaveBeenCalled();
    expect(screen.queryByRole('button', { name: /reset/i })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }));
    expect(await screen.findByRole('status')).toHaveTextContent('updated');
    expect(saved).toEqual([{ ...options[0], stock: 4, max: 14, repairHolds: { tag: { number: '14' } } }]);

    runTransaction.mockRejectedValueOnce(new Error('Offline'));
    fireEvent.change(capacity, { target: { value: '16' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Failed');
    expect(screen.queryByRole('status')).toBeNull();
});

test('an inspection hold shows the malfunction and the number to pull', () => {
    const options = [{ value:'mask', label:'Mask', stock:1, max:12, repairHolds:{inspection:{number:'M-14',reason:'Missing buckle'}}}];
    const firebase = { onAuthUserListener: callback => { callback({roles:{ADMIN:true}}); return () => {}; } };
    render(<RentalOptions firebase={firebase} rentalOptions={options} />);
    expect(screen.getByRole('region', {name:'Items awaiting inspection'})).toHaveTextContent('Mask #M-14 · Missing buckle');
});

test('shows numeric availability for legacy strings and allows configuring one missing limit at a time', async () => {
    const options = {
        mask: { value: 'mask', label: 'Mask', stock: '2', max: '12' },
        vest: { value: 'vest', label: 'Vest', stock: '1' },
        sling: { value: 'sling', label: 'Sling' },
    };
    const firebase = { onAuthUserListener: callback => { callback({ roles: { ADMIN: true } }); return () => {}; }, rentals: () => 'rental-desk' };
    let saved;
    runTransaction.mockImplementationOnce(async (path, change) => {
        expect(path).toBe('rental-desk');
        saved = change({ options }).options;
        return { committed: true, snapshot: { exists: () => true } };
    });
    render(<RentalOptions firebase={firebase} rentalOptions={options} />);
    expect(within(screen.getByRole('row', { name: /Mask/ })).getByRole('cell', { name: '10' })).toBeVisible();
    expect(screen.getByRole('row', { name: /Vest/ })).toHaveTextContent('Set maximum');
    fireEvent.change(screen.getByRole('spinbutton', { name: 'Maximum for Vest' }), { target: { value: '3' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }));
    expect(await screen.findByRole('status')).toHaveTextContent('updated');
    expect(saved).toEqual({ ...options, vest: { ...options.vest, max: 3 } });
});

test('the superuser recount recovers stranded stock while preserving reservations and repairs even with an unconfigured category', async () => {
    const options = {
        mask: { id: 'catalog-mask', value: 'mask', label: 'Mask', stock: '12', max: '12', repairHolds: { h: { number: 'B4' } } },
        vest: { value: 'vest', label: 'Vest', stock: 0 },
    };
    const unit = { value: 'mask' };
    const desk = { options, group: {
        open: { available: [{ ...unit, id: 'catalog-mask', amount: '2' }], participants: [{ rentals: [unit, { ...unit, stockReleased: true }] }] },
        closed: { returned: true, available: [unit] },
    } };
    const firebase = { onAuthUserListener: callback => { callback({ roles: { ADMIN: true, SUPER: true } }); return () => {}; }, rentals: () => 'rentals' };
    let saved;
    runTransaction.mockImplementationOnce(async (path, recount) => {
        expect(path).toBe('rentals');
        saved = recount(desk);
        return { committed: true, snapshot: { exists: () => true } };
    });
    render(<RentalOptions firebase={firebase} rentalOptions={options} />);
    fireEvent.click(screen.getByRole('button', { name: 'Recount reserved equipment' }));
    expect(await screen.findByRole('status')).toHaveTextContent('recounted');
    expect(saved).toEqual({ ...desk, options: { ...options, mask: { ...options.mask, stock: 4 } } });
});

test('a capacity change checks future commitments against live reservations at save', async () => {
    const options = [{ value: 'mask', label: 'Mask', stock: 0, max: 6 }];
    const start = Date.now() + 86400000;
    const hold = { bookingId: 'party', start: new Date(start).toISOString(), end: new Date(start + 3600000).toISOString(),
        items: [{ value: 'mask', label: 'Mask', quantity: 5, claimed: 0 }] };
    const desk = { options, birthdayHolds: { party: hold } };
    const firebase = { rentals: () => 'rental-desk', onAuthUserListener: cb => { cb({ roles: { ADMIN: true } }); return () => {}; } };
    let changed;
    runTransaction.mockImplementationOnce(async (ref, write) => {
        expect(ref).toBe('rental-desk');
        changed = write(desk);
        return { committed: true };
    });
    render(<RentalOptions firebase={firebase} rentalOptions={options} />);
    fireEvent.change(screen.getByRole('spinbutton', { name: 'Maximum for Mask' }), { target: { value: '4' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(/reserved for a birthday/i);
    expect(changed).toBeUndefined();
    expect(desk.options[0].max).toBe(6);
});
