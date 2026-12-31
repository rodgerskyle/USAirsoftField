import { waiverAge } from './waiverAge.js';

export function canRegister(dob, now) {
  return waiverAge(dob, now) >= 13;
}

function profileBirthDate(value) {
  if (typeof value !== 'string') return null;
  const iso = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(value.trim());
  const us = /^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/.exec(value.trim());
  if (!iso && !us) return null;
  const [year, month, day] = iso ? iso.slice(1) : [us[3], us[1], us[2]];
  return [year, month.padStart(2, '0'), day.padStart(2, '0')].join('-');
}

// Missing age data is common on legacy profiles, especially staff. Do not
// infer adulthood from that absence or allow it to count as marketing consent.
export function restrictedProfile(player, now) {
  if (!player || typeof player !== 'object' || Array.isArray(player) || player.accountRemovedAt) return true;
  if ([player.privacyRestricted, player.under13].some(value => /^(true|1)$/i.test(String(value).trim()))) return true;
  for (const dob of [player.dob, player.dateOfBirth]) {
    if (dob != null && dob !== '' && !canRegister(profileBirthDate(dob), now)) return true;
  }
  if (player.age != null && player.age !== '') {
    const age = String(player.age).trim();
    if (!/^\d{1,3}$/.test(age) || Number(age) < 13 || Number(age) >= 130) return true;
  }
  return false;
}
