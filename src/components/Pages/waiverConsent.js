import { encode } from 'firebase-encode';
import { canRegister, restrictedProfile } from '../utils/playerPrivacy';
import { waiverAge } from '../utils/waiverAge';

export const NEWSLETTER_LABEL = 'Email me US Airsoft news and promotions (optional, age 13+)';
export const ACCOUNT_HELP = 'Players must be at least 13 to register. A parent or legal guardian can complete a guest waiver for a child under 13.';
export const GUARDIAN_CONFIRMATION = 'I am this child’s parent or legal guardian. I’m completing the guest waiver using my contact details.';

export function participantAge({ dob, member, guardianManaged }) {
  const age = waiverAge(dob);
  if (age === null) throw new Error('Enter a valid date of birth.');
  if (member && (age < 13 || restrictedProfile(member))) {
    throw new Error('Use a guest waiver without a member profile. A parent or legal guardian must complete it for a child under 13.');
  }
  if (age < 13 && guardianManaged !== true) {
    throw new Error('A parent or legal guardian must complete and confirm the guest waiver.');
  }
  return age;
}

export function marketingConsent(dob, choice) {
  return choice === true && canRegister(dob);
}

// Use the same callable as the public footer, once the primary operation succeeds.
// A newsletter failure must never require another registration or signature.
export async function requestNewsletter(firebase, { email, dob, acceptEmailSubscription }) {
  if (!marketingConsent(dob, acceptEmailSubscription)) return '';
  try {
    const response = await firebase.emailOptMenu()({
      secret: null, email: encode(email.trim().toLowerCase()), choice: 'in',
    });
    if (response?.data?.success !== false && typeof response?.data?.status === 'string' && response.data.status.trim()) {
      return response.data.status;
    }
  } catch {
    // The waiver or registration is already complete. Keep provider details private.
  }
  return 'Newsletter signup could not be confirmed. You can try again using the website footer.';
}
