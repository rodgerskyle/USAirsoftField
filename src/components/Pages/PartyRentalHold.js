import React, { useCallback, useEffect, useRef, useState } from 'react';
import { child, onValue } from 'firebase/database';
import { groupRentalLink } from '../constants/groupRentalLink';
import { armoryFieldDay } from './Rentals/utils/armoryQueue';
import { confirmableBirthdayUnits, planBirthdayHold, releaseBirthdayHold, saveBirthdayHold } from './Rentals/utils/birthdayHolds';
import { rentalRows } from './Rentals/utils/openRental';
import { confirmInventoryChange } from './Rentals/utils/confirmInventoryChange';
import { birthdayWindow, holdChangeLines, verifyBirthdayReview } from './Rentals/utils/birthdayInventoryReview';

function HoldEditor({ firebase, desk, booking, group, disabled, mismatch, hold, report }) {
  const items = rentalRows(hold?.items);
  const options = rentalRows(desk.options);
  const [draft, setDraft] = useState({});
  const [busy, setBusy] = useState(false);
  const pending = useRef(false);
  const mounted = useRef(false);
  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);
  const requestedGuests = group?.readiness?.rentalsRequested;
  const rows = options.map(option => {
    const saved = items.find(item => String(item.value) === String(option.value));
    const claimed = saved?.claimed || 0;
    const limit = confirmableBirthdayUnits(desk, option, {
      start: booking.start, end: booking.end, bookingId: booking.bookingId, groupId: group?.id,
    });
    const edit = draft[option.value];
    const requested = edit?.requested ?? saved?.requested ?? saved?.quantity ?? 0;
    const confirmed = edit?.confirmed ?? (edit ? Math.min(Number(requested), limit) : saved?.quantity || 0);
    return { option, saved, requested, confirmed, claimed, limit };
  });
  const invalid = rows.some(row => {
    const requested = Number(row.requested), confirmed = Number(row.confirmed);
    return !Number.isSafeInteger(requested) || !Number.isSafeInteger(confirmed) || requested < confirmed ||
      confirmed < row.claimed || confirmed > row.limit;
  });
  const unknown = items.some(item => !options.some(option => String(option.value) === String(item.value)));

  function change(value, field, input) {
    report('');
    const edit = field === 'requested' ? { requested: input } : { ...draft[value], confirmed: input };
    setDraft({ ...draft, [value]: edit });
  }

  async function save(release) {
    if (pending.current || disabled || (!release && mismatch)) return;
    pending.current = true;
    setBusy(true);
    report('');
    try {
      if (release) {
        const lines = holdChangeLines(hold, null);
        if (!confirmInventoryChange('Release unused rentals for ' + booking.title + '?', [birthdayWindow(booking), ...lines])) return;
        await releaseBirthdayHold(firebase.rentals(), booking.bookingId, hold.revision,
          current => verifyBirthdayReview(lines, holdChangeLines(current.birthdayHolds?.[booking.bookingId], null)));
      } else {
        const holdDraft = {
          bookingId: booking.bookingId, title: booking.title, start: booking.start, end: booking.end,
          groupId: group?.id || hold?.groupId || null,
          guestRequestsAtConfirmation: Number.isSafeInteger(requestedGuests) ? requestedGuests :
            hold?.guestRequestsAtConfirmation ?? (group?.id ? null : 0),
          items: rows.filter(row => Number(row.requested) > 0).map(row => ({
            value: row.option.value, requested: Number(row.requested), quantity: Number(row.confirmed),
          })),
        };
        const id = booking.bookingId;
        const expected = hold?.revision ?? null;
        const next = planBirthdayHold(desk, holdDraft, expected, 'preview');
        const lines = holdChangeLines(hold, next.birthdayHolds[id]);
        if (lines.length && !confirmInventoryChange('Change reserved rentals for ' + booking.title + '?', [birthdayWindow(booking), ...lines])) return;
        await saveBirthdayHold(firebase.rentals(), holdDraft, expected, (current, updated) =>
          verifyBirthdayReview(lines, holdChangeLines(current.birthdayHolds?.[id], updated.birthdayHolds[id])));
      }
      report(release ? 'Unused rental hold released.' : 'Rental quantities saved.');
    } catch (error) {
      report(error.message || 'Could not update the rental hold. Review availability and try again.');
    } finally {
      pending.current = false;
      if (mounted.current) setBusy(false);
    }
  }

  return <>
    {unknown && <p role="alert">An equipment type on this hold is missing from the rental catalog. Restore it before adjusting quantities.</p>}
    {!rows.length ? <p>Add equipment to the rental inventory to reserve it for this party.</p> : <>
      <div className="table-responsive"><table className="table table-sm"><caption>Rental quantities for the saved party time</caption><thead><tr>
        <th scope="col">Equipment</th><th scope="col">Requested</th><th scope="col">To confirm</th><th scope="col">Available to this party</th>
      </tr></thead><tbody>{rows.map(({ option, saved, requested, confirmed, claimed, limit }) => {
        const label = option.label || option.value;
        return <tr key={option.value}><th scope="row">{label}
          {saved && <small className="d-block">{saved.quantity} confirmed{claimed > 0 && ' · ' + claimed + ' on rental forms'}</small>}</th>
          <td><input aria-label={'Requested ' + label} type="number" min="0" step="1" inputMode="numeric"
            className="form-control" value={requested} disabled={busy || disabled || mismatch}
            onChange={event => change(option.value, 'requested', event.target.value)} /></td>
          <td><input aria-label={'Confirm ' + label} type="number" min={claimed} step="1" inputMode="numeric" max={Math.min(Number(requested), limit)}
            className="form-control" value={confirmed} disabled={busy || disabled || mismatch}
            onChange={event => change(option.value, 'confirmed', event.target.value)} />
            {Number(requested) > Number(confirmed) && <small>{Number(requested) - Number(confirmed)} unconfirmed</small>}
          </td><td>{limit}{Number(requested) > limit && <small className="d-block">Short by {Number(requested) - limit}</small>}</td></tr>;
      })}</tbody></table></div>
      <button type="button" className="btn btn-primary" disabled={disabled || busy || mismatch || unknown || invalid || !rows.some(row => Number(row.requested) > 0)}
        onClick={() => save(false)}>Confirm rental hold</button>
    </>}
    {hold && <button type="button" className="btn btn-outline-primary" disabled={disabled || busy}
      onClick={() => save(true)}>Release unused rental hold</button>}
  </>;
}

export default function PartyRentalHold({ firebase, booking, group, disabled, isAdmin, showRentalLinks }) {
  const [open, setOpen] = useState(false);
  const [desk, setDesk] = useState({});
  const [message, setMessage] = useState('');
  const [lookupError, setLookupError] = useState(false);
  const [hold, setHold] = useState(undefined);
  const [linkError, setLinkError] = useState('');
  const [linkReview, setLinkReview] = useState(null);
  const [retry, setRetry] = useState(0);
  const id = booking.bookingId;
  const groupId = group?.id;
  const mismatch = Boolean(hold?.groupId && hold.groupId !== groupId);
  const needsLink = Boolean(hold && groupId && !hold.groupId);

  useEffect(() => {
    if (!id) return undefined;
    setLookupError(false);
    return onValue(child(firebase.birthdayHolds(), id), snapshot => setHold(snapshot.val()), () => setLookupError(true));
  }, [firebase, id, retry]);

  useEffect(() => {
    if (!open || !id) return undefined;
    setDesk({});
    const subscriptions = [
      ['options', firebase.rentalOptions()], ['group', firebase.rentalGroups()], ['birthdayHolds', firebase.birthdayHolds()],
    ].map(([key, ref]) => onValue(ref, snapshot => setDesk(previous => ({ ...previous, [key]: snapshot.val() || {} })),
      () => setLookupError(true)));
    return () => subscriptions.forEach(unsubscribe => unsubscribe());
  }, [firebase, id, open, retry]);

  const link = useCallback((approved = []) => {
    return saveBirthdayHold(firebase.rentals(), { ...hold, groupId }, hold.revision, (desk, next) => {
      const lines = holdChangeLines(hold, next.birthdayHolds[id]);
      const scheduled = Object.entries(next.group || {}).filter(([key, form]) =>
        form?.birthdayHoldId === id && desk.group?.[key]?.birthdayHoldId !== id &&
        (rentalRows(form.available).length || rentalRows(form.participants).some(person => rentalRows(person.rentals).length)));
      if (scheduled.length) lines.push('Apply this party time to ' + scheduled.length + ' existing equipment rental form' + (scheduled.length === 1 ? '.' : 's.'));
      if (JSON.stringify(lines) !== JSON.stringify(approved)) {
        const error = new Error('Review the existing rental forms before linking this hold.');
        error.review = lines;
        throw error;
      }
    });
  }, [firebase, groupId, hold, id]);

  useEffect(() => {
    setLinkError('');
    setLinkReview(null);
    if (!needsLink || disabled || lookupError) return undefined;
    let current = true;
    link().catch(error => {
      if (!current) return;
      if (error.review?.length) setLinkReview(error.review);
      else setLinkError(error.message || 'Could not connect the rental hold to this group.');
    });
    return () => { current = false; };
  }, [disabled, link, lookupError, needsLink, retry]);

  async function confirmLink() {
    if (!linkReview || !confirmInventoryChange('Link existing rentals to ' + booking.title + '?', [birthdayWindow(booking), ...linkReview])) return;
    const approved = linkReview;
    setLinkReview(null);
    try {
      await link(approved);
    } catch (error) {
      if (error.review?.length) setLinkReview(error.review);
      else setLinkError(error.message || 'Could not connect the rental hold to this group.');
    }
  }

  const requestedGuests = group?.readiness?.rentalsRequested;
  const previous = hold?.guestRequestsAtConfirmation;
  const loaded = desk.options && desk.group && desk.birthdayHolds;
  const readyForForm = !id || (!lookupError && hold !== undefined && !needsLink && !mismatch);
  const futureHold = hold && armoryFieldDay(hold.start) > armoryFieldDay();
  return <section aria-label="Party rental hold">
    <button type="button" className="btn btn-outline-primary" aria-expanded={open} onClick={() => setOpen(!open)}>
      {open ? 'Close rental hold' : 'Manage rental hold'}
    </button>
    {Number.isSafeInteger(requestedGuests) && Number.isSafeInteger(previous) && previous !== requestedGuests &&
      <p><strong>Rental requests changed from {previous} to {requestedGuests} guests. Review the confirmed quantities.</strong></p>}
    {mismatch && !disabled && <p role="alert">This hold is assigned to a different group. Verify the calendar link or release the unused hold and confirm new quantities for this group.</p>}
    {needsLink && !disabled && !linkError && (linkReview
      ? <button type="button" onClick={confirmLink}>Link existing rental gear to hold</button>
      : <p role="status">Connecting the existing hold to this group…</p>)}
    {(lookupError || linkError) && <p role="alert">{linkError || 'Could not load rental availability.'}{' '}
      <button type="button" onClick={() => setRetry(value => value + 1)}>Retry rental lookup</button></p>}
    {open && (!id ? <p>Update this older calendar entry once to enable rental holds.</p>
      : !lookupError && (!loaded || hold === undefined ? <p role="status">Loading rental availability…</p> : <>
        {Number.isSafeInteger(requestedGuests) && <p>{requestedGuests} guests currently request rental gear.</p>}
        {disabled && <p>Save the booking and verify the linked group before changing its rental hold.</p>}
        <HoldEditor key={hold?.revision || 'new'} firebase={firebase} desk={desk} booking={booking} group={group}
          disabled={disabled || needsLink} mismatch={mismatch} hold={hold} report={setMessage} />
      </>))}
    {message && <p role="status">{message}</p>}
    {showRentalLinks && readyForForm && <div>{futureHold ? <p>Rental pickup opens on {armoryFieldDay(hold.start)}.</p> : <>
      <a href={groupRentalLink(groupId, isAdmin)} target="_blank" rel="noopener noreferrer">Open rental form</a>{' '}
      <a href={groupRentalLink(groupId, isAdmin, 'return')} target="_blank" rel="noopener noreferrer">Swaps &amp; returns</a>
    </>}</div>}
  </section>;
}
