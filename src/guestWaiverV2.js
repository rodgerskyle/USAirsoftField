// The production build verifies the guest identifier's SHA-256 fingerprint.
export function guestFrameKey() {
  const key = (process.env.REACT_APP_USAW_GUEST_SITE_KEY || '').trim();
  const shared = (process.env.REACT_APP_RECAPTCHA_V3_SITE_KEY || '').trim();
  return /^[A-Za-z0-9_-]{40}$/.test(key) && shared && shared !== key ? key : '';
}

export function waiverRoute(uid, party) {
  if (uid || party || process.env.REACT_APP_USAW_GUEST_V2 !== 'true') {
    return { v2: false, sitekey: process.env.REACT_APP_RECAPTCHA_V3_SITE_KEY };
  }
  const sitekey = process.env.REACT_APP_PROJECT_ID === 'usairsoftfield' ? guestFrameKey() : '';
  return { v2: true, sitekey };
}

export function submitGuest(firebase, route, waiverData) {
  if (!route.v2) return firebase.submitWaiver()(waiverData);
  if (!route.sitekey) throw Error('Guest verification is unavailable. Please contact the field.');
  // An uncertain response may already represent a saved waiver. Never retry on the old endpoint.
  return firebase.submitGuestWaiverV2()(waiverData);
}
