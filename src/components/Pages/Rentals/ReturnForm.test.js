import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { runTransaction } from 'firebase/database';
import ReturnForm from './ReturnForm';

jest.mock('../../Firebase', () => ({withFirebase: Component => Component}));
jest.mock('firebase/database', () => ({runTransaction: jest.fn()}));

const option = {id: 'equipment-1', value: 'mask', label: 'Mask', max: 10};
const held = number => ({value: 'mask', id: 'unit-' + number, label: 'Mask'});
const active = {
    name: 'Birthday group', createRequestId: 'attendance-a', size: 2, complete: true,
    available: [held(1)], transaction: 'RCPT-A', cc: {number: '4242 4242 4242 4242'},
    participants: [{name: 'Sam', groupEntryId: 'sam', rentals: [{...held(2), number: 'R2', checked: true}]}],
};
const other = {name: 'Other group', size: 2, complete: false, available: [held('B'), held('C')]};

function setup({preview = active, saved = preview, stock = 4, emailFails = false, birthdayHolds} = {}) {
    let data = {group: {0: saved, 3: other}, options: {4: {...option, stock}, 9: {value: 'vest', stock: 4}}, untouched: 'kept', ...(birthdayHolds && {birthdayHolds})};
    const sendReceipt = jest.fn(async () => {
        expect(data.group[0]).toBeUndefined();
        if (emailFails) throw new Error('Mail offline');
    });
    const form = {...preview, key:'0'};
    runTransaction.mockImplementation(async (path, fn, options) => {
        expect(path).toBe('rentals');
        expect(options.applyLocally).toBe(false);
        expect(fn(null)).toBeUndefined();
        const next = fn(data);
        if (next === undefined) return {committed: false};
        data = next;
        return {committed:true};
    });
    render(<ReturnForm firebase={{rentals: () => 'rentals', sendReceipt: () => sendReceipt}}
        rentalForms={[form]} rentalOptions={data.options} />);
    return {data: () => data, sendReceipt};
}
async function returnForm(email) {
    fireEvent.click(screen.getByRole('button', {name: /Return rental for /}));
    fireEvent.click(screen.getByRole('button', {name: 'Complete Form'}));
    const field = await screen.findByLabelText('Email Address');
    if (email) fireEvent.change(field, {target: {value: email}});
    const release = screen.queryByRole('checkbox', {name:/Release unissued reservations/});
    if (release) {
        expect(screen.getByRole('button', {name:'Confirm rental close'})).toBeDisabled();
        fireEvent.click(release);
    }
    const condition = screen.queryByRole('checkbox', {name:/All gear is accounted for/});
    if (condition) {
        expect(screen.getByRole('button', {name:'Confirm rental close'})).toBeDisabled();
        fireEvent.click(condition);
    }
    fireEvent.click(screen.getByRole('button', {name:'Confirm rental close'}));
}
beforeEach(() => runTransaction.mockReset());
afterEach(() => jest.restoreAllMocks());

test('return uses the current reservation, preserves other groups and stock, and sends the receipt only after committing', async () => {
    const saved = {...active, available:[held(1), held(3)]};
    const {data, sendReceipt} = setup({preview:saved, saved, stock: 6});
    await returnForm('fixture@example.com');
    expect(await screen.findByText('Rental return completed. Receipt sent.')).toBeVisible();
    expect(data().options[4].stock).toBe(3);
    expect(data().group).toEqual({3:other});
    expect(data().options[9].stock).toBe(4);
    expect(data().untouched).toBe('kept');
    expect(sendReceipt).toHaveBeenCalledWith({name: active.name, receipt: 'RCPT-A', last4:'4242',email:'fixture@example.com'});

    // Stale desk still displays the removed row. A retry cannot release it twice.
    await returnForm();
    expect(await screen.findByText(/already closed/)).toBeVisible();
    expect(data().options[4].stock).toBe(3);
    expect(sendReceipt).toHaveBeenCalledTimes(1);
});

test('a stale reused key protects the new rental and sends no receipt', async () => {
    const replacement = {...active, createRequestId:'replacement'};
    const {data, sendReceipt} = setup({saved:replacement});
    await returnForm('fixture@example.com');
    expect(await screen.findByText(/already closed/)).toBeVisible();
    expect(data().options[4].stock).toBe(4);
    expect(data().group[0]).toEqual(replacement);
    expect(sendReceipt).not.toHaveBeenCalled();
});

test('rechecks outstanding numbered gear against the transaction before closing', async () => {
    const saved = {...active, participants:[{name:'Sam', rentals:[{...held(2), number:'R2', checked:false}]}]};
    const {data} = setup({saved});
    await returnForm();
    expect(await screen.findByText('Check all rental numbers before completing the return.')).toBeVisible();
    expect(data().group[0]).toEqual(saved);
    expect(data().options[4].stock).toBe(4);
});

test('discard releases a legacy aggregated reservation without consuming other open holds', async () => {
    const confirm = jest.spyOn(window, 'confirm').mockReturnValueOnce(false).mockReturnValueOnce(true);
    const preview = {name:'Legacy group', size:3, complete:false, available:[{...option, amount:'3'}]};
    const {data, sendReceipt} = setup({preview, stock:4});
    const button = screen.getByRole('button', {name: /Discard rental reservation/});
    fireEvent.click(button);
    expect(runTransaction).not.toHaveBeenCalled();
    fireEvent.click(button);
    expect(await screen.findByText('Rental form discarded.')).toBeVisible();
    expect(data().group).toEqual({3:other});
    expect(data().options[4].stock).toBe(2);
    expect(confirm).toHaveBeenCalledTimes(2);
    expect(confirm).toHaveBeenCalledWith(expect.stringMatching(/Discard Legacy group[\s\S]*3 × Mask/));
    expect(sendReceipt).not.toHaveBeenCalled();
});

test('discarding an empty damaged form preserves the full inventory', async () => {
    jest.spyOn(window, 'confirm').mockReturnValue(true);
    const {data} = setup({preview:{}});
    fireEvent.click(screen.getByRole('button', {name:'Discard damaged rental form'}));
    expect(await screen.findByText('Rental form discarded.')).toBeVisible();
    expect(data().group).toEqual({3:other});
    expect(data().options[4].stock).toBe(4);
});

test('receipt failure reports the saved return without another inventory write', async () => {
    const {data, sendReceipt} = setup({emailFails:true});
    await returnForm('fixture@example.com');
    expect(await screen.findByText('Rental return completed. Receipt delivery could not be confirmed.')).toBeVisible();
    expect(sendReceipt).toHaveBeenCalledTimes(1);
    expect(runTransaction).toHaveBeenCalledTimes(1);
    expect(data().group).toEqual({3:other});
});


test('keeps the form and all stock when unissued reservations change after staff review', async () => {
    const saved = {...active, available:[held(1), held(3)]};
    const {data,sendReceipt} = setup({saved, stock:6});
    await returnForm('fixture@example.com');
    expect(await screen.findByText(/unissued reservations changed/)).toBeVisible();
    expect(data().group[0]).toEqual(saved);
    expect(data().options[4].stock).toBe(6);
    expect(data().closedGear).toBeUndefined();
    expect(sendReceipt).not.toHaveBeenCalled();
});

test('closes a mixed rental once, preserves a dated equipment receipt and excludes waiver and card data', async () => {
    const at = Date.parse('2026-11-20T09:01:00Z');
    const returned = Date.parse('2026-11-22T09:10:00Z');
    const paidVisit = {playerId:'member-one', date:'2026-11-20', checkedInAt:'2026-11-20T09:00:00.000Z'};
    const history = {broken:{action:'swap',needsRepair:true,reason:'Broken buckle',at,items:[{name:'Sam',value:'mask',label:'Mask',from:'Q1',to:'Q2'}]}};
    const preview = {...active, armoryVersion:1, birthdayHoldId:'birthday-124', birthdayHoldInstance:'h1',birthdayClaims:[{value:'mask',quantity:1,secret:'omit'}],gearHistory:{broken:{...history.broken,signature:'private-waiver'}},
        checkInGroup:{id:'group',date:'2026-11-20',private:'omit'}, walkOnCheckIn:paidVisit, available:[],
        participants:{p:{name:'Sam',ref:'member-one',isMember:true,date:'2024-09-16T17:45:00Z',armoryIssuedAt:at,armoryAdmission:{...paidVisit,secret:'omit'},
            waiverProof:{ref:'private-waiver'}, contact:'private phone', groupId:'group',groupEntryId:'entry',
            rentals:{one:{...held(2),number:'Q2',checked:true,stockReleased:true,issuedAt:at,returnedAt:returned},
                two:{...held(3),number:'Q3',checked:false}}},paper:{name:'Guest',date:'2023-05-17',isDigital:true,ref:'private-waiver'}}};
    const {data}=setup({preview,stock:3});
    await returnForm();
    expect(await screen.findByText('Rental return completed.')).toBeVisible();
    expect(data().options[4].stock).toBe(2);
    const receipt=data().closedGear[preview.createRequestId];
    expect(receipt).toMatchObject({formKey:'0',createRequestId:preview.createRequestId,armoryVersion:1,birthdayHoldId:'birthday-124',birthdayHoldInstance:'h1',birthdayClaims:[{value:'mask',quantity:1}],
        checkInGroup:{id:'group',date:'2026-11-20'},walkOnCheckIn:{playerId:'member-one',date:'2026-11-20'},
        gearHistory:history,participants:{p:{name:'Sam',ref:'member-one',armoryAdmission:paidVisit,armoryIssuedAt:at,
            rentals:{one:{number:'Q2',issuedAt:at,returnedAt:returned},two:{number:'Q3',checked:false}}}}});
    expect(JSON.stringify(receipt)).not.toMatch(/RCPT-A|4242|private|omit|waiverProof/);
    expect(data().closedGearByDay).toEqual({'2026-11-20':{[preview.createRequestId]:'0'},'2026-11-22':{[preview.createRequestId]:'0'}});
});

test('a damaged legacy form with issued equipment opens for return and cannot be discarded', () => {
    setup({preview:{name:'Historical visit',participants:[{name:'Sam',rentals:[{value:'mask',number:'7'}]}]}});
    expect(screen.queryByRole('button',{name:/discard/i})).toBeNull();
    fireEvent.click(screen.getByRole('button',{name:'Return rental for Historical visit'}));
    expect(screen.getByText('1 picked up · 0 awaiting pickup · 0 returned')).toBeVisible();
    fireEvent.click(screen.getByRole('button',{name:'Complete Form'}));
    expect(screen.getByText('Return the equipment still with players before closing this form.')).toBeVisible();
});


test('indexes actual legacy returns by Pacific return day without dating historical checkmarks', async () => {
    const preview={name:'Old rental', complete:true, transaction:'receipt', size:2, participants:{a:{
        name:'Avery', rentals:[
            {value:'mask', number:'M12', checked:true, returnedAt:Date.parse('2025-04-16T01:00:00Z'), stockReleased:true},
            {value:'mask', number:'M13', checked:true},
        ],
    }}};
    const {data}=setup({preview,stock:3});
    await returnForm();
    expect(await screen.findByText('Rental return completed.')).toBeVisible();
    const [[id,record]]=Object.entries(data().closedGear);
    expect(record).toMatchObject({receiptId:id,formKey:'0'});
    expect(record.createRequestId).toBeUndefined();
    expect(data().closedGearByDay).toEqual({'2025-04-15':{[id]:'0'}});
});

test('discarding an unissued form puts its claim back into the same party reservation', async () => {
    jest.spyOn(window, 'confirm').mockReturnValue(true);
    const start = Date.now();
    const preview = { name: 'Birthday rental', size: 1, complete: false, createRequestId: 'form1',
        checkInGroup: { id: 'group' }, birthdayHoldId: 'party', birthdayHoldInstance: 'instance1',
        birthdayClaims: [{ value: 'mask', quantity: 1 }], available: [held(1)] };
    const hold = { bookingId: 'party', groupId: 'group', instance: 'instance1', start: new Date(start).toISOString(),
        end: new Date(start + 60000).toISOString(), items: [{ value: 'mask', quantity: 3, claimed: 2 }] };
    const {data} = setup({preview, stock: 3, birthdayHolds: { party: hold }});
    fireEvent.click(screen.getByRole('button', {name:/Discard rental reservation/}));
    expect(await screen.findByText('Rental form discarded.')).toBeVisible();
    expect(data().group[0]).toBeUndefined();
    expect(data().options[4].stock).toBe(2);
    expect(data().birthdayHolds.party.items[0].claimed).toBe(1);
});

test('a completed return releases physical stock without recreating the party hold', async () => {
    const unit = { ...held(1), number: 'M1', checked: true };
    const preview = { ...active, birthdayHoldId: 'party', birthdayHoldInstance: 'instance1',
        birthdayClaims: [{ value: 'mask', quantity: 1 }], available: [], participants: [{ name: 'Sam', rentals: [unit] }] };
    const hold = { bookingId: 'party', groupId: 'group', instance: 'instance1', items: [{ value: 'mask', quantity: 1, claimed: 1 }] };
    const {data} = setup({preview, stock: 3, birthdayHolds: {party: hold}});
    await returnForm();
    expect(await screen.findByText('Rental return completed.')).toBeVisible();
    expect(data().birthdayHolds.party).toEqual(hold);
    expect(data().options[4].stock).toBe(2);
});

test('closing a reviewed rental can be canceled without releasing any stock or sending a receipt', async () => {
    const {data, sendReceipt} = setup();
    fireEvent.click(screen.getByRole('button', {name: /Return rental for /}));
    fireEvent.click(screen.getByRole('button', {name: 'Complete Form'}));
    const release = await screen.findByRole('checkbox', {name:/Release unissued reservations.*1 × Mask/});
    expect(screen.getByText('Sam · Mask · #R2')).toBeVisible();
    fireEvent.click(release);
    fireEvent.click(screen.getByRole('button', {name:'Cancel'}));
    expect(runTransaction).not.toHaveBeenCalled();
    expect(data().options[4].stock).toBe(4);
    expect(sendReceipt).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', {name: 'Complete Form'}));
    expect(screen.getByRole('checkbox', {name:/Release unissued reservations/})).not.toBeChecked();
});

test('a returned serial that changed after review must be reviewed again before closing', async () => {
    const sam = active.participants[0];
    const saved = {...active, participants:[{...sam, rentals:[{...sam.rentals[0],number:'R9'}]}]};
    const {data, sendReceipt} = setup({saved});
    await returnForm('desk@example.com');
    expect(await screen.findByText(/returned equipment changed/)).toBeVisible();
    expect(data().group[0]).toEqual(saved);
    expect(sendReceipt).not.toHaveBeenCalled();
});

test('searching a player opens that player’s gear within a party and keeps the party open', () => {
    const form = {...active, participants: [
        {name:'Sam', rentals:[{...held(1), number:'11'}]},
        {name:'Tony', rentals:[{...held(2), number:'21'}]},
    ]};
    setup({preview:form});
    fireEvent.change(screen.getByLabelText('Find group, renter, or equipment number'), {target:{value:'Tony'}});
    fireEvent.click(screen.getByRole('button',{name:/Return rental for/}));
    expect(screen.getByText(/Mask #21/)).toBeVisible();
    expect(screen.queryByText(/Mask #11/)).toBeNull();
    expect(screen.getByRole('button', {name:'Complete Form'})).toBeDisabled();
    expect(runTransaction).not.toHaveBeenCalled();
});

test('closing a terminal-backed rental reminds staff to release the hold separately', async () => {
    const saved = {...active, depositHoldVersion:1, depositHold:{reference: 'RCPT-A', confirmedAt: Date.now(), confirmedBy:'desk'}};
    delete saved.cc;
    setup({preview:saved});
    await returnForm();
    expect(await screen.findByText(/release the hold on the payment terminal.*RCPT-A/)).toBeVisible();
});

test('a rental closure does not email card data or claim to remove a Square card', async () => {
    const saved = {...active, hostedCardVersion:1, verifiedCard:{provider:'square',proofId:'a'.repeat(43),last4:'1234'}};
    delete saved.cc;
    const {sendReceipt,data} = setup({preview:saved});
    await returnForm('fixture@example.com');
    expect(await screen.findByText(/Automatic rental card removal in Square is pending/)).toBeVisible();
    expect(data().closedGear['attendance-a'].cardCleanupProofId).toBe('a'.repeat(43));
    expect(JSON.stringify(data())).not.toContain('last4');
    expect(sendReceipt).toHaveBeenCalledWith({name:active.name,receipt:'RCPT-A',email:'fixture@example.com',last4:null});
});

test('closing displays the actual server cleanup result when it changes during review', async () => {
    const preview = {...active, hostedCardVersion:1, cardCleanupRequested:true};
    const {data} = setup({preview,saved:{...preview,cardCleanupStatus:'removed'}});
    await returnForm();
    expect(await screen.findByText(/disabled in Square.*Masked details cleared/)).toBeVisible();
    expect(data().group[0]).toBeUndefined();
});

test('an issue opened by another desk blocks closure and deletion of the card proof',async()=>{
    const preview={...active,hostedCardVersion:1,verifiedCard:{provider:'square',proofId:'a'.repeat(43)}};
    const {data}=setup({preview,saved:{...preview,rentalIssue:{status:'open',kind:'damage'}}});
    await returnForm();
    expect(await screen.findByText(/Resolve the missing or damaged/)).toBeVisible();
    expect(data().group[0].verifiedCard).toEqual(preview.verifiedCard);
    expect(data().closedGear).toBeUndefined();
});

test('discarding an unissued hosted booking requires explicit review and archives its cleanup proof',async()=>{
    const preview={name:'Party',size:1,createRequestId:'pending',hostedCardVersion:1,complete:false,
        verifiedCard:{provider:'square',proofId:'b'.repeat(43),last4:'1212'}};
    const {data}=setup({preview});
    const confirm=jest.spyOn(window,'confirm').mockReturnValue(true);
    fireEvent.click(screen.getByRole('button',{name:/Discard rental reservation/}));
    expect(await screen.findByText(/Rental form discarded.*pending/)).toBeVisible();
    expect(confirm.mock.calls[0][0]).toMatch(/no missing or damaged gear[\s\S]+disabled in Square/);
    expect(data().closedGear.pending).toMatchObject({wasDiscarded:true,createRequestId:'pending',
        receiptId:'pending',formKey:'0',cardCleanupProofId:'b'.repeat(43)});
    expect(JSON.stringify(data())).not.toContain('last4');
});

test('an open review stays visible and blocks discard and closing even with no gear out', () => {
    const preview={...active,hostedCardVersion:1,complete:false,rentalIssue:{status:'open',kind:'damage'}};
    setup({preview});
    expect(screen.getByText(/Missing or damaged gear review/)).toBeVisible();
    expect(screen.queryByRole('button',{name:/Discard/})).toBeNull();
    fireEvent.click(screen.getByRole('button',{name:/Return rental for/}));
    expect(screen.getByRole('button',{name:'Complete Form'})).toBeDisabled();
    expect(screen.getByText(/Ask a manager to review/)).toBeVisible();
});

test('closure after cleanup preserves incident IDs and proof, without payment references',async()=>{
    const resolution={at:1000,manager:'staff',decision:'settled-externally',digest:'test',incidentIds:['a1'],amountCents:100,
        approvalReference:'AUTH',settlementReference:'PAYMENT'};
    const preview={...active,hostedCardVersion:1,cardCleanupStatus:'removed',cardCleanupProofId:'c'.repeat(43),
        issueResolutions:{a1:resolution}};
    const {data}=setup({preview});
    await returnForm();
    expect(await screen.findByText(/Rental return completed.*Masked details cleared/)).toBeVisible();
    const archive=data().closedGear['attendance-a'];
    expect(archive.cardCleanupProofId).toBe('c'.repeat(43));
    expect(archive.issueResolutions.a1.incidentIds).toEqual(['a1']);
    expect(archive.issueResolutions.a1.approvalReference).toBeUndefined();
    expect(archive.issueResolutions.a1.settlementReference).toBeUndefined();
});
