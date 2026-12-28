import { partyTypeLabel } from '../constants/partyBookingKey';
import { groupRentalLink } from '../constants/groupRentalLink';
import React, { useContext, useEffect, useRef, useState } from 'react';
import FirebaseContext from '../Firebase/context';
import { synchronizeBirthdayGroup } from './Rentals/utils/birthdayGroupVerification';
import { isGroupCode } from '../constants/groupCode';
import { groupExperienceLabels } from '../constants/groupExperience';
import { recommendGroupPlacement, placementReasonLabels, projectedTeamCounts } from '../constants/game-day-balance';
import { groupPlacementIsCurrent } from '../constants/group-placement-state';
import { PartyReadinessSummary, PartyEntryReadiness } from './PartyReadiness';
import ObjectivePlayerTag from './ObjectivePlayerTag';
import WaiverStatus from './WaiverStatus';
import { groupWristbandPreferenceLabel } from './skirmesh-wristbands';
import PartyArrivalQueue from './PartyArrivalQueue';
import { websiteInvitationLink } from '../constants/groupInvitationLinks';
import qrcode from '../../vendor/qrcode-generator.mjs';
import StaffWaiverPicker from './StaffWaiverPicker';
import GroupPartySchedule, { bookingTime } from './GroupPartySchedule';
import './GroupCheckIn.css';

const endpoint = '/api/check-in-groups';
const assignmentPath = '/api/game-day-check-in';
function WaiverQr({ token, name }) {
  const link = websiteInvitationLink('guest', token);
  const [open, setOpen] = useState(false);
  if (!link) return null;
  let image;
  if (open) {
    const qr = qrcode(0, 'M');
    qr.addData(link, 'Byte'); qr.make(); image = qr.createDataURL(4, 16);
  }
  return <details className="party-guest-qr" onToggle={event => setOpen(event.currentTarget.open)}>
    <summary>Show waiver QR for {name}</summary>
    {open && <div><img src={image} alt={'Scan to open the waiver for ' + name} />
      <p><a href={link} rel="noreferrer" target="_blank">Open guest checklist</a></p></div>}
  </details>;
}

const teamLabels = { camo: 'Camo', solid: 'Solid' };
function arrivalState(position, expected) {
  if (!position) return {kind: 'pending', label: 'Checking arrival'};
  if (position.otherGroup) return { kind: 'other', label: 'On another group today' };
  if (position.side) return { kind: position.side, label: 'Checked in · ' + teamLabels[position.side] };
  if (!position.arrivedAt) return { kind: 'expected', label: expected };
  return position.waiverStatus === 'signed'
    ? { kind: 'ready', label: 'Waiver received · Finish check-in' }
    : { kind: 'waiting', label: 'Here · Waiting for waiver' };
}

const fieldToday = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Los_Angeles', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());

function incomingGroupId() {
  const id = new URLSearchParams(window.location.search).get('group');
  return /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(id || '') ? id : null;
}

function calendarHint() {
  if (window.location.hash !== '#arriving-group') return null;
  const params = new URLSearchParams(window.location.search);
  const date = params.get('partyDate') || '';
  const key = params.get('booking') || '';
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !/^[0-9a-f]{64}$/.test(key)) return null;
  const day = new Date(date + 'T00:00:00Z');
  return Number.isFinite(day.getTime()) && day.toISOString().startsWith(date) ? { date, key } : null;
}

export default function StaffGroupLookup({ request, onSelect, onAssigned, onBoardRead, disabled, board, rosterVersion, checkInRevision, onWorking, wristbandAction }) {
  const firebase = useContext(FirebaseContext);
  const [hint] = useState(calendarHint);
  const [incoming] = useState(incomingGroupId);
  const [data, setData] = useState(null);
  const [search, setSearch] = useState(null);
  const [assignments, setAssignments] = useState(null);
  const [parties, setParties] = useState(null);
  const [chosenKey, setChosenKey] = useState('');
  const [confirmUnlink, setConfirmUnlink] = useState(false);
  const [here, setHere] = useState([]);
  const [refreshQueue, setRefreshQueue] = useState(0);
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const operation = useRef(null);
  const returningGuest = useRef(null);
  useEffect(() => {
    if (!busy && returningGuest.current) {
      document.getElementById('party-present-' + returningGuest.current)?.focus();
      returningGuest.current = null;
    }
  }, [busy]);
  useEffect(() => () => operation.current?.abort(), []);

  function clearChoices() {
    setParties(null);
    setChosenKey('');
    setConfirmUnlink(false);
  }

  async function run(work) {
    if (disabled || operation.current) return;
    const controller = new AbortController();
    operation.current = controller;
    setBusy(true);
    onWorking?.(true);
    setNotice('');
    try { await work(controller.signal); }
    catch (error) {
      if (!controller.signal.aborted) {
        clearChoices();
        if ([401, 403, 404].includes(error.status)) { setData(null); setSearch(null); setAssignments(null); }
        setNotice(error.message || 'The group could not be updated. Try again.');
      }
    } finally {
      if (!controller.signal.aborted) { setBusy(false); onWorking?.(false); }
      operation.current = null;
    }
  }

  async function loadAssignments(target, signal) {
    const result = await request(assignmentPath, { method: 'POST', signal,
      body: { action: 'groupAssignments', groupId: target.id, date: target.date } });
    if (signal.aborted) return;
    setAssignments({ ...result.groupAssignments, rosterVersion: result.rosterVersion, revision: checkInRevision });
    onBoardRead?.(result);
  }

  async function openGroup(result, signal) {
    if (signal.aborted) return;
    setData(result); setAssignments(null); clearChoices(); setHere([]);
    if (hint && result.group.date === hint.date) await loadBookings(result.group, signal);
    else if (hint) setNotice('This group is on a different date from the selected Party Calendar booking. Check the group before linking.');
    if (!signal.aborted && result.group.date === result.today) await loadAssignments(result.group, signal);
  }

  async function openById(id, signal) {
    const result = await request(endpoint + '?staff=1&id=' + encodeURIComponent(id) + '&arrival=1', { signal });
    await openGroup(result, signal);
  }

  useEffect(() => {
    if (incoming) void run(signal => openById(incoming, signal));
    // The URL selects the initial group once per desk visit.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [incoming]);

  function find(query, page = 1, todayOnly = false) {
    void run(async signal => {
      setData(null); setAssignments(null); setSearch(null); clearChoices();
      // A shared code identifies a single group, even from another booking date.
      if (page === 1 && isGroupCode(query)) {
        let exact;
        try { exact = await request(endpoint + '?staff=1&code=' + encodeURIComponent(query) + '&arrival=1', { signal }); }
        catch (error) { if (error.status !== 404) throw error; }
        if (signal.aborted) return;
        if (exact?.group) { await openGroup(exact, signal); return; }
      }
      const params = new URLSearchParams({ [hint || todayOnly ? 'date' : 'from']: hint?.date || fieldToday(), q: query, page: String(page) });
      const result = await request('/api/staff-groups?' + params, { signal });
      if (signal.aborted) return;
      if (!result.groups.length) { setNotice('No matching groups. Check the name or code and try again.'); return; }
      if (result.totalPages > 1 || result.groups.length > 1) setSearch({ ...result, query, todayOnly });
      else await openById(result.groups[0].id, signal);
    });
  }

  function lookup(event) {
    event.preventDefault();
    const value = new FormData(event.currentTarget).get('group').trim();
    if (value) find(value);
  }

  const group = data?.group;
  const locked = disabled || busy;
  const current = group && group.date === data.today;
  const positions = new Map(assignments?.entries?.map(position => [position.entryId, position]));
  const fresh = assignments?.version && assignments.revision === checkInRevision
    && (!rosterVersion || assignments.rosterVersion === rosterVersion)
    && group?.entries.length === positions.size && group.entries.every(entry => positions.has(entry.id))
    && groupPlacementIsCurrent({date: group.date, rosterVersion: assignments.rosterVersion, groupAssignments: assignments}, board);

  const cleared = position => position && !position.otherGroup && (position.side || position.waiverStatus === 'signed');

  function linkWaiver(entry, match) {
    if (!current || !fresh) return;
    void run(async signal => {
      try {
        const result = await request(assignmentPath, { method: 'POST', signal, body: {
          action: 'linkGroupWaiver', groupId: group.id, entryId: entry.id, date: group.date,
          assignmentVersion: assignments.version, waiverRef: match.ref,
        } });
        if (signal.aborted) return;
        setAssignments({ ...result.groupAssignments, rosterVersion: result.rosterVersion, revision: checkInRevision });
        onBoardRead?.(result);
        if (group.readiness) await openById(group.id, signal);
        if (!signal.aborted) setNotice('Signed waiver linked to ' + entry.displayName + '.');
      } catch (error) {
        if (error.status === 409 && !signal.aborted) await openById(group.id, signal);
        throw error;
      }
    });
  }

  const rentalPickup = current && fresh && group.entries.some(entry =>
    entry.preparation?.rentalIntent === 'requested' && positions.get(entry.id)?.side);
  const expected = group?.party?.start && Date.parse(group.party.start) < Date.now()
    ? 'Late · Not here yet' : 'Expected · Not here yet';
  const selectedHere = fresh ? here.filter(id => positions.has(id) && !positions.get(id).side && !positions.get(id).otherGroup) : [];
  const rosterRows = [...positions.values()].filter(row => !row.otherGroup);
  const checkedIn = rosterRows.filter(row => row.side).length;
  const atDesk = rosterRows.filter(row => !row.side && row.arrivedAt).length;
  const stillExpected = rosterRows.length - checkedIn - atDesk + (group?.readiness?.unlisted || 0);
  const readyPlayers = selectedHere.map(id => positions.get(id)).filter(row => row.waiverStatus === 'signed');
  const readyCount = readyPlayers.length;
  const suggestion = readyCount && board?.date === group.date
    ? recommendGroupPlacement(board, readyPlayers, rosterRows) : null;
  const projectedCounts = suggestion && projectedTeamCounts(board, suggestion.side, readyCount);
  function arrive(side) {
    if (!fresh || !selectedHere.length) return;
    void run(async signal => {
      try {
        const result = await request(assignmentPath, { method: 'POST', signal, body: {
          action: 'arriveGroup', groupId: group.id, date: group.date, entryIds: selectedHere, ...(side && {side}),
          rosterVersion: assignments.rosterVersion, assignmentVersion: assignments.version,
        }});
        if (signal.aborted) return;
        setAssignments({ ...result.groupAssignments, rosterVersion: result.rosterVersion, revision: checkInRevision });
        setHere([]); setRefreshQueue(n => n + 1); onAssigned?.(result);
        const waiting = result.groupAssignments.entries.filter(e => selectedHere.includes(e.entryId) && !e.side).length;
        setNotice([side && result.checkedInCount + ' checked in to ' + teamLabels[side], waiting > 0 && waiting + ' saved for later'].filter(Boolean).join(' · ') || 'Arrival saved.');
      } catch (error) {
        if (!signal.aborted && error.status === 409) await openById(group.id, signal);
        throw error;
      }
    });
  }
  function assign(side, entry) {
    if (!current || !fresh || !cleared(positions.get(entry.id))) return;
    void run(async signal => {
      try {
        const result = await request(assignmentPath, { method: 'POST', signal, body: {
          action: 'assignGroup', groupId: group.id, date: group.date, side,
          rosterVersion: assignments.rosterVersion, assignmentVersion: assignments.version, entryId: entry.id,
        } });
        if (signal.aborted) return;
        setAssignments({ ...result.groupAssignments, rosterVersion: result.rosterVersion, revision: checkInRevision });
        onAssigned?.(result);
        setNotice(entry.displayName + ' assigned to ' + teamLabels[side] + '.');
      } catch (error) {
        if (signal.aborted) return;
        if (error.cancelled) throw error;
        setAssignments(null);
        if (error.status !== 409) throw error;
        await openById(group.id, signal);
        if (!signal.aborted) setNotice(error.message || 'The roster changed. Review the refreshed assignments before trying again.');
      }
    });
  }

  const missingBooking = Boolean(group?.partyKey && group.partyStatus !== 'review' && parties && !parties.some(party => party.key === group.partyKey && !party.ambiguous));
  async function loadBookings(targetGroup, signal) {
    clearChoices();
    const result = await request(endpoint + '?staff=1&parties=' + encodeURIComponent(targetGroup.date), { signal });
    if (signal.aborted) return;
    setParties(result.parties);
    if (hint?.date === targetGroup.date) {
      const match = result.parties.find(party => party.key === hint.key && !party.ambiguous);
      if (match) setChosenKey(match.key);
      else setNotice('The selected Party Calendar booking has changed or is unavailable. Check the reservation and choose it again.');
    }
  }

  function updateBooking(action) {
    void run(async signal => {
      const body = { action, id: group.id, previousPartyKey: group.partyKey || null };
      if (action === 'linkParty') body.partyKey = chosenKey;
      const result = await request(endpoint, { method: 'POST', body, signal });
      const notice = action === 'linkParty' ? 'Party Calendar schedule confirmed for this group.' : 'Group unlinked. The reservation stays in the Party Calendar.';
      let warning = '';
      if (firebase) {
        try {
          await synchronizeBirthdayGroup(firebase, result.group);
        } catch {
          warning = ' Review the rental hold in the Party Calendar. Its group assignment could not be updated.';
        }
      }
      if (signal.aborted) return;
      setData(result);
      clearChoices();
      setNotice(notice + warning);
    });
  }

  return <><PartyArrivalQueue request={request} refresh={refreshQueue} disabled={locked} onOpen={(id, entryId) => void run(async signal => {
    await openById(id, signal);
    if (!signal.aborted) {
      document.getElementById('arriving-group').open = true;
      setHere([entryId]);
      returningGuest.current = entryId;
    }
  })} /><details id="arriving-group" className="admin-group-lookup party-desk" open><summary id="admin-checkin-arrivals">Find an arriving group</summary>
    {hint && <p>Party Calendar booking for {hint.date}. Find the group by its name or invitation code.</p>}

    <form className="party-search" onSubmit={lookup}><label>Group name or code<input name="group" minLength={1} maxLength={80} autoComplete="off" autoCapitalize="none" autoCorrect="off" spellCheck={false} required disabled={locked} /></label><button className="btn btn-primary party-main" disabled={locked}>{busy ? 'Working…' : 'Find group'}</button><button type="button" className="btn btn-outline-primary" disabled={locked} onClick={() => find('', 1, true)}>Show today’s groups</button></form>
    <a className="party-manage" href="/admin/field/groups">Manage groups</a>
    {search && <div className="party-matches"><p>Choose a matching group.</p><ul>{search.groups.map(item => <li key={item.id}>
      <button type="button" className="btn btn-outline-primary" disabled={locked} onClick={() => void run(signal => openById(item.id, signal))}>
        <strong>{item.name}</strong><span>{item.date} · {item.memberCount} {item.memberCount === 1 ? 'player' : 'players'}</span>
      </button></li>)}</ul>
      {search.totalPages > 1 && <nav aria-label="Group search pages" className="admin-checkin__buttons">
        <button type="button" disabled={locked || search.page <= 1} onClick={() => find(search.query, search.page - 1, search.todayOnly)}>Previous</button>
        <span>Page {search.page} of {search.totalPages}</span>
        <button type="button" disabled={locked || search.page >= search.totalPages} onClick={() => find(search.query, search.page + 1, search.todayOnly)}>Next</button></nav>}</div>}
    {group && <><header className="party-booking-title"><div><h3>{group.name}</h3><time dateTime={group.date}>{group.date}</time></div><a href={'/admin/field/groups?group=' + encodeURIComponent(group.id)}>Edit group roster</a></header>{!current && <p>This group is planned for a different date.</p>}
      <GroupPartySchedule group={group} staff />
      {group.readiness && <div><PartyReadinessSummary readiness={group.readiness} />
        <button type="button" className="btn btn-outline-secondary" disabled={locked} onClick={() => void run(signal => openById(group.id, signal))}>Refresh party readiness</button></div>}
      {group.id && !busy && group.partyStatus !== 'review' && !missingBooking && !data.partyCalendarUnavailable &&
        (!hint || (hint.date === group.date && (!hint.key || hint.key === group.partyKey))) &&
        <p><a className="btn btn-secondary" href={groupRentalLink(group.id) + (rentalPickup ? '&pickup=arrived' : '')} target="_blank" rel="noopener noreferrer">
          {rentalPickup ? 'Rental pickup for checked-in guests' : 'Open rental form'}</a>{' '}
          <a className="btn btn-secondary" href={groupRentalLink(group.id, true, 'return')} target="_blank" rel="noopener noreferrer">Swaps &amp; returns</a></p>}
      <section className="group-placement party-roster" aria-label="Group team assignments"><h4>Team assignments</h4>
        {current && fresh && <dl className="party-totals" aria-label="Party arrivals">
          <div><dt>Still expected</dt><dd>{stillExpected}</dd></div>
          <div data-kind="waiting"><dt>At the desk</dt><dd>{atDesk}</dd></div>
          <div data-kind="ready"><dt>Checked in</dt><dd>{checkedIn}</dd></div>
        </dl>}
        {current && <>
          <p>Select the guests who are here. Guests still on the way stay on this roster.</p>
          {readyCount > 0 && <p id="party-wave-suggestion" className="admin-checkin__suggestion" aria-live="polite">
            {suggestion ? `Suggested side · ${teamLabels[suggestion.side]} · ${placementReasonLabels[suggestion.reason]}` : 'Choose a side with the group.'}
            {projectedCounts && <><br /><small>After check-in · Camo {projectedCounts.camo} · Solid {projectedCounts.solid}</small></>}
          </p>}
          <div id="party-wave-actions" tabIndex={-1} className="group-placement__actions party-wave-actions">
            {readyCount > 0 && Object.entries(teamLabels).map(([side,label]) =>
              <button type="button" key={side} data-team={side} className="btn btn-primary" disabled={locked}
                aria-describedby={suggestion?.side === side ? 'party-wave-suggestion' : undefined} onClick={() => arrive(side)}>
                Check in {readyCount} ready to {label}
              </button>)}
            {selectedHere.length > 0 && <button type="button" className="btn btn-secondary" disabled={locked}
              onClick={() => arrive()}>Finish later ({selectedHere.length})</button>}
            <button type="button" className="btn btn-outline-secondary" disabled={locked}
              onClick={() => void run(signal => openById(group.id, signal))}>Refresh group</button></div>
          {!busy && !fresh && <p role="status">Refresh the group to see current teams.</p>}
          {fresh && [...positions.values()].some(position => position.waiverStatus === 'unavailable') &&
            <p>Refresh the group to retry pending waiver checks.</p>}
        </>}
        <ul className="party-guest-list">{group.entries.map(entry => {
          const position = fresh ? positions.get(entry.id) : undefined;
          const waiverStatus = (current ? position?.waiverStatus : entry.waiverStatus) ?? 'unavailable';
          const playerId = position?.playerId || entry.playerId;
          const playerName = position?.displayName ?? entry.displayName;
          const experience = position?.experienceBand ?? entry.experienceBand;
          const state = arrivalState(position, expected);
          const bandPlan = current && groupWristbandPreferenceLabel(entry, position);
          return <li className="group-placement__player party-guest" data-selected={selectedHere.includes(entry.id) || undefined} key={entry.id}>
            <div className="party-guest-heading"><strong>{playerName}</strong>
            {current && position && !position.side && !position.otherGroup && <label className="party-here">
              <input id={'party-present-' + entry.id} type="checkbox" checked={here.includes(entry.id)} disabled={locked} onChange={event => {
                const checked = event.target.checked;
                setHere(ids => checked ? [...ids,entry.id] : ids.filter(id => id !== entry.id));
              }} /> Here now<span className="visually-hidden"> · {playerName}</span>
            </label>}
            </div>
            {current && !position?.otherGroup && <ObjectivePlayerTag player={position} />}
            <small className="party-guest-state" data-kind={position ? state.kind : undefined}>
              {(groupExperienceLabels[experience] || groupExperienceLabels.unrated) + (position ? ' · ' + state.label : '')}
            </small>
            {bandPlan && <small className="party-guest-state">Wristband · {bandPlan}</small>}
            {entry.preparation ? <PartyEntryReadiness preparation={position ? { ...entry.preparation, waiverStatus } : entry.preparation} /> : <WaiverStatus status={waiverStatus} />}
            {current && position && !position.otherGroup && !position.side && waiverStatus !== 'signed' && <>
              <WaiverQr token={entry.preparation?.guestToken} name={playerName} />
              <StaffWaiverPicker request={request} disabled={locked} name={entry.displayName} onChoose={match => linkWaiver(entry, match)} /></>}
            {current && <div className="group-placement__actions">
              {position?.side && !position.otherGroup && playerId && wristbandAction?.({ playerId, displayName: playerName }, locked)}
              {(position?.side || position?.arrivedAt) && Object.entries(teamLabels).map(([side, label]) => <button type="button" className="btn btn-outline-primary"
                key={side} data-team={side} aria-label={'Assign ' + playerName + ' to ' + label}
                disabled={locked || !cleared(position) || position.side === side} onClick={() => assign(side, entry)}>{label}</button>)}
              {playerId && <button type="button" className="btn btn-outline-secondary" disabled={locked}
                aria-label={'Verify ' + playerName} onClick={() => onSelect({ playerId }, false, group.date, entry.preparation?.rentalIntent === 'requested')}>Verify player</button>}
            </div>}
          </li>;
        })}</ul>
        {selectedHere.length > 0 && group.entries.length > 4 && <button type="button" className="btn btn-outline-primary"
          onClick={() => document.getElementById('party-wave-actions')?.focus()}>Review {selectedHere.length} selected</button>}
      </section>
      <div className="visit-party-tools">
        <button className="btn btn-secondary" type="button" disabled={locked} onClick={() => void run(signal => loadBookings(group, signal))}>{parties ? 'Refresh Party Calendar bookings' : 'Find bookings in the Party Calendar'}</button>
        {missingBooking && <p role="alert">The last confirmed booking no longer matches the Party Calendar for this date. Review the reservation and confirm the updated booking or unlink it.</p>}
        {parties?.length === 0 && <p>No birthdays or events are scheduled for this date.</p>}
        {parties?.length > 0 && <form onSubmit={event => { event.preventDefault(); if (chosenKey) updateBooking('linkParty'); }}>
          <label>Party Calendar booking<select required value={chosenKey} disabled={locked} onChange={event => setChosenKey(event.target.value)}>
            <option value="">Choose a birthday or event</option>
            {parties.map(party => <option key={party.key} value={party.key} disabled={Boolean(party.ambiguous)}>{partyTypeLabel(party.partyType)} · {party.title} · {bookingTime(party)}{party.size > 0 && ' · ' + party.size + ' people'}{party.ambiguous && ' · duplicate'}</option>)}
          </select></label><button className="btn btn-primary" disabled={locked || !chosenKey}>Confirm booking for group</button>
        </form>}
        {parties?.some(party => party.ambiguous) && <p>Duplicate bookings need different titles or times in the Party Calendar before you can link them.</p>}
        {group.partyKey && (confirmUnlink ? <div className="visit-party-tools__confirm"><p>Unlink this group from its Party Calendar booking?</p>
          <button type="button" className="btn btn-secondary" disabled={locked} onClick={() => updateBooking('unlinkParty')}>Yes, unlink booking</button>
          <button type="button" className="btn btn-outline-secondary" disabled={locked} onClick={() => setConfirmUnlink(false)}>Keep booking linked</button></div>
          : <button type="button" className="btn btn-outline-secondary" disabled={locked} onClick={() => setConfirmUnlink(true)}>Unlink booking</button>)}
      </div>
    </>}
    {notice && <p role="status">{notice}</p>}
  </details></>;
}
