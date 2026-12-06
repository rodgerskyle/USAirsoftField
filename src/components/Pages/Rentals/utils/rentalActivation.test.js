import { changeOpenRental } from './openRental';
import { cardCleanupMessage, hasVerifiedCard, needsHoldReview } from './rentalHold';
import { runTransaction } from 'firebase/database';
import { verifyRentalWaivers } from './rentalWaiverProof';
import { needsRentalIntake, activateReadyRental, activateVerifiedRental, approveGearRequest, hasConfirmedHold, validReceiptReference, previouslyVerifiedRental, readRentalProofs, rentalDraftProblem, rentalFieldDay, canUpgradeRental } from './rentalActivation';

jest.mock('firebase/database',()=>({runTransaction:jest.fn()}));
jest.mock('./rentalWaiverProof',()=>({verifyRentalWaivers:jest.fn()}));

const now = Date.now();
const proof = ref => ({status:'signed',ref,signedAt:now-60000,expiresAt:now+40*86400000});
const player = (name,ref) => approveGearRequest({name,ref,isDigital:true,requestedItems:[{value:'mask',quantity:1}]});
const base = () => ({key:'A',name:'Birthday',size:2,playDate:rentalFieldDay(),armoryVersion:1,complete:false,transaction:'Paid-100',
    depositHold:{reference:'Paid-100',confirmedBy:'staff',confirmedAt:now-9000},
    participants:{2:player('Sandy','one'),9:player('Alex','two')},
    available:[{id:'m-1',value:'mask',label:'Mask',number:'',checked:false},{id:'m-2',value:'mask',label:'Mask',number:'',checked:false}]});

beforeEach(()=>jest.clearAllMocks());

test('background readiness waits when an old or changed equipment request has not been confirmed',async()=>{
    const form=base();
    delete form.participants[2].approvedGearRequest;
    expect(await activateReadyRental({rentalGroup:()=>1},'staff',form)).toMatch(/confirm the assignments/);
    form.participants[2]=approveGearRequest(form.participants[2]);
    form.participants[2].requestedItems[0].value='vest';
    form.available[0].value='vest';
    expect(await activateReadyRental({rentalGroup:()=>1},'staff',form)).toMatch(/confirm the assignments/);
    expect(verifyRentalWaivers).not.toHaveBeenCalled();
    expect(runTransaction).not.toHaveBeenCalled();
});

test('one payment and distinct current waivers activate all exact reserved units once before either tag exists',async()=>{
    const form=base();
    verifyRentalWaivers.mockResolvedValue([proof('one'),proof('two')]);
    const review=await readRentalProofs({},'staff',form);
    const active=activateVerifiedRental(form,review,now);
    expect(active.activatedAt).toBe(now);
    expect(active.available).toEqual([]);
    expect(Object.entries(active.participants).map(([key,p])=>[key,p.waiverProof.ref,p.rentals[0].id,p.rentals[0].number]))
        .toEqual([['2','one','m-1',''],['9','two','m-2','']]);
    expect(activateVerifiedRental(active,review,now+1)).toBe(active);
    expect(form.participants[2]).not.toHaveProperty('waiverProof');
    expect(activateVerifiedRental({...form,participants:{...form.participants,9:player('Changed','three')}},review,now).complete).toBe(false);
});

test('missing, duplicate, expired and premature proofs cannot activate a form or alter stock',async()=>{
    for (const bad of [{status:'missing'},{status:'unavailable'},proof('one'),{...proof('two'),expiresAt:now},{...proof('two'),signedAt:now+10000}]) {
        const form=base(); verifyRentalWaivers.mockResolvedValueOnce([proof('one'),bad]);
        const review=await readRentalProofs({},'staff',form);
        expect(activateVerifiedRental(form,review,now)).toBe(form);
    }
    const form=base();
    verifyRentalWaivers.mockResolvedValue([proof('one'),proof('one')]);
    expect(await activateReadyRental({rentalGroup:()=>1},'staff',form)).toMatch(/own signed waiver/);
    expect(runTransaction).not.toHaveBeenCalled();
});

test('prebooked events require proof through the visit; incomplete receipt, hold, roster, or allocation stay pending',async()=>{
    const form=base(); form.checkInGroup={id:'g',date:rentalFieldDay(new Date(now+60*86400000))};
    verifyRentalWaivers.mockResolvedValue([proof('one'),proof('two')]);
    expect(await activateReadyRental({rentalGroup:()=>1},'staff',form)).toMatch(/expires before/);
    expect(rentalDraftProblem({...form,size:3})).toMatch(/each participant/);
    expect(rentalDraftProblem({...form,transaction:' '})).toMatch(/receipt/);
    expect(rentalDraftProblem({...form,available:[form.available[0]]})).toMatch(/Not enough/);
    expect(rentalDraftProblem({...form,depositHold:undefined})).toMatch(/deposit hold/);
    expect(runTransaction).not.toHaveBeenCalled();
});

test('new arrivals on an active form can become ready without changing the original handoff or activation time',async()=>{
    const form=base();
    const old={name:'Sandy',ref:'one',armoryIssuedAt:now-4000,waiverProof:proof('one'),rentals:[{id:'m-1',value:'mask',number:'100'}]};
    form.complete=true; form.activatedAt=now-8000; form.participants[2]=old; form.available=form.available.slice(1);
    verifyRentalWaivers.mockResolvedValue([proof('two')]);
    const updated=activateVerifiedRental(form,await readRentalProofs({},'staff',form),now);
    expect(updated.activatedAt).toBe(form.activatedAt);
    expect(updated.participants[2]).toBe(old);
    expect(updated.participants[9].waiverProof.ref).toBe('two');
    const legacy = {...form,armoryVersion:null};
    expect(canUpgradeRental(legacy)).toBe(false);
});

test('only a verified, still-unissued legacy form can opt into armory handoff',async()=>{
    const form={...base(),complete:true,armoryVersion:null};
    let current=form;
    verifyRentalWaivers.mockResolvedValue([proof('one'),proof('two')]);
    runTransaction.mockImplementation(async (_,apply)=>{
        const next=apply(current);
        if (next) current=next;
        return {committed:!!next,snapshot:{val:()=>current}};
    });
    expect(await activateReadyRental({rentalGroup:()=>1},'staff',form,{upgrade:true})).toBe('');
    expect(current.armoryVersion).toBe(1);
    expect(current.participants[9].rentals[0].id).toBe('m-2');
});

test('a hold only covers the receipt staff verified and rejects pasted card numbers', () => {
    const form = base();
    expect(hasConfirmedHold({...form,transaction:'  Paid-100  '})).toBe(true);
    expect(hasConfirmedHold({...form,transaction:'Paid-101'})).toBe(false);
    for (const hold of [{confirmedAt:0},{confirmedBy:' '},{confirmedAt:'1234'},{reference:''}]) {
        expect(hasConfirmedHold({...form,depositHold:{...form.depositHold,...hold}})).toBe(false);
    }
    for (const bad of ['', 'X'.repeat(121), '4242 4242 4242 4242', 'RECEIPT-4242-4242-4242-4242', '4000.0000.0000.0002']) {
        expect(validReceiptReference(bad)).toBe(false);
    }
    expect(validReceiptReference('000123')).toBe(true);
});

test('old card fields never release a pending rental; only verified legacy rentals retain prior clearance', async () => {
    const legacy = {...base(), depositHold:undefined, cc:{name:'Test',number:'4242424242424242',expiry:'12/28',cvc:'123',zipcode:'96007'}};
    expect(await activateReadyRental({rentalGroup:()=>1},'staff',legacy)).toMatch(/deposit hold/);
    expect(runTransaction).not.toHaveBeenCalled();
    const active = {...legacy,complete:true,activatedAt:now-10};
    expect(previouslyVerifiedRental(active)).toBe(true);
    expect(needsRentalIntake({...active,armoryVersion:undefined})).toBe(true);
    expect(previouslyVerifiedRental({...active,depositHold:{}})).toBe(false);
    expect(previouslyVerifiedRental({...active,depositHoldVersion:1})).toBe(false);
});

test('a new rental requires live Square verification tied to its booking and receipt', async () => {
    const form = {...base(),hostedCardVersion:1,createRequestId:'booking-1'};
    const card = {provider:'square',consentVersion:'rental-v1',live:true,proofId:'A'.repeat(43),reference:form.transaction,
        confirmedAt:now-9000,confirmedBy:'staff',brand:'VISA',last4:'0136',createRequestId:form.createRequestId};
    const ready = {...form,verifiedCard:card};
    expect(hasVerifiedCard(ready)).toBe(true);
    expect(needsHoldReview(form)).toBe(true); // Existing hold cannot bypass setup.
    expect(needsHoldReview({...ready,hostedCardVersion:null})).toBe(true);
    expect(previouslyVerifiedRental({...form,depositHold:null,complete:true,activatedAt:now})).toBe(false);
    for (const bad of [{provider:'other'}, {live:false}, {live:'true'}, {proofId:'A'.repeat(42)}, {proofId:':'.repeat(43)},
        {consentVersion:undefined}, {reference:'Old'}, {createRequestId:'booking-2'}, {confirmedBy:''},
        {confirmedAt:0}, {brand:'123'}, {last4:'00000'}, {last4:4567}]) {
        const changed = {...form,verifiedCard:{...card,...bad}};
        expect(hasVerifiedCard(changed)).toBe(false);
        expect(rentalDraftProblem(changed)).toMatch(/card setup/);
    }
    verifyRentalWaivers.mockResolvedValue([proof('one'),proof('two')]);
    const review = await readRentalProofs({},'staff',ready);
    const active = activateVerifiedRental(ready,review,now);
    expect(active).toMatchObject({complete:true,hostedCardVersion:1,verifiedCard:card});
    expect(active).not.toHaveProperty('depositHoldVersion');
    const changed = {...ready,transaction:'NEW'};
    expect(activateVerifiedRental(changed,review,now)).toBe(changed);
});

test('cleanup freezes intake and changes without losing completion or requesting another card', async () => {
    const form = {...base(),hostedCardVersion:1,complete:true,cardCleanupRequested:true};
    expect(cardCleanupMessage(form)).toMatch(/pending/);
    const removed = {...form,cardCleanupStatus:'removed'};
    expect(cardCleanupMessage(removed)).toMatch(/disabled/);
    for (const current of [form,removed,{...removed,cardCleanupRequested:null}]) {
        expect(needsRentalIntake(current)).toBe(false);
        expect(needsHoldReview(current)).toBe(false);
        expect(activateVerifiedRental(current,{})).toBe(current);
        runTransaction.mockImplementationOnce(async (_,apply)=>({committed:apply(current)!==undefined}));
        const staleEdit = jest.fn();
        await expect(changeOpenRental({},staleEdit)).rejects.toThrow(/returned/);
        expect(staleEdit).not.toHaveBeenCalled();
    }
});
