'use strict';
const { createHash } = require('node:crypto');
const approved = 'd3a17d800651b66450a91076e6ef424dbf6e4386158b2e766416e3ec790644df';

// The only new client value is the public widget identifier. Never use the verifier secret.
function guestKey(env) {
  // This identifier is the public Google widget ID. Only the private verifier has a secret.
  // Supply the same values to the React build and the standalone Companion frame.
  if (env.NODE_ENV === 'production' && env.REACT_APP_PROJECT_ID === 'usairsoftfield' &&
      env.REACT_APP_USAW_RENTAL_CARDS !== 'sandbox') {
    if (env.REACT_APP_USAW_GUEST_SITE_KEY === undefined) env.REACT_APP_USAW_GUEST_SITE_KEY = '6LeukVUuAAAAAIzgEwPyp_o8LxCZDR_wX8ENQ4PZ';
    if (env.REACT_APP_USAW_GUEST_V2 === undefined) env.REACT_APP_USAW_GUEST_V2 = 'true';
  }
  const key = (env.REACT_APP_USAW_GUEST_SITE_KEY || '').trim();
  const shared = (env.REACT_APP_RECAPTCHA_V3_SITE_KEY || '').trim();
  const flag = env.REACT_APP_USAW_GUEST_V2 || 'false';
  if (!['true', 'false'].includes(flag)) throw Error('Invalid guest waiver rollout flag.');
  if (!key && flag === 'false') return '';
  if (!/^[A-Za-z0-9_-]{40}$/.test(key) || !/^[A-Za-z0-9_-]+$/.test(shared) || key === shared ||
      createHash('sha256').update(key, 'utf8').digest('hex') !== approved) {
    throw Error('The guest waiver public key was not approved for this build.');
  }
  if (flag === 'true' && env.REACT_APP_PROJECT_ID !== 'usairsoftfield') {
    throw Error('Unexpected Firebase project for guest waivers.');
  }
  return key;
}

if (require.main === module) {
  process.env.NODE_ENV = 'production';
  require('react-scripts/config/env');
  guestKey(process.env);
  // Keep the verified public configuration in this process for Create React App.
  require('react-scripts/scripts/build');
}
module.exports = { guestKey };
