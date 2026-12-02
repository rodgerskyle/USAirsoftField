'use strict';
const { createHash } = require('node:crypto');
const { HttpsError } = require('firebase-functions/v2/https');

const hexKey = /^[a-f0-9]{64}$/;
const digest = value => createHash('sha256').update(JSON.stringify(value)).digest('hex');
const fieldDate = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'America/Los_Angeles', year: 'numeric', month: '2-digit', day: '2-digit',
});
const partyMonths = ['Jan.', 'Feb.', 'March', 'April', 'May', 'June', 'July', 'Aug.', 'Sept.', 'Oct.', 'Nov.', 'Dec.'];
const changed = () => new HttpsError('failed-precondition', 'This reservation or organizer changed. Reopen the saved party and verify the organizer before texting.');
const uncertain = () => new HttpsError('unavailable', 'The text may already have been sent. Check the USAW messaging log before trying to send it again.');

function mobile(value) {
  if (typeof value !== 'string' || !/^[+\d\s().-]+$/.test(value)) return null;
  const compact = value.replace(/[\s().-]/g, '');
  if (/^\+[1-9]\d{7,14}$/.test(compact)) return compact;
  if (/^1?\d{10}$/.test(compact)) return '+1' + compact.slice(-10);
  return null;
}

// Match the website's partyBookingReference, including legacy bookings without an explicit ID.
function matchesBooking(row, date, partyKey) {
  const title = typeof row?.title === 'string' && row.title.trim();
  if (!title || ![row.start, row.end].every(value => typeof value === 'string' &&
      /(?:Z|[+-]\d\d:\d\d)$/i.test(value) && Number.isFinite(Date.parse(value)))) return false;
  const start = new Date(row.start);
  const end = new Date(row.end);
  if (end <= start || fieldDate.format(start) !== date) return false;
  const size = typeof row.size === 'number' || (typeof row.size === 'string' && /^\d+$/.test(row.size.trim())) ? Number(row.size) : 0;
  const fingerprint = digest([title, start.toISOString(), end.toISOString(), Number.isSafeInteger(size) && size > 0 ? size : null]);
  const id = typeof row.bookingId === 'string' && hexKey.test(row.bookingId) ? row.bookingId : fingerprint;
  return (id === fingerprint ? fingerprint : digest([id, fingerprint])) === partyKey;
}

async function currentChecklist(request, date, partyKey, db, http) {
  const authorization = request.rawRequest?.headers?.authorization;
  if (!request.auth?.uid || typeof authorization !== 'string' || !/^Bearer \S+$/i.test(authorization)) {
    throw new HttpsError('unauthenticated', 'Sign in with your USAW staff account.');
  }
  const path = 'users/' + request.auth.uid;
  const [roles, removed] = await Promise.all([db.ref(path + '/roles').get(), db.ref(path + '/accountRemovedAt').get()]);
  const saved = roles.val();
  const allowed = ['ADMIN', 'WAIVER'].some(role => {
    const flag = saved?.[role];
    return flag === true || flag === 1 || (typeof flag === 'string' && [role.toLowerCase(), 'true', '1'].includes(flag.trim().toLowerCase()));
  });
  if (!allowed || removed.val()) throw new HttpsError('permission-denied', 'Sign in with a USAW Party Calendar staff account.');
  const url = new URL('https://app.usairsoftfield.com/api/party-check-in');
  url.search = new URLSearchParams({ date, partyKey });
  let result;
  try {
    result = await http(url, { headers: { Authorization: authorization, Origin: 'https://www.usairsoftfield.com' },
      redirect: 'error', signal: AbortSignal.timeout(8000) });
  } catch {
    throw new HttpsError('unavailable', 'The party checklist could not be verified. Try again after reconnecting.');
  }
  if (result.status === 401 || result.status === 403) throw new HttpsError('permission-denied', 'Sign in with a USAW Party Calendar staff account.');
  if (!result.ok) throw new HttpsError('unavailable', 'The party checklist could not be verified. Reopen the booking and try again.');
  const data = await result.json().catch(() => null);
  const group = data?.group;
  if (data?.needsReview || group?.partyStatus === 'review' || group?.date !== date ||
      !hexKey.test(group.organizerToken) || group.organizerToken !== request.data.expectedOrganizerToken) throw changed();
  return group.organizerToken;
}

function provider(config) {
  const { accountSid, authToken, messagingServiceSid } = config;
  if (!/^AC[0-9a-f]{32}$/i.test(accountSid || '') || !authToken || !/^MG[0-9a-f]{32}$/i.test(messagingServiceSid || '')) {
    throw new HttpsError('failed-precondition', 'USAW business texting is not configured yet.');
  }
  return {
    url: 'https://api.twilio.com/2010-04-01/Accounts/' + accountSid + '/Messages.json',
    headers: { Authorization: 'Basic ' + Buffer.from(accountSid + ':' + authToken).toString('base64'),
      'Content-Type': 'application/x-www-form-urlencoded' },
    messagingServiceSid,
  };
}

async function sendPartyOrganizerText(request, { db, config, http = fetch }) {
  const { date, partyKey, expectedPhone, expectedFirstName, expectedOrganizerToken } = request.data || {};
  if (typeof date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(date) ||
      typeof partyKey !== 'string' || !hexKey.test(partyKey) || typeof expectedOrganizerToken !== 'string' || !hexKey.test(expectedOrganizerToken)) throw changed();
  const organizerToken = await currentChecklist(request, date, partyKey, db, http);
  const rows = (await db.ref('calendar').get()).val();
  const matches = Object.values(rows || {}).filter(row => matchesBooking(row, date, partyKey));
  if (matches.length !== 1) throw changed();
  const phone = mobile(matches[0].organizerPhone);
  const firstName = typeof matches[0].organizerFirstName === 'string' && matches[0].organizerFirstName.trim();
  if (!phone || phone !== mobile(expectedPhone) || !firstName || typeof expectedFirstName !== 'string' || firstName !== expectedFirstName.trim() ||
      firstName.length > 60 || /[\x00-\x1f\x7f]/.test(firstName)) throw changed();
  const month = partyMonths[Number(date.slice(5, 7)) - 1];
  const day = Number(date.slice(-2));
  const partyDate = month + ' ' + day;
  const organizerLink = 'https://www.usairsoftfield.com/group-check-in#organizer/' + organizerToken;
  const body = 'US Airsoft World: Hi ' + firstName + '! Your private ' + partyDate + ' party link: ' + organizerLink +
    '\nTap "Share guest invitation" to text families. For players already added, send their own link.' +
    '\nReply STOP to unsubscribe.';
  const service = provider(config);
  // Keep the original receipt key so template edits cannot resend a previously claimed text.
  const originalChecklist = 'US Airsoft World: Hi ' + firstName + '! Here’s your private organizer checklist for your ' + partyDate +
    ' party: ' + organizerLink + '\nOpen it to add players and share their guest checklists. Please keep this link for yourself.';
  const receipt = db.ref('_partyOrganizerTexts/' + partyKey + '/' + digest([phone, originalChecklist]));
  const lastFour = phone.slice(-4);
  const claimed = await receipt.transaction(current => current == null ? { status: 'pending', lastFour, startedAt: Date.now() } : undefined);
  if (!claimed.committed) {
    if (claimed.snapshot.val()?.status === 'accepted') return { status: 'accepted', lastFour };
    throw uncertain();
  }

  // A timeout can occur after Twilio creates the message. Leave the reservation claimed
  // until staff reconcile it instead of issuing a second text for an unknown outcome.
  let response;
  try {
    response = await http(service.url, { method: 'POST', headers: service.headers, redirect: 'error',
      signal: AbortSignal.timeout(10000), body: new URLSearchParams({ To: phone, Body: body, MessagingServiceSid: service.messagingServiceSid }) });
  } catch { throw uncertain(); }
  if (response.status >= 400 && response.status < 500 && response.status !== 408) {
    await receipt.remove();
    throw new HttpsError('failed-precondition', 'The texting service declined the message. Check the organizer’s number and the USAW messaging account before trying again.');
  }
  const result = await response.json().catch(() => null);
  if (!response.ok || typeof result?.sid !== 'string' || !/^(?:SM|MM)[0-9a-f]{32}$/i.test(result.sid)) throw uncertain();
  try {
    await receipt.set({ status: 'accepted', lastFour, sid: result.sid, acceptedAt: Date.now() });
  } catch { throw uncertain(); }
  return { status: 'accepted', lastFour };
}

module.exports = { sendPartyOrganizerText };
