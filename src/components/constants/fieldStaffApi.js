import { matchesSignedInEmail, verifySignedInAdminIdentity } from './officialAdminAccount';

const companionOrigin = 'https://app.usairsoftfield.com';
export const fieldStaffPaths = Object.freeze({
  checkIn: '/admin/field/check-in',
  groups: '/admin/field/groups',
  rounds: '/admin/field/rounds',
  operations: '/admin/field/operations',
  teamResults: '/admin/field/team-results',
  missionTools: '/admin/field/mission-tools',
  membership: '/admin/field/membership',
  reports: '/admin/field/reports',
  feedback: '/admin/field/feedback',
  liveMap: '/admin/field/live-map',
  tv: '/barracks-tv',
});

const staffEndpoints = new Set([
  '/api/tech-work',
  '/api/staff-session',
  '/api/staff-round-result-receipts',
  '/api/staff-score-overrides',
  '/api/staff-scheduled-scores',
  '/api/staff-game-timing',
  '/api/staff-player-accounts',
  '/api/staff-player-accounts/email-service',
  '/api/game-day-check-in',
  '/api/round-roster',
  '/api/skirmesh/games',
  '/api/operation-series',
  '/api/hivefall/awards',
  '/api/live-games',
  '/api/member-card/verify',
  '/api/member-card/waiver-name',
  '/api/waivers/review-paper',
  '/api/waivers/retained-members',
  '/api/waivers/membership',
  '/api/waivers/member-pdf',
  '/api/waivers/member-sync',
  '/api/teams',
  '/api/player-feedback',
  '/api/field-mission-tools',
  '/api/check-in-groups',
  '/api/staff-groups',
  '/api/rental-groups',
  '/api/rental-pickups',
  '/api/rental-waivers',
  '/api/staff-waivers',
  '/api/party-check-in',
]);

export class FieldStaffError extends Error {
  constructor(message, status, data) {
    super(message);
    this.status = status;
    this.code = data?.code;
    this.data = data;
  }
}

function companionEndpoint(path) {
  const endpoint = new URL(path, companionOrigin);
  if (endpoint.origin !== companionOrigin || endpoint.username || endpoint.password || endpoint.hash) {
    throw new Error('Invalid field tool endpoint.');
  }
  return endpoint;
}

async function readResponse(response) {
  const data = await response.json().catch(() => null);
  if (!response.ok) {
    const message = typeof data?.error === 'string' ? data.error : 'The field service could not complete this request.';
    throw new FieldStaffError(message, response.status, data);
  }
  if (!data || typeof data !== 'object' || Array.isArray(data)) {
    throw new Error('The field service returned an unreadable response.');
  }
  return data;
}

function requireCurrentAccount(firebase, user, uid) {
  if (!user || user.uid !== uid || firebase.auth.currentUser !== user) {
    throw new FieldStaffError('Sign in with your USAW staff account.', 401);
  }
}

export async function requestStaffFieldTool(firebase, uid, path, { method = 'GET', body, signal } = {}) {
  const endpoint = companionEndpoint(path);
  if (!staffEndpoints.has(endpoint.pathname)) throw new Error('Invalid field tool endpoint.');
  const user = firebase.auth.currentUser;
  requireCurrentAccount(firebase, user, uid);
  if (endpoint.pathname === '/api/staff-session' && method === 'POST' && matchesSignedInEmail(firebase, body?.email)) {
    await verifySignedInAdminIdentity(firebase, user, body.password);
    body = { action: 'unlock-account' };
  }
  const token = await user.getIdToken().catch(error => {
    if (error?.code === 'auth/network-request-failed') {
      throw new FieldStaffError('Could not reach USAW sign-in. Check your connection and retry.', 503);
    }
    throw new FieldStaffError('Your USAW sign-in could not be verified. Sign in again or retry after reconnecting.', 401);
  });
  requireCurrentAccount(firebase, user, uid);

  const headers = { Accept: 'application/json', Authorization: `Bearer ${token}` };
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  const response = await fetch(endpoint.href, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
    credentials: ['/api/tech-work', '/api/staff-player-accounts/email-service', '/api/party-check-in', '/api/rental-groups', '/api/rental-pickups', '/api/rental-waivers', '/api/staff-round-result-receipts', '/api/staff-score-overrides', '/api/staff-scheduled-scores', '/api/member-card/waiver-name', '/api/waivers/review-paper', '/api/waivers/retained-members', '/api/waivers/membership', '/api/waivers/member-pdf', '/api/waivers/member-sync'].includes(endpoint.pathname) ? 'omit' : 'include',
    cache: 'no-store',
    redirect: 'error',
    signal,
  });
  requireCurrentAccount(firebase, user, uid);
  const data = await readResponse(response);
  requireCurrentAccount(firebase, user, uid);
  return data;
}

export async function requestPublicFieldTool(path, { signal } = {}) {
  const endpoint = companionEndpoint(path);
  if (endpoint.pathname !== '/api/live-games' &&
      !['/api/hivefall', '/api/hivefall/sectors', '/api/player-of-month/showcase'].includes(endpoint.pathname + endpoint.search)) {
    throw new Error('Invalid public field display endpoint.');
  }
  const response = await fetch(endpoint.href, {
    headers: { Accept: 'application/json' },
    credentials: 'omit',
    cache: 'no-store',
    redirect: 'error',
    signal,
  });
  return readResponse(response);
}

export async function requestPlayerPoll(user, { vote, mvpVote, signal } = {}) {
  const headers = { Accept: 'application/json' };
  if (user) headers.Authorization = `Bearer ${await user.getIdToken()}`;
  if (signal?.aborted) throw new DOMException('Request canceled', 'AbortError');
  const body = mvpVote ? { action: 'voteMvp', pollId: mvpVote.pollId, nomination: mvpVote.nomination }
    : vote ? { action: 'vote', pollId: vote.pollId, modeId: vote.modeId } : null;
  if (body) headers['Content-Type'] = 'application/json';
  const response = await fetch(companionEndpoint('/api/live-games').href, {
    method: body ? 'POST' : 'GET',
    headers,
    ...(body && { body: JSON.stringify(body) }),
    credentials: 'include',
    cache: 'no-store',
    redirect: 'error',
    signal,
  });
  return readResponse(response);
}

// Member requests use the signed-in identity only. A member cannot submit a target player ID.
export async function requestMyRound(firebase, uid, { body, signal } = {}) {
  const user = firebase.auth.currentUser;
  const checkSession = () => {
    if (signal?.aborted) throw new DOMException('Request canceled', 'AbortError');
    if (!user || user.uid !== uid || firebase.auth.currentUser !== user) {
      throw new FieldStaffError('Sign in to your USAW account to see your round.', 401);
    }
  };
  checkSession();
  const token = await user.getIdToken();
  checkSession();
  const payload = body && {
    action: 'availability', date: body.date, gameId: body.gameId, sittingOut: body.sittingOut,
    revision: body.revision, rosterVersion: body.rosterVersion,
  };
  const response = await fetch(companionEndpoint('/api/round-roster').href, {
    method: payload ? 'POST' : 'GET', credentials: 'omit', cache: 'no-store', redirect: 'error', signal,
    headers: { Accept: 'application/json', Authorization: 'Bearer ' + token, ...(payload && { 'Content-Type': 'application/json' }) },
    ...(payload && { body: JSON.stringify(payload) }),
  });
  checkSession();
  const result = await readResponse(response);
  checkSession();
  return result;
}
