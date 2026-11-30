import React, { useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { groupRentalLink } from '../../constants/groupRentalLink';
import { armoryFieldDay } from './utils/armoryQueue';
import { holdChangeLines, verifyBirthdayReview } from './utils/birthdayInventoryReview';
import { releaseBirthdayHold } from './utils/birthdayHolds';
import { rentalRows } from './utils/openRental';
import { gearRows, reservationQuantity } from './utils/rentalGear';
import './BirthdayHoldBoard.css';

const fieldTime = new Intl.DateTimeFormat('en-US', {
    timeZone: 'America/Los_Angeles', hour: 'numeric', minute: '2-digit',
});

function matchesHold(form, hold) {
    if (hold.instance) return form.birthdayHoldInstance === hold.instance && form.birthdayHoldId === hold.bookingId;
    if (form.birthdayHoldId) return form.birthdayHoldId === hold.bookingId;
    return Boolean(hold.groupId && form.checkInGroup?.id === hold.groupId &&
        form.checkInGroup.date === armoryFieldDay(hold.start));
}

// Pickup history includes closed forms. Only gear on open forms can still need staging.
function equipmentCounts(hold, active, receipts, options, expired) {
    const counts = new Map();
    function count(target, value) {
        const key = String(value);
        if (!target.has(key)) target.set(key, { issued: 0, out: 0, unissued: 0 });
        return target.get(key);
    }
    for (const form of [...active, ...receipts]) {
        const open = active.includes(form);
        const formCounts = new Map();
        for (const row of gearRows(form)) {
            const value = form.participants[row.personKey].rentals[row.unitKey].value;
            if (row.physicallyIssued) {
                const units = count(formCounts, value);
                units.issued++;
                if (open && !row.checked) units.out++;
            } else if (open && !row.checked) count(formCounts, value).unissued++;
        }
        if (open) {
            for (const item of rentalRows(form.available)) {
                if (!item.checked && !item.stockReleased) {
                    count(formCounts, item.value).unissued += reservationQuantity(form, item, options.get(String(item.value)));
                }
            }
        }
        const claims = new Map(rentalRows(form.birthdayClaims).map(claim => [String(claim.value), claim.quantity]));
        for (const [value, units] of formCounts) {
            const limit = form.birthdayHoldInstance ? claims.get(value) || 0 : Infinity;
            const total = count(counts, value);
            const issued = Math.min(limit, units.issued);
            total.issued += issued;
            total.out += Math.min(issued, units.out);
            total.unissued += Math.min(limit - issued, units.unissued);
        }
    }
    return rentalRows(hold.items).map(item => {
        const value = String(item.value);
        const reserved = Number(item.quantity);
        const requested = Number(item.requested ?? reserved);
        const claimed = Number(item.claimed || 0);
        const held = expired ? 0 : Math.max(0, reserved - claimed);
        const pickedUp = Math.min(claimed, counts.get(value)?.issued || 0);
        const allocatedToStage = Math.min(Math.max(0, claimed - pickedUp), counts.get(value)?.unissued || 0);
        return { value, label: options.get(value)?.label || item.label || value,
            requested, reserved, pickedUp, out: Math.min(pickedUp, counts.get(value)?.out || 0), held, stage: held + allocatedToStage };
    });
}

function BirthdayParty({ hold, rentalForms, archivedForms, options, isAdmin, firebase, now, onReleased, pickupHistoryReady }) {
    const [confirmation, setConfirmation] = useState(null);
    const [error, setError] = useState('');
    const [saving, setSaving] = useState(false);
    const lock = useRef(false);
    const active = rentalForms.filter(form => !form.returned && matchesHold(form, hold));
    const activeIds = new Set(active.map(form => form.createRequestId).filter(Boolean));
    const receipts = archivedForms.filter(form => !activeIds.has(form.createRequestId) && matchesHold(form, hold));
    const expired = Date.parse(hold.end) <= now;
    const rows = equipmentCounts(hold, active, receipts, options, expired);
    const held = rows.reduce((sum, row) => sum + row.held, 0);
    const shortage = rows.filter(row => row.requested > row.reserved);
    const releaseLines = holdChangeLines(hold, null);
    const review = confirmation && confirmation.revision === hold.revision && confirmation.held === held &&
        JSON.stringify(confirmation.lines) === JSON.stringify(releaseLines);
    async function release() {
        if (!review || lock.current) return;
        lock.current = true;
        setSaving(true);
        setError('');
        try {
            await releaseBirthdayHold(firebase.rentals(), hold.bookingId, confirmation.revision, desk =>
                verifyBirthdayReview(confirmation.lines, holdChangeLines(desk.birthdayHolds?.[hold.bookingId], null)));
            onReleased('Released the unused birthday hold for ' + hold.title + '.');
            setConfirmation(null);
        } catch (failure) {
            setError(failure.message || 'Could not release the hold. Review the quantities and try again.');
        } finally {
            lock.current = false;
            setSaving(false);
        }
    }
    return <article className="birthday-hold-card" aria-label={hold.title}>
        <header><h4>{hold.title}</h4>
            <span><time dateTime={hold.start}>{fieldTime.format(new Date(hold.start))}</time> – <time dateTime={hold.end}>{fieldTime.format(new Date(hold.end))}</time> Pacific</span></header>
        {Number.isSafeInteger(hold.guestRequestsAtConfirmation) && <p>{hold.guestRequestsAtConfirmation} {hold.guestRequestsAtConfirmation === 1 ? 'guest requested' : 'guests requested'} gear at confirmation.</p>}
        {expired && <p>Booking window ended.</p>}
        <div className="birthday-hold-detail"><table aria-label={'Equipment for ' + hold.title}>
            <thead><tr>{['Equipment', 'Requested', 'Reserved', 'Picked up', 'Still held', 'To stage'].map(label =>
                <th key={label} scope="col">{label}</th>)}</tr></thead>
            <tbody>{rows.map(row => <tr key={row.value}><th scope="row">{row.label}</th>
                <td>{row.requested}</td><td>{row.reserved}</td><td>{pickupHistoryReady ? row.pickedUp : '—'}{pickupHistoryReady && row.pickedUp > row.out && <small> ({row.out} still out)</small>}</td><td>{row.held}</td><td><strong>{row.stage}</strong></td></tr>)}</tbody>
        </table></div>
        {shortage.map(row => <p key={row.value}><strong>Short {row.requested - row.reserved}</strong> · {row.label}</p>)}
        <div className="birthday-hold-actions"><Link className="btn btn-outline-primary" to={(isAdmin ? '/admin/birthday?' : '/dashboard/birthday?') +
            new URLSearchParams({bookingId: hold.bookingId})}>Open booking</Link>{active.map(form => {
            const params = new URLSearchParams({ view: 'edit', form: String(form.key) });
            if (hold.groupId) { params.set('group', hold.groupId); params.set('pickup', 'arrived'); }
            if (form.createRequestId) params.set('instance', form.createRequestId);
            const path = isAdmin ? '/admin/rentalform' : '/dashboard/rentalform';
            return <Link key={form.key} className="btn btn-outline-primary" to={path + '?' + params}>Open rental form</Link>;
        })}
            {!active.length && hold.groupId && <Link className="btn btn-outline-primary" to={groupRentalLink(hold.groupId, isAdmin) + '&pickup=arrived'}>Open party rental</Link>}
            {held > 0 && !review && <button type="button" className="btn btn-outline-secondary" disabled={saving}
                onClick={() => { setError(''); setConfirmation({ revision: hold.revision, held, lines: releaseLines }); }}>Release unallocated hold</button>}</div>
        {held > 0 && review && <div><p>Release {held} unallocated {held === 1 ? 'unit' : 'units'} for other rentals? Gear on rental forms stays assigned.</p>
            <div className="birthday-hold-actions"><button type="button" className="btn btn-primary" disabled={saving} onClick={release}>
                {saving ? 'Releasing…' : 'Confirm release'}</button>
                <button type="button" className="btn btn-outline-secondary" disabled={saving} onClick={() => { setError(''); setConfirmation(null); }}>Cancel</button></div></div>}
        {error && <p role="alert">{error}</p>}
    </article>;
}

export default function BirthdayHoldBoard({ firebase, isAdmin, birthdayHolds, holdsPending, holdsError,
    availabilityTime = Date.now(), rentalForms = [], archivedForms = [], rentalOptions = [],
    pickupHistoryPending = false, pickupHistoryError = '' }) {
    const [notice, setNotice] = useState('');
    const date = armoryFieldDay(availabilityTime);
    const holds = rentalRows(birthdayHolds).filter(hold => {
        const first = armoryFieldDay(hold.start);
        const last = armoryFieldDay(Date.parse(hold.end) - 1);
        return first && last && first <= date && date <= last;
    }).sort((a, b) => Date.parse(a.start) - Date.parse(b.start) || String(a.title).localeCompare(String(b.title)));
    const options = new Map(rentalRows(rentalOptions).map(option => [String(option.value), option]));
    return <section className="birthday-hold-board" aria-label="Birthday holds today">
        <h3>Birthday holds today</h3>
        {holdsError ? <p role="alert">Couldn’t load birthday holds.</p> : holdsPending ? <p role="status">Loading birthday holds…</p> :
            holds.length ? <>{pickupHistoryError ? <p role="alert">Pickup history is unavailable. Refresh pickups to retry.</p> :
                pickupHistoryPending && <p role="status">Checking pickup history…</p>}<p>To stage includes unclaimed gear and gear on party forms waiting for pickup.</p>
                {holds.map(hold => <BirthdayParty key={hold.bookingId} hold={hold} options={options} rentalForms={rentalForms}
                    archivedForms={archivedForms} pickupHistoryReady={!pickupHistoryPending && !pickupHistoryError} firebase={firebase} isAdmin={isAdmin} now={availabilityTime} onReleased={setNotice} />)}</> :
                <p>No birthday holds scheduled today.</p>}
        {notice && <p role="status">{notice}</p>}
    </section>;
}
