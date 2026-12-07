import { runTransaction, serverTimestamp } from 'firebase/database';
import * as birthdayVerification from './birthdayGroupVerification';
import { archiveClosedGear } from './closedGearReceipt';
import { allHostedGearReturned, allocateRequestedGear, armoryPeople, changeEquipment, clearRepair, gearRows, heldCount, isArmoryReady, issueRentalGear } from './rentalGear';

jest.mock('firebase/database', () => ({ runTransaction: jest.fn(), serverTimestamp: jest.fn() }));
const firebase = { rentals: () => 'rentals' };
const issued = (id, number) => ({ id, value: 'mask', label: 'Mask', number, checked: false });
let db;
const form = () => ({ ...db.group[0], key: '0' });
beforeEach(() => {
    serverTimestamp.mockImplementation(() => Date.now());
    db = {
        group: {
            0: { createRequestId: 'party-1', name: 'Birthday', participants: {
                a: { ref: 'p1', name: 'Sam', rentals: { mask: issued('a1', '014') } },
                b: { ref: 'p2', name: 'Sam', rentals: [issued('b1', '015')] },
            }, cc: { last4: '0001' } },
            1: { name: 'Private', complete:true,transaction:'T-24',depositHold:{confirmedBy:'staff',confirmedAt:1000,reference:'T-24'}, participants: [{ name: 'Sam', rentals: [issued('c1', 'B23')] }] },
        },
        options: { 2: { value: 'mask', stock: 3, max: 6 } },
    };
    runTransaction.mockImplementation(async (path, fn, config) => {
        expect(path).toBe('rentals');
        expect(config.applyLocally).toBe(false);
        expect(fn(null)).toBeNull();
        const next = fn(db);
        if (next !== undefined) db = next;
        return { committed: next !== undefined, snapshot: { child: path => ({ val: () => path.split('/').reduce((row, key) => row[key], db) }) } };
    });
});

test('swaps an issued number, holds the original for inspection and blocks reissue through any open rental', async () => {
    const selected = form();
    const [first] = gearRows(selected);
    await expect(changeEquipment(firebase, selected, [first], 'swap', 'b23', true)).rejects.toThrow('already issued');
    await changeEquipment(firebase, selected, [first], 'swap', '027', true);
    expect(db.group[0].participants.a.rentals.mask.number).toBe('027');
    expect(db.group[0].participants.b.rentals[0].number).toBe('015');
    const option = db.options[2];
    expect(option.stock).toBe(4);
    const [[holdId, hold]] = Object.entries(option.repairHolds);
    expect(hold.number).toBe('014');
    expect(db.group[0].gearHistory[holdId].items[0]).toMatchObject({ from: '014', to: '027' });
    await expect(changeEquipment(firebase, selected, [first], 'return')).rejects.toThrow('changed');
    await expect(changeEquipment(firebase, form(), [gearRows(form())[1]], 'swap', '014')).rejects.toThrow('inspection');
    await clearRepair(firebase, 'mask', holdId);
    expect(db.options[2].stock).toBe(3);
    await expect(clearRepair(firebase, 'mask', holdId)).rejects.toThrow('changed');
    expect(db.group[0].cc).toEqual({last4: '0001'});
});

test('releases only physically returned items and protects reused tag and group counts across partial returns', async () => {
    const displayed = form();
    const [a,b] = gearRows(displayed);
    await changeEquipment(firebase, displayed, [a], 'return');
    expect(db.options[2].stock).toBe(2);
    expect(heldCount(db.group, db.options[2])).toBe(2);
    const snapshot = db;
    await expect(changeEquipment(firebase, displayed, [b,a], 'return')).rejects.toThrow('returned or changed');
    expect(db).toBe(snapshot);
    await changeEquipment(firebase, form(), [b], 'swap', '014', false);
    expect(db.options[2].stock).toBe(2);
    expect(db.group[0].participants.a.rentals.mask).toMatchObject({ number:'014', checked:true, stockReleased:true });
    const other = { ...db.group[1], key:'1' };
    await expect(changeEquipment(firebase, other, gearRows(other), 'assign', '014')).rejects.toThrow('already issued');
    await changeEquipment(firebase, form(), [gearRows(form())[1]], 'return');
    expect(db.options[2].stock).toBe(1);
    expect(db.group[1].participants[0].rentals[0].checked).toBe(false);
    expect(heldCount(db.group, db.options[2])).toBe(1);
});

test('stale reviews cannot swap equipment on a replacement form or overbook a repair hold', async () => {
    const stale = form();
    const rows = gearRows(stale);
    db.options[2].max = 3;
    await expect(changeEquipment(firebase, stale, [rows[0]], 'swap', '020', true)).rejects.toThrow('No spare');
    db.group[0].createRequestId = 'new-form';
    await expect(changeEquipment(firebase, stale, rows, 'return')).rejects.toThrow('changed or closed');
    expect(db.options[2].stock).toBe(3);
});

test('group return preserves archived and unrelated participant records and leaves payment on the open form', async () => {
    const original = db.group[1];
    const reviewed = form();
    const rows = gearRows(reviewed);
    db.group[0].participants.c = { ref:'late', name:'Alex', rentals:[issued('new','207')] };
    db.options[2].stock = 4;
    await changeEquipment(firebase, reviewed, rows, 'return');
    expect(gearRows(form()).filter(row => !row.checked).map(row => row.number)).toEqual(['207']);
    expect(db.options[2].stock).toBe(2);
    expect(db.group[1]).toBe(original);
    expect(db.group[0].cc).toEqual({last4:'0001'});
});

const proof = () => ({status:'signed',ref:'waiver-confirmed',signedAt:Date.now()-60000,expiresAt:Date.now()+86400000});
const visit = {date:'2026-11-28',playerId:'p1',checkedInAt:'2026-11-28T18:00:00Z'};
function active(id='party-1') {
    return {createRequestId:id,armoryVersion:1,complete:true,transaction:'T-24',depositHold:{confirmedBy:'staff',confirmedAt:1000,reference:'T-24'},name:'Weekend',walkOnCheckIn:{date:visit.date,playerId:'p1'},
        participants:{alpha:{ref:'p1',name:'Sam',waiverProof:proof(),rentals:{
            m:{id:id+'-m',value:'mask',label:'Mask'},v:{id:id+'-v',value:'vest',label:'Vest'}
        }}}};
}
function seed() {
    db={group:{0:active()},options:{m:{value:'mask',max:4,stock:1},v:{value:'vest',max:4,stock:1}}};
}
const numbers = {m:'M-012',v:'V-014'};

test('allocates requested units while preserving already-assigned equipment identities and reserved inventory',()=>{
    const mask=issued('mask-id',''),vest={...issued('vest-id',''),value:'vest'};
    const pending=active();
    pending.participants.alpha.requestedItems=[{value:'mask',quantity:1},{value:'vest',quantity:1}];
    pending.participants.alpha.rentals={oldKey:mask};
    pending.available=[vest];
    const allocation=allocateRequestedGear(pending);
    expect(allocation.available).toEqual([]);
    expect(allocation.participants.alpha.rentals.oldKey).toBe(mask);
    expect(Object.values(allocation.participants.alpha.rentals)).toContain(vest);
    expect(pending.available).toEqual([vest]);
    expect(()=>allocateRequestedGear({...pending,available:[]})).toThrow(/Not enough reserved/);
    expect(()=>allocateRequestedGear({participants:[{name:'Sage'}]})).toThrow(/Choose requested gear/);
});

test('person pickup writes every serial, waiver-verified visit, timestamp and one history event atomically',async()=>{
    seed();
    const selected=form();
    expect(isArmoryReady(selected,'alpha')).toBe(true);
    expect(armoryPeople(selected)[0].state).toBe('requested');
    await expect(issueRentalGear(firebase,selected,'alpha',{m:'M-012'})).rejects.toThrow(/every requested/);
    const result=await issueRentalGear(firebase,selected,'alpha',numbers,'issue-original',visit);
    expect(result.issuedAt).toBeGreaterThan(0);
    expect(armoryPeople(form())[0]).toMatchObject({state:'issued',issuedAt:result.issuedAt});
    expect(db.group[0].participants.alpha.armoryAdmission).toEqual(visit);
    expect(gearRows(form()).every(row=>row.physicallyIssued && row.issuedAt===result.issuedAt)).toBe(true);
    expect(db.group[0].gearHistory['issue-original'].items.map(item=>item.to)).toEqual(Object.values(numbers));
    expect(db.options.m.stock).toBe(1);
    const state=db;
    await expect(issueRentalGear(firebase,selected,'alpha',numbers,'issue-original',visit)).resolves.toEqual(result);
    expect(db).toBe(state);
    await expect(issueRentalGear(firebase,selected,'alpha',{...numbers,m:'M-99'},'issue-original',visit)).rejects.toThrow(/different equipment change/);
});

test('rejects duplicate serials and conflicting admission claims across forms with no partial writes',async()=>{
    seed();
    db.group[1]=active('duplicate');
    for(const option of Object.values(db.options))option.stock=2;
    const second={...db.group[1],key:'1'};
    await issueRentalGear(firebase,form(),'alpha',numbers,'first-pickup',visit);
    const after=db;
    await expect(issueRentalGear(firebase,second,'alpha',{m:'M-444',v:'V-444'},'second-pickup',visit)).rejects.toThrow(/already received/);
    expect(db).toBe(after);
    delete db.group[1].walkOnCheckIn;
    db.group[1].participants.alpha.ref='other';
    await expect(issueRentalGear(firebase,{...db.group[1],key:'1'},'alpha',{m:'m-012',v:'V-444'})).rejects.toThrow(/already issued/);
    expect(db.group[1].participants.alpha.rentals.v.number).toBeUndefined();
});

test('hands out previously reserved gear with no catalog maximum without changing stock', async () => {
    seed();
    delete db.options.m.max;
    db.options.m.stock = '1';
    const catalog = db.options;
    await issueRentalGear(firebase, form(), 'alpha', numbers, 'legacy-reservation', visit);
    expect(db.group[0].participants.alpha.rentals.m.number).toBe(numbers.m);
    expect(db.options).toBe(catalog);
    expect(db.options.m).toEqual({value: 'mask', stock: '1'});
});

test('pickup without a catalog maximum still requires recorded stock and an outstanding reservation', async () => {
    seed();
    delete db.options.m.max;
    db.options.m.stock = 0;
    await expect(issueRentalGear(firebase, form(), 'alpha', numbers, 'missing-stock', visit)).rejects.toThrow(/inventory/);
    db.options.m.stock = 1;
    db.group[0].participants.alpha.rentals.m.stockReleased = true;
    await expect(issueRentalGear(firebase, form(), 'alpha', numbers, 'released-stock', visit)).rejects.toThrow(/returned/);
    expect(db.group[0].gearHistory).toBeUndefined();
    expect(db.group[0].participants.alpha.rentals.v.number).toBeUndefined();
});

test('expired/changed waiver, stock limit, repair holds or duplicated same-type serials abort the entire handoff',async()=>{
    seed();
    const selected=form();
    db.group[0].participants.alpha.waiverProof={...proof(),expiresAt:Date.now()-1};
    await expect(issueRentalGear(firebase,selected,'alpha',numbers)).rejects.toThrow(/waiver/);
    await expect(changeEquipment(firebase,selected,[gearRows(selected)[0]],'assign','M-012')).rejects.toThrow(/waiver/);
    db.group[0].participants.alpha.waiverProof=proof();
    db.options.m.max=0;
    await expect(issueRentalGear(firebase,selected,'alpha',numbers)).rejects.toThrow(/inventory/);
    db.options.m.max=4;
    db.options.m.repairHolds={h:{number:'m-012'}};
    db.options.m.stock=2;
    await expect(issueRentalGear(firebase,selected,'alpha',numbers)).rejects.toThrow(/inspection/);
    delete db.options.m.repairHolds;
    const person=db.group[0].participants.alpha;
    person.rentals.m2={...person.rentals.m,id:'another'};
    await expect(issueRentalGear(firebase,form(),'alpha',{...numbers,m2:'m-012'})).rejects.toThrow(/entered twice/);
    expect(gearRows(form()).every(row=>!row.number)).toBe(true);
});

test('staged armory numbers cannot be returned as issued; malfunction/return histories and stock survive replay',async()=>{
    seed();
    const selected=form();
    await changeEquipment(firebase,selected,[gearRows(selected)[0]],'assign','M-012');
    expect(gearRows(form())[0].physicallyIssued).toBe(false);
    await expect(changeEquipment(firebase,form(),[gearRows(form())[0]],'return')).rejects.toThrow(/returned or changed/);
    await issueRentalGear(firebase,form(),'alpha',numbers,'handoff',visit);
    const before=form();
    const [mask]=gearRows(before);
    await expect(changeEquipment(firebase,before,[mask],'swap','M-333',true,{})).rejects.toThrow(/malfunction reason/);
    const details={reason:'Cracked shell',operationId:'malfunction'};
    await changeEquipment(firebase,before,[mask],'swap','M-333',true,details);
    await changeEquipment(firebase,before,[mask],'swap','M-333',true,details);
    expect(db.options.m.stock).toBe(2);
    expect(db.options.m.repairHolds.malfunction).toMatchObject({reason:'Cracked shell',number:'M-012'});
    expect(db.group[0].gearHistory.malfunction).toMatchObject({reason:'Cracked shell',items:[{from:'M-012',to:'M-333',id:mask.id}]});
    const beforeReturn=form();
    await changeEquipment(firebase,beforeReturn,[gearRows(beforeReturn)[0]],'return','',false,{operationId:'returnedMask'});
    await changeEquipment(firebase,beforeReturn,[gearRows(beforeReturn)[0]],'return','',false,{operationId:'returnedMask'});
    expect(armoryPeople(form())[0].state).toBe('partial-return');
    expect(db.options.m.stock).toBe(1);
    await changeEquipment(firebase,form(),[gearRows(form())[1]],'return');
    expect(armoryPeople(form())[0].state).toBe('returned');
    expect(gearRows(form()).every(row=>row.checked && row.returnedAt)).toBe(true);
});

test('already-numbered legacy forms can be serviced; handout binds existing numbers to an exact verified admission',async()=>{
    seed();
    delete db.group[0].armoryVersion;
    const person=db.group[0].participants.alpha;
    person.rentals.m.number=numbers.m;
    person.rentals.v.number=numbers.v;
    expect(armoryPeople(form())[0].state).toBe('issued');
    await expect(issueRentalGear(firebase,form(),'alpha',numbers)).rejects.toThrow(/older rental/);
    await expect(issueRentalGear(firebase,form(),'alpha',numbers,'badvisit',{...visit,playerId:'other'})).rejects.toThrow(/does not match/);
    await expect(issueRentalGear(firebase,form(),'alpha',{...numbers,m:'M-421'},'different',visit)).rejects.toThrow(/existing equipment/);
    await expect(issueRentalGear(firebase,form(),'alpha',numbers,'legacy',visit)).resolves.toBeDefined();
});

test('sparse legacy slots match the reviewed owner and unit even when an editor presents compact arrays', async()=>{
    seed();
    const participant=db.group[0].participants.alpha;
    db.group[0].participants={9:{...participant,rentals:{63:participant.rentals.m,82:participant.rentals.v}}};
    const displayed={...form(),participants:[{...participant,rentals:Object.values(participant.rentals)}]};
    await issueRentalGear(firebase,displayed,'0',{'0':numbers.m,'1':numbers.v},'compacted',visit);
    expect(db.group[0].participants[9].rentals[63].number).toBe(numbers.m);
    expect(db.group[0].participants[9].rentals[82].number).toBe(numbers.v);
    expect(Object.keys(db.group[0].participants)).toEqual(['9']);
});

test('a released legacy item cannot release stock again even if its old checked flag is absent',async()=>{
    const item=db.group[0].participants.a.rentals.mask;
    delete item.checked;
    item.stockReleased=true;
    expect(gearRows(form())[0].checked).toBe(true);
    await expect(changeEquipment(firebase,form(),[gearRows(form())[0]],'return')).rejects.toThrow(/returned or changed/);
    expect(db.options[2].stock).toBe(3);
});

test('a server retry rejects a competing assignment without claiming the second serial or modifying its reservation', async()=>{
    seed();
    const original=db;
    const competing={...original,group:{...original.group,b:{
        ...active('b'),participants:[{name:'Other renter',rentals:[{id:'b-mask',value:'mask',number:'M-012',issuedAt:Date.now()}]}]
    }},options:{...original.options,m:{...original.options.m,stock:2}}};
    const selected=form();
    runTransaction.mockImplementation(async (_,update)=>{
        const proposal=update(original);
        expect(proposal.group[0].participants.alpha.rentals.v.number).toBe(numbers.v);
        db=competing;
        update(competing);
        throw new Error('The conflicting handoff should have been rejected.');
    });
    await expect(issueRentalGear(firebase,selected,'alpha',numbers,'parallelDesk',visit)).rejects.toThrow(/already issued/);
    expect(db).toBe(competing);
    expect(db.group[0].participants.alpha.rentals.v.number).toBeUndefined();
    expect(db.armoryHandoffs).toBeUndefined();
});

test('server times follow individual numbered items through staging, pickup, repeated swaps, return and closure', async () => {
    seed();
    const stamp = day => Date.parse('2026-12-' + day + 'T03:15:00Z');
    const [staging, first, second, third, last] = ['02','03','04','05','06'].map(stamp);
    serverTimestamp.mockReturnValue(staging);
    await changeEquipment(firebase, form(), [gearRows(form())[0]], 'assign', 'M-012');
    expect(gearRows(form())[0].pickedUpAt).toBeNull();

    serverTimestamp.mockReturnValue(first);
    await issueRentalGear(firebase,form(),'alpha',numbers,'handed-over',visit);
    serverTimestamp.mockReturnValue(second);
    await changeEquipment(firebase, form(), [gearRows(form())[0]], 'swap', 'M-998', false, { operationId:'replacement' });
    const before = form(), [selected] = gearRows(before);
    serverTimestamp.mockReturnValue(third);
    await changeEquipment(firebase, before, [selected], 'swap', 'M-012', false, { operationId:'reissue' });
    serverTimestamp.mockReturnValue(last);
    await changeEquipment(firebase, before, [selected], 'swap', 'M-012', false, { operationId:'reissue' });
    await changeEquipment(firebase,form(),gearRows(form()),'return','',false,{operationId:'final-return'});
    const expected = {number:'M-012',issuedAt:first,pickedUpAt:third,returnedAt:last,previousNumbers:[
        {number:'M-012',pickedUpAt:first,returnedAt:second},{number:'M-998',pickedUpAt:second,returnedAt:third},
    ]};
    expect(gearRows(form())[0]).toMatchObject(expected);
    expect(gearRows(form())[1]).toMatchObject({number:'V-014',pickedUpAt:first,returnedAt:last,previousNumbers:[]});
    expect(form().participants.alpha.armoryIssuedAt).toBe(first);
    const {closedGear,closedGearByDay} = archiveClosedGear(db,form(),'0','fallback',last+1000);
    expect(gearRows(closedGear['party-1'])[0]).toMatchObject(expected);
    expect(Object.keys(closedGearByDay)).toEqual(expect.arrayContaining(['2026-12-02','2026-12-03','2026-12-04','2026-12-05']));
    expect(closedGearByDay['2026-12-01']).toBeUndefined();
});

test('recovers cached-client swaps after a timestamped swap, preserving the original armory receipt', async () => {
    seed();
    serverTimestamp.mockReturnValue(1000);
    await issueRentalGear(firebase,form(),'alpha',numbers,'first',visit);
    serverTimestamp.mockReturnValue(2000);
    await changeEquipment(firebase,form(),[gearRows(form())[0]],'swap','M-020',false,{operationId:'new-desk'});
    const current = db.group[0], mask = current.participants.alpha.rentals.m;
    Object.assign(mask,{number:'M-030',gearOperation:'older-desk'});
    current.gearHistory['older-desk'] = {action:'swap',at:3000,items:[{personKey:'alpha',unitKey:'m',
        id:mask.id,value:'mask',from:'M-020',to:'M-030'}]};
    const recovered = {number:'M-030',issuedAt:1000,pickedUpAt:3000,previousNumbers:[
        {number:'M-012',pickedUpAt:1000,returnedAt:2000},{number:'M-020',pickedUpAt:2000,returnedAt:3000},
    ]};
    expect(gearRows(form())[0]).toMatchObject(recovered);
    serverTimestamp.mockReturnValue(4000);
    await changeEquipment(firebase,form(),[gearRows(form())[0]],'return');
    expect(gearRows(form())[0]).toMatchObject({...recovered,returnedAt:4000});
});

test('an undated legacy serial stays undated until a physical movement is recorded', async () => {
    const before=form(), [legacy]=gearRows(before);
    expect(legacy.pickedUpAt).toBeNull();
    serverTimestamp.mockReturnValue(1000);
    await changeEquipment(firebase,before,[legacy],'swap','M-020');
    expect(gearRows(form())[0]).toMatchObject({pickedUpAt:1000,previousNumbers:[{number:'014',pickedUpAt:null,returnedAt:1000}]});
    db.group[1].participants[0].rentals[0].number='';
    const oldForm={...db.group[1],key:'1'};
    serverTimestamp.mockReturnValue(2000);
    await changeEquipment(firebase,oldForm,gearRows(oldForm),'assign','M-08');
    expect(gearRows(db.group[1])[0]).toMatchObject({pickedUpAt:2000,issuedAt:null,number:'M-08'});
});

test('legacy time reconstruction uses matching unit events after roster slots move and keeps unrelated items separate', () => {
    const unit = {id:'stable-unit',value:'mask',number:'N-002',issuedAt:1000,stockReleased:true,gearOperation:'w'};
    const old = {armoryVersion:1,participants:{moved:{name:'Sam',rentals:{moved:unit}}},
        gearHistory:{q:{action:'swap',at:2000,items:[{id:unit.id,value:'mask',personKey:'3',unitKey:'x',from:'N-001',to:'N-002'}]},
            w:{action:'return',at:3000,items:[{id:unit.id,value:'mask',personKey:'3',unitKey:'x',from:'N-002'}]},
            e:{action:'return',at:4000,items:[{id:'different',value:'mask',personKey:'3',unitKey:'x',from:'N-002'}]}}};
    expect(gearRows(old)[0]).toMatchObject({pickedUpAt:2000,returnedAt:3000,previousNumbers:[{number:'N-001',pickedUpAt:1000,returnedAt:2000}]});
});

test('committed Firebase server time supplies the shared pickup receipt independently of the ref device clock', async () => {
    seed();
    const serverAt = Date.UTC(2026, 11, 8, 20);
    serverTimestamp.mockReturnValue({'.sv':'timestamp'});
    runTransaction.mockImplementation(async (_, update) => {
        const proposed = update(db);
        const person = proposed.group[0].participants.alpha;
        const placeholder = {'.sv':'timestamp'};
        expect(person.armoryIssuedAt).toEqual(placeholder);
        expect(person.rentals.m.issuedAt).toEqual(placeholder);
        expect(person.rentals.m.pickedUpAt).toEqual(placeholder);
        expect(person.rentals.v.issuedAt).toEqual(placeholder);
        expect(proposed.group[0].gearHistory.confirmed.at).toEqual(placeholder);
        db = JSON.parse(JSON.stringify(proposed), (key, value) => value?.['.sv'] === 'timestamp' ? serverAt : value);
        return { committed:true, snapshot:{ child: path => ({ val: () => path.split('/').reduce((row,key) => row[key],db) }) } };
    });
    const result = await issueRentalGear(firebase,form(),'alpha',numbers,'confirmed',visit);
    expect(result).toEqual({issuedAt:serverAt,operationId:'confirmed'});
});

test('a reused catalog ID or serial in a removed renter’s history cannot return the surviving renter’s gear', () => {
    const form = { participants:{second:{rentals:[{id:'reused',value:'mask',number:'12'}]}},
        gearHistory:{old:{action:'return',at:1000,items:[{personKey:'first',unitKey:'0',value:'mask',id:'reused',from:'12'}]},
            staged:{action:'assign',at:2000,items:[{personKey:'second',unitKey:'0',value:'mask',id:'reused',to:'12'}]}}};
    expect(gearRows(form)[0]).toMatchObject({checked:false,returnedAt:null,pickedUpAt:2000});
});

test('a repair swap cannot take a promised spare and leaves the original serial and stock together', async () => {
    const now = Date.now();
    db.birthdayHolds = { party: { bookingId: 'party', start: new Date(now).toISOString(), end: new Date(now + 60000).toISOString(),
        items: [{ value: 'mask', quantity: 3 }] } };
    const first = gearRows(form())[0];
    await expect(changeEquipment(firebase, form(), [first], 'swap', '027', true)).rejects.toThrow(/birthday/i);
    expect(db.options[2].stock).toBe(3);
    expect(db.options[2].repairHolds).toBeUndefined();
    expect(db.group[0].participants.a.rentals.mask.number).toBe('014');
});

test('a later birthday cannot pick up the only kit early while another party still has a claim on it', async () => {
    jest.spyOn(Date, 'now').mockReturnValue(Date.parse('2026-11-28T20:30:00Z'));
    try {
        seed();
        db.options.m.max = 1;
        Object.assign(db.group[0], { checkInGroup: { id: 'late', date: visit.date }, birthdayHoldId: 'late' });
        db.birthdayHolds = {
            early: { bookingId: 'early', groupId: 'early', start: '2026-11-28T20:00:00Z', end: '2026-11-28T22:00:00Z',
                items: [{ value: 'mask', quantity: 1, claimed: 0 }] },
            late: { bookingId: 'late', groupId: 'late', start: '2026-11-29T00:00:00Z', end: '2026-11-29T02:00:00Z',
                items: [{ value: 'mask', quantity: 1, claimed: 1 }] },
        };
        // This test starts after the Companion has confirmed the booking.
        jest.spyOn(birthdayVerification, 'readBirthdayGroupProof').mockResolvedValue({
            bookingId: 'late', groupId: 'late', date: visit.date, revision: 'verified',
        });
        db.birthdayHolds.late.revision = 'verified';
        const previous = db;
        await expect(issueRentalGear(firebase, form(), 'alpha', numbers, 'early-try', visit, db.birthdayHolds)).rejects.toThrow(/birthday|reserved/i);
        expect(db).toBe(previous);
        delete db.birthdayHolds.early;
        await issueRentalGear(firebase, form(), 'alpha', numbers, 'after-release', visit, db.birthdayHolds);
        expect(db.group[0].participants.alpha.armoryIssueId).toBe('after-release');
        expect(db.options.m.stock).toBe(1);
    } finally { jest.restoreAllMocks(); }
});

test('a changed receipt blocks an open pickup and item number assignment without changing stock', async () => {
    seed();
    const selected = form();
    expect(isArmoryReady(selected,'alpha')).toBe(true);
    db.group[0] = {...db.group[0],transaction:'T-25'};
    expect(isArmoryReady(form(),'alpha')).toBe(false);
    const before = db;
    await expect(issueRentalGear(firebase,selected,'alpha',numbers,'hold-changed',visit)).rejects.toThrow(/deposit hold/);
    await expect(changeEquipment(firebase,selected,[gearRows(selected)[0]],'assign','M-012')).rejects.toThrow(/deposit hold/);
    expect(db).toBe(before);
});

test('pickup and item numbering recheck the live booking proof even if a hold exists', async () => {
    seed();
    db.group[0] = {...db.group[0],hostedCardVersion:1,verifiedCard:{provider:'square',consentVersion:'rental-v1',confirmedBy:'staff',
        confirmedAt:1234,reference:'T-24',live:true,brand:'VISA',last4:'0136',
        createRequestId:db.group[0].createRequestId,proofId:'A'.repeat(43)}};
    const selected = form();
    expect(isArmoryReady(selected,'alpha')).toBe(true);
    delete db.group[0].verifiedCard;
    expect(isArmoryReady(form(),'alpha')).toBe(false);
    const before = db;
    await expect(issueRentalGear(firebase,selected,'alpha',numbers,'card-changed',visit)).rejects.toThrow(/card setup/);
    await expect(changeEquipment(firebase,selected,[gearRows(selected)[0]],'assign','M-012')).rejects.toThrow(/card setup/);
    expect(db).toBe(before);
});

test('final physical return requests cleanup in the stock transaction, even before the timestamp resolves', async () => {
    seed();
    db.group[0] = {...db.group[0],size:1,hostedCardVersion:1,verifiedCard:{provider:'square',consentVersion:'rental-v1',
        confirmedBy:'staff',confirmedAt:1234,reference:'T-24',live:true,brand:'VISA',last4:'0136',
        createRequestId:db.group[0].createRequestId,proofId:'A'.repeat(43)}};
    const selected = form();
    await issueRentalGear(firebase,selected,'alpha',numbers,'hosted-pickup',visit);
    const [mask,vest] = gearRows(form());
    await changeEquipment(firebase,form(),[mask],'return','',false,{condition:'clean'});
    expect(form()).not.toHaveProperty('cardCleanupRequested');
    serverTimestamp.mockReturnValueOnce({'.sv':'timestamp'});
    await changeEquipment(firebase,form(),[vest],'return','',false,{condition:'clean'});
    expect(db.options.v.stock).toBe(0);
    expect(form()).toMatchObject({complete:true,cardCleanupRequested:true,verifiedCard:selected.verifiedCard});
    expect(form()).not.toHaveProperty('cardCleanupStatus');
    expect(isArmoryReady(form(),'alpha')).toBe(false);
    await expect(issueRentalGear(firebase,selected,'alpha',numbers,'late-pickup',visit)).rejects.toThrow(/returned/);
    await expect(changeEquipment(firebase,selected,[mask],'assign','M-09')).rejects.toThrow(/returned/);
});

test('waiting renters, unissued units, spare reservations and missing return evidence retain the card', () => {
    const unit = {checked:true,stockReleased:true,issuedAt:100,returnedAt:200,number:'123'};
    const done = {armoryIssuedAt:100,rentals:[null,unit]};
    const group = {hostedCardVersion:1,size:2,complete:true,participants:[null,done,done]};
    expect(allHostedGearReturned(group)).toBe(true);
    for (const change of [{size:3}, {complete:false}, {available:[{quantity:1}]}, {hostedCardVersion:null},
        {participants:[done, {name:'Waiting'}]}, {participants:[done, {armoryIssuedAt:100,rentals:[]}]}]) {
        expect(allHostedGearReturned({...group,...change})).toBe(false);
    }
    for (const change of [{checked:false}, {stockReleased:false}, {issuedAt:0}, {returnedAt:undefined}, {number:''}]) {
        expect(allHostedGearReturned({...group,participants:[done,{...done,rentals:[unit,{...unit,...change}]}]})).toBe(false);
    }
});

async function issueForReview() {
    seed();
    db.group[0] = {...db.group[0],size:1,hostedCardVersion:1,verifiedCard:{provider:'square',consentVersion:'rental-v1',
        confirmedBy:'staff',confirmedAt:1234,reference:'T-24',live:true,brand:'VISA',last4:'0136',
        createRequestId:db.group[0].createRequestId,proofId:'A'.repeat(43)}};
    await issueRentalGear(firebase,form(),'alpha',numbers,'review-pickup',visit);
    return gearRows(form());
}
test('a missing report keeps equipment reserved and the card active even if later found', async () => {
    const [mask] = await issueForReview();
    const incident = {condition:'missing',operationId:'first',reason:'Missing after check-in'};
    await expect(changeEquipment(firebase,form(),[mask],'return')).rejects.toThrow(/condition/);
    await changeEquipment(firebase,form(),[mask],'missing','',false,incident);
    await changeEquipment(firebase,form(),[mask],'missing','',false,incident);
    expect(form().rentalIssue).toMatchObject({operationId:'first',kind:'missing',status:'open',reason:incident.reason});
    expect(gearRows(form())[0]).toMatchObject({operation:'first',missing:true,physicallyIssued:true,checked:false});
    expect(db.options.m.stock).toBe(1);
    expect(heldCount(db.group,db.options.m)).toBe(1);
    await expect(changeEquipment(firebase,form(),[gearRows(form())[0]],'swap','M-03',false,{condition:'clean'})).rejects.toThrow(/missing/);
    await changeEquipment(firebase,form(),gearRows(form()),'return','',false,{condition:'clean'});
    expect(db.options.m.stock).toBe(0);
    expect(gearRows(form())[0].missing).toBe(false);
    expect(form().cardCleanupRequested).toBeUndefined();
    expect(form().rentalIssue.operationId).toBe('first');
});

test('damaged swaps and returns share an open review and keep each damaged unit in inspection', async () => {
    const [mask,vest] = await issueForReview();
    const damaged = {condition:'damaged',reason:'Broken strap'};
    await expect(changeEquipment(firebase,form(),[mask,vest],'return','',true,damaged)).rejects.toThrow(/one at a time/);
    await changeEquipment(firebase,form(),[mask],'swap','M-02',true,{...damaged,operationId:'swap1'});
    expect(form().rentalIssue).toMatchObject({kind:'damage',operationId:'swap1'});
    expect(db.options.m.stock).toBe(2);
    await changeEquipment(firebase,form(),[gearRows(form())[0]],'return','',false,{condition:'clean'});
    await changeEquipment(firebase,form(),[vest],'return','',true,{...damaged,operationId:'return1'});
    expect(form().rentalIssue).toMatchObject({kind:'damage',operationId:'return1'});
    expect(db.options.m.stock).toBe(1);
    expect(db.options.v.stock).toBe(1);
    expect(db.options.v.repairHolds.return1.number).toBe(vest.number);
    expect(form().gearHistory.swap1.condition).toBe('damaged');
    expect(form().gearHistory.return1.needsRepair).toBe(true);
    expect(form().cardCleanupRequested).toBeUndefined();
});

test('manager write-offs count toward closure without recording a physical return', async () => {
    const [mask,vest] = await issueForReview();
    await changeEquipment(firebase,form(),[mask],'missing','',false,{condition:'missing',reason:'Unaccounted for',operationId:'loss1'});
    // Simulate the manager-only server resolution.
    const current=db.group[0];
    delete current.rentalIssue;
    Object.assign(current.participants.alpha.rentals.m,{lostAt:Date.now(),lossResolutionId:'loss1',checked:true,stockReleased:true});
    current.issueResolutions = {loss1:{decision:'waived',at:Date.now(),manager:'manager-id'}};
    db.options.m.max--;
    db.options.m.stock--;
    await changeEquipment(firebase,form(),[vest],'return','',false,{condition:'clean'});
    expect(form().cardCleanupRequested).toBe(true);
    const receipt = archiveClosedGear(db,form(),'0','fallback',Date.now()).closedGear['party-1'];
    expect(receipt.participants.alpha.rentals.m).toMatchObject({lostAt:expect.any(Number),lossResolutionId:'loss1'});
    expect(gearRows(receipt)[0].returnedAt).toBeNull();
    expect(receipt.issueResolutions.loss1.manager).toBe('manager-id');
});
