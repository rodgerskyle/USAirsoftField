import { confirmInventoryChange } from './utils/confirmInventoryChange';
import React, { Component } from 'react';
import { Form } from 'react-bootstrap/';
import { TextField } from '@mui/material';
import RentalCardEntry, { hostedRentalsEnabled } from './RentalCardEntry';
import { hasVerifiedCard, cardCleanupMessage } from './utils/rentalHold';
import { withFirebase } from '../../Firebase';
import { runRentalTransaction } from './utils/rentalTransaction';
import GroupRentalPicker from './GroupRentalPicker';
import StaffWaiverPicker from '../StaffWaiverPicker';
import { searchRentalWaivers } from './utils/rentalWaiverProof';
import RenterGearChoices from './RenterGearChoices';
import { packageContents, standardItems } from './StandardPackage';
import { approveGearRequest, activateVerifiedRental, validReceiptReference, readRentalProofs, rentalFieldDay, rentalDraftProblem, rentalPickupProgress, pendingRentalMessage } from './utils/rentalActivation';
import partialPickupMessage from './utils/partialPickupMessage';
import { availableRentalUnits, heldCount, rentalInventoryCount } from './utils/rentalGear';
import { readBirthdayGroupProof, verifyBirthdayGroup } from './utils/birthdayGroupVerification';
import { applyBirthdayRentalChange, availableDeskUnits, futureBirthdayHold } from './utils/birthdayHolds';
import { playerRentalMatch } from './utils/checkInRenter';
import { mergeRentalRoster, rentalGroupSource } from './utils/groupRentalRoster';
import './rentals.css';
import './RentalAssignment.css';
import { v4 as uuid } from 'uuid';

const INITIAL_STATE = {
    participants: [], rentalsError: null, createdIndex: '',
    rentalName: '', numParticipants: '',
    holdConfirmed: false,
    submitting: false, checkInGroup: null, excludedEntries: [], standardEntries: [],
    clearedInitialGroup: false, existingRental: null,
    receipt: '', manualName: '', source: 'waiver',
    custom: false, rentalQuantities: {}, oneEach: {},
};

class RentalReservationError extends Error {}

function rentalPrice(option) {
    if (option.cost == null || String(option.cost).trim() === '') return null;
    const price = Number(option.cost);
    return Number.isFinite(price) && price >= 0 ? price : null;
}

export function nextHostedSlot(groups) {
    // Match the guarded Firebase rules. Never reuse an occupied slot.
    for (let key = 0; key < 100; key++) if (groups[key] == null) return key;
    return null;
}

// Form keys are numeric on existing desks. Allocate a key and reserve the
// inventory together so competing creates retry against the updated stock.
export async function saveRentalForm(firebase, form, reservations, player, proofReview, groupProof) {
    const rentalRef = firebase.rentals();
    let existing;
    let key;
    let problem;
    let pendingMessage;
    const result = await runRentalTransaction(rentalRef, current => {
        if (current.closedGear?.[form.createRequestId]) {
            problem = 'This rental was already returned. Open a new rental to reserve gear again.';
            existing = null;
            return undefined;
        }
        const groups = current.group || {};
        existing = Object.entries(groups).find(([, row]) => row?.createRequestId === form.createRequestId ||
            (!row?.returned && ((form.checkInGroup && row?.checkInGroup?.id === form.checkInGroup.id) ||
                playerRentalMatch(row, player))));
        if (existing) {
            if (existing[1].createRequestId === form.createRequestId && existing[1].requestedUnits &&
                existing[1].requestedUnits !== form.requestedUnits) {
                problem = 'Your earlier rental was already saved with different equipment or renter assignments. Open that rental to change the equipment.';
                existing = null;
            }
            return undefined;
        }
        try {
            current = verifyBirthdayGroup(current, form.checkInGroup, groupProof);
        } catch (error) {
            problem = error.message;
            return undefined;
        }
        const options = { ...current?.options };
        const available = [];
        for (const { value, itemIds } of reservations) {
            const matching = Object.entries(options).filter(([, option]) => option?.value != null && String(option.value) === value);
            if (matching.length !== 1) {
                problem = 'A selected equipment option is no longer available. Review your equipment and try again.';
                return undefined;
            }
            const [index, option] = matching[0];
            const recorded = rentalInventoryCount(option.stock ?? 0);
            const stock = Math.max(recorded ?? 0, heldCount(groups, option));
            if (recorded === null || availableRentalUnits(option, stock) < itemIds.length) {
                problem = 'There is no longer enough ' + option.label + ' available. Adjust the quantity and try again.';
                return undefined;
            }
            options[index] = { ...option, stock: stock + itemIds.length };
            // Service holds describe the catalog, not an individual reservation.
            const unit = { ...option };
            delete unit.repairHolds;
            delete unit.trialHolds;
            available.push(...itemIds.map(id => ({ ...unit, id, number:'', checked:false })));
        }
        const indexes = Object.keys(groups).filter(id => /^(0|[1-9]\d*)$/.test(id)).map(Number);
        key = form.hostedCardVersion === 1 ? nextHostedSlot(groups) :
            indexes.reduce((largest, value) => Math.max(largest, value), -1) + 1;
        if (key === null) {
            problem = 'All 100 rental forms are in use. Ask a manager to close a fully settled rental.';
            return undefined;
        }
        if (!Number.isSafeInteger(key)) {
            problem = 'Unable to allocate a rental form number.';
            return undefined;
        }
        const draft = {...form,available};
        const saved = activateVerifiedRental(draft,proofReview);
        pendingMessage = saved.complete ? '' : pendingRentalMessage(draft,proofReview);
        try {
            return applyBirthdayRentalChange(current, { ...current, options, group: { ...current.group, [key]: saved } }, key);
        } catch (error) {
            problem = error.message;
            return undefined;
        }
    });
    const saved = result.committed && key !== undefined && result.snapshot.child('group/' + key).val();
    if (saved && saved.createRequestId === form.createRequestId) {
        return { key, saved, pendingMessage, active: rentalPickupProgress(saved).ready > 0, partialMessage: partialPickupMessage(saved) };
    }
    if (existing) return { key: existing[0], duplicate: existing[1].createRequestId !== form.createRequestId,
        active: rentalPickupProgress(existing[1]).ready > 0, partialMessage: partialPickupMessage(existing[1]) };
    throw new RentalReservationError(problem || 'The form could not be saved. Try again.');
}

class CreateRentalForm extends Component {
    constructor(props) {
        super(props);

        this.state = {
            ...INITIAL_STATE,
            ...(props.checkedInPlayer && {
                rentalName: props.checkedInPlayer.groupName || props.checkedInPlayer.displayName,
                numParticipants: 1,
                participants: [{
                    ref: props.checkedInPlayer.playerId, name: props.checkedInPlayer.displayName, date: props.checkedInPlayer.date, rentals: [],
                    ...(props.checkedInPlayer.groupId && { groupId: props.checkedInPlayer.groupId, groupEntryId: props.checkedInPlayer.groupEntryId }),
                }],
            }),
            source: props.initialGroupId ? 'group' : 'waiver',
            success: false,
            successMessage: ''
        };
    }

    importRoster = (group, entries) => {
        if (!this.props.canImportGroup || this.saving) return false;
        const existing = this.props.rentalForms?.find(row => !row.returned && row.checkInGroup?.id === group.id);
        if (existing) {
            this.setState({ existingRental: { key: existing.key, groupId: group.id }, rentalsError: 'This check-in group already has a rental form.' });
            return false;
        }
        const participants = mergeRentalRoster([], group, entries);
        if (!participants.length) return false;
        const bringing = new Set(entries.filter(entry => entry.rentalIntent === 'bringing').map(entry => entry.id));
        const excludedEntries = participants.filter(player => bringing.has(player.groupEntryId)).map(player => player.groupEntryId);
        this.setState({
            participants, excludedEntries, holdConfirmed: false, existingRental: null, checkInGroup: rentalGroupSource(group), rentalName: group.name,
            rentalRequests: Object.fromEntries(entries.map(entry => [entry.id, entry.rentalIntent])),
            gearNotes: Object.fromEntries(entries.map(entry => [entry.id, entry.requestedGear])),
            standardEntries: entries.filter(entry => entry.rentalPackage === 'standard').map(entry => entry.id),
            numParticipants: participants.length - excludedEntries.length, rentalsError: null,
        });
    };

    clearRoster = () => {
        this.setState({ ...INITIAL_STATE, clearedInitialGroup: true, source: 'group' });
    };

    includeParticipant = (entryId, include) => {
        this.setState(state => {
            const excludedEntries = include ? state.excludedEntries.filter(id => id !== entryId) : [...state.excludedEntries, entryId];
            const minimum = state.participants.length - excludedEntries.length;
            return { excludedEntries, holdConfirmed: false, numParticipants: Math.max(minimum, (Number(state.numParticipants) || 0) + (include ? 1 : -1)) };
        });
    };

    setParticipantName = (entryId, name) => {
        this.setState(state => ({ participants: state.participants.map(row => row.groupEntryId === entryId ? { ...row, name } : row) }));
    };

    searchWaivers = (name,signal) => searchRentalWaivers(this.props.firebase,this.props.uid,name,signal);

    addSignedRenter = match => {
        if (!this.props.canImportGroup || this.saving || !match?.ref || !match.name?.trim()) return;
        this.setState(state => {
            if (state.participants.some(person => person.ref === match.ref)) return {rentalsError:'This renter is already on the form.'};
            const participants = [...state.participants,{name:match.name.trim(),ref:match.ref,waiverRef:match.ref,waiverName:match.name.trim(),isDigital:true,rentals:[]}];
            return this.withRoster(state, participants);
        });
    };

    withRoster = (state, participants) => {
        const autoName = !state.rentalName || state.rentalName === state.participants[0]?.name;
        const unnamed = Math.max(0, Number(state.numParticipants) - state.participants.length);
        return {
            participants, holdConfirmed: false,
            rentalName: autoName ? participants[0]?.name || '' : state.rentalName,
            numParticipants: participants.length + Math.max(0, unnamed - Math.max(0, participants.length - state.participants.length)),
            rentalsError: null,
        };
    };

    addManual = () => {
        if (this.saving) return;
        const renterKey = uuid();
        this.setState(state => {
            const name = state.manualName.trim();
            return name ? { ...this.withRoster(state, [...state.participants, { name, renterKey, rentals: [] }]), manualName: '' } : null;
        });
    };

    renters = () => this.state.participants.filter(row => !this.state.excludedEntries.includes(row.groupEntryId));

    requestsPackage = person => this.props.checkedInPlayer
        ? this.props.checkedInPlayer.rentalPackage === 'standard'
        : this.state.standardEntries.includes(person.groupEntryId);

    // Follow the live inventory and included players until staff edit equipment.
    // A zero quantity is an explicit edit, even if every box was unchecked.
    untouchedGear = () => !Object.keys(this.state.rentalQuantities).length && !Object.keys(this.state.oneEach).length;

    // A checked option follows the roster until staff change the quantity. Do not
    // silently limit a party to the remaining stock if the roster grows.
    quantities = () => {
        const counts = { ...this.state.rentalQuantities };
        if (this.props.canImportGroup && this.untouchedGear() && !this.props.catalogPending) {
            const count = this.renters().filter(this.requestsPackage).length;
            if (count) {
                const items = standardItems(this.props.rentalOptions);
                if (items.length && items.every(item => rentalPrice(item) !== null && this.availableUnits(item) >= count)) {
                    for (const item of items) counts[item.value] = count;
                }
            }
        }
        for (const [value, each] of Object.entries(this.state.oneEach)) {
            if (each) counts[value] = this.renters().length || 1;
        }
        return counts;
    };

    requestOptions = () => {
        const counts = this.quantities();
        return Object.values(this.props.rentalOptions || {}).filter(option => option && counts[option.value] > 0)
            .map(option => ({ ...option, quantity: counts[option.value] }));
    };

    includedRenters = () => {
        const included = this.renters(), options = this.requestOptions();
        const solo = included.length === 1 && Number(this.state.numParticipants) === 1;
        const preset = this.untouchedGear();
        return included.map(person => ({
            ...person,
            requestedItems: options.map(({ value, quantity }) => ({
                value,
                quantity: preset ? Number(this.requestsPackage(person)) : solo ? quantity : this.state.oneEach[value] ? 1 :
                    (person.requestedItems || []).find(item => item.value === value)?.quantity || 0,
            })).filter(item => item.quantity),
        }));
    };

    setGearChoices = (index, requestedItems) => {
        // Convert auto assignments to explicit choices on the first edit.
        const assigned = this.includedRenters(), roster = this.renters();
        this.setState({
            participants: this.state.participants.map(person => {
                const i = roster.indexOf(person);
                return i < 0 ? person : i === index ? { ...person, requestedItems } : assigned[i];
            }),
            oneEach: {}, rentalQuantities: this.quantities(), custom: true, holdConfirmed: false,
        });
    };

    createForm = async event => {
        event.preventDefault();
        if (this.saving || this.props.catalogPending) return;
        const { rentalName, numParticipants, checkInGroup } = this.state;
        const staffUid = this.props.canImportGroup && this.props.uid;
        const transaction = staffUid ? this.state.receipt.trim() : '';
        const rentalQuantities = this.quantities();
        let participants = this.includedRenters()
            .map(row => ({ ...row, name: row.name.trim() }));
        if ((checkInGroup || this.props.checkedInPlayer) && (!participants.length || participants.some(row => !row.name))) {
            this.setState({ rentalsError: 'Select at least one renter and enter a name for each selected player.' });
            return;
        }
        const size = Number(numParticipants);
        if (!rentalName.trim() || !Number.isSafeInteger(size) || size < 1 || size < participants.length) {
            this.setState({ rentalsError: 'Enter a rental name and a participant count that includes everyone on this form.' });
            return;
        }
        const selected = Object.entries(rentalQuantities).filter(([, quantity]) => quantity > 0);
        if (!selected.length) return;
        const catalog = Object.values(this.props.rentalOptions || {}).filter(Boolean);
        const labels = new Map(catalog.map(option => [String(option.value), option.label || String(option.value)]));
        const issue = this.assignmentProblem();
        if (issue) { this.setState({ rentalsError: issue }); return; }
        const lines = selected.map(([value, amount]) => (labels.get(value) || value) + ' · reserve ' + amount + ' (0 → ' + amount + ' on this form)');
        for (const person of participants) {
            const requests = Object.values(person.requestedItems || {}).filter(item => item?.quantity > 0);
            if (requests.length) lines.push(person.name + ' · ' + requests.map(item =>
                item.quantity + ' × ' + (labels.get(String(item.value)) || item.value)).join(', '));
        }
        if (!confirmInventoryChange('Reserve rental equipment for ' + rentalName.trim() + '?', lines)) return;
        participants = participants.map(approveGearRequest);
        this.saving = true;
        this.createRequestId ??= uuid();
        this.setState({ submitting: true, rentalsError: null });
        // Keep IDs stable across transaction retries. Each physical item has
        // its own ID even when several rentals use the same equipment option.
        const reservations = selected.map(([value, amount]) => ({
            value, itemIds: Array.from({ length: amount }, () => uuid()),
        }));
        const hosted = hostedRentalsEnabled();
        const form = {
            name: rentalName.trim(), size,
            complete:false, createRequestId:this.createRequestId, armoryVersion:1, playDate:rentalFieldDay(),
            ...(hosted ? { hostedCardVersion: 1 } : { depositHoldVersion: 1 }),
            ...(transaction && { transaction }),
            ...(!hosted && transaction && this.state.holdConfirmed && {
                depositHold: { reference: transaction, confirmedBy: staffUid, confirmedAt: Date.now() },
            }),
            ...(participants.length && {participants}),
            ...(checkInGroup && { checkInGroup, participants }),
            ...(this.props.checkedInPlayer && {
                [this.props.checkedInPlayer.playerId.startsWith('guest:') ? 'walkOnCheckIn' : 'playerCheckIn']:
                    { playerId: this.props.checkedInPlayer.playerId, date: this.props.checkedInPlayer.date },
                ...(this.props.checkedInPlayer.groupId && { checkInGroup: {
                    id: this.props.checkedInPlayer.groupId, name: this.props.checkedInPlayer.groupName,
                    kind: this.props.checkedInPlayer.groupKind, date: this.props.checkedInPlayer.date,
                } }),
                participants,
            }),
        };
        try {
            if (this.props.checkedInPlayer) {
                const confirmed = await this.props.verifyCheckedInPlayer().catch(failure => {
                    throw new RentalReservationError(failure.message || 'Could not verify the player’s check-in. Please retry.');
                });
                if (confirmed.groupId !== this.props.checkedInPlayer.groupId || confirmed.groupEntryId !== this.props.checkedInPlayer.groupEntryId) {
                    throw new RentalReservationError('The player’s group changed. Reopen their check-in before creating the rental.');
                }
                if (this.props.checkedInPlayer.rentalPackage === 'standard' && confirmed.rentalPackage !== 'standard') {
                    throw new RentalReservationError('The package request changed. Reopen this player from rental pickup.');
                }
            }
            const deskOptions = catalog;
            const available = reservations.flatMap(({value,itemIds})=>{
                const option=deskOptions.find(row=>row.value != null && String(row.value)===value);
                return option ? itemIds.map(id=>({id,value:option.value,label:option.label})) : [];
            });
            const preview = {...form,available};
            let review = null;
            if (!rentalDraftProblem(preview)) {
                try { review=await readRentalProofs(this.props.firebase,this.props.uid,preview); }
                catch { /* Keep the paid reservation pending if waiver verification is offline. */ }
            }
            let groupProof;
            try {
                groupProof = await readBirthdayGroupProof(this.props.firebase, form.checkInGroup, this.props.birthdayHolds);
            } catch (error) {
                throw new RentalReservationError(error.message || 'Could not verify the party booking.');
            }
            const requestedUnits = JSON.stringify({
                equipment: [...selected].sort(([left], [right]) => left.localeCompare(right)),
                assignments: participants.filter(person => person.approvedGearRequest).map(person => [
                    person.groupEntryId || person.renterKey || person.ref || person.name, person.approvedGearRequest,
                ]),
            });
            const result = await saveRentalForm(this.props.firebase, { ...form, requestedUnits }, reservations, this.props.checkedInPlayer, review, groupProof);
            if (result.duplicate) {
                this.setState({
                    existingRental: { key: result.key, groupId: checkInGroup?.id || this.props.checkedInPlayer?.playerId },
                    submitting: false, rentalsError: 'An open rental already exists for this check-in.',
                });
                return;
            }
            this.setState({
                ...INITIAL_STATE, ready: result.active, savedName: rentalName.trim(),
                success: true, createdIndex: result.key, checkInGroup,
                savedGear: selected.map(([value, amount]) => amount + ' × ' + (labels.get(String(value)) || value)).join(' · '),
                partialMessage: result.partialMessage,
                successMessage: result.pendingMessage || 'Open the form to finish verification for armory pickup.',
            });
        } catch (error) {
            this.setState({ rentalsError: error instanceof RentalReservationError ? error.message :
                'Failed to save the rental form. Please try again.', submitting: false });
        } finally {
            this.saving = false;
        }
    };

    visit = () => {
        const { checkedInPlayer, availabilityTime } = this.props;
        return {
            groupId: checkedInPlayer?.groupId || this.state.checkInGroup?.id,
            date: checkedInPlayer?.date || this.state.checkInGroup?.date,
            now: availabilityTime,
        };
    };

    availableUnits = option => availableDeskUnits({ group: this.props.rentalForms, birthdayHolds: this.props.birthdayHolds }, option, this.visit());

    choose = (option, quantity, each = false) => {
        const { value } = option;
        const assigned = this.includedRenters(), roster = this.renters(), quantities = this.quantities();
        this.setState(state => ({
            holdConfirmed: false,
            rentalQuantities: { ...quantities, [value]: quantity },
            oneEach: { ...state.oneEach, [value]: each },
            participants: state.participants.map(person => {
                const i = roster.indexOf(person);
                const items = i < 0 ? person.requestedItems || [] : assigned[i].requestedItems;
                return { ...person, requestedItems: quantity && !each ? items : items.filter(row => row.value !== value) };
            }),
        }));
    };

    assignmentProblem = () => {
        const players = this.includedRenters();
        if (this.state.receipt.trim() && !validReceiptReference(this.state.receipt.trim()))
            return 'Check the receipt reference or clear it to save for later. Never enter card details.';
        if (this.state.manualName.trim() && !this.state.checkInGroup) return 'Add the name you typed or clear it.';
        if (!players.length && this.state.checkInGroup) return 'Select at least one renter from the group.';
        if (players.some(person => !person.name.trim())) return 'Enter a name for each selected player.';
        const size = Number(this.state.numParticipants);
        if (!this.state.rentalName.trim() || !Number.isSafeInteger(size) || size < Math.max(1, players.length))
            return players.length ? 'Edit the rental name or group size to include all selected players.' : 'Add a renter or enter a rental name and group size.';
        for (const option of this.requestOptions()) {
            if (!this.createRequestId && this.availableUnits(option) < option.quantity)
                return 'Not enough ' + option.label + ' available. Reduce the quantity.';
            const assigned = players.flatMap(p => p.requestedItems).filter(item => item.value === option.value)
                .reduce((sum, item) => sum + item.quantity, 0);
            if (assigned > option.quantity) return 'Reduce the assignments for ' + option.label + ' or add more.';
        }
        return '';
    };

    renderPlayers() {
        const { checkedInPlayer, canImportGroup, uid, initialGroupId } = this.props;
        const { participants, source, checkInGroup, submitting, rentalRequests, excludedEntries } = this.state;
        if (checkedInPlayer) return <section aria-label="Checked-in player">
            <label>Participant name
                <input className="form-control" autoComplete="off" maxLength={120} value={participants[0]?.name || ''}
                    onChange={event => this.setState({ participants: [{ ...participants[0], name: event.target.value }] })} />
            </label>
            {checkedInPlayer.groupName && <p>{checkedInPlayer.groupName}</p>}
            {checkedInPlayer.requestedGear && <p>Requested gear · {checkedInPlayer.requestedGear}</p>}
        </section>;
        if (canImportGroup && checkInGroup) return <section aria-label="Imported check-in group">
            <strong>{checkInGroup.name} · {checkInGroup.date}</strong>
            {participants.some(p => rentalRequests[p.groupEntryId] === 'requested') &&
                <button className="btn btn-outline-primary" type="button" onClick={() => {
                    const excludedEntries = participants.filter(p => rentalRequests[p.groupEntryId] !== 'requested').map(p => p.groupEntryId);
                    this.setState({ excludedEntries, holdConfirmed: false, numParticipants: participants.length - excludedEntries.length });
                }}>Select players who requested rentals</button>}
            {participants.map((p, i) => {
                const selected = !excludedEntries.includes(p.groupEntryId);
                const intent = rentalRequests[p.groupEntryId];
                return <div className="ra-person" key={p.groupEntryId}>
                    <label><input type="checkbox" checked={selected} aria-label={'Include renter ' + (i + 1)}
                        onChange={e => this.includeParticipant(p.groupEntryId, e.target.checked)} /></label>
                    <div>
                        <input className="form-control" aria-label={'Renter ' + (i + 1) + ' name'} value={p.name}
                            disabled={!selected} maxLength={120} autoComplete="off"
                            onChange={e => this.setParticipantName(p.groupEntryId, e.target.value)} />
                        {this.requestsPackage(p) ? <small>Standard package requested</small> :
                            intent === 'requested' && <small>Rental requested</small>}
                        {intent === 'bringing' && <small>Bringing own gear</small>}
                        {this.state.gearNotes[p.groupEntryId] && <small>{this.state.gearNotes[p.groupEntryId]}</small>}
                    </div>
                </div>;
            })}
            <button type="button" className="btn btn-outline-secondary" onClick={this.clearRoster}>Clear draft &amp; choose another group</button>
        </section>;

        const sources = [['waiver', 'Find player'], ['group', 'Party or group'], ['name', 'Type a name']];
        return <section aria-label="Rental participants">
            {canImportGroup && <div className="ra-sources" role="group" aria-label="Choose renters">
                {sources.filter(([key]) => key !== 'group' || !participants.length).map(([key, label]) =>
                    <button type="button" key={key} aria-pressed={source === key}
                        disabled={key !== 'name' && Boolean(this.state.manualName.trim())}
                        onClick={() => this.setState({ source: key, existingRental: null, rentalsError: null })}>{label}</button>)}
            </div>}
            {canImportGroup && source === 'group' && <GroupRentalPicker pickGroupDirectly pickupOnly={this.props.pickupOnly}
                firebase={this.props.firebase} uid={uid} initialGroupId={this.state.clearedInitialGroup ? null : initialGroupId}
                existingEntries={participants} disabled={submitting} onAdd={this.importRoster} onPrefill={this.importRoster} />}
            {canImportGroup && source === 'waiver' &&
                <StaffWaiverPicker key={participants.length} searchWaivers={this.searchWaivers} disabled={submitting} onChoose={this.addSignedRenter} />}
            {(!canImportGroup || source === 'name') && <>
                <label>Renter name
                    <input className="form-control" autoComplete="off" maxLength={120} value={this.state.manualName}
                        onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); this.addManual(); } }}
                        onChange={e => this.setState({ manualName: e.target.value })} />
                </label>
                <button type="button" className="btn btn-outline-primary" disabled={!this.state.manualName.trim()} onClick={this.addManual}>Add renter</button>
                <a href="/waiver" target="_blank" rel="noreferrer">Open the field waiver</a>
            </>}
            {participants.map((p, i) =>
                <div className="ra-person" key={p.ref || p.renterKey}>
                    <strong>{p.name}</strong>
                    <button type="button" className="btn btn-outline-secondary" aria-label={'Remove ' + p.name}
                        onClick={() => this.setState(state => this.withRoster(state, state.participants.filter((_, index) => i !== index)))}>
                        Remove
                    </button>
                </div>)}
        </section>;
    }

    renderGear() {
        const { catalogPending, canImportGroup, rentalOptions, birthdayHolds, availabilityIncomplete } = this.props;
        const options = Object.values(rentalOptions || {}).filter(Boolean);
        const visit = this.visit();
        const future = futureBirthdayHold({ birthdayHolds }, visit.groupId, visit.date, visit.now);
        const counts = this.quantities(), count = this.renters().length;
        const requests = this.requestOptions();
        const equal = requests.every(option => this.state.oneEach[option.value]);
        const packaged = canImportGroup && this.renters().some(this.requestsPackage);
        return <>
            {packaged && <p><strong>Standard package requested</strong> · {packageContents}.</p>}
            {packaged && !catalogPending && this.untouchedGear() && !requests.length &&
                <p role="status">The full package is unavailable. Review the inventory and choose gear manually.</p>}
            {future && <p role="status">This party has gear reserved. Create its rental form on {visit.date}.</p>}
            {!options.length && !catalogPending && <>
                <p role="status">No rental equipment is listed.</p>
                {this.props.onOpenInventory && <button className="btn btn-outline-primary" type="button"
                    onClick={this.props.onOpenInventory}>Open rental inventory</button>}
            </>}
            {count > 1 && <p>Select an item for one per renter. Adjust quantities for different requests.</p>}
            {options.map(option => {
                const remaining = this.availableUnits(option), price = rentalPrice(option);
                const n = counts[option.value] || 0;
                const locked = catalogPending || !remaining || price === null;
                let availability = remaining ? remaining + ' available' : 'Out of stock';
                if (future) availability = 'Pickup opens on the party date';
                else if (catalogPending) availability = 'Checking availability…';
                else if ((!canImportGroup || availabilityIncomplete) && remaining) availability = 'Availability confirmed at checkout';
                if (rentalInventoryCount(option.max) === null) availability = 'Inventory maximum needed';
                else if (rentalInventoryCount(option.stock ?? 0) === null) availability = 'Inventory recount needed';
                return <div className="ra-gear" data-selected={Boolean(n)} key={option.value}>
                    <label>
                        <input type="checkbox" checked={Boolean(n)} disabled={!n && locked}
                            onChange={() => this.choose(option, n ? 0 : Math.min(remaining, count || 1), !n && remaining >= count)} />
                        <span>
                            <strong>{option.label}</strong>
                            <small>{price === null ? 'Price unavailable' : '$' + price.toFixed(2)} · <span>{availability}</span></small>
                        </span>
                    </label>
                    {n > 0 && <div className="ra-count">
                        <button type="button" aria-label={'Remove one ' + option.label}
                            onClick={() => this.choose(option, n - 1)}>−</button>
                        <strong>{n}</strong>
                        <button type="button" aria-label={'Add one ' + option.label} disabled={locked || n >= remaining}
                            onClick={() => this.choose(option, n + 1)}>+</button>
                    </div>}
                </div>;
            })}
            {count > 0 && Number(this.state.numParticipants) > 1 && requests.length > 0 && (
                !equal || this.state.custom ?
                    <>
                        <RenterGearChoices people={this.includedRenters()} options={requests} onChange={this.setGearChoices} disabled={this.state.submitting} />
                        {requests.every(o => this.availableUnits(o) >= count) &&
                            <button type="button" className="btn btn-outline-secondary" onClick={() => this.setState({
                                oneEach: Object.fromEntries(requests.map(o => [o.value,true])), custom:false, holdConfirmed:false,
                            })}>Reset to one each</button>}
                    </> :
                    <div className="ra-person">
                        <strong>1 each · {count} {count === 1 ? 'renter' : 'renters'}</strong>
                        <button type="button" className="btn btn-outline-secondary" onClick={() => this.setState({ custom:true })}>Change by player</button>
                    </div>
            )}
        </>;
    }

    render() {
        const { submitting, success, createdIndex, savedName, existingRental, rentalName, numParticipants, rentalsError } = this.state;
        const { canImportGroup, checkedInPlayer, onOpenExisting, onOpenPickup, returnToCheckIn } = this.props;
        const selected = this.requestOptions(), count = this.renters().length;
        const total = selected.reduce((sum, o) => sum + (rentalPrice(o) ?? 0) * o.quantity, 0);
        const hosted = hostedRentalsEnabled();
        const staff = Boolean(canImportGroup && this.props.uid);
        if (success) {
            // A numeric key can be reused after a return. Never attach a provider
            // session to a row until both the live key and reservation ID match.
            const live = staff && this.props.rentalForms?.find(row =>
                row && !row.returned && (!hosted || row.hostedCardVersion === 1) &&
                String(row.key) === String(createdIndex) && row.createRequestId === this.createRequestId);
            const cleanup = live && cardCleanupMessage(live);
            const verified = Boolean(live && !cleanup && hasVerifiedCard(live));
            const ready = live ? rentalPickupProgress(live).ready > 0 && (!hosted || verified) : !hosted && this.state.ready;
            const partial = ready && (live ? partialPickupMessage(live) : this.state.partialMessage);
            const enterCard = hosted && live && !cleanup && validReceiptReference(live.transaction) && !verified;
            let message = ready ? partial || 'Enter the gear numbers when you hand them out.' : this.state.successMessage;
            if (hosted && staff) {
                if (!live) message = 'Checking the saved rental. If it does not appear, find it in Rentals before continuing.';
                else if (cleanup) message = cleanup;
                else if (verified && !ready) message = rentalDraftProblem(live) || 'Card verified. Check renter waivers if pickup stays pending.';
                else if (enterCard) message = 'Gear reserved. Verify the card to continue.';
                else if (!verified) message = 'Open the saved rental to enter a receipt and add a card.';
            }
            const sourceId = this.state.checkInGroup?.id || checkedInPlayer?.playerId;
            const pickup = ready && onOpenPickup;
            const showActions = canImportGroup && !cleanup && (!hosted || live);
            const checkIn = showActions && staff && returnToCheckIn && (
                <a className={ready ? 'btn btn-primary' : 'btn btn-outline-secondary'}
                    href={returnToCheckIn}>Go to Player Check-In</a>
            );
            return <div className="ra-shell">
                {enterCard && <div className="ra-grid">
                    <section className="ra-card"><h2><span>1</span> Who’s renting?</h2><strong>{savedName}</strong></section>
                    <section className="ra-card"><h2><span>2</span> Choose gear</h2>{this.state.savedGear}</section>
                </div>}
                <section className={'ra-card ra-success' + (enterCard ? ' ra-card-payment' : '')} aria-live="polite">
                {enterCard && <h2><span>3</span> Confirm rental</h2>}
                {!enterCard && <h2>{cleanup ? 'Gear returned' : partial ? 'Pickup open for verified renters' : ready ? 'Ready for pickup' : 'Saved · pickup pending'}</h2>}
                {!enterCard && <strong>{savedName}</strong>}
                <p>{canImportGroup ? message : 'See a staff member to finish pickup.'}</p>
                {enterCard && <RentalCardEntry firebase={this.props.firebase} form={live} />}
                {ready && checkIn}
                {showActions && (pickup || onOpenExisting) &&
                    <button type="button" className={enterCard || (ready && checkIn) ? 'btn btn-outline-secondary' : 'btn btn-primary'} onClick={() => {
                    if (pickup) onOpenPickup(createdIndex, this.createRequestId);
                    else if (sourceId) onOpenExisting(createdIndex, sourceId);
                    else onOpenExisting(createdIndex, undefined, this.createRequestId);
                }}>{pickup ? 'Open pickup' : ready || enterCard ? 'Open rental' : 'Finish rental'}</button>}
                {!ready && checkIn}
                {!checkedInPlayer && <button type="button" className="btn btn-outline-secondary" onClick={() => {
                    this.createRequestId = null;
                    this.setState({ ...INITIAL_STATE, clearedInitialGroup: true, success: false });
                }}>Start another rental</button>}
            </section></div>;
        }
        const duplicate = staff && existingRental && this.props.rentalForms?.find(row => String(row?.key) === String(existingRental.key));
        const duplicateCleanup = duplicate && cardCleanupMessage(duplicate);
        const problem = this.assignmentProblem();
        const reference = this.state.receipt.trim();
        const validReceipt = Boolean(reference && validReceiptReference(reference));
        return <div className="ra-shell">
            <div className="ra-grid">
                <fieldset className="ra-card" disabled={submitting}>
                    <h2><span>1</span> Who’s renting? {count > 0 && <small>{count} selected</small>}</h2>
                    {this.renderPlayers()}
                    {duplicateCleanup && <p>{duplicateCleanup} Close this rental in Returns.</p>}
                    {canImportGroup && !duplicateCleanup && onOpenExisting && existingRental && <button type="button" className="btn btn-primary"
                        onClick={() => onOpenExisting(existingRental.key, existingRental.groupId)}>Open existing rental form</button>}
                    <details className="ra-extra">
                        <summary>{count ? 'Edit rental name or group size' : 'Reserve before adding names'}</summary>
                        <label>Rental Name
                            <input className="form-control" value={rentalName} maxLength={120}
                                onChange={e => this.setState({ rentalName: e.target.value })} />
                        </label>
                        <label>Number of Participants
                            <input className="form-control" type="number" inputMode="numeric" min={count || 1} step="1" value={numParticipants}
                                onChange={e => this.setState({ numParticipants: e.target.value })} />
                        </label>
                    </details>
                </fieldset>
                <fieldset disabled={submitting} className="ra-card">
                    <h2><span>2</span> Choose gear</h2>
                    {this.renderGear()}
                </fieldset>
            </div>
            <Form onSubmit={this.createForm} className="ra-card card-rental-form">
                <h2><span>3</span> Confirm rental</h2>
                {staff && selected.length > 0 && <fieldset disabled={submitting} className="ra-payment">
                    <TextField label="Receipt / transaction number" value={this.state.receipt} autoComplete="off"
                        error={Boolean(reference && !validReceipt)} helperText={hosted ? "Enter a receipt to add a card after saving." : "Use the terminal reference only. Never enter card details."}
                        onChange={e => this.setState({ receipt:e.target.value, holdConfirmed:false })} inputProps={{maxLength:120}} />
                    {!hosted && <label className="ra-hold">
                        <input type="checkbox" disabled={!validReceipt} checked={this.state.holdConfirmed}
                            onChange={e => this.setState({holdConfirmed:e.target.checked})}/>
                        I verified the deposit hold on the payment terminal.
                    </label>}
                </fieldset>}
                <div className="ra-save">
                    <div>
                        <strong>{rentalName ? rentalName + ' · ' : ''}{count} {count === 1 ? 'renter' : 'renters'}</strong>
                        <p aria-live="polite">{!selected.length ? 'Choose gear above to continue.' : problem ||
                            (!staff ? 'See staff after saving to finish pickup.' :
                              hosted ? 'Save now. A receipt and verified card are required before pickup.' :
                              !this.state.holdConfirmed ? 'You can save now. Confirm the deposit hold before pickup.' :
                              count !== Number(numParticipants) ? 'Add a name for each renter to prepare this reservation for pickup.' :
                              'Checked-in renters with assigned gear and a verified waiver can pick up while others are still pending.')}</p>
                    </div>
                    <button type="submit" className="btn btn-primary" disabled={submitting || this.props.catalogPending || total === 0 || Boolean(problem)}>
                        {submitting ? 'Saving…' : 'Create Rental ($' + total.toFixed(2) + ')'}
                    </button>
                </div>
                {rentalsError && <p role="alert" className="ra-error">{rentalsError}</p>}
            </Form>
        </div>;
    }
}

export default withFirebase(CreateRentalForm);
