import { encode } from 'firebase-encode';
import { marketingConsent } from '../utils/playerPrivacy';

// Call only after registration or the waiver succeeds. A newsletter error
// must never prompt staff to repeat a successful account or signature write.
export async function requestNewsletter(firebase, { email, dob, acceptEmailSubscription }) {
  if (!marketingConsent(dob, acceptEmailSubscription)) return '';
  try {
    const result = await firebase.emailOptMenu()({
      secret: null, email: encode(email.trim().toLowerCase()), choice: 'in',
    });
    if (result?.data?.success !== false && result?.data?.status) return result.data.status;
  } catch {
    // The form is saved. The participant may retry via the public newsletter form.
  }
  return 'Newsletter signup could not be confirmed. You may retry using the website footer.';
}
