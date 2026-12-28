import { serverTimestamp } from 'firebase/database';
import { applyBirthdayRentalChange } from './birthdayHolds';
import { matchesRental, rentalIdentity, rentalRows } from './openRental';
import { allocateRequestedGear, heldCount, operationKey, rentalInventoryCount, tag } from './rentalGear';
import { isCardCleanupStarted } from './rentalHold';
import { runRentalTransaction } from './rentalTransaction';

const copy = rows => Array.isArray(rows) ? rows.slice() : { ...rows };
// Firebase can reorder object properties, including the newly written receipt.
function same(a, b) {
    if (a === b) return true;
    if (!a || !b || typeof a !== 'object' || typeof b !== 'object') return false;
    const keys = Object.keys(a);
    return keys.length === Object.keys(b).length &&
        keys.every(key => Object.prototype.hasOwnProperty.call(b, key) && same(a[key], b[key]));
}
const changed = () => new Error('This rental or its reserved equipment changed. Refresh pickups before removing it.');
const issued = person => person.armoryIssuedAt || person.armoryIssueId || person.armoryAdmission;

// A draft holds physical units in available. Simulate the same allocation as
// activation, including the other guests, without assigning any of their gear.
function reservedFor(form, key, person) {
    const assigned = rentalRows(person.rentals);
    if (!rentalRows(person.requestedItems).length) return assigned;
    const participants = Object.fromEntries(Object.entries(form.participants).filter(([, row]) =>
        row && !issued(row) && rentalRows(row.requestedItems).length));
    const allocated = allocateRequestedGear({ ...form, participants });
    const units = rentalRows(allocated.participants[key].rentals);
    // Aggregated legacy rows don't identify one physical unit per slot.
    const available = rentalRows(form.available);
    return units.every(item => assigned.includes(item) || available.includes(item)) ? units : [];
}

export function waitingGear(form, personKey) {
    const key = String(personKey);
    const person = form?.participants?.[key];
    if (!person || issued(person) || form.returned || form.rentalIssue != null || isCardCleanupStarted(form) ||
        (!form.createRequestId && !form.transaction)) return [];
    let units;
    try { units = reservedFor(form, key, person); }
    catch { return []; } // Uncovered or conflicting requests need a desk review.
    if (!units.length || units.some(unit => unit.value == null || !String(unit.value).trim() || unit.checked ||
        unit.stockReleased || unit.issuedAt || unit.pickedUpAt || unit.returnedAt || unit.lostAt ||
        unit.movementOperation || rentalRows(unit.previousNumbers).length ||
        (tag(unit.number) && form.armoryVersion !== 1) ||
        (unit.gearOperation && (form.armoryVersion !== 1 || form.gearHistory?.[unit.gearOperation]?.action !== 'assign')))) return [];
    // A modern assign event just stages a number. A historical handout must
    // still block removal even if fields on the live unit were later cleared.
    const ids = new Set(units.map(unit => unit.id).filter(Boolean));
    for (const event of rentalRows(form.gearHistory)) {
        if (event.action === 'assign' && form.armoryVersion === 1) continue;
        if (rentalRows(event.items).some(item => String(item.personKey) === key || ids.has(item.id))) return [];
    }
    return units;
}

export const canReleaseWaitingGear = (form, personKey) => waitingGear(form, personKey).length > 0;

function releaseStock(desk, group, units) {
    const options = copy(desk.options);
    const counts = new Map();
    for (const unit of units) {
        const type = String(unit.value);
        counts.set(type, (counts.get(type) || 0) + 1);
    }
    for (const [type, count] of counts) {
        const matches = Object.entries(options).filter(([, option]) => option && String(option.value) === type);
        if (matches.length !== 1) throw new Error('Review the rental catalog before releasing equipment.');
        const [index, option] = matches[0];
        const stock = rentalInventoryCount(option.stock);
        if (stock === null) throw new Error('Review the reserved inventory count before releasing equipment.');
        // Older in-use counters can be short. Never free a different form's
        // units, a trial loan or gear reserved for repair to offset a shortfall.
        const credit = Math.min(count, Math.max(0, stock - heldCount(group, option)));
        if (credit) options[index] = { ...option, stock: stock - credit };
    }
    return options;
}

function releasedPerson(person, operation, receipt) {
    const updated = { ...person, waitingReleases: { ...person.waitingReleases, [operation]: receipt } };
    delete updated.rentals;
    delete updated.requestedItems;
    delete updated.approvedGearRequest;
    return updated;
}

export async function releaseWaitingGear(firebase, form, personKey, operationId, uid) {
    const operation = operationKey(operationId);
    const key = String(personKey);
    const reviewed = waitingGear(form, key);
    if (!reviewed.length || form.key == null) throw changed();
    const original = form.participants[key];
    const at = serverTimestamp();
    function checkStaff() {
        if (!uid || firebase.auth?.currentUser?.uid !== uid) throw new Error('Sign in to the rental desk to remove waiting gear.');
    }
    checkStaff();
    const result = await runRentalTransaction(firebase.rentals(), desk => {
        checkStaff();
        const current = desk.group?.[form.key];
        if (!matchesRental(current, rentalIdentity(form)) || current.transaction !== form.transaction ||
            current.complete !== form.complete || current.armoryVersion !== form.armoryVersion ||
            current.birthdayHoldId !== form.birthdayHoldId || current.birthdayHoldInstance !== form.birthdayHoldInstance ||
            !same(current.playerCheckIn, form.playerCheckIn) || !same(current.walkOnCheckIn, form.walkOnCheckIn) ||
            !same(current.checkInGroup, form.checkInGroup)) throw changed();
        const target = current.participants?.[key];
        const previous = target?.waitingReleases?.[operation];
        if (previous && previous.by === uid && same(previous.items, reviewed) &&
            same(target, releasedPerson(original, operation, previous))) return desk;
        if (current.gearHistory?.[operation] || rentalRows(current.participants).some(p => p.waitingReleases?.[operation]) ||
            !same(target, original)) throw changed();
        const units = waitingGear(current, key);
        if (!same(units, reviewed)) throw changed();
        const participants = copy(current.participants);
        participants[key] = releasedPerson(target, operation, { at, by: uid, items: units });
        const group = copy(desk.group);
        const next = { ...current, participants };
        const shared = units.slice();
        for (const assigned of rentalRows(target.rentals)) {
            const index = shared.indexOf(assigned);
            if (index < 0) throw changed();
            shared.splice(index, 1);
        }
        if (shared.length) {
            const available = copy(current.available);
            for (const [slot, unit] of Object.entries(available)) {
                const index = shared.indexOf(unit);
                if (index < 0) continue;
                delete available[slot];
                shared.splice(index, 1);
            }
            if (shared.length) throw changed();
            next.available = available;
        }
        group[form.key] = next;
        const options = releaseStock(desk, group, units);
        const hold = desk.birthdayHolds?.[current.birthdayHoldId];
        if (hold && (hold.instance || hold.bookingId) !== current.birthdayHoldInstance) throw changed();
        return applyBirthdayRentalChange(desk, { ...desk, group, options }, form.key);
    });
    if (!result.committed) throw changed();
}
