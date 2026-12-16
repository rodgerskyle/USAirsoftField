import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { todayAtField } from '../constants/gameDayRecap';
import { requestPublicFieldTool } from '../constants/fieldStaffApi';
import {
  barracksClockTitles, fieldTimeInput, formatRoundCountdown, isOpenVote, liveRounds,
  runningBarracksClock, useLiveFieldBoard,
} from './FieldRoundsShared';
import { roundPinLocation, RoundMapViewer } from './FieldRoundMap';
import ReportNotice from './ReportNotice';
import SkirmeshReports from './SkirmeshReports';
import './MyGameDay.css';

const endpoint = 'https://app.usairsoftfield.com/api/my-game-day';
const sides = { camo: 'Camo · Yellow', solid: 'Solid · Blue' };
const bandLabels = {
  own: 'Personal', needed: 'Pick up a band', returned: 'Returned', unavailable: 'Ask staff',
};

function validPlan(plan) {
  return ['own', 'rental', null].includes(plan?.choice) &&
    ((plan.revision === null && plan.choice === null) ||
      (typeof plan.revision === 'string' && /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(plan.revision)));
}

function WristbandPlan({ plan, busy, feedback, onChange }) {
  const { choice } = plan;
  return <div className="mgd-plan" role="group" aria-labelledby="mgd-plan-title">
    <h3 id="mgd-plan-title">Skirmesh wristband <span>Optional</span></h3>
    <p>Even if you bring your own gear, you can borrow a wristband.</p>
    <div className="mgd-options">
      {['own', 'rental'].map(value => <button type="button" key={value}
        aria-pressed={choice === value} disabled={busy || choice === value} onClick={() => onChange(value)}>
        {choice === value && <span aria-hidden="true">✓ </span>}
        {value === 'own' ? 'I have my own wristband' : 'I need a rental'}
      </button>)}
    </div>
    <div className="mgd-confirm">
      <p role="status">{feedback || (choice === 'own' ? 'Saved. Show your wristband to staff at check-in.'
        : choice === 'rental' ? 'Saved. Pick up your rental wristband at check-in.'
          : 'Staff will confirm your choice at check-in.')}</p>
      {choice && <button type="button" onClick={() => onChange(null)} disabled={busy}>Clear choice</button>}
    </div>
    <p className="mgd-note">We remember your choice until you change it. This doesn’t check you in or reserve a band.</p>
  </div>;
}

function bandLabel(band) {
  if (band?.status === 'rental' && Number.isInteger(band.number) && band.number > 0 && band.number <= 100) {
    return 'R' + String(band.number).padStart(3, '0');
  }
  return Object.hasOwn(bandLabels, band?.status) ? bandLabels[band.status] : bandLabels.unavailable;
}

function NextStep({ band, side, reminder }) {
  if (band === bandLabels.returned) return <p>Your rental wristband is back at the desk. Thanks!</p>;
  if (band === bandLabels.unavailable) return <p>Check your wristband assignment with staff.</p>;
  if (band === bandLabels.needed) return <p>Show your own wristband or pick up a rental at check-in, even if you brought your own gear.</p>;
  if (!side) return <p>Check with staff for your team before tapping your band.</p>;
  return <p>
    {reminder && <strong>Register for {reminder}. </strong>}
    Tap your band at the <strong>{side === 'solid' ? 'blue Solid' : 'yellow Camo'} station</strong> before each Skirmesh game.
  </p>;
}

function FieldClock({ title, until, now }) {
  return <div className="mgd-clock">
    <span>{title}</span>
    <strong role="timer" aria-label={title}>{formatRoundCountdown(Date.parse(until) - now)}</strong>
  </div>;
}

function MyRound({ date, side, band }) {
  const { board, now, error, refresh } = useLiveFieldBoard(requestPublicFieldTool);
  // The public board can include tomorrow's games. A queued start is only an estimate.
  const games = error ? [] : board?.games.filter(game => {
    const start = Date.parse(game?.startsAt);
    return Number.isFinite(start) && fieldTimeInput(start).startsWith(date);
  });
  const { current, upcoming } = liveRounds(games, now);
  const game = current || upcoming[0];
  const clock = !error && runningBarracksClock(board?.barracksClock, now) ? board.barracksClock : null;
  const planned = ['queued', 'delayed'].includes(game?.status);
  const reminder = board?.skirmeshReminder;
  const registration = !current && game?.id && game.id === reminder?.gameId && Date.parse(reminder.until) > now && game.title;
  const vote = !error && (isOpenVote(board?.poll, now) || isOpenVote(board?.mvpPoll, now));
  const startAhead = !current && Date.parse(game?.startsAt) > now;
  return <>
    <div className="mgd-step"><NextStep side={side} band={band} reminder={registration} /></div>
    <div className="mgd-board">
      {error ? <div role="status">Round updates unavailable. <button type="button" onClick={refresh}>Retry</button></div>
        : !board ? <p role="status">Checking the round board…</p>
        : <div className="mgd-round">
          <div>
            <span>{current ? 'Playing now' : 'Next game'}</span>
            <h3>{game?.title || 'Waiting for the next game'}</h3>
            {game && <p>Briefing · {roundPinLocation(game, 'briefing')}</p>}
            {game && side && (game[side + 'Spawn'] || game.mapPins?.[side]) &&
              <p>Your respawn · <strong>{roundPinLocation(game, side)}</strong></p>}
            {game && side && roundPinLocation(game, side + 'Secondary') &&
              <p>Secondary respawn · {roundPinLocation(game, side + 'Secondary')}</p>}
            {current && upcoming[0] && <p>Up next · {upcoming[0].title}</p>}
            {!current && planned && !startAhead && <p>Waiting for staff to start the game</p>}
          </div>
          {!current && clock && <FieldClock title={clock.kind === 'safetyBrief' ? 'Safety brief in' : barracksClockTitles[clock.kind] + ' ends in'} until={clock.endsAt} now={now} />}
          {current && <FieldClock title="Time left" until={current.endsAt} now={now} />}
          {startAhead && !clock && <FieldClock title={planned ? 'Estimated start in' : 'Starts in'} until={game.startsAt} now={now} />}
        </div>}
      {game && <RoundMapViewer key={game.id} round={game} />}
      <nav aria-label="Game day shortcuts">
        <Link to="/map">Field map</Link>
        <Link to="/live-polls" className={vote ? 'mgd-vote' : undefined}>{vote ? 'Vote now' : 'Live polls'}</Link>
        <Link to="/account?section=skirmesh">Skirmesh stats</Link>
        <a href="#game-day-recap">Day recap</a>
      </nav>
    </div>
  </>;
}

// Only the server can select the player. Keep the private response in this mount.
export default function MyGameDay({ auth, uid }) {
  const [storedDay, setDay] = useState(null);
  const day = storedDay?.owner === uid ? storedDay : null;
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState('');
  const pending = useRef(null);
  // Polls and explicit saves share a lock. A delayed read must never replace a newer choice.
  const requestDay = useCallback(async change => {
    const user = auth.currentUser;
    if (pending.current || user?.uid !== uid || document.hidden) return;
    const request = new AbortController();
    pending.current = request;
    const stillHere = () => pending.current === request && auth.currentUser === user;
    const timeout = setTimeout(() => request.abort(), 10000);
    setBusy(true);
    if (change) setFeedback('Saving your choice…');
    setDay(old => old?.owner === uid && old?.date === todayAtField() ? old : null);
    try {
      const token = await user.getIdToken();
      if (!stillHere()) return;
      const options = {
        headers: { Accept: 'application/json', Authorization: 'Bearer ' + token },
        signal: request.signal, cache: 'no-store', credentials: 'omit', redirect: 'error',
      };
      let response = await fetch(endpoint, change ? {
        ...options, method: 'POST', body: JSON.stringify(change),
        headers: { ...options.headers, 'Content-Type': 'application/json' },
      } : options);
      if (!stillHere()) return;
      const conflict = change && response.status === 409;
      if (conflict) {
        // Staff may have checked the player in, or another screen may have saved first.
        setFeedback('Checking the latest choice…');
        response = await fetch(endpoint, options);
        if (!stillHere()) return;
      }
      if (response.status === 401 || response.status === 403) {
        setDay(null);
        setError(response.status === 401 ? 'Sign in again to see your game day.'
          : 'Use your USAW player account to see your team, wristband and rounds.');
        return;
      }
      const data = response.ok && await response.json();
      if (!stillHere()) return;
      if (request.signal.aborted) throw new Error('Request timed out');
      if (change && !conflict) {
        const plan = data?.wristbandPlan;
        if (!validPlan(plan) || !plan.revision || plan.revision === change.revision || plan.choice !== change.choice) {
          throw new Error('Unconfirmed choice');
        }
        setDay(old => old && { ...old, wristbandPlan: plan });
        setFeedback(plan.choice ? '' : 'Choice cleared. You can decide at check-in.');
      } else if (data?.date === todayAtField() && typeof data?.checkedIn === 'boolean') {
        setDay({ ...data, owner: uid });
        setFeedback(conflict ? 'Your choice changed elsewhere. Review the latest choice above.' : '');
      } else {
        throw new Error('Game day unavailable');
      }
      setError('');
    } catch {
      if (stillHere()) {
        setDay(null);
        setError(change ? 'Couldn’t confirm your wristband choice. Refresh to check.'
          : 'Couldn’t check your game day. Refresh to try again.');
      }
    } finally {
      clearTimeout(timeout);
      if (stillHere()) setBusy(false);
      if (pending.current === request) pending.current = null;
    }
  }, [auth, uid]);
  const refresh = useCallback(() => requestDay(), [requestDay]);

  useEffect(() => {
    void refresh();
    const interval = window.setInterval(refresh, 60000);
    const suspend = () => {
      pending.current?.abort();
      pending.current = null;
      setDay(null);
      setBusy(false);
    };
    const resume = event => { if (event.persisted) void refresh(); };
    window.addEventListener('pagehide', suspend);
    window.addEventListener('pageshow', resume);
    document.addEventListener('visibilitychange', refresh);
    window.addEventListener('online', refresh);
    return () => {
      window.clearInterval(interval);
      window.removeEventListener('pagehide', suspend);
      window.removeEventListener('pageshow', resume);
      document.removeEventListener('visibilitychange', refresh);
      window.removeEventListener('online', refresh);
      pending.current?.abort();
      pending.current = null;
    };
  }, [refresh]);

  if (auth.currentUser?.uid !== uid) return null;
  const side = Object.hasOwn(sides, day?.side) ? day.side : null;
  const band = bandLabel(day?.band);
  const rental = day?.band?.status === 'rental' && band !== bandLabels.unavailable;
  const record = day?.record;
  const known = [record?.wins, record?.losses].every(n => Number.isSafeInteger(n) && n >= 0);
  return <section className="mgd" data-side={side} aria-labelledby="mgd-title">
    <header>
      <h2 id="mgd-title">My Game Day</h2>
      <button type="button" onClick={refresh} disabled={busy} aria-label="Refresh my game day">{busy ? 'Checking…' : 'Refresh'}</button>
    </header>
    {day?.checkedIn ? <>
      <dl>
        <div><dt>Today’s team</dt><dd>{sides[side] || 'Pending'}</dd></div>
        <div><dt>{rental ? 'Rental band' : 'Wristband'}</dt><dd>{band}</dd></div>
        <div><dt>Today’s record</dt><dd>{known ? record.wins + ' W · ' + record.losses + ' L' : 'Pending'}</dd></div>
      </dl>
      <MyRound date={day.date} side={side} band={band} />
      {rental && <footer>Before you leave, return band <strong>{band}</strong> to staff.</footer>}
    </> : validPlan(day?.wristbandPlan) ? <WristbandPlan plan={day.wristbandPlan} busy={busy}
      feedback={feedback} onChange={choice => day.date === todayAtField()
        ? requestDay({ choice, revision: day.wristbandPlan.revision }) : refresh()} />
      : <p className="mgd-info" role="status">{error || (!day ? 'Checking your field check-in…'
      : 'Check in at the field to see your team and wristband here. Bring your own band or pick one up at the desk.')}</p>}
    <ReportNotice uid={uid} report={day?.latestReport} />
    {day && <SkirmeshReports day auth={auth} uid={uid} key={uid} />}
  </section>;
}
