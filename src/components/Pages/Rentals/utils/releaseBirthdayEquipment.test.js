import { releaseBirthdayEquipment } from './releaseBirthdayEquipment';

const hold = {bookingId:'calendar',groupId:'party',instance:'reservation'};
const mask = suffix => ({id:'mask-'+suffix,value:'mask', checked:false,number:''});
const base = {name:'Birthday party',armoryVersion:1,createRequestId:'form-1',complete:true,transaction:'payment',
    checkInGroup:{id:'party',date:'2026-12-05'},birthdayHoldId:'calendar',birthdayHoldInstance:'reservation'};
const form = extras => ({...base,...extras});
const desk = (group, stock, extras={}) => ({group,options:{m:{id:'mask-option',value:'mask',stock,max:30,...extras}}});

test('cancelling keeps paid forms, issued and returned units, unrelated open forms and service stock', () => {
    const issued = {...mask(1),number:'M1',issuedAt:100};
    const returned = {...mask(2),number:'M2',issuedAt:90,checked:true,returnedAt:105,stockReleased:true};
    const group = {a:form({available:[mask(3)],participants:{one:{armoryIssuedAt:100,rentals:{3:issued}},
        two:{rentals:{5:returned}},three:{name:'Third',rentals:{7:mask(4)}}},birthdayClaims:[{value:'mask',quantity:4}]}),
        other:{available:[mask(5)]},older:form({birthdayHoldInstance:'former',available:[mask(6)]})};
    const snapshot = desk(group,6,{repairHolds:{broken:true}});
    const before = JSON.parse(JSON.stringify(snapshot));
    const result = releaseBirthdayEquipment(snapshot,hold);
    expect(result.options.m.stock).toBe(4);
    expect(result.group.a).toMatchObject({transaction:'payment',available:[],birthdayClaims:[{value:'mask',quantity:2}],
        participants:{one:{rentals:{3:issued}},two:{rentals:{5:returned}},three:{name:'Third',rentals:{}}}});
    expect(result.group.other).toBe(group.other);
    expect(result.group.older).toBe(group.older);
    expect(snapshot).toEqual(before);
    expect(releaseBirthdayEquipment(result,hold)).toBe(result);
});

test('a partial claim never releases more than its share of pre-existing gear or a unit with a handoff', () => {
    const staged = {...mask(1),number:'M7',gearOperation:'stage'};
    const historyOnly = mask(2);
    const snapshot = desk({a:form({participants:{p:{rentals:{first:staged,second:historyOnly,third:mask(3)}}},
        gearHistory:{stage:{action:'assign'},handoff:{action:'issue',items:[{id:historyOnly.id,personKey:'old-key',unitKey:'old-slot'}]}},
        birthdayClaims:[{value:'mask',quantity:2}]})},3);
    const result = releaseBirthdayEquipment(snapshot,hold);
    expect(result.group.a.participants.p.rentals).toEqual({second:historyOnly,third:mask(3)});
    expect(result.options.m.stock).toBe(2);
    expect(releaseBirthdayEquipment(result,hold)).toBe(result);
});

test('only the claimed portion of a legacy loose quantity is released, keeping legacy participant slots for staff review', () => {
    const snapshot = desk({a:form({armoryVersion:null,createRequestId:null,
        available:[{id:'mask-option',value:'mask',amount:5}],participants:{p:{rentals:{3:mask(1)}}},
        birthdayClaims:[{value:'mask',quantity:4}]})},6);
    const result = releaseBirthdayEquipment(snapshot,hold);
    expect(result.group.a.available[0].amount).toBe(2);
    expect(result.group.a.participants.p.rentals).toEqual({3:mask(1)});
    expect(result.options.m.stock).toBe(3);
    expect(releaseBirthdayEquipment(result,hold)).toBe(result);
});

test('preserves uncertain catalog stock and avoids a second credit on an already undercounted catalog', () => {
    const reserved = form({available:[mask(1)],birthdayClaims:[{value:'mask',quantity:1}]});
    const snapshot = desk({a:reserved,other:{available:[mask(2)]}},1);
    const result = releaseBirthdayEquipment(snapshot,hold);
    expect(result.group.a.available).toEqual([]);
    expect(result.options.m.stock).toBe(1);
    const ambiguous = {...snapshot,options:{m:snapshot.options.m,other:{value:'mask',stock:4}}};
    expect(releaseBirthdayEquipment(ambiguous,hold)).toBe(ambiguous);
    expect(releaseBirthdayEquipment(snapshot,{...hold,instance:'stale'})).toBe(snapshot);
});
