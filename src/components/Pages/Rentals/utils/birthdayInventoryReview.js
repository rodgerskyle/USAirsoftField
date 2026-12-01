import { rentalRows } from './openRental';
import { gearRows } from './rentalGear';
import { releaseCanceledBirthdayForms } from './releaseBirthdayEquipment';

const pacific = new Intl.DateTimeFormat('en-US', {
    timeZone: 'America/Los_Angeles', year: 'numeric', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit',
});
export const birthdayWindow = booking => pacific.format(new Date(booking.start)) + ' – ' + pacific.format(new Date(booking.end)) + ' Pacific';
const holdItems = hold => new Map(rentalRows(hold?.items).map(item => [String(item.value), item]));
const units = (quantity, singular = 'unit') => quantity + ' ' + singular + (quantity === 1 ? '' : 's');

export function holdChangeLines(before, after) {
    const old = holdItems(before), next = holdItems(after);
    return [...new Set([...old.keys(), ...next.keys()])].sort().flatMap(value => {
        const a = old.get(value), b = next.get(value);
        const label = b?.label || a?.label || value;
        const confirmed = a?.quantity || 0, claimed = a?.claimed || 0;
        if (!after) return [label + ': release ' + units(Math.max(0, confirmed - claimed)) + ' from the hold. ' +
            units(claimed) + ' already counted toward rental forms.'];
        const quantity = b?.quantity || 0, formCount = b?.claimed || 0;
        if (quantity === confirmed && formCount === claimed) return [];
        return [label + ': ' + confirmed + ' → ' + quantity + ' confirmed. ' +
            units(formCount) + ' counted toward rental forms, ' + units(quantity - formCount) + ' held for pickup.'];
    });
}

// Compute the same unissued allocations that cancellation can actually release,
// including forms left open after staff released the unallocated balance.
export function calendarInventoryLines(desk, bookingId, remove) {
    const hold = desk.birthdayHolds?.[bookingId];
    if (!remove) return rentalRows(hold?.items).filter(item => item.quantity > 0).map(item =>
        (item.label || item.value) + ': move ' + units(item.quantity - (item.claimed || 0)) + ' held for pickup.').sort();
    const forms = Object.entries(desk.group || {}).filter(([, form]) => form && !form.returned && form.birthdayHoldId === bookingId);
    const next = releaseCanceledBirthdayForms(desk, bookingId);
    const counts = new Map();
    function count(value) {
        const key = String(value);
        if (!counts.has(key)) counts.set(key, { held: 0, unissued: 0, out: 0 });
        return counts.get(key);
    }
    for (const item of rentalRows(hold?.items)) count(item.value).held = item.quantity - (item.claimed || 0);
    for (const [key, form] of forms) {
        const surviving = new Map(rentalRows(next.group[key]?.birthdayClaims).map(claim => [String(claim.value), claim.quantity]));
        for (const claim of rentalRows(form.birthdayClaims)) {
            count(claim.value).unissued += claim.quantity - (surviving.get(String(claim.value)) || 0);
        }
        for (const row of gearRows(form)) {
            if (row.physicallyIssued && !row.checked) count(row.value).out++;
        }
    }
    const labels = new Map(rentalRows(desk.options).map(option => [String(option.value), option.label]));
    return [...counts.keys()].sort().flatMap(value => {
        const { held, unissued, out } = counts.get(value);
        if (!held && !unissued && !out) return [];
        return [(labels.get(value) || holdItems(hold).get(value)?.label || value) + ': release ' + units(held) +
            ' from the hold and ' + units(unissued) + ' unissued on rental forms. ' + units(out) + ' still out for return.'];
    });
}

export function verifyBirthdayReview(reviewed, current) {
    if (JSON.stringify(reviewed) !== JSON.stringify(current)) {
        throw new Error('Rental quantities changed. Review the current birthday inventory and confirm again.');
    }
}
