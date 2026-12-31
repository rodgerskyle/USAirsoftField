import { waiverAge } from './waiverAge.js';

export const ACCOUNT_HELP = 'Player accounts require a valid birth date and age 13 or older. For a child under 13, a parent or legal guardian can complete a guest waiver or call (530) 365-1000 for help.';
export const GUARDIAN_CONFIRMATION = 'I am this child’s parent or legal guardian. I’m completing this form for them and using my contact details.';
export const CURRENT_AGREEMENT = 'us-airsoft-inc-v2';
export const PRIVACY_URL = 'https://app.usairsoftfield.com/privacy';
export const DELETE_URL = 'https://app.usairsoftfield.com/#support/delete';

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

export function marketingConsent(dob, optIn, now) {
  return optIn === true && canRegister(dob, now);
}

export function checkGuestWaiver({ dob, member, guardianManaged }, now) {
  const age = waiverAge(dob, now);
  if (age === null) throw new Error('Enter a valid date of birth.');
  if (member && (age < 13 || restrictedProfile(member, now))) {
    throw new Error('Choose another participant and use the guest waiver. ' + ACCOUNT_HELP);
  }
  if (age < 13 && guardianManaged !== true) throw new Error('A parent or legal guardian must complete and confirm this waiver.');
  return { age, agreementVersion: CURRENT_AGREEMENT, ...(age < 13 && { guardianManaged: true }) };
}
