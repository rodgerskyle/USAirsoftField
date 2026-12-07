import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { runTransaction } from 'firebase/database';
import { verifyRentalWaivers } from './utils/rentalWaiverProof';
import RentalIntakeEditor from './RentalIntakeEditor';

jest.mock('./RentalCardEntry',()=>({form})=><button>Verify card for {form.transaction}</button>);
jest.mock('firebase/database',()=>({runTransaction:jest.fn()}));
jest.mock('./utils/rentalWaiverProof',()=>({verifyRentalWaivers:jest.fn(),searchRentalWaivers:jest.fn()}));
jest.mock('../StaffWaiverPicker',()=>({onChoose})=><div>
    <button type="button" onClick={()=>onChoose({ref:'new-waiver',name:'Lee Smith'})}>Choose renewed waiver</button>
    <button type="button" onClick={()=>onChoose({ref:'stranger',name:'Pat Miller'})}>Choose another person</button>
</div>);

test.each([false,true])('reviews renter quantities before saving or activating, including preexisting requests (%s)', async existingRequest=>{
    jest.clearAllMocks();
    const confirm=jest.spyOn(window,'confirm').mockReturnValueOnce(false).mockReturnValueOnce(true);
    try {
        const requestedItems=existingRequest ? [{value:'mask',quantity:1}] : [];
        let current={key:'4',createRequestId:'party',name:'Party',size:1,complete:false,
            participants:[{name:'Lee',ref:'waiver',requestedItems}],
            available:[{id:'unit',value:'mask',label:'Rental mask'}]};
        const firebase={rentalGroup:()=> 'rental-4'};
        runTransaction.mockImplementation(async (_,apply)=>{
            const next=apply(current);
            if(next) current=next;
            return {committed:!!next,snapshot:{val:()=>current}};
        });
        render(<RentalIntakeEditor firebase={firebase} uid="staff" form={current}/>);
        const input=screen.getByRole('spinbutton',{name:'Quantity of Rental mask for Lee'});
        if (!existingRequest) fireEvent.change(input,{target:{value:'1'}});
        const save=screen.getByRole('button',{name:'Save rental details'});
        fireEvent.click(save);
        expect(confirm.mock.calls[0][0]).toContain(existingRequest ? 'Lee · Rental mask · 1 requested' : 'Lee · Rental mask · 0 → 1');
        expect(runTransaction).not.toHaveBeenCalled();
        expect(input).toHaveValue(1);
        fireEvent.click(save);
        await waitFor(()=>expect(current.participants[0].approvedGearRequest).toBeTruthy());
        expect(current.participants[0].requestedItems).toEqual([{value:'mask',quantity:1}]);
        expect(current.available).toHaveLength(1);
        expect(confirm).toHaveBeenCalledTimes(2);
    } finally { confirm.mockRestore(); }
});

test('a named standalone digital renter can link their renewal on the same active form and keep the original reserved unit',async()=>{
    const now=Date.now();
    const old={status:'signed',ref:'old-waiver',signedAt:now-900000,expiresAt:now-50};
    const participant={name:'Lee',waiverName:'Lee Smith',ref:'old-waiver',isDigital:true,waiverProof:old,
        requestedItems:[{value:'mask',quantity:1}],rentals:[{id:'mask-3',value:'mask',label:'Mask',checked:false,number:''}]};
    let current={key:'4',name:'Private event',createRequestId:'fixture',size:1,participants:[participant],available:[],
        transaction:'T123',armoryVersion:1,complete:true,activatedAt:now-90000};
    // RTDB omits empty arrays in the stored record. React's editor can receive a normalized array.
    const firebase={rentalGroup:()=> 'rental-4'};
    runTransaction.mockImplementation(async (_,apply)=>{
        const next=apply(current);
        if(next) current=next;
        return {committed:!!next,snapshot:{val:()=>current}};
    });
    verifyRentalWaivers.mockImplementation(async (_firebase,_uid,people)=>[{
        status:'signed',ref:people[0].waiverRef,signedAt:now-100,expiresAt:now+86400000
    }]);
    render(<RentalIntakeEditor firebase={firebase} uid="staff" form={current}/>);
    fireEvent.click(screen.getByText('Match a signed waiver for Lee'));
    fireEvent.click(screen.getByRole('button',{name:'Choose another person'}));
    expect(screen.getByRole('status')).toHaveTextContent('Select the renewed signed waiver for Lee Smith.');
    expect(runTransaction).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button',{name:'Choose renewed waiver'}));
    fireEvent.click(screen.getByRole('button',{name:'Save rental details'}));
    await waitFor(()=>expect(current.participants[0].waiverProof.ref).toBe('new-waiver'));
    expect(current.participants[0].ref).toBe('old-waiver');
    expect(current.participants[0].rentals).toEqual(participant.rentals);
    expect(current.activatedAt).toBe(now-90000);
});

test('a saved party identifies who is waiting while the other rentals proceed', () => {
    const now = Date.now();
    const kit = {id:'ready-kit',value:'kit',label:'Rental kit'};
    const form = {key:'4',name:'Party',size:3,complete:true,armoryVersion:1,transaction:'T123',activatedAt:now,participants:{
        a:{name:'Jo',rentals:[kit],waiverProof:{status:'signed',ref:'waiver-a',signedAt:now-1000,expiresAt:now+86400000}},
        b:{name:'Alex',rentals:[{...kit,id:'reserved-kit'}]},
        c:{name:'Terry'}
    }};
    render(<RentalIntakeEditor firebase={{}} uid="staff" form={form}/>);
    expect(screen.getByText(/Alex still needs a verified waiver.*Terry still needs a gear assignment/)).toBeVisible();
    expect(screen.queryByRole('spinbutton',{name:/for Jo$/})).toBeNull();
});

test.each([false, true])('a verified gearless renter can request their first unit while their waiver identity stays locked (relink %s)', async relink => {
    const now = Date.now();
    const proof = {status:'signed',ref:'verified-lee',signedAt:now-1000,expiresAt:now+86400000};
    const person = {name:'Lee Smith',isDigital:true,waiverRef:proof.ref,waiverProof:proof};
    const unit = {id:'reserved-mask',value:'mask',label:'Mask'};
    let current = {key:'4',createRequestId:'party',name:'Party',size:1,complete:true,armoryVersion:1,
        activatedAt:now,transaction:'T-9',participants:{8:person},available:[unit]};
    const confirm = jest.spyOn(window,'confirm').mockReturnValue(true);
    try {
        runTransaction.mockImplementation(async (_,apply) => {
            const next = apply(current);
            if (next) current = next;
            return {committed:!!next,snapshot:{val:()=>current}};
        });
        verifyRentalWaivers.mockResolvedValue([proof]);
        render(<RentalIntakeEditor form={current} firebase={{rentalGroup:()=> 'rental-4'}} uid="staff"/>);
        fireEvent.change(screen.getByRole('spinbutton',{name:'Quantity of Mask for Lee Smith'}),{target:{value:'1'}});
        if (relink) {
            fireEvent.click(screen.getByText('Match a signed waiver for Lee Smith'));
            fireEvent.click(screen.getByRole('button',{name:'Choose renewed waiver'}));
        }
        fireEvent.click(screen.getByRole('button',{name:'Save rental details'}));
        if (relink) {
            expect(await screen.findByText(/rental form changed or was returned/)).toBeVisible();
            expect(current.participants[8]).toEqual(person);
            expect(current.available).toEqual([unit]);
        } else {
            await waitFor(()=>expect(current.participants[8].rentals).toEqual([unit]));
            expect(current.participants[8].waiverProof.ref).toBe(proof.ref);
            expect(current.available).toEqual([]);
        }
    } finally { confirm.mockRestore(); }
});

function setupHoldEditor(fields={}) {
    jest.clearAllMocks();
    const db = {form:{key:'4',createRequestId:'party',name:'Party',size:1,complete:false,
        participants:[{name:'Lee',ref:'waiver'}], available:[], ...fields}};
    const editor = ()=><RentalIntakeEditor firebase={{rentalGroup:()=> 'rental-4'}} uid="staff" form={db.form}/>;
    runTransaction.mockImplementation(async (_,apply)=>{
        const next=apply(db.form);
        if(next) db.form=next;
        return {committed:!!next,snapshot:{val:()=>db.form}};
    });
    verifyRentalWaivers.mockResolvedValue([]);
    const {rerender} = render(editor());
    return {db,refresh:()=>rerender(editor()),
        receipt:screen.getByLabelText('Receipt / transaction number'),
        check:screen.queryByLabelText('I verified the deposit hold on the payment terminal.'),
        save:screen.getByRole('button',{name:'Save rental details'})};
}

test('a receipt edit resets confirmation and a new hold records the staff member, time and exact reference only',async()=>{
    const {db,refresh,receipt,check,save}=setupHoldEditor({transaction:'T1'});
    fireEvent.click(check);
    expect(check).toBeChecked();
    fireEvent.change(receipt,{target:{value:' T2 '}});
    expect(check).not.toBeChecked();
    fireEvent.click(check);
    fireEvent.click(save);
    await waitFor(()=>expect(save).toBeEnabled());
    expect(db.form).toMatchObject({transaction:'T2',depositHoldVersion:1,complete:false,
        depositHold:{confirmedAt:expect.any(Number),confirmedBy:'staff',reference:'T2'}});
    expect(db.form).not.toHaveProperty('cc');
    refresh();
    expect(screen.getByText(/Deposit hold confirmed/)).toBeVisible();
    expect(screen.queryByLabelText('Receipt / transaction number')).toBeNull();
});

test('card-like input blocks saving even without confirmation',async()=>{
    const {receipt,check,save}=setupHoldEditor();
    expect(check).toBeDisabled();
    fireEvent.change(receipt,{target:{value:'1111 2222 3333 4444'}});
    expect(check).toBeDisabled();
    fireEvent.click(save);
    expect(await screen.findByRole('status')).toHaveTextContent('Never enter card details.');
    expect(runTransaction).not.toHaveBeenCalled();
});

test('another desk changing the receipt invalidates the hold on save and live refresh',async()=>{
    const {db,refresh,receipt,check,save}=setupHoldEditor({transaction:'T1'});
    fireEvent.click(check);
    db.form={...db.form,transaction:'T2'};
    fireEvent.click(save);
    expect(await screen.findByRole('status')).toHaveTextContent('Reopen it and try again.');
    expect(db.form.depositHold).toBeUndefined();
    refresh();
    expect(receipt).toHaveValue('T2');
    expect(check).not.toBeChecked();
});

test('a malformed hold on an open loan can be reviewed without changing any issued equipment',async()=>{
    const participants=[{name:'Lee',rentals:[{id:'v1',value:'vest',number:'8',issuedAt:1000}]}];
    const {db,receipt,check,save}=setupHoldEditor({complete:true,participants,transaction:'T1',
        depositHold:{reference:'T2',confirmedAt:1000,confirmedBy:'other'}});
    fireEvent.change(receipt,{target:{value:'T2'}});
    fireEvent.click(save);
    expect(runTransaction).not.toHaveBeenCalled();
    fireEvent.click(check);
    fireEvent.click(save);
    await waitFor(()=>expect(save).toBeEnabled());
    expect(db.form).toMatchObject({complete:true,transaction:'T2',depositHold:{confirmedBy:'staff',reference:'T2'}});
    expect(db.form.participants).toEqual(participants);
});

test('hosted card entry appears only for the saved receipt, never for a draft or as a terminal hold',async()=>{
    const {db,refresh,receipt,check,save}=setupHoldEditor({hostedCardVersion:1});
    expect(check).toBeNull();
    fireEvent.change(receipt,{target:{value:' T1 '}});
    expect(screen.queryByText(/Verify card for/)).toBeNull();
    fireEvent.click(save);
    await waitFor(()=>expect(save).toBeEnabled());
    expect(db.form).toMatchObject({transaction:'T1',hostedCardVersion:1,complete:false});
    expect(db.form).not.toHaveProperty('verifiedCard');
    expect(db.form).not.toHaveProperty('depositHoldVersion');
    expect(db.form).not.toHaveProperty('depositHold');
    refresh();
    expect(screen.getByText('Verify card for T1')).toBeVisible();
    fireEvent.change(receipt,{target:{value:'T2'}});
    expect(screen.queryByText(/Verify card for/)).toBeNull();
    fireEvent.click(save);
    await waitFor(()=>expect(save).toBeEnabled());
    expect(screen.queryByText(/Verify card for/)).toBeNull();
    refresh();
    expect(screen.getByText('Verify card for T2')).toBeVisible();
});

const verifiedCard={provider:'square',proofId:'a'.repeat(43),consentVersion:'rental-v1',createRequestId:'party',reference:'T1',
    live:true,confirmedBy:'staff',confirmedAt:1000,brand:'VISA',last4:'0101'};

test('a verified card arriving during a receipt edit locks the original receipt and only shows the card label',async()=>{
    const {db,refresh,receipt,save}=setupHoldEditor({hostedCardVersion:1,transaction:'T1'});
    fireEvent.change(receipt,{target:{value:'T2'}});
    db.form={...db.form,verifiedCard};
    fireEvent.click(save);
    expect(await screen.findByRole('status')).toHaveTextContent('Reopen it and try again.');
    expect(db.form).toMatchObject({transaction:'T1',verifiedCard});
    refresh();
    expect(screen.queryByLabelText('Receipt / transaction number')).toBeNull();
    expect(screen.queryByText(/Verify card for/)).toBeNull();
    expect(screen.getByText(/Square card saved/)).toHaveTextContent('VISA ending in 0101 · Receipt T1');
    expect(screen.queryByText(/a{43}/)).toBeNull();
});

test('a stale provider record cannot be revived by editing the receipt or by an existing hold',async()=>{
    const {db,receipt,check,save}=setupHoldEditor({hostedCardVersion:1,transaction:'T2',verifiedCard,
        depositHold:{reference:'T2',confirmedAt:1000,confirmedBy:'other'}});
    expect(check).toBeNull();
    expect(screen.getByText('Verify card for T2')).toBeVisible();
    fireEvent.change(receipt,{target:{value:'T1'}});
    fireEvent.click(save);
    expect(await screen.findByRole('status')).toHaveTextContent('Keep its original receipt');
    expect(db.form).toMatchObject({transaction:'T2',complete:false});
    expect(runTransaction).not.toHaveBeenCalled();
});

test('card cleanup at the last return replaces verification and card entry with status only',()=>{
    const {db,refresh}=setupHoldEditor({hostedCardVersion:1,transaction:'T1'});
    for (const update of [{verifiedCard,cardCleanupRequested:true},
        {cardCleanupStatus:'pending'}, {verifiedCard:null,cardCleanupStatus:'removed'}]) {
        db.form={...db.form,...update};
        refresh();
        expect(screen.getByRole('status')).toHaveTextContent(update.cardCleanupStatus === 'removed'
            ? /disabled in Square.*Masked details cleared/ : /pending/);
        expect(screen.queryByText(/Verify card for|0101/)).toBeNull();
        expect(screen.queryByRole('button',{name:'Save rental details'})).toBeNull();
    }
});
