import React from 'react';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { get, runTransaction } from 'firebase/database';
import RentalOptions from './RentalOptions';

jest.mock('../../Firebase', () => ({ withFirebase: Component => Component }));
jest.mock('../../session', () => ({ withAuthorization: () => Component => Component }));
jest.mock('firebase/database', () => ({ get: jest.fn(), runTransaction: jest.fn() }));

beforeEach(() => {
    jest.spyOn(window, 'confirm').mockReturnValue(true);
    get.mockResolvedValue({val: () => ({})});
});
afterEach(() => jest.restoreAllMocks());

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
    window.confirm.mockReturnValueOnce(false);
    fireEvent.click(screen.getByRole('button', { name: 'Restore this inventory' }));
    await waitFor(() => expect(window.confirm).toHaveBeenCalledWith(expect.stringContaining('Full Face Mask: unlisted → maximum 20, 9 in use')));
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
    window.confirm.mockReturnValueOnce(false);
    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }));
    expect(window.confirm).toHaveBeenCalledWith(expect.stringContaining('Mask maximum: 12 → 14'));
    expect(runTransaction).not.toHaveBeenCalled();
    expect(capacity).toHaveValue(14);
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
    get.mockResolvedValueOnce({val: () => desk});
    runTransaction.mockImplementationOnce(async (path, recount) => {
        expect(path).toBe('rentals');
        saved = recount(desk);
        return { committed: true, snapshot: { exists: () => true } };
    });
    render(<RentalOptions firebase={firebase} rentalOptions={options} />);
    fireEvent.click(screen.getByRole('button', { name: 'Recount reserved equipment' }));
    await waitFor(() => expect(window.confirm).toHaveBeenCalledWith(expect.stringContaining('Mask in use: 12 → 4')));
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


test('cancel or a concurrent equipment replacement cannot release an inspection hold', async () => {
    const mask = { id:'m', value:'mask', label:'Mask', stock:1, max:12, repairHolds:{h:{number:'M-14',reason:'Broken buckle',at:123}}};
    const firebase = { rentals: () => 'rental-desk', onAuthUserListener: callback => { callback({roles:{ADMIN:true}}); return () => {}; } };
    render(<RentalOptions firebase={firebase} rentalOptions={[mask]} />);
    window.confirm.mockReturnValueOnce(false);
    fireEvent.click(screen.getByRole('button',{name:'Release after inspection'}));
    expect(window.confirm).toHaveBeenCalledWith(expect.stringContaining('Mask #M-14'));
    expect(runTransaction).not.toHaveBeenCalled();
    let saved;
    runTransaction.mockImplementationOnce(async (_,update) => {
        saved = update({options:[{...mask,repairHolds:{h:{...mask.repairHolds.h,number:'M-15'}}}]});
        return {committed:saved !== undefined};
    });
    fireEvent.click(screen.getByRole('button',{name:'Release after inspection'}));
    expect(await screen.findByRole('alert')).toHaveTextContent(/changed/i);
    expect(saved).toBeUndefined();
});

test('recounts only the changes approved, even when another desk updates a rental during confirmation', async () => {
    const options = [{value:'mask',label:'Mask',stock:4,max:9}];
    const firebase = { rentals: () => 'desk', onAuthUserListener: callback => { callback({roles:{SUPER:true,ADMIN:true}}); return () => {}; } };
    const preview = {options,group:{r:{available:[{value:'mask'}]}}};
    get.mockResolvedValueOnce({val: () => preview});
    let saved;
    runTransaction.mockImplementationOnce(async (_,update) => {
        saved = update({...preview,group:{}});
        return {committed:saved !== undefined};
    });
    render(<RentalOptions firebase={firebase} rentalOptions={options}/>);
    fireEvent.click(screen.getByRole('button',{name:'Recount reserved equipment'}));
    expect(await screen.findByRole('alert')).toHaveTextContent(/changed/i);
    expect(window.confirm).toHaveBeenCalledWith(expect.stringContaining('Mask in use: 4 → 1'));
    expect(saved).toBeUndefined();
});

test('recount repairs the serial hold from the current loan even when the recorded stock already matches', async () => {
    const option={value:'mask',label:'Mask',stock:1,max:3,trialHolds:{old_0:{number:'M1'}}};
    const desk={options:[option], trialLoans:{today:{items:[{value:'mask',number:'M2'}]}}};
    const firebase={rentals:()=>'rentals',onAuthUserListener:cb=>{cb({roles:{SUPER:true}}); return ()=>{};}};
    let saved;
    get.mockResolvedValueOnce({val:()=>desk});
    runTransaction.mockImplementationOnce(async (_,change)=>{
        saved=change(desk);
        return {committed:!!saved,snapshot:{exists:()=>!!saved}};
    });
    render(<RentalOptions firebase={firebase} rentalOptions={[option]} />);
    fireEvent.click(screen.getByRole('button',{name:'Recount reserved equipment'}));
    await waitFor(()=>expect(saved?.options[0]).toEqual({...option,trialHolds:{today_0:{number:'M2'}}}));
    expect(saved.trialLoans).toBe(desk.trialLoans);
});
