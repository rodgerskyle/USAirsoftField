import React, { useCallback, useRef, useState } from 'react';
import StaffWaiverPicker from '../StaffWaiverPicker';
import { searchRentalWaivers } from './utils/rentalWaiverProof';
import RenterGearChoices, { selectedGear } from './RenterGearChoices';
import { confirmInventoryChange } from './utils/confirmInventoryChange';
import { changeOpenRental, rentalIdentity, rentalRows } from './utils/openRental';
import { activateReadyRental, approveGearRequest, canUpgradeRental, currentRentalProof, gearOptions, intakeEntries, needsGearApproval, participantKey, rentalDraftProblem } from './utils/rentalActivation';
import partialPickupMessage from './utils/partialPickupMessage';
import RentalCardEntry from './RentalCardEntry';
import { cardCleanupMessage, hasConfirmedHold, hasVerifiedCard, needsHoldReview, usesHostedCard, validReceiptReference } from './utils/rentalHold';

const paymentState = form => [rentalIdentity(form), form.transaction, form.depositHold, form.depositHoldVersion,
    form.complete, form.activatedAt, form.armoryVersion, form.hostedCardVersion, form.verifiedCard];
const paymentRecorded = form => !needsHoldReview(form) && Boolean(String(form.transaction || '').trim());
const same=(a,b)=>JSON.stringify(a ?? null)===JSON.stringify(b ?? null);
const normalizedName = name => String(name || '').normalize('NFKC').trim().toLocaleLowerCase().replace(/\s+/g,' ');

function reviewRequests(changes, entries, options) {
    const labels = new Map(options.map(option => [option.value, option.label]));
    const updates = new Map(Object.entries(changes));
    const lines = [];
    for (const [, person] of entries) {
        const key = participantKey(person);
        const { original, fields } = updates.get(key) || { original: person, fields: {} };
        const proposed = { ...original, ...fields };
        const needsApproval = needsGearApproval(proposed);
        if (!needsApproval && !fields.requestedItems) continue;
        const before = new Map(selectedGear(original, options).map(item => [item.value, item.quantity]));
        const after = new Map(selectedGear(proposed, options).map(item => [item.value, item.quantity]));
        for (const value of new Set([...before.keys(), ...after.keys()])) {
            const from = before.get(value) || 0;
            const to = after.get(value) || 0;
            const label = labels.get(value) || value;
            if (from !== to) lines.push(`${original.name} · ${label} · ${from} → ${to}`);
            else if (needsApproval && to) lines.push(`${original.name} · ${label} · ${to} requested`);
        }
        if (needsApproval) updates.set(key, { original, fields, approve: true });
    }
    return { updates: [...updates.values()], lines };
}

export function RentalPaymentSummary({form}) {
    const cleanup = cardCleanupMessage(form);
    if (cleanup) return <p role="status">{cleanup}</p>;
    if (!paymentRecorded(form)) return null;
    const verified = hasVerifiedCard(form);
    return <p style={{overflowWrap:'anywhere'}}>
        {verified ? 'Square card saved · ' + form.verifiedCard.brand.toUpperCase().replace(/_/g, ' ') + ' ending in ' + form.verifiedCard.last4 :
            hasConfirmedHold(form) ? 'Deposit hold confirmed' : 'Previously verified rental'}
        {validReceiptReference(form.transaction) && ' · Receipt ' + form.transaction}
    </p>;
}

export default function RentalIntakeEditor({form, firebase, uid}) {
    const [changes,setChanges]=useState({});
    const [payment,setPayment]=useState(null);
    const [notice,setNotice]=useState('');
    const [saving,setSaving]=useState(false);
    const busy=useRef(false);
    const upgrade=canUpgradeRental(form);
    const draft=upgrade ? {...form,complete:false} : form;
    const pickupMessage=partialPickupMessage(draft);
    const draftProblem=rentalDraftProblem(draft);
    const entries=intakeEntries(draft);
    const people=entries.map(([,person])=>({...person,...changes[participantKey(person)]?.fields}));
    const options=gearOptions(draft);
    const reference = payment?.reference ?? (validReceiptReference(form.transaction) ? form.transaction : '');
    const recorded = paymentRecorded(form);
    const hosted = usesHostedCard(form);
    const receiptSaved = validReceiptReference(form.transaction) && reference === form.transaction;
    const snapshot = [uid, form.key, paymentState(form)];
    if (payment && !same(payment.snapshot, snapshot)) {
        setPayment(null);
        if (!saving && form.transaction !== payment.reference.trim()) setNotice('Payment details changed. Review the latest receipt before saving.');
    }

    function changePerson(index,fields) {
        const person=entries[index][1], key=participantKey(person);
        setChanges(current=>({...current,[key]:{
            original:current[key]?.original || person,
            fields:{...current[key]?.fields,...fields},
        }}));
    }
    const searchWaivers=useCallback((name,signal)=>searchRentalWaivers(firebase,uid,name,signal),[firebase,uid]);

    async function save() {
        if (busy.current) return;
        busy.current=true; setSaving(true); setNotice('');
        try {
            const receipt = reference.trim();
            if (payment && receipt && !validReceiptReference(receipt)) {
                throw new Error('Use a short receipt reference. Never enter card details.');
            }
            if (payment?.confirmed && (!uid || !validReceiptReference(receipt))) {
                throw new Error('Sign in and enter the terminal receipt before confirming the hold.');
            }
            const hold = !hosted && payment?.confirmed && { confirmedBy:uid, confirmedAt:Date.now(), reference:receipt };
            const changedReceipt = payment && receipt !== String(form.transaction || '');
            if (hosted && changedReceipt && (form.verifiedCard || form.depositHold)) {
                throw new Error('This rental has a payment record. Keep its original receipt or ask a manager to review it.');
            }
            if (!hosted && changedReceipt && form.depositHold && !hold) {
                throw new Error('Verify the deposit hold on the terminal before replacing the receipt.');
            }
            const { updates: changed, lines } = reviewRequests(changes, entries, options);
            if (lines.length && !confirmInventoryChange('Confirm the reserved gear for these renters?', lines)) return;
            let latest=form;
            if (changed.length || changedReceipt || hold) {
                latest=await changeOpenRental(firebase.rentalGroup(form.key),current=>{
                    if (upgrade && !canUpgradeRental(current)) return undefined;
                    if (!upgrade && current.complete && !form.complete) return undefined;
                    const participants=Array.isArray(current.participants) ? current.participants.slice() : {...current.participants};
                    const next={...current};
                    if (!current.complete) next.armoryVersion=1;
                    for (const {original,fields,approve} of changed) {
                        const matches=Object.entries(participants).filter(([,person])=>person && participantKey(person)===participantKey(original));
                        if (matches.length!==1) return undefined;
                        const [key,person]=matches[0];
                        const edited = Object.keys(fields);
                        const firstGearRequest = !rentalRows(person.rentals).length && edited.length === 1 && edited[0] === 'requestedItems';
                        if (person.armoryIssuedAt || (edited.length && !firstGearRequest && currentRentalProof(person.waiverProof)) || !same(person.waiverProof,original.waiverProof) ||
                            !same(rentalRows(person.requestedItems),rentalRows(original.requestedItems)) ||
                            !same(rentalRows(person.rentals),rentalRows(original.rentals))) return undefined;
                        const updated = {...person,...fields};
                        participants[key]=approve || fields.requestedItems ? approveGearRequest(updated) : updated;
                    }
                    if (changed.length) next.participants=participants;
                    if (changedReceipt || hold) {
                        if (!uid || paymentRecorded(current) || !same(paymentState(current),paymentState(form))) return undefined;
                        next.transaction=receipt;
                        if (!hosted) next.depositHoldVersion=1;
                        if (hold) next.depositHold=hold;
                    }
                    return next;
                },rentalIdentity(form));
            }
            setChanges({});
            // Wait for the live receipt update instead of reopening the card entry on an older receipt.
            if (!hosted || !changedReceipt) setPayment(null);
            const message=await activateReadyRental(firebase,uid,{...latest,key:form.key},{upgrade});
            // The live readiness line above card entry updates when provider verification finishes.
            setNotice(hosted && !hasVerifiedCard(latest) && message === rentalDraftProblem(latest)
                ? '' : message || 'Ready for armory pickup.');
        } catch(error) {
            setNotice(error.message || 'Could not verify this rental. Reopen it and try again.');
        } finally {
            busy.current=false; setSaving(false);
        }
    }

    if (cardCleanupMessage(form)) return <RentalPaymentSummary form={form}/>;
    return <section className="rental-roster-review rental-intake-editor" aria-label="Armory readiness">
        <h3>{upgrade ? 'Verify for armory pickup' : 'Prepare for armory pickup'}</h3>
        {pickupMessage && <p>{pickupMessage}</p>}
        {(draftProblem || !pickupMessage) && <p>{draftProblem ||
            'Save rental details to check waivers. Checked-in renters can pick up their gear as soon as their own waiver is verified.'}</p>}
        {recorded ? <RentalPaymentSummary form={form}/> : <>
            <label>Receipt / transaction number
                <input className="form-control" autoComplete="off" maxLength={120} value={reference} disabled={saving || !uid}
                    onChange={e=>setPayment({snapshot, reference:e.target.value, confirmed:false})}/></label>
            <p>Use the receipt reference only. Never enter card details in this field.</p>
            {hosted ? (
                form.hostedCardVersion !== 1 || !form.createRequestId ? <p>Ask a manager to review this rental before pickup.</p> :
                receiptSaved && uid ? <RentalCardEntry key={JSON.stringify([uid,form.key,form.createRequestId,form.transaction])}
                    firebase={firebase} form={form}/> :
                <p>Enter the receipt number and select Save rental details to open secure card entry.</p>
            ) : <label style={{display:'flex',alignItems:'center',gap:'0.6rem',minHeight:44}}>
                <input type="checkbox" checked={Boolean(payment?.confirmed)}
                    disabled={saving || !uid || !validReceiptReference(reference)}
                    onChange={e=>setPayment({snapshot, reference, confirmed:e.target.checked})}/>
                I verified the deposit hold on the payment terminal.
            </label>}
        </>}
        <RenterGearChoices people={people} options={options} disabled={saving} onChange={(i,requestedItems)=>changePerson(i,{requestedItems})}/>
        {people.map((person,i)=> !person.groupEntryId && !person.isMember && !/^guest:/.test(person.ref || '') &&
            !form.walkOnCheckIn && !form.playerCheckIn && <details key={participantKey(person)}>
                <summary>Match a signed waiver for {person.name}</summary>
                <StaffWaiverPicker searchWaivers={searchWaivers} name={person.name} disabled={saving} onChoose={match=>{
                    if (!match?.ref || !match.name?.trim()) return;
                    if (person.waiverProof && normalizedName(match.name)!==normalizedName(person.waiverName || person.name)) {
                        setNotice('Select the renewed signed waiver for '+(person.waiverName || person.name)+'.');
                        return;
                    }
                    changePerson(i,{isDigital:true,waiverRef:match.ref,waiverName:match.name.trim()});
                    setNotice('Save rental details to verify the waiver for '+person.name+'.');
                }}/>
            </details>)}
        {form.checkInGroup?.id && <a href={'/admin/field/check-in?group='+encodeURIComponent(form.checkInGroup.id)+'#arriving-group'}>Review group waivers</a>}
        <button type="button" className="btn btn-primary" disabled={saving} onClick={save}>{saving?'Checking rental…':'Save rental details'}</button>
        {notice && <p role="status">{notice}</p>}
    </section>;
}
