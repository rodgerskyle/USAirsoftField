import React, { useEffect, useRef, useState } from 'react';
import { v4 as uuid } from 'uuid';
import { saveRentalForm } from './CreateRentalForm';
import { approveGearRequest, readRentalProofs, pendingRentalMessage } from './utils/rentalActivation';
import { hostedRentalsEnabled } from './rentalCardProvider';
import { validReceiptReference } from './utils/rentalHold';
import { validGearTag, checkNumber, armoryPeople } from './utils/rentalGear';
import { availableDeskUnits } from './utils/birthdayHolds';
import { confirmInventoryChange } from './utils/confirmInventoryChange';
import { armoryFieldDay } from './utils/armoryQueue';
import { standardItems, packageContents } from './StandardPackage';

export function PackageLabel() {
    return <div className="armory-package">
        <strong>Rental package</strong>
        <span>{packageContents}</span>
    </div>;
}

// A single walk-up package can be reserved and issued from Pickup. Use the
// existing rental form for card entry, party reservations and custom gear.
export async function reservePackage({firebase, uid, player, receipt, hold, items, numbers, recheck, signal}) {
    if (hostedRentalsEnabled() || !uid || !hold || !validReceiptReference(receipt)) {
        throw new Error('Verify the rental receipt and deposit before pickup.');
    }
    const matched = standardItems(items);
    if (player.rentalPackage !== 'standard' || player.groupId || player.groupEntryId ||
        player.date !== armoryFieldDay() || items.length !== 3 || matched.length !== 3 ||
        matched.some((option,i) => option !== items[i] || option.cost == null || !String(option.cost).trim() ||
            !Number.isFinite(Number(option.cost)) || Number(option.cost)<0) || !items.every((_,i) => validGearTag(numbers[i]))) {
        throw new Error('Review the current rental package and all three equipment numbers.');
    }
    const {displayName:name, playerId, date, checkedInAt} = player;
    const reference = receipt.trim();
    const person = approveGearRequest({ref:playerId, name, date, rentals:[],
        requestedItems:items.map(({value}) => ({value,quantity:1}))});
    const form = {
        name, size:1, complete:false, createRequestId:uuid(), armoryVersion:1, playDate:date,
        transaction:reference, depositHoldVersion:1,
        depositHold:{reference,confirmedBy:uid,confirmedAt:Date.now()},
        [playerId.startsWith('guest:') ? 'walkOnCheckIn' : 'playerCheckIn']:{playerId,date,checkedInAt},
        participants:[person],
    };
    const reservations = items.map(option => ({value:String(option.value),itemIds:[uuid()]}));
    const preview = {...form,available:items.map(({value,label},i)=>({id:reservations[i].itemIds[0],value,label}))};
    const review = await readRentalProofs(firebase,uid,preview);
    const problem = pendingRentalMessage(preview,review);
    if (problem) throw new Error(problem);
    await recheck();
    if (signal.aborted || player.date !== armoryFieldDay()) throw new Error('The desk session changed. Refresh pickups.');
    const {key,saved,active,duplicate} = await saveRentalForm(firebase,form,reservations,player,review);
    if (duplicate) throw new Error('This player already has a rental. Open it to confirm their gear.');
    if (!active || !saved) throw new Error('The rental needs review. Refresh pickups before handing over equipment.');
    const current = {...saved,key:String(key)};
    const assigned = armoryPeople(current)[0];
    if (assigned?.rows.length !== items.length || assigned.rows.some((row,i)=>row.value!==items[i].value)) {
        throw new Error('The assigned package changed. Review the rental before handout.');
    }
    return {key:JSON.stringify([current.key,current.createRequestId,assigned.personKey]), form:current,
        name, person:assigned, admission:player, pending:player, pickedUp:false, checkInRequired:true};
}

const labels = ['Rental gun', 'Vest', 'Mask'];

export default function PackageHandoff({player, items, rentalForms, birthdayHolds, disabled, onConfirm, fallback}) {
    const [open,setOpen]=useState(false);
    const [numbers,setNumbers]=useState(['','','']);
    const [receipt,setReceipt]=useState('');
    const [hold,setHold]=useState(false);
    const [busy,setBusy]=useState(false);
    const lock=useRef(false);
    // The new live form replaces this row immediately on reservation.
    const mounted=useRef(false);
    useEffect(()=>{
        mounted.current=true;
        return ()=>{mounted.current=false;};
    },[]);
    const [error,setError]=useState('');
    const desk = {group:rentalForms,birthdayHolds};
    const unavailable = items.find(option => availableDeskUnits(desk,option,{date:player.date})<1);
    const name = player.displayName;
    const valid = validReceiptReference(receipt);
    const complete = hold && valid && numbers.every(validGearTag) && !unavailable && !disabled;
    async function submit(e) {
        e.preventDefault();
        if (!complete || lock.current) return;
        setError('');
        lock.current=true;
        try {
            items.forEach((item,i)=>checkNumber(desk,null,{value:item.value},numbers[i],item));
            if (!confirmInventoryChange('Hand the rental package to ' + name + '?', [
                'Gun #' + numbers[0].trim(), 'Vest #' + numbers[1].trim() + ' with 2 magazines and a loader',
                'Mask #' + numbers[2].trim(), 'Record this pickup and check out all three items.',
            ])) return;
            setBusy(true);
            await onConfirm({receipt,hold,items,numbers:numbers.map(number=>number.trim())});
        } catch (failure) {
            if (mounted.current) setError(failure.message || 'Could not complete pickup. Refresh the queue and check the rental.');
        } finally {
            lock.current=false;
            if (mounted.current) setBusy(false);
        }
    }
    if (!open) return <div className="armory-package-actions">
        <button type="button" className="btn btn-primary" disabled={disabled} onClick={()=>setOpen(true)}>
            Assign package
        </button>
        {fallback}
    </div>;
    return <form className="armory-quick" aria-label={'Rental package for '+name} onSubmit={submit}
        onKeyDown={event=>{
            if (event.key!=='Enter' || event.target.tagName!=='INPUT') return;
            event.preventDefault();
            const inputs=Array.from(event.currentTarget.querySelectorAll('input:not([disabled])'));
            const next=inputs[inputs.indexOf(event.target)+1] || event.currentTarget.querySelector('[type="submit"]');
            next?.focus();
        }}>
        <fieldset disabled={busy || disabled} className="armory-numbers">
            <legend>Assign gear to {name}</legend>
            {labels.map((label,i)=><label key={label}>{label} #
                <input className="form-control" autoComplete="off" placeholder="Item #" maxLength={80} required
                    value={numbers[i]} onChange={event=>{setNumbers(numbers.map((n,index)=>index===i?event.target.value:n));setError('');}}/>
            </label>)}
            <label>Receipt #
                <input className="form-control" value={receipt} maxLength={120} autoComplete="off" placeholder="Receipt only"
                    onChange={event=>{setReceipt(event.target.value);setHold(false);setError('');}} required />
            </label>
        </fieldset>
        {receipt && !valid && <p role="alert">Use a short receipt reference. Never enter card details.</p>}
        <label className="armory-hold-check"><input type="checkbox" disabled={busy || disabled || !valid} checked={hold}
            onChange={event=>setHold(event.target.checked)}/>I verified the deposit hold on the payment terminal.</label>
        {unavailable && <p role="alert">{unavailable.label} is unavailable. Check inventory or use the full form.</p>}
        {error && <p role="alert">{error}</p>}
        <div className="armory-package-actions">
            <button type="submit" className="btn btn-primary" disabled={busy || !complete}>
                {busy ? 'Saving pickup…' : 'Confirm handout to '+name}
            </button>
            <button type="button" className="btn btn-outline-primary" disabled={busy} onClick={()=>{
                setOpen(false); setReceipt('');setNumbers(['','','']);setHold(false);setError('');
            }}>Cancel</button>
            {!busy && fallback}
        </div>
    </form>;
}
