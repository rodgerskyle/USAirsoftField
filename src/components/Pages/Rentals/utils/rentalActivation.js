import { isCardCleanupStarted, needsHoldReview, paymentReviewMessage, usesHostedCard, hasConfirmedHold, previouslyVerifiedRental, validReceiptReference } from './rentalHold';
import { allocateRequestedGear } from './rentalGear';
import { changeOpenRental, rentalIdentity, rentalRows } from './openRental';
import { verifyRentalWaivers } from './rentalWaiverProof';

export { hasConfirmedHold, previouslyVerifiedRental, validReceiptReference };

export function rentalFieldDay(now = new Date()) {
    return new Intl.DateTimeFormat('en-CA', {timeZone:'America/Los_Angeles', year:'numeric', month:'2-digit', day:'2-digit'}).format(now);
}

export function rentalPlayDate(form) {
    return form.checkInGroup?.date || form.walkOnCheckIn?.date || form.playerCheckIn?.date || form.playDate || rentalFieldDay();
}

export function participantKey(person) {
    return JSON.stringify([person.renterKey || '',person.groupId || '',person.groupEntryId || '',person.ref || '',
        Boolean(person.isDigital),Boolean(person.isMember),person.waiverRef || '',person.name?.trim() || '']);
}

export function currentRentalProof(proof,now=Date.now()) {
    return proof?.status==='signed' && typeof proof.ref==='string' && !!proof.ref.trim() &&
        Number.isSafeInteger(proof.signedAt) && proof.signedAt>0 && proof.signedAt<=now &&
        Number.isSafeInteger(proof.expiresAt) && proof.expiresAt>now;
}

function hasAssignedGear(person) {
    return rentalRows(person.rentals).length > 0;
}

function hasGearSelection(person) {
    return hasAssignedGear(person) || rentalRows(person.requestedItems).length > 0;
}

// A cancellation is retained on the form. It is neither a new intake nor
// a ready handout. Explicitly assigning fresh equipment makes it active again.
function releasedOnly(form,person) {
    return Boolean(form.complete && rentalRows(person.waitingReleases).length && !hasGearSelection(person));
}

export function intakeEntries(form, now = Date.now()) {
    return Object.entries(form?.participants || {}).filter(([, person]) => person && !releasedOnly(form,person) && (!form.complete || (
        form.armoryVersion === 1 && !person.armoryIssuedAt &&
        (!currentRentalProof(person.waiverProof, now) || !hasAssignedGear(person))
    )));
}

export function needsRentalIntake(form, now = Date.now()) {
    return Boolean(form && !form.returned && !isCardCleanupStarted(form) &&
        (!form.complete || needsHoldReview(form) || intakeEntries(form, now).length));
}

export function rentalPickupProgress(form, now = Date.now()) {
    const total = rentalRows(form?.participants).filter(person=>!releasedOnly(form,person)).length;
    const pending = form?.complete && !needsHoldReview(form) ? intakeEntries(form, now).length : total;
    return { ready: total - pending, pending };
}

function allocationPeople(entries) {
    return Object.fromEntries(entries.filter(([, person]) => hasGearSelection(person)));
}

function requestSignature(person) {
    return rentalRows(person.requestedItems)
        .map(item => JSON.stringify([item.value, item.quantity]))
        .sort()
        .join('\n');
}

export function approveGearRequest(person) {
    if (!rentalRows(person.requestedItems).length) {
        if (!person.approvedGearRequest) return person;
        const cleared = { ...person };
        delete cleared.approvedGearRequest;
        return cleared;
    }
    return { ...person, approvedGearRequest: requestSignature(person) };
}

// Older forms may have requests but no record that staff reviewed an allocation.
// Waiver refreshes can proceed if all requested equipment is already assigned.
export function needsGearApproval(person) {
    const requested = rentalRows(person.requestedItems);
    if (!requested.length || person.approvedGearRequest === requestSignature(person)) return false;
    const assigned = new Map();
    for (const unit of rentalRows(person.rentals)) {
        assigned.set(unit.value, (assigned.get(unit.value) || 0) + 1);
    }
    return requested.some(item => item.quantity > (assigned.get(item.value) || 0));
}

export function rentalDraftProblem(form, now = Date.now()) {
    if (!form || form.returned || isCardCleanupStarted(form)) return 'This rental is closed.';
    if (!form.name?.trim()) return 'Enter a rental name.';
    const people = rentalRows(form.participants);
    const size = Number(form.size);
    if (!Number.isInteger(size) || size < 1 || people.length !== size || people.some(p=>!p.name?.trim())) {
        return 'Add a named renter for each participant on the form.';
    }
    if (!String(form.transaction || '').trim()) return 'Enter the payment receipt or transaction number.';
    if (!previouslyVerifiedRental(form)) {
        if (!validReceiptReference(form.transaction)) return 'Use a short receipt reference. Never enter card details.';
        if (needsHoldReview(form)) return paymentReviewMessage(form);
    }
    const entries = intakeEntries(form, now);
    if (!entries.length) return '';
    const participants = allocationPeople(entries);
    if (!Object.keys(participants).length) return 'Choose requested gear for ' + entries[0][1].name + '.';
    try { allocateRequestedGear({...form, participants}); }
    catch (failure) { return failure.message || 'Review each renter’s equipment choices.'; }
    if (entries.some(([, person]) => needsGearApproval(person))) {
        return 'Review the equipment for each renter and save rental details to confirm the assignments.';
    }
    return '';
}

function reviewIdentities(form, entries) {
    const roster = Object.entries(form.participants || {}).filter(([, person]) => person)
        .map(([key, person]) => [key, participantKey(person), person.date || '']);
    return JSON.stringify([rentalPlayDate(form), form.checkInGroup?.id || '', roster, entries.map(([key]) => key)]);
}

export async function readRentalProofs(firebase, uid, form) {
    const entries = intakeEntries(form);
    if (!entries.length || !uid) return null;
    const participants = entries.map(([, person]) => person);
    const proofs = await verifyRentalWaivers(firebase, uid, participants, { groupId:form.checkInGroup?.id, playDate:rentalPlayDate(form) });
    return { identities:reviewIdentities(form, entries), proofs };
}

function reviewWaivers(form, entries, review, now) {
    const ready = new Map();
    if (review?.identities !== reviewIdentities(form, entries) || !Array.isArray(review.proofs) ||
        review.proofs.length !== entries.length) return {ready, problem:'Renter waivers could not be verified.'};

    const candidates = new Set(entries.map(([key]) => key));
    const claimed = new Set(Object.entries(form.participants || {})
        .filter(([key, person]) => !candidates.has(key) && person?.waiverProof?.ref)
        .map(([, person]) => person.waiverProof.ref));
    const duplicates = new Set();
    for (const proof of review.proofs) {
        if (!currentRentalProof(proof, now)) continue;
        if (claimed.has(proof.ref)) duplicates.add(proof.ref);
        claimed.add(proof.ref);
    }
    const date = rentalPlayDate(form);
    const futureVisit = date > rentalFieldDay(new Date(now));
    let problem = '';
    entries.forEach(([key, person], index) => {
        const proof = review.proofs[index];
        if (!currentRentalProof(proof, now)) {
            problem ||= proof?.status === 'unavailable' ? 'Waiver verification unavailable for ' + person.name + '. Try again.' :
                'Current signed waiver needed for ' + person.name + '.';
        } else if (futureVisit && rentalFieldDay(new Date(proof.expiresAt)) <= date) {
            problem ||= 'The waiver for ' + person.name + ' expires before the end of the scheduled visit.';
        } else if (duplicates.has(proof.ref)) {
            problem ||= 'Each renter needs their own signed waiver. Review the match for ' + person.name + '.';
        } else if (!hasGearSelection(person)) {
            problem ||= 'Choose requested gear for ' + person.name + '.';
        } else {
            ready.set(key, proof);
        }
    });
    return {ready, problem};
}

export function pendingRentalMessage(form, review, now = Date.now()) {
    return rentalDraftProblem(form, now) || reviewWaivers(form, intakeEntries(form, now), review, now).problem;
}

// Stage each named renter's approved gear so a later arrival keeps their reservation.
// Only a freshly verified renter may proceed to handoff.
export function activateVerifiedRental(form, review, now = Date.now()) {
    if (!needsRentalIntake(form, now) || rentalDraftProblem(form, now)) return form;
    const entries = intakeEntries(form, now);
    const {ready} = reviewWaivers(form, entries, review, now);
    if (!ready.size) return form;
    const allocated = allocateRequestedGear({...form, participants:allocationPeople(entries)});
    const participants = Array.isArray(form.participants) ? form.participants.slice() : {...form.participants};
    for (const [key, person] of entries) {
        const staged = allocated.participants[key] || person;
        const proof = ready.get(key);
        if (proof) {
            const {ref, signedAt, expiresAt} = proof;
            participants[key] = {...staged, waiverProof:{status:'signed', ref, signedAt, expiresAt, verifiedAt:now}};
        } else {
            participants[key] = {...staged};
            // An old proof on a draft must never clear a guest whose verification just failed.
            if (participants[key].waiverProof?.expiresAt > now) delete participants[key].waiverProof;
        }
    }
    return {...form,...(!usesHostedCard(form) && hasConfirmedHold(form) && {depositHoldVersion:1}),available:allocated.available,participants,complete:true,armoryVersion:1,activatedAt:form.activatedAt || now};
}

export async function activateReadyRental(firebase, uid, source, {upgrade=false}={}) {
    if (!uid || !firebase?.rentalGroup) return 'Sign in to the rental desk to verify waivers.';
    if (upgrade && !canUpgradeRental(source)) return 'This active form has changed. Review its issued items.';
    const form = upgrade ? {...source,complete:false} : source;
    if (!needsRentalIntake(form)) return '';
    const problem = rentalDraftProblem(form);
    if (problem) return problem;
    const review = await readRentalProofs(firebase,uid,form);
    const preview = activateVerifiedRental(form,review);
    if (preview===form) return pendingRentalMessage(form, review) || 'The rental changed. Review the latest form.';
    const result = await changeOpenRental(firebase.rentalGroup(form.key),current=>{
        if (upgrade && current.armoryVersion!==1 && !canUpgradeRental(current)) return undefined;
        const latest=upgrade && current.armoryVersion!==1 ? {...current,complete:false} : current;
        if (!needsRentalIntake(latest)) return current;
        const next = activateVerifiedRental(latest,review);
        return next!==latest ? next : undefined;
    },rentalIdentity(form));
    if (!result.complete) return 'The rental changed. Review the latest form.';
    if (!intakeEntries(result).length) return '';
    return pendingRentalMessage(form, review) || 'Review the remaining renters before their pickup.';
}

export function canUpgradeRental(form) {
    return Boolean(form?.complete && !form.returned && !isCardCleanupStarted(form) && form.armoryVersion!==1 &&
        !rentalRows(form.participants).some(p=>p.armoryIssuedAt || rentalRows(p.rentals).some(item=>item.issuedAt || item.number || item.checked)));
}

export function gearOptions(form) {
    const options=new Map();
    for (const item of [...rentalRows(form.available),...intakeEntries(form).flatMap(([,person])=>rentalRows(person.rentals))]) {
        if (!item.value) continue;
        const option=options.get(item.value) || {value:item.value,label:item.label || item.value,quantity:0};
        option.quantity+=Math.max(1,Number(item.quantity)||1);
        options.set(item.value,option);
    }
    return [...options.values()];
}
