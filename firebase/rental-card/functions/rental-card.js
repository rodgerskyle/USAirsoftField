'use strict';
const { squareService, disableOwnedCard, consentVersion } = require('./square');
const { readVaultKey, encryptCardId } = require('./vault');
const { HttpsError } = require('firebase-functions/v2/https');

const {authorize, identifier} = require('./staff');
const changed = () => new HttpsError('failed-precondition', 'Reopen the pending rental and check its saved receipt.');

function selection(data) {
  const {key, createRequestId, reference} = data || {};
  if (!(identifier(key) || (Number.isSafeInteger(key) && key >= 0)) || !identifier(createRequestId) ||
      typeof reference !== 'string' || reference !== reference.trim() || reference.length > 120 ||
      !/^[ -~]+$/.test(reference) || !/[a-z0-9]/i.test(reference) || /\d{12,}/.test(reference.replace(/[^a-z0-9]/gi, ''))) {
    throw new HttpsError('invalid-argument', 'Select a saved rental with a short receipt reference.');
  }
  return {key: String(key), createRequestId, reference};
}

function matches(form, input) {
  return form?.hostedCardVersion === 1 && !form.returned && form.createRequestId === input.createRequestId &&
    typeof form.transaction === 'string' && form.transaction.trim() === input.reference;
}

async function loadRental(request, services) {
  const uid = await authorize(request, services);
  const input = selection(request.data);
  const ref = services.db.ref('rentals/group/' + input.key);
  const form = (await ref.get()).val();
  if (!matches(form, input)) throw changed();
  return {input, form, ref, uid};
}

function requirePending(form) {
  if (form.complete || form.verifiedCard || form.activatedAt) throw changed();
}

function identicalProof(proof, expected) {
  return proof && Number.isSafeInteger(proof.confirmedAt) && proof.confirmedAt > 0 &&
    Object.keys(expected).every(key => key === 'confirmedAt' || proof[key] === expected[key]);
}

async function commitVerification({input, uid, ref}, card) {
  const proof = {...card, live: true, createRequestId: input.createRequestId,
    reference: input.reference, confirmedBy: uid, confirmedAt: Date.now()};
  const result = await ref.transaction(current => {
    if (current === null) return null; // Compare a cold cache to the server.
    if (!matches(current, input)) return undefined;
    if (identicalProof(current.verifiedCard, proof)) return current;
    if (current.verifiedCard || current.complete || current.activatedAt) return undefined;
    return {...current, verifiedCard: proof};
  }, undefined, false);
  const form = result.snapshot.val();
  if (matches(form, input) && identicalProof(form.verifiedCard, proof)) return true;
  // Never disable a stored card, even if the associated record has changed.
  if (form?.verifiedCard?.proofId === card.proofId || (result.committed && form)) throw changed();
  return false;
}

const allowed = new Set(['key', 'reference', 'createRequestId', 'sourceId', 'cardholderName', 'consentVersion']);
function verifyEntry(data, sandbox) {
  if (Object.keys(data).some(key => !allowed.has(key)) || data.consentVersion !== consentVersion ||
      typeof data.sourceId !== 'string' || !/^cnon:[A-Za-z0-9_-]{1,512}$/.test(data.sourceId) ||
      (!sandbox && data.sourceId.startsWith('cnon:card-nonce-')) ||
      typeof data.cardholderName !== 'string' || data.cardholderName !== data.cardholderName.trim() ||
      data.cardholderName.length > 96 || !/\p{L}/u.test(data.cardholderName) || /[\p{Cc}\p{N}]/u.test(data.cardholderName)) {
    throw new HttpsError('invalid-argument', 'Enter a name and card in the secure fields and confirm the cardholder’s consent.');
  }
}

async function verifyRentalCard(request, services) {
  const rental = await loadRental(request, services);
  verifyEntry(request.data, services.sandbox);
  const square = squareService(services, rental.input, request.data);
  if (services.sandbox) {
    requirePending(rental.form);
    await square.verify();
    return {verified: true, live: false};
  }

  readVaultKey(services.vaultKey); // Check configuration before storing a card at Square.
  const proofId = square.attempt;
  // The attempt key also identifies this unique card at Square. A permanent
  // orphan marker prevents a replay from assigning a disabled card later.
  const attempt = services.db.ref('_rentalCardAttempts/' + proofId);
  const startedAt = Date.now();
  const result = await attempt.transaction(current => current == null ?
    {status: 'pending', startedAt} : undefined, undefined, false);
  if (!result.committed) {
    const status = result.snapshot.val()?.status;
    const proof = rental.form.verifiedCard;
    if (status === 'verified' && proof?.provider === 'square' && proof.proofId === proofId && proof.live === true &&
        proof.confirmedBy === rental.uid && proof.createRequestId === rental.input.createRequestId &&
        proof.reference === rental.input.reference) return {verified: true, live: true};
    throw new HttpsError('aborted', 'This card entry is already being processed or needs review. Check the saved rental.');
  }

  const cleanup = services.db.ref('_rentalCardCleanup/' + proofId);
  const identity = {key: rental.input.key, createRequestId: rental.input.createRequestId,
    locationId: services.location, proofId, createdAt: startedAt};
  let initiated = false;
  let card;
  try {
    requirePending(rental.form);
    card = await square.verify(async () => {
      // A lost create response can still leave an enabled card at Square.
      // The cleanup worker can recover its ID by this unique reference.
      const reserved = await cleanup.transaction(current => current == null ?
        {...identity, awaitingCard: true} : undefined, undefined, false);
      if (!reserved.committed) throw new HttpsError('aborted', 'Check the existing card attempt before retrying.');
      initiated = true;
    });
  } catch (error) {
    if (error.code === 'failed-precondition') {
      if (initiated) await cleanup.remove();
      await attempt.remove();
    }
    throw error;
  }
  const encryptedId = encryptCardId(card.cardId, proofId, services.vaultKey);
  const registered = await cleanup.transaction(current => {
    if (current === null) return null;
    if (current.proofId !== proofId || current.awaitingCard !== true || current.createdAt !== startedAt) return undefined;
    return {...identity, encryptedId};
  }, undefined, false);
  if (!registered.committed || registered.snapshot.val()?.encryptedId !== encryptedId) throw changed();

  const publicCard = {provider: 'square', proofId, brand: card.brand, last4: card.last4, consentVersion};
  // Keep the encrypted marker on uncertain outcomes. The cleanup worker checks
  // the active form before disabling anything. Never overwrite a final return.
  if (await commitVerification(rental, publicCard)) {
    await attempt.transaction(current => current?.status === 'pending' ?
      {status: 'verified', startedAt} : undefined, undefined, false);
    return {verified: true, live: true};
  }
  const orphan = await attempt.transaction(current => current?.status === 'pending' ?
    {status: 'orphan', startedAt} : undefined, undefined, false);
  if (!orphan.committed) throw changed();
  await disableOwnedCard(services, card.cardId, proofId);
  await attempt.set({status: 'disabled'});
  await cleanup.remove();
  throw changed();
}

module.exports = {verifyRentalCard};
