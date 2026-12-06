import { isCardCleanupStarted } from './rentalHold';
import { runTransaction } from 'firebase/database';
import { appendRentalRow, matchesRental, rentalIdentity } from './openRental';

// Keep the exact form that was chosen at the time of selection. A numeric
// rental key can be reused after a form closes while the waiver is being signed.
export function selectWaiverRental(forms, key) {
    const form = key == null ? null : forms?.[key];
    if (!form?.name || form.returned || isCardCleanupStarted(form)) return null;
    return { key, identity: rentalIdentity(form), transaction: form.transaction || null };
}

export async function appendWaiverParticipant(firebase, selection, participant) {
    if (!selection) throw new Error('Select a current rental group or clear the group selection.');
    let reviewed = false;
    const result = await runTransaction(firebase.rentalGroup(selection.key), form => {
        reviewed = Boolean(form);
        if (!form) return null; // A cold local cache may precede the server copy.
        if (isCardCleanupStarted(form) || !matchesRental(form, selection.identity) ||
            (!selection.identity.requestId && (form.transaction || null) !== selection.transaction)) {
            throw new Error('That rental group has changed. Select it again.');
        }
        const people = form.participants || {};
        const rows = Object.values(people).filter(Boolean);
        const alreadyAdded = rows.some(person => participant.ref ? person.ref === participant.ref : person.name === participant.name);
        if (alreadyAdded) return form;
        if (form.size != null && String(form.size).trim() && rows.length >= Number(form.size)) throw new Error('That rental group is already full.');
        // Preserve even sparse/person-specific keys referenced by gear history.
        const participants = Array.isArray(people) ? [...people] : { ...people };
        appendRentalRow(participants, participant);
        return { ...form, participants };
    }, { applyLocally: false });
    if (!result.committed || !reviewed) throw new Error('The selected rental group is no longer available. Select it again.');
}
