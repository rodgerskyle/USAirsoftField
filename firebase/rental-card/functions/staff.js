'use strict';
const {HttpsError} = require('firebase-functions/v2/https');
const identifier = value => typeof value === 'string' && /^[a-zA-Z0-9_-]{1,128}$/.test(value) &&
  value !== 'prototype' && !Object.hasOwn(Object.prototype, value);
const signIn = () => new HttpsError('unauthenticated', 'Sign in again to manage rentals.');

function enabled(roles, role) {
  const value = roles?.[role];
  return value === true || value === 1 || (typeof value === 'string' && ['1', 'true', role.toLowerCase()].includes(value.trim().toLowerCase()));
}

async function authorize(request, {auth, db}, requireAdmin = false) {
  const uid = request.auth?.uid;
  if (!identifier(uid)) throw signIn();
  const [actor, saved, removed] = await Promise.all([
    auth.getUser(uid), db.ref('users/' + uid + '/roles').get(), db.ref('users/' + uid + '/accountRemovedAt').get(),
  ]);
  const authTime = request.auth.token?.auth_time;
  const revokedAt = Date.parse(actor.tokensValidAfterTime);
  if (actor.disabled || removed.val() || !Number.isFinite(authTime) ||
      (Number.isFinite(revokedAt) && authTime < Math.floor(revokedAt / 1000))) throw signIn();
  const roles = saved.val();
  if (requireAdmin && (roles?.STATIC || !enabled(roles, 'ADMIN'))) {
    throw new HttpsError('permission-denied', 'Use a USAW manager account to resolve this rental.');
  }
  if (roles?.STATIC || !(enabled(roles, 'ADMIN') || enabled(roles, 'WAIVER'))) {
    throw new HttpsError('permission-denied', 'Use a USAW rental desk staff account to verify this card.');
  }
  return uid;
}

module.exports = {authorize, identifier};
