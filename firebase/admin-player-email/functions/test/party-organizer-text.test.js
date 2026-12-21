'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { sendPartyOrganizerText } = require('../party-organizer-text');

const token = 'c'.repeat(64);
const sid = 'SM' + '1'.repeat(32);
const resendSid = 'SM' + '2'.repeat(32);
const date = '2026-12-12';
const partyKey = '4bee21ccb27c4faca330f4d594ebfbf7b0ca5e262477d4748392bff6815a172a';
const booking = { title: 'Jamie family', size: '10', bookingId: 'e'.repeat(64),
  start: '2026-12-13T00:00:00Z', end: '2026-12-13T02:00:00Z', organizerFirstName: 'Jamie', organizerPhone: '(530) 555-0123' };
const data = { date, partyKey, expectedPhone: '+15305550123', expectedFirstName: 'Jamie', expectedOrganizerToken: token };
const { expectedPhone: lookupPhone, ...reference } = data;
const lookup = { ...reference, action: 'status', lookupPhone };
const legacyPath = '_partyOrganizerTexts/' + partyKey + '/2976b2a2e14258fa82dfbadb3bd7f58d7b682c121ae3af971267c2a465851a19';
const config = { accountSid: 'AC' + 'a'.repeat(32), authToken: 'fixture', messagingServiceSid: 'MG' + 'b'.repeat(32) };
const reply = (status, json) => ({ status, ok: status >= 200 && status < 300, json: async () => json });

function fixture({ rows = [booking], group = { group: { date, organizerToken: token } }, companionStatus = 200, roles = { WAIVER: true }, removed = false,
  twilio = () => reply(201, { sid, status: 'queued' }) } = {}) {
  const messages = [];
  const receipts = new Map();
  const snapshot = value => ({ val: () => value ?? null });
  const db = { ref(path) {
    if (path === 'users/staff/roles') return { get: async () => ({ val: () => roles }) };
    if (path === 'users/staff/accountRemovedAt') return { get: async () => ({ val: () => removed }) };
    if (path === 'calendar') return { get: async () => ({ val: () => rows }) };
    assert.match(path, /^_partyOrganizerTexts\/[a-f0-9]{64}\/[a-f0-9]{64}$/);
    return {
      async get() { return snapshot(receipts.get(path)); },
      async transaction(action) {
        const next = action(receipts.get(path) ?? null);
        if (next === null) receipts.delete(path);
        else if (next !== undefined) receipts.set(path, next);
        return { committed: next !== undefined, snapshot: snapshot(receipts.get(path)) };
      },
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
  const call = (payload, auth = { uid: 'staff' }) => sendPartyOrganizerText({
    auth, rawRequest: { headers: { authorization: 'Bearer fixture-staff' } }, data: payload,
  }, { db, http, config });
  return { messages, receipts,
    send: (input, auth) => call({ ...data, ...input }, auth),
    status: (input, auth) => call({ ...lookup, ...input }, auth),
    resend: (expectedCount, input, auth) => call({ ...data, ...input, action: 'resend', expectedCount }, auth),
  };
}

test('one text uses the saved phone, exact copy, website checklist, and Pacific party date', async () => {
  const x = fixture();
  assert.deepEqual(await x.status(), { status: 'unsent', lastFour: '0123', count: 0 });
  assert.equal(x.receipts.size, 0);
  assert.equal(x.messages.length, 0);
  const results = await Promise.allSettled([x.send(), x.send()]);
  const accepted = results.find(result => result.status === 'fulfilled')?.value;
  assert.ok(accepted?.acceptedAt > 0);
  assert.deepEqual(accepted, { status: 'accepted', lastFour: '0123', count: 1, acceptedAt: accepted.acceptedAt });
  assert.deepEqual(await x.status(), accepted);
  assert.deepEqual(await x.send(), { ...accepted, alreadySent: true });
  assert.deepEqual(x.messages, [{ To: '+15305550123', MessagingServiceSid: config.messagingServiceSid,
    Body: 'US Airsoft World: Hi Jamie! Your private Dec. 12 party link: https://www.usairsoftfield.com/group-check-in#organizer/' + token +
        '\nTap "Share guest invitation" to text families. For players already added, send their own link.\nReply STOP to unsubscribe.' }]);
  assert.equal(x.receipts.size, 1);
  assert.doesNotMatch(JSON.stringify([...x.receipts.values()]), /Jamie|5305550123|checklist|cccccccc/);
});

test('existing pending and accepted receipts still prevent a second send after SMS copy changes', async () => {
  const x = fixture();
  x.receipts.set(legacyPath, { status: 'pending', lastFour: '0123', startedAt: 1 });
  assert.deepEqual(await x.status(), { status: 'pending', lastFour: '0123', count: 0, acceptedAt: null });
  await assert.rejects(x.send(), { code: 'unavailable' });
  await assert.rejects(x.resend(1), { code: 'unavailable' });
  x.receipts.set(legacyPath, { status: 'accepted', lastFour: '0123', sid, acceptedAt: 2 });
  const original = { status: 'accepted', lastFour: '0123', count: 1, acceptedAt: 2 };
  assert.deepEqual(await x.status(), original);
  assert.deepEqual(await x.send(), { ...original, alreadySent: true });
  assert.equal(x.messages.length, 0);
  assert.equal(x.receipts.size, 1);
  const sent = await x.resend(1);
  assert.equal(sent.count, 2);
  assert.deepEqual(await x.status(), sent);
  assert.equal(x.messages.length, 1);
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
    const denied = err => ['unauthenticated', 'permission-denied', 'failed-precondition'].includes(err.code);
    await assert.rejects(x.send(input, auth), denied);
    await assert.rejects(x.status(input.expectedPhone ? { lookupPhone: input.expectedPhone } : input, auth), denied);
    await assert.rejects(x.resend(1, input, auth), denied);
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

test('a confirmed resend consumes the displayed count once across desks and keeps provider history private', async t => {
  const started = Date.parse('2026-12-05T13:00:00Z');
  t.mock.timers.enable({ apis: ['Date'], now: started });
  let calls = 0;
  const x = fixture({ twilio: () => reply(201, { sid: ++calls === 1 ? sid : resendSid }) });
  await assert.rejects(x.resend(0), { code: 'aborted' });
  await assert.rejects(x.send({ action: 'unknown' }), { code: 'failed-precondition' });
  await assert.rejects(x.send({ action: 'status' }), { code: 'failed-precondition' });
  assert.equal(x.messages.length, 0);
  const first = await x.send({ action: 'send' });
  assert.equal(first.acceptedAt, started);
  for (const count of [undefined, '1', 0, 2]) await assert.rejects(x.resend(count), { code: 'aborted' });
  assert.equal(x.messages.length, 1);
  t.mock.timers.tick(60000);
  const results = await Promise.allSettled([x.resend(1), x.resend(1)]);
  const second = { status: 'accepted', lastFour: '0123', count: 2, acceptedAt: started + 60000 };
  assert.deepEqual(results.filter(r => r.status === 'fulfilled').map(r => r.value), [second]);
  assert.deepEqual(await x.status(), second);
  assert.deepEqual(await x.send(), { ...second, alreadySent: true });
  await assert.rejects(x.resend(1), { code: 'aborted' });
  assert.equal(x.messages.length, 2);
  assert.deepEqual(x.messages[0], x.messages[1]);
  const saved = [...x.receipts.values()][0];
  assert.equal(saved.sid, resendSid);
  assert.deepEqual(saved.history.send_1, { sid, acceptedAt: started });
});

test('an explicit resend rejection restores the accepted receipt and permits another deliberate retry', async () => {
  const responses = [reply(201, { sid }), reply(400, {}), reply(201, { sid: resendSid })];
  const x = fixture({ twilio: () => responses.shift() });
  const first = await x.send();
  await assert.rejects(x.resend(1), { code: 'failed-precondition' });
  assert.deepEqual(await x.status(), first);
  assert.equal((await x.send()).alreadySent, true);
  assert.equal(x.messages.length, 2);
  assert.equal((await x.resend(1)).count, 2);
  assert.equal(x.messages.length, 3);
});

test('an unconfirmed resend preserves prior acceptance and blocks further sends pending reconciliation', async () => {
  const responses = [reply(201, { sid }), reply(408, {})];
  const x = fixture({ twilio: () => responses.shift() });
  const first = await x.send();
  await assert.rejects(x.resend(1), { code: 'unavailable' });
  assert.deepEqual(await x.status(), { ...first, status: 'pending' });
  await assert.rejects(x.send(), { code: 'unavailable' });
  await assert.rejects(x.resend(1), { code: 'unavailable' });
  assert.equal(x.messages.length, 2);
  assert.equal([...x.receipts.values()][0].sid, sid);
});

test('name and headcount edits keep the same link history, while another phone or private link starts fresh', async () => {
  const rows = [{ ...booking }];
  const group = { group: { date, organizerToken: token } };
  const x = fixture({ rows, group });
  const first = await x.send();
  rows[0].organizerFirstName = 'Jaime';
  const edit = { expectedFirstName: 'Jaime' };
  assert.deepEqual(await x.status(edit), first);
  rows[0].size = 12;
  edit.partyKey = 'b7716a7b343596ab8e137a0505c4480a99a5dffc1007253f8c6229d01130f6a0';
  assert.deepEqual(await x.status(edit), first);
  assert.equal((await x.send(edit)).alreadySent, true);
  // Even a new number ending in the same four digits requires a separate receipt.
  rows[0].organizerPhone = '9165550123';
  await assert.rejects(x.resend(1, edit), { code: 'failed-precondition' });
  assert.deepEqual(await x.status({ ...edit, lookupPhone: '+19165550123' }), { status: 'unsent', lastFour: '0123', count: 0 });
  assert.equal((await x.send({ ...edit, expectedPhone: '+19165550123' })).count, 1);
  assert.equal(x.messages[1].To, '+19165550123');
  rows[0].organizerPhone = booking.organizerPhone;
  assert.deepEqual(await x.status(edit), first);
  group.group.organizerToken = 'a'.repeat(64);
  assert.equal((await x.status({ ...edit, expectedOrganizerToken: group.group.organizerToken })).status, 'unsent');
  assert.equal(x.messages.length, 2);
});
