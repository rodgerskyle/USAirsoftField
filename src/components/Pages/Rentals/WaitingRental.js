import { v4 as uuid } from 'uuid';
import { requestStaffFieldTool } from '../../constants/fieldStaffApi';
import { isCheckInRenter, playerRentalMatch } from './utils/checkInRenter';
import { confirmInventoryChange } from './utils/confirmInventoryChange';
import { rentalRows } from './utils/openRental';
import { releaseWaitingGear, waitingGear } from './utils/releaseWaitingGear';

export const sameVisit = (a,b) => Boolean(a && b && a.date === b.date && a.playerId === b.playerId && a.checkedInAt === b.checkedInAt);
export const sameRequest = (a,b) => sameVisit(a,b) &&
    ['groupId','groupEntryId','rentalPackage','requestedGear','displayName'].every(key => (a[key] ?? null) === (b[key] ?? null));

const visitChanged = 'This pickup changed. Refresh Waiting and review the player before removing anything.';

// An incomplete form may have reserved this person's items in its shared stock
// before the player has a pickup card. Never infer which person by name.
export function waitingTarget(forms, pending, card) {
    if (card && (card.stage !== 'waiting' || card.archived || card.pickedUp || card.conflict || card.syncRequired)) return null;
    const name = card?.name || pending?.displayName;
    const admission = card?.admission || pending;
    const matches = admission ? forms.filter(form => playerRentalMatch(form,admission)) : [];
    if (matches.length > 1 || (card && matches.length && !matches.includes(card.form))) return null;
    const form = card?.form || matches[0];
    if (!form) return pending ? {name,pending,admission,units:[]} : null;
    const visit = form.playerCheckIn || form.walkOnCheckIn;
    if (visit?.checkedInAt && admission && !sameVisit(visit,admission)) return null;
    const people = Object.entries(form.participants || {}).filter(([key,person]) => person &&
        (card ? key === card.person.personKey : isCheckInRenter(person,pending)));
    if (people.length !== 1) return null;
    const [personKey,person] = people[0];
    const hasGear = rentalRows(person.rentals).length || rentalRows(person.requestedItems).length;
    if (!hasGear && !card && pending && !person.armoryIssuedAt && !person.armoryIssueId) {
        return {name,pending,admission,units:[],retained:true};
    }
    const units = waitingGear(form,personKey);
    return units.length ? {name,pending,admission,form,personKey,units} : null;
}

export function confirmWaitingRemoval({name, admission, units, form, retained}) {
    const labels = units.map(item => (item.label || item.value || 'Equipment') +
        (String(item.number ?? '').trim() ? ' #' + String(item.number).trim() : ''));
    return confirmInventoryChange('Remove ' + name + ' from Waiting?', [
        ...(admission?.groupName ? [admission.groupName] : []),
        ...(labels.length ? ['Release unissued gear back to inventory', ...labels.map(label => '• ' + label)] :
            ['Cancel this rental request.']),
        ...(form || retained ? ['Keep the rental form and payment records. No refund or deposit change.'] : []),
        ...(admission ? ['The player stays checked in on the same team.'] : []),
    ]);
}

export async function removeWaitingRental(target, {firebase, uid, readDesk, signal, currentForms}) {
    const {admission, pending, form, personKey} = target;
    if (admission) {
        const fresh = await readDesk(signal);
        const latest = fresh.players.find(row => sameVisit(admission,row));
        if (fresh.date !== admission.date || fresh.issued.some(row => sameVisit(row,admission)) ||
            (pending ? !sameRequest(pending,latest) : latest || !fresh.admitted.some(row => sameVisit(row,admission)))) {
            throw new Error(visitChanged);
        }
        if (!form && waitingTarget(currentForms(),pending)?.units.length !== 0) throw new Error(visitChanged);
    }
    if (signal.aborted) return;
    // Commit inventory first. A failure leaves the request in place. A retry
    // after an interrupted second step clears only the remaining desk request.
    if (form) await releaseWaitingGear(firebase,form,personKey,uuid(),uid);
    if (!pending || signal.aborted) return;
    const {date, playerId, checkedInAt, groupEntryId = null, rentalPackage = null, requestedGear = null} = pending;
    try {
        const result = await requestStaffFieldTool(firebase,uid,'/api/rental-pickups',{method:'POST',signal,
            body:{action:'removeWaiting',date,playerId,checkedInAt,groupEntryId,rentalPackage,requestedGear}});
        if (!sameVisit(result,pending) || result.needsGear !== false) throw new Error('Refresh to confirm the request was removed.');
    } catch (failure) {
        if (form) throw new Error('Gear was released and the form was kept. Refresh Waiting and remove the request if it is still there.');
        throw failure;
    }
}
