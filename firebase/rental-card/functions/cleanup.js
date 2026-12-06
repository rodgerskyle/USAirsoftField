'use strict';
const {decryptCardId} = require('./vault');
const {disableOwnedCard, disableByReference} = require('./square');

const proofKey = id => typeof id === 'string' && /^[A-Za-z0-9_-]{43}$/.test(id);
const safeKey = key => typeof key === 'string' && /^[A-Za-z0-9_-]{1,128}$/.test(key) &&
  key !== 'prototype' && !Object.hasOwn(Object.prototype, key);
const stamp = value => Number.isSafeInteger(value) && value > 0;
const rows = data => Object.values(data || {}).filter(row => row != null);
const registry = '_rentalCardCleanup/';
const grace = 5 * 60 * 1000; // Entries are staged before a 60-second verification.
const failed = () => new Error('Rental card removal needs another attempt or administrator review.');

function openIssue(form) {
  if (form.rentalIssue != null) return true;
  const reviewed = new Set(rows(form.issueResolutions).flatMap(r => rows(r.incidentIds)));
  return Object.entries(form.gearHistory || {}).some(([id,e]) =>
    (e?.action === 'missing' || e?.condition === 'damaged') && !reviewed.has(id));
}

function settledItem(form, item) {
  if (item.checked !== true || item.stockReleased !== true || typeof item.number !== 'string' ||
      !item.number.trim() || !stamp(item.issuedAt)) return false;
  if (!item.lostAt) return stamp(item.returnedAt) && item.returnedAt >= item.issuedAt;
  const receipt = safeKey(item.lossResolutionId) && form.issueResolutions?.[item.lossResolutionId];
  return stamp(item.lostAt) && item.lostAt >= item.issuedAt && !item.returnedAt &&
    receipt?.at === item.lostAt && rows(receipt.losses).some(row =>
      row.number === item.number && row.value === String(item.value) && row.operationId === item.gearOperation);
}

function allReturned(form) {
  if (form?.hostedCardVersion !== 1 || form.complete !== true || openIssue(form) ||
      (form.available != null && (typeof form.available !== 'object' || rows(form.available).length))) return false;
  const people = rows(form.participants);
  return people.length > 0 && people.length === Number(form.size) && people.every(person => {
    const gear = rows(person.rentals);
    return stamp(person.armoryIssuedAt) && gear.length > 0 && gear.every(item => settledItem(form, item));
  });
}

function sameForm(form, job) {
  return form?.hostedCardVersion === 1 && form.createRequestId === job.createRequestId;
}

function pending(form, job) {
  return sameForm(form, job) && !form.verifiedCard && form.cardCleanupProofId === job.proofId &&
    form.cardCleanupStatus === 'pending';
}

// Clients can delete a whole record even when RTDB child validation forbids
// changing its fields. Deletion alone is never proof of issue-free closure.
async function requireClosure(db, job) {
  const receipt = (await db.ref('rentals/closedGear/' + job.createRequestId).get()).val();
  if (receipt?.formKey === job.key && receipt.createRequestId === job.createRequestId &&
      receipt.receiptId === job.createRequestId && receipt.cardCleanupProofId === job.proofId &&
      (receipt.complete === true || receipt.wasDiscarded === true) && stamp(receipt.closedAt) && !openIssue(receipt) &&
      rows(receipt.participants).every(person => rows(person.rentals).every(unit =>
        (!unit.issuedAt && !unit.pickedUpAt) || settledItem(receipt,unit)))) return;
  // Only a positively rejected assignment may be disabled without closure.
  const attempt = (await db.ref('_rentalCardAttempts/' + job.proofId).get()).val();
  if (attempt?.status === 'orphan' || attempt?.status === 'disabled') return;
  await db.ref(registry + job.proofId).transaction(current => {
    if (current === null) return null;
    return current.reviewRequired ? undefined : {...current, reviewRequired:true};
  }, undefined, false);
  throw failed();
}

async function reconcile(services, id, trigger) {
  if (!proofKey(id)) return;
  const {db, vaultKey, location} = services;
  const job = (await db.ref(registry + id).get()).val();
  if (!job) return; // Duplicate delivery after successful cleanup.
  if (job.proofId !== id || !safeKey(job.key) || !safeKey(job.createRequestId) ||
      !stamp(job.createdAt) || job.locationId !== location) throw failed();
  if (trigger && (trigger.key !== job.key || trigger.createRequestId !== job.createRequestId)) return;
  const formRef = db.ref('rentals/group/' + job.key);
  const age = Date.now() - job.createdAt;
  // A deleted-proof event is evidence that verification already committed.
  // Sweeps must not disable a card while verification is still running.
  if (job.awaitingCard && age < grace) return;

  const result = await formRef.transaction(form => {
    if (form === null) return null; // Check cold cache against the server.
    if (sameForm(form,job) && openIssue(form)) return undefined;
    if (pending(form,job) && !allReturned(form)) return undefined;
    if (form.verifiedCard?.proofId !== id) return form;
    if (job.awaitingCard || !sameForm(form, job) ||
        form.verifiedCard.createRequestId !== job.createRequestId || !allReturned(form)) return undefined;
    const next = {...form, cardCleanupRequested:true, cardCleanupStatus:'pending', cardCleanupProofId:id};
    delete next.verifiedCard;
    return next;
  }, undefined, false);
  if (!result.committed) return;
  const form = result.snapshot.val();
  if (form?.verifiedCard?.proofId === id) return;
  if (!pending(form, job) && !trigger?.deleted && age < grace) return;

  let status = 'disabled';
  if (job.awaitingCard) {
    // Square may have accepted CreateCard even when the reply never arrived.
    if (!await disableByReference(services, id)) {
      if (age < 24 * 60 * 60 * 1000) return;
      status = 'absent'; // Confirmed empty lookup after one day, deny replays.
    }
  } else {
    if (!pending(form, job)) await requireClosure(db,job);
    await disableOwnedCard(services, decryptCardId(job.encryptedId, id, vaultKey), id);
  }
  if (pending(form, job)) {
    // Preserve evidence of disable before removing the last public marker.
    // A dropped response to either write can then be retried safely.
    await db.ref('_rentalCardAttempts/' + id).set({status});
    await formRef.transaction(current => {
      if (current === null) return null;
      if (!pending(current, job)) return undefined;
      const {cardCleanupProofId, ...rest} = current;
      return {...rest, cardCleanupStatus:'removed'};
    }, undefined, false);
  }
  // Completion removes the vault entry and permanently blocks duplicate submissions.
  await db.ref().update({[registry + id]: null, ['_rentalCardAttempts/' + id]: {status}});
}

async function cleanupRequested(services, key) {
  if (!safeKey(key)) return;
  const form = (await services.db.ref('rentals/group/' + key).get()).val();
  if (form?.cardCleanupRequested !== true || form.hostedCardVersion !== 1) return;
  await reconcile(services, form.verifiedCard?.proofId || form.cardCleanupProofId,
    {key, createRequestId:form.createRequestId});
}

async function cleanupDeleted(services, key, proof) {
  if (!safeKey(key) || !proofKey(proof?.proofId)) return;
  await reconcile(services, proof.proofId, {key, createRequestId:proof.createRequestId, deleted:true});
}

async function sweepRentalCards(services) {
  // Only enumerate the private registry. Never scan historical rental forms.
  const queue = services.db.ref('_rentalCardCleanup').orderByKey();
  let cursor, needsRetry = false;
  do {
    const page = await (cursor ? queue.startAfter(cursor) : queue).limitToFirst(40).get();
    const ids = [];
    page.forEach(entry => { ids.push(entry.key); });
    for (let i=0; i<ids.length; i+=4) {
      const done = await Promise.allSettled(ids.slice(i,i+4).map(id => reconcile(services,id)));
      if (done.some(task => task.status === 'rejected')) needsRetry = true;
    }
    cursor = ids.length === 40 ? ids.at(-1) : null;
  } while (cursor);
  if (needsRetry) throw failed();
}

module.exports = {allReturned, cleanupRequested, cleanupDeleted, sweepRentalCards};
