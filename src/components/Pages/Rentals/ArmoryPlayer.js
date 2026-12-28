import { cardCleanupMessage, hasVerifiedCard, usesHostedCard, needsHoldReview, validReceiptReference } from './utils/rentalHold';
import React, { useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import Inventory2Outlined from '@mui/icons-material/Inventory2Outlined';
import CheckCircleOutline from '@mui/icons-material/CheckCircleOutline';
import AssignmentOutlined from '@mui/icons-material/AssignmentOutlined';
import { v4 as uuid } from 'uuid';
import { GearMovementTimes } from './GearMovementTimes';
import { QuickGearDesk } from './QuickGearDesk';
import { confirmInventoryChange } from './utils/confirmInventoryChange';
import { PackageLabel } from './PackageHandoff';
import { validGearTag } from './utils/rentalGear';

export function ArmoryPlayer({ card, onlyResult, formLink, formLabel, onIssue, onSync, firebase, removeAction, packageOptions = [] }) {
    const {form, person, name, group, stage, pending, syncRequired, conflict, archived} = card;
    const [edits, setEdits] = useState({});
    const [working, setWorking] = useState(false);
    const [error, setError] = useState('');
    const [serviceOpen, setServiceOpen] = useState(false);
    const [pickupOpen, setPickupOpen] = useState(null);
    const entering = stage === 'waiting' && (pickupOpen ?? onlyResult);
    const canService = stage === 'out' && !archived;
    const attempt = useRef(null);
    const lock = useRef(false);
    const numbers = Object.fromEntries(person.rows.map(row => [row.unitKey, edits[row.unitKey] ?? row.number ?? '']));
    const complete = person.rows.length > 0 && person.rows.every(row => validGearTag(String(numbers[row.unitKey])));
    const standard = pending?.rentalPackage === 'standard';
    const differentGear = standard && (packageOptions.length !== 3 ||
        packageOptions.some(option=>!person.rows.some(row=>row.value === option.value)));
    const paymentNeeded = stage === 'desk' && needsHoldReview(form);
    const cardSetup = paymentNeeded && usesHostedCard(form);
    const loss = person.rows.some(row => row.lostAt);
    const missing = person.rows.some(row => row.missing);
    const stateLabel = {
        waiting: complete ? 'Ready to hand over' : 'Waiting',
        out: missing ? 'Item missing' : loss ? 'Loss recorded' : person.rows.some(row => row.checked) ? 'Partially returned' : 'Picked up',
        returned: loss ? 'Loss recorded' : archived ? 'Returned' : 'All gear returned',
        desk: cardSetup ? 'Card setup needed' : paymentNeeded ? 'Deposit hold needed' : 'Waiver needed',
        arrival: 'Awaiting check-in', scheduled: 'Other field day',
    }[stage];
    const ready = !missing && (['returned','out'].includes(stage) || (complete && stage === 'waiting'));
    async function save(event) {
        event.preventDefault();
        if (lock.current) return;
        if (!syncRequired) {
            if (!complete) return;
            const items = person.rows.map(row => (row.label || 'Equipment') + ' #' + String(numbers[row.unitKey]).trim());
            if (!confirmInventoryChange('Confirm gear pickup for ' + name + '?', [
                ...(differentGear ? ['The existing rental differs from the requested package. Hand out only these listed items?'] :
                    standard ? ['Include 2 magazines and a loader with the vest.'] : []),
                ...items, 'Record ' + items.length + (items.length === 1 ? ' reserved item' : ' reserved items') + ' as handed over.',
            ])) return;
        }
        setError(''); setWorking(true); lock.current = true;
        try {
            if (syncRequired) await onSync(card);
            else {
                const signature = JSON.stringify(numbers);
                if (attempt.current?.signature !== signature) attempt.current = {signature, id:uuid()};
                await onIssue(card, numbers, attempt.current.id);
            }
        } catch (failure) {
            setError(failure.message || 'Could not confirm pickup. Check the rental before retrying.');
        } finally {
            lock.current = false; setWorking(false);
        }
    }
    // A scanner can send Enter after each number. Never let it submit a pickup.
    function advance(event) {
        if (event.key !== 'Enter') return;
        event.preventDefault();
        const fields = Array.from(event.currentTarget.form.querySelectorAll('input'));
        const next = fields[fields.indexOf(event.currentTarget) + 1] ||
            fields.find(field => !validGearTag(field.value));
        if (next) { next.focus(); next.select(); }
        else event.currentTarget.form.querySelector('[type="submit"]').focus();
    }
    const context = [group !== name && group !== name + ' rental' && group, validReceiptReference(form.transaction) && 'Receipt ' + form.transaction].filter(Boolean);
    return <article className="rental-pickup__player" aria-label={'Rental for ' + name}>
        <div className="armory-row">
            <div>
                <h5>{name}</h5>
                {standard && <PackageLabel />}
                {differentGear && <p className="rental-pickup__group" data-tone="attention">
                    The existing rental differs from the package. Review the assigned items before handout.
                </p>}
                {context.length > 0 && <p className="rental-pickup__group">{context.join(' · ')}</p>}
            </div>
            <span className="rental-pickup__state" data-tone={ready ? 'ready' : 'pending'}>
                {!ready ? <AssignmentOutlined aria-hidden="true" /> : <CheckCircleOutline aria-hidden="true" />}{stateLabel}
            </span>
            {stage === 'waiting' && (!onlyResult || !entering) && <button type="button" disabled={working} aria-expanded={Boolean(entering)}
                className={entering ? 'btn btn-outline-primary' : 'btn btn-primary'}
                onClick={() => setPickupOpen(!entering)}>{entering ? 'Hide numbers' : 'Hand out gear'}</button>}
            {stage === 'waiting' && !working && removeAction}
            {stage === 'desk' && formLink && <Link className="btn btn-primary" to={formLink}>{cardSetup ? 'Finish card setup' : paymentNeeded ? 'Confirm hold on rental form' : 'Verify waiver on rental form'}</Link>}
            {canService && <button type="button" className={serviceOpen ? 'btn btn-outline-primary' : 'btn btn-primary'} aria-expanded={serviceOpen}
                onClick={() => setServiceOpen(!serviceOpen)}>{serviceOpen ? 'Hide gear controls' : 'Swap or return gear'}</button>}
        </div>
        {form.rentalIssue && <p className="rental-pickup__group">Manager review needed in Return or swap.</p>}
        {stage === 'returned' && cardCleanupMessage(form) && <p role="status" className="rental-pickup__group">{cardCleanupMessage(form)}</p>}
        {['arrival','scheduled'].includes(stage) && <p className="rental-pickup__group">{stage === 'scheduled' && card.fieldDate ? 'Field day ' + card.fieldDate + '. ' : ''}Send this player to check-in. Pickup requires a signed waiver.</p>}
        {pending?.requestedGear && entering && <p className="rental-pickup__group">{pending.requestedGear}</p>}
        {entering && <form onSubmit={save}>
            {hasVerifiedCard(form) && <p className="rental-pickup__group">
                {form.verifiedCard.brand.replace(/_/g,' ') + ' •••• ' + form.verifiedCard.last4}
            </p>}
            <fieldset className="armory-numbers" disabled={working}><legend>Enter the number on each item</legend>
                {person.rows.map((row,index) => <label key={row.unitKey}>
                    <span>{row.label || row.value || 'Item'}{person.rows.filter(item => item.label === row.label).length > 1 ? ' · item ' + (index + 1) : ''}</span>
                    <input className="form-control" autoComplete="off" autoCapitalize="none" autoCorrect="off" spellCheck={false}
                        maxLength={80} value={numbers[row.unitKey]} onKeyDown={advance}
                        placeholder="Item #" aria-label={(row.label || 'Equipment') + ' number, item ' + (index + 1) + ' for ' + name}
                        onChange={event => {setPickupOpen(true); setEdits({...edits,[row.unitKey]:event.target.value});}} required />
                </label>)}
            </fieldset>
            <div className="rental-pickup__actions">
                <button type="submit" className="btn btn-primary" disabled={working || !complete} aria-label={'Confirm gear handed to ' + name}>
                    <Inventory2Outlined fontSize="small" aria-hidden="true" />{working ? 'Saving pickup…' : 'Confirm gear handed to ' + name}
                </button>
                {formLink && <Link className="btn btn-link" to={formLink}>{formLabel}</Link>}
            </div>
        </form>}
        {conflict && <p role="alert">This check-in has a pickup receipt for another rental. Review both forms before handing over additional equipment.</p>}
        {syncRequired && <div className="armory-sync"><p>Pickup is saved. Update check-in to send this player to briefing.</p>
            <button type="button" className="btn btn-outline-primary" onClick={save} disabled={working}>{working ? 'Updating…' : 'Update check-in'}</button>
        </div>}
        {!entering && !(serviceOpen && canService) && <>
            <ul className="armory-summary">{person.rows.map(row => <li key={row.unitKey}>
                {row.label || row.value || 'Item'} {row.number && <strong>#{row.number}</strong>}
                {row.lostAt ? ' (written off)' : row.missing ? ' (missing)' : row.checked && stage !== 'returned' && ' (returned)'}
            </li>)}</ul>
            {['out', 'returned'].includes(stage) && <details className="armory-history">
                <summary>Pickup and return times</summary>
                <ul className="armory-issued-list">{person.rows.map(row => <li key={row.unitKey}>
                    <div><span>{[row.label || row.value || 'Item',row.number && '#' + row.number].filter(Boolean).join(' ')}</span>
                        <GearMovementTimes row={row} />
                    </div>
                </li>)}</ul>
            </details>}
        </>}
        {serviceOpen && canService && <QuickGearDesk form={form} personKey={person.personKey} firebase={firebase} />}
        {error && <p role="alert" className="rental-pickup__message" data-tone="attention">{error}</p>}
    </article>;
}
