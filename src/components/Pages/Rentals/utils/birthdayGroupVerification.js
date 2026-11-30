import { get, runTransaction } from 'firebase/database';
import { v4 as uuid } from 'uuid';
import { requestStaffFieldTool } from '../../../constants/fieldStaffApi';
import { partyBookingKey } from '../../../constants/partyBookingKey';

const fieldDay = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Los_Angeles', year: 'numeric', month: '2-digit', day: '2-digit',
});
const rows = collection => Object.values(collection || {}).filter(Boolean);
const changed = () => new Error('The birthday group or its rental hold changed. Refresh the linked booking in the Party Calendar.');
const hasClaims = hold => rows(hold.items).some(item => item.claimed > 0);

function candidates(holds, group) {
    if (!group?.id || !group.date) return [];
    return rows(holds).filter(hold => {
        const start = Date.parse(hold.start);
        return Number.isFinite(start) && fieldDay.format(start) === group.date;
    });
}

async function identifyGroup(group, live, holds) {
    if (!live || live.id !== group.id || live.date !== group.date) throw changed();
    // The Companion's partyKey includes the calendar ID and the reviewed
    // schedule fingerprint. Two families can have identical names and times.
    let matched;
    if (live.party && live.partyKey && live.partyStatus !== 'review') {
        for (const hold of holds) {
            if (Date.parse(hold.start) !== Date.parse(live.party.start) || Date.parse(hold.end) !== Date.parse(live.party.end)) continue;
            const key = await partyBookingKey({ ...hold, size: live.party.size });
            if (key === live.partyKey) {
                if (matched) throw changed();
                matched = hold;
            }
        }
    }
    return groupProof(group, matched);
}

function groupProof(group, hold) {
    return { groupId: group.id, date: group.date, bookingId: hold?.bookingId || null,
        revision: hold?.revision || null, bindingRevision: uuid() };
}

// Waiver-desk staff can use the Party Calendar with Firebase authentication
// even when they do not have a Companion admin session.
async function readCalendarGroupProof(firebase, uid, group, holds) {
    const calendar = rows((await get(firebase.calendar())).val());
    const checks = await Promise.all(holds.map(async hold => {
        const bookings = calendar.filter(booking => booking.bookingId === hold.bookingId);
        if (bookings.length > 1) throw changed();
        const booking = bookings[0];
        if (!booking || Date.parse(booking.start) !== Date.parse(hold.start) || Date.parse(booking.end) !== Date.parse(hold.end)) return null;
        const partyKey = await partyBookingKey(booking);
        if (!partyKey) throw changed();
        const query = new URLSearchParams({ date: group.date, partyKey });
        const status = await requestStaffFieldTool(firebase, uid, '/api/party-check-in?' + query);
        return !status.needsReview && status.group?.id === group.id && status.group.date === group.date &&
            status.group.partyStatus !== 'review' ? hold : null;
    }));
    const matches = checks.filter(Boolean);
    if (matches.length > 1) throw changed();
    return groupProof(group, matches[0]);
}

export async function readBirthdayGroupProof(firebase, group, birthdayHolds) {
    const holds = candidates(birthdayHolds, group);
    if (!holds.length || (group.kind && group.kind !== 'party' && !holds.some(hold => hold.groupId === group.id))) return null;
    const id = encodeURIComponent(group.id);
    const uid = firebase.auth?.currentUser?.uid;
    let result;
    try {
        result = await requestStaffFieldTool(firebase, uid, '/api/check-in-groups?staff=1&id=' + id + '&arrival=1');
    } catch (failure) {
        if (![401, 403].includes(failure.status) || !uid) throw failure;
        return readCalendarGroupProof(firebase, uid, group, holds);
    }
    if (result.partyCalendarUnavailable) throw new Error('The Party Calendar is unavailable. Refresh the birthday group before allocating its gear.');
    return identifyGroup(group, result.group, holds);
}

// Recheck live RTDB state when stock is allocated or physically handed over.
// A new promise or a relink after the Companion lookup invalidates that review.
export function verifyBirthdayGroup(desk, group, proof, expectedBookingId, expectedInstance) {
    const expected = desk?.birthdayHolds?.[expectedBookingId];
    if (expected && (expected.bookingId !== proof?.bookingId || (expectedInstance && expectedInstance !== (expected.instance || expected.bookingId)))) throw changed();
    const holds = candidates(desk?.birthdayHolds, group);
    const bound = holds.filter(hold => hold.groupId === group.id);
    if (!proof?.bookingId && !bound.length) return desk;
    if (!proof || proof.groupId !== group.id || proof.date !== group.date || !proof.bookingId ||
        bound.some(hold => hold.bookingId !== proof.bookingId)) throw changed();
    const hold = desk.birthdayHolds[proof.bookingId];
    if (!hold || hold.revision !== proof.revision || desk.birthdayCalendarGuards?.[hold.bookingId]?.status === 'pending') throw changed();
    if (hold.groupId === group.id) return desk;
    if (hasClaims(hold)) throw new Error('Another group has gear allocated to this birthday. Review the rental forms and release the unused hold before relinking.');
    return { ...desk, birthdayHolds: { ...desk.birthdayHolds, [hold.bookingId]: {
        ...hold, groupId: group.id, revision: proof.bindingRevision,
    } } };
}

// Group check-in can link or unlink a booking without opening its Party
// Calendar editor. Keep the existing promise, removing only group access.
export async function synchronizeBirthdayGroup(firebase, group) {
    const snapshot = await get(firebase.birthdayHolds());
    const holds = candidates(snapshot.val(), group);
    if (!holds.length) return;
    // Another desk can relink while the first action's HTTP response is in flight.
    // Read the current association after taking the revision snapshot.
    const proof = await readBirthdayGroupProof(firebase, group, holds);
    if (!proof) return;
    const oldLinks = holds.filter(hold => hold.groupId === group.id && hold.bookingId !== proof.bookingId);
    if (!oldLinks.length && (!proof.bookingId || holds.some(hold => hold.bookingId === proof.bookingId && hold.groupId === group.id))) return;
    let reviewed = false;
    const result = await runTransaction(firebase.rentals(), desk => {
        reviewed = Boolean(desk);
        if (!desk) return null;
        const next = { ...desk, birthdayHolds: { ...desk.birthdayHolds } };
        for (const old of oldLinks) {
            const hold = next.birthdayHolds[old.bookingId];
            if (!hold || hold.groupId !== group.id) continue;
            if (hold.revision !== old.revision || next.birthdayCalendarGuards?.[old.bookingId]?.status === 'pending' || hasClaims(hold)) throw changed();
            const replacement = { ...hold, revision: proof.bindingRevision };
            delete replacement.groupId;
            next.birthdayHolds[hold.bookingId] = replacement;
        }
        return verifyBirthdayGroup(next, group, proof);
    }, { applyLocally: false });
    if (!result.committed || !reviewed) throw changed();
}
