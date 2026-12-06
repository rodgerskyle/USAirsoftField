import React, {useContext, useRef, useState} from 'react';
import {httpsCallable} from 'firebase/functions';
import AuthUserContext from '../../session/context';
import {officialAccountRoles} from '../../constants/roles';
import {confirmInventoryChange} from './utils/confirmInventoryChange';
import './RentalCardEntry.css';

function reviewIssues(form) {
    const resolved = new Set(Object.values(form.issueResolutions || {}).flatMap(row => Object.values(row?.incidentIds || {})));
    const incidents = Object.entries(form.gearHistory || {}).filter(([id, event]) =>
        !resolved.has(id) && (event?.action === 'missing' || event?.condition === 'damaged'));
    const incidentIds = incidents.map(([id]) => id);
    const losses = [];
    const lines = [];
    let valid = Boolean(form.createRequestId) && incidentIds.includes(form.rentalIssue.operationId);
    for (const [operationId, event] of incidents) {
        const items = Object.values(event.items || {}).filter(Boolean);
        if (!items.length) valid = false;
        for (const item of items) {
            const personKey = String(item.personKey);
            const unitKey = String(item.unitKey);
            const unit = form.participants?.[personKey]?.rentals?.[unitKey];
            let outcome = 'Damaged';
            if (event.action === 'missing') {
                const same = unit && String(unit.number) === String(item.from) &&
                    String(unit.value) === String(item.value) && (!item.id || item.id === unit.id);
                if (same && unit.gearOperation === operationId && !unit.checked && !unit.stockReleased && !unit.returnedAt && !unit.lostAt) {
                    losses.push({personKey, unitKey, operationId, number: unit.number, value: unit.value});
                    outcome = 'Write off as lost';
                } else if (same && unit.checked && unit.returnedAt && unit.stockReleased &&
                    form.gearHistory[unit.gearOperation]?.action === 'return') {
                    outcome = 'Found and returned';
                } else {
                    outcome = 'Check missing item';
                    valid = false;
                }
            }
            lines.push([outcome, (item.label || item.value || 'Item') + ' #' + item.from, item.name, event.reason].filter(Boolean).join(' · '));
        }
    }
    return {incidentIds, lines, losses, valid};
}

const validReference = value => /^[a-zA-Z0-9_.:#-]{3,100}$/.test(value) &&
    /[a-z]/i.test(value) && !/\d{12}/.test(value.replace(/[^a-z0-9]/gi, ''));

function ManagerReview({firebase, rentalKey, form, review, cardLabel}) {
    const [decision, choose] = useState('');
    const [payment, setPayment] = useState({amount:'', approval:'', receipt:'', confirmed:false});
    const [status, setStatus] = useState('');
    const lock = useRef(false);
    const busy = status === 'saving' || status === 'saved';
    const edit = (field, value) => setPayment(current => ({...current, confirmed:false, [field]:value}));
    const paid = decision === 'settled-externally';
    const amountCents = /^\d{1,7}(\.\d{1,2})?$/.test(payment.amount) ? Math.round(Number(payment.amount) * 100) : 0;
    const amount = '$' + (amountCents / 100).toFixed(2);
    const approvalReference = payment.approval.trim();
    const settlementReference = payment.receipt.trim();
    const paymentValid = amountCents > 0 && amountCents <= 100000000 &&
        validReference(approvalReference) && validReference(settlementReference) &&
        approvalReference.toLowerCase() !== settlementReference.toLowerCase();
    const ready = review.valid && (decision === 'no-charge' || (paid && paymentValid && payment.confirmed));
    const consequence = review.losses.length
        ? 'Every item listed as lost will be permanently written off and removed from inventory. If found, record its return first.'
        : '';
    async function submit() {
        if (!ready || lock.current || !confirmInventoryChange('Resolve all listed issues for rental #' + rentalKey + '?', [
            paid ? 'Record ' + amount + ' already paid. Approval ' + approvalReference +
                ' · Receipt ' + settlementReference : 'Close these issues without charging the customer.',
            'This website will not charge the card. Inspection holds stay in place.', consequence, ...review.lines,
        ])) return;
        lock.current = true;
        setStatus('saving');
        try {
            const {data} = await httpsCallable(firebase.func, 'resolveRentalIssue')({
                key:rentalKey, createRequestId:form.createRequestId || null, issueId:form.rentalIssue.operationId,
                incidentIds:review.incidentIds, losses:review.losses, decision,
                ...(paid && {amountCents, approvalReference, settlementReference}),
            });
            if (data?.resolved !== true) throw new Error();
            setStatus('saved');
        } catch {
            lock.current = false;
            setStatus('error');
        }
    }
    return <section className="rental-card-entry" aria-label="Manager review">
        <h3>Manager review · Rental #{rentalKey}</h3>
        <ul>{review.lines.map((line, index) => <li key={index}>{line}</li>)}</ul>
        {consequence && <p><strong>{consequence}</strong></p>}
        <p>Damaged items stay on inspection hold. Saving a card does not authorize a charge. This website cannot take payment.</p>
        {cardLabel && <p>In Square Customers, look up the cardholder by name. Check the rental note <strong>{cardLabel.nickname}</strong> and match <strong>{cardLabel.mask}</strong>. If unsure, stop and confirm with the cardholder.</p>}
        {!review.valid && <p role="alert">The item history is incomplete. Refresh the rental and check each reported item.</p>}
        <label>Outcome for all listed issues
            <select className="form-control" disabled={busy} value={decision} onChange={e => {choose(e.target.value); edit('confirmed',false);}}>
                <option value="">Choose an outcome</option>
                <option value="no-charge">No charge</option>
                <option value="settled-externally">Payment already received outside this website</option>
            </select>
        </label>
        {paid && <>
            <p>Use two different record IDs of 3–100 characters, each with a letter. Never enter card details.</p>
            {[['amount','Exact amount paid (USD)'], ['approval','Prior approval record ID'], ['receipt','Payment receipt ID']].map(([field,label]) =>
                <label key={field}>{label}
                    <input className="form-control" type="text" inputMode={field === 'amount' ? 'decimal' : 'text'}
                        autoComplete="off" maxLength={100} disabled={busy} value={payment[field]} onChange={e => edit(field,e.target.value)} />
                </label>)}
            {!paymentValid && <p>Enter a positive amount like 25.00 and separate approval and payment IDs. Use letters, digits or . _ : # - without spaces or long digit sequences.</p>}
            <label className="rental-card-entry__consent">
                <input type="checkbox" disabled={busy || !paymentValid} checked={payment.confirmed}
                    onChange={e => edit('confirmed',e.target.checked)} />
                I checked the records. The cardholder separately approved {paymentValid ? amount : 'this exact amount'} before payment, and I confirmed that amount was paid.
            </label>
        </>}
        <button type="button" className="btn btn-primary" disabled={!ready || busy} onClick={submit}>
            {busy ? (status === 'saved' ? 'Resolution saved' : 'Saving…') : 'Review and confirm resolution'}
        </button>
        {status === 'error' && <p role="alert">Could not confirm the resolution. Reopen the rental to check its status before trying again. Do not collect payment again.</p>}
    </section>;
}

export default function RentalIssueReview({form, rentalKey, firebase}) {
    const user = useContext(AuthUserContext);
    if (form?.rentalIssue?.status !== 'open') return null;
    const roles = officialAccountRoles(user?.roles);
    if (!user?.uid || !roles.ADMIN || roles.STATIC) {
        return <p role="status">Ask a manager to review the reported issues before closing this rental.</p>;
    }
    const review = reviewIssues(form);
    const card = form.verifiedCard;
    const cardLabel = card?.provider === 'square' && /^\d{4}$/.test(card.last4) && typeof form.createRequestId === 'string'
        ? {nickname:'USAW ' + form.createRequestId.slice(0,8).toUpperCase(), mask:card.brand + ' •••• ' + card.last4} : null;
    // A new incident, recovered item or manager must invalidate an earlier confirmation.
    const identity = JSON.stringify([user.uid, rentalKey, form.createRequestId, form.rentalIssue.operationId, card?.proofId, cardLabel, review]);
    return <ManagerReview key={identity} form={form} rentalKey={rentalKey} firebase={firebase} review={review} cardLabel={cardLabel} />;
}
