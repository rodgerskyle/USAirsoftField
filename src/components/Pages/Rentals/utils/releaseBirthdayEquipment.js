import { rentalRows } from './openRental';
import { gearRows, heldCount, rentalInventoryCount, reservationQuantity, tag } from './rentalGear';

const entries = rows => Object.entries(rows || {}).filter(([, row]) => row);
const copyRows = rows => Array.isArray(rows) ? rows.slice() : {...rows};

function hasMovement(unit) {
    return Boolean(unit.checked || unit.stockReleased || unit.issuedAt || unit.pickedUpAt || unit.returnedAt ||
        unit.movementOperation || rentalRows(unit.previousNumbers).length);
}

function releaseFromForm(form, options, released) {
    const remainder = new Map();
    for (const claim of rentalRows(form.birthdayClaims)) {
        if (options.has(claim.value) && Number.isSafeInteger(claim.quantity) && claim.quantity > 0) {
            remainder.set(claim.value, claim.quantity);
        }
    }
    if (!remainder.size) return form;

    // Claims are by equipment type rather than serial. Attribute them to picked-up
    // and uncertain units first so cancellation cannot release a non-party allocation.
    const movedIds = new Set();
    const movedSlots = new Set();
    for (const event of rentalRows(form.gearHistory)) {
        if (!['issue', 'swap', 'return'].includes(event.action)) continue;
        for (const item of rentalRows(event.items)) {
            if (item.id) movedIds.add(item.id);
            if (item.personKey != null && item.unitKey != null) {
                movedSlots.add(JSON.stringify([String(item.personKey), String(item.unitKey)]));
            }
        }
    }
    const candidates = [];
    function consider(unit, quantity, removable, personKey, unitKey) {
        if (!remainder.has(unit.value)) return;
        if (removable && !movedIds.has(unit.id) && !movedSlots.has(JSON.stringify([personKey, unitKey]))) candidates.push({unit, quantity, personKey, unitKey});
        else remainder.set(unit.value, Math.max(0, remainder.get(unit.value) - quantity));
    }
    for (const [key, unit] of entries(form.available)) {
        const option = options.get(unit.value);
        const count = reservationQuantity(form, unit, option);
        consider(unit, count, !tag(unit.number) && !hasMovement(unit) && !unit.gearOperation, null, key);
    }
    for (const row of gearRows(form)) {
        const person = form.participants[row.personKey];
        const unit = person.rentals[row.unitKey];
        const pending = form.armoryVersion === 1 && !person.armoryIssuedAt && !person.armoryIssueId && !person.armoryAdmission &&
            !hasMovement(unit) && !row.physicallyIssued && !row.checked && !row.issuedAt &&
            (!unit.gearOperation || form.gearHistory?.[unit.gearOperation]?.action === 'assign');
        consider(unit, 1, pending, row.personKey, row.unitKey);
    }

    const available = copyRows(form.available);
    const participants = copyRows(form.participants);
    const removed = new Map();
    for (const {unit, quantity, personKey, unitKey} of candidates) {
        const count = Math.min(quantity, remainder.get(unit.value));
        if (!count) continue;
        remainder.set(unit.value, remainder.get(unit.value) - count);
        removed.set(unit.value, (removed.get(unit.value) || 0) + count);
        if (personKey === null) {
            if (quantity > count) available[unitKey] = {...unit, amount: quantity - count};
            else delete available[unitKey];
        } else {
            const person = participants[personKey];
            // Preserve slot keys used by serial history and any surviving pickups.
            const rentals = {...person.rentals};
            delete rentals[unitKey];
            participants[personKey] = {...person, rentals};
        }
    }
    if (!removed.size) return form;
    for (const [value, count] of removed) released.set(value, (released.get(value) || 0) + count);
    const birthdayClaims = rentalRows(form.birthdayClaims).map(claim =>
        removed.has(claim.value) ? {...claim, quantity: claim.quantity - removed.get(claim.value)} : claim
    ).filter(claim => claim.quantity > 0);
    return {...form, available: rentalRows(available), participants, birthdayClaims};
}

// Called atomically with the committed booking cancellation. Keep the paid form,
// waiver records, confirmed handoffs and returns available to the regular desk.
export function releaseBirthdayEquipment(desk, hold) {
    if (!hold?.bookingId || !hold.groupId) return desk;
    const options = new Map();
    for (const option of rentalRows(desk.options)) {
        options.set(option.value, options.has(option.value) || rentalInventoryCount(option.stock) === null ? null : option);
    }
    for (const [value, option] of options) if (!option) options.delete(value);
    const group = copyRows(desk.group);
    const released = new Map();
    for (const [key, form] of entries(desk.group)) {
        if (!form.returned && form.birthdayHoldId === hold.bookingId && form.birthdayHoldInstance === (hold.instance || hold.bookingId) &&
            form.checkInGroup?.id === hold.groupId) {
            group[key] = releaseFromForm(form, options, released);
        }
    }
    if (!released.size) return desk;
    const adjusted = copyRows(desk.options);
    for (const [key, option] of entries(desk.options)) {
        const removed = released.get(option.value) || 0;
        if (!removed) continue;
        const stock = rentalInventoryCount(option.stock);
        const credit = Math.min(removed, Math.max(0, stock - heldCount(group, option)));
        if (credit) adjusted[key] = {...option, stock: stock - credit};
    }
    return {...desk, group, options: adjusted};
}

export function releaseCanceledBirthdayForms(desk, bookingId) {
    // A desk may already have released the unused balance. Open forms retain
    // the identity of the reservation instance they claimed.
    const instances = new Map();
    const hold = desk.birthdayHolds?.[bookingId];
    if (hold) instances.set(hold.instance || bookingId, hold);
    for (const form of rentalRows(desk.group)) {
        if (form.returned || form.birthdayHoldId !== bookingId || !form.birthdayHoldInstance) continue;
        instances.set(form.birthdayHoldInstance, { bookingId, instance: form.birthdayHoldInstance, groupId: form.checkInGroup?.id });
    }
    let next = desk;
    for (const instance of instances.values()) next = releaseBirthdayEquipment(next, instance);
    return next;
}
