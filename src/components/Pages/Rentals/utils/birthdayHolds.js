import { runTransaction } from 'firebase/database';
import { v4 as uuid } from 'uuid';
import { DateTime } from 'luxon';
import { rentalRows } from './openRental';
import { releaseBirthdayEquipment } from './releaseBirthdayEquipment';
import { gearRows, reservationCounts, rentalInventoryCount } from './rentalGear';

const timeZone = 'America/Los_Angeles';
const dateFormat = new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' });
const isoDay = /^\d{4}-\d{2}-\d{2}$/;
const timestamp = value => typeof value === 'number' ? value : Date.parse(value);
const valueOf = option => String(option.value);
const holdItems = hold => rentalRows(hold?.items);
const itemFor = (hold, option) => holdItems(hold).find(item => valueOf(item) === valueOf(option));
const unclaimed = item => Math.max(0, (item?.quantity || 0) - (item?.claimed || 0));
const formDate = form => form?.checkInGroup?.date || form?.walkOnCheckIn?.date || form?.playerCheckIn?.date || form?.playDate;
const bookingChanged = () => new Error('The birthday rental reservation changed. Refresh before saving.');
const confirmedHolds = desk => rentalRows(desk?.birthdayHolds);

function dayWindow(date) {
    const midnight = DateTime.fromISO(date, {zone: timeZone}).startOf('day');
    return [midnight.toMillis(), midnight.plus({days: 1}).toMillis()];
}

function linkedHold(desk, groupId, date, bookingId) {
    if (!groupId || !isoDay.test(date)) return null;
    const matches = confirmedHolds(desk).filter(hold => hold.groupId === groupId && (!bookingId || hold.bookingId === bookingId) &&
        dateFormat.format(timestamp(hold.start)) === date);
    return matches.length === 1 ? matches[0] : null;
}

function formCount(form, option) {
    if (!form || form.returned) return 0;
    const types = new Map([[option.value, option], [String(option.value), option]]);
    if (String(Number(option.value)) === String(option.value)) types.set(Number(option.value), option);
    return [...reservationCounts(form, types).values()].reduce((sum, count) => sum + count, 0);
}

function freeCapacity(desk, option, start, end, excludeBookingId, now) {
    const maximum = rentalInventoryCount(option?.max);
    const recorded = rentalInventoryCount(option?.stock ?? 0);
    if (maximum === null || recorded === null || !(end > start)) return 0;
    const repair = rentalRows(option.repairHolds).length;
    const events = new Map();
    function occupy(from, until, count) {
        if (!count || until <= from || until <= start || end <= from) return;
        const a = Math.max(start, from);
        const b = Math.min(end, until);
        events.set(a, (events.get(a) || 0) + count);
        events.set(b, (events.get(b) || 0) - count);
    }
    const today = dateFormat.format(now);
    const [todayStart, todayEnd] = dayWindow(today);
    let accounted = repair;
    for (const form of rentalRows(desk?.group)) {
        const count = formCount(form, option);
        if (!count) continue;
        accounted += count;
        const date = formDate(form);
        const scheduled = isoDay.test(date) && date >= today;
        const current = scheduled && linkedHold(desk, form.checkInGroup?.id, date, form.birthdayHoldId);
        const released = form.birthdayWindow;
        const linked = current || (scheduled && released && Number.isFinite(timestamp(released.start)) && Number.isFinite(timestamp(released.end)) && dateFormat.format(timestamp(released.start)) === date && released);
        if (linked) {
            // A party reservation becomes an open rental inside the same visit.
            // Overdue gear still out at the desk remains occupied today.
            const ends = timestamp(linked.end);
            // Creating the rental form stages physical stock immediately. An
            // afternoon group cannot stage the last kit ahead of a morning party.
            const from = date === today ? Math.min(now, timestamp(linked.start)) : timestamp(linked.start);
            occupy(from, ends <= now ? todayEnd : ends, count);
        } else {
            const [from, until] = scheduled ? dayWindow(date) : [todayStart, todayEnd];
            occupy(from, until, count);
        }
    }
    // Manual/legacy stock in excess of traceable open forms remains unavailable today.
    occupy(todayStart, todayEnd, Math.max(0, recorded - accounted));
    for (const hold of confirmedHolds(desk)) {
        if (hold.bookingId === excludeBookingId) continue;
        const a = timestamp(hold.start), b = timestamp(hold.end), count = unclaimed(itemFor(hold, option));
        occupy(a, b, count);
        if (hold.pendingWindow) {
            const nextStart = timestamp(hold.pendingWindow.start), nextEnd = timestamp(hold.pendingWindow.end);
            if (nextStart < a) occupy(nextStart, Math.min(a, nextEnd), count);
            if (b < nextEnd) occupy(Math.max(b, nextStart), nextEnd, count);
        }
    }
    let running = 0;
    let peak = 0;
    for (const [, difference] of [...events].sort(([left], [right]) => left - right)) {
        running += difference;
        peak = Math.max(peak, running);
    }
    return maximum - repair - peak;
}

export function availableBirthdayUnits(desk, option, { start, end, excludeBookingId, now = Date.now() }) {
    return Math.max(0, freeCapacity(desk, option, timestamp(start), timestamp(end), excludeBookingId, now));
}

export function confirmableBirthdayUnits(desk, option, {start, end, bookingId, groupId, now = Date.now()}) {
    const hold = desk.birthdayHolds?.[bookingId];
    const day = dateFormat.format(timestamp(start));
    let credit = itemFor(hold, option)?.claimed || 0;
    if (groupId) {
        for (const form of rentalRows(desk.group)) {
            if (form.returned || form.checkInGroup?.id !== groupId || formDate(form) !== day) continue;
            const previousClaim = hold ? claimFor(form, hold, option) : 0;
            credit += Math.max(0, formCount(form, option) - previousClaim);
        }
    }
    return credit + availableBirthdayUnits(desk, option, {start, end, excludeBookingId: bookingId, now});
}

export function assertBirthdayHandoff(desk, formKey, rows, now = Date.now()) {
    const form = desk.group?.[formKey];
    const hold = linkedHold(desk, form?.checkInGroup?.id, formDate(form), form?.birthdayHoldId);
    if (!hold || timestamp(hold.start) <= now) return;
    if (formDate(form) > dateFormat.format(now)) throw new Error('Hand out this birthday’s equipment on its field day.');
    const types = new Set(rows.map(row => String(row.value)));
    for (const option of rentalRows(desk.options)) {
        if (types.has(valueOf(option)) && freeCapacity(desk, option, now, timestamp(hold.start), null, now) < 0) {
            throw new Error('An earlier birthday needs this equipment. Wait until it is available before handing it out.');
        }
    }
}

export function futureBirthdayHold(desk, groupId, date, now = Date.now()) {
    return isoDay.test(date) && date > dateFormat.format(now) ? linkedHold(desk, groupId, date) : null;
}

export function availableDeskUnits(desk, option, { groupId, date, now = Date.now() } = {}) {
    const maximum = rentalInventoryCount(option?.max), recorded = rentalInventoryCount(option?.stock ?? 0);
    if (maximum === null || recorded === null) return 0;
    const tracked = rentalRows(desk?.group).reduce((sum, form) => sum + formCount(form, option), rentalRows(option.repairHolds).length);
    const physical = Math.max(0, maximum - Math.max(recorded, tracked));
    const today = dateFormat.format(now);
    const day = isoDay.test(date) && date >= today ? date : today;
    const linked = linkedHold(desk, groupId, day);
    if (linked && day > today) return 0;
    if (linked && timestamp(linked.end) > now) return Math.min(physical, availableBirthdayUnits(desk, option, {
        start: Math.min(now, timestamp(linked.start)), end: linked.end, excludeBookingId: linked.bookingId, now,
    }));
    const [from, until] = dayWindow(day);
    return Math.min(physical, availableBirthdayUnits(desk, option, {start: Math.max(from, now), end: until, now}));
}

// Check each remaining promise, including later days if an option's maximum or
// repair count changes. An existing inventory shortfall can still be reduced.
export function assertBirthdayCapacity(previous, next, now = Date.now()) {
    const options = rentalRows(next.options);
    for (const hold of confirmedHolds(next)) {
        const windows = [hold, ...(hold.pendingWindow ? [hold.pendingWindow] : [])].filter(slot => timestamp(slot.end) > now);
        if (!windows.length) continue;
        for (const item of holdItems(hold)) {
            if (!unclaimed(item)) continue;
            const option = options.find(entry => valueOf(entry) === valueOf(item));
            if (!option) throw new Error('Release the birthday reservation for ' + item.label + ' before removing that option.');
            for (const window of windows) {
                const start = Math.max(now, timestamp(window.start));
                const end = timestamp(window.end);
                const remaining = freeCapacity(next, option, start, end, null, now);
                if (remaining >= 0) continue;
                const oldOption = rentalRows(previous.options).find(entry => valueOf(entry) === valueOf(item));
                if (!oldOption || remaining < freeCapacity(previous, oldOption, start, end, null, now)) {
                    throw new Error('There is not enough ' + (option.label || option.value) + ' available. Gear is reserved for a birthday during this time.');
                }
            }
        }
    }
}

export function applyBirthdayRentalChange(previous, next, formKey, now = Date.now()) {
    if (!confirmedHolds(next).length) return next;
    const form = next.group?.[formKey];
    const date = formDate(form);
    const hold = linkedHold(next, form?.checkInGroup?.id, date, form?.birthdayHoldId);
    if (hold && timestamp(hold.end) > now && !form.returned) {
        const options = rentalRows(next.options);
        const prior = previous.group?.[formKey];
        const adopted = prior?.checkInGroup?.id !== form.checkInGroup?.id;
        if (date > dateFormat.format(now) && (!prior || adopted || options.some(option => formCount(form, option) > formCount(prior, option)))) {
            throw new Error('Prepare this birthday rental form on its field day. Its future gear is already reserved.');
        }
        if (next.birthdayCalendarGuards?.[hold.bookingId]?.status === 'pending') throw bookingChanged();
        const claims = [];
        const items = holdItems(hold).map(item => {
            const option = options.find(entry => valueOf(entry) === valueOf(item));
            if (!option) return item;
            const delta = formCount(form, option) - (adopted ? 0 : formCount(prior, option));
            const previousClaim = claimFor(prior, hold, option);
            // Removing an unassigned extra must not reopen a fulfilled claim for
            // a different unit of the same type that was handed out or returned.
            const issued = delta < 0 ? gearRows(prior).filter(row => String(row.value) === valueOf(item) && row.physicallyIssued).length : 0;
            const change = Math.max(-Math.max(0, previousClaim - issued), Math.min(unclaimed(item), delta));
            if (previousClaim + change) claims.push({value: item.value, quantity: previousClaim + change});
            return change ? {...item, claimed: (item.claimed || 0) + change} : item;
        });
        next = {...next, birthdayHolds: {...next.birthdayHolds, [hold.bookingId]: {...hold, items}},
            group: {...next.group, [formKey]: {...form, birthdayHoldId: hold.bookingId, birthdayHoldInstance: hold.instance || hold.bookingId, birthdayClaims: claims}}};
    }
    assertBirthdayCapacity(previous, next, now);
    return next;
}

function claimFor(form, hold, option) {
    if (!form || form.birthdayHoldId !== hold.bookingId || form.birthdayHoldInstance !== (hold.instance || hold.bookingId)) return 0;
    return rentalRows(form.birthdayClaims).find(item => valueOf(item) === valueOf(option))?.quantity || 0;
}

// Only the desk's verified discard of a never-issued form should call this.
// Normal returns free physical stock without reopening fulfilled promises.
export function releaseUnissuedBirthdayClaim(previous, next, formKey) {
    const form = previous.group?.[formKey];
    const hold = next.birthdayHolds?.[form?.birthdayHoldId];
    if (!hold || hold.groupId !== form.checkInGroup?.id) return next;
    const items = holdItems(hold).map(item => ({...item, claimed: Math.max(0, item.claimed - claimFor(form, hold, item))}));
    return {...next, birthdayHolds: {...next.birthdayHolds, [hold.bookingId]: {...hold, items}}};
}

function slot(raw) {
    if (!raw) return null;
    const start = timestamp(raw.start), end = timestamp(raw.end);
    if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) throw new Error('Choose a valid party start and end.');
    return {title: String(raw.title || 'Birthday party').trim(), start: new Date(start).toISOString(), end: new Date(end).toISOString()};
}

function sameWindow(left, right) {
    return !left || !right ? !left && !right : timestamp(left.start) === timestamp(right.start) && timestamp(left.end) === timestamp(right.end);
}

function sameBooking(left, right) {
    return sameWindow(left, right) && (!left?.title || !right?.title || left.title === right.title);
}

async function changeDesk(ref, transform, allowEmpty = false) {
    let reviewed = false;
    const result = await runTransaction(ref, desk => {
        reviewed = desk !== null || allowEmpty;
        return reviewed ? transform(desk || {}) : null;
    }, { applyLocally: false });
    if (!result.committed || !reviewed) throw new Error('Could not confirm the rental reservation. Refresh the desk and try again.');
}

function validId(id) {
    if (typeof id !== 'string' || !/^[a-zA-Z0-9_-]{1,128}$/.test(id) || Object.hasOwn(Object.prototype, id)) throw bookingChanged();
}

export function saveBirthdayHold(ref, draft, expectedRevision = null) {
    const { bookingId, groupId } = draft;
    validId(bookingId);
    const window = slot(draft);
    const revision = uuid();
    return changeDesk(ref, desk => {
        const guard = desk.birthdayCalendarGuards?.[bookingId];
        const old = desk.birthdayHolds?.[bookingId];
        if ((guard && (guard.status === 'pending' || !sameBooking(guard.booking, window))) ||
            (old?.revision || null) !== expectedRevision || (old && !sameBooking(old, window))) throw bookingChanged();
        if (old?.groupId && groupId !== old.groupId) throw bookingChanged();
        if (groupId && confirmedHolds(desk).some(hold => hold.bookingId !== bookingId && hold.groupId === groupId &&
            dateFormat.format(timestamp(hold.start)) === dateFormat.format(timestamp(window.start)))) {
            throw new Error('This group is already linked to another birthday hold that day.');
        }
        const instance = old?.instance || old?.bookingId || revision;
        const wanted = rentalRows(draft.items);
        if (!wanted.length || !wanted.some(item => (item.requested ?? item.quantity) > 0) || new Set(wanted.map(valueOf)).size !== wanted.length) throw new Error('Choose quantities for the birthday reservation.');
        const options = rentalRows(desk.options);
        const items = wanted.map(item => {
            const matches = options.filter(option => valueOf(option) === valueOf(item));
            if (matches.length !== 1) throw new Error('The selected rental option changed. Refresh before reserving.');
            const option = matches[0];
            const previous = itemFor(old, option);
            const requested = item.requested ?? item.quantity;
            if (!Number.isSafeInteger(item.quantity) || item.quantity < 0 || !Number.isSafeInteger(requested) || requested < item.quantity ||
                item.quantity < (previous?.claimed || 0)) throw new Error('Check requested, confirmed and already allocated quantities.');
            return {value: option.value, label: option.label || String(option.value), requested, quantity: item.quantity, claimed: previous?.claimed || 0};
        });
        if (holdItems(old).some(item => item.claimed && !items.some(row => valueOf(item) === valueOf(row)))) throw new Error('A rental has already claimed this equipment.');
        const hold = {bookingId, ...window, ...(groupId && {groupId}), revision, instance, items};
        if (Number.isSafeInteger(draft.guestRequestsAtConfirmation) && draft.guestRequestsAtConfirmation >= 0) hold.guestRequestsAtConfirmation = draft.guestRequestsAtConfirmation;
        let next = {...desk, birthdayHolds: {...desk.birthdayHolds, [bookingId]: hold}};
        // A group may already have a form when the hold is first confirmed or linked.
        // Adopt its open allocations once, leaving ordinary rental stock unchanged.
        if (groupId) {
            for (const [key, form] of Object.entries(desk.group || {})) {
                if (!form || form.returned || form.checkInGroup?.id !== groupId || formDate(form) !== dateFormat.format(timestamp(window.start))) continue;
                const claims = [];
                for (const item of items) {
                    const option = options.find(entry => valueOf(entry) === valueOf(item));
                    const already = claimFor(form, hold, option);
                    const count = Math.min(Math.max(0, formCount(form, option) - already), unclaimed(item));
                    item.claimed += count;
                    if (already + count) claims.push({value: item.value, quantity: already + count});
                }
                next = {...next, group: {...next.group, [key]: {...form, birthdayHoldId: bookingId, birthdayHoldInstance: instance, birthdayClaims: claims}}};
            }
        }
        for (const item of items) {
            const option = options.find(entry => valueOf(entry) === valueOf(item));
            if (unclaimed(item) > availableBirthdayUnits(next, option, {...window, excludeBookingId: bookingId})) {
                throw new Error('Not enough ' + item.label + ' is available for the booked time. Reduce the confirmed quantity.');
            }
        }
        return next;
    });
}

export function releaseBirthdayHold(ref, bookingId, expectedRevision) {
    validId(bookingId);
    return changeDesk(ref, desk => {
        const old = desk.birthdayHolds?.[bookingId];
        if (!old) return desk;
        if (old.revision !== expectedRevision || desk.birthdayCalendarGuards?.[bookingId]?.status === 'pending') throw bookingChanged();
        const birthdayHolds = {...desk.birthdayHolds};
        delete birthdayHolds[bookingId];
        const group = {...desk.group};
        for (const [key, form] of Object.entries(group)) {
            if (form && !form.returned && form.birthdayHoldId === bookingId) {
                group[key] = {...form, birthdayWindow: {start: old.start, end: old.end}};
            }
        }
        return {...desk, group, birthdayHolds};
    });
}

export function beginBirthdayCalendarChange(ref, {bookingId, oldBooking, newBooking, operationId, priorCalendarRevision}) {
    validId(bookingId);
    validId(operationId);
    const before = slot(oldBooking), after = slot(newBooking);
    if (!before) throw bookingChanged();
    return changeDesk(ref, desk => {
        const guard = desk.birthdayCalendarGuards?.[bookingId];
        const hold = desk.birthdayHolds?.[bookingId];
        if (guard?.operationId === operationId && (guard.status === 'pending' || guard.status === 'committed')) return desk;
        if ((guard && (guard.status === 'pending' || !sameBooking(guard.booking, before))) ||
            (hold && !sameBooking(hold, before))) throw bookingChanged();
        if (hold && after && !sameWindow(before, after) && holdItems(hold).some(item => item.claimed > 0)) {
            throw new Error('Gear was allocated to this birthday. Discard an unissued rental form or resolve the existing pickup and release the hold before rescheduling.');
        }
        let next = {...desk, birthdayCalendarGuards: {...desk.birthdayCalendarGuards, [bookingId]: {
            operationId, status: 'pending', oldBooking: before, ...(after && {newBooking: after}), startedAt: Date.now(),
            ...(typeof priorCalendarRevision === 'string' && /^[a-zA-Z0-9_-]{1,128}$/.test(priorCalendarRevision) && {priorCalendarRevision}),
        }}};
        if (hold && after) {
            for (const item of holdItems(hold)) {
                const option = rentalRows(desk.options).find(entry => valueOf(entry) === valueOf(item));
                if (unclaimed(item) && (!option || unclaimed(item) > availableBirthdayUnits(desk, option, {...after, excludeBookingId: bookingId}))) {
                    throw new Error('Not enough ' + item.label + ' for the new party time. The original rental hold is still reserved.');
                }
            }
            next.birthdayHolds = {...desk.birthdayHolds, [bookingId]: {...hold, pendingWindow: after}};
        }
        return next;
    }, true);
}

export function finishBirthdayCalendarChange(ref, {bookingId, operationId, committed}) {
    validId(bookingId);
    validId(operationId);
    return changeDesk(ref, desk => {
        const guard = desk.birthdayCalendarGuards?.[bookingId];
        const status = committed ? 'committed' : 'aborted';
        if (guard?.operationId === operationId && guard.status === status) return desk;
        if (guard?.operationId !== operationId || guard.status !== 'pending') throw bookingChanged();
        const booking = committed ? guard.newBooking : guard.oldBooking;
        let next = {...desk, birthdayCalendarGuards: {...desk.birthdayCalendarGuards, [bookingId]: {
            operationId, status, ...(booking && {booking}),
        }}};
        const previous = desk.birthdayHolds?.[bookingId];
        if (previous) {
            next.birthdayHolds = {...desk.birthdayHolds};
            if (booking) {
                const hold = {...previous, ...booking, revision: committed ? operationId : previous.revision};
                delete hold.pendingWindow;
                next.birthdayHolds[bookingId] = hold;
            } else delete next.birthdayHolds[bookingId];
        }
        if (committed && !booking) {
            // A desk may have released the unused balance before cancelling.
            // Forms remember the exact reservation instance they claimed.
            const instances = new Map();
            if (previous) instances.set(previous.instance || bookingId, previous);
            for (const form of rentalRows(next.group)) {
                if (form.returned || form.birthdayHoldId !== bookingId || !form.birthdayHoldInstance) continue;
                instances.set(form.birthdayHoldInstance, {bookingId, instance: form.birthdayHoldInstance, groupId: form.checkInGroup?.id});
            }
            for (const hold of instances.values()) next = releaseBirthdayEquipment(next, hold);
            const group = {...next.group};
            for (const [key, form] of Object.entries(group)) {
                if (form?.birthdayHoldId === bookingId && form.birthdayWindow) {
                    group[key] = {...form};
                    delete group[key].birthdayWindow;
                }
            }
            if (next.group) next = {...next, group};
        }
        return next;
    });
}
