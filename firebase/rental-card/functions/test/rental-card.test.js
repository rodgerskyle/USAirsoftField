'use strict';
const {test} = require('node:test');
const assert = require('node:assert/strict');
const {verifyRentalCard} = require('../rental-card');
const {encryptCardId, decryptCardId} = require('../vault');
const {disableOwnedCard, disableByReference} = require('../square');

const vaultKey = Buffer.alloc(32,7).toString('base64');

const active = {hostedCardVersion: 1, transaction: 'R-32', createRequestId: 'visit-32', complete: false, name: 'Party'};
const data = {key: '0', reference: active.transaction, createRequestId: active.createRequestId,
  sourceId: 'cnon:fixture-token', cardholderName: 'Jamie Smith', consentVersion: 'rental-v1'};
const actor = {uid: 'staff', token: {auth_time: 1900000000}};
const snapshot = value => ({val: () => value});
const reply = (body, status = 200) => ({ok: status === 200, status, json: async () => body});

function fixture({sandbox = false, roles = {WAIVER: true}, user = {}, beforeCommit, cardChanges, location = 'FIELD', reject, vault = vaultKey, missingDetails, lostResponse} = {}) {
  const records = new Map([['users/staff/roles', roles], ['rentals/group/0', active]]);
  const api = [];
  let providerCard;
  const db = {ref(path) {
    const read = () => records.get(path) ?? null;
    return {
      get: async () => snapshot(read()),
      async transaction(update) {
        if (path === 'rentals/group/0') {
          assert.equal(update(null), null);
          if (beforeCommit) records.set(path, beforeCommit(read(),providerCard));
        }
        const next = update(read());
        if (next !== undefined) records.set(path, next);
        return {committed: next !== undefined, snapshot: snapshot(read())};
      },
      set: async value => records.set(path, value),
      remove: async () => records.delete(path),
    };
  }};
  async function http(url, options) {
    assert.equal(new URL(url).origin, sandbox ? 'https://connect.squareupsandbox.com' : 'https://connect.squareup.com');
    assert.equal(options.redirect, 'error');
    assert.equal(options.headers.Authorization, 'Bearer fixture-secret');
    const path = new URL(url).pathname;
    const body = options.body ? JSON.parse(options.body) : null;
    api.push({path, body});
    if (path === '/v2/locations/FIELD') return reply({location: {id:location, merchant_id:'SELLER',status:'ACTIVE'}});
    if (path === '/v2/customers') return reply({customer: {id:'C0',reference_id:body.reference_id}});
    if (path === '/v2/cards' && !body) {
      assert.equal(new URL(url).searchParams.get('reference_id'),providerCard.reference_id);
      assert.equal(new URL(url).searchParams.get('include_disabled'),'true');
      return reply({cards:[providerCard]});
    }
    if (path === '/v2/cards') {
      if (reject) return reply({errors:[{detail:'fixture-secret'}]},400);
      providerCard = {id: 'ccof:card1',last_4:'1234',card_brand:'VISA',enabled:true,customer_id:'C0',
        reference_id:body.idempotency_key,merchant_id:'SELLER',exp_month:11,exp_year:2028,...cardChanges};
      if (lostResponse) throw Error('Interrupted');
      return reply({card:missingDetails ? {id:providerCard.id} : providerCard});
    }
    if (path === '/v2/cards/ccof%3Acard1') return reply({card:providerCard});
    if (path === '/v2/cards/ccof%3Acard1/disable') return reply({card:{id:'ccof:card1', enabled:false}});
    throw Error('Unexpected provider request');
  }
  return {
    api, records, http, form: () => records.get('rentals/group/0'),
    submit: (changes = {}, auth = actor) => verifyRentalCard({data:{...data,...changes},auth}, {
      db, sandbox, http, vaultKey:vault, auth:{getUser:async () => user}, location:'FIELD', token:'fixture-secret',
    }),
  };
}

test('stores only the live proof, leaves activation to the desk, and replays without creating another card', async () => {
  const f = fixture();
  const result = await f.submit();
  assert.deepEqual(result, {verified:true,live:true});
  assert.deepEqual(await f.submit(),result);
  assert.deepEqual(f.api.map(call => call.path), ['/v2/locations/FIELD','/v2/customers','/v2/cards']);
  assert.equal(f.api[1].body.nickname,'USAW VISIT-32');
  assert.match(f.api[1].body.note,/rental-v1/);
  assert.match(f.api[1].body.note,/requires my separate approval of the amount/);
  assert.equal(f.api[2].body.source_id, data.sourceId);
  assert.equal(f.api[2].body.card.customer_id, 'C0');
  assert.deepEqual(f.form(), {...active,verifiedCard:{
    provider:'square', live:true, confirmedAt:f.form().verifiedCard.confirmedAt,confirmedBy:'staff',
    createRequestId:active.createRequestId, reference:active.transaction, proofId:f.api[2].body.card.reference_id,
    brand:'VISA', last4:'1234',consentVersion:'rental-v1',
  }});
  const proofId = f.form().verifiedCard.proofId;
  const job = f.records.get('_rentalCardCleanup/' + proofId);
  assert.equal(job.key,data.key);
  assert.equal(job.createRequestId,data.createRequestId);
  assert.equal(decryptCardId(job.encryptedId,proofId,vaultKey),'ccof:card1');
  assert.doesNotMatch(JSON.stringify([...f.records]),/ccof:|cnon:|Jamie|fixture-secret|exp_month|exp_year/);
});

test('production requires an active rental desk role and exact rental, receipt and consent', async () => {
  const denied = [
    [fixture({vault:'invalid'})], [fixture(),{},null], [fixture({roles:{ADMIN:true,WAIVER:true,STATIC:true}})], [fixture({roles:{WAIVER:'false'}})],
    [fixture({user:{disabled:true}})], [fixture({user:{tokensValidAfterTime:'2040-01-01T00:00Z'}})],
    [fixture(),{reference:'R-33'}], [fixture(),{createRequestId:'other'}], [fixture(),{key:'../0'}],
    [fixture(),{sourceId:'ccof:previous'}], [fixture(),{consentVersion:'old'}],
    [fixture(),{cvv:'123'}], [fixture(),{reference:'4000 0000 0000 0000'}],
  ];
  for (const [f,changes,actor] of denied) {
    await assert.rejects(f.submit(changes,actor));
    assert.equal(f.api.length,0);
  }
});

test('wrong location, unrelated, disabled or declined cards never verify, and errors omit provider data', async () => {
  for (const settings of [{location:'OTHER'}, {cardChanges:{merchant_id:'OTHER'}}, {cardChanges:{customer_id:'OTHER'}},
    {cardChanges:{reference_id:'other'}}, {cardChanges:{enabled:false}}, {cardChanges:{last_4:'000000'}}, {reject:true}]) {
    const f = fixture(settings);
    await assert.rejects(f.submit(), error => !error.message.includes('fixture-secret'));
    assert.equal(f.form(), active);
    if (settings.location) assert.equal(f.api.length,1);
  }
});

test('sandbox tests cannot set a live proof or activate a form', async () => {
  const f = fixture({sandbox:true});
  assert.deepEqual(await f.submit({sourceId:'cnon:card-nonce-ok'}),{verified:true,live:false});
  assert.equal(f.form(),active);
});

test('simultaneous identical entries share a single submission and a losing stale request disables its own new card', async () => {
  const f = fixture();
  const requests = await Promise.allSettled([f.submit(),f.submit()]);
  assert.ok(requests.some(x => x.status === 'fulfilled'));
  assert.equal(f.api.filter(x => x.path === '/v2/cards').length,1);
  const stale = fixture({beforeCommit: current => ({...current,transaction:'replacement'})});
  await assert.rejects(stale.submit(),{code:'failed-precondition'});
  assert.equal(stale.form().verifiedCard,undefined);
  assert.equal(stale.api.at(-1).path,'/v2/cards/ccof%3Acard1/disable');
  stale.records.set('rentals/group/0',active);
  await assert.rejects(stale.submit(),{code:'aborted'});
  assert.equal(stale.api.length,6);
  assert.ok(![...stale.records.keys()].some(key => key.startsWith('_rentalCardCleanup/')));
});

test('an unknown commit or a stored matching ID must never disable the card', async () => {
  for (const beforeCommit of [() => { throw Error('network timeout'); }, (current,card) => ({...current,verifiedCard:{proofId:card.reference_id}})]) {
    const f = fixture({beforeCommit});
    await assert.rejects(f.submit());
    assert.equal(f.api.at(-1).path,'/v2/cards');
    assert.ok([...f.records.keys()].some(key => key.startsWith('_rentalCardCleanup/')));
  }
});


test('vault uses fresh nonces and rejects a changed key, proof ID or payload', () => {
  const proof = 'a'.repeat(43);
  const first = encryptCardId('ccof:one',proof,vaultKey);
  assert.notEqual(first,encryptCardId('ccof:one',proof,vaultKey));
  assert.equal(decryptCardId(first,proof,vaultKey),'ccof:one');
  assert.throws(() => decryptCardId(first,'b'.repeat(43),vaultKey));
  assert.throws(() => decryptCardId(first,proof,Buffer.alloc(32,1).toString('base64')));
  const bytes = Buffer.from(first.slice(3),'base64url');
  bytes[bytes.length - 1] ^= 1;
  assert.throws(() => decryptCardId('v1.' + bytes.toString('base64url'),proof,vaultKey));
});

test('cleanup verifies the card owner and recognizes a previous disable on readback', async () => {
  const proofId = 'a'.repeat(43);
  const cardId = 'ccof:card1';
  const site = {id:'FIELD', merchant_id:'SELLER'};
  const card = {id:cardId, merchant_id:site.merchant_id, reference_id:proofId, enabled:false};
  async function cleanup(changes) {
    const http = async (path,options) => {
      assert.equal(options.method,undefined);
      if (path.endsWith('/locations/FIELD')) return reply({location:site});
      return reply({card:{...card,...changes}});
    };
    await disableOwnedCard({location:site.id,token:'fixture',http},cardId,proofId);
  }
  await cleanup({});
  await assert.rejects(cleanup({merchant_id:'OTHER'}));
  await assert.rejects(cleanup({reference_id:'OTHER'}));
});


test('reads the authoritative card details if create omits the seller and enabled status', async () => {
  const f = fixture({missingDetails:true});
  assert.deepEqual(await f.submit(),{verified:true,live:true});
  assert.equal(f.api.at(-1).path,'/v2/cards/ccof%3Acard1');
});

test('a lost creation response leaves an ID-free record for exact-reference cleanup', async () => {
  const f = fixture({lostResponse:true});
  await assert.rejects(f.submit(), {code:'unavailable'});
  assert.equal(f.form().verifiedCard,undefined);
  const proofId = f.api[2].body.card.reference_id;
  const entry = f.records.get('_rentalCardCleanup/' + proofId);
  assert.equal(entry.awaitingCard,true);
  assert.equal(entry.encryptedId,undefined);
  const removed = await disableByReference({token:'fixture-secret',location:'FIELD',http:f.http},proofId);
  assert.equal(removed,true);
  assert.equal(f.api.at(-1).path,'/v2/cards/ccof%3Acard1/disable');
});
