import React, { useCallback, useEffect, useRef, useState } from 'react';
import { assignLatePartyRental, latePartyGearOptions } from './utils/latePartyRental';
import { confirmInventoryChange } from './utils/confirmInventoryChange';
import StaffWaiverPicker from '../StaffWaiverPicker';
import { requestStaffFieldTool } from '../../constants/fieldStaffApi';
import { searchRentalWaivers } from './utils/rentalWaiverProof';
import { isCheckInRenter } from './utils/checkInRenter';
import { isCardCleanupStarted } from './utils/rentalHold';
import { rentalRows } from './utils/openRental';
import { packageContents, standardItems } from './StandardPackage';
import './RentalAssignment.css';

export default function LatePartyGear({firebase, uid, form, player, rentalForms, rentalOptions, birthdayHolds,
    disabled, onVerifyAdmission, onAssigned, onCancel}) {
    const [edits, setEdits] = useState(null);
    const [saving, setSaving] = useState(false);
    const [error, setError] = useState('');
    const busy = useRef(false);
    const mounted = useRef(false);
    useEffect(() => {
        mounted.current = true;
        return () => { mounted.current = false; };
    }, []);
    const party = form.checkInGroup?.name || form.name;
    const options = latePartyGearOptions({group: rentalForms, options: rentalOptions, birthdayHolds}, form, player);
    const packaged = player.rentalPackage === 'standard';
    const items = packaged && !disabled ? standardItems(options) : [];
    const choices = edits ?? (items.every(item => item.quantity >= 1)
        ? items.map(item => ({ ...item, quantity: 1 })) : []);
    const unavailable = choices.some(choice =>
        choice.quantity > (options.find(option => option.value === choice.value)?.quantity || 0));
    const canSave = choices.length > 0 && !unavailable && !saving && !disabled;

    function choose(option, quantity) {
        setError('');
        const others = choices.filter(choice => choice.value !== option.value);
        setEdits(quantity ? [...others, {value: option.value, label: option.label, quantity}] : others);
    }

    async function assign(event) {
        event.preventDefault();
        if (!canSave || busy.current) return;
        if (!confirmInventoryChange('Assign gear to ' + player.displayName + ' on ' + party + '?',
            choices.map(({label, quantity}) => quantity + ' × ' + label))) return;
        busy.current = true;
        setSaving(true);
        setError('');
        try {
            const verified = await onVerifyAdmission();
            if (!mounted.current) return;
            if (packaged && verified.rentalPackage !== 'standard') {
                throw new Error('The package request changed. Reopen this player from rental pickup.');
            }
            await assignLatePartyRental({
                firebase, uid, form, player: verified, birthdayHolds,
                selections: choices.map(({value, quantity}) => ({value, quantity})),
            });
            onAssigned();
        } catch (failure) {
            if (mounted.current) setError(failure.message || 'Could not assign this gear. Try again.');
        } finally {
            busy.current = false;
            if (mounted.current) setSaving(false);
        }
    }

    return <form className="ra-card" aria-label={'Assign party gear to ' + player.displayName} onSubmit={assign}>
        <h4>Gear for {player.displayName}</h4>
        <p>{party}</p>
        {packaged && <p>Standard package requested · {packageContents}.</p>}
        {player.requestedGear && <p>Requested gear · {player.requestedGear}</p>}
        {packaged && !disabled && !edits && !choices.length &&
            <p role="status">The full package is unavailable. Review the inventory and choose gear manually.</p>}
        <fieldset disabled={saving || disabled}>
            {options.map(option => {
                const count = choices.find(choice => choice.value === option.value)?.quantity || 0;
                return <div key={option.value} className="ra-gear" data-selected={count > 0}>
                    <label>
                        <input type="checkbox" checked={count > 0} disabled={!count && !option.quantity}
                            aria-label={option.label} onChange={() => choose(option, count ? 0 : 1)}/>
                        <span><strong>{option.label}</strong><small>{option.quantity} available</small></span>
                    </label>
                    {count > 0 && <div className="ra-count">
                        <button type="button" aria-label={'Remove one ' + option.label}
                            onClick={() => choose(option, count - 1)}>−</button>
                        <strong>{count}</strong>
                        <button type="button" aria-label={'Add one ' + option.label} disabled={count >= option.quantity}
                            onClick={() => choose(option, count + 1)}>+</button>
                    </div>}
                </div>;
            })}
        </fieldset>
        {!disabled && !options.some(option => option.quantity > 0) && <p role="status">No gear is available for this arrival.</p>}
        {unavailable && <p role="alert">Availability changed. <button type="button" disabled={saving}
            onClick={() => setEdits([])}>Clear choices</button> to select the available gear.</p>}
        {error && <p role="alert">{error}</p>}
        <div className="rental-pickup__actions">
            <button className="btn btn-primary" type="submit" disabled={!canSave}>{saving ? 'Assigning gear…' : 'Assign to ' + player.displayName}</button>
            <button className="btn btn-outline-primary" type="button" disabled={saving} onClick={onCancel}>Cancel</button>
        </div>
    </form>;
}


export function LatePartyGearEditor({checkedInPlayer, verifyCheckedInPlayer, onOpenPickup, ...props}) {
    const {form, firebase, uid, disabled} = props;
    const [open, setOpen] = useState(false);
    const [waiver, setWaiver] = useState(null);
    const [notice, setNotice] = useState('');
    const search = useCallback((name, signal) => searchRentalWaivers(firebase, uid, name, signal), [firebase, uid]);
    const manual = !form.checkInGroup && !form.playerCheckIn && !form.walkOnCheckIn && !checkedInPlayer;
    const linked = checkedInPlayer?.groupEntryId && checkedInPlayer.groupId === form.checkInGroup?.id &&
        checkedInPlayer.date === form.checkInGroup?.date;
    const player = linked ? checkedInPlayer : waiver;
    if (!uid || !form.complete || form.returned || isCardCleanupStarted(form) || (!manual && !linked)) return null;

    async function verify() {
        if (manual) return waiver;
        const current = await verifyCheckedInPlayer();
        const matches = row => row?.playerId === player.playerId && row.date === player.date &&
            row.groupId === player.groupId && row.groupEntryId === player.groupEntryId;
        if (!matches(current)) throw new Error('The player’s party changed. Reopen their check-in.');
        const query = new URLSearchParams({pickup: 'today', group: player.groupId});
        const desk = await requestStaffFieldTool(firebase, uid, '/api/rental-groups?' + query);
        const admitted = [...(desk.players || []), ...(desk.admitted || [])].find(matches);
        if (!admitted || desk.date !== player.date ||
            (current.checkedInAt && current.checkedInAt !== admitted.checkedInAt) ||
            (player.checkedInAt && player.checkedInAt !== admitted.checkedInAt) ||
            desk.issued?.some(row => row.playerId === admitted.playerId && row.date === admitted.date &&
                row.checkedInAt === admitted.checkedInAt)) {
            throw new Error('This check-in changed. Review the player at pickup.');
        }
        return admitted;
    }

    function close() {
        setOpen(false);
        setWaiver(null);
    }

    const alreadyAssigned = linked && rentalRows(form.participants).some(person =>
        isCheckInRenter(person, checkedInPlayer) && (person.armoryIssuedAt || rentalRows(person.rentals).length));
    return <section aria-label="Late arrival">
        {notice && <p role="status">{notice}</p>}
        {open && player && !alreadyAssigned ? <LatePartyGear {...props} player={player} onVerifyAdmission={verify}
            onCancel={close} onAssigned={() => {
                close();
                setNotice('Gear assigned to ' + player.displayName + '. Enter the item numbers at pickup.');
                onOpenPickup?.(form.key, form.createRequestId);
            }}/> : open && manual ? <div className="ra-card">
                <h4>Find the late arrival’s waiver</h4>
                <StaffWaiverPicker focus searchWaivers={search} disabled={disabled} onChoose={match => {
                    if (match?.ref && match.name?.trim()) setWaiver({waiverRef: match.ref, displayName: match.name.trim(), isDigital: true});
                }}/>
                <button type="button" className="btn btn-outline-primary" onClick={close}>Cancel</button>
            </div> : !alreadyAssigned && <button type="button" className="btn btn-outline-primary" disabled={disabled}
                onClick={() => {setNotice(''); setOpen(true);}}>Assign late arrival</button>}
    </section>;
}
