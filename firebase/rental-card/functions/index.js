'use strict';
const { initializeApp } = require('firebase-admin/app');
const { getAuth } = require('firebase-admin/auth');
const { getDatabaseWithUrl } = require('firebase-admin/database');
const { defineSecret } = require('firebase-functions/params');
const { HttpsError, onCall } = require('firebase-functions/v2/https');
const { verifyRentalCard } = require('./rental-card');

const app = initializeApp();
const token = defineSecret('USAW_SQUARE_ACCESS_TOKEN');
const location = defineSecret('USAW_SQUARE_LOCATION_ID');

const vaultKey = defineSecret('USAW_RENTAL_VAULT_KEY');
const secrets = [token, location, vaultKey];

function services(needsSecrets = true) {
  const project = app.options.projectId || process.env.GCLOUD_PROJECT || process.env.GOOGLE_CLOUD_PROJECT;
  const sandbox = process.env.FUNCTIONS_EMULATOR === 'true';
  let url = 'https://usairsoftfield.firebaseio.com';
  if (sandbox) {
    if (!project?.startsWith('demo-') || !process.env.FIREBASE_AUTH_EMULATOR_HOST || !process.env.FIREBASE_DATABASE_EMULATOR_HOST) {
      throw new HttpsError('failed-precondition', 'Use a demo project with both Auth and Database emulators.');
    }
    url = 'https://' + project + '-default-rtdb.firebaseio.com';
  } else if (project !== 'usairsoftfield') {
    throw new HttpsError('failed-precondition', 'Deploy the rental service to the official USAW Firebase project.');
  }
  return {
    db: getDatabaseWithUrl(url, app), auth: getAuth(app), sandbox,
    ...(needsSecrets && {token: token.value(), location: location.value(), vaultKey: vaultKey.value()}),
  };
}

const {resolveRentalIssue} = require('./issues');
exports.resolveRentalIssue = onCall({region: 'us-central1', timeoutSeconds: 60}, async request => {
  try {
    return await resolveRentalIssue(request, services(false));
  } catch (error) {
    if (error instanceof HttpsError) throw error;
    throw new HttpsError('unavailable', 'Reopen the rental to check whether the review was recorded.');
  }
});

exports.verifyRentalCard = onCall({region: 'us-central1', timeoutSeconds: 60, secrets}, async request => {
  try {
    return await verifyRentalCard(request, services());
  } catch (error) {
    if (error instanceof HttpsError) throw error;
    // Internal errors and provider responses may contain sensitive data.
    throw new HttpsError('unavailable', 'Card verification could not be confirmed. Check the rental and Square before retrying.');
  }
});

const {onValueWritten, onValueDeleted} = require('firebase-functions/v2/database');
const {onSchedule} = require('firebase-functions/v2/scheduler');
const {cleanupRequested, cleanupDeleted, sweepRentalCards} = require('./cleanup');
const cleanupOptions = {region:'us-central1', secrets};
const rentalEvents = {...cleanupOptions, ...(process.env.FUNCTIONS_EMULATOR === 'true' ?
  {} : {instance:'usairsoftfield'})};

async function runCleanup(task) {
  try { await task(services()); }
  catch { throw new Error('Rental card removal needs another attempt or administrator review.'); }
}

// Narrow triggers avoid sending a whole rental form in an event.
exports.cleanupRentalCard = onValueWritten({
  ...rentalEvents, ref:'/rentals/group/{key}/cardCleanupRequested',
}, event => event.data.after.val() === true ?
  runCleanup(service => cleanupRequested(service,event.params.key)) : undefined);

exports.cleanupClosedRentalCard = onValueDeleted({
  ...rentalEvents, ref:'/rentals/group/{key}/verifiedCard',
}, event => runCleanup(service => cleanupDeleted(service,event.params.key,event.data.val())));

exports.sweepRentalCards = onSchedule({
  ...cleanupOptions, schedule:'every 15 minutes', timeoutSeconds:540, maxInstances:1,
}, () => runCleanup(sweepRentalCards));
