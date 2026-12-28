import { runRentalTransaction } from './rentalTransaction';
import { v4 as uuid } from 'uuid';
import { readBirthdayGroupProof, verifyBirthdayGroup } from './birthdayGroupVerification';
import { applyBirthdayRentalChange, availableDeskUnits } from './birthdayHolds';
import { isCheckInRenter, playerRentalMatch } from './checkInRenter';
import { appendRentalRow, matchesRental, rentalIdentity, rentalRows } from './openRental';
import { approveGearRequest, currentRentalProof, rentalFieldDay } from './rentalActivation';
import { heldCount, rentalInventoryCount, reservationQuantity, tag } from './rentalGear';
import { isCardCleanupStarted, needsHoldReview, paymentReviewMessage } from './rentalHold';
import { verifyRentalWaivers } from './rentalWaiverProof';

const copy = rows => Array.isArray(rows) ? rows.slice() : { ...rows };
const sameType = (a, b) => String(a) === String(b);
const usable = unit => unit && !unit.checked && !unit.stockReleased && !unit.issuedAt && !tag(unit.number);
const manualSelection = player => player?.isDigital === true && Boolean(player.waiverRef) && !player.groupId;
const hasWaiver = (person, ref) => Boolean(ref && person && (
    person.waiverProof?.ref === ref || person.waiverRef === ref || (person.isDigital && person.ref === ref)
));
const matchesPlayer = (person, player) => manualSelection(player) ? hasWaiver(person, player.waiverRef) : isCheckInRenter(person, player);

// A positive balance can be used by the late renter. A negative balance leaves
// enough free stock for the other participants' outstanding requests.
function partyBalance(form, player, option) {
    const unassigned = rentalRows(form.available).reduce((count, unit) => count +
        (sameType(unit.value, option.value) && usable(unit) ? reservationQuantity(form, unit, option) : 0), 0);
    const promised = rentalRows(form.participants).reduce((count, person) => {
        if (matchesPlayer(person, player) || person.armoryIssuedAt) return count;
        const requests = rentalRows(person.requestedItems).filter(item => sameType(item.value, option.value));
        const requested = requests.reduce((sum, item) => sum + Number(item.quantity), 0);
        const assigned = rentalRows(person.rentals).filter(unit => sameType(unit.value, option.value)).length;
        return count + Math.max(0, requested - assigned);
    }, 0);
    return unassigned - promised;
}

export function latePartyGearOptions(desk, form, player) {
    return rentalRows(desk.options).map(option => ({
        value: option.value, label: option.label || String(option.value),
        quantity: Math.max(0, partyBalance(form, player, option) + availableDeskUnits(desk, option, {
            groupId: form.checkInGroup?.id, date: form.checkInGroup?.date || form.playDate,
        })),
    }));
}

// Reuse the original paid form only for its own released, re-requested
// admission. Never attach a walk-on to a different form by display name.
export function releasedPlayerForm(forms, player) {
    if (!player?.playerId || player.groupId || player.groupEntryId || !player.checkedInAt) return null;
    const matches = forms.filter(form => !form.returned && playerRentalMatch(form,player));
    const form = matches[0];
    if (matches.length !== 1 || !form.complete || form.armoryVersion !== 1 || form.checkInGroup) return null;
    const link = form.playerCheckIn || form.walkOnCheckIn;
    if (!link || link.playerId !== player.playerId || link.date !== player.date ||
        (link.checkedInAt && link.checkedInAt !== player.checkedInAt)) return null;
    const people = rentalRows(form.participants).filter(person=>isCheckInRenter(person,player));
    const person = people[0];
    return people.length === 1 && !person.armoryIssuedAt && !person.armoryIssueId &&
        !rentalRows(person.rentals).length && !rentalRows(person.requestedItems).length &&
        rentalRows(person.waitingReleases).length ? form : null;
}

function validateVisit(form, player) {
    if (!form?.complete || form.returned || isCardCleanupStarted(form)) throw new Error('This party rental is no longer open for pickup.');
    if (needsHoldReview(form)) throw new Error(paymentReviewMessage(form));
    if (!player?.displayName?.trim()) throw new Error('Select a renter before assigning equipment.');
    if (manualSelection(player)) {
        if (form.checkInGroup || form.walkOnCheckIn || form.playerCheckIn || (form.playDate && form.playDate !== rentalFieldDay())) {
            throw new Error('Select an open party rental for today. Use player check-in for linked parties.');
        }
        return;
    }
    if (releasedPlayerForm([form],player) && player.date === rentalFieldDay() && Number.isFinite(Date.parse(player.checkedInAt))) return;
    if (!player.playerId || !player.groupEntryId || !player.groupId ||
        form.checkInGroup?.id !== player.groupId || form.checkInGroup.date !== player.date ||
        player.date !== rentalFieldDay() || !Number.isFinite(Date.parse(player.checkedInAt))) {
        throw new Error('Refresh the player’s party check-in before assigning equipment.');
    }
}

function currentPlayer(form, player) {
    const matches = Object.entries(form.participants || {}).filter(([, person]) => matchesPlayer(person, player));
    const [key, person] = matches[0] || [];
    if (!person && manualSelection(player)) {
        const normalize = name => String(name || '').normalize('NFKC').trim().toLowerCase().replace(/\s+/g, ' ');
        const typed = rentalRows(form.participants).find(row => !row.groupEntryId && !row.isMember && !row.isDigital &&
            !row.waiverRef && !row.waiverProof?.ref && !row.armoryIssuedAt &&
            (!row.ref || normalize(row.ref) === normalize(row.name)) && normalize(row.name) === normalize(player.displayName));
        if (typed) {
            throw new Error('This name is already on the rental. Open “Match a signed waiver for ' + typed.name.trim() +
                '” on the existing renter, choose their waiver, and save rental details before assigning gear.');
        }
    }
    if (matches.length > 1 || (person?.groupEntryId && (person.groupEntryId !== player.groupEntryId || person.groupId !== player.groupId))) {
        throw new Error('This player matches conflicting rental entries. Review the party roster.');
    }
    if (person?.armoryIssuedAt || rentalRows(person?.rentals).length) {
        throw new Error('This player already has gear assigned. Open their pickup to continue.');
    }
    return [key, person];
}

function takeReserved(available, form, option, quantity, rentals) {
    for (const [key, unit] of Object.entries(available)) {
        if (!quantity) break;
        if (!usable(unit) || !sameType(unit.value, option.value)) continue;
        const count = reservationQuantity(form, unit, option);
        const take = Math.min(count, quantity);
        if (take === count) delete available[key];
        else available[key] = { ...unit, amount: count - take };
        for (let i = 0; i < take; i++) {
            const id = count === 1 && unit.id && unit.id !== option.id ? unit.id : uuid();
            rentals.push({ ...unit, id, value: option.value, amount: 1, number: '', checked: false });
        }
        quantity -= take;
    }
}

function assignEquipment(desk, form, player, selections) {
    const options = copy(desk.options);
    const available = copy(form.available || []);
    const rentals = [];
    for (const { value, quantity } of selections) {
        const matches = Object.entries(options).filter(([, option]) => option && sameType(option.value, value));
        if (matches.length !== 1) throw new Error('The equipment catalog changed. Review the selected items.');
        const [key, option] = matches[0];
        const balance = partyBalance(form, player, option);
        const fromParty = Math.min(quantity, Math.max(0, balance));
        const extra = quantity - fromParty;
        const free = availableDeskUnits(desk, option, { groupId: form.checkInGroup?.id, date: form.checkInGroup?.date || form.playDate });
        if (!Number.isSafeInteger(extra) || quantity > free + balance) throw new Error('Not enough ' + (option.label || value) + ' available for this player.');
        takeReserved(available, form, option, fromParty, rentals);
        if (extra) {
            const used = Math.max(rentalInventoryCount(option.stock ?? 0), heldCount(desk.group, option));
            options[key] = { ...option, stock: used + extra };
            for (let i = 0; i < extra; i++) {
                rentals.push({ value: option.value, label: option.label || String(value), id: uuid(), number: '', checked: false });
            }
        }
    }
    return { available: Array.isArray(available) ? available.filter(Boolean) : available, rentals, options };
}

const requests = person => JSON.stringify(rentalRows(person?.requestedItems).map(row => [row.value, row.quantity]));

export async function assignLatePartyRental({ firebase, uid, form, player, selections, birthdayHolds }) {
    validateVisit(form, player);
    if (!uid || firebase.auth?.currentUser?.uid !== uid) throw new Error('Sign in to the rental desk to assign equipment.');
    if (!Array.isArray(selections) || !selections.length ||
        selections.some(item => item?.value == null || !Number.isSafeInteger(item.quantity) || item.quantity < 1) ||
        new Set(selections.map(item => String(item.value))).size !== selections.length) {
        throw new Error('Choose equipment and a whole quantity for this player.');
    }
    const [, reviewed] = currentPlayer(form, player);
    const manual = manualSelection(player);
    const linkedParty = !manual && Boolean(player.groupId);
    const guest = manual ? { isDigital: true, ref: player.waiverRef, waiverRef: player.waiverRef,
        waiverName: player.displayName.trim(), name: player.displayName.trim() } :
        { ...(linkedParty && {groupId:player.groupId,groupEntryId:player.groupEntryId}), date: player.date, name: player.displayName.trim(), ref: player.playerId };
    const [[proof], groupProof] = await Promise.all([
        verifyRentalWaivers(firebase, uid, [guest], { groupId: player.groupId, playDate: player.date }),
        readBirthdayGroupProof(firebase, form.checkInGroup, birthdayHolds),
    ]);
    if (!currentRentalProof(proof) || (manual && proof.ref !== player.waiverRef)) throw new Error('Verify a current signed waiver for ' + guest.name + ' before assigning gear.');
    const result = await runRentalTransaction(firebase.rentals(), desk => {
        if (firebase.auth?.currentUser?.uid !== uid) throw new Error('Sign in to the rental desk to assign equipment.');
        const current = desk.group?.[form.key];
        if (!matchesRental(current, rentalIdentity(form)) || (!form.createRequestId && current.transaction !== form.transaction)) {
            throw new Error('The party rental changed or closed. Reopen the rental desk.');
        }
        validateVisit(current, player);
        const duplicate = Object.entries(desk.group).some(([key, other]) => key !== String(form.key) && other && !other.returned &&
            ((!manual && ((linkedParty && other.checkInGroup?.id === player.groupId) || playerRentalMatch(other, player))) ||
                rentalRows(other.participants).some(row => hasWaiver(row, proof.ref))));
        if (duplicate) throw new Error('Another open rental already covers this player or party. Review their rental before assigning gear.');
        const [key, person] = currentPlayer(current, player);
        if ((reviewed && !person) || requests(reviewed) !== requests(person) ||
            JSON.stringify(reviewed?.waitingReleases) !== JSON.stringify(person?.waitingReleases)) throw new Error('The player’s gear request changed. Review the current rental.');
        if (!currentRentalProof(proof) || Object.entries(current.participants || {}).some(([otherKey, other]) =>
            otherKey !== key && hasWaiver(other, proof.ref))) throw new Error('Review the signed waiver for this player. Each renter needs their own waiver.');

        desk = verifyBirthdayGroup(desk, current.checkInGroup, groupProof, current.birthdayHoldId, current.birthdayHoldInstance);
        const { options, available, rentals } = assignEquipment(desk, current, player, selections);
        const requestedItems = selections.map(({ value, quantity }) => ({
            value: rentals.find(unit => sameType(unit.value, value)).value, quantity,
        }));
        const updated = approveGearRequest({ ...(person || guest),
            ...(linkedParty && { groupId: player.groupId, groupEntryId: player.groupEntryId, date: player.date }),
            requestedItems, rentals, waiverProof: { ...proof, verifiedAt: Date.now() } });
        const participants = copy(current.participants || []);
        if (key !== undefined) participants[key] = updated;
        else appendRentalRow(participants, updated);
        const group = copy(desk.group);
        group[form.key] = { ...current, available, participants, size: Math.max(Number(current.size) || 0, rentalRows(participants).length) };
        return applyBirthdayRentalChange(desk, { ...desk, group, options }, form.key);
    });
    if (!result.committed || !result.snapshot.exists()) throw new Error('The party rental changed or closed. Refresh before trying again.');
}
