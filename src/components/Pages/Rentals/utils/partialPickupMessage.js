import { rentalRows } from './openRental';
import { intakeEntries, rentalPickupProgress } from './rentalActivation';

export default function partialPickupMessage(form) {
    if (!form?.complete || form.armoryVersion !== 1) return '';
    const { ready, pending } = rentalPickupProgress(form);
    if (!ready || !pending) return '';

    const waitingForWaiver = [], waitingForGear = [];
    for (const [, person] of intakeEntries(form)) {
        const names = rentalRows(person.rentals).length ? waitingForWaiver : waitingForGear;
        names.push(person.name);
    }
    function stillNeeds(names, requirement) {
        return names.join(', ') + (names.length === 1 ? ' still needs ' : ' still need ') + requirement;
    }
    const lines = ['Continue pickup for checked-in renters with verified waivers.'];
    if (waitingForWaiver.length) lines.push(stillNeeds(waitingForWaiver, 'a verified waiver. Their gear stays reserved on this rental.'));
    if (waitingForGear.length) lines.push(stillNeeds(waitingForGear, 'a gear assignment on this rental.'));
    return lines.join(' ');
}
