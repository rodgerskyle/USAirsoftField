import { runTransaction } from 'firebase/database';
import {
    applyBirthdayRentalChange, assertBirthdayCapacity, availableBirthdayUnits, availableDeskUnits,
    beginBirthdayCalendarChange, finishBirthdayCalendarChange, releaseBirthdayHold, releaseUnissuedBirthdayClaim, saveBirthdayHold,
} from './birthdayHolds';

jest.mock('firebase/database', () => ({runTransaction: jest.fn()}));
const day = '2030-06-07';
const nextDay = '2030-06-08';
const at = (hour, date = day) => date + 'T' + hour + ':00:00-07:00';
const now = Date.parse(at('09'));
const option = {value: 'kit', label: 'Rental kits', max: 10, stock: 0};
const empty = {options: {k: option}};
const hold = (id, start, end, quantity = 6) => ({bookingId: id, title: id, start, end, groupId: 'group-' + id,
    revision: 'r-' + id, items: [{value: 'kit', label: 'Rental kits', requested: quantity, quantity, claimed: 0}]});
const a = hold('a', at('10'), at('12'));
const b = hold('b', at('12'), at('14'));
const c = hold('c', at('11'), at('13'), 2);
const availability = (desk, start, end) => availableBirthdayUnits(desk, desk.options.k, {start, end, now});
const units = n => Array.from({length: n}, (_, i) => ({value: 'kit', id: 'unit-' + i}));
const form = n => ({createRequestId:'request', checkInGroup:{id:'group-a', date:day}, available: units(n)});
let saved;
beforeEach(() => {
    saved = empty;
    runTransaction.mockImplementation(async (ref, change) => {
        change(null);
        const next = change(saved);
        if (next !== undefined) saved = next;
        return {committed: next !== undefined};
    });
});

test('uses maximum concurrent reservations across the window and treats touching slots separately', () => {
    const desk = {...empty, birthdayHolds:{a,b,c}};
    expect(availability(desk, at('09'), at('15'))).toBe(2);
    expect(availability(desk, at('13'), at('14'))).toBe(4);
    expect(availability(desk, at('14'), at('15'))).toBe(10);
    expect(availableDeskUnits(desk, option, {now})).toBe(2);
    expect(availableDeskUnits(desk, option, {now: Date.parse(at('09','2030-06-06'))})).toBe(10);
});

test('accounts for current physical, legacy quantities, unknown recorded stock and repair downtime at most once', () => {
    const catalog = {...option, stock:6, repairHolds:{broken:{number:'22'}}};
    const desk = {options:{k:catalog}, group:{r:{available:[{value:'kit',amount:3}]}}};
    expect(availability(desk, at('10'), at('11'))).toBe(4);
    expect(availability(desk, at('10',nextDay), at('11',nextDay))).toBe(9);
});

test('room covers the entire Pacific field day on the spring clock change', () => {
    const march = Date.parse('2030-03-10T00:10:00-08:00');
    const desk = {options:{k:{...option,stock:1}}};
    expect(availableBirthdayUnits(desk, desk.options.k, {start:'2030-03-10T23:59:00-07:00',end:'2030-03-11T00:00:00-07:00',now:march})).toBe(9);
    expect(availableBirthdayUnits(desk, desk.options.k, {start:'2030-03-11T00:00:00-07:00',end:'2030-03-11T01:00:00-07:00',now:march})).toBe(10);
});

test('only the linked party consumes its promise and stock changes once, including assignment, edits and return', () => {
    const original = {...empty, birthdayHolds:{a:{...a,items:[{...a.items[0],quantity:8} ]}}};
    const proposal = {...original, options:{k:{...option,stock:4}},group:{r:form(4)}};
    const linked = applyBirthdayRentalChange(original, proposal, 'r', now);
    expect(linked.birthdayHolds.a.items[0].claimed).toBe(4);
    expect(linked.options.k.stock).toBe(4);
    expect(availability(linked, at('10'), at('11'))).toBe(2);
    const reduced = applyBirthdayRentalChange(linked,{...linked,options:{k:{...option,stock:3}},group:{r:{...linked.group.r,available:units(3)}}},'r',now);
    expect(reduced.birthdayHolds.a.items[0].claimed).toBe(3);
    const discarded = releaseUnissuedBirthdayClaim(reduced,{...reduced,options:empty.options,group:{}},'r',now);
    expect(discarded.birthdayHolds.a.items[0].claimed).toBe(0);
    const returned = {...linked, options:empty.options, group:{}};
    expect(availability(returned, at('10'), at('11'))).toBe(6);
    const walkOn = {...proposal, group:{r:{available:units(4)}}};
    expect(() => applyBirthdayRentalChange(original, walkOn, 'r', now)).toThrow(/reserved/);
});

test('handed out early means occupied immediately, and future holds are never converted into physical stock early', () => {
    const desk = {...empty, birthdayHolds:{a}, group:{r:{...form(0), participants:[{armoryIssuedAt:now, rentals:[{value:'kit',number:'5',pickedUpAt:now}]}]}}};
    expect(availability(desk, at('09'), at('10'))).toBe(9);
    const future = {...empty,birthdayHolds:{a: {...a,start:at('10',nextDay),end:at('12',nextDay)}}};
    const rental = {...form(1),checkInGroup:{id:a.groupId,date:nextDay}};
    expect(() => applyBirthdayRentalChange(future,{...future,group:{r:rental}},'r',now)).toThrow(/field day/);
    expect(availableDeskUnits(future,option,{groupId:a.groupId,date:nextDay,now})).toBe(0);
});

test('partial and zero commitments retain requested counts and reject stale writes or overlapping shortages', async () => {
    await saveBirthdayHold('desk', {...a, guestRequestsAtConfirmation:8,items:[{value:'kit',requested:8,quantity:6}]});
    const original = saved.birthdayHolds.a;
    expect(original.items[0]).toMatchObject({requested:8,quantity:6,claimed:0});
    await expect(saveBirthdayHold('desk', {...b,start:at('11')}, null)).rejects.toThrow(/not enough/i);
    await expect(releaseBirthdayHold('desk','a','stale')).rejects.toThrow(/changed/);
    await saveBirthdayHold('desk',{...a,items:[{value:'kit',requested:8,quantity:0}]},original.revision);
    expect(saved.birthdayHolds.a.items[0]).toMatchObject({requested:8,quantity:0});
});

test('a move reserves both windows until calendar commit; concurrent walk-ons and other birthday edits respect the destination', async () => {
    saved = {...empty,birthdayHolds:{a,b}};
    const command = {bookingId:'a',operationId:'change',oldBooking:a,newBooking:{...a,start:at('13'),end:at('15')}};
    await expect(beginBirthdayCalendarChange('desk',command)).rejects.toThrow(/original rental hold/);
    expect(saved.birthdayCalendarGuards).toBeUndefined();
    command.newBooking = {...a,start:at('15'),end:at('17')};
    await beginBirthdayCalendarChange('desk',command);
    expect(availability(saved,at('10'),at('12'))).toBe(4);
    expect(availability(saved,at('15'),at('17'))).toBe(4);
    const blocked = {...saved, options:{k:{...option,stock:6}},group:{newWalkOn:{available:units(6)}}};
    expect(() => assertBirthdayCapacity(saved,blocked,now)).toThrow(/reserved/);
    await expect(saveBirthdayHold('desk',a,a.revision)).rejects.toThrow(/changed/);
    await finishBirthdayCalendarChange('desk',{...command,committed:true});
    expect(availability(saved,at('10'),at('12'))).toBe(10);
    expect(saved.birthdayHolds.a.start).toBe(new Date(at('15')).toISOString());
    await expect(saveBirthdayHold('desk',a,'change')).rejects.toThrow(/changed/);
});

test('cancelling preserves gear on issued forms, while rollback retains the original reservation', async () => {
    saved = applyBirthdayRentalChange({...empty,birthdayHolds:{a}},
        {...empty,birthdayHolds:{a}, options:{k:{...option,stock:3}},group:{r:{...form(0),participants:[{armoryIssuedAt:now,rentals:units(3).map((unit,index) =>
            ({...unit,number:String(index+1),pickedUpAt:now}))}]}}},'r',now);
    const change = {bookingId:'a',operationId:'cancel',oldBooking:a,newBooking:null};
    await expect(beginBirthdayCalendarChange('desk',{...change,newBooking:b})).rejects.toThrow(/allocated/);
    await beginBirthdayCalendarChange('desk',change);
    await finishBirthdayCalendarChange('desk',{...change,committed:false});
    expect(saved.birthdayHolds.a.items[0].quantity).toBe(6);
    await beginBirthdayCalendarChange('desk',{...change,operationId:'cancel2'});
    await finishBirthdayCalendarChange('desk',{...change,operationId:'cancel2',committed:true});
    expect(saved.birthdayHolds.a).toBeUndefined();
    expect(saved.group.r.participants[0].rentals).toHaveLength(3);
    expect(saved.options.k.stock).toBe(3);
    await expect(saveBirthdayHold('desk',a)).rejects.toThrow(/changed/);
});


test('releasing a promise keeps staged stock tied to its original slot and cancellation can subsequently free it', async () => {
    saved = applyBirthdayRentalChange({...empty,birthdayHolds:{a}},
        {...empty,birthdayHolds:{a},options:{k:{...option,stock:3}},group:{r:form(3)}},'r',now);
    await releaseBirthdayHold('desk','a',a.revision);
    expect(availability(saved,at('12'),at('14'))).toBe(10);
    expect(availability(saved,at('10'),at('12'))).toBe(7);
    const change = {bookingId:'a',operationId:'cancel',oldBooking:a,newBooking:null};
    await beginBirthdayCalendarChange('desk',change);
    await finishBirthdayCalendarChange('desk',{...change,committed:true});
    expect(saved.group.r.available).toHaveLength(0);
    expect(saved.options.k.stock).toBe(0);
});

test('a later group cannot stage the last unit while an earlier birthday still needs it', () => {
    const first = {...a,items:[{value:'kit',quantity:1,claimed:0}]};
    const last = {...b,items:first.items};
    const catalog = {...option,max:1};
    const desk = {options:{k:catalog},birthdayHolds:{a:first,b:last}};
    expect(availableDeskUnits(desk,catalog,{groupId:b.groupId,date:day,now})).toBe(0);
    const later = {...form(1),checkInGroup:{id:b.groupId,date:day}};
    expect(() => applyBirthdayRentalChange(desk,{...desk,group:{r:later},options:{k:{...catalog,stock:1}}},'r',now)).toThrow(/reserved/);
});
