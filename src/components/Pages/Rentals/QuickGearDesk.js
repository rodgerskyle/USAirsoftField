import React, { useRef, useState } from 'react';
import { v4 as uuid } from 'uuid';
import { GearMovementTimes, GearTime } from './GearMovementTimes';
import { StaffCardScanner } from '../StaffCardScanner';
import { changeEquipment, gearRows, tag, validGearTag } from './utils/rentalGear';
import { confirmInventoryChange } from './utils/confirmInventoryChange';
import { rentalIdentity } from './utils/openRental';
import { usesHostedCard } from './utils/rentalHold';
import './quick-gear.css';
import './rental-service.css';

function equipmentCode(raw) {
    const number = tag(raw).replace(/^\]C[01]/, '');
    return validGearTag(number) && !number.includes('://') ? number : null;
}
export function GearScan({ onScan, disabled }) {
    return <StaffCardScanner parseEquipmentTag={equipmentCode} onScan={onScan} disabled={disabled}
        manualFallback="Type the number printed on the equipment or use a connected scanner." />;
}

const labelOf = row => row.label + (row.number ? ' #' + row.number : '');
const keyOf = row => JSON.stringify([row.personKey, row.unitKey]);

export function QuickGearDesk(props) {
    const { form, personKey } = props;
    const selection = JSON.stringify([form.key, rentalIdentity(form), form.transaction || '', personKey]);
    return <RentalGearReview key={selection} {...props} />;
}

function RentalGearReview({ form, firebase, initialTag = '', personKey }) {
    const [filter, setFilter] = useState(initialTag);
    const [review, select] = useState(null);
    const [replacement, setReplacement] = useState('');
    const hosted = usesHostedCard(form);
    const [inspect, setInspect] = useState(true);
    const [condition, setCondition] = useState('');
    const repair = hosted ? condition === 'damaged' : review?.action === 'swap' && inspect;
    const missing = hosted && condition === 'missing';
    const [reason, setReason] = useState('');
    const [message, setMessage] = useState('');
    const [error, setError] = useState('');
    const [busy, setBusy] = useState(false);
    const inFlight = useRef(false);
    const rows = gearRows(form).filter(row => personKey == null || row.personKey === String(personKey));
    const outstanding = rows.filter(row => row.physicallyIssued && !row.checked);
    const lost = rows.filter(row => row.lostAt).length;
    const returned = rows.filter(row => row.checked && !row.lostAt).length;
    const search = filter.trim().toLowerCase();
    const exactTag = search && rows.some(row => row.number.toLowerCase() === search ||
        row.previousNumbers?.some(item => item.number.toLowerCase() === search));
    const matchesCurrent = row => exactTag ? row.number.toLowerCase() === search : !search || row.number.toLowerCase().includes(search) ||
        row.name.toLowerCase().includes(search) || String(row.label).toLowerCase().includes(search);
    const canService = row => row.physicallyIssued && !row.checked && matchesCurrent(row) &&
        (row.number.toLowerCase() === search || !row.previousNumbers?.some(item => item.number.toLowerCase() === search));
    const displayed = rows.filter(row => matchesCurrent(row) ||
        row.previousNumbers?.some(item => exactTag ? item.number.toLowerCase() === search : item.number.toLowerCase().includes(search)));

    const byPlayer = new Map();
    for (const row of outstanding) {
        if (!byPlayer.has(row.personKey)) byPlayer.set(row.personKey, []);
        byPlayer.get(row.personKey).push(row);
    }
    // Only offer a player-wide return when every item included is visible.
    function playerBatch(row) {
        const items = byPlayer.get(row.personKey);
        return personKey == null && items?.length > 1 && items[0] === row &&
            (search || byPlayer.size > 1) && items.every(item => !item.missing && canService(item)) ? items : null;
    }

    function choose(action, items) {
        setMessage(''); setError(''); setReplacement(''); setInspect(true); setReason(''); setCondition(''); select({ action, items, operationId: uuid() });
    }
    const incomplete = (hosted && !condition) || ((repair || missing) && !reason.trim()) ||
        (review?.action === 'swap' && !validGearTag(replacement));
    async function save(event) {
        event.preventDefault();
        if (!review || incomplete || inFlight.current) return;
        if (review.action === 'swap') {
            const item = review.items[0];
            if (!confirmInventoryChange('Confirm equipment swap for ' + item.name + '?', [
                labelOf(item) + ' → #' + tag(replacement),
                repair ? 'Hold #' + item.number + ' for inspection. One additional unit is unavailable for rental.'
                    : 'Return #' + item.number + ' to available inventory.',
                ...(repair ? ['Reported issue: ' + reason.trim()] : []),
            ])) return;
        }
        inFlight.current = true; setBusy(true); setError('');
        try {
            await changeEquipment(firebase, form, review.items, missing ? 'missing' : review.action, replacement, repair,
                { reason: repair || missing ? reason.trim() : '', operationId: review.operationId, ...(hosted && {condition}) });
            const item = review.items[0];
            setMessage(missing ? labelOf(item) + ' reported missing. It remains checked out.' : review.action === 'swap'
                ? labelOf(item) + ' swapped for #' + tag(replacement) + (repair ? '. Original item held for inspection.' : '.')
                : repair ? labelOf(item) + ' returned with damage.' : review.items.length + (review.items.length === 1 ? ' item returned.' : ' items returned.'));
            select(null); setFilter('');
        } catch (failure) {
            setError(failure.message || 'Could not save. Review the current gear before retrying.');
        } finally {
            inFlight.current = false; setBusy(false);
        }
    }

    return <section className="gear-desk" aria-label="Quick rental swaps and returns">
        <h3>{personKey == null ? 'Equipment on this rental' : 'Player equipment'}</h3>
        <p aria-live="polite">{outstanding.length} picked up · {rows.length - outstanding.length - returned - lost} awaiting pickup · {returned} returned{lost > 0 && ' · ' + lost + ' written off'}</p>
        {message && <p role="status">{message}</p>}
        {review ? <form className="gear-review" onSubmit={save}>
            <h4>{review.action === 'swap' ? 'Swap equipment' : missing ? 'Report missing equipment' : 'Confirm returned equipment'}</h4>
            <ul>{review.items.map(item => <li key={keyOf(item)}>{item.name} · {labelOf(item)}</li>)}</ul>
            {review.action === 'return' && !hosted && <p>Record {review.items.length === 1 ? 'this item' : 'these ' + review.items.length + ' items'} as returned only if you have them in hand. The rental stays open.</p>}
            {review.action === 'swap' && <>
                <label>Replacement equipment number<input className="form-control" required maxLength={80} autoFocus
                    autoComplete="off" value={replacement} onChange={event => setReplacement(event.target.value)} /></label>
                <GearScan onScan={setReplacement} disabled={busy} />
                {!hosted && <label className="gear-inspection-toggle"><input type="checkbox" checked={repair} onChange={event => setInspect(event.target.checked)} /> Hold the old item for inspection</label>}
            </>}
            {hosted && <fieldset disabled={busy} className="gear-condition">
                <legend>{review.action === 'swap' ? 'Check the original item' : 'Check the equipment'}</legend>
                <label><input type="radio" name="gear-condition" checked={condition === 'clean'}
                    onChange={() => setCondition('clean')} />{review.items.length === 1
                    ? 'In hand, no damage' : 'All listed items in hand, no damage'}</label>
                {review.items.length === 1 ? <>
                    <label><input type="radio" name="gear-condition" checked={repair}
                        onChange={() => setCondition('damaged')} />In hand, damaged</label>
                    {review.action === 'return' && !review.items[0].missing && <label><input type="radio" name="gear-condition" checked={missing}
                        onChange={() => setCondition('missing')} />Missing · keep checked out</label>}
                </> : <p>Missing or damaged item? Cancel and report it individually first.</p>}
                {(repair || missing) && <p>{repair && 'The original item will be held for inspection. '}Opens a review. No charge is made. Do not enter payment details in the note.</p>}
                {review.action === 'return' && condition === 'clean' && <p>After the last return, Square automatically disables the rental card if no review is open.</p>}
            </fieldset>}
            {(repair || missing) && <label>{missing ? 'Missing item note' : 'What is wrong with ' + labelOf(review.items[0]) + '?'}
                <input className="form-control" value={reason} required maxLength={200} disabled={busy}
                    onChange={event => setReason(event.target.value)} /></label>}
            {error && <p role="alert">{error}</p>}
            <div className="gear-actions"><button type="submit" className="btn btn-primary" disabled={busy || incomplete}>{review.action === 'swap' ? 'Save swap' : missing ? 'Report missing' : repair ? 'Return with damage' : 'Confirm return'}</button>
                <button type="button" className="btn btn-outline-secondary" disabled={busy} onClick={() => select(null)}>Cancel</button></div>
        </form> : <>
            {rows.length > 0 && <>
                <label>Find a renter or equipment number<input className="form-control" value={filter} autoComplete="off"
                    onChange={event => setFilter(event.target.value)} /></label>
                {filter && <button type="button" className="btn btn-outline-secondary" onClick={() => setFilter('')}>Show all gear</button>}
                <GearScan onScan={setFilter} />
                {displayed.length ? <ul className="gear-lines">{displayed.map(row => <li key={keyOf(row)}>
                    {playerBatch(row) && <div className="gear-player-return">
                        <button type="button" className="btn btn-outline-primary" onClick={() => choose('return', playerBatch(row))}>
                            Return {playerBatch(row).length} items for {row.name}
                        </button>
                    </div>}
                    <div><span><strong>{row.name}</strong> · {labelOf(row)} <small className="gear-status">{row.lostAt ? 'Written off' : row.missing ? 'Reported missing' : row.checked ? 'Returned' : row.physicallyIssued ? 'Picked up' : 'Awaiting pickup'}</small></span>
                        {personKey != null || search
                            ? <GearMovementTimes row={row} search={search} />
                            : (row.physicallyIssued || row.checked || row.pickedUpAt) && <details className="gear-times">
                                <summary>Pickup &amp; return times</summary>
                                <GearMovementTimes row={row} />
                            </details>}
                    </div>
                    {canService(row) && <div className="gear-actions">{!row.missing && <button type="button" className="btn btn-outline-primary" onClick={() => choose('swap', [row])}>Swap</button>}
                        <button type="button" className="btn btn-primary" onClick={() => choose('return', [row])}>{row.missing ? 'Return found item' : hosted ? 'Return or report' : 'Return'}</button></div>}
                </li>)}</ul> : <p>No equipment matches that search.</p>}
                {outstanding.length > 1 && !filter && !outstanding.some(row => row.missing) && <button type="button" className="btn btn-outline-primary"
                    onClick={() => choose('return', outstanding)}>Return all {outstanding.length} outstanding items</button>}
            </>}
            {!rows.length && <p>No equipment has been assigned to a renter.</p>}
            {personKey == null && <EquipmentHistory entries={form.gearHistory} />}
        </>}
    </section>;
}


export function EquipmentHistory({ entries }) {
    const history = Object.entries(entries || {}).filter(([, entry]) => entry).sort(([, a], [, b]) => b.at - a.at);
    const actions = { loss:'Written off', missing:'Reported missing', swap: 'Swap', return: 'Return', issue: 'Picked up', assign: 'Number assigned' };
    return history.length > 0 && <details className="gear-history"><summary>Equipment history</summary><ul>
        {history.map(([id, entry]) => <li key={id}><GearTime value={entry.at} /> · {actions[entry.action] || 'Equipment updated'}
            {entry.needsRepair && ' · sent for inspection'}{entry.reason && ' · ' + entry.reason}
            <ul>{Object.values(entry.items || {}).map((item, i) => <li key={i}>{item.name} · {item.label || item.value} {item.from && '#' + item.from}{item.to && (item.from ? ' → #' : '#') + item.to}</li>)}</ul>
        </li>)}
    </ul></details>;
}
