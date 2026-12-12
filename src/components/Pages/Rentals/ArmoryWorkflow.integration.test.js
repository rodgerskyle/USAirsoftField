import React from 'react';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { get, onValue, runTransaction, update } from 'firebase/database';
import { requestStaffFieldTool } from '../../constants/fieldStaffApi';
import CreateRentalForm from './CreateRentalForm';
import ReturnForm from './ReturnForm';
import RentalPickupQueue from './RentalPickupQueue';
import RentalActivationMonitor from './RentalActivationMonitor';
import RentalIntakeEditor from './RentalIntakeEditor';
import { approveGearRequest, rentalFieldDay } from './utils/rentalActivation';
import { assignLatePartyRental } from './utils/latePartyRental';
import { MemoryRouter } from 'react-router-dom';
import { changeEquipment, gearRows, issueRentalGear } from './utils/rentalGear';
import { armoryQueue } from './utils/armoryQueue';

jest.mock('../../Firebase', () => ({ withFirebase: component => component }));
jest.mock('../../constants/fieldStaffApi');
jest.mock('firebase/database', () => ({ serverTimestamp: () => Date.now(),runTransaction:jest.fn(), get:jest.fn(), onValue:jest.fn(), update:jest.fn(), child:(_ref,path) => path}));
jest.mock('../StaffCardScanner', () => ({StaffCardScanner:() => null}));
const member = {playerId:'member-example-37', date:rentalFieldDay(), displayName:'Morgan Archer'};
const catalog = {id:'mask',value:'mask',label:'Mask',cost:5,stock:0,max:8};

function rentalDesk() {
    let data = {group:{}, options:[catalog]}, revision = 0;
    const at = ref => ref === 'rentals' ? data : data.group[0];
    const snapshot = ref => ({val:() => at(ref), exists:() => Boolean(at(ref)),
        child:path => ({val:() => path.split('/').reduce((value,key) => value?.[key], at(ref))})});
    // Two concurrent staff initially see the same inventory. RTDB retries the
    // overwritten proposal against the latest committed state.
    runTransaction.mockImplementation(async (ref, update) => {
        expect(['rentals', 'rentals/group/0']).toContain(ref);
        const previousRevision = revision;
        let next = update(at(ref));
        await Promise.resolve();
        if (revision !== previousRevision) next = update(at(ref));
        if (next === undefined) return {committed:false,snapshot:snapshot(ref)};
        data = ref === 'rentals' ? next : {...data,group:{...data.group,0:next}};
        revision++;
        return {committed:true,snapshot:snapshot(ref)};
    });
    const firebase = {rentals:() => 'rentals', rentalGroup:key => 'rentals/group/' + key, auth:{currentUser:{uid:'staff-identifier'}}};
    return {firebase, read:() => data, form:() => ({...data.group[0],key:'0'})};
}

function confirmHold() {
    fireEvent.click(screen.getByRole('checkbox',{name:/verified the deposit hold/}));
}

async function createFromCheckIn(desk, waiver) {
    requestStaffFieldTool.mockImplementation(async (_firebase,_uid,path) => {
        if (path !== '/api/rental-waivers') throw Error('Unexpected lookup: ' + path);
        return {proofs:[waiver]};
    });
    const view = render(<CreateRentalForm firebase={desk.firebase} uid="staff-identifier" canImportGroup
        checkedInPlayer={member} verifyCheckedInPlayer={async () => member} rentalOptions={[catalog]} rentalForms={[]} />);
    fireEvent.click(screen.getByRole('checkbox',{name:/Mask/}));
    fireEvent.change(screen.getByLabelText('Receipt / transaction number'),{target:{value:'T-135'}});
    confirmHold();
    fireEvent.click(screen.getByRole('button',{name:/Create Rental \(/i}));
    await waitFor(() => expect(desk.read().group[0]).toBeDefined());
    view.unmount();
    return desk.form();
}

const confirmedWaiver = () => ({
    status:'signed', ref:'fixture-waiver-37', signedAt:Date.now()-86400000, expiresAt:Date.now()+364*86400000,
});

beforeEach(() => {
    jest.clearAllMocks();
    jest.spyOn(window, 'confirm').mockReturnValue(true);
});
afterEach(() => jest.restoreAllMocks());

test('a check-in rental becomes active before pickup, and two refs issue, swap and return one unit exactly once', async () => {
    const desk = rentalDesk();
    const form = await createFromCheckIn(desk, confirmedWaiver());
    expect(form.complete).toBe(true);
    expect(form.transaction).toBe('T-135');
    expect(form.depositHold).toEqual({reference:'T-135',confirmedBy:'staff-identifier',confirmedAt:expect.any(Number)});
    expect(form).not.toHaveProperty('cc');
    expect(desk.read().options[0].stock).toBe(1);
    const reserved = gearRows(form);
    expect(reserved).toHaveLength(1);
    const unit = reserved[0];
    expect(unit).toMatchObject({name:member.displayName,value:'mask',number:'',checked:false});
    const admission = {...member, checkedInAt:new Date().toISOString()};
    let receipt = null;
    const handoffs = [];
    const archiveSnapshot = path => ({val:() => path.split('/').reduce((row,key) => row?.[key],desk.read())});
    get.mockImplementation(async path => archiveSnapshot(path));
    const boardListeners = new Map();
    const clearedReturns = {};
    onValue.mockImplementation((path, listener) => {
        if (!path.startsWith('returnListClears/')) {
            listener(archiveSnapshot(path));
            return () => {};
        }
        if (!boardListeners.has(path)) boardListeners.set(path, new Set());
        boardListeners.get(path).add(listener);
        listener({ val: () => clearedReturns[path] || null });
        return () => boardListeners.get(path).delete(listener);
    });
    update.mockImplementation(async (root, paths) => {
        expect(root).toBe('returnListClears');
        for (const [dayAndId, flag] of Object.entries(paths)) {
            const [day, id] = dayAndId.split('/');
            const path = root + '/' + day;
            clearedReturns[path] = { ...clearedReturns[path], [id]: flag };
            for (const listener of boardListeners.get(path) || []) listener({ val: () => clearedReturns[path] });
        }
    });
    requestStaffFieldTool.mockImplementation(async (_firebase,_uid,path,options) => {
        if (path.startsWith('/api/rental-groups?pickup=today')) {
            return {date:member.date,players:receipt ? [] : [admission],admitted:[admission],issued:receipt ? [receipt] : []};
        }
        expect(path).toBe('/api/rental-pickups');
        expect(options.body).toEqual({action:'handOut',playerId:member.playerId,date:member.date,checkedInAt:admission.checkedInAt,
            formKey:'0',createRequestId:form.createRequestId});
        handoffs.push(options.body);
        receipt = {...admission,handedOutAt:new Date().toISOString(),formKey:'0',createRequestId:form.createRequestId};
        return receipt;
    });
    const queue = uid => <MemoryRouter future={{v7_startTransition:true,v7_relativeSplatPath:true}}><RentalPickupQueue firebase={desk.firebase} uid={uid} isAdmin
        rentalForms={[desk.form()]} /></MemoryRouter>;
    const first = render(queue('ref-one')), second = render(queue('ref-two'));
    const refOne = within(first.container), refTwo = within(second.container);
    const issueLabel = 'Confirm gear handed to ' + member.displayName;
    const input = /Mask number, item 1/;
    for (const [ref,number] of [[refOne,'A-017'],[refTwo,'B-028']]) {
        expect(await ref.findByRole('button',{name:issueLabel})).toBeDisabled();
        fireEvent.change(ref.getByLabelText(input),{target:{value:number}});
    }
    fireEvent.click(refOne.getByRole('button',{name:issueLabel}));
    fireEvent.click(refTwo.getByRole('button',{name:issueLabel}));
    await waitFor(() => expect(handoffs).toHaveLength(1));
    const issued = gearRows(desk.form())[0];
    expect(['A-017','B-028']).toContain(issued.number);
    expect(issued.id).toBe(unit.id);
    expect(desk.read().options[0].stock).toBe(1);
    second.unmount();
    first.rerender(queue('ref-one'));
    fireEvent.click(refOne.getByRole('button',{name:/Picked up/}));
    fireEvent.click(await refOne.findByRole('button',{name:'Swap or return gear'}));
    fireEvent.click(refOne.getByRole('button',{name:'Swap'}));
    fireEvent.change(refOne.getByLabelText('Replacement equipment number'),{target:{value:'C-039'}});
    expect(refOne.getByRole('button',{name:'Save swap'})).toBeDisabled();
    fireEvent.change(refOne.getByLabelText(/What is wrong with/),{target:{value:'Strap buckle broken'}});
    fireEvent.click(refOne.getByRole('button',{name:'Save swap'}));
    await waitFor(() => expect(gearRows(desk.form())[0].number).toBe('C-039'));
    const swapped = gearRows(desk.form())[0];
    expect(swapped).toMatchObject({number:'C-039',checked:false,id:unit.id});
    expect(issued.pickedUpAt).toEqual(expect.any(Number));
    expect(swapped.previousNumbers).toContainEqual(expect.objectContaining({
        number: issued.number, pickedUpAt: issued.pickedUpAt, returnedAt: swapped.pickedUpAt,
    }));
    expect(Object.values(desk.read().options[0].repairHolds)).toEqual([expect.objectContaining({number:issued.number})]);
    first.rerender(queue('ref-one'));
    const sameReview = desk.form();
    fireEvent.click(refOne.getByRole('button',{name:'Return'}));
    await act(async () => {
        fireEvent.click(refOne.getByRole('button',{name:'Confirm return'}));
        await expect(changeEquipment(desk.firebase,sameReview,[swapped],'return')).rejects.toThrow();
    });
    await waitFor(() => expect(gearRows(desk.form())[0].checked).toBe(true));
    expect(Object.values(desk.form().gearHistory).filter(event => event.action === 'return')).toHaveLength(1);
    expect(desk.read().options[0].stock).toBe(1);
    first.unmount();

    const returnsDesk = render(<ReturnForm firebase={desk.firebase} rentalForms={[desk.form()]} initialFormKey="0" />);
    fireEvent.click(screen.getByRole('button',{name:'Complete Form'}));
    await screen.findByLabelText('Email Address');
    fireEvent.click(screen.getByRole('button',{name:'Confirm rental close'}));
    await waitFor(() => expect(desk.read().group[0]).toBeUndefined());
    const archive = Object.values(desk.read().closedGear);
    expect(archive).toHaveLength(1);
    expect(archive[0]).not.toHaveProperty('cc');
    expect(archive[0].participants[0]).not.toHaveProperty('waiverProof');
    expect(Object.values(archive[0].gearHistory).map(event => event.action).sort()).toEqual(['issue','return','swap']);
    expect(desk.read().options[0].stock).toBe(1);
    returnsDesk.unmount();
    render(<MemoryRouter future={{v7_startTransition:true,v7_relativeSplatPath:true}}>
        <RentalPickupQueue firebase={desk.firebase} uid="ref-one" isAdmin rentalForms={[]} />
    </MemoryRouter>);
    fireEvent.click(await screen.findByRole('button',{name:/Returned 1/}));
    const completed = within(await screen.findByRole('article',{name:'Rental for ' + member.displayName}));
    expect(completed.getByText('#C-039')).toBeVisible();
    expect(completed.queryByRole('button',{name:'Swap or return gear'})).toBeNull();
    const archivedUnit = gearRows(archive[0])[0];
    expect(archivedUnit.pickedUpAt).toBe(swapped.pickedUpAt);
    expect(archivedUnit.returnedAt).toEqual(expect.any(Number));
    expect(archivedUnit.previousNumbers).toEqual(swapped.previousNumbers);

    const beforeClear = JSON.parse(JSON.stringify(desk.read().closedGear));
    fireEvent.click(await screen.findByRole('button',{name:/Clear returned list/i}));
    fireEvent.click(await screen.findByRole('button',{name:/Confirm clear/i}));
    await waitFor(() => expect(screen.queryByRole('article',{name:'Rental for '+member.displayName})).toBeNull());
    expect(desk.read().closedGear).toEqual(beforeClear);
    expect(desk.read().options[0].stock).toBe(1);
    fireEvent.click(await screen.findByRole('button',{name:/Show cleared returns/i}));
    expect(await screen.findByRole('article',{name:'Rental for '+member.displayName})).toBeVisible();
});

test.each(['missing','expired'])('%s waiver status holds pickup until the current signed waiver is attached', async status => {
    const desk = rentalDesk();
    const form = await createFromCheckIn(desk, {status});
    expect(form.complete).toBe(false);
    await expect(issueRentalGear(desk.firebase,form,'0',{'0':'M-013'})).rejects.toThrow();
    expect(gearRows(desk.form()).some(row => row.number)).toBe(false);
    expect(desk.read().options[0].stock).toBe(1);
    const proof = confirmedWaiver();
    requestStaffFieldTool.mockResolvedValue({proofs:[proof]});
    render(<RentalActivationMonitor forms={[desk.form()]} uid="staff-identifier" firebase={desk.firebase} />);
    await waitFor(() => expect(desk.form().complete).toBe(true),{timeout:3500});
    expect(desk.form().participants[0].waiverProof).toMatchObject(proof);
    expect(gearRows(desk.form())[0]).toMatchObject({number:'', checked:false});
    expect(desk.read().options[0].stock).toBe(1);
});

test('reopening a saved party clears ready renters and lets staff match and equip a gearless typed guest in their original slot', async () => {
    const desk = rentalDesk();
    const unit = { id: 'reserved-mask', value: 'mask', label: 'Mask' };
    desk.read().options[0] = { ...catalog, stock: 1 };
    const first = { name: 'Amy Clark', isDigital: true, waiverRef: 'amy-waiver', requestedItems: [{ value: 'mask', quantity: 1 }] };
    const typed = { name: 'Lee Smith', renterKey: 'typed-guest' };
    desk.read().group[0] = {
        name: 'Saved party', size: 2, complete: false, armoryVersion: 1, createRequestId: 'saved-party',
        transaction: 'T-77', depositHold: { reference: 'T-77', confirmedBy: 'staff-identifier', confirmedAt: Date.now() },
        playDate: rentalFieldDay(), participants: { 3: approveGearRequest(first), 8: typed }, available: [unit],
    };
    const lateWaiver = { displayName: typed.name, isDigital: true, waiverRef: 'lee-waiver' };
    requestStaffFieldTool.mockImplementation(async (_firebase, _uid, path, { body }) => {
        expect(path).toBe('/api/rental-waivers');
        if (body.name) return { matches: [{ name: typed.name, ref: lateWaiver.waiverRef, signedAt: Date.now() - 1000 }] };
        return { proofs: body.renters.map(row => ({ ...confirmedWaiver(), ref: row.ref })) };
    });
    const monitor = render(<RentalActivationMonitor firebase={desk.firebase} uid="staff-identifier" forms={[desk.form()]} />);
    await waitFor(() => expect(desk.form().complete).toBe(true), { timeout: 3500 });
    monitor.unmount();
    const cleared = desk.form().participants[3];
    expect(cleared.waiverProof.ref).toBe(first.waiverRef);
    expect(desk.form().participants[8]).toEqual(typed);
    const assign = () => assignLatePartyRental({ firebase: desk.firebase, uid: 'staff-identifier', form: desk.form(),
        player: lateWaiver, selections: [{ value: 'mask', quantity: 1 }] });
    await expect(assign()).rejects.toThrow('Match a signed waiver for Lee Smith');

    const editor = render(<RentalIntakeEditor form={desk.form()} firebase={desk.firebase} uid="staff-identifier" />);
    fireEvent.click(screen.getByText('Match a signed waiver for Lee Smith'));
    fireEvent.click(screen.getByRole('button', { name: 'Find a signed waiver' }));
    fireEvent.click(await screen.findByRole('button', { name: /Lee Smith/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Save rental details' }));
    await waitFor(() => expect(desk.form().participants[8].waiverRef).toBe(lateWaiver.waiverRef));
    editor.unmount();
    await assign();
    expect(Object.keys(desk.form().participants)).toEqual(['3', '8']);
    expect(desk.form().participants[3]).toEqual(cleared);
    expect(desk.form().participants[8]).toMatchObject({ ...typed, waiverProof: { ref: lateWaiver.waiverRef } });
    expect(gearRows(desk.form()).map(row => row.name)).toEqual([first.name, typed.name]);
    expect(desk.read().options[0].stock).toBe(2);
});

test('two renters selected from existing waivers keep their own planned equipment at pickup', async () => {
    const desk = rentalDesk();
    const renters = [
        {name:'Avery Bell',ref:'waiver-avery',number:'MASK-101'},
        {name:'Jordan Bell',ref:'waiver-jordan',number:'MASK-102'},
    ];
    requestStaffFieldTool.mockImplementation(async (_firebase,_uid,path,{body}) => {
        expect(path).toBe('/api/rental-waivers');
        if (body.name) {
            return {matches:renters.filter(person => person.name === body.name).map(person => ({...person,signedAt:Date.now()-3600000}))};
        }
        expect(body.renters).toEqual(renters.map(({ref}) => ({kind:'waiver',ref})));
        return {proofs:renters.map(({ref}) => ({...confirmedWaiver(),ref}))};
    });
    const openPickup = jest.fn();
    render(<CreateRentalForm firebase={desk.firebase} uid="staff-identifier" canImportGroup returnToCheckIn="/admin/field/check-in"
        onOpenPickup={openPickup} rentalOptions={[catalog]} rentalForms={[]} />);
    for (const {name} of renters) {
        fireEvent.change(screen.getByLabelText('Participant name or waiver reference'),{target:{value:name}});
        fireEvent.click(screen.getByRole('button',{name:'Find a signed waiver'}));
        fireEvent.click(await screen.findByRole('button',{name:new RegExp(name)}));
    }
    expect(screen.getByLabelText('Rental Name')).toHaveValue(renters[0].name);
    fireEvent.click(screen.getByRole('checkbox',{name:/Mask/}));
    expect(screen.getByText('1 each · 2 renters')).toBeVisible();
    fireEvent.change(screen.getByLabelText('Receipt / transaction number'),{target:{value:'GROUP-12'}});
    confirmHold();
    fireEvent.click(screen.getByRole('button',{name:/Create Rental \(/i}));
    await waitFor(() => expect(desk.form().complete).toBe(true));
    const form = desk.form(), rows = gearRows(form);
    const checkIn = await screen.findByRole('link',{name:'Go to Player Check-In'});
    expect(checkIn).toHaveAttribute('href','/admin/field/check-in');
    expect(checkIn).toHaveClass('btn-primary');
    expect(openPickup).not.toHaveBeenCalled();
    expect(screen.getByRole('button',{name:'Open pickup'})).toHaveClass('btn-outline-secondary');
    fireEvent.click(await screen.findByRole('button',{name:'Open pickup'}));
    expect(openPickup).toHaveBeenCalledWith(Number(form.key),form.createRequestId);
    expect(rows.map(row => row.name)).toEqual(renters.map(person => person.name));
    expect(new Set(rows.map(row => row.id)).size).toBe(2);
    await Promise.all(rows.map((row,index) => issueRentalGear(desk.firebase,form,row.personKey,{[row.unitKey]:renters[index].number})));
    expect(gearRows(desk.form()).map(row => [row.name,row.number])).toEqual(renters.map(person => [person.name,person.number]));
    expect(desk.read().options[0].stock).toBe(2);
});

test('a waiver expiring after activation can be renewed before handing over the original reservation', async () => {
    const desk = rentalDesk();
    const initialProof = {...confirmedWaiver(), expiresAt:Date.now()+60000};
    const active = await createFromCheckIn(desk,initialProof);
    expect(active.complete).toBe(true);
    const before = gearRows(active)[0];
    const clock = jest.spyOn(Date,'now').mockReturnValue(initialProof.expiresAt+1000);
    try {
        await expect(issueRentalGear(desk.firebase,active,before.personKey,{[before.unitKey]:'M-03'})).rejects.toThrow();
        const renewal = {...confirmedWaiver(),ref:'waiver-renewal-37'};
        requestStaffFieldTool.mockResolvedValue({proofs:[renewal]});
        render(<RentalActivationMonitor forms={[desk.form()]} uid="staff-identifier" firebase={desk.firebase} />);
        await waitFor(() => expect(desk.form().participants[0].waiverProof.ref).toBe(renewal.ref),{timeout:3500});
        const after = gearRows(desk.form())[0];
        expect(after.id).toBe(before.id);
        await issueRentalGear(desk.firebase,desk.form(),after.personKey,{[after.unitKey]:'M-03'});
        expect(gearRows(desk.form())[0].number).toBe('M-03');
        expect(desk.read().options[0].stock).toBe(1);
    } finally { clock.mockRestore(); }
});

test('a party can pick up and return gear while a late guest waits for their waiver on the same form', async () => {
    const desk = rentalDesk();
    const entries = [
        { id: '00000000-0000-4000-8000-000000000001', displayName: 'Avery Cole' },
        { id: '00000000-0000-4000-8000-000000000002', displayName: 'Jordan Lee' },
    ];
    const group = {
        id: '00000000-0000-4000-8000-000000000000', kind: 'party', name: 'Birthday party', date: rentalFieldDay(),
        entries: entries.map(entry => ({ ...entry, rentalIntent: 'requested' })),
    };
    const admissions = entries.map((entry, index) => ({
        groupId: group.id, groupEntryId: entry.id, displayName: entry.displayName,
        playerId: 'member-fixture-' + index, date: group.date, checkedInAt: new Date().toISOString(),
    }));
    const proofs = [confirmedWaiver(), { status: 'missing' }];
    const verifiedEntries = [];
    requestStaffFieldTool.mockImplementation(async (_firebase, _uid, path, { body }) => {
        if (path === '/api/rental-groups?id=' + group.id) return { group };
        expect(path).toBe('/api/rental-waivers');
        verifiedEntries.push(body.renters.map(row => row.entryId));
        return { proofs: body.renters.map(row => proofs[entries.findIndex(entry => entry.id === row.entryId)]) };
    });
    const create = render(<CreateRentalForm firebase={desk.firebase} uid="staff-identifier" canImportGroup
        initialGroupId={group.id} rentalOptions={[catalog]} rentalForms={[]} />);
    expect(await screen.findByLabelText('Renter 2 name')).toHaveValue(entries[1].displayName);
    fireEvent.click(screen.getByRole('checkbox', { name: /Mask/ }));
    fireEvent.change(screen.getByLabelText('Receipt / transaction number'), { target: { value: 'PARTY-12' } });
    confirmHold();
    fireEvent.click(screen.getByRole('button', { name: /Create Rental \(/i }));
    await waitFor(() => expect(desk.read().group[0]).toBeDefined());
    create.unmount();

    const original = desk.form();
    const [first, late] = gearRows(original);
    expect(original.complete).toBe(true);
    expect(verifiedEntries).toEqual([entries.map(entry => entry.id)]);
    expect([first.name, late.name]).toEqual(entries.map(entry => entry.displayName));
    expect(desk.read().options[0].stock).toBe(2);
    const pickup = players => armoryQueue([desk.form()], { date: group.date, players }).cards;
    expect(pickup([admissions[0]]).find(card => card.name === first.name).stage).toBe('waiting');
    await expect(issueRentalGear(desk.firebase, original, late.personKey, { [late.unitKey]: 'M-22' }))
        .rejects.toThrow(/waiver/i);
    await issueRentalGear(desk.firebase, original, first.personKey, { [first.unitKey]: 'M-11' }, 'first-pickup', admissions[0]);
    await changeEquipment(desk.firebase, desk.form(), [gearRows(desk.form())[0]], 'return');
    const returnedGuest = desk.form().participants[first.personKey];
    expect(gearRows(desk.form())[0]).toMatchObject({ number: 'M-11', checked: true });
    expect(desk.read().options[0].stock).toBe(1);

    proofs[1] = { ...confirmedWaiver(), ref: 'late-guest-waiver' };
    render(<RentalActivationMonitor forms={[desk.form()]} uid="staff-identifier" firebase={desk.firebase} />);
    await waitFor(() => expect(desk.form().participants[late.personKey].waiverProof).toMatchObject(proofs[1]), { timeout: 3500 });
    expect(verifiedEntries.slice(1)).toEqual([[entries[1].id]]);
    expect(pickup([]).find(card => card.name === late.name).stage).toBe('arrival');
    expect(pickup([admissions[1]]).find(card => card.name === late.name).stage).toBe('waiting');
    await issueRentalGear(desk.firebase, desk.form(), late.personKey, { [late.unitKey]: 'M-22' }, 'late-pickup', admissions[1]);
    expect(desk.form().createRequestId).toBe(original.createRequestId);
    expect(desk.form().participants[first.personKey]).toEqual(returnedGuest);
    expect(gearRows(desk.form()).map(row => [row.id, row.number])).toEqual([[first.id, 'M-11'], [late.id, 'M-22']]);
    expect(desk.read().options[0].stock).toBe(1);
});
