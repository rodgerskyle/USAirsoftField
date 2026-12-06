'use strict';
const {createCipheriv, createDecipheriv, randomBytes} = require('node:crypto');
const {HttpsError} = require('firebase-functions/v2/https');

const proofPattern = /^[A-Za-z0-9_-]{43}$/;
const idPattern = /^ccof:[A-Za-z0-9_-]{1,256}$/;
const invalid = () => new HttpsError('failed-precondition', 'The rental card vault needs administrator review.');

function readVaultKey(value) {
  if (typeof value !== 'string') throw invalid();
  const bytes = Buffer.from(value.trim(), 'base64');
  if (bytes.length !== 32 || bytes.toString('base64') !== value.trim()) throw invalid();
  return bytes;
}

function encryptCardId(cardId, proofId, vaultKey) {
  if (!proofPattern.test(proofId) || !idPattern.test(cardId)) throw invalid();
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', readVaultKey(vaultKey), iv);
  cipher.setAAD(Buffer.from(proofId, 'utf8'));
  const encrypted = Buffer.concat([cipher.update(cardId, 'utf8'), cipher.final()]);
  return 'v1.' + Buffer.concat([iv, cipher.getAuthTag(), encrypted]).toString('base64url');
}

function decryptCardId(encryptedId, proofId, vaultKey) {
  if (!proofPattern.test(proofId) || typeof encryptedId !== 'string' || !/^v1\.[A-Za-z0-9_-]{46,386}$/.test(encryptedId)) throw invalid();
  const bytes = Buffer.from(encryptedId.slice(3), 'base64url');
  try {
    const decipher = createDecipheriv('aes-256-gcm', readVaultKey(vaultKey), bytes.subarray(0, 12));
    decipher.setAAD(Buffer.from(proofId, 'utf8'));
    decipher.setAuthTag(bytes.subarray(12, 28));
    const cardId = Buffer.concat([decipher.update(bytes.subarray(28)), decipher.final()]).toString('utf8');
    if (!idPattern.test(cardId)) throw invalid();
    return cardId;
  } catch { throw invalid(); }
}

module.exports = {readVaultKey, encryptCardId, decryptCardId};
