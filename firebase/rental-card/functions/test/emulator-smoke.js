'use strict';
// Run explicitly with a local Realtime Database emulator. No provider requests.
const assert = require('node:assert/strict');
const {initializeApp, deleteApp} = require('firebase-admin/app');
const {getDatabase} = require('firebase-admin/database');
const {randomBytes,randomUUID} = require('node:crypto');
const {verifyRentalCard} = require('../rental-card');
const {cleanupRequested,sweepRentalCards} = require('../cleanup');
assert.match(process.env.FIREBASE_DATABASE_EMULATOR_HOST || '', /^127\.0\.0\.1:\d+$/);
const app = initializeApp({projectId:'demo-cleanup',databaseURL:'https://demo-cleanup-default-rtdb.firebaseio.com'});
async function smoke() {
  const db = getDatabase(app);
  const key=randomUUID(), uid=randomUUID(), createRequestId=randomUUID(), reference='TEST-R';
  const booking=db.ref('rentals/group/'+key);
  let card, outage=false;
  const services={db,location:'site',token:'dummy',vaultKey:randomBytes(32).toString('base64'),
    auth:{getUser:async()=>({})},
    http:async (url,options)=>{
      const value = options.body && JSON.parse(options.body);
      let result;
      if (url.endsWith('/locations/site')) result={location:{id:'site',status:'ACTIVE',merchant_id:'merchant'}};
      else if (url.endsWith('/customers')) result={customer:{id:'test',reference_id:value.reference_id}};
      else if (url.endsWith('/cards')) {
        card={id:'ccof:test',reference_id:value.card.reference_id,customer_id:'test',card_brand:'VISA',last_4:'0000',enabled:true,merchant_id:'merchant'};
        result={card};
      } else if (url.endsWith('/disable')) {
        if (outage) throw Error('simulated outage');
        card.enabled=false;
        result={card};
      } else if (url.includes('/cards/')) result={card};
      else throw Error('unexpected request');
      return {ok:true,status:200,json:async()=>result};
    }};
  await db.ref('users/'+uid+'/roles/ADMIN').set(true);
  await booking.set({hostedCardVersion:1,complete:false,size:1,createRequestId,transaction:reference});
  await verifyRentalCard({auth:{uid,token:{auth_time:Date.now()/1000}},data:{key,createRequestId,reference,
    consentVersion:'rental-v1',sourceId:'cnon:fixture',cardholderName:'Sample User'}},services);
  const proof=(await booking.child('verifiedCard').get()).val();
  assert(proof.proofId && !proof.cardId);
  const job=db.ref('_rentalCardCleanup/'+proof.proofId);
  const item={issuedAt:1,number:'A1',checked:true,stockReleased:true,returnedAt:2};
  await booking.update({complete:true,cardCleanupRequested:true,participants:[{armoryIssuedAt:1,rentals:[item]}]});
  outage=true;
  await assert.rejects(cleanupRequested(services,key));
  assert.equal((await booking.child('cardCleanupStatus').get()).val(),'pending');
  assert.equal((await booking.child('verifiedCard').get()).val(),null);
  assert.ok((await job.child('encryptedId').get()).exists());
  outage=false;
  await sweepRentalCards(services);
  assert.equal(card.enabled,false);
  assert.equal((await booking.child('cardCleanupStatus').get()).val(),'removed');
  assert.equal((await job.get()).val(),null);
  console.log('Verified rental, outage and recovery using the local database and simulated Square.');
}
smoke().finally(()=>deleteApp(app));
