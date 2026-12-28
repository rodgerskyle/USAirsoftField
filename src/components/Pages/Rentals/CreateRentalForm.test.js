import React from 'react';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { runTransaction } from 'firebase/database';
import CreateRentalForm, {nextHostedSlot} from './CreateRentalForm';
import LatePartyGear from './LatePartyGear';
import { hostedRentalsEnabled } from './RentalCardEntry';
import { requestStaffFieldTool } from '../../constants/fieldStaffApi';
import { partyBookingKey } from '../../constants/partyBookingKey';
import { webcrypto } from 'crypto';
import { TextEncoder } from 'util';

jest.mock('../../constants/fieldStaffApi', () => ({ ...jest.requireActual('../../constants/fieldStaffApi'), requestStaffFieldTool: jest.fn() }));

jest.mock('../../Firebase', () => ({ withFirebase: Component => Component }));
jest.mock('firebase/database', () => ({ runTransaction: jest.fn() }));
jest.mock('./RentalCardEntry', () => ({
    __esModule: true,
    default: ({form}) => <p>Card entry for {form.transaction}</p>,
    hostedRentalsEnabled: jest.fn(),
}));
jest.mock('./GroupRentalPicker', () => ({ onAdd }) => {
    const source = { id: 'group-21', name: 'Friday birthday', kind: 'party', date: '2026-11-20' };
    const rows = [
        { id: 'member-entry', playerId: 'memberABC123', displayName: 'Fox' },
        { id: 'guest-entry', displayName: 'Fox' },
    ];
    return <>
        <button type="button" onClick={() => onAdd(source, rows)}>Import reviewed members</button>
        <button type="button" onClick={() => onAdd(source, [
            {...rows[0], rentalIntent: 'requested', rentalPackage: 'standard'},
            {...rows[1], rentalIntent: 'requested', requestedGear: 'Own vest'},
        ])}>Import mixed requests</button>
    </>;
});

const equipment = { id: 'mask', value: 'mask', label: 'Mask', stock: 0, max: 6, cost: 5 };

function fixture({ canImportGroup = true, groups = {}, loseFirstReceipt = false, stock = 0, walkOn, verifyWalkOn, catalog, birthdayHolds, displayedHolds = birthdayHolds } = {}) {
    let rentals = { group: groups, ...(birthdayHolds && { birthdayHolds }), options: catalog || [{ ...equipment, stock }], unrelated: { active: true } };
    const snapshot = () => ({ child: path => ({ val: () => path.split('/').reduce((value, key) => value?.[key], rentals) }) });
    runTransaction.mockImplementation(async (path, apply, options) => {
        expect(path).toBe('rentals');
        expect(options.applyLocally).toBe(false);
        expect(apply(null)).toBeUndefined();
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
    const view = (rentalForms = [], onOpenPickup) => <CreateRentalForm onOpenPickup={onOpenPickup} checkedInPlayer={walkOn} verifyCheckedInPlayer={verifyWalkOn} firebase={{ rentals: () => 'rentals' }} canImportGroup={canImportGroup}
        uid="staff" returnToCheckIn="/admin/field/check-in" birthdayHolds={displayedHolds} onOpenExisting={open} rentalOptions={catalog || [equipment]} rentalForms={rentalForms} />;
    const openDesk = () => render(view());
    const desk = openDesk();
    const refresh = (row, onOpenPickup) => desk.rerender(view([row], onOpenPickup));
    return { data: () => rentals, open, openDesk, desk, refresh };
}

function pickParty() {
    fireEvent.click(screen.getByRole('button', { name: 'Party or group' }));
    fireEvent.click(screen.getByRole('button', { name: 'Import reviewed members' }));
}

function reserve(scope = screen) {
    const check = scope.getByRole('checkbox', { name: /Mask/ });
    if (!check.checked) fireEvent.click(check);
    fireEvent.click(scope.getByRole('button', { name: /Create Rental \(/ }));
}
beforeEach(() => {
    hostedRentalsEnabled.mockReturnValue(false);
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
    pickParty();
    fireEvent.click(screen.getByRole('checkbox', {name: /Mask/}));
    expect(screen.getByRole('button', {name: 'Add one Mask'})).toBeDisabled();
    expect(screen.getByRole('checkbox', {name: /Vest/})).not.toBeChecked();
    expect(screen.getByRole('button', {name: 'Create Rental ($5.50)'})).toBeEnabled();
    reserve();
    await screen.findByText('Saved · pickup pending');
    expect(data().options[2]).toEqual(catalog[2]);
    expect(data().options[8].stock).toBe(10);
    expect(data().group[0].available).toHaveLength(1);
    expect(data().group[0].available[0].value).toBe(value);
});

test('a reviewed birthday roster is saved with distinct stable participant IDs and no assigned gear', async () => {
    const old = { name: 'Previous rental', complete: true };
    const { data, open } = fixture({ groups: { 2: old, 7: old } });
    pickParty();
    expect(screen.getByLabelText('Rental Name', { exact: false })).toHaveValue('Friday birthday');
    expect(screen.getByLabelText('Number of Participants')).toHaveValue(2);
    const review = screen.getByRole('region', { name: 'Imported check-in group' });
    expect(within(review).getAllByDisplayValue('Fox')).toHaveLength(2);
    fireEvent.change(within(review).getByLabelText('Renter 2 name'), { target: { value: '  Fox Junior  ' } });
    expect(runTransaction).not.toHaveBeenCalled();
    expect(screen.queryByRole('link', { name: 'Go to Player Check-In' })).toBeNull();
    reserve();
    expect(await screen.findByRole('button', { name: 'Finish rental' })).toHaveClass('btn-primary');
    expect(screen.getByRole('link', { name: 'Go to Player Check-In' })).toHaveClass('btn-outline-secondary');
    fireEvent.click(await screen.findByRole('button', { name: 'Finish rental' }));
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
    pickParty();
    reserve();
    fireEvent.click(await screen.findByRole('button', { name: 'Open existing rental form' }));
    expect(open).toHaveBeenCalledWith('0', 'group-21');
    expect(Object.keys(data().group)).toEqual(['0']);
    expect(data().options[0].stock).toBe(0);
});

test('manual rentals remain available and retrying an uncertain save reserves gear once', async () => {
    const { data } = fixture({ canImportGroup: false, loseFirstReceipt: true });
    expect(screen.queryByRole('button', { name: 'Import reviewed members' })).toBeNull();
    fireEvent.change(screen.getByLabelText('Rental Name', { exact: false }), { target: { value: 'Walk-in' } });
    fireEvent.change(screen.getByLabelText('Number of Participants'), { target: { value: 3 } });
    reserve();
    await screen.findByText('Failed to save the rental form. Please try again.');
    fireEvent.click(screen.getByRole('button', { name: /Create Rental \(/ }));
    await screen.findByText('Saved · pickup pending');
    expect(data().options[0].stock).toBe(1);
    expect(Object.keys(data().group)).toEqual(['0']);
    expect(data().group[0]).toMatchObject({ name: 'Walk-in', size: 3, complete: false });
    expect(data().group[0]).not.toHaveProperty('cc');
    expect(data().group[0]).not.toHaveProperty('depositHold');
    expect(data().group[0].participants).toBeUndefined();
    expect(data().group[0].checkInGroup).toBeUndefined();
});

test('a stock change between review and save leaves the entire reservation unapplied', async () => {
    const { data } = fixture({ stock: equipment.max });
    pickParty();
    reserve();
    expect(await screen.findByText(/no longer enough Mask available/)).toBeVisible();
    expect(data().group).toEqual({});
    expect(data().options[0].stock).toBe(equipment.max);
});

test('staff can exclude a non-renter without losing the other player or changing the group roster', async () => {
    const { data } = fixture();
    pickParty();
    fireEvent.click(screen.getByRole('checkbox', { name: 'Include renter 1' }));
    expect(screen.getByLabelText('Renter 1 name')).toBeDisabled();
    expect(screen.getByLabelText('Number of Participants')).toHaveValue(1);
    reserve();
    await screen.findByText('Saved · pickup pending');
    expect(data().group[0].participants).toEqual([expect.objectContaining({ groupEntryId: 'guest-entry', name: 'Fox' })]);
});


const walkOn = { playerId: 'guest:' + 'a'.repeat(64), date: '2026-11-22', displayName: 'Riley West' };
const packagePlayer = {...walkOn, rentalPackage: 'standard'};
const packageCatalog = ['M4 Rental w/ battery', 'Condor Vest', 'Full Face Mask', 'M4 Magazine']
    .map((label, i) => ({ ...equipment, label, value: 'option' + i, id: 'gear' + i }));

test('a package request prefills only the three numbered items, leaving receipt and hold review intact', async () => {
    const { data } = fixture({ catalog: packageCatalog, walkOn: packagePlayer, verifyWalkOn: async () => packagePlayer });
    expect(screen.getByText(/vest with 2 magazines and a loader/)).toBeVisible();
    expect(screen.getByRole('checkbox', {name: /M4 Magazine/})).not.toBeChecked();
    expect(screen.getByRole('checkbox', {name: /deposit hold/i})).toBeDisabled();
    expect(runTransaction).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', {name: 'Create Rental ($15.00)'}));
    await screen.findByText('Saved · pickup pending');
    expect(data().group[0].complete).toBe(false);
    expect(data().group[0].participants[0].requestedItems).toEqual(packageCatalog.slice(0,3)
        .map(({value}) => ({value, quantity: 1})));
    expect(Object.values(data().options).map(option => option.stock)).toEqual([1, 1, 1, 0]);
});

test('a withdrawn package request is caught before reservation', async () => {
    fixture({ catalog: packageCatalog, walkOn: packagePlayer, verifyWalkOn: async () => walkOn });
    fireEvent.click(screen.getByRole('button', {name: /Create Rental/}));
    expect(await screen.findByText(/package request changed/i)).toBeVisible();
    expect(runTransaction).not.toHaveBeenCalled();
});

test('waits for a complete, unambiguous package and keeps manual edits when inventory refreshes', () => {
    const view = (rentalOptions, catalogPending = false, checkedInPlayer = packagePlayer) =>
        <CreateRentalForm checkedInPlayer={checkedInPlayer} canImportGroup uid="staff"
            rentalOptions={rentalOptions} rentalForms={[]} catalogPending={catalogPending} />;
    const {rerender} = render(view([], true));
    const checked = () => screen.getAllByRole('checkbox').filter(input => input.checked);
    rerender(view(packageCatalog, false, walkOn));
    expect(checked()).toHaveLength(0);
    rerender(view([...packageCatalog, equipment]));
    expect(checked()).toHaveLength(0);
    rerender(view([{...packageCatalog[0], stock: 6}, ...packageCatalog.slice(1)]));
    expect(screen.getByText(/full package is unavailable/)).toBeVisible();
    expect(checked()).toHaveLength(0);
    rerender(view(packageCatalog));
    expect(checked()).toHaveLength(3);
    fireEvent.click(screen.getByRole('checkbox', {name: /Condor Vest/}));
    rerender(view([...packageCatalog]));
    expect(checked()).toHaveLength(2);
    expect(screen.getByRole('checkbox', {name: /Condor Vest/})).not.toBeChecked();
    checked().forEach(input => fireEvent.click(input));
    rerender(view([...packageCatalog]));
    expect(checked()).toHaveLength(0);
    expect(runTransaction).not.toHaveBeenCalled();
});

test('mixed arrivals assign the package by entry ID, never another player with the same name', async () => {
    const { data } = fixture({catalog: packageCatalog});
    fireEvent.click(screen.getByRole('button', {name: 'Party or group'}));
    fireEvent.click(screen.getByRole('button', {name: 'Import mixed requests'}));
    expect(screen.getByText('Own vest')).toBeVisible();
    const include = screen.getByRole('checkbox', {name: 'Include renter 1'});
    fireEvent.click(include);
    expect(screen.getByRole('button', {name: /Create Rental/})).toBeDisabled();
    fireEvent.click(include);
    fireEvent.click(screen.getByRole('button', {name: 'Create Rental ($15.00)'}));
    await screen.findByText('Saved · pickup pending');
    const [member, guest] = data().group[0].participants;
    expect(member.groupEntryId).toBe('member-entry');
    expect(member.requestedItems).toHaveLength(3);
    expect(guest.groupEntryId).toBe('guest-entry');
    expect(guest.requestedItems).toEqual([]);
});

test('late arrivals use available party inventory and keep manual changes before assignment', async () => {
    const player = {...packagePlayer, requestedGear: 'Small mask'};
    const view = rentalOptions => <LatePartyGear form={{name:'Party'}} player={player} rentalForms={[]}
        rentalOptions={rentalOptions} onVerifyAdmission={async () => walkOn} />;
    const {rerender} = render(view([{...packageCatalog[0], stock: 6}, ...packageCatalog.slice(1)]));
    const checked = () => screen.getAllByRole('checkbox').filter(input => input.checked);
    expect(checked()).toHaveLength(0);
    rerender(view(packageCatalog));
    expect(screen.getByText(/Small mask/)).toBeVisible();
    expect(checked()).toHaveLength(3);
    fireEvent.click(screen.getByRole('checkbox', {name: 'Full Face Mask'}));
    rerender(view([...packageCatalog]));
    expect(checked()).toHaveLength(2);
    fireEvent.click(screen.getByRole('button', {name: 'Assign to Riley West'}));
    expect(await screen.findByRole('alert')).toHaveTextContent(/package request changed/i);
    expect(runTransaction).not.toHaveBeenCalled();
});

test('prefills the walk-on and preserves edits and stock when check-in reverification needs a retry', async () => {
    const verifyWalkOn = jest.fn().mockRejectedValueOnce(new Error('Check-in lookup is offline.')).mockResolvedValue(walkOn);
    const { data, open } = fixture({ walkOn, verifyWalkOn });
    expect(screen.getByLabelText('Rental Name', { exact: false })).toHaveValue('Riley West');
    expect(screen.getByLabelText('Number of Participants')).toHaveValue(1);
    expect(screen.getByRole('textbox', { name: 'Participant name' })).toHaveValue('Riley West');
    expect(screen.queryByRole('button', { name: 'Import reviewed members' })).toBeNull();
    fireEvent.change(screen.getByRole('textbox', { name: 'Participant name' }), { target: { value: '  Riley Weston  ' } });
    reserve();
    expect(await screen.findByText('Check-in lookup is offline.')).toBeVisible();
    expect(runTransaction).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: /Create Rental \(/ }));
    fireEvent.click(await screen.findByRole('button', { name: 'Finish rental' }));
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
    reserve(first);
    reserve(second);
    await first.findByText('Saved · pickup pending');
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
    reserve();
    expect(await screen.findByRole('button', { name: 'Finish rental' })).toBeVisible();
    const form = data().group[0];
    expect(form.checkInGroup).toEqual({ id: member.groupId, name: member.groupName, date: member.date, kind: 'party' });
    expect(form.playerCheckIn).toEqual({ playerId: member.playerId, date: member.date });
    expect(form.participants[0]).toMatchObject({ ref: member.playerId, groupId: member.groupId, groupEntryId: member.groupEntryId });
    const second = within(openDesk().container);
    reserve(second);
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
        pickParty();
        expect(screen.getByText('6 available')).toBeVisible();
        reserve();
        await screen.findByText('Failed to save the rental form. Please try again.');
        fireEvent.click(screen.getByRole('button', { name: /Create Rental/ }));
        await screen.findByText('Saved · pickup pending');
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
        reserve();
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
        pickParty();
        expect(screen.getByText(/Create its rental form on 2026-11-20/)).toBeVisible();
        expect(screen.getByRole('checkbox', { name: /Mask/ })).toBeDisabled();
    } finally { now.mockRestore(); }
});

test('a stale birthday group link cannot consume its reservation after a staff unlink', async () => {
    const clock = jest.spyOn(Date, 'now').mockReturnValue(Date.parse('2026-11-20T18:10:00Z'));
    requestStaffFieldTool.mockResolvedValue({ group: { id: 'group-21', date: '2026-11-20' } });
    try {
        const { data } = fixture({ birthdayHolds: { birthday: partyWindow } });
        pickParty();
        reserve();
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
    pickParty();
    window.confirm.mockReturnValueOnce(false);
    reserve();
    expect(window.confirm).toHaveBeenCalledWith(expect.stringContaining('Mask · reserve 2 (0 → 2 on this form)'));
    expect(runTransaction).not.toHaveBeenCalled();
    expect(data().options[0].stock).toBe(0);
    expect(screen.getByLabelText('Rental Name', {exact:false})).toHaveValue('Friday birthday');
    fireEvent.click(screen.getByRole('button', {name:/Create Rental/}));
    expect(await screen.findByText('Saved · pickup pending')).toBeVisible();
    expect(data().options[0].stock).toBe(2);
});

test('retrying a lost save with different quantities directs staff to the original rental', async () => {
    const { data } = fixture({ loseFirstReceipt:true });
    pickParty();
    reserve();
    await screen.findByText('Failed to save the rental form. Please try again.');
    fireEvent.click(screen.getByRole('button', {name:'Add one Mask'}));
    fireEvent.click(screen.getByRole('button', {name:/Create Rental/}));
    expect(await screen.findByText(/earlier rental was already saved with different equipment/)).toBeVisible();
    expect(data().options[0].stock).toBe(2);
    expect(Object.keys(data().group)).toEqual(['0']);
});


test('one per player follows the roster and accidental quantity changes can be undone', () => {
    fixture();
    fireEvent.click(screen.getByRole('button', { name: 'Type a name' }));
    fireEvent.click(screen.getByRole('checkbox', { name: /Mask/ }));
    for (const name of ['Ash', 'Owen']) {
        fireEvent.change(screen.getByLabelText('Renter name'), { target: { value: name } });
        fireEvent.click(screen.getByRole('button', { name: 'Add renter' }));
    }
    expect(screen.getByRole('button', { name: 'Create Rental ($10.00)' })).toBeEnabled();
    fireEvent.click(screen.getByRole('button', { name: 'Remove one Mask' }));
    expect(screen.getByRole('button', { name: 'Create Rental ($5.00)' })).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: 'Reset to one each' }));
    expect(screen.getByRole('button', { name: 'Create Rental ($10.00)' })).toBeEnabled();
    fireEvent.click(screen.getByRole('button', { name: 'Remove Ash' }));
    expect(screen.getByLabelText('Rental Name')).toHaveValue('Owen');
    expect(screen.getByRole('button', { name: 'Create Rental ($5.00)' })).toBeEnabled();
    expect(runTransaction).not.toHaveBeenCalled();
});


test('a new terminal reference clears hold confirmation and card numbers cannot be saved', async () => {
    const { data } = fixture();
    pickParty();
    fireEvent.click(screen.getByRole('checkbox',{name:/Mask/}));
    const receipt = screen.getByLabelText('Receipt / transaction number');
    const hold = screen.getByRole('checkbox',{name:/verified the deposit hold/});
    const save = screen.getByRole('button',{name:/Create Rental/i});
    expect(hold).toBeDisabled();
    fireEvent.change(receipt, { target:{value:'A-135'} });
    fireEvent.click(hold);
    expect(hold).toBeChecked();
    fireEvent.change(receipt, { target:{value:'4242 4242 4242 4242'} });
    expect(hold).not.toBeChecked();
    expect(save).toBeDisabled();
    expect(runTransaction).not.toHaveBeenCalled();
    fireEvent.change(receipt, { target:{value:'B-135'} });
    fireEvent.click(save);
    await screen.findByText('Saved · pickup pending');
    expect(data().group[0]).toMatchObject({transaction:'B-135',complete:false});
    expect(data().group[0]).not.toHaveProperty('cc');
    expect(data().group[0]).not.toHaveProperty('depositHold');
});

test('the kiosk does not offer staff hold confirmation or card inputs', () => {
    fixture({canImportGroup:false});
    fireEvent.click(screen.getByRole('checkbox',{name:/Mask/}));
    expect(screen.queryByRole('checkbox',{name:/deposit hold/i})).toBeNull();
    expect(screen.queryByLabelText('Receipt / transaction number')).toBeNull();
    expect(screen.queryByLabelText(/Card Number|CVC/)).toBeNull();
});

test('hosted entry starts after saving and only for the exact live rental until activation', async () => {
    hostedRentalsEnabled.mockReturnValue(true);
    const { data, refresh } = fixture();
    pickParty();
    fireEvent.click(screen.getByRole('checkbox',{name:/Mask/}));
    expect(screen.queryByRole('checkbox',{name:/deposit hold/i})).toBeNull();
    fireEvent.change(screen.getByLabelText('Receipt / transaction number'), {target:{value:'R-42'}});
    expect(screen.queryByText(/Card entry for/)).toBeNull();
    reserve();
    await screen.findByText('Saved · pickup pending');
    const row = {...data().group[0], key:'0'};
    expect(row).toMatchObject({hostedCardVersion:1, transaction:'R-42', complete:false});
    expect(row).not.toHaveProperty('depositHoldVersion');
    expect(row).not.toHaveProperty('depositHold');
    expect(row).not.toHaveProperty('cc');
    for (const changed of [{key:1}, {createRequestId:'reused'}, {returned:true}]) {
        refresh({...row, ...changed});
        expect(screen.queryByText(/Card entry for/)).toBeNull();
        expect(screen.queryByRole('button',{name:/Open pickup|Finish rental/})).toBeNull();
        expect(screen.queryByRole('link',{name:'Go to Player Check-In'})).toBeNull();
    }
    refresh(row);
    expect(screen.getByText('Card entry for R-42')).toBeVisible();
    const verified = {...row, verifiedCard:{
        provider:'square', consentVersion:'rental-v1', live:true, createRequestId:row.createRequestId, reference:row.transaction,
        confirmedBy:'staff', confirmedAt:Date.now(), proofId:'a'.repeat(43), brand:'VISA', last4:'1234',
    }};
    refresh(verified);
    expect(screen.queryByText(/Card entry for/)).toBeNull();
    expect(screen.getByText('Saved · pickup pending')).toBeVisible();
    const pickup = jest.fn();
    const now = Date.now();
    const waiverProof = {status:'signed',ref:'signed-waiver',signedAt:now - 1000,expiresAt:now + 86400000};
    const mask = {id:'mask-1',value:'mask'};
    refresh({...verified,complete:true,participants:[
        {...row.participants[0],waiverProof,rentals:[mask]},
        {...row.participants[1],name:'Lee',rentals:[{...mask,id:'mask-2'}]}
    ]}, pickup);
    expect(screen.getByRole('heading',{name:'Pickup open for verified renters'})).toBeVisible();
    expect(screen.getByText(/Lee still needs a verified waiver. Their gear stays reserved on this rental/)).toBeVisible();
    expect(screen.getByRole('link',{name:'Go to Player Check-In'})).toHaveClass('btn-primary');
    expect(screen.getByRole('button',{name:'Open pickup'})).toHaveClass('btn-outline-secondary');
    fireEvent.click(screen.getByRole('button',{name:'Open pickup'}));
    expect(pickup).toHaveBeenCalledWith(0,row.createRequestId);
    for (const closed of [{...verified,cardCleanupRequested:true}, {...row,cardCleanupStatus:'removed'}]) {
        refresh({...closed,complete:true}, pickup);
        expect(screen.getByText('Gear returned')).toBeVisible();
        expect(screen.queryByText(/Card entry for/)).toBeNull();
        expect(screen.queryByRole('button',{name:/Open pickup|Open rental|Finish rental/})).toBeNull();
        expect(screen.queryByRole('link',{name:'Go to Player Check-In'})).toBeNull();
    }
    expect(runTransaction).toHaveBeenCalledTimes(1);
});

test('hosted reservations without a receipt open the saved form instead of card entry', async () => {
    hostedRentalsEnabled.mockReturnValue(true);
    const { data, open, refresh } = fixture();
    pickParty();
    reserve();
    await screen.findByText('Saved · pickup pending');
    refresh({...data().group[0],key:'0'});
    expect(screen.queryByText(/Card entry for/)).toBeNull();
    fireEvent.click(screen.getByRole('button',{name:'Finish rental'}));
    expect(open).toHaveBeenCalledWith(0, 'group-21');
    expect(runTransaction).toHaveBeenCalledTimes(1);
});

test('a kiosk saves a hosted rental as pending and cannot access staff card entry', async () => {
    hostedRentalsEnabled.mockReturnValue(true);
    const { data, refresh } = fixture({canImportGroup:false});
    fireEvent.change(screen.getByLabelText('Renter name'), {target:{value:'Sam'}});
    fireEvent.click(screen.getByRole('button',{name:'Add renter'}));
    reserve();
    await screen.findByText('Saved · pickup pending');
    expect(data().group[0]).toMatchObject({complete:false,hostedCardVersion:1});
    refresh({...data().group[0], key:'0', transaction:'added-by-staff'});
    expect(screen.queryByText(/Card entry for/)).toBeNull();
    expect(screen.getByText('See a staff member to finish pickup.')).toBeVisible();
    expect(screen.queryByRole('link', {name:'Go to Player Check-In'})).toBeNull();
});

test('hosted assignments reuse empty protected slots without overwriting open bookings', () => {
    const groups = Array.from({length:100},()=>({}));
    expect(nextHostedSlot(groups)).toBeNull();
    delete groups[37];
    expect(nextHostedSlot(groups)).toBe(37);
});
