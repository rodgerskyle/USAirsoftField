import React, { useCallback, useEffect, useRef, useState } from 'react';

import { SkirmeshSync, useSkirmeshRetry } from './SkirmeshSync';
import { playerIdPattern } from '../constants/playerExperience';

const metrics = [
  ['gamesPlayed', 'Games played'], ['points', 'Skirmesh points'], ['interactions', 'Interactions'],
  ['deaths', 'Deaths'], ['respawns', 'Respawns'], ['survivalPoints', 'Survival points'],
  ['captureAttempts', 'Capture attempts'], ['captures', 'Captures'], ['stabilizations', 'Stabilizations'], ['assists', 'Assists'],
  ['medicCheckIns', 'Medic check-ins'], ['medicCheckOuts', 'Medic check-outs'], ['loot', 'Loot'], ['propRecoveries', 'Prop recoveries'],
  ['bombPlants', 'Bomb plants'], ['bombDefuses', 'Bomb defuses'], ['bombDetonations', 'Bomb detonations'],
];
const fieldResults = 'https://play.skirmesh.net/public/past-games?field=530';
const updatedDate = new Intl.DateTimeFormat('en-US', { dateStyle: 'medium', timeZone: 'America/Los_Angeles' });
const numberFormat = new Intl.NumberFormat('en-US', { maximumSignificantDigits: 17 });

async function getStats(playerId, signal) {
  const query = new URLSearchParams({ playerId });
  const response = await fetch('https://app.usairsoftfield.com/api/skirmesh/player-stats?' + query, {
    credentials: 'omit', cache: 'no-store', redirect: 'error', headers: { Accept: 'application/json' }, signal,
  });
  if (response.status === 404 || response.status === 403) return { status: 'hidden' };
  if (!response.ok) throw new Error('Skirmesh stats unavailable');
  const data = await response.json();
  if (data?.fieldId === 530) {
    if (data.status === 'pending' && data.stats === null && data.updatedAt === null) return { status: 'pending' };
    if (data.status === 'ready' && data.stats && typeof data.updatedAt === 'string' && Number.isFinite(Date.parse(data.updatedAt))) {
      const rows = [];
      for (const [key, label] of metrics) {
        const value = data.stats[key];
        if (value == null) continue;
        const isScore = key === 'points' || key === 'survivalPoints';
        const valid = isScore ? Number.isFinite(value) && Math.abs(value) <= Number.MAX_SAFE_INTEGER
          : Number.isSafeInteger(value) && value >= 0;
        if (!valid) throw new Error('Invalid Skirmesh stat');
        rows.push([label, value]);
      }
      if (rows.length) return { status: 'ready', rows, updatedAt: data.updatedAt };
    }
  }
  throw new Error('Invalid Skirmesh results');
}

const privateLink = 'https://app.usairsoftfield.com/api/skirmesh/link';
const utcDate = new Intl.DateTimeFormat('en-US', { timeZone: 'UTC', dateStyle: 'medium' });
const counted = value => Number.isSafeInteger(value) && value >= 0;
const validIdentity = data => typeof data?.callSign === 'string' && data.callSign.trim() &&
  (data.clanTag === null || typeof data.clanTag === 'string');

function validLink(data, preview) {
  if (!data || !(data.revision === null || (typeof data.revision === 'string' && data.revision))) return false;
  if (preview) return data.status === 'preview' && validIdentity(data);
  if (data.status === 'unlinked') return data.revision === null;
  if (['unconfigured', 'unavailable'].includes(data.status)) return !data.revision || validIdentity(data);
  if (!data.revision) return false;
  if (['not_found', 'reconfirm'].includes(data.status)) return validIdentity(data);
  const p = data.player;
  return data.status === 'linked' && validIdentity(p) && counted(p.gamesPlayed) && Number.isFinite(p.points) &&
    (p.lastPlayed === null || (typeof p.lastPlayed === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(p.lastPlayed) &&
      Number.isFinite(Date.parse(p.lastPlayed)))) &&
    p.actions && typeof p.actions === 'object' && !Array.isArray(p.actions) && Object.values(p.actions).every(counted);
}

export function getSkirmeshSummary(auth, playerId, signal) {
  return requestLink(auth, playerId, null, signal, true);
}

async function requestLink(auth, playerId, body, signal, summary = false) {
  const user = auth?.currentUser;
  function checkOwner() {
    if (signal.aborted || !user || user.uid !== playerId || auth.currentUser !== user) {
      throw new Error('Account changed');
    }
  }
  checkOwner();
  const token = await user.getIdToken();
  checkOwner();
  const headers = { Accept: 'application/json', Authorization: 'Bearer ' + token };
  if (body) headers['Content-Type'] = 'application/json';
  const response = await fetch(privateLink + (summary ? '?summary=1' : ''), {
    headers, method: body ? 'POST' : 'GET', ...(body && { body: JSON.stringify(body) }),
    credentials: 'omit', cache: 'no-store', redirect: 'error', signal,
  });
  const data = await response.json().catch(() => null);
  checkOwner();
  if (!response.ok) {
    const failure = new Error('Skirmesh link unavailable');
    failure.status = response.status;
    failure.unconfigured = data?.code === 'unconfigured';
    throw failure;
  }
  if (summary) return ['saved', 'review', 'unlinked'].includes(data?.status) ? data.status : null;
  if (!validLink(data, body?.action === 'preview')) throw new Error('Invalid link record');
  return data;
}

export function SkirmeshGameDay() {
  return <details className="sk-game-day">
    <summary>Wristbands &amp; game registration</summary>
    <ol>
      <li><strong>At check-in</strong> show your own Skirmesh wristband. Everyone without one gets a rental band, even if you bring your own gear.</li>
      <li><strong>Before each Skirmesh game</strong> tap your wristband at your team’s registration station. Camo is yellow and Solid is blue. Saving a callsign here is optional and won’t register you for a game.</li>
      <li><strong>Before you leave</strong> return your rental band to staff.</li>
    </ol>
  </details>;
}

function Callsign({ identity }) {
  return <div className="sk-profile__identity">
    <strong>{identity.callSign}</strong>
    <span>{identity.clanTag ? 'Clan · ' + identity.clanTag : 'No clan'}</span>
  </div>;
}

function PersonalTotals({ player }) {
  const actions = Object.entries(player.actions).sort(([a, x], [b, y]) => y - x || a.localeCompare(b));
  return <>
    <Callsign identity={player} />
    <p className="player-profile__muted">Private · All Skirmesh games
      {player.gamesPlayed === 0 ? ' · No games recorded yet' : player.lastPlayed &&
        <> · Last played <time dateTime={player.lastPlayed}>{utcDate.format(new Date(player.lastPlayed))}</time></>}</p>
    <dl className="player-profile__stats sk-profile__totals" aria-label="All Skirmesh games">
      <div><dt>Skirmesh points</dt><dd>{numberFormat.format(player.points)}</dd></div>
      <div><dt>Games played</dt><dd>{numberFormat.format(player.gamesPlayed)}</dd></div>
    </dl>
    {actions.length > 0 && <>
      <h4 className="sk-profile__verified">Actions across all games</h4>
      <dl className="player-profile__stats" aria-label="Actions across all games">
        {actions.map(([label, value]) =>
          <div key={label}><dt>{label}</dt><dd>{numberFormat.format(value)}</dd></div>)}
      </dl>
    </>}
  </>;
}

const missing = 'Check your current callsign and select USAirsoft (US Airsoft World) as your home field in Skirmesh.';
const unavailable = 'Skirmesh is temporarily unavailable. Please try again later.';
const unconfigured = 'USAW is setting up the Skirmesh connection. Please check back soon.';

function SkirmeshAccountLink({ auth, playerId, startSetup }) {
  const [record, setRecord] = useState(null);
  const [callSign, setCallSign] = useState('');
  const [candidate, setCandidate] = useState(null);
  const [stage, setStage] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const active = useRef(null);
  const initialSetup = useRef(startSetup);

  const run = useCallback(async (body, previousRevision) => {
    if (active.current) return;
    const request = new AbortController();
    active.current = request;
    setBusy(true);
    setError('');
    try {
      const result = await requestLink(auth, playerId, body, request.signal);
      if (request.signal.aborted) return;
      if (result.status === 'preview') {
        // A change in a different tab must be reviewed before replacing that link.
        if (result.revision !== previousRevision) throw Object.assign(new Error('Changed'), { status: 409 });
        setCandidate(result);
        setStage('confirm');
        return;
      }
      const openEditor = result.status === 'not_found' || (initialSetup.current && result.status === 'unlinked');
      initialSetup.current = false;
      setRecord(result);
      setCallSign(result.player?.callSign || result.callSign || '');
      setCandidate(result.status === 'reconfirm' ? result : null);
      setStage(result.status === 'reconfirm' ? 'confirm' : openEditor ? 'edit' : '');
    } catch (failure) {
      if (request.signal.aborted) return;
      if (failure.status === 409 || !body || [401, 403].includes(failure.status)) {
        setRecord(null);
        setCandidate(null);
        setStage(failure.status === 403 ? 'player-required' : '');
        setCallSign('');
      } else if (failure.status === 404) {
        setCandidate(null);
        setStage('edit');
      }
      setError(failure.unconfigured ? unconfigured : failure.status === 404 ? missing :
        failure.status === 409 ? 'This link changed. Reload it and check the callsign and clan before confirming.' :
          failure.status === 403 ? 'To link Skirmesh, sign in with your USAW player account. Staff-only accounts can’t link a callsign.' :
            failure.status === 401 ? 'Sign in to your USAW account again.' :
            failure.status === 400 ? 'Enter the callsign copied from Skirmesh.' : unavailable);
    } finally {
      if (active.current === request) {
        active.current = null;
        setBusy(false);
      }
    }
  }, [auth, playerId]);

  // The GET reads only the signed-in player's private selection, even on the public profile route.
  useEffect(() => {
    if (auth?.currentUser?.uid === playerId) run();
    const stop = auth?.onAuthStateChanged?.(user => {
      if (user?.uid === playerId) return;
      active.current?.abort();
      active.current = null;
      setRecord(null);
      setCandidate(null);
      setCallSign('');
      setStage('');
      setError('');
      setBusy(false);
    });
    return () => {
      stop?.();
      active.current?.abort();
      active.current = null;
    };
  }, [auth, playerId, run]);

  const signedIn = auth?.currentUser?.uid === playerId;
  const saved = Boolean(record?.revision);
  const setup = record?.status === 'unconfigured';
  const review = ['reconfirm', 'not_found'].includes(record?.status);
  const linked = record?.status === 'linked';
  const waiting = record?.status === 'unavailable' && Boolean(record.sync?.retryAfterSeconds);
  const { automatic, retry } = useSkirmeshRetry(
    waiting || (linked && record.sync?.stale) ? record.sync : null,
    !signedIn || busy || Boolean(stage || error), run,
  );
  const linkText = saved ? 'Change callsign' : 'Link my Skirmesh account';
  function changeStage(next) {
    setCandidate(null);
    setError('');
    setStage(next);
  }
  return (
    <div className="player-profile__skirmesh-link" aria-busy={busy}>
      {signedIn && record && <h3 className="sk-profile__connection" aria-live="polite">
        {review || stage === 'confirm' ? 'Check your callsign' : saved ? 'Callsign saved' : 'Optional callsign setup'}
      </h3>}
      {stage !== 'player-required' && <p className="player-profile__muted">Only you see your all-game totals here. The check-in desk sees your link status. Saving a callsign won’t change USAW scores.</p>}
      {signedIn && linked && !stage && <PersonalTotals player={record.player} />}
      {signedIn && !stage && (linked || waiting) && (
        record.sync ? <SkirmeshSync sync={record.sync} automatic={automatic} busy={busy} pending={waiting}
          label="totals" className="player-profile__muted" /> :
          <p className="player-profile__muted">Totals can take up to 5 minutes to refresh.</p>
      )}
      {signedIn && saved && record.status !== 'linked' && record.status !== 'reconfirm' && <Callsign identity={record} />}
      {signedIn && record?.status === 'not_found' && !error && stage !== 'confirm' && <p role="status">{missing}</p>}
      {signedIn && setup && <p role="status">{unconfigured}</p>}
      {signedIn && record?.status === 'unavailable' && !waiting && <p role="status">{unavailable}</p>}
      {signedIn && error && <p role="alert">{error}</p>}
      {busy && <p role="status">Checking Skirmesh…</p>}
      <div className="sk-profile__buttons">
        {(!signedIn || (record && !setup && stage !== 'confirm')) &&
          <button type="button" className="player-profile__link" aria-expanded={stage === 'edit'}
            aria-controls="skirmesh-link-details" disabled={busy}
            onClick={() => changeStage(stage === 'edit' ? '' : 'edit')}>{stage === 'edit' ? 'Close setup' : linkText}</button>}
        {signedIn && (saved || !record || setup || record.status === 'unavailable') && !stage &&
          <button type="button" className="player-profile__link" disabled={busy || automatic} onClick={retry}>
            {saved && record.status === 'linked' ? 'Refresh totals' : 'Reload Skirmesh link'}
          </button>}
        {signedIn && saved && stage !== 'unlink' &&
          <button type="button" className="player-profile__link" disabled={busy} onClick={() => changeStage('unlink')}>Unlink</button>}
      </div>
      <div id="skirmesh-link-details" hidden={stage !== 'edit'}>
        {!signedIn ? <p>Sign in to your USAW account to link a callsign.</p> : <>
          <ol>
            <li><a href="https://play.skirmesh.net/" target="_blank" rel="noopener noreferrer">Sign in to Skirmesh</a> and choose <strong>USAirsoft</strong> (US Airsoft World) as your home field.</li>
            <li>Copy your Skirmesh callsign from your profile and paste it below.</li>
            <li>Select <strong>Find callsign</strong>. Check your callsign and clan, then confirm to save.</li>
          </ol>
          <form className="sk-profile__buttons" onSubmit={event => {
            event.preventDefault();
            if (callSign.trim()) run({ action: 'preview', callSign: callSign.trim() }, record.revision);
          }}>
            <label>Skirmesh callsign
              <input autoComplete="off" autoCapitalize="none" spellCheck="false" required maxLength={128}
                value={callSign} onChange={event => setCallSign(event.target.value)} disabled={busy} />
            </label>
            <button type="submit" className="player-profile__link sk-profile__primary" disabled={busy || !callSign.trim()}>Find callsign</button>
          </form>
        </>}
      </div>
      {signedIn && stage === 'confirm' && candidate && <>
        <p role="status">{candidate.status === 'reconfirm' ? 'Please check your Skirmesh details again. ' : ''}Is this your callsign and clan?</p>
        <Callsign identity={candidate} />
        <div className="sk-profile__buttons">
          <button type="button" className="player-profile__link sk-profile__primary" disabled={busy}
            onClick={() => run({ action: 'confirm', callSign: candidate.callSign, clanTag: candidate.clanTag, revision: candidate.revision })}>Confirm callsign</button>
          <button type="button" className="player-profile__link" disabled={busy} onClick={() => changeStage('edit')}>Try another callsign</button>
        </div>
      </>}
      {signedIn && saved && stage === 'unlink' && <>
        <p>Remove this callsign from your USAW profile? Your Skirmesh account and scores will stay intact.</p>
        <div className="sk-profile__buttons">
          <button type="button" className="player-profile__link" disabled={busy}
            onClick={() => run({ action: 'unlink', revision: record.revision })}>Confirm unlink</button>
          <button type="button" className="player-profile__link" disabled={busy} onClick={() => changeStage('')}>Cancel</button>
        </div>
      </>}
    </div>
  );
}

export default function PlayerSkirmeshStats({ playerId, isOwner = false, firebase, startSetup = false }) {
  const [record, setRecord] = useState(null);
  const [attempt, setAttempt] = useState(0);
  const panel = useRef(null);
  const owner = isOwner && firebase?.auth?.currentUser?.uid === playerId;
  useEffect(() => {
    if (!startSetup || !owner) return;
    panel.current?.focus({ preventScroll: true });
    panel.current?.scrollIntoView?.({ block: 'start' });
  }, [startSetup, owner, playerId]);
  useEffect(() => {
    if (!playerIdPattern.test(playerId)) return undefined;
    const controller = new AbortController();
    async function load() {
      let result;
      try {
        result = await getStats(playerId, controller.signal);
      } catch {
        result = { status: 'error' };
      }
      if (!controller.signal.aborted) setRecord({ ...result, playerId, attempt });
    }
    load();
    return () => controller.abort();
  }, [playerId, attempt]);

  const status = record?.playerId === playerId && record.attempt === attempt ? record.status : 'loading';
  if (!playerIdPattern.test(playerId) || (status === 'hidden' && !isOwner)) return null;
  return (
    <section ref={panel} tabIndex={-1} className="player-profile__panel player-profile__skirmesh" aria-labelledby="skirmesh-stats-title">
      <h2 id="skirmesh-stats-title">Skirmesh stats</h2>
      {isOwner && <SkirmeshAccountLink key={playerId} playerId={playerId} auth={firebase?.auth} startSetup={startSetup} />}
      {owner && <SkirmeshGameDay />}
      {status === 'loading' && <p role="status">Loading USAW field stats…</p>}
      {status === 'error' && <>
        <p role="status">USAW field stats are temporarily unavailable.</p>
        <button type="button" className="player-profile__link" onClick={() => setAttempt(n => n + 1)}>Retry Skirmesh stats</button>
      </>}
      {status === 'pending' && <p className="player-profile__muted">{owner ? 'No verified USAW field results yet.' :
        'Stats will appear here once a USAW Skirmesh game result is verified for this player.'}</p>}
      {status === 'ready' && <>
        <h3 className="sk-profile__verified">Verified USAW field totals</h3>
        <dl className="player-profile__stats">
          {record.rows.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{numberFormat.format(value)}</dd></div>)}
        </dl>
        <p className="player-profile__muted">Updated <time dateTime={record.updatedAt}>{updatedDate.format(new Date(record.updatedAt))}</time></p>
      </>}
      {(status === 'pending' || status === 'ready') && <a className="player-profile__link" href={fieldResults}>View USAW game results on Skirmesh</a>}
    </section>
  );
}
