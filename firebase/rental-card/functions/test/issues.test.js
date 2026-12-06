'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const {resolveRentalIssue} = require('../issues');
const {allReturned} = require('../cleanup');

function fixture() {
  const issueId = 'damage', createRequestId = 'receipt-1';
  const loss = {personKey:'0',unitKey:'0',operationId:'missing',number:'12',value:'Mask'};
  const unit = {number:'12',value:'Mask',issuedAt:1,gearOperation:'missing'};
  const damaged = {...unit,number:'13',gearOperation:issueId,checked:true,stockReleased:true,returnedAt:6};
  const form = {hostedCardVersion:1,createRequestId,size:1,complete:true,
    verifiedCard:{proofId:'a'.repeat(43)}, participants:[{armoryIssuedAt:1,rentals:[unit,damaged]}],
    rentalIssue:{status:'open',operationId:issueId,kind:'damage'},
    gearHistory:{missing:{action:'missing',items:[{...loss,from:'12'}]},
      damage:{action:'return',condition:'damaged'}}};
  const option = {value:'Mask',max:'9',stock:'5',repairHolds:{damage:{number:'13'}}};
  const request = {auth:{uid:'staff',token:{auth_time:60}},
    data:{key:0,createRequestId,issueId,decision:'no-charge',incidentIds:['missing','damage'],losses:[loss]}};
  const f = {request,form,unit,option,roles:{ADMIN:true},actor:{},
    desk:{options:[option],group:[form,{available:[{value:'Mask',amount:3}]}]}};
  const db = {ref(path) {
    if (path.startsWith('users/staff/')) return {get:()=>({val:()=>path.endsWith('roles') ? f.roles : null})};
    if (path === 'rentals/group/0') return {get:()=>({val:()=>f.desk.group[0]})};
    if (path.startsWith('_rentalIssueReviews/')) return {
      transaction:fn=>{f.audit=fn(f.audit);},
      set:value=>{f.audit=value;},
    };
    assert.equal(path,'rentals');
    return {transaction(fn) {
      assert.equal(fn(null),null);
      let result = fn(f.desk);
      if (f.race) { f.race(); result = fn(f.desk); }
      if (result) f.desk = result;
      return {committed:!!result,snapshot:{val:()=>f.desk}};
    }};
  }};
  f.run = () => resolveRentalIssue(request,{db,auth:{getUser:()=>f.actor}});
  return f;
}

test('a reviewed loss reduces both counts once without releasing inspection or another rental',async ()=>{
  const f=fixture();
  assert.deepEqual(await f.run(),{resolved:true});
  const {options,group} = f.desk;
  const form = group[0], lost = form.participants[0].rentals[0], review = form.issueResolutions.damage;
  assert.deepEqual(options[0],{...f.option,max:8,stock:4});
  assert.deepEqual(group[1].available,[{value:'Mask',amount:3}]);
  assert.equal(lost.returnedAt,undefined);
  assert.equal(lost.lossResolutionId,'damage');
  assert.equal(lost.lostAt,review.at);
  assert.equal(review.manager,'staff');
  assert.ok(allReturned(form));
  assert.ok(form.cardCleanupRequested);
  assert.ok(!form.rentalIssue);
  assert.deepEqual(await f.run(),{resolved:true});
  assert.equal(f.desk.options[0].max,8);
});

test('found items are not write-offs and an outstanding reservation keeps the card active',async ()=>{
  const f=fixture();
  f.form.gearHistory.back={action:'return'};
  Object.assign(f.unit,{checked:true,stockReleased:true,gearOperation:'back',returnedAt:9});
  f.request.data.losses=[];
  f.form.available=[{value:'Mask'}];
  Object.assign(f.request.data,{decision:'settled-externally',approvalReference:'approved-1',
    settlementReference:'receipt-2',amountCents:2000});
  await f.run();
  assert.equal(f.desk.group[0].issueResolutions.damage.amountCents,2000);
  assert.equal(f.audit.status,'resolved');
  assert.equal(f.audit.approvalReference,'approved-1');
  assert.equal(f.audit.settlementReference,'receipt-2');
  assert.equal(f.audit.digest,f.desk.group[0].issueResolutions.damage.digest);
  assert.doesNotMatch(JSON.stringify(f.desk),/approved-1|receipt-2/);
  assert.equal(f.desk.options[0],f.option);
  assert.equal(f.desk.group[0].cardCleanupRequested,undefined);
});

test('untrusted accounts, stale reviews and ambiguous inventories never mutate the form',async ()=>{
  for (const change of [
    f=>{f.roles={WAIVER:true};}, f=>{f.roles.STATIC=true;}, f=>{f.actor.disabled=true;},
    f=>{f.actor.tokensValidAfterTime=new Date(90000).toISOString();},
    f=>{f.request.data.losses=[];}, f=>{f.request.data.losses[0].number='4';},
    f=>{f.request.data.incidentIds=['damage'];}, f=>{f.form.createRequestId='new';},
    f=>{f.option.stock=4;}, f=>{f.option.max=4;}, f=>{f.desk.options.push({...f.option});},
    f=>{f.race=()=>{f.form.rentalIssue.operationId='new-event';};},
    f=>{f.request.data.decision='settled-externally';},
    f=>{Object.assign(f.request.data,{decision:'settled-externally',amountCents:2,
      approvalReference:'ABC-1234-5678-1234',settlementReference:'ext-2'});},
    f=>{f.request.data.cardNumber='prohibited';},
  ]) {
    const f=fixture();
    change(f);
    await assert.rejects(f.run());
    assert.equal(f.desk.group[0],f.form);
    assert.equal(f.unit.lostAt,undefined);
    assert.ok(f.form.rentalIssue);
  }
});
