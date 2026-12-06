import { isCardCleanupStarted } from './rentalHold';
import { v4 as uuid } from 'uuid';
import { verifyBirthdayGroup } from './birthdayGroupVerification';
import { applyBirthdayRentalChange } from './birthdayHolds';
import { runTransaction } from 'firebase/database';
import { mergeRentalRoster, rentalGroupSource } from './groupRentalRoster';

export function rentalRows(value) {
    return value && typeof value === 'object' ? Object.values(value).filter(Boolean) : [];
}

export function rentalParticipants(value) {
    return rentalRows(value).map(person => ({ ...person, rentals: rentalRows(person.rentals) }));
}

export function rentalIdentity(form) {
    if (!form) return null;
    return { requestId: form.createRequestId || null, groupId: form.checkInGroup?.id || null, name: form.name || '' };
}

export function matchesRental(current, expected) {
    if (!current || current.returned) return false;
    if (!expected) return true;
    const actual = rentalIdentity(current);
    return actual.requestId === expected.requestId && (!expected.groupId || actual.groupId === expected.groupId) &&
        (Boolean(expected.requestId) || actual.name === expected.name);
}

export async function changeOpenRental(ref, transform, expected) {
    const result = await runTransaction(ref, current => {
        if (isCardCleanupStarted(current) || !matchesRental(current, expected)) return undefined;
        return transform(current);
    }, { applyLocally: false });
    if (!result.committed) throw new Error('The rental form changed or was returned. Reopen it and try again.');
    return result.snapshot.val();
}

// Rental names are visit records. Resolve the reviewed renter on the current form
// so an edit cannot detach their gear or write to a different, same-name player.
export function renameRentalParticipant(ref, form, index, reviewed, enteredName) {
    const name = enteredName.trim();
    if (!name || name.length > 120) throw new Error('Enter a rental player name of up to 120 characters.');
    return changeOpenRental(ref, current => {
        const rows = Object.entries(current.participants || {}).filter(([, person]) => person);
        let selected;
        if (reviewed.groupEntryId || reviewed.ref) {
            const matches = rows.filter(([, person]) => reviewed.groupEntryId
                ? person.groupId === reviewed.groupId && person.groupEntryId === reviewed.groupEntryId
                : person.ref === reviewed.ref && Boolean(person.isDigital) === Boolean(reviewed.isDigital));
            if (matches.length === 1) selected = matches[0];
        } else {
            // Old forms may store only names. Use the displayed position only
            // while the previously displayed roster is still intact.
            const before = rentalParticipants(form.participants);
            const now = rentalParticipants(current.participants).slice(0, before.length);
            if (JSON.stringify(before[index]) === JSON.stringify(reviewed) && JSON.stringify(before) === JSON.stringify(now)) {
                selected = rows[index];
            }
        }
        if (!selected) throw new Error('The rental roster changed. Reopen the player and try again.');
        const [key, person] = selected;
        if (person.name !== reviewed.name && person.name !== name) {
            throw new Error('Another staff member changed this name. Cancel to review their change.');
        }
        const participants = Array.isArray(current.participants) ? [...current.participants] : { ...current.participants };
        participants[key] = { ...person, name };
        return { ...current, participants };
    }, rentalIdentity(form));
}

export function appendRentalRow(collection, row) {
    if (Array.isArray(collection)) collection.push(row);
    else {
        // Append after existing keys in Firebase's numeric-key order.
        const keys = Object.keys(collection);
        const next = keys.reduce((max, key) => /^\d+$/.test(key) ? Math.max(max, Number(key)) : max, -1) + 1;
        if (keys.every(key => /^\d+$/.test(key)) && Number.isSafeInteger(next)) collection[next] = row;
        else collection[uuid()] = row;
    }
}

function groupClaimChange(previous, next, key) {
    const id = next.group?.[key]?.birthdayHoldId;
    const hold = next.birthdayHolds?.[id];
    if (!hold) return null;
    const before = new Map(rentalRows(previous.birthdayHolds?.[id]?.items).map(item => [String(item.value), item.claimed || 0]));
    const items = rentalRows(hold.items).flatMap(item => {
        const from = before.get(String(item.value)) || 0;
        return from !== (item.claimed || 0) ? [{ value: item.value, label: item.label || String(item.value), from, to: item.claimed }] : [];
    });
    return items.length ? { id, instance: hold.instance || id, title: hold.title, items } : null;
}

export function previewGroupClaim(desk, key, group, proof) {
    if (!desk.birthdayHolds || !desk.group?.[key]) return null;
    const previous = verifyBirthdayGroup(desk, group, proof);
    const next = { ...previous, group: { ...previous.group, [key]: { ...previous.group[key], checkInGroup: rentalGroupSource(group) } } };
    return groupClaimChange(previous, applyBirthdayRentalChange(previous, next, key), key);
}

export async function importRentalParticipants(rentalsRef, key, group, entries, expected, groupProof, reviewedClaim = null) {
    const source = rentalGroupSource(group);
    let linked = false;
    const result = await runTransaction(rentalsRef, desk => {
        linked = false;
        if (desk === null) return null;
        desk = verifyBirthdayGroup(desk, source, groupProof);
        const forms = desk.group || {};
        const current = forms[key];
        if (isCardCleanupStarted(current) || !matchesRental(current, expected)) return undefined;
        if (current.checkInGroup && current.checkInGroup.id !== source.id) {
            throw new Error('This rental form is linked to another group.');
        }
        const alreadyLinked = Object.entries(forms).some(([otherKey, other]) =>
            otherKey !== String(key) && other && !other.returned && other.checkInGroup?.id === source.id);
        if (alreadyLinked) throw new Error('This group already has another open rental form.');
        const previous = rentalRows(current.participants);
        const merged = mergeRentalRoster(previous, group, entries);
        const participants = Array.isArray(current.participants) || !current.participants ? [...(current.participants || [])] : { ...current.participants };
        for (const person of merged.slice(previous.length)) appendRentalRow(participants, person);
        const next = Array.isArray(forms) ? [...forms] : { ...forms };
        next[key] = { ...current, checkInGroup: source, participants, size: Math.max(Number(current.size) || 0, merged.length) };
        const updated = applyBirthdayRentalChange(desk, { ...desk, group: next }, key);
        if (JSON.stringify(groupClaimChange(desk, updated, key)) !== JSON.stringify(reviewedClaim)) {
            throw new Error('The birthday gear claim changed. Review the group and its quantities again.');
        }
        linked = true;
        return updated;
    }, { applyLocally: false });
    if (!result.committed || !linked) throw new Error('This rental form was returned or removed. Reopen the rental desk.');
}
