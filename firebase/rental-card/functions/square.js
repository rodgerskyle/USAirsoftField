'use strict';
const { createHash } = require('node:crypto');
const { HttpsError } = require('firebase-functions/v2/https');

const consentVersion = 'rental-v1';
const consent = 'By typing my name and checking this box, I authorize US Airsoft World to verify and save my card in Square for this rental. Any charge for missing or damaged gear requires my separate approval of the amount. USAW will request card removal after all returns and issues are settled. I can request removal sooner.';
const digest = (...parts) => createHash('sha256').update(JSON.stringify(parts)).digest('base64url');
const unavailable = () => new HttpsError('unavailable', 'Check Square and the rental before retrying. Verification could not be confirmed.');

function squareApi({location, token, sandbox, http = fetch}) {
  if (!token || !/^[a-zA-Z0-9_-]{1,128}$/.test(location || '')) {
    throw new HttpsError('failed-precondition', 'Square verification is unavailable at this rental desk.');
  }
  const root = sandbox ? 'https://connect.squareupsandbox.com' : 'https://connect.squareup.com';

  async function call(path, body) {
    let response;
    try {
      response = await http(root + '/v2/' + path, {
        headers: {Authorization: 'Bearer ' + token, 'Content-Type': 'application/json', 'Square-Version': '2025-10-16'},
        ...(body && {method: 'POST', body: JSON.stringify(body)}),
        redirect: 'error', signal: AbortSignal.timeout(8000),
      });
    } catch { throw unavailable(); }
    if (path === 'cards' && body && [400, 402, 422].includes(response.status)) {
      throw new HttpsError('failed-precondition', 'Square declined verification. Review the card entry with the cardholder.');
    }
    if (!response.ok) throw unavailable();
    const result = await response.json().catch(() => null);
    if (!result || result.errors?.length) throw unavailable();
    return result;
  }

  return call;
}

async function namedCard(call, proofId) {
  const result = await call('cards?reference_id=' + encodeURIComponent(proofId) + '&include_disabled=true');
  if (result.cursor || (result.cards != null && !Array.isArray(result.cards))) throw unavailable();
  if (!result.cards?.length) return null;
  if (result.cards.length !== 1 || result.cards[0]?.reference_id !== proofId) throw unavailable();
  return result.cards[0];
}

function identified(card, expected) {
  if (!card || card.id !== expected.id) throw unavailable();
  for (const field of Object.keys(expected)) {
    if (card[field] != null && card[field] !== expected[field]) throw unavailable();
  }
  return Object.keys(expected).every(field => card[field] === expected[field]) && typeof card.enabled === 'boolean';
}

async function ownedCard(call, expected, created) {
  if (typeof expected.id !== 'string' || !/^ccof:[A-Za-z0-9_-]{1,256}$/.test(expected.id)) throw unavailable();
  if (created && identified(created, expected)) return created;
  const {card} = await call('cards/' + encodeURIComponent(expected.id));
  if (identified(card, expected)) return card;
  // Some Square responses omit read-only ownership fields. Require a
  // positive identity match from a fresh lookup before using the card.
  const listed = await namedCard(call, expected.reference_id);
  if (!identified(listed, expected)) throw unavailable();
  return listed;
}

function squareService(services, {key, createRequestId, reference}, {cardholderName, sourceId}) {
  const {location} = services;
  const call = squareApi(services);
  const customerKey = digest('usaw-rental', location, key, createRequestId, reference, cardholderName, consentVersion);
  const attempt = digest(customerKey, sourceId);

  async function verify(beforeStore) {
    const site = (await call('locations/' + location)).location;
    if (site?.id !== location || site.status !== 'ACTIVE' || !site.merchant_id) throw unavailable();
    const [given, ...family] = cardholderName.split(/\s+/);
    const {customer} = await call('customers', {
      idempotency_key: customerKey, reference_id: customerKey, given_name: given,
      nickname: "USAW " + createRequestId.slice(0,8).toUpperCase(),
      ...(family.length && {family_name: family.join(' ')}),
      note: 'USAW ' + createRequestId.slice(0,8).toUpperCase() + ' · rental ' + createRequestId + '\nUSAW rental consent ' + consentVersion + '\n' + consent,
    });
    if (!customer?.id || customer.reference_id !== customerKey) throw unavailable();
    if (beforeStore) await beforeStore();
    const {card: created} = await call('cards', {
      idempotency_key: attempt, source_id: sourceId,
      card: {customer_id: customer.id, cardholder_name: cardholderName, reference_id: attempt},
    });
    const card = await ownedCard(call, {id: created?.id, merchant_id: site.merchant_id,
      reference_id: attempt, customer_id: customer.id}, created);
    if (card.enabled !== true ||
        typeof card.card_brand !== 'string' || !/^[A-Z][A-Z_]{0,31}$/.test(card.card_brand) ||
        typeof card.last_4 !== 'string' || !/^\d{4}$/.test(card.last_4)) throw unavailable();
    return {provider: 'square', cardId: card.id, brand: card.card_brand, last4: card.last_4, consentVersion};
  }

  return {attempt, verify};
}

async function disableOwnedCard(services, cardId, proofId) {
  if (!/^ccof:[a-zA-Z0-9_-]{1,256}$/.test(cardId) || !/^[a-zA-Z0-9_-]{43}$/.test(proofId)) throw unavailable();
  const call = squareApi(services);
  const site = (await call('locations/' + services.location)).location;
  if (site?.id !== services.location || !site.merchant_id) throw unavailable();
  const path = 'cards/' + encodeURIComponent(cardId);
  const expected = {id: cardId, merchant_id: site.merchant_id, reference_id: proofId};
  const card = await ownedCard(call, expected);
  if (!card.enabled) return;
  const disabled = (await call(path + '/disable', {})).card;
  if (disabled?.id !== cardId || disabled.enabled !== false) throw unavailable();
}

// When the create response was lost, recover only an exact, unique match.
async function disableByReference(services, proofId) {
  if (!/^[a-zA-Z0-9_-]{43}$/.test(proofId)) throw unavailable();
  const call = squareApi(services);
  const card = await namedCard(call, proofId);
  if (!card) return false;
  await disableOwnedCard(services, card.id, proofId);
  return true;
}

module.exports = {squareService, disableOwnedCard, disableByReference, consentVersion};
