import React, { useCallback, useContext, useEffect, useRef, useState } from 'react';
import AuthUserContext from '../session/context';
import { ADMIN, WAIVER, canUseRentalDesk } from '../constants/roles';
import { fieldStaffPaths, requestStaffFieldTool } from '../constants/fieldStaffApi';
import { isGroupCode } from '../constants/groupCode';
import { normalizePartyBooking, partyBookingKey } from '../constants/partyBookingKey';
import { normalizeOrganizerPhone } from '../constants/partyCalendarRecords';
import './PartyBookingCheckInLink.css';
import PartyRentalHold from './PartyRentalHold';
import { PartyReadinessSummary, CopyPartyLink, partyChecklistLink } from './PartyReadiness';

const endpoint = '/api/party-check-in';

function CheckInLink({ date, partyKey }) {
  const params = new URLSearchParams({ partyDate: date });
  if (partyKey) params.set('booking', partyKey);
  return <a className="btn btn-outline-primary" href={`${fieldStaffPaths.checkIn}?${params}#arriving-group`} target="_blank" rel="noopener noreferrer">
    Open group check-in <span className="visually-hidden">(opens in a new tab)</span>
  </a>;
}

const textTime = new Intl.DateTimeFormat('en-US', {
  timeZone: 'America/Los_Angeles', month: 'short', day: 'numeric', year: 'numeric',
  hour: 'numeric', minute: '2-digit', timeZoneName: 'short',
});

function OrganizerText({ firebase, uid, date, partyKey, token, booking, contactChanged }) {
  const [receipt, setReceipt] = useState(null);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [confirming, setConfirming] = useState(false);
  const operation = useRef(null);
  const phone = normalizeOrganizerPhone(booking.organizerPhone);
  const name = booking.organizerFirstName?.trim();
  const lastFour = phone?.slice(-4);
  const ready = Boolean(phone && name);
  const accepted = receipt?.status === 'accepted';
  const pending = receipt?.status === 'pending';
  const canSend = ready && !busy && !contactChanged && (accepted || receipt?.status === 'unsent');

  const run = useCallback(async (action, expectedCount) => {
    if (operation.current || !phone || !name) return;
    const key = {};
    operation.current = key;
    setBusy(action);
    setError('');
    setConfirming(false);
    try {
      if (firebase.auth.currentUser?.uid !== uid) throw new Error('Sign in again to see organizer texts.');
      const { data } = await firebase.sendPartyOrganizerText()({
        action, date, partyKey, expectedFirstName: name, expectedOrganizerToken: token,
        // A status check must never be a valid send request, even during rollout.
        ...(action === 'status' ? { lookupPhone: phone } : { expectedPhone: phone }),
        ...(action === 'resend' && { expectedCount }),
      });
      if (operation.current !== key || firebase.auth.currentUser?.uid !== uid) return;
      const sent = data?.status === 'accepted' && data.count > 0;
      const unsent = data?.status === 'unsent' && data.count === 0;
      const lookup = action === 'status' && (unsent || data?.status === 'pending');
      if (data?.lastFour !== lastFour || !Number.isSafeInteger(data.count) || data.count < 0 ||
          (!sent && !lookup) || (data.acceptedAt != null && !Number.isFinite(new Date(data.acceptedAt).getTime()))) {
        throw new Error('Text status could not be verified. Refresh before sending another text.');
      }
      setReceipt(data);
    } catch (failure) {
      if (operation.current !== key) return;
      setReceipt(null);
      setError(action === 'status' ? 'Text history unavailable. Refresh to check before sending.' :
        failure.code === 'functions/internal' || failure.code === 'functions/not-found'
          ? 'Organizer texting is unavailable. Refresh the status before trying again.'
          : failure.message || 'Could not confirm the text request. Refresh to check its status.');
    } finally {
      if (operation.current === key) {
        operation.current = null;
        setBusy('');
      }
    }
  }, [firebase, uid, date, partyKey, token, phone, name, lastFour]);

  useEffect(() => {
    run('status');
    return () => { operation.current = null; };
  }, [run]);
  useEffect(() => { if (contactChanged) setConfirming(false); }, [contactChanged]);

  return <div className="party-organizer-sms" role="group" aria-label="Organizer text">
    <strong>Organizer text</strong>
    {!ready ? <p>Save the organizer’s first name and mobile number on this booking to text the private checklist.</p> :
      <div role="status" aria-live="polite">
        <p>{name} · number ending in {lastFour}</p>
        {busy === 'status' ? <p>Checking text history…</p> : <>
          {receipt?.status === 'unsent' && <p>No text recorded for the saved booking, number and link.</p>}
          {receipt?.count > 0 && <>
            <p><strong>{receipt.count === 1 ? '1 text sent' : receipt.count + ' texts sent'}</strong>
              {receipt.acceptedAt > 0 && <> · Last sent {textTime.format(receipt.acceptedAt)}</>}</p>
            <small>The texting service accepted the message. Delivery is unconfirmed.</small>
          </>}
          {pending && <p><strong>Send pending or unconfirmed.</strong> Check the messaging log before trying again.</p>}
        </>}
      </div>}
    {contactChanged && <p>Save the booking changes before texting.</p>}
    {error && <p role="alert">{error}</p>}
    {confirming && canSend && accepted ?
      <div role="group" aria-label="Confirm resend">
        <p>Send another copy of the private link to {name} at the number ending in {lastFour}?</p>
        <div className="party-code-row">
          <button type="button" className="btn btn-primary" onClick={() => run('resend', receipt.count)}>Confirm resend</button>
          <button type="button" className="btn btn-outline-secondary" onClick={() => setConfirming(false)}>Cancel resend</button>
        </div>
      </div> :
      <div className="party-code-row">
        <button type="button" className={'btn ' + (accepted ? 'btn-outline-primary' : 'btn-primary')}
          disabled={!canSend} onClick={() => accepted ? setConfirming(true) : run('send')}>
          {busy === 'send' || busy === 'resend' ? 'Sending…' : accepted ? 'Resend organizer link' : 'Text organizer link'}
        </button>
        {ready && <button type="button" className="btn btn-link" disabled={Boolean(busy)} onClick={() => run('status')}>Refresh text status</button>}
      </div>}
  </div>;
}

function GroupNameEditor({ group, onSave }) {
  const [draft, setDraft] = useState(null);
  if (draft === null) return <button type="button" className="btn btn-outline-primary"
    onClick={() => setDraft(group.name)}>Edit group name</button>;

  const name = draft.trim().replace(/\s+/g, ' ');
  const valid = name && name.length <= 80 && name !== group.name;
  function save() {
    if (valid) onSave({ groupId: group.id, expectedName: group.name, name });
  }
  return <div role="group" aria-label="Edit group name">
    <div className="party-code-row">
      <label>Public group name<input className="form-control" maxLength={80} autoComplete="off" autoFocus
        value={draft} onChange={event => setDraft(event.target.value)} onKeyDown={event => {
          if (event.nativeEvent.isComposing || !['Enter', 'Escape'].includes(event.key)) return;
          event.preventDefault();
          event.stopPropagation();
          if (event.key === 'Enter') save();
          else setDraft(null);
        }} /></label>
      <button type="button" className="btn btn-primary" disabled={!valid} onClick={save}>Save group name</button>
      <button type="button" className="btn btn-outline-secondary" onClick={() => setDraft(null)}>Cancel rename</button>
    </div>
    <small>Guests see this name. The calendar title, group code and invitation links stay the same.</small>
  </div>;
}

function CodeControls({ firebase, uid, date, partyKey, isAdmin, booking, organizerContactChanged, rentalDesk }) {
  const [group, setGroup] = useState(undefined);
  const [needsReview, setNeedsReview] = useState(false);
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(true);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const operation = useRef(null);
  const codeInput = useRef(null);

  const request = useCallback(async (action, details) => {
    if (operation.current) return;
    const controller = new AbortController();
    operation.current = controller;
    setBusy(true);
    setMessage('');
    setError('');
    const options = { signal: controller.signal };
    let path = endpoint;
    if (action === 'load') {
      path += '?' + new URLSearchParams({ date, partyKey });
    } else {
      options.method = 'POST';
      options.body = { action, date, partyKey, ...details };
    }
    try {
      const result = await requestStaffFieldTool(firebase, uid, path, options);
      if (controller.signal.aborted) return;
      if (action === 'rename' && (result.group?.id !== details.groupId || result.group.name !== details.name || result.needsReview)) {
        throw new Error('The group name could not be confirmed. Refresh the group to check its current name.');
      }
      setNeedsReview(result.needsReview === true);
      if (result.group === null && action === 'load') {
        setGroup(null);
      } else if (isGroupCode(result.group?.code) && (result.group.date === date || result.needsReview === true)) {
        setGroup(result.group);
        setCode('');
        if (action === 'rename') setMessage('Group name saved.');
        else if (action !== 'load') setMessage('The group code is ready to use at check-in.');
      } else {
        throw new Error('The party group status could not be verified. Refresh to check again.');
      }
    } catch (failure) {
      if (!controller.signal.aborted) setError(failure.message || 'The party group could not be loaded. Try again.');
    } finally {
      if (operation.current === controller) {
        operation.current = null;
        setBusy(false);
      }
    }
  }, [firebase, uid, date, partyKey]);

  useEffect(() => {
    request('load');
    return () => { operation.current?.abort(); operation.current = null; };
  }, [request]);

  async function copyCode() {
    const input = codeInput.current;
    try {
      await navigator.clipboard.writeText(input.value);
      if (input.isConnected) setMessage('Group code copied.');
    } catch {
      if (!input.isConnected) return;
      input.focus();
      input.select();
      setMessage('Code selected. Use your device’s Copy command.');
    }
  }

  return <div className="party-code-controls" aria-busy={busy}>
    {group && <>
      {needsReview && <p role="status">The reservation changed. Staff should review this link in group check-in before checking players in.</p>}
      <div className="party-code-row">
        <p className="text-break">Linked group <strong>{group.name}</strong></p>
        {group.id && group.date === date && !needsReview && !error && !busy &&
          <GroupNameEditor group={group} onSave={details => request('rename', details)} />}
      </div>
      <div className="party-code-row"><label>Group code<input ref={codeInput} className="form-control" readOnly value={group.code} onFocus={event => event.target.select()} /></label>
        <button type="button" className="btn btn-primary" onClick={copyCode}>Copy code</button></div>
      <small>Find this group in Player Check-In by name or code.</small>
      {group.date === date && !needsReview && !error && !busy && <>
        <PartyReadinessSummary readiness={group.readiness} />
        <CopyPartyLink url={partyChecklistLink('join', group.code)} label="Copy guest invitation" privateLink={false} />
        {partyChecklistLink('organizer', group.organizerToken) && <>
          <OrganizerText key={JSON.stringify([group.organizerToken, booking.organizerFirstName, booking.organizerPhone])}
            firebase={firebase} uid={uid} date={date} partyKey={partyKey} token={group.organizerToken}
            booking={booking} contactChanged={organizerContactChanged} />
          <CopyPartyLink url={partyChecklistLink('organizer', group.organizerToken)} label="Copy organizer link" />
          <small>Send the organizer link only to the person running the party. From their checklist they can share the guest invitation with families.</small>
        </>}
        {group.readiness && <button type="button" className="btn btn-outline-primary" onClick={() => request('load')}>Refresh party readiness</button>}
      </>}
      {isAdmin && group.id && <a href={`/admin/field/groups?group=${encodeURIComponent(group.id)}`} target="_blank" rel="noopener noreferrer">Manage this group <span className="visually-hidden">(opens in a new tab)</span></a>}
    </>}
    {group === null && <>
      <form className="party-code-row" onSubmit={event => { event.preventDefault(); request('link', { code: code.trim() }); }}>
        <label>Organizer’s group code<input className="form-control" value={code} onChange={event => setCode(event.target.value)} required maxLength={64} autoComplete="off" autoCapitalize="none" autoCorrect="off" spellCheck={false} /></label>
        <button className="btn btn-primary" disabled={busy || !isGroupCode(code.trim())}>Link existing group</button>
      </form>
      <form className="party-code-row" onSubmit={event => {
        event.preventDefault();
        const name = event.currentTarget.elements.groupName.value.trim();
        request('create', name ? { name } : {});
      }}><label>Public group name (optional)<input name="groupName" className="form-control" maxLength={80} placeholder="Scheduled party" /></label>
        <button type="submit" className="btn btn-outline-primary" disabled={busy}>Create group code</button></form>
      <small>Create the checklist before the party and share it with the organizer. The group code uses the public name and booked party size.</small>
    </>}
    {rentalDesk && <PartyRentalHold firebase={firebase} booking={booking} group={group} isAdmin={isAdmin}
      showRentalLinks={group?.id && group.date === date && !needsReview && !error && !busy}
      disabled={busy || Boolean(error) || needsReview || organizerContactChanged || group === undefined} />}
    {busy && <p role="status">{group === undefined ? 'Looking up the party’s group…' : 'Updating the party’s group…'}</p>}
    {message && <p role="status">{message}</p>}
    {error && <div role="alert"><p>{error}</p><button type="button" className="btn btn-outline-primary" disabled={busy} onClick={() => request('load')}>Refresh group status</button></div>}
  </div>;
}

export default function PartyBookingCheckInLink({ firebase, booking, afterSave = false, organizerContactChanged = false }) {
  const account = useContext(AuthUserContext);
  const isAdmin = Boolean(account?.roles?.[ADMIN]);
  const canEdit = isAdmin || Boolean(account?.roles?.[WAIVER]);
  const uid = account?.uid;
  const [selection, setSelection] = useState(null);

  useEffect(() => {
    if (!uid || !canEdit || !booking) return undefined;
    let active = true;
    const saved = normalizePartyBooking(booking);
    if (saved) partyBookingKey(booking).then(key => {
      if (active) setSelection({ uid, booking, date: saved.date, key });
    }).catch(() => { if (active) setSelection({ uid, booking, date: saved.date, key: null }); });
    return () => { active = false; };
  }, [booking, canEdit, uid]);

  if (!uid || !canEdit || !booking) return null;
  const selected = selection?.uid === uid && selection.booking === booking ? selection : null;
  return <section className="party-booking-code" aria-label="Party group check-in">
    <h3>{afterSave ? 'Party saved' : 'Group check-in'}</h3>
    {afterSave && <p>{booking.title}</p>}
    {selected?.key ? <CodeControls key={uid + selected.key} rentalDesk={canUseRentalDesk(account.roles)} firebase={firebase} uid={uid} isAdmin={isAdmin} booking={booking} organizerContactChanged={organizerContactChanged} date={selected.date} partyKey={selected.key} /> : <p role="status">{selected || !normalizePartyBooking(booking) ? 'A valid saved booking is needed to manage its group code. Reopen the Party Calendar entry to check its details.' : 'Opening group details…'}</p>}
    {isAdmin && selected && <CheckInLink date={selected.date} partyKey={selected.key} />}
  </section>;
}
