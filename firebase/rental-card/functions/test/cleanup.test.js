'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const {randomBytes} = require('node:crypto');
const {cleanupRequested, cleanupDeleted, sweepRentalCards} = require('../cleanup');
const {encryptCardId} = require('../vault');

const proofId = 'a'.repeat(43), key = '0', createRequestId = 'receipt-1';
const path = 'rentals/group/0', job = '_rentalCardCleanup/' + proofId;
const attempt = '_rentalCardAttempts/' + proofId;
const archive = 'rentals/closedGear/' + createRequestId;
const receipt = {formKey:key,createRequestId,receiptId:createRequestId,cardCleanupProofId:proofId,closedAt:55,complete:true};
const unit = {checked:true,stockReleased:true,number:'4',issuedAt:1,returnedAt:7};
const proof = {provider:'square',proofId,createRequestId,live:true};

function fixture() {
  const vaultKey = randomBytes(32).toString('base64');
  const card = {id:'ccof:test',enabled:true,reference_id:proofId,merchant_id:'SELLER'};
  const form = {hostedCardVersion:1,size:1,complete:true,cardCleanupRequested:true,createRequestId,
    verifiedCard:proof,participants:[{armoryIssuedAt:1,rentals:[{...unit}]}],cc:'legacy'};
  const rows = {
    [path]:form,
    [job]:{key,createRequestId,proofId,createdAt:Date.now(),locationId:'LOCATION',
      encryptedId:encryptCardId(card.id,proofId,vaultKey)},
    [attempt]:{status:'verified'},
  };
  const db = {ref(p) {
    const snap = () => ({val:()=>rows[p] ?? null});
    return {
      get:snap,
      set:value=>{rows[p]=value;},
      transaction(fn) {
        assert.equal(fn(null),null); // Cold cache must retry, not abort.
        const value = fn(snap().val());
        if (value !== undefined) rows[p] = value;
        return {committed:value !== undefined,snapshot:snap()};
      },
      orderByKey() {
        assert.equal(p,'_rentalCardCleanup');
        return {limitToFirst:()=>({get:()=>({forEach:fn=>rows[job] && fn({key:proofId})})})};
      },
      update(patch) {
        assert.equal(p,undefined);
        if (f.failRemove) throw Error('interrupted');
        Object.assign(rows,patch);
      },
    };
  }};
  const f = {rows,card,form,disables:0};
  const services = {location:'LOCATION',token:'fixture',vaultKey,db,http:async url => {
    const p = new URL(url).pathname;
    if (p === '/v2/locations/LOCATION') return Response.json({location:{id:'LOCATION',merchant_id:'SELLER'}});
    if (p === '/v2/cards') return Response.json({cards:f.absent ? [] : [card]});
    if (p === '/v2/cards/ccof%3Atest/disable') {
      f.disables++;
      card.enabled = false;
      if (f.duringDisable) f.duringDisable();
      if (f.timeout) throw Error('timeout');
    } else assert.equal(p,'/v2/cards/ccof%3Atest');
    return Response.json({card});
  }};
  return Object.assign(f,{
    request:()=>cleanupRequested(services,key),
    deleted:(k=key,p=proof)=>cleanupDeleted(services,k,p),
    sweep:()=>sweepRentalCards(services),
  });
}

test('final physical return removes proof, disables once, and preserves legacy data',async ()=>{
  const f=fixture();
  await f.request();
  assert.equal(f.rows[path].verifiedCard,undefined);
  assert.equal(f.rows[path].cardCleanupStatus,'removed');
  assert.equal(f.rows[path].cc,'legacy');
  assert.equal(f.rows[job],null);
  assert.deepEqual(f.rows[attempt],{status:'disabled'});
  await f.deleted(); await f.sweep();
  assert.equal(f.disables,1);
});

test('forged or premature requests never close partial returns, pending pickups or reservations',async ()=>{
  for (const mutate of [
    form=>{form.available=[{value:'reserved'}];},
    form=>{form.size=2;},
    form=>{form.complete=false;},
    form=>{delete form.participants[0].armoryIssuedAt;},
    ...Object.keys(unit).map(k=>form=>{delete form.participants[0].rentals[0][k];}),
    form=>{form.verifiedCard={...proof,createRequestId:'other'};},
  ]) {
    const f=fixture();
    mutate(f.form);
    await f.request(); await f.sweep();
    assert.equal(f.disables,0);
    assert.ok(f.rows[path].verifiedCard);
  }
});

test('missed return event and lost disable response reconcile from the private queue',async ()=>{
  const f=fixture();
  delete f.form.cardCleanupRequested;
  f.timeout=true;
  await assert.rejects(f.sweep());
  assert.ok(f.rows[job]);
  assert.equal(f.rows[path].verifiedCard,undefined);
  assert.equal(f.rows[path].cardCleanupStatus,'pending');
  await f.sweep();
  assert.equal(f.disables,1);
  assert.equal(f.rows[path].cardCleanupStatus,'removed');
  assert.equal(f.rows[job],null);
});

test('closure and reused keys disable only the bound card and never change the replacement',async ()=>{
  const f=fixture();
  const replacement={createRequestId:'new',verifiedCard:{proofId:'b'.repeat(43)}};
  f.rows[path]=replacement;
  f.rows[archive]=receipt;
  await f.deleted('wrong-key');
  await f.deleted(key,{...proof,createRequestId:'wrong'});
  assert.equal(f.disables,0);
  await f.deleted();
  assert.equal(f.disables,1);
  assert.deepEqual(f.rows[path],replacement);
  const g=fixture();
  g.duringDisable=()=>{g.rows[path]=replacement;};
  await g.request();
  assert.deepEqual(g.rows[path],replacement);
  const h=fixture();
  delete h.rows[path];
  h.rows[archive]={...receipt,wasDiscarded:true,complete:false};
  await h.deleted();
  assert.equal(h.disables,1);
  assert.ok(!h.rows[path]);
});

test('wrong location, proof, card or vault cannot disable an unrelated card',async ()=>{
  for (const mutate of [
    f=>{f.rows[job].locationId='other';}, f=>{f.card.merchant_id='other';},
    f=>{f.card.reference_id='other';}, f=>{f.rows[job].encryptedId='bad';},
  ]) {
    const f=fixture();
    mutate(f);
    await assert.rejects(f.request());
    assert.ok(f.rows[job]);
    assert.equal(f.disables,0);
  }
});

test('uncertain creation gets time to finish before recovery by unique reference',async ()=>{
  const f=fixture();
  delete f.form.verifiedCard;
  delete f.rows[job].encryptedId;
  f.rows[job].awaitingCard=true;
  await f.sweep();
  assert.equal(f.disables,0);
  f.rows[job].createdAt-=600000;
  f.absent=true;
  await f.sweep();
  assert.ok(f.rows[job]);
  f.absent=false;
  await f.sweep();
  assert.equal(f.disables,1);
  assert.equal(f.rows[attempt].status,'disabled');
  assert.equal(f.rows[job],null);
});

test('an active issue blocks all paths including an accidental client deletion of the proof',async ()=>{
  const f=fixture();
  f.form.rentalIssue={operationId:'missing'};
  await f.request(); await f.sweep();
  assert.ok(f.form.verifiedCard);
  delete f.form.verifiedCard;
  await f.deleted(); await f.sweep();
  assert.equal(f.disables,0);
  assert.ok(f.rows[job]);
});

test('a vanished or replaced form without evidence of legitimate closure requires manager review',async ()=>{
  for (const record of [null,{...receipt,cardCleanupProofId:'other'},
    {...receipt,gearHistory:{incident:{condition:'damaged'}}},
    {...receipt,participants:[{rentals:[{issuedAt:1}]}]}]) {
    const f=fixture();
    delete f.rows[path];
    f.rows[archive]=record;
    f.rows[job].createdAt-=600000;
    await assert.rejects(f.deleted());
    await assert.rejects(f.sweep());
    assert.equal(f.disables,0);
    assert.equal(f.rows[job].reviewRequired,true);
  }
});

test('verified permanent loss qualifies for cleanup on an active or archived form, without a physical return',async ()=>{
  for (const closed of [false,true]) {
    const f=fixture();
    const item = f.form.participants[0].rentals[0];
    delete item.returnedAt;
    Object.assign(item,{value:'Mask',lostAt:8,lossResolutionId:'m',gearOperation:'m'});
    f.form.gearHistory = {m:{action:'missing'}};
    await f.request();
    assert.equal(f.disables,0);
    f.form.issueResolutions={m:{at:8,incidentIds:['m'],
      losses:[{personKey:'0',unitKey:'0',value:'Mask',number:'4',operationId:'m'}]}};
    if (closed) {
      f.rows[archive]={...f.form,...receipt};
      delete f.rows[path];
      await f.deleted();
    } else await f.request();
    assert.equal(f.disables,1);
  }
});

test('a failed vault purge after proof removal reconciles from the private disable receipt',async ()=>{
  const f=fixture();
  f.failRemove=true;
  await assert.rejects(f.request());
  assert.equal(f.rows[path].cardCleanupStatus,'removed');
  assert.equal(f.rows[attempt].status,'disabled');
  f.failRemove=false;
  f.rows[job].createdAt-=600000;
  await f.sweep();
  assert.equal(f.disables,1);
  assert.equal(f.rows[job],null);
});
