import { child, get, runTransaction } from 'firebase/database';
import { v4 as uuid } from 'uuid';
import { beginBirthdayCalendarChange, finishBirthdayCalendarChange } from '../Pages/Rentals/utils/birthdayHolds';
import { mutatePartyCalendar, validatePartyCalendarFields } from './partyCalendarRecords';
import { normalizePartyBooking } from './partyBookingKey';
import { birthdayWindow, calendarInventoryLines, verifyBirthdayReview } from '../Pages/Rentals/utils/birthdayInventoryReview';

const equalTimes = (left, right) => Boolean(left && right &&
  Date.parse(left.start) === Date.parse(right.start) && Date.parse(left.end) === Date.parse(right.end));

// A pending change protects stock at both times. A second desk can resolve it
// even if the first tablet lost its connection between the two Firebase writes.
export async function recoverBirthdayCalendarChange(firebase, bookingId, guard, checkReview) {
  if (!guard || guard.status !== 'pending' || !guard.operationId || !guard.oldBooking) {
    throw new Error('This rental update has changed. Refresh the Party Calendar.');
  }
  const { operationId, oldBooking, newBooking } = guard;
  let committed;
  let key;
  const recovery = await runTransaction(firebase.calendar(), current => {
    committed = undefined;
    key = undefined;
    const records = current || {};
    const matches = Object.keys(records).filter(index => records[index]?.bookingId === bookingId);
    if (matches.length > 1) return undefined;
    if (!matches.length) {
      if (newBooking) return current === null ? null : undefined;
      committed = true; // A removed booking can no longer accept the original write.
      return current;
    }
    key = matches[0];
    const row = records[key];
    if (newBooking && row.rentalCalendarRevision === operationId && equalTimes(row, newBooking)) {
      committed = true;
      return current;
    }
    if (!equalTimes(row, oldBooking)) return undefined;
    committed = false;
    const abortMarker = 'aborted-' + operationId;
    if (row.rentalCalendarRevision === abortMarker ||
        (row.rentalCalendarRevision || null) !== (guard.priorCalendarRevision || null)) return current;
    // This also forces any in-flight calendar transaction for the old selection
    // to retry. Its complete row comparison will then reject that stale write.
    return { ...records, [key]: { ...row, rentalCalendarRevision: abortMarker } };
  }, { applyLocally: false });
  if (!recovery.committed || committed === undefined) {
    throw new Error('The saved calendar booking does not match this rental update. Check its time before resolving the hold.');
  }
  await finishBirthdayCalendarChange(firebase.rentals(), { bookingId, operationId, committed, checkReview });
  return { key, bookingId, refreshBookingIds: [bookingId], committed };
}

export async function reviewBirthdayCalendarChange(firebase, bookingId, before, after, confirm, recovery = false) {
  const removing = !after;
  if (!removing && equalTimes(before, after)) return {};
  const desk = firebase.rentals();
  const [holdSnapshot, optionsSnapshot, formsSnapshot] = await Promise.all([
    get(child(desk, 'birthdayHolds/' + bookingId)),
    removing && get(child(desk, 'options')),
    removing && get(child(desk, 'group')),
  ]);
  const reviewed = calendarInventoryLines({
    birthdayHolds: { [bookingId]: holdSnapshot.val() }, options: optionsSnapshot && optionsSnapshot.val(),
    group: formsSnapshot && formsSnapshot.val(),
  }, bookingId, removing);
  if (reviewed.length || removing) {
    const title = recovery ? 'Resolve the interrupted rental change for ' + before.title + '?' :
      removing ? 'Cancel ' + before.title + ' and release unused rentals?' : 'Move reserved rentals for ' + before.title + '?';
    const lines = [birthdayWindow(before)];
    if (after) lines.push('New time: ' + birthdayWindow(after));
    if (recovery) lines.push('Apply the saved calendar decision or restore the original hold if the booking change did not finish.');
    lines.push(...reviewed);
    if (removing && !reviewed.length) lines.push('No unissued rental quantities found to release.');
    if (!confirm(title, lines)) return { declined: true };
  }
  return { checkReview: current => verifyBirthdayReview(reviewed, calendarInventoryLines(current, bookingId, removing)) };
}

export async function mutateCalendarWithBirthdayHold(firebase, changes, confirm) {
  const before = normalizePartyBooking(changes.original);
  const after = changes.action === 'remove' ? null : normalizePartyBooking({ ...changes.original, ...changes.values });
  const bookingId = changes.original?.bookingId;
  // Only records with a durable ID can have a birthday reservation. The
  // established calendar writer upgrades legacy records and handles creates.
  if (!/^[a-f0-9]{64}$/.test(bookingId) || !before || changes.action === 'create' ||
      (changes.action !== 'remove' && (!after || (after.title === before.title && equalTimes(before, after))))) {
    return mutatePartyCalendar(firebase.calendar(), changes);
  }
  validatePartyCalendarFields(changes);
  const review = confirm ? await reviewBirthdayCalendarChange(firebase, bookingId, before, after, confirm) : {};
  if (review.declined) return null;
  const operationId = uuid();
  const guard = { status: 'pending', operationId, oldBooking: before, newBooking: after,
    priorCalendarRevision: changes.original.rentalCalendarRevision || null };
  await beginBirthdayCalendarChange(firebase.rentals(), { ...guard, bookingId, checkReview: review.checkReview });
  let saved;
  try {
    saved = await mutatePartyCalendar(firebase.calendar(), { ...changes, rentalCalendarRevision: operationId });
  } catch (failure) {
    // A lost acknowledgment can mean the change actually committed.
    const recovered = await recoverBirthdayCalendarChange(firebase, bookingId, guard, review.checkReview);
    if (recovered.committed) return recovered;
    throw failure;
  }
  try {
    await finishBirthdayCalendarChange(firebase.rentals(), { bookingId, operationId, committed: true, checkReview: review.checkReview });
  } catch {
    // Handles an acknowledgment lost after the rental write, too. If access
    // is still interrupted, the durable guard is visible when staff return.
    try {
      await finishBirthdayCalendarChange(firebase.rentals(), { bookingId, operationId, committed: true, checkReview: review.checkReview });
    } catch {
      throw new Error('The calendar booking was saved. Use the pending rental update on the Party Calendar to finish syncing its equipment.');
    }
  }
  return saved;
}
