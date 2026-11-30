import React from 'react';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { runTransaction } from 'firebase/database';
import CreateRentalForm from './CreateRentalForm';
import { requestStaffFieldTool } from '../../constants/fieldStaffApi';
import { partyBookingKey } from '../../constants/partyBookingKey';
import { webcrypto } from 'crypto';
import { TextEncoder } from 'util';

jest.mock('../../constants/fieldStaffApi', () => ({ ...jest.requireActual('../../constants/fieldStaffApi'), requestStaffFieldTool: jest.fn() }));

jest.mock('../../Firebase', () => ({ withFirebase: Component => Component }));
jest.mock('firebase/database', () => ({ runTransaction: jest.fn() }));
jest.mock('./components/creditcard', () => props => <div>
    {['name', 'number', 'expiry', 'cvc', 'zipcode'].map(field =>
        <input key={field} name={field} aria-label={'Payment ' + field} value={props[field]} onChange={props.handleInputChange} />)}
</div>);
jest.mock('./GroupRentalPicker', () => ({ onAdd }) => {
    const source = { id: 'group-21', name: 'Friday birthday', kind: 'party', date: '2026-11-20' };
    const rows = [
        { id: 'member-entry', playerId: 'memberABC123', displayName: 'Fox' },
        { id: 'guest-entry', displayName: 'Fox' },
    ];
    return <button type="button" onClick={() => onAdd(source, rows)}>Import reviewed members</button>;
});

const equipment = { id: 'mask', value: 'mask', label: 'Mask', stock: 0, max: 6, cost: 5 };

function fixture({ canImportGroup = true, groups = {}, loseFirstReceipt = false, stock = 0, walkOn, verifyWalkOn, catalog, birthdayHolds, displayedHolds = birthdayHolds } = {}) {
    let rentals = { group: groups, birthdayHolds, options: catalog || [{ ...equipment, stock }], unrelated: { active: true } };
    const snapshot = () => ({ child: path => ({ val: () => path.split('/').reduce((value, key) => value?.[key], rentals) }) });
    runTransaction.mockImplementation(async (path, apply, options) => {
        expect(path).toBe('rentals');
        expect(options.applyLocally).toBe(false);
        expect(apply(null)).toBeNull();
        const next = apply(rentals);
        if (next === undefined) return { committed: false, snapshot: snapshot() };
        rentals = next;
        if (loseFirstReceipt) {
            loseFirstReceipt = false;
            throw new Error('Network disconnected');
        }
        return { committed: true, snapshot: snapshot() };
    });
    const open = jest.fn();
    const openDesk = () => render(<CreateRentalForm checkedInPlayer={walkOn} verifyCheckedInPlayer={verifyWalkOn} firebase={{ rentals: () => 'rentals' }} canImportGroup={canImportGroup}
        uid="staff" birthdayHolds={displayedHolds} onOpenExisting={open} rentalOptions={catalog || [equipment]} rentalForms={[]} />);
    return { data: () => rentals, open, openDesk, desk: openDesk() };
}

function reserveAndPay(quantity = 1, scope = screen) {
    const check = scope.getByRole('checkbox', { name: /Mask/ });
    fireEvent.click(check);
    if (quantity === 2) fireEvent.click(check);
    for (const [key, value] of Object.entries({ name: 'Rental desk fixture', number: '4242424242424242', cvc: '123', expiry: '1128', zipcode: '96007' })) {
        fireEvent.change(scope.getByLabelText('Payment ' + key), { target: { value } });
    }
    fireEvent.click(scope.getByRole('button', { name: /Create Rental \(/ }));
}
beforeEach(() => {
    runTransaction.mockReset();
    jest.spyOn(window, 'confirm').mockReturnValue(true);
});
afterEach(() => jest.restoreAllMocks());

test('distinguishes missing inventory setup from gear that is fully reserved', () => {
    fixture({catalog: [
        { value: 'mask', label: 'Mask', cost: 5, stock: 0 },
        { value: 'vest', label: 'Vest', cost: 5, max: 2, stock: 'unknown' },
        { value: 'helmet', label: 'Helmet', cost: 5, max: 1, stock: 1 }
    ]});
    expect(screen.getByText('Inventory maximum needed')).toBeVisible();
    expect(screen.getByText('Inventory recount needed')).toBeVisible();
    expect(screen.getByText('Out of stock')).toBeVisible();
    expect(screen.getAllByRole('checkbox').filter(box => !box.disabled)).toHaveLength(0);
});

test.each(['mask', 42])('reads string counts and prices and reserves keyed item %s without a catalog id', async value => {
    const catalog = {
        2: {value:'vest', label:'Vest', cost:'2.50', max:'3'},
        8: {value, label:'Mask', cost:'5.50', max:'10', stock:'9'},
    };
    const {data} = fixture({catalog});
    expect(screen.getByText('3 available')).toBeVisible();
    expect(screen.getByText('1 available')).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: 'Import reviewed members' }));
    fireEvent.click(screen.getByRole('checkbox', {name: /Mask/}));
    expect(screen.getByRole('button', {name: 'Add one Mask'})).toBeDisabled();
    expect(screen.getByRole('checkbox', {name: /Vest/})).not.toBeChecked();
    expect(screen.getByRole('button', {name: 'Create Rental ($5.50)'})).toBeEnabled();
    reserveAndPay();
    await screen.findByText('Success!');
    expect(data().options[2]).toEqual(catalog[2]);
    expect(data().options[8].stock).toBe(10);
    expect(data().group[0].available).toHaveLength(1);
    expect(data().group[0].available[0].value).toBe(value);
});

test('a reviewed birthday roster is saved with distinct stable participant IDs and no assigned gear', async () => {
    const old = { name: 'Previous rental', complete: true };
    const { data, open } = fixture({ groups: { 2: old, 7: old } });
    fireEvent.click(screen.getByRole('button', { name: 'Import reviewed members' }));
    expect(screen.getByLabelText('Rental Name', { exact: false })).toHaveValue('Friday birthday');
    expect(screen.getByRole('spinbutton')).toHaveValue(2);
    const review = screen.getByRole('region', { name: 'Imported check-in group' });
    expect(within(review).getAllByDisplayValue('Fox')).toHaveLength(2);
    fireEvent.change(within(review).getByLabelText('Renter 2 name'), { target: { value: '  Fox Junior  ' } });
    expect(runTransaction).not.toHaveBeenCalled();
    reserveAndPay(2);
    fireEvent.click(await screen.findByRole('button', { name: 'Assign rental gear' }));
    const form = data().group[8];
    expect(form.checkInGroup).toEqual({ id: 'group-21', name: 'Friday birthday', kind: 'party', date: '2026-11-20' });
    expect(form.size).toBe(2);
    expect(form.complete).toBe(false);
    expect(form.participants.map(person => [person.name, person.groupEntryId, person.ref, person.rentals])).toEqual([
        ['Fox', 'member-entry', 'memberABC123', []], ['Fox Junior', 'guest-entry', 'group:group-21:guest-entry', []],
    ]);
    expect(form.available).toHaveLength(2);
    expect(new Set(form.available.map(item => item.id)).size).toBe(2);
    expect(data().options[0].stock).toBe(2);
    expect(data().group[7]).toEqual(old);
    expect(data().unrelated.active).toBe(true);
    expect(open).toHaveBeenCalledWith(8, 'group-21');
});

test('a form created by another desk prevents a duplicate reservation and opens its existing numeric key', async () => {
    const { data, open } = fixture({ groups: { 0: { name: 'Existing', checkInGroup: { id: 'group-21' } } } });
    fireEvent.click(screen.getByRole('button', { name: 'Import reviewed members' }));
    reserveAndPay();
    fireEvent.click(await screen.findByRole('button', { name: 'Open existing rental form' }));
    expect(open).toHaveBeenCalledWith('0', 'group-21');
    expect(Object.keys(data().group)).toEqual(['0']);
    expect(data().options[0].stock).toBe(0);
});

test('manual rentals remain available and retrying an uncertain save reserves gear once', async () => {
    const { data } = fixture({ canImportGroup: false, loseFirstReceipt: true });
    expect(screen.queryByRole('button', { name: 'Import reviewed members' })).toBeNull();
    fireEvent.change(screen.getByLabelText('Rental Name', { exact: false }), { target: { value: 'Walk-in' } });
    fireEvent.change(screen.getByRole('spinbutton'), { target: { value: 3 } });
    reserveAndPay();
    await screen.findByText('Failed to save the rental form. Please try again.');
    fireEvent.click(screen.getByRole('button', { name: /Create Rental \(/ }));
    await screen.findByText('Success!');
    expect(data().options[0].stock).toBe(1);
    expect(Object.keys(data().group)).toEqual(['0']);
    expect(data().group[0]).toMatchObject({ name: 'Walk-in', size: 3, complete: false });
    expect(data().group[0].participants).toBeUndefined();
    expect(data().group[0].checkInGroup).toBeUndefined();
});

test('a stock change between review and save leaves the entire reservation unapplied', async () => {
    const { data } = fixture({ stock: equipment.max });
    fireEvent.click(screen.getByRole('button', { name: 'Import reviewed members' }));
    reserveAndPay();
    expect(await screen.findByText(/no longer enough Mask available/)).toBeVisible();
    expect(data().group).toEqual({});
    expect(data().options[0].stock).toBe(equipment.max);
});

test('staff can exclude a non-renter without losing the other player or changing the group roster', async () => {
    const { data } = fixture();
    fireEvent.click(screen.getByRole('button', { name: 'Import reviewed members' }));
    fireEvent.click(screen.getByRole('checkbox', { name: 'Include renter 1' }));
    expect(screen.getByLabelText('Renter 1 name')).toBeDisabled();
    expect(screen.getByRole('spinbutton')).toHaveValue(1);
    reserveAndPay();
    await screen.findByText('Success!');
    expect(data().group[0].participants).toEqual([expect.objectContaining({ groupEntryId: 'guest-entry', name: 'Fox' })]);
});


const walkOn = { playerId: 'guest:' + 'a'.repeat(64), date: '2026-11-22', displayName: 'Riley West' };

test('prefills the walk-on and preserves edits and stock when check-in reverification needs a retry', async () => {
    const verifyWalkOn = jest.fn().mockRejectedValueOnce(new Error('Check-in lookup is offline.')).mockResolvedValue(walkOn);
    const { data, open } = fixture({ walkOn, verifyWalkOn });
    expect(screen.getByLabelText('Rental Name', { exact: false })).toHaveValue('Riley West');
    expect(screen.getByRole('spinbutton')).toHaveValue(1);
    expect(screen.getByRole('textbox', { name: 'Participant name' })).toHaveValue('Riley West');
    expect(screen.queryByRole('button', { name: 'Import reviewed members' })).toBeNull();
    fireEvent.change(screen.getByRole('textbox', { name: 'Participant name' }), { target: { value: '  Riley Weston  ' } });
    reserveAndPay();
    expect(await screen.findByText('Check-in lookup is offline.')).toBeVisible();
    expect(runTransaction).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: /Create Rental \(/ }));
    fireEvent.click(await screen.findByRole('button', { name: 'Assign rental gear' }));
    expect(verifyWalkOn).toHaveBeenCalledTimes(2);
    expect(data().group[0]).toMatchObject({
        name: 'Riley West', size: 1, walkOnCheckIn: { playerId: walkOn.playerId, date: walkOn.date },
        participants: [{ name: 'Riley Weston', ref: walkOn.playerId, date: walkOn.date, rentals: [] }],
    });
    expect(open).toHaveBeenCalledWith(0, walkOn.playerId);
});

test('two desks creating a rental for one walk-on on the same day reserve gear only once', async () => {
    const verifyWalkOn = jest.fn().mockResolvedValue(walkOn);
    const { data, desk, openDesk, open } = fixture({ walkOn, verifyWalkOn });
    const first = within(desk.container);
    const second = within(openDesk().container);
    reserveAndPay(1, first);
    reserveAndPay(1, second);
    await first.findByText('Success!');
    fireEvent.click(await second.findByRole('button', { name: 'Open existing rental form' }));
    expect(verifyWalkOn).toHaveBeenCalledTimes(2);
    expect(runTransaction).toHaveBeenCalledTimes(2);
    expect(Object.keys(data().group)).toEqual(['0']);
    expect(data().options[0].stock).toBe(1);
    expect(open).toHaveBeenCalledWith('0', walkOn.playerId);
});

test('verified member starts the party rental once; a second desk reuses its gear reservation', async () => {
    const member = { playerId: 'officialABC12', displayName: 'Riley West', date: walkOn.date, groupId: 'party-1', groupName: 'Saturday party', groupKind: 'party', groupEntryId: 'member-row' };
    const { data, openDesk, open } = fixture({ walkOn: member, verifyWalkOn: jest.fn().mockResolvedValue(member) });
    reserveAndPay();
    expect(await screen.findByRole('button', { name: 'Assign rental gear' })).toBeVisible();
    const form = data().group[0];
    expect(form.checkInGroup).toEqual({ id: member.groupId, name: member.groupName, date: member.date, kind: 'party' });
    expect(form.playerCheckIn).toEqual({ playerId: member.playerId, date: member.date });
    expect(form.participants[0]).toMatchObject({ ref: member.playerId, groupId: member.groupId, groupEntryId: member.groupEntryId });
    const second = within(openDesk().container);
    reserveAndPay(1, second);
    fireEvent.click(await second.findByRole('button', { name: 'Open existing rental form' }));
    expect(open).toHaveBeenCalledWith('0', member.playerId);
    expect(data().options[0].stock).toBe(1);
});

test('customer kiosk can enter their own renter names without looking up other signed waivers',()=>{
    fixture({canImportGroup:false});
    expect(screen.queryByText('Add a renter from a signed waiver')).toBeNull();
    fireEvent.change(screen.getByLabelText('Renter name',{exact:true}),{target:{value:'Jordan Fox'}});
    fireEvent.click(screen.getByRole('button',{name:'Add renter'}));
    expect(screen.getByText('Jordan Fox')).toBeVisible();
    expect(screen.getByRole('link',{name:'Open the field waiver'})).toHaveAttribute('href','/waiver');
    expect(runTransaction).not.toHaveBeenCalled();
});

const partyWindow = {
    bookingId: 'birthday', groupId: 'group-21', title: 'Friday birthday', revision: 'rev1',
    start: '2026-11-20T18:00:00Z', end: '2026-11-20T20:00:00Z',
    items: [{ value: 'mask', label: 'Mask', quantity: 6, claimed: 0 }],
};

test('the desk shows held units only for the linked party and retries its claim once', async () => {
    const now = jest.spyOn(Date, 'now').mockReturnValue(Date.parse('2026-11-20T18:10:00Z'));
    const descriptors = ['crypto', 'TextEncoder'].map(key => Object.getOwnPropertyDescriptor(window, key));
    try {
        Object.defineProperty(window, 'crypto', { configurable: true, value: webcrypto });
        Object.defineProperty(window, 'TextEncoder', { configurable: true, value: TextEncoder });
        const party = { ...partyWindow, size: 2 };
        const partyKey = await partyBookingKey(party);
        requestStaffFieldTool.mockImplementation(async (_firebase, _uid, path) =>
            path === '/api/check-in-groups?staff=1&id=group-21&arrival=1' ? { group: {
                id: 'group-21', date: '2026-11-20', partyStatus: 'confirmed', partyKey, party,
            } } : {});
        const { data } = fixture({ birthdayHolds: { birthday: partyWindow }, loseFirstReceipt: true });
        expect(screen.getByRole('checkbox', { name: /Mask/ })).toBeDisabled();
        fireEvent.click(screen.getByRole('button', { name: 'Import reviewed members' }));
        expect(screen.getByText('6 available')).toBeVisible();
        reserveAndPay(2);
        await screen.findByText('Failed to save the rental form. Please try again.');
        fireEvent.click(screen.getByRole('button', { name: /Create Rental/ }));
        await screen.findByText('Success!');
        expect(data().birthdayHolds.birthday.items[0].claimed).toBe(2);
        expect(data().options[0].stock).toBe(2);
        expect(Object.keys(data().group)).toEqual(['0']);
    } finally {
        now.mockRestore();
        requestStaffFieldTool.mockReset();
        ['crypto', 'TextEncoder'].forEach((key, index) => {
            if (descriptors[index]) Object.defineProperty(window, key, descriptors[index]);
            else delete window[key];
        });
    }
});

test('a hold confirmed after the walk-on desk opened prevents checkout without a partial write', async () => {
    const now = jest.spyOn(Date, 'now').mockReturnValue(Date.parse('2026-11-20T18:10:00Z'));
    try {
        const guest = { ...walkOn, date: '2026-11-20' };
        const { data } = fixture({ birthdayHolds: { birthday: partyWindow }, displayedHolds: {},
            walkOn: guest, verifyWalkOn: jest.fn().mockResolvedValue(guest) });
        reserveAndPay();
        expect(await screen.findByText(/reserved for a birthday/i)).toBeVisible();
        expect(data().group).toEqual({});
        expect(data().options[0].stock).toBe(0);
        expect(data().birthdayHolds.birthday.items[0].claimed).toBe(0);
    } finally { now.mockRestore(); }
});

test('staff see when a future party can turn its hold into a rental form', () => {
    const now = jest.spyOn(Date, 'now').mockReturnValue(Date.parse('2026-11-19T18:10:00Z'));
    try {
        fixture({ birthdayHolds: { birthday: partyWindow } });
        fireEvent.click(screen.getByRole('button', { name: 'Import reviewed members' }));
        expect(screen.getByText(/Create its rental form on 2026-11-20/)).toBeVisible();
        expect(screen.getByRole('checkbox', { name: /Mask/ })).toBeDisabled();
    } finally { now.mockRestore(); }
});

test('a stale birthday group link cannot consume its reservation after a staff unlink', async () => {
    const clock = jest.spyOn(Date, 'now').mockReturnValue(Date.parse('2026-11-20T18:10:00Z'));
    requestStaffFieldTool.mockResolvedValue({ group: { id: 'group-21', date: '2026-11-20' } });
    try {
        const { data } = fixture({ birthdayHolds: { birthday: partyWindow } });
        fireEvent.click(screen.getByRole('button', { name: 'Import reviewed members' }));
        reserveAndPay();
        expect(await screen.findByText(/birthday group or its rental hold changed/i)).toBeVisible();
        expect(data().birthdayHolds.birthday.items[0].claimed).toBe(0);
        expect(data().options[0].stock).toBe(0);
        expect(data().group).toEqual({});
    } finally {
        clock.mockRestore();
        requestStaffFieldTool.mockReset();
    }
});

test('a declined reservation retains its reviewed quantities and updates stock only after confirmation', async () => {
    const {data} = fixture();
    fireEvent.click(screen.getByRole('button', { name:'Import reviewed members' }));
    window.confirm.mockReturnValueOnce(false);
    reserveAndPay(2);
    expect(window.confirm).toHaveBeenCalledWith(expect.stringContaining('Mask · reserve 2 (0 → 2 on this form)'));
    expect(runTransaction).not.toHaveBeenCalled();
    expect(data().options[0].stock).toBe(0);
    expect(screen.getByLabelText('Rental Name', {exact:false})).toHaveValue('Friday birthday');
    fireEvent.click(screen.getByRole('button', {name:/Create Rental/}));
    expect(await screen.findByText('Success!')).toBeVisible();
    expect(data().options[0].stock).toBe(2);
});

test('retrying a lost save with different quantities directs staff to the original rental', async () => {
    const { data } = fixture({ loseFirstReceipt:true });
    fireEvent.click(screen.getByRole('button', { name:'Import reviewed members' }));
    reserveAndPay();
    await screen.findByText('Failed to save the rental form. Please try again.');
    fireEvent.click(screen.getByRole('button', {name:'Add one Mask'}));
    fireEvent.click(screen.getByRole('button', {name:/Create Rental/}));
    expect(await screen.findByText(/earlier rental was already saved with different equipment/)).toBeVisible();
    expect(data().options[0].stock).toBe(1);
    expect(Object.keys(data().group)).toEqual(['0']);
});
