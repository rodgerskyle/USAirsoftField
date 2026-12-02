'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { sendPartyOrganizerText } = require('../party-organizer-text');

const token = 'c'.repeat(64);
const sid = 'SM' + '1'.repeat(32);
const date = '2026-12-12';
const partyKey = '4bee21ccb27c4faca330f4d594ebfbf7b0ca5e262477d4748392bff6815a172a';
const booking = { title: 'Jamie family', size: '10', bookingId: 'e'.repeat(64),
  start: '2026-12-13T00:00:00Z', end: '2026-12-13T02:00:00Z', organizerFirstName: 'Jamie', organizerPhone: '(530) 555-0123' };
const data = { date, partyKey, expectedPhone: '+15305550123', expectedFirstName: 'Jamie', expectedOrganizerToken: token };
const config = { accountSid: 'AC' + 'a'.repeat(32), authToken: 'fixture', messagingServiceSid: 'MG' + 'b'.repeat(32) };
const reply = (status, json) => ({ status, ok: status >= 200 && status < 300, json: async () => json });

function fixture({ rows = [booking], group = { group: { date, organizerToken: token } }, companionStatus = 200, roles = { WAIVER: true }, removed = false,
  twilio = () => reply(201, { sid, status: 'queued' }) } = {}) {
  const messages = [];
  const receipts = new Map();
  const db = { ref(path) {
    if (path === 'users/staff/roles') return { get: async () => ({ val: () => roles }) };
    if (path === 'users/staff/accountRemovedAt') return { get: async () => ({ val: () => removed }) };
    if (path === 'calendar') return { get: async () => ({ val: () => rows }) };
    assert.match(path, /^_partyOrganizerTexts\/[a-f0-9]{64}\/[a-f0-9]{64}$/);
    return {
      async transaction(action) {
        const next = action(receipts.get(path));
        if (next !== undefined) receipts.set(path, next);
        return { committed: next !== undefined, snapshot: { val: () => receipts.get(path) } };
      },
      async set(value) { receipts.set(path, value); },
      async remove() { receipts.delete(path); },
    };
  } };
  async function http(url, options) {
    if (new URL(url).origin === 'https://app.usairsoftfield.com') {
      assert.equal(options.headers.Authorization, 'Bearer fixture-staff');
      assert.equal(new URL(url).pathname, '/api/party-check-in');
      return reply(companionStatus, group);
    }
    assert.equal(url, 'https://api.twilio.com/2010-04-01/Accounts/' + config.accountSid + '/Messages.json');
    assert.equal(options.method, 'POST');
    assert.equal(options.redirect, 'error');
    messages.push(Object.fromEntries(options.body));
    return twilio();
  }
  return { messages, receipts, send: (input = {}, auth = { uid: 'staff' }) => sendPartyOrganizerText({
    auth, rawRequest: { headers: { authorization: 'Bearer fixture-staff' } }, data: { ...data, ...input },
  }, { db, http, config }) };
}

test('one text uses the saved phone, exact copy, website checklist, and Pacific party date', async () => {
  const x = fixture();
  const expected = { status: 'accepted', lastFour: '0123' };
  const results = await Promise.allSettled([x.send(), x.send()]);
  assert.ok(results.some(result => result.status === 'fulfilled' && result.value.status === 'accepted'));
  assert.deepEqual(await x.send(), expected);
  assert.deepEqual(x.messages, [{ To: '+15305550123', MessagingServiceSid: config.messagingServiceSid,
    Body: 'US Airsoft World: Hi Jamie! Here’s your private organizer checklist for your Dec. 12 party: https://www.usairsoftfield.com/group-check-in#organizer/' + token +
        '\nOpen it to add players and share their guest checklists. Please keep this link for yourself.\nReply STOP to unsubscribe.' }]);
  assert.equal(x.receipts.size, 1);
  assert.doesNotMatch(JSON.stringify([...x.receipts.values()]), /Jamie|5305550123|checklist|cccccccc/);
});

test('receipts created before the opt-out line was added still prevent a second send', async () => {
  const x = fixture();
  const path = '_partyOrganizerTexts/' + partyKey + '/2976b2a2e14258fa82dfbadb3bd7f58d7b682c121ae3af971267c2a465851a19';
  x.receipts.set(path, { status: 'pending', lastFour: '0123', startedAt: 1 });
  await assert.rejects(x.send(), { code: 'unavailable' });
  x.receipts.set(path, { status: 'accepted', lastFour: '0123', sid, acceptedAt: 2 });
  assert.deepEqual(await x.send(), { status: 'accepted', lastFour: '0123' });
  assert.equal(x.messages.length, 0);
  assert.equal(x.receipts.size, 1);
});

test('legacy fingerprint still identifies its booking and international saved numbers retain their country code', async () => {
  const x = fixture({ rows: [{ ...booking, bookingId: undefined, organizerPhone: '+44 (7700) 900123' }] });
  await x.send({ partyKey: '5f8822e1ef22ef7c2863356135174b35f73dc749f057535ad0a918a99c5d036a', expectedPhone: '+447700900123' });
  assert.equal(x.messages[0].To, '+447700900123');
});

test('refuses unsigned, nonstaff, changed, ambiguous and unlinked bookings before contacting the SMS provider', async () => {
  const cases = [
    [fixture(), {}, null], [fixture({ roles: { ADMIN: false, WAIVER: 'false' } }), {}],
    [fixture({ removed: true }), {}], [fixture({ companionStatus: 403 }), {}],
    [fixture(), { expectedOrganizerToken: 'a'.repeat(64) }], [fixture(), { expectedPhone: '5305559999' }],
    [fixture(), { expectedFirstName: 'Pat' }], [fixture({ group: { needsReview: true, group: { date, organizerToken: token } } }), {}],
    [fixture({ group: { group: null } }), {}], [fixture({ rows: [booking, booking] }), {}],
  ];
  for (const [x, input, auth] of cases) {
    await assert.rejects(x.send(input, auth), err => ['unauthenticated', 'permission-denied', 'failed-precondition'].includes(err.code));
    assert.equal(x.messages.length, 0);
    assert.equal(x.receipts.size, 0);
  }
});

test('an explicit rejection permits retry, while an uncertain submission stays held against duplicates', async () => {
  let attempt = 0;
  const rejected = fixture({ twilio: () => ++attempt === 1 ? reply(400, {}) : reply(201,{ sid }) });
  await assert.rejects(rejected.send(), { code: 'failed-precondition' });
  assert.equal((await rejected.send()).status, 'accepted');
  const uncertain = fixture({ twilio: () => { throw Error('network timeout'); } });
  await assert.rejects(uncertain.send(), { code: 'unavailable' });
  await assert.rejects(uncertain.send(), { code: 'unavailable' });
  assert.equal(uncertain.messages.length, 1);
  assert.equal([...uncertain.receipts.values()][0].status, 'pending');
});
