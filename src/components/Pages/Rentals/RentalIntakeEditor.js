import React, { useCallback, useRef, useState } from 'react';
import StaffWaiverPicker from '../StaffWaiverPicker';
import { searchRentalWaivers } from './utils/rentalWaiverProof';
import RenterGearChoices, { selectedGear } from './RenterGearChoices';
import { confirmInventoryChange } from './utils/confirmInventoryChange';
import { changeOpenRental, rentalIdentity, rentalRows } from './utils/openRental';
import { activateReadyRental, approveGearRequest, canUpgradeRental, currentRentalProof, hasConfirmedHold, previouslyVerifiedRental, validReceiptReference, gearOptions, intakeEntries, needsGearApproval, participantKey, rentalDraftProblem } from './utils/rentalActivation';

const holdState = form => [rentalIdentity(form), form.transaction, form.depositHold, form.depositHoldVersion,
    form.complete, form.activatedAt, form.armoryVersion];
const holdRecorded = form => hasConfirmedHold(form) || (previouslyVerifiedRental(form) && Boolean(String(form.transaction || '').trim()));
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

export default function RentalIntakeEditor({form, firebase, uid}) {
    const [changes,setChanges]=useState({});
    const [payment,setPayment]=useState(null);
    const [notice,setNotice]=useState('');
    const [saving,setSaving]=useState(false);
    const busy=useRef(false);
    const upgrade=canUpgradeRental(form);
    const draft=upgrade ? {...form,complete:false} : form;
    const entries=intakeEntries(draft);
    const people=entries.map(([,person])=>({...person,...changes[participantKey(person)]?.fields}));
    const options=gearOptions(draft);
    const reference = payment?.reference ?? (validReceiptReference(form.transaction) ? form.transaction : '');
    const paid = holdRecorded(form);
    const snapshot = [uid, form.key, holdState(form)];
    if (payment && !same(payment.snapshot, snapshot)) {
        setPayment(null);
        if (!saving) setNotice('Payment details changed. Review the latest receipt before saving.');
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
            const hold = payment?.confirmed && { confirmedBy:uid, confirmedAt:Date.now(), reference:receipt };
            const changedReceipt = payment && receipt !== String(form.transaction || '');
            if (changedReceipt && form.depositHold && !hold) {
                throw new Error('Verify the deposit hold on the terminal before replacing the receipt.');
            }
            const { updates: changed, lines } = reviewRequests(changes, entries, options);
            if (lines.length && !confirmInventoryChange('Confirm the reserved gear for these renters?', lines)) return;
            let latest=form;
            if (changed.length || changedReceipt || hold) {
                latest=await changeOpenRental(firebase.rentalGroup(form.key),current=>{
                    if (upgrade && !canUpgradeRental(current)) return undefined;
                    if (!upgrade && current.complete && !form.complete) return undefined;
                    const participants=Array.isArray(current.participants) ? [...current.participants] : {...current.participants};
                    const next={...current};
                    if (!current.complete) next.armoryVersion=1;
                    for (const {original,fields,approve} of changed) {
                        const matches=Object.entries(participants).filter(([,person])=>person && participantKey(person)===participantKey(original));
                        if (matches.length!==1) return undefined;
                        const [key,person]=matches[0];
                        if (person.armoryIssuedAt || (Object.keys(fields).length && currentRentalProof(person.waiverProof)) || !same(person.waiverProof,original.waiverProof) ||
                            !same(rentalRows(person.requestedItems),rentalRows(original.requestedItems)) ||
                            !same(rentalRows(person.rentals),rentalRows(original.rentals))) return undefined;
                        const updated = {...person,...fields};
                        participants[key]=approve || fields.requestedItems ? approveGearRequest(updated) : updated;
                    }
                    if (changed.length) next.participants=participants;
                    if (changedReceipt || hold) {
                        if (!uid || holdRecorded(current) || !same(holdState(current),holdState(form))) return undefined;
                        next.transaction=receipt;
                        next.depositHoldVersion=1;
                        if (hold) next.depositHold=hold;
                    }
                    return next;
                },rentalIdentity(form));
            }
            setChanges({}); setPayment(null);
            const message=await activateReadyRental(firebase,uid,{...latest,key:form.key},{upgrade});
            setNotice(message || 'Ready for armory pickup.');
        } catch(error) {
            setNotice(error.message || 'Could not verify this rental. Reopen it and try again.');
        } finally {
            busy.current=false; setSaving(false);
        }
    }

    return <section className="rental-roster-review rental-intake-editor" aria-label="Armory readiness">
        <h3>{upgrade ? 'Verify for armory pickup' : 'Prepare for armory pickup'}</h3>
        <p>{rentalDraftProblem(draft) || 'The desk will release this rental when every renter has a current signed waiver.'}</p>
        {paid ? <p>{hasConfirmedHold(form) ? 'Deposit hold confirmed' : 'Previously verified rental'}
            {validReceiptReference(form.transaction) && ' · Receipt ' + form.transaction}</p> : <>
            <label>Receipt / transaction number
                <input className="form-control" autoComplete="off" maxLength={120} value={reference} disabled={saving || !uid}
                    onChange={e=>setPayment({snapshot, reference:e.target.value, confirmed:false})}/></label>
            <p>Use the terminal reference only. Never enter card details.</p>
            <label style={{display:'flex',alignItems:'center',gap:'0.6rem',minHeight:44}}>
                <input type="checkbox" checked={Boolean(payment?.confirmed)}
                    disabled={saving || !uid || !validReceiptReference(reference)}
                    onChange={e=>setPayment({snapshot, reference, confirmed:e.target.checked})}/>
                I verified the deposit hold on the payment terminal.
            </label>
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
