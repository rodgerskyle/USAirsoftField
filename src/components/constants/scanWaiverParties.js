import { fieldDate } from '../utils/waiverArchive';
import { selectWaiverRental } from '../Pages/Rentals/utils/waiverRentalParticipant';
import { normalizeRentalGroups } from './CameraModule.utils';
import { requestStaffFieldTool } from './fieldStaffApi';
import { normalizePartyBooking, partyBookingReference, partyTypeLabel } from './partyBookingKey';

export const scanDay = () => fieldDate().toISODate();

export function scanFileStem(name) {
  // Preserve the flat filename format that the paper archive and rentals share.
  const date = fieldDate().toFormat('M-d-yyyy:H:m:s:S');
  return name + '(' + date + ')';
}

export function scanRentals(forms) {
  const { groups, groupsObject, groupIndex } = normalizeRentalGroups(forms);
  return groups.flatMap(label => {
    const key = groupIndex[label];
    const form = groupsObject[key];
    const rental = selectWaiverRental(groupsObject, key);
    if (!rental) return [];
    const date = form.checkInGroup?.date;
    return [{
      id: 'rental:' + key, label: label + ' · Open rental', rental,
      metadata: {
        usawPartyLabel: form.name, usawRentalKey: key,
        ...(rental.identity.requestId && { usawRentalRequest: rental.identity.requestId }),
        ...(rental.identity.groupId && { usawGroupId: rental.identity.groupId }),
        ...(date && { usawPartyDate: date }),
      },
    }];
  });
}

export async function scanBookings(rows, today = scanDay()) {
  const upcoming = Object.values(rows || {}).filter(row => {
    if (row?.cancelled || row?.canceled || ['cancelled', 'canceled'].includes(row?.status)) return false;
    const booking = normalizePartyBooking(row);
    return booking && fieldDate(Date.parse(booking.start)).toISODate() >= today;
  });
  // Use the calendar's versioned identity. Its numeric keys can move after a cancellation.
  const bookings = await Promise.all(upcoming.map(partyBookingReference));
  const options = new Map();
  for (const booking of bookings.sort((a, b) => a.start.localeCompare(b.start))) {
    const start = fieldDate(Date.parse(booking.start));
    const type = booking.partyType ? partyTypeLabel(booking.partyType) : 'Party';
    const when = start.toISODate() === today ? 'Today' : start.toFormat('MMM d, yyyy');
    const label = [booking.title, type, when + ' ' + start.toFormat('h:mm a'), booking.size && booking.size + ' guests'].filter(Boolean).join(' · ');
    options.set(booking.key, {
      id: 'booking:' + booking.key, label,
      metadata: { usawPartyLabel: booking.title, usawPartyDate: start.toISODate(), usawBookingId: booking.bookingId, usawPartyKey: booking.key },
    });
  }
  return distinguishNames([...options.values()]);
}

function distinguishNames(options) {
  const counts = new Map();
  for (const { label } of options) counts.set(label, (counts.get(label) || 0) + 1);
  return options.map(option => counts.get(option.label) === 1 ? option :
    { ...option, label: option.label + ' · #' + option.id.slice(-8) });
}

export async function scanCheckInGroups(firebase, signal, date = scanDay()) {
  const groups = new Map();
  const uid = firebase.auth.currentUser?.uid;
  for (let page = 1; !signal.aborted; page++) {
    const query = new URLSearchParams({ date, page: String(page) });
    const data = await requestStaffFieldTool(firebase, uid, '/api/rental-groups?' + query, { signal });
    if (data.date !== date || !Array.isArray(data.groups) || !Number.isSafeInteger(data.totalPages) || data.page !== page) {
      throw new Error('Check-in groups changed. Refresh the party list.');
    }
    for (const group of data.groups) {
      if (!group.id || !group.name || group.date !== date) continue;
      groups.set(group.id, {
        id: 'group:' + group.id, label: group.name + ' · Today’s check-in group',
        metadata: { usawPartyLabel: group.name, usawPartyDate: date, usawGroupId: group.id },
      });
    }
    if (page >= data.totalPages) break;
  }
  return distinguishNames([...groups.values()]);
}
