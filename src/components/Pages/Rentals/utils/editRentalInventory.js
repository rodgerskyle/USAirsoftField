import { isCardCleanupStarted } from './rentalHold';
import { readBirthdayGroupProof, verifyBirthdayGroup } from './birthdayGroupVerification';
import { runTransaction } from 'firebase/database';
import { v4 as uuid } from 'uuid';
import { matchesRental, rentalRows } from './openRental';
import { applyBirthdayRentalChange } from './birthdayHolds';
import { heldCount, reservationQuantity } from './rentalGear';

const copyCollection = collection => Array.isArray(collection) ? [...collection] : { ...collection };

function inventorySignature(items) {
    return JSON.stringify(rentalRows(items), (key, value) =>
        value && typeof value === 'object' && !Array.isArray(value)
            ? Object.fromEntries(Object.entries(value).sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0))
            : value);
}

export function unassignedRentalQuantities(available, form, catalog) {
    const counts = Object.create(null);
    const options = new Map(rentalRows(catalog).map(option => [option.value, option]));
    for (const item of rentalRows(available)) {
        const value = String(item.value);
        counts[value] = (counts[value] || 0) + reservationQuantity(form, item, options.get(item.value));
    }
    return counts;
}

export async function editRentalInventory(rentalsRef, review, quantities, verification = {}) {
    const signature = inventorySignature(review.available);
    const desired = new Map(Object.entries(quantities));
    for (const count of desired.values()) {
        if (!Number.isSafeInteger(count) || count < 0) throw new Error('Enter a whole number for each rental type.');
    }
    const newIds = new Map();
    let groupProof;
    if (verification.group && verification.birthdayHolds) {
        const originals = unassignedRentalQuantities(review.available, { createRequestId: review.identity?.requestId }, verification.catalog);
        if ([...desired].some(([value, count]) => count > (originals[value] || 0))) {
            groupProof = await readBirthdayGroupProof(verification.firebase, verification.group, verification.birthdayHolds);
        }
    }

    const result = await runTransaction(rentalsRef, desk => {
        // A cold Firebase cache can initially be empty. Compare against the server
        // before deciding that an open form is missing.
        if (desk === null) return null;
        const form = desk.group?.[review.key];
        if (isCardCleanupStarted(form) || !matchesRental(form, review.identity) || inventorySignature(form.available) !== signature) return undefined;
        const available = rentalRows(form.available);
        const options = copyCollection(desk.options);
        const byType = new Map(rentalRows(options).map(option => [String(option.value),option]));
        const counts = new Map();
        const nextAvailable = [];
        for (const item of available) {
            const type = String(item.value);
            const count = reservationQuantity(form, item, byType.get(type));
            const alreadyCounted = counts.get(type) || 0;
            const keep = Math.min(count, Math.max(0,(desired.get(type) || 0) - alreadyCounted));
            if (keep) nextAvailable.push(keep === count ? item : {...item,amount:keep});
            counts.set(type, alreadyCounted + count);
        }
        if (review.before && [...counts].some(([type, count]) => review.before[type] !== count)) return undefined;
        for (const type of new Set([...counts.keys(), ...desired.keys()])) {
            const delta = (desired.get(type) || 0) - (counts.get(type) || 0);
            if (!delta) continue;
            const matches = Object.entries(options).filter(([, option]) => option && String(option.value) === type);
            if (matches.length !== 1) throw new Error('Check the rental option for ' + type + ' before saving inventory.');
            const [optionKey, option] = matches[0];
            const stock = Number(option.stock ?? 0);
            const max = Number(option.max);
            const nextStock = Math.max(stock,heldCount(desk.group, option)) + delta;
            if (!Number.isSafeInteger(stock) || stock < 0 || !Number.isSafeInteger(nextStock) || nextStock < 0) {
                throw new Error('The in-use count for ' + type + ' needs review.');
            }
            if (delta > 0 && (option.max == null || !Number.isSafeInteger(max) || nextStock > max)) {
                throw new Error('There is not enough available stock for ' + type + '. Review the inventory limit.');
            }
            options[optionKey] = { ...option, stock: nextStock };
            if (delta > 0) {
                // The Firebase SDK can replay this callback as other forms reserve
                // equipment. Give the same requested units the same IDs each time.
                if (!newIds.has(type)) newIds.set(type, Array.from({ length: delta }, () => uuid()));
                for (const id of newIds.get(type)) {
                    nextAvailable.push({ value: option.value, label: option.label || type, id, number: '', checked: false });
                }
            }
        }
        if (newIds.size) desk = verifyBirthdayGroup(desk, form.checkInGroup, groupProof, form.birthdayHoldId, form.birthdayHoldInstance);
        const group = copyCollection(desk.group);
        group[review.key] = { ...group[review.key], available: nextAvailable };
        return applyBirthdayRentalChange(desk, { ...desk, options, group }, review.key);
    }, { applyLocally: false });
    if (!result.committed || !result.snapshot.exists()) throw new Error('The rental form or its available gear changed. Reopen Edit Inventory to review it.');
}
