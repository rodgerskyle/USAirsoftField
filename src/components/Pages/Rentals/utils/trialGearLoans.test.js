import { runTransaction } from 'firebase/database';
import { availableDeskUnits } from './birthdayHolds';
import { changeEquipment, gearRows, heldCount, issueRentalGear } from './rentalGear';
import { issueTrialGear, returnTrialGear } from './trialGearLoans';

jest.mock('firebase/database', () => ({ runTransaction: jest.fn(), serverTimestamp: () => Date.now() }));

const morning = Date.parse('2030-06-05T10:00:00-07:00');
const uid = 'desk-staff';
const firebase = { rentals: () => 'rentals', auth: { currentUser: { uid } } };
const mask = { value: 'mask', number: 'M-010' };
const vest = { value: 'vest', number: 'V-002' };
const loanId = 'tryout-one';
let desk;

function snapshot(value) {
    return { val: () => value, exists: () => value != null,
        child: path => snapshot(path.split('/').reduce((node, key) => node?.[key], value)) };
}

function issue(items = [mask, vest], operationId = loanId, borrower = 'Jamie') {
    return issueTrialGear({firebase, uid, items, borrower, operationId});
}

function takeBack(loan, itemKeys, operationId = 'return-one', staff = uid) {
    return returnTrialGear({firebase, uid:staff, loan, itemKeys, operationId});
}

function activeRental() {
    return { name: 'Existing rental', createRequestId:'paid-one', complete:true, armoryVersion:1, activatedAt:morning-60000,
        participants:{ guest:{ name:'Lee', ref:'renter-lee', waiverProof:{
            status:'signed', ref:'current-waiver', signedAt:morning-60000, expiresAt:morning+86400000,
        }, rentals:{ first:{ id:'reserved-unit', value:'mask', label:'Mask', number:'' } } } } };
}

beforeEach(() => {
    jest.useFakeTimers().setSystemTime(morning);
    jest.clearAllMocks();
    firebase.auth.currentUser = {uid};
    desk = {options:{ mask:{value:'mask',label:'Mask',max:3,stock:0}, vest:{value:'vest',label:'Vest',max:2,stock:0} }};
    runTransaction.mockImplementation(async (path, update, config) => {
        expect(path).toBe('rentals');
        expect(config?.applyLocally).toBe(false);
        expect(update(null)).toBeUndefined();
        const updated = update(desk);
        if (updated !== undefined) desk = updated;
        return {committed:updated !== undefined, snapshot:snapshot(desk)};
    });
});
afterEach(() => jest.useRealTimers());

test('records one multi-item trial with just a borrower label, item numbers and staff, and reserves each unit until its return', async () => {
    await issue();
    const loan = desk.trialLoans[loanId];
    expect(loan).toMatchObject({id:loanId, borrower:'Jamie', day:'2030-06-05', issuedBy:uid, issuedAt:morning});
    expect(Object.values(loan.items)).toMatchObject([mask, vest]);
    expect(desk.group).toBeUndefined();
    expect(desk.options.mask.stock).toBe(1);
    expect(desk.options.vest.stock).toBe(1);
    expect(heldCount(desk.group, desk.options.mask)).toBe(1);
    expect(availableDeskUnits(desk, desk.options.mask)).toBe(2);

    // Unreturned loans remain available to the next day's shift to check back in.
    jest.setSystemTime(morning+86400000);
    const [maskKey, vestKey] = Object.keys(loan.items);
    await takeBack(loan, [maskKey]);
    expect(desk.options.mask.stock).toBe(0);
    expect(desk.options.vest.stock).toBe(1);
    const partial = desk.trialLoans[loanId];
    expect(partial.items[maskKey]).toMatchObject({returnedAt:Date.now(), returnedBy:uid});
    expect(partial.items[vestKey].returnedAt).toBeFalsy();
    await takeBack(loan, [maskKey]);  // Same request after the response was lost.
    expect(desk.options.mask.stock).toBe(0);
    await takeBack(partial, [vestKey], 'return-last');
    expect(desk.trialLoans?.[loanId]).toBeUndefined();
    expect(desk.options.vest.stock).toBe(0);
    expect(heldCount(desk.group, desk.options.vest)).toBe(0);
    expect(desk.trialLoanReceipts[loanId].items[vestKey]).toMatchObject({returnedBy:uid, returnedAt:Date.now()});
    await takeBack(partial, [vestKey], 'return-last');
    expect(desk.options.vest.stock).toBe(0);
    await issue([mask], 'second-loan', 'Parent at check-in');
    expect(desk.options.mask.stock).toBe(1);
});

test('a second tablet cannot issue the same tag or reserve the final unit twice', async () => {
    desk.options.mask.max=1;
    const attempts = await Promise.allSettled([issue([mask]), issue([{...mask, number:'m-011'}], 'another-id')]);
    expect(attempts.filter(row=>row.status==='fulfilled')).toHaveLength(1);
    expect(Object.keys(desk.trialLoans)).toEqual([loanId]);
    expect(desk.options.mask.stock).toBe(1);
    await issue([mask]);
    expect(desk.options.mask.stock).toBe(1);
    await expect(issue([vest],loanId)).rejects.toThrow();
    desk.options.mask.max=5;
    await expect(issue([vest,{...mask,number:'m-010'}], 'new-loan')).rejects.toThrow();
    expect(desk.options.vest.stock).toBe(0);
    expect(Object.keys(desk.trialLoans)).toEqual([loanId]);
});

test('paid pickup and swaps respect free loan tags, and trial issue respects paid and repair tags', async () => {
    const form = activeRental();
    desk.group={party:form};
    desk.options.mask.stock=1;
    await issue([mask]);
    const selected = {...form,key:'party'};
    const giveRental = number => issueRentalGear(firebase,selected,'guest',{first:number},'paid-handoff');
    await expect(giveRental(' m-010 ')).rejects.toThrow();
    expect(desk.group.party.participants.guest.armoryIssuedAt).toBeUndefined();
    await giveRental('M-012');
    const checkedOut = {...desk.group.party,key:'party'};
    await expect(changeEquipment(firebase,checkedOut,gearRows(checkedOut),'swap','m-010')).rejects.toThrow();
    await expect(issue([{value:'mask',number:'m-012'}],'second-loan')).rejects.toThrow();
    expect(desk.options.mask.stock).toBe(2);
    desk.options.mask.max=5;
    desk.options.mask.stock=3;
    desk.options.mask.repairHolds={cracked:{number:'M-013'}};
    await expect(issue([{value:'mask',number:'m-013'}],'repair-loan')).rejects.toThrow();
    expect(desk.options.mask.stock).toBe(3);
});

test('counts reserved rental units even when the recorded count is stale and keeps gear promised to an overlapping birthday', async () => {
    desk.options.mask.max=3;
    desk.group={party:activeRental()};
    desk.birthdayHolds={later:{bookingId:'later', start:'2030-06-05T11:00:00-07:00', end:'2030-06-05T17:00:00-07:00',
        items:[{value:'mask',label:'Mask',quantity:2,claimed:0}]}};
    await expect(issue([mask])).rejects.toThrow();
    expect(desk.options.mask.stock).toBe(0);
    expect(desk.trialLoans).toBeUndefined();
    delete desk.birthdayHolds;
    await issue([mask]);
    expect(desk.options.mask.stock).toBe(2);
    expect(availableDeskUnits(desk,desk.options.mask)).toBe(1);
    const loan=desk.trialLoans[loanId];
    await takeBack(loan,Object.keys(loan.items));
    expect(desk.options.mask.stock).toBe(1);
});

test('an expired staff session cannot issue or accept a return', async () => {
    firebase.auth.currentUser=null;
    await expect(issue()).rejects.toThrow();
    expect(desk.trialLoans).toBeUndefined();
    firebase.auth.currentUser={uid};
    await issue();
    const loan=desk.trialLoans[loanId];
    await expect(takeBack(loan,Object.keys(loan.items),'bad-return','another-staff-user')).rejects.toThrow();
    expect(desk.trialLoans[loanId]).toEqual(loan);
    expect(desk.options.mask.stock).toBe(1);
});

test('rejects repeated tags in one handout and leaves the other item open on a stale return-all', async () => {
    await expect(issue([mask,{...mask, number:'m-010'}])).rejects.toThrow();
    expect(desk.options.mask.stock).toBe(0);
    expect(desk.trialLoans).toBeUndefined();
    await issue();
    const loan = desk.trialLoans[loanId];
    const [first, second] = Object.keys(loan.items);
    await takeBack(loan, [first], 'first-tablet');
    await expect(takeBack(loan, [first, second], 'second-tablet')).rejects.toThrow();
    expect(desk.options.vest.stock).toBe(1);
    expect(desk.trialLoans[loanId].items[second].returnedAt).toBeFalsy();
});
