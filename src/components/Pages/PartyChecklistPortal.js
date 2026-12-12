import React, { useCallback, useEffect, useRef, useState } from 'react';
import { validPartyToken, websiteInvitationLink } from '../constants/groupInvitationLinks';
import { PartyEntryReadiness, PartyReadinessSummary } from './PartyReadiness';
import ShareGuestInvitation from './ShareGuestInvitation';
import DirectionsOutlined from '@mui/icons-material/DirectionsOutlined';
import EventOutlined from '@mui/icons-material/EventOutlined';
import Inventory2Outlined from '@mui/icons-material/Inventory2Outlined';
import AssignmentOutlined from '@mui/icons-material/AssignmentOutlined';
import Refresh from '@mui/icons-material/Refresh';
import ArrowForward from '@mui/icons-material/ArrowForward';
import WarningAmberOutlined from '@mui/icons-material/WarningAmberOutlined';
import './PartyChecklistPortal.css';

const endpoint = 'https://app.usairsoftfield.com/api/party-readiness';
const visitDate = new Intl.DateTimeFormat('en-US', { dateStyle: 'long', timeZone: 'UTC' });
const expiredStatuses = [401, 403, 404, 410];
function accessError(role) {
  return role === 'organizer'
    ? 'This organizer link could not open your checklist. Ask US Airsoft World staff for the link to your booking.'
    : 'This private link does not open this checklist. Ask the organizer for the link with your player’s name.';
}

function checklistGroup(data, role, token) {
  const group = data?.group;
  if (data?.role !== role || !Array.isArray(group?.entries) || typeof group.name !== 'string' ||
      !/^\d{4}-\d{2}-\d{2}$/.test(group.date) || !Number.isFinite(Date.parse(group.date + 'T00:00:00Z'))) return null;
  if (group.entries.some(entry => !entry || typeof entry.id !== 'string' || typeof entry.displayName !== 'string' || !entry.preparation)) return null;
  if (role === 'guest') {
    if (group.entries.length !== 1) return null;
    const bound = group.entries[0].preparation.guestToken;
    return bound && bound !== token ? null : group;
  }
  return group.readiness && (!group.organizerToken || group.organizerToken === token) ? group : null;
}

const directions = {
  'check-in': 'Check in with staff when you arrive.',
  rentals: 'Go to rental pickup for your gear.',
  briefing: 'Head to the barracks for briefing.',
  'ask-staff': 'Tell the desk whether you need rental gear.',
};

function GuestChecklist({ entry, token, busy, load }) {
  const { preparation } = entry;
  const [gearChoice, setGearChoice] = useState(preparation.rentalIntent);
  const [editingGear, setEditingGear] = useState(false);
  useEffect(() => setGearChoice(preparation.rentalIntent), [preparation.rentalIntent]);
  const admitted = entry.nextStop && entry.nextStop !== 'check-in';
  const signed = preparation.waiverStatus === 'signed';
  const pending = !signed && ['pending', 'review', 'confirmed'].includes(preparation.waiverSubmissionStatus);
  const rentalSaved = ['requested', 'bringing'].includes(preparation.rentalIntent);
  const ready = signed && rentalSaved && preparation.ready !== false;
  const rentalAnswer = preparation.rentalIntent === 'requested' ? 'Rental gear requested' : 'Bringing own gear';
  const completedSteps = Number(signed) + Number(rentalSaved);
  let progressLabel = completedSteps + ' of 2 steps complete';
  let nextAction = 'Before arrival, complete the waiver and save a gear choice for this player. Your organizer can see your progress.';
  if (ready) {
    progressLabel = 'Ready for check-in';
    nextAction = 'Your organizer can see that you’re ready. Tell the check-in desk the player’s name when you arrive.';
  } else if (pending) {
    progressLabel = rentalSaved ? 'Waiting for waiver verification' : 'Waiver submitted. Choose gear next.';
    nextAction = rentalSaved ? 'Your gear choice is saved. Staff still need to verify the waiver.' : 'Save this player’s gear choice below while the waiver is reviewed.';
  } else if (signed) {
    nextAction = rentalSaved ? 'Both steps are saved. Check with staff when you arrive.' : 'The waiver is verified. Choose whether this player needs rental gear.';
  } else if (rentalSaved) {
    nextAction = 'The gear choice is saved. Complete the waiver for this player before arrival.';
  }

  async function saveGear(event) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const rentalIntent = data.get('rental');
    if (!['requested', 'bringing'].includes(rentalIntent)) return;
    const requestedGear = String(data.get('requestedGear') || '').trim();
    const changes = { action: 'setRental', rentalIntent };
    if (rentalIntent === 'requested' && (requestedGear || preparation.requestedGear)) changes.requestedGear = requestedGear;
    if (await load(changes, 'Rental choice saved.')) setEditingGear(false);
  }

  return <section className="party-checklist__card party-checklist__guest">
    <h2>{entry.displayName}</h2>
    {entry.nextStop && <div className="party-checklist__route"><DirectionsOutlined aria-hidden="true" />
      <div><strong>Your next stop</strong><p>{directions[entry.nextStop]}</p></div></div>}
    {!admitted && <>
      <p>This checklist is for the player named above. If you received another player’s link, ask the organizer for yours.</p>
      <div className="party-guest-progress" aria-live="polite">
        <strong>{progressLabel}</strong>
        <p>{nextAction}</p>
      </div>
    </>}
    <div className="party-checklist__tasks">
      <section className="party-checklist__task"><h3><AssignmentOutlined aria-hidden="true" /> 1. Field waiver</h3>
        {signed ? <p>Your signed waiver is verified for this visit.</p> :
          pending ? <p>Your waiver was submitted. Staff will verify it. {rentalSaved ? 'Refresh this checklist to check its status.' : 'You can choose gear while you wait.'}</p> :
          <><p>Fill out the waiver in the player’s name. For players under 18, a parent or legal guardian must also sign.</p>
            <a className="btn btn-primary" href={'/waiver#party/' + token} rel="noreferrer">Open player waiver <ArrowForward fontSize="small" aria-hidden="true" /></a></>}
      </section>
      {(admitted || (rentalSaved && !editingGear)) ? <section className="party-checklist__task">
        <h3><Inventory2Outlined aria-hidden="true" /> 2. Gear choice</h3>
        <p>{rentalSaved ? rentalAnswer : 'Check with the desk about your gear.'}</p>
        {(admitted || preparation.rentalIntent === 'requested') && preparation.requestedGear && <p>{preparation.requestedGear}</p>}
        {!admitted && <button type="button" className="btn btn-outline-primary" disabled={busy} onClick={() => {
          setGearChoice(preparation.rentalIntent);
          setEditingGear(true);
        }}>Change gear choice</button>}
      </section> : <form className="party-checklist__task" onSubmit={saveGear}>
        <fieldset disabled={busy} key={preparation.rentalIntent}>
          <legend><Inventory2Outlined aria-hidden="true" /> 2. Gear choice</legend>
          <p>Will this player need rental gear at the field?</p>
          <label className="party-checklist__choice"><input type="radio" name="rental" value="requested" required onChange={event => setGearChoice(event.target.value)} checked={gearChoice === 'requested'} /> Yes, we need rental gear</label>
          <label className="party-checklist__choice"><input type="radio" name="rental" value="bringing" required onChange={event => setGearChoice(event.target.value)} checked={gearChoice === 'bringing'} /> No, we’ll bring our own gear</label>
          {gearChoice === 'requested' && <label>Gear needed (optional)
            <input name="requestedGear" maxLength={120} defaultValue={preparation.requestedGear || ''} placeholder="e.g. mask and vest" /></label>}
          <button className={signed || pending ? 'btn btn-primary' : 'btn btn-outline-primary'}>Save gear choice</button>
        </fieldset>
      </form>}
    </div>
    <details>
      <summary>What about Skirmesh wristbands?</summary>
      <p>Bring your Skirmesh wristband if you have one. Everyone else gets a rental band at check-in, even players bringing their own gear. No extra signup is needed for this checklist.</p>
      <p>Tap your band at your team’s registration station before each Skirmesh game. Return rental bands to staff before leaving.</p>
    </details>
  </section>;
}

function OrganizerChecklist({ group, busy, load }) {
  const pendingGuest = useRef(null);
  async function add(event) {
    event.preventDefault();
    const form = event.currentTarget;
    const displayName = String(new FormData(form).get('displayName') || '').trim();
    if (displayName.length < 2) return;
    if (pendingGuest.current?.displayName !== displayName) {
      pendingGuest.current = { action: 'addGuest', displayName, requestId: window.crypto.randomUUID() };
    }
    if (await load(pendingGuest.current, `Guest added. Share ${displayName}’s checklist with the player or their parent.`)) {
      pendingGuest.current = null;
      form.reset();
    }
  }
  function setExpected(event) {
    event.preventDefault();
    const expected = Number(new FormData(event.currentTarget).get('expected'));
    if (Number.isInteger(expected) && expected >= 1 && expected <= 30) {
      load({ action: 'setExpected', expected }, 'Expected guest count saved.');
    }
  }
  const arrived = group.entries.filter(entry => entry.nextStop && entry.nextStop !== 'check-in');
  const destinations = [['rentals','rental pickup'], ['briefing','the barracks for briefing'], ['ask-staff','the desk to confirm gear']];
  const dateLabel = visitDate.format(new Date(group.date + 'T00:00:00Z'));
  const hasInvitation = Boolean(websiteInvitationLink('join', group.code));
  return <>
    <section className="party-checklist__card party-checklist__invite" aria-labelledby="party-invite-heading">
      <h2 id="party-invite-heading">{hasInvitation ? 'Send the guest invitation before arrival' : 'Send each player their checklist'}</h2>
      {hasInvitation ? <>
        <p>Text this invitation to players who still need to join, or to their parents. It opens with the group code filled in so each family can add their player, check their waiver and choose gear.</p>
        <div className="party-checklist__invite-actions">
          <ShareGuestInvitation group={group} dateLabel={dateLabel} />
          <span>Group code <strong>{group.code}</strong></span>
        </div>
        <p>Already added a player? Share the personal checklist beside their name below.</p>
      </> : <p>Add each player by name below, then share their personal checklist with them or their parent.</p>}
      <p className="party-checklist__privacy"><strong>Keep this organizer page private.</strong> Use the share buttons on this page when you message families.</p>
    </section>
    <div className="party-checklist__layout">
    <section className="party-checklist__card" aria-label={group.kind === 'visit' ? 'Group overview' : 'Party overview'}>
      {group.readiness.expected ? <PartyReadinessSummary readiness={group.readiness} kind={group.kind} /> : <h2>How many guests are coming?</h2>}
      {arrived.length > 0 && <section className="party-checklist__destinations" aria-label="Next stops"><h3><DirectionsOutlined aria-hidden="true" /> Next stops for checked-in guests</h3>
        {destinations.map(([key, label]) => {
          const count = arrived.filter(entry => entry.nextStop === key).length;
          return count > 0 && <p key={key} className="party-checklist__destination"><strong>{count}</strong> {count === 1 ? 'guest' : 'guests'} to {label}</p>;
        })}</section>}
      {group.canSetExpected && <form onSubmit={setExpected}><fieldset disabled={busy}>
        <label>Expected guests<input type="number" name="expected" inputMode="numeric" min="1" max="30" key={group.readiness.expected} defaultValue={group.readiness.expected || ''} required /></label>
        <button className="btn btn-outline-primary">Save expected count</button>
      </fieldset></form>}
    </section>
    <section className="party-checklist__card" aria-label="Guest checklist">
      <h2>Players and their checklists <span className="party-checklist__count" aria-label={group.entries.length + ' guests'}>{group.entries.length}</span></h2>
      <p>Each personal link belongs to one player. For siblings using the same phone, add each name here and send their parent a checklist for each child.</p>
      {group.entries.length ? <ul>{group.entries.map(entry => <li key={entry.id}>
        <h3>{entry.displayName}</h3><PartyEntryReadiness preparation={entry.preparation} />
        {entry.nextStop && <p className="party-checklist__guest-stop"><DirectionsOutlined fontSize="small" aria-hidden="true" /> {directions[entry.nextStop]}</p>}
        <ShareGuestInvitation group={group} player={entry} dateLabel={dateLabel} />
      </li>)}</ul> : <p>No players on the list yet.</p>}
      <form onSubmit={add}><fieldset disabled={busy}>
        <label>Guest’s full name as it appears on their waiver<input name="displayName" minLength="2" maxLength="80" autoComplete="off" required /></label>
        <button className="btn btn-primary">Add guest</button>
      </fieldset></form>
    </section>
  </div></>;
}

function Checklist({ role, token }) {
  const [group, setGroup] = useState(null);
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const operation = useRef(null);
  const backgroundRead = useRef(false);
  const load = useCallback(async (action, message, background = false) => {
    if (operation.current) {
      if (background || !backgroundRead.current) return false;
      operation.current.abort();
    }
    backgroundRead.current = background;
    const controller = new AbortController();
    operation.current = controller;
    if (!background) { setBusy(true); setError(''); setNotice(''); }
    try {
      const headers = { Accept: 'application/json', Authorization: 'Party ' + token };
      if (action) headers['Content-Type'] = 'application/json';
      const response = await fetch(endpoint, {
        method: action ? 'POST' : 'GET', headers, body: action ? JSON.stringify(action) : undefined,
        signal: controller.signal, credentials: 'omit', referrerPolicy: 'no-referrer', redirect: 'error', cache: 'no-store',
      });
      const data = await response.json().catch(() => null);
      if (controller.signal.aborted) return false;
      if (!response.ok) {
        if (expiredStatuses.includes(response.status)) setGroup(null);
        throw new Error(data?.error || 'The checklist could not confirm the request. Refresh and try again.');
      }
      const next = checklistGroup(data, role, token);
      if (!next) { setGroup(null); throw new Error(accessError(role)); }
      setGroup(next);
      setError('');
      if (!background) setNotice(message || '');
      return true;
    } catch (failure) {
      if (!controller.signal.aborted) setError(failure.message || 'Could not reach your checklist. Refresh and try again.');
      return false;
    } finally {
      if (operation.current === controller) { operation.current = null; setBusy(false); }
    }
  }, [role, token]);

  useEffect(() => {
    load();
    // Returning from the waiver can restore this page without mounting it again.
    const onShow = event => { if (event.persisted) load(); };
    window.addEventListener('pageshow', onShow);
    return () => {
      window.removeEventListener('pageshow', onShow);
      operation.current?.abort();
      operation.current = null;
    };
  }, [load]);

  const hasDayOfDirections = group?.entries.some(entry => entry.nextStop);
  useEffect(() => {
    if (!hasDayOfDirections) return;
    const refresh = () => {
      if (!document.hidden && !['INPUT','TEXTAREA','SELECT'].includes(document.activeElement?.tagName)) load(null, '', true);
    };
    const timer = setInterval(refresh, 20000);
    window.addEventListener('focus', refresh);
    return () => { clearInterval(timer); window.removeEventListener('focus', refresh); };
  }, [hasDayOfDirections, load]);

  // Older readiness responses were issued only for booked or self-organized parties.
  const isParty = group && group.kind !== 'visit';
  return <main className={'party-checklist party-checklist--' + role}>
    <header className="party-checklist__header"><h1>{role === 'guest' ? (isParty ? 'Your party checklist' : 'Your group checklist') :
      'Your organizer checklist'}</h1>
      {group && <p><strong>{group.name}</strong><time dateTime={group.date}><EventOutlined fontSize="small" aria-hidden="true" /> {visitDate.format(new Date(group.date + 'T00:00:00Z'))}</time></p>}
    </header>
    {error && <p className="alert alert-warning" role="alert"><WarningAmberOutlined aria-hidden="true" /> {error}</p>}
    {group && (role === 'guest'
      ? <GuestChecklist entry={group.entries[0]} token={token} busy={busy} load={load} />
      : <OrganizerChecklist group={group} busy={busy} load={load} />)}
    <footer>
      <button className="btn btn-outline-primary" type="button" disabled={busy} onClick={() => load()}><Refresh fontSize="small" aria-hidden="true" /> Refresh checklist</button>
      <p role="status">{busy ? (group ? 'Updating checklist…' : 'Opening checklist…') : notice}</p>
    </footer>
  </main>;
}

export default function PartyChecklistPortal({ role, token }) {
  if (!['guest', 'organizer'].includes(role) || !validPartyToken(token)) {
    return <main className="party-checklist"><h1>Invitation unavailable</h1><p role="alert">{accessError(role)}</p></main>;
  }
  return <Checklist key={role + token} role={role} token={token} />;
}
