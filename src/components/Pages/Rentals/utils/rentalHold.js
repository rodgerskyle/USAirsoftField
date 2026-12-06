// Only a receipt identifier belongs on the rental. Reject card-length digit
// strings, including pasted formatted numbers and numbers after a prefix.
export function validReceiptReference(text) {
    if (typeof text !== 'string') return false;
    const reference = text.trim();
    return reference.length <= 120 && /[a-z0-9]/i.test(reference) &&
        /^[ -~]+$/.test(reference) && !/\d{12,}/.test(reference.replace(/[^a-z0-9]/gi,''));
}

function verifiedReference(form, record) {
    return Boolean(record && typeof record.confirmedBy === 'string' && record.confirmedBy.trim() &&
        Number.isSafeInteger(record.confirmedAt) && record.confirmedAt > 0 &&
        validReceiptReference(form.transaction) && record.reference === form.transaction.trim());
}

export function hasConfirmedHold(form) {
    return verifiedReference(form, form?.depositHold);
}

export function isCardCleanupStarted(form) {
    return form?.cardCleanupRequested === true || form?.cardCleanupStatus === 'pending' || form?.cardCleanupStatus === 'removed';
}

export function cardCleanupMessage(form) {
    if (form?.cardCleanupStatus === 'removed') return 'Rental card disabled in Square. Masked details cleared.';
    return isCardCleanupStarted(form) ? 'Automatic rental card removal in Square is pending.' : '';
}

export function usesHostedCard(form) {
    return form?.hostedCardVersion != null || form?.verifiedCard != null;
}

// Database rules must protect the server's proof. Check it against the current
// booking and receipt again inside each pickup transaction.
export function hasVerifiedCard(form) {
    const card = form?.verifiedCard;
    return Boolean(!isCardCleanupStarted(form) && form?.hostedCardVersion === 1 && card?.provider === 'square' && card.live === true &&
        card.consentVersion === 'rental-v1' &&
        typeof form.createRequestId === 'string' && form.createRequestId.trim() &&
        form.createRequestId === card.createRequestId && verifiedReference(form, card) &&
        typeof card.proofId === 'string' && /^[A-Za-z0-9_-]{43}$/.test(card.proofId) &&
        typeof card.brand === 'string' && /^[A-Z][A-Z_]{0,31}$/.test(card.brand) &&
        typeof card.last4 === 'string' && /^\d{4}$/.test(card.last4));
}

export function previouslyVerifiedRental(form) {
    return Boolean(form?.complete && !form.returned && form.armoryVersion === 1 &&
        Number.isSafeInteger(form.activatedAt) && form.activatedAt > 0 &&
        form.depositHold == null && form.depositHoldVersion == null && !usesHostedCard(form));
}

export function needsHoldReview(form) {
    if (form?.returned || isCardCleanupStarted(form)) return false;
    if (usesHostedCard(form)) return !hasVerifiedCard(form);
    return !previouslyVerifiedRental(form) && !hasConfirmedHold(form);
}

export function paymentReviewMessage(form) {
    return usesHostedCard(form) ? 'Finish secure card setup on the rental form before pickup.' :
        'Confirm the deposit hold at the desk before pickup.';
}
