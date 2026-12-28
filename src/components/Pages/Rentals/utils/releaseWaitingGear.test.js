import { runTransaction, serverTimestamp } from 'firebase/database';
import { heldCount } from './rentalGear';
import { armoryQueue } from './armoryQueue';
import { rentalFieldDay } from './rentalActivation';
import { canReleaseWaitingGear, releaseWaitingGear, waitingGear } from './releaseWaitingGear';

jest.mock('firebase/database', () => ({ runTransaction: jest.fn(), serverTimestamp: jest.fn() }));
const uid = 'desk-staff';
const firebase = { rentals: () => 'rentals', auth: {currentUser: {uid}} };
const at = Date.now();
const date = rentalFieldDay();
const unit = (id, value = 'mask') => ({ id, value, number: '', checked: false });
const request = (quantity, value = 'mask') => ({ value, quantity });
const person = () => ({
    name: 'Sam', ref: 'member-A', groupId: 'group', groupEntryId: 'entry', date,
    waiverProof: {status:'signed',ref:'waiver',signedAt:at-100000,expiresAt:at+86400000},
    requestedItems: [request(2), request(1, 'vest')], approvedGearRequest: 'reviewed',
    rentals: { 0: unit('one'), 6: unit('two'), 9: unit('vest1', 'vest') },
});
let db;
const current = () => db.group[3];
const form = () => ({ ...current(), key: '3' });
const release = (review = form(), op = 'operation-1') => releaseWaitingGear(firebase, review, '7', op, uid);
const apply = update => {
    const next = update(db);
    if (next !== undefined) db = next;
    return {committed:next !== undefined};
};
beforeEach(() => {
    serverTimestamp.mockReturnValue(at);
    firebase.auth.currentUser = {uid};
    db = {
        group: {
            3: {
                name: 'Team', createRequestId: 'request', transaction: 'R17', complete: true, armoryVersion: 1,
                size: 2, checkInGroup: {id:'group',date}, playDate: date,
                depositHold: {reference:'R17',confirmedBy:'desk',confirmedAt:at-5000},
                participants: {
                    7: person(),
                    12: {name:'Sam',ref:'member-B',armoryIssuedAt:at-1000,
                        rentals:[{ ...unit('other'), number:'05', issuedAt:at-1000 }]},
                },
                available: {extra:unit('extra')},
            },
            5: {name:'Another visit', available:[unit('different')]},
        },
        options: {
            masks: {value:'mask',stock:7,max:20,repairHolds:{a:{number:'1'}},trialHolds:{b:{number:'2'}}},
            vests: {value:'vest',stock:'1',max:4},
        },
    };
    runTransaction.mockImplementation(async (path, update, options) => {
        expect(path).toBe('rentals');
        expect(options.applyLocally).toBe(false);
        expect(update(null)).toBeUndefined();
        return apply(update);
    });
});

test('releases only unissued units and leaves the other sparse slots, identity, receipt, hold and extras alone', async () => {
    const before = db;
    const original = person();
    const selected = form();
    const items = waitingGear(selected, '7');
    expect(items.map(item => item.id)).toEqual(['one','two','vest1']);
    await release(selected);
    const kept = current().participants[7];
    expect(kept).toEqual({
        name:original.name,ref:original.ref,groupId:'group',groupEntryId:'entry',date,waiverProof:original.waiverProof,
        waitingReleases:{'operation-1':{at,by:uid,items}},
    });
    expect(current()).toEqual({...before.group[3], participants:{7:kept,12:before.group[3].participants[12]}});
    expect(db.group[5]).toBe(before.group[5]);
    expect(db.options.masks).toEqual({...before.options.masks,stock:5});
    expect(db.options.vests.stock).toBe(0);
    expect(heldCount(db.group,db.options.masks)).toBe(5);
    expect(canReleaseWaitingGear(form(),7)).toBe(false);
    expect(armoryQueue([form()],{players:[],date}).cards.map(card=>card.person.personKey)).toEqual(['12']);
    current().participants[7] = Object.fromEntries(Object.entries(kept).reverse());
    const once = db;
    await release(selected);
    expect(db).toBe(once);
    await expect(release(selected,'another')).rejects.toThrow(/changed/);
    expect(db).toBe(once);
});

test.each([false, true])('resolves shared units in roster order without taking a second waiting guest’s gear (complete = %s)', async complete => {
    current().complete = complete;
    current().participants = { 1:{name:'Early',requestedItems:[request(1)]}, 7:person(), 9:{name:'Late',requestedItems:[request(1)]} };
    delete current().participants[7].rentals;
    current().available = { 2:unit('early'), 4:unit('one'), 5:unit('vest1','vest'), 8:unit('two'), 16:unit('late') };
    const early = current().participants[1];
    expect(waitingGear(form(),7).map(item=>item.id)).toEqual(['one','two','vest1']);
    await release();
    expect(current().available).toEqual({2:unit('early'),16:unit('late')});
    expect(current().participants[1]).toBe(early);
    expect(waitingGear(form(),9)).toEqual([unit('late')]);
    expect(current().complete).toBe(complete);
    expect(db.options.masks.stock).toBe(5);
    expect(db.options.vests.stock).toBe(0);
});

test('refuses an ambiguous draft with insufficient stock for all requested guests', async () => {
    const before = db;
    current().complete = false;
    current().participants = {7:{name:'Sam',requestedItems:[request(1)]},9:{name:'Late',requestedItems:[request(1)]}};
    expect(waitingGear(form(),7)).toEqual([]);
    await expect(release()).rejects.toThrow(/changed/);
    expect(db).toBe(before);
});

test('a mixed allocation releases its assigned slot and one shared unit, retaining the other reservation', async () => {
    const mask = {value:'mask'};
    current().participants = {
        7: {name:'Sam',requestedItems:[request(2)],rentals:{a:unit('allocated')}},
        9: {name:'Late',requestedItems:[request(1)]},
    };
    current().available = {2:mask,7:mask};
    await release();
    expect(current().available).toEqual({7:mask});
    expect(waitingGear(form(),9)).toEqual([mask]);
    expect(current().participants[7].waitingReleases['operation-1'].items).toHaveLength(2);
    expect(db.options.masks.stock).toBe(5);
});

test('allows a staged number on a modern solo rental, retaining the verified card and payment record', async () => {
    const rental = current();
    delete rental.checkInGroup;
    rental.size=1;
    rental.hostedCardVersion=1;
    rental.verifiedCard = {provider:'square', proofId:'proof'};
    rental.participants = [null, null, person()];
    rental.participants[2].rentals[6] = {...unit('two'), number:'12', gearOperation:'staged'};
    rental.gearHistory={staged:{action:'assign',items:[{personKey:'2',unitKey:'6',id:'two'}]}};
    expect(canReleaseWaitingGear(form(), 2)).toBe(true);
    await releaseWaitingGear(firebase, form(), '2', 'operation-2', uid);
    expect(current().participants[2].waitingReleases['operation-2'].items[1]).toMatchObject({number:'12'});
    expect(current().verifiedCard).toEqual(rental.verifiedCard);
    expect(current().cardCleanupRequested).toBeUndefined();
    expect(current().participants).toHaveLength(3);
});

test.each([
    ['issued', {issuedAt:at}], ['picked up',{pickedUpAt:at}], ['returned',{returnedAt:at}],
    ['lost',{lostAt:at}], ['checked',{checked:true}], ['released',{stockReleased:true}],
    ['previous numbers',{previousNumbers:[{number:'13'}]}], ['unknown operation',{gearOperation:'unknown'}],
])('rejects the whole request when one item is %s', async (_, fields) => {
    const before = db;
    Object.assign(current().participants[7].rentals[6],fields);
    expect(waitingGear(form(),7)).toEqual([]);
    await expect(release()).rejects.toThrow(/changed/);
    expect(db).toBe(before);
});

test.each([
    ['a previous handout', row=>{ row.participants[7].armoryIssuedAt=at; }],
    ['a linked handoff', row=>{ row.participants[7].armoryAdmission={playerId:'player'}; }],
    ['an older numbered rental', row=>{ delete row.armoryVersion; row.participants[7].rentals[0].number='A22'; }],
    ['a historic issue from a reindexed slot', row=>{ row.gearHistory={op:{action:'issue',items:[{personKey:'3',id:'one'}]}}; }],
    ['an outstanding damage review', row=>{ row.rentalIssue={id:'review'}; }],
    ['a closing card', row=>{ row.cardCleanupRequested=true; }],
    ['a closed rental', row=>{ row.returned=true; }],
])('protects %s', (_, change) => {
    change(current());
    expect(canReleaseWaitingGear(form(), 7)).toBe(false);
});

test.each([
    ['gear handed out', row=>{ row.participants[7].armoryIssuedAt=at; }],
    ['another same-name renter', row=>{ row.participants[7].ref='different'; }],
    ['the same quantity on a different reservation', row=>{ row.participants[7].rentals[0].id='another'; }],
    ['a reused booking slot', row=>{ row.createRequestId='replacement'; }],
    ['a new receipt', row=>{ row.transaction='replacement'; }],
    ['a draft was activated', row=>{ row.complete=false; }],
])('aborts a server retry after %s',async (_, change)=>{
    const before = db;
    const selected = JSON.parse(JSON.stringify(form()));
    runTransaction.mockImplementationOnce(async (_, update)=>{
        expect(update(db).options.masks.stock).toBe(5);
        change(current());
        return apply(update);
    });
    await expect(release(selected)).rejects.toThrow(/changed/);
    expect(db).toBe(before);
    expect(db.options.masks.stock).toBe(7);
});

test('an old retry cannot release identical items allocated to the same person later', async () => {
    const review=form();
    await release(review);
    current().participants[7]={...current().participants[7],...person()};
    db.options.masks.stock=7;
    db.options.vests.stock=1;
    const before=db;
    await expect(release(review)).rejects.toThrow(/changed/);
    await expect(release(review,'different')).rejects.toThrow(/changed/);
    expect(db).toBe(before);
});

test('a calendar booking keeps its promised quantity and another guest’s fulfilled claim',async()=>{
    const row=current();
    row.birthdayHoldId='party';
    row.birthdayHoldInstance='party-id';
    row.birthdayClaims=[{value:'mask',quantity:3}];
    db.birthdayHolds={party:{bookingId:'party',groupId:'group',instance:'party-id',start:at,end:at+3600000,
        items:[{value:'mask',quantity:3,claimed:3}]}};
    await release();
    expect(db.birthdayHolds.party.items[0]).toMatchObject({quantity:3,claimed:1});
    expect(current().birthdayClaims).toEqual([{value:'mask',quantity:1}]);
    expect(db.options.masks.stock).toBe(5);
});

test('a short inventory count never consumes another open rental, trial or repair hold',async()=>{
    db.options.masks.stock=6;
    await release();
    expect(db.options.masks.stock).toBe(5);
});

test('auth changes and duplicate inventory types both block release', async()=>{
    const before=db;
    firebase.auth.currentUser = {uid:'someone-else'};
    await expect(release()).rejects.toThrow(/Sign in/);
    firebase.auth.currentUser = {uid};
    db.options.extra={value:'mask',stock:1};
    await expect(release()).rejects.toThrow(/catalog/);
    expect(db).toBe(before);
});
