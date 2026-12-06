// Only a receipt identifier belongs on the rental. Reject card-length digit
// strings, including pasted formatted numbers and numbers after a prefix.
export function validReceiptReference(text) {
    if (typeof text !== 'string') return false;
    const reference = text.trim();
    return reference.length <= 120 && /[a-z0-9]/i.test(reference) &&
        /^[ -~]+$/.test(reference) && !/\d{12,}/.test(reference.replace(/[^a-z0-9]/gi,''));
}

export function hasConfirmedHold(form) {
    const hold = form?.depositHold;
    return Boolean(hold && typeof hold.confirmedBy === 'string' && hold.confirmedBy.trim() &&
        Number.isSafeInteger(hold.confirmedAt) && hold.confirmedAt > 0 &&
        validReceiptReference(form.transaction) && hold.reference === form.transaction.trim());
}

export function previouslyVerifiedRental(form) {
    return Boolean(form?.complete && !form.returned && form.armoryVersion === 1 &&
        Number.isSafeInteger(form.activatedAt) && form.activatedAt > 0 &&
        form.depositHold == null && form.depositHoldVersion == null);
}

export function needsHoldReview(form) {
    return !previouslyVerifiedRental(form) && !hasConfirmedHold(form);
}
