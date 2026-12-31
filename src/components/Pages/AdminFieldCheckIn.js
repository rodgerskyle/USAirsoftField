import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import { flushSync } from 'react-dom';
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome';
import { faMagnifyingGlass, faUserPlus } from '@fortawesome/free-solid-svg-icons';

import { isLegacyCardName, readScannedMemberCard, readScannedPlayerProfile } from '../constants/scoreCards';
import DeskWaiting from './DeskWaiting';
import { StaffCardScanner } from './StaffCardScanner';
import { groupExperienceLabels } from '../constants/groupExperience';
import { placementReasonLabels, projectedTeamCounts, recommendCheckInPlacement, suggestTeamSwaps } from '../constants/game-day-balance';
import WaiverStatus from './WaiverStatus';
import StaffWaiverPicker from './StaffWaiverPicker';
import ObjectivePlayerTag, { objectiveCriteria } from './ObjectivePlayerTag';
import PlayerRecordRates from './PlayerRecordRates';
import StaffGroupLookup from './StaffGroupLookup';
import FieldSectionLinks from './FieldSectionLinks';
import MemberWaiverSync from './MemberWaiverSync';
import { RoundParticipation } from './RoundParticipation';
import { checkInRentalLink } from '../constants/groupRentalLink';
import { checkInSelection, renewalFromCheckIn } from '../constants/checkInHandoff';
import { bindCheckInWristbands } from './check-in-wristbands';
import { wristbandLabel, wristbandPreferenceLabel } from './skirmesh-wristbands';
import './AdminFieldCheckIn.css';
import './skirmesh-wristbands.css';

const path = '/api/game-day-check-in';
const sides = { camo: 'Camo', solid: 'Solid' };
const memberships = {
  active: 'Membership active',
  expired: 'Membership expired',
  'waiver-only': 'Waiver only',
  unconfirmed: 'Membership unconfirmed',
  guest: 'Walk-on',
};
const classifications = { a: 'A Tier', b: 'B Tier', c: 'C Tier', d: 'D Tier', unrated: 'Unrated' };
const fieldDate = new Intl.DateTimeFormat('en-US', { weekday: 'long', month: 'long', day: 'numeric', timeZone: 'UTC' });
const countFormat = new Intl.NumberFormat('en-US');

function classificationLabel(player) {
  return classifications[player.classificationBand] || 'Classification unavailable';
}

function lookupInput(raw) {
  const value = raw.trim();
  const token = readScannedMemberCard(value);
  if (token) return { cardToken: token };
  const profileId = readScannedPlayerProfile(value);
  if (profileId && /^[A-Za-z0-9_-]{10,128}$/.test(profileId)) return { playerId: profileId };
  const barcodeId = /^\]C[01](.*)$/.exec(value)?.[1];
  if (barcodeId !== undefined) {
    if (isLegacyCardName(barcodeId)) return { barcodeValue: barcodeId };
    if (/^[A-Za-z0-9_-]{10,128}$/.test(barcodeId)) return { playerId: barcodeId };
    throw new Error('Scan the member card again or enter a player name or ID.');
  }
  if (/^https?:/i.test(value)) throw new Error('Enter a USAW membership card link or search by player name or ID.');
  if (value.length < 2 || value.length > 128) throw new Error('Enter 2–128 characters from a player name or ID.');
  return { query: value };
}

function putResult(board, data) {
  if (board?.date && data.date < board.date) return board;
  const { date, counts, balance, classifications } = data;
  const sameDay = date === board?.date;
  const rosterVersion = data.rosterVersion ?? (sameDay ? board.rosterVersion : undefined);
  const previousPlayers = sameDay && rosterVersion === board.rosterVersion ? board.players : [];
  // Compact lookups may reuse the visible roster, but swap candidates and their
  // active totals must come from the same full snapshot.
  const fullRoster = Array.isArray(data.players) && data.players.length === counts?.total;
  const current = !fullRoster && sameDay && rosterVersion === board?.rosterVersion ? board : null;
  return { date, counts, balance, classifications, rosterVersion, fullRoster, players: data.players ?? previousPlayers,
    swapVersion: fullRoster ? data.swapVersion : null, swapLocked: data.swapLocked === true,
    undoSwap: fullRoster ? data.undoSwap : null,
    wristbands: data.wristbands,
    playingCounts: data.playingCounts || current?.playingCounts,
    playingBalance: data.playingBalance || current?.playingBalance,
    playingClassifications: data.playingClassifications || current?.playingClassifications,
  };
}

function invalidateSwapRoster(board) {
  return board?.fullRoster ? { ...board, fullRoster: false } : board;
}

function assignmentMessage({ outcome, player }) {
  const { displayName, side } = player;
  if (outcome === 'reassigned') return `${displayName} moved to ${sides[side]}.`;
  if (outcome === 'updated' && player.membershipStatus === 'guest') return `Walk-on experience saved for ${displayName}.`;
  if (outcome === 'updated') return `Team balance estimate updated for ${displayName}.`;
  if (outcome === 'already-checked-in') return `${displayName} is already checked in as ${sides[side]}.`;
  return `${displayName} checked in as ${sides[side]}.`;
}

const checkInSections = [
  ['admin-checkin-waiting', 'Finish later'],
  ['admin-checkin-arrivals', 'Arriving groups'],
  ['skirmesh-wristband-title', 'Wristbands'],
  ['admin-checkin-roster', 'Roster'],
  ['admin-checkin-talent', 'Team balance'],
];

const swapMessages = {
  empty: 'Both teams need players in the round to compare swaps.',
  balanced: 'Strength totals and Objective Player counts are already even or within one.',
  'no-swap': 'No eligible pair would improve team balance right now.',
  unavailable: 'Refresh the check-in roster to compare swaps with complete, current player data.',
};

function SwapChange({ before, after }) {
  return <td>{countFormat.format(before)} → <strong>{countFormat.format(after)}</strong></td>;
}

function SwapAction({ camo, solid, disabled, onSwap, undoId }) {
  const dialog = useRef(null);
  const [reviewing, setReviewing] = useState(false);
  useEffect(() => {
    if (!reviewing) return;
    const el = dialog.current;
    if (el.showModal) el.showModal();
    else el.open = true;
    return () => el.close?.();
  }, [reviewing]);

  return <>
    <button type="button" className="btn btn-outline-primary admin-checkin__swap-action"
      disabled={disabled || reviewing} aria-haspopup="dialog"
      aria-label={undoId ? undefined : `Swap players · ${camo.displayName} and ${solid.displayName}`}
      aria-describedby={undoId ? 'swap-undo-pair' : undefined} onClick={() => setReviewing(true)}>
      {undoId ? 'Undo swap' : 'Swap players'}
    </button>
    {reviewing && !disabled && <dialog ref={dialog} className="admin-checkin__swap-review"
      aria-labelledby="swap-review-heading" aria-describedby="swap-review-moves" onCancel={() => setReviewing(false)}>
      <h3 id="swap-review-heading">{undoId ? 'Undo the last swap?' : 'Swap both players?'}</h3>
      <div id="swap-review-moves">
        <strong>{camo.displayName}</strong> · Camo → Solid<br />
        <strong>{solid.displayName}</strong> · Solid → Camo
      </div>
      <div className="admin-checkin__buttons">
        <button type="button" className="btn btn-outline-secondary" onClick={() => setReviewing(false)}>Cancel</button>
        <button type="button" className="btn btn-primary" onClick={() => {
          setReviewing(false);
          onSwap(camo, solid, undoId);
        }}>{undoId ? 'Confirm undo' : 'Confirm swap'}</button>
      </div>
    </dialog>}
  </>;
}

function UndoSwap({ board, updating, onSwap }) {
  if (!board?.fullRoster || !board.date || !board.rosterVersion || !board.undoSwap) return null;
  const { id, camoId, solidId } = board.undoSwap;
  if (![id, camoId, solidId].every(value => typeof value === 'string' && value.trim()) || camoId === solidId) return null;

  // The saved pair identifies original teams. Review both moves from their current teams.
  const pair = board.players.filter(player => player.playerId === solidId || player.playerId === camoId);
  const camo = pair.find(player => player.playerId === solidId);
  const solid = pair.find(player => player.playerId === camoId);
  if (pair.length !== 2 || camo?.side !== 'camo' || solid?.side !== 'solid' ||
      board.players.some(player => player.buddyId === camoId || player.buddyId === solidId) ||
      pair.some(player => typeof player.displayName !== 'string' || !player.displayName.trim() ||
        !Number.isSafeInteger(player.revision) || player.revision < 1 ||
        player.sittingOut || player.grouped || player.groupEntryId || player.buddyId)) return null;

  const disabled = updating || board.swapLocked;
  const reviewKey = JSON.stringify([board.date, board.rosterVersion, id, disabled,
    camoId, solidId, camo.revision, solid.revision, camo.displayName, solid.displayName]);
  return (
    <div className="admin-checkin__undo">
      <div id="swap-undo-pair">
        <strong>Last swap</strong>
        <div>Undo returns {solid.displayName} to Camo and {camo.displayName} to Solid.</div>
        {board.swapLocked && <span>Undo is available between rounds.</span>}
      </div>
      <SwapAction key={reviewKey} camo={camo} solid={solid} undoId={id} onSwap={onSwap} disabled={disabled} />
    </div>
  );
}

function SuggestedSwaps({ board, updating, onSwap }) {
  const [open, setOpen] = useState(false);
  const preview = useMemo(() => open && !updating && board?.fullRoster ? suggestTeamSwaps(board) : null,
    [open, updating, board]);

  const enabled = Boolean(board?.date && board.rosterVersion && board.swapVersion && !board.swapLocked);

  return (
    <details className="admin-checkin__explanation admin-checkin__swaps" onToggle={event => setOpen(event.currentTarget.open)}>
      <summary>Suggested swaps</summary>
      {open && <>
        <p>Only active players without a group or Battle Buddy are eligible. Each swap keeps team sizes the same.</p>
        {preview?.status === 'ready' ? <>
          {enabled ? <p><strong>Choose just one pair.</strong> Review both moves before confirming. The roster and suggestions update together.</p>
            : <p role="status">{board.swapLocked ? 'Swaps are paused while a round is in progress.' : 'Refresh the roster to enable swaps.'}</p>}
          <p>Swaps favor improving both gaps. If no pair improves both, a better Objective Player split can move
            strength up to 0.5 percentage points farther from 50/50.</p>
          <ol aria-label="Ranked swap options">
            {preview.suggestions.slice(0, 3).map(({ camo, solid, after }, index) => (
              <li key={camo.playerId + ':' + solid.playerId}>
                <h3>Option {index + 1}</h3>
                <div>Camo · <strong>{camo.displayName}</strong> → Solid</div>
                <div>Solid · <strong>{solid.displayName}</strong> → Camo</div>
                <table>
                  <caption><span className="visually-hidden">Option {index + 1}. </span>Before → after</caption>
                  <thead><tr><th scope="col">Team</th><th scope="col">Strength (pts)</th><th scope="col">Objective Players</th></tr></thead>
                  <tbody>
                    {Object.entries(sides).map(([side, name]) => (
                      <tr key={side}>
                        <th scope="row">{name}</th>
                        <SwapChange before={preview.before[side].strength} after={after[side].strength} />
                        <SwapChange before={preview.before[side].objectivePlayers} after={after[side].objectivePlayers} />
                      </tr>
                    ))}
                  </tbody>
                </table>
                {/* A changed roster or revision closes the dialog before a new pair can be confirmed. */}
                <SwapAction key={[board.date, board.rosterVersion, board.swapVersion, camo.revision, solid.revision, enabled].join(':')}
                  camo={camo} solid={solid} onSwap={onSwap} disabled={!enabled || !camo.revision || !solid.revision} />
              </li>
            ))}
          </ol>
        </> : <p role="status">{updating ? 'Updating the roster…' : swapMessages[preview?.status] || swapMessages.unavailable}</p>}
      </>}
    </details>
  );
}

function TeamTalent({ board, updating, rosterError, onSwap, swapNotice }) {
  const showNotice = swapNotice && swapNotice.date === board?.date &&
    (!swapNotice.swapVersion || swapNotice.swapVersion === board.swapVersion) &&
    (swapNotice.swapId === undefined || swapNotice.swapId === (board.undoSwap?.id ?? null));
  const counts = board?.playingCounts || board?.counts;
  const balance = board?.playingBalance ?? board?.balance;
  const tiers = board?.playingClassifications || board?.classifications;
  const totalStrength = (balance?.camo?.strength ?? 0) + (balance?.solid?.strength ?? 0);
  const camoShare = totalStrength > 0 ? Math.round(balance.camo.strength / totalStrength * 100) : null;
  return (
    <section aria-labelledby="admin-checkin-talent">
      <div className="admin-checkin__heading">
        <h2 id="admin-checkin-talent" tabIndex={-1}>Team talent</h2>
        <span>{board?.counts?.total ?? '—'} checked in</span>
      </div>
      {board?.playingCounts && <p>{counts.total} playing · {board.counts.total - counts.total} sitting out this round</p>}
      <div className="admin-checkin__teams">
        {Object.entries(sides).map(([side, name]) => {
          const share = camoShare === null ? null : side === 'camo' ? camoShare : 100 - camoShare;
          const objectivePlayers = balance?.[side]?.objectivePlayers;
          const validObjectives = Number.isSafeInteger(objectivePlayers) && objectivePlayers >= 0
            && Number.isSafeInteger(counts?.[side]) && objectivePlayers <= counts[side];
          const tierCounts = tiers?.[side];
          const unverified = tierCounts ? counts[side] - Object.values(tierCounts).reduce((total, count) => total + count, 0) : 0;
          return (
            <section className="admin-checkin__team" data-side={side} key={side}>
              <div className="admin-checkin__heading">
                <h3>{name}</h3>
                <span>{counts?.[side] ?? '—'} {counts?.[side] === 1 ? 'player' : 'players'}</span>
              </div>
              <output className="admin-checkin__objective-count" aria-label={`${name} Objective Players playing this round`}>
                <span>Objective Players</span> <strong>{validObjectives ? objectivePlayers : '—'}</strong>
              </output>
              <span>Estimated strength share {share === null ? '—' : `${share}%`}</span>
              <progress aria-label={`${name} estimated strength share`} value={share ?? 0} max={100} />
              <dl>
                {Object.entries(classifications).map(([level, label]) => (
                  <div key={level} data-talent={level}>
                    <dt>{label}</dt><dd>{tierCounts?.[level] ?? '—'}</dd>
                  </div>
                ))}
              </dl>
              {unverified > 0 && <p className="admin-checkin__hint admin-checkin__unverified">
                {unverified} {unverified === 1 ? 'player' : 'players'} without a verified tier
              </p>}
            </section>
          );
        })}
      </div>
      {showNotice && <p role={swapNotice.error ? 'alert' : 'status'}
        className={swapNotice.error ? 'alert alert-danger' : 'admin-checkin__status'}>{swapNotice.message}</p>}
      {!rosterError && <UndoSwap board={board} updating={updating} onSwap={onSwap} />}
      <SuggestedSwaps board={rosterError ? null : board} updating={updating} onSwap={onSwap} />
      <details className="admin-checkin__explanation">
        <summary>How team balance works</summary>
        <p>
          Logged wins and losses count toward a player’s classification. Unrated has 0 logged games.
          D Tier covers 1–99, C Tier 100–199, B Tier 200–299, and A Tier 300 or more.
        </p>
        <p>
          The strength estimate uses games played, lifetime and recent results, confirmed MVP awards and verified USAW Skirmesh
          objective and support play when available. Short records carry less weight. Staff can estimate experience for new players.
        </p>
        <p><strong>Objective Player</strong> · {objectiveCriteria} Wins and losses do not affect this tag.</p>
        <p>
          Team counts exclude players sitting out. The desk keeps groups and Battle Buddies together when possible.
          Otherwise, it suggests the smaller team first. When teams are the same size, it suggests placing incoming
          Objective Players on the side with fewer Objective Players.
        </p>
        <p>
          If those counts don’t decide the side, the desk compares strength and experience, then considers
          the player’s preference when both teams are close.
          Staff choose the final side. Suggestions only move players after staff confirm a swap.
        </p>
      </details>
    </section>
  );
}

function rosterPlayerLabel(player) {
  if (player.membershipStatus === 'guest') {
    const experience = groupExperienceLabels[player.experienceBand] || groupExperienceLabels.unrated;
    return `Walk-on · Experience: ${experience}`;
  }
  return `${memberships[player.membershipStatus] || memberships.unconfirmed} · ${classificationLabel(player)}`;
}

function PlayerRows({ players, onSelect, checkedIn, disabled, rowActions }) {
  return (
    <ul className="admin-checkin__players" aria-label={checkedIn ? 'Checked-in players' : 'Matching players'}>
      {players.map(player => (
        <li key={player.playerId}>
          <button className="admin-checkin__player-select" type="button" disabled={disabled} onClick={() => onSelect({ playerId: player.playerId })}>
            <span>
              <strong>{player.displayName}</strong>
              <ObjectivePlayerTag player={player} />
              <small>{checkedIn ? rosterPlayerLabel(player) : player.membershipStatus === 'guest' ? 'Walk-on · ' + sides[player.side] : player.playerId}</small>
              {checkedIn && player.sittingOut && <small>Sitting out this round</small>}
              {checkedIn && player.buddyName && <small>Battle Buddy · {player.buddyName}</small>}
              <WaiverStatus status={player.waiverStatus ?? 'unavailable'} />
            </span>
            <span className={checkedIn ? 'admin-checkin__pill' : undefined} data-side={checkedIn ? player.side : undefined} aria-hidden={checkedIn ? undefined : true}>
              {checkedIn ? sides[player.side] : '›'}
            </span>
          </button>
          {rowActions?.(player)}
        </li>
      ))}
    </ul>
  );
}

function savedRentalLink(player, date) {
  return player && sides[player.side] && player.waiverStatus === 'signed'
    ? checkInRentalLink(player.playerId, date) : null;
}

function deskSide(side) {
  return side === 'camo' ? 'Yellow / Camo' : 'Blue / Solid';
}

function admissionTime(stamp) {
  const value = Date.parse(stamp);
  return Number.isFinite(value) ? ' at ' + new Intl.DateTimeFormat('en-US', {
    timeZone: 'America/Los_Angeles', hour: 'numeric', minute: '2-digit',
  }).format(value) : '';
}

function MembershipWarning({ warning, onReview, disabled, confirmed, onConfirm, group }) {
  const { matches, unavailable } = warning;
  const title = matches.length ? 'Active membership found' : 'Check membership manually';
  const heading = useRef(null);
  useEffect(() => { if (!group) heading.current?.focus(); }, [warning, group]);
  return <section className="alert alert-warning mt-3" aria-label={title}>
    <h4 className="h5" tabIndex={-1} ref={heading}>{title}</h4>
    {matches.length > 0 && <p>Check the player’s name and member card. A walk-on check-in won’t count toward their member stats.</p>}
    {matches.map(({ playerId, displayName, legalName, guestName }, index) =>
      <div key={index} className="mb-2 text-break">
        <strong>{guestName}</strong> may be {legalName || displayName} · ID ending {playerId.slice(-5)}
        <div><button type="button" className="btn btn-primary mt-1 text-break" disabled={disabled}
          onClick={() => onReview(playerId)}>Review member · {displayName}</button></div>
      </div>)}
    {unavailable && <p>USAW couldn’t verify every membership. Check member cards or search the directory before continuing.</p>}
    <label className="admin-checkin__rental-option">
      <input type="checkbox" disabled={disabled || !warning.confirmation} checked={confirmed}
        onChange={event => onConfirm(event.target.checked)} />
      {group ? 'I verified the selected walk-ons should be guests' : 'I verified this player should be a walk-on'}
    </label>
  </section>;
}

function GroupMembershipReview({ review, onClose }) {
  const dialog = useRef(null);
  const [confirmed, setConfirmed] = useState(false);
  useEffect(() => {
    const el = dialog.current;
    if (el.showModal) el.showModal();
    else el.open = true;
    return () => el.close?.();
  }, []);
  return <dialog ref={dialog} aria-label="Review group memberships" onCancel={() => onClose()}
    className="border rounded p-3" style={{ maxWidth: 'min(32rem, 95vw)', maxHeight: '90vh', overflowY: 'auto' }}>
    <button type="button" className="btn btn-outline-secondary" onClick={() => onClose()}>Cancel</button>
    <MembershipWarning group warning={review.warning} confirmed={confirmed} onConfirm={setConfirmed}
      onReview={playerId => onClose({ playerId })} />
    <button type="button" className="btn btn-primary" disabled={!confirmed}
      onClick={() => onClose({ confirmed: true })}>Continue group check-in · {sides[review.side]}</button>
  </dialog>;
}

function SelectedPlayer({ player, date, suggestion, projectedCounts, working, rentalRequested, onRentalChange, onAssessment, onPreference, onAssign, request, onWaiver, onRetry, onRename, onNext, onRound, onPause, rapid, nextStop, wristbandAction, packageAction, children, needsConfirmation }) {
  const { side, membershipStatus, experienceBand, assignedExperienceBand, canSetExperience, gamesLogged } = player;
  const heading = useRef(null);
  useEffect(() => { heading.current?.focus(); }, [player.playerId]);
  const oppositeSide = side === 'camo' ? 'solid' : 'camo';
  const choices = side ? [oppositeSide] : Object.keys(sides);
  const bandPlan = !side && wristbandPreferenceLabel(player);
  const rentalLink = savedRentalLink(player, date);
  const renewLink = membershipStatus === 'expired' && renewalFromCheckIn(player.playerId, date);
  const membership = memberships[membershipStatus] || memberships.unconfirmed;
  const ratingChanged = experienceBand !== (assignedExperienceBand || 'unrated');
  return (
    <section className="admin-checkin__selection admin-checkin__participant" aria-labelledby="admin-checkin-selection">
      <h3 id="admin-checkin-selection" tabIndex={-1} ref={heading}>{player.displayName}</h3>
      <div className="admin-checkin__badges">
        <span className="admin-checkin__pill" data-membership={membershipStatus}>{membership}</span>
        <span className="admin-checkin__pill" data-side={side || undefined}>
          {side ? `Checked in · ${sides[side]}` : 'Awaiting check-in'}
        </span>
        <WaiverStatus status={player.waiverStatus ?? 'unavailable'} />
        <ObjectivePlayerTag player={player} />
        {bandPlan && <span className="admin-checkin__pill">Wristband · {bandPlan}</span>}
        <span className="admin-checkin__pill">{membershipStatus === 'guest' && 'Logged-game tier · '}{classificationLabel(player)}</span>
        {Number.isSafeInteger(gamesLogged) && <span className="admin-checkin__hint">
          {countFormat.format(gamesLogged)} {gamesLogged === 1 ? 'game' : 'games'} logged
        </span>}
      </div>
      {membershipStatus !== 'guest' && Number.isSafeInteger(player.wins) && Number.isSafeInteger(player.losses) &&
        <dl className="admin-checkin__record" aria-label="Official game record">
          <PlayerRecordRates wins={player.wins} losses={player.losses} />
        </dl>}
      {children}
      {membershipStatus === 'guest' && <details className="admin-checkin__edit-name" key={player.playerId + player.displayName}><summary>Edit walk-on name</summary>
        <form className="admin-checkin__form" onSubmit={event => { event.preventDefault(); onRename(event.currentTarget.elements.displayName.value.trim()); }}>
          <label>Walk-on name or callsign<input name="displayName" defaultValue={player.displayName} minLength={2} maxLength={80} required readOnly={working} /></label>
          <button type="submit" className="btn btn-secondary" disabled={working}>Save walk-on name</button>
        </form></details>}
      {membershipStatus !== 'guest' && <p className="admin-checkin__id">{player.playerId}</p>}
      {player.waiverStatus !== 'signed' && <div id="admin-checkin-selected-waiver">
        <button type="button" className="btn btn-outline-secondary" onClick={onRetry} disabled={working}>Retry waiver check</button>
        {!side && <button type="button" className="btn btn-outline-primary" disabled={working} onClick={onPause}>Finish later</button>}
        <StaffWaiverPicker request={request} name={membershipStatus === 'guest' ? player.displayName : player.legalName || ''} disabled={working} onChoose={onWaiver} />
      </div>}
      {canSetExperience && (
        <label className="admin-checkin__rating" htmlFor="admin-checkin-rating">
          {membershipStatus === 'guest' ? 'Walk-on experience' : 'Team balance estimate'}
          <select id="admin-checkin-rating" value={experienceBand || 'unrated'} disabled={working} onChange={event => onAssessment(event.target.value)}>
            {Object.entries(groupExperienceLabels).map(([band, label]) => <option value={band} key={band}>{label}</option>)}
          </select>
        </label>
      )}
      {!side && <label className="admin-checkin__rating">
        Preferred side
        <select value={player.preferredSide || ''} disabled={working} onChange={event => onPreference(event.target.value)}>
          <option value="">Either side</option>
          <option value="camo">Camo (yellow)</option>
          <option value="solid">Solid (blue)</option>
        </select>
      </label>}
      {(!side || player.sittingOut) && <p className="admin-checkin__suggestion" aria-live="polite">
        {player.sittingOut ? 'Sitting out this round. Today’s check-in is saved.' : suggestion
          ? `Suggested side · ${sides[suggestion.side]} · ${placementReasonLabels[suggestion.reason]}` : 'Staff can choose either side.'}
        {projectedCounts && <small className="admin-checkin__projection">After check-in · Camo {projectedCounts.camo} · Solid {projectedCounts.solid}</small>}
      </p>}
      {membershipStatus !== 'active' && <p className="admin-checkin__hint">Confirm admission at the desk. Check-in does not take payment.</p>}
      {renewLink && !working && <p><a className="btn btn-outline-primary" href={renewLink}>Renew this membership</a></p>}
      {!side && <fieldset className="admin-checkin__package" aria-describedby="admin-checkin-package-contents">
        <legend>Rental package?</legend>
        <p id="admin-checkin-package-contents">Rental gun, vest with 2 magazines and a loader, and mask.</p>
        <div>
          {[true, false].map(yes => <label key={String(yes)}>
            <input type="radio" name="check-in-package" value={yes ? 'standard' : 'none'} disabled={working}
              checked={rentalRequested === yes} onChange={() => onRentalChange(yes)} />
            <span>{yes ? 'Yes' : 'No'}</span>
          </label>)}
        </div>
        {player.rentalIntent === 'requested' && <small>Gear requested on the party checklist. No keeps that request.</small>}
        {player.rentalIntent === 'bringing' && <small>Party checklist says bringing own gear.</small>}
        {rentalRequested && <small>Check-in sends the package to Rental Pick Up.</small>}
      </fieldset>}
      {side && <p className="admin-checkin__destination">{deskSide(side)}{admissionTime(player.checkedInAt)}{nextStop && <> · Next stop · <strong>{nextStop}</strong></>}</p>}
      {side && wristbandAction}
      <div className="admin-checkin__buttons admin-checkin__decisions">
        <div className={side ? 'admin-checkin__move' : 'admin-checkin__team-actions'}>
          {choices.map(choice => (
          <button className={`btn btn-${side ? 'outline-primary' : 'primary'}`} type="button" data-team-choice={!side ? choice : undefined} key={choice} disabled={working || needsConfirmation || (!side && player.waiverStatus !== 'signed')} onClick={() => onAssign(choice)}>
            {side ? (player.buddyName ? 'Move both buddies to ' : 'Move to ') : 'Check in as '}{rapid && !side ? deskSide(choice) : sides[choice]}
          </button>
          ))}
        </div>
        {packageAction}
        {rentalLink && !working && <><a className="btn btn-outline-primary" href={rentalLink}>Open rental form</a>{' '}
          <a className="btn btn-outline-primary" href={checkInRentalLink(player.playerId, date, true, false, 'return')}>Swaps &amp; returns</a></>}

        {side && <button type="button" className="btn btn-outline-primary" disabled={working} onClick={onRound}>Round status &amp; Battle Buddy</button>}
        <button type="button" className={side ? 'btn btn-primary' : 'btn btn-outline-secondary'} disabled={working} onClick={onNext}>{side ? 'Check in next player' : 'Back to search'}</button>
        {side && canSetExperience && ratingChanged && (
          <button type="button" className="btn btn-primary" disabled={working} onClick={() => onAssign(side)}>{membershipStatus === 'guest' ? 'Save experience' : 'Save balance estimate'}</button>
        )}
      </div>
    </section>
  );
}

export default function AdminFieldCheckIn({ request }) {
  const [board, setBoard] = useState(null);
  const bandRoot = useRef(null);
  const bandDesk = useRef(null);
  const [bands, setBands] = useState(null);
  const [rapidPlayer, setRapidPlayer] = useState(null);
  const [selected, setSelected] = useState(null);
  const [rentalRequested, setRentalRequested] = useState(false);
  const [matches, setMatches] = useState([]);
  const [entryMode, setEntryMode] = useState('member');
  const [walkOnWaiverQuery, setWalkOnWaiverQuery] = useState(null);
  const [working, setWorking] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [groupWorking, setGroupWorking] = useState(false);
  const [groupReview, setGroupReview] = useState(null);
  const [checkInRevision, setCheckInRevision] = useState(0);
  const [rosterError, setRosterError] = useState('');
  const [status, setStatus] = useState('');
  const [error, setError] = useState('');
  const [clearConfirmation, setClearConfirmation] = useState(null);
  const [rosterEdit, setRosterEdit] = useState(null);
  const [rosterNotice, setRosterNotice] = useState('');
  const [swapNotice, setSwapNotice] = useState(null);
  const arrival = useRef({ rapid: false, holdId: null });
  const [pausedTicket, setPausedTicket] = useState(null);
  const [roundTarget, setRoundTarget] = useState(null);
  const roundHeading = useRef(null);
  const roundTrigger = useRef(null);
  useEffect(() => { if (roundTarget) roundHeading.current?.focus(); }, [roundTarget]);
  const rosterTrigger = useRef(null);
  const rosterHeading = useRef(null);
  const lifecycle = useRef(null);
  const pendingReturn = useRef(checkInSelection(window.location.search));
  const operation = useRef(null);
  const refreshCall = useRef(null);
  const generation = useRef(0);
  const memberInput = useRef(null);
  const guestInput = useRef(null);
  const clearTrigger = useRef(null);
  const cancelClear = useRef(null);
  const restoreClearFocus = useRef(false);

  const refreshRoster = useCallback(async () => {
    const signal = lifecycle.current?.signal;
    if (!signal || signal.aborted || refreshCall.current || operation.current) return;
    const call = {};
    refreshCall.current = call;
    const sequence = ++generation.current;
    setRefreshing(true);
    setRosterError('');
    try {
      const data = await request(path, { signal });
      if (!signal.aborted && sequence === generation.current) {
        setBoard(current => putResult(current, data));
        setSelected(current => {
          if (!current || current.date !== data.date) return current;
          const admitted = data.players?.find(row => row.playerId === current.player.playerId);
          if (!sides[admitted?.side]) return current;
          if (current.player.side) {
            // A verified result can change the tag without a roster revision.
            if (current.player.objectivePlayer === admitted.objectivePlayer) return current;
            return { ...current, player: { ...current.player, objectivePlayer: admitted.objectivePlayer } };
          }
          return {
            ...current, admittedAtAnotherDesk: true, rosterVersion: data.rosterVersion,
            player: { ...current.player, ...admitted, objectivePlayer: admitted.objectivePlayer, assignedExperienceBand: admitted.experienceBand },
          };
        });
      }
    } catch (failure) {
      if (!signal.aborted && sequence === generation.current) {
        setBoard(invalidateSwapRoster);
        setRosterError(failure.message || 'Roster could not be loaded.');
      }
    } finally {
      if (refreshCall.current === call) {
        refreshCall.current = null;
        if (!signal.aborted) setRefreshing(false);
      }
    }
  }, [request]);

  useEffect(() => {
    const controller = new AbortController();
    lifecycle.current = controller;
    bandDesk.current = bindCheckInWristbands(bandRoot.current, { request, signal: controller.signal, onChange: setBands });
    void refreshRoster();
    const poll = window.setInterval(() => { if (!document.hidden) void refreshRoster(); }, 15000);
    return () => {
      controller.abort();
      window.clearInterval(poll);
      refreshCall.current = null;
      operation.current = null;
    };
  }, [refreshRoster, request]);

  useEffect(() => { bandDesk.current?.update(board); }, [board]);

  // Armory changes don't advance roster revisions. Update a reopened player
  // and the last rapid scan from a fresh full roster, never a compact lookup.
  useEffect(() => {
    const visit = selected || rapidPlayer;
    if (working || !board?.fullRoster || !visit?.player.side || !visit.player.checkedInAt || visit.date !== board.date) return;
    const row = board.players.find(player => player.playerId === visit.player.playerId);
    if (row?.checkedInAt !== visit.player.checkedInAt) {
      if (selected) setSelected(null);
      else setRapidPlayer(null);
      setStatus('This check-in changed. Look up the player again.');
    } else if (visit.player.rentalStatus !== row.rentalStatus) {
      if (selected) setSelected({ ...visit, nextStop: null, admittedAtAnotherDesk: false,
        player: { ...visit.player, rentalStatus: row.rentalStatus } });
      else setRapidPlayer({ ...visit, player: row });
      setStatus('Rental status updated for ' + row.displayName + '.');
    }
  }, [board, selected, rapidPlayer, working]);

  useEffect(() => {
    if (working) return;
    if (selected && board?.date && selected.date < board.date) {
      setSelected(null);
      setStatus('A new field day has started. Look up the player again.');
    } else if (selected?.rosterVersion && board?.rosterVersion && selected.rosterVersion !== board.rosterVersion) {
      setSelected(null);
      setStatus('The roster changed. Look up the player again.');
    } else if (selected?.player.side && board?.fullRoster && (board.swapVersion || board.undoSwap !== undefined) &&
        !board.players.some(row => row.playerId === selected.player.playerId && row.side === selected.player.side)) {
      // Another desk may have swapped this player without resetting the field day.
      setSelected(null);
      setStatus('This player’s assignment changed. Select them again from the roster.');
    }
  }, [board, selected, working]);

  useEffect(() => {
    if (working || !rosterEdit || !board) return;
    const current = board.players.find(row => row.playerId === rosterEdit.player.playerId);
    if (board.date !== rosterEdit.date || board.rosterVersion !== rosterEdit.rosterVersion || current?.revision !== rosterEdit.player.revision) {
      setRosterEdit(null);
      setRosterNotice('This check-in changed. Review the current roster before editing.');
    }
  }, [board, rosterEdit, working]);

  useEffect(() => {
    if (!rosterEdit && !working && rosterTrigger.current) {
      const trigger = rosterTrigger.current;
      rosterTrigger.current = null;
      (trigger.isConnected ? trigger : rosterHeading.current)?.focus({ preventScroll: true });
    }
  }, [rosterEdit, working]);

  useEffect(() => {
    if (working) return;
    if (clearConfirmation) {
      cancelClear.current?.focus({ preventScroll: true });
    } else if (restoreClearFocus.current) {
      restoreClearFocus.current = false;
      (clearTrigger.current ?? memberInput.current)?.focus({ preventScroll: true });
    }
  }, [clearConfirmation, working]);

  async function run(work) {
    const signal = lifecycle.current?.signal;
    if (!signal || signal.aborted || operation.current) return;
    const current = {};
    operation.current = current;
    ++generation.current;
    setWorking(true);
    setError('');
    try {
      await work(signal);
    } catch (failure) {
      if (!signal.aborted) setError(failure.message || 'The check-in could not be saved. Try again.');
    } finally {
      if (operation.current === current) {
        operation.current = null;
        if (!signal.aborted) setWorking(false);
      }
    }
  }

  // A handoff only selects a record. The live roster supplies the date and staff authorization.
  useEffect(() => {
    const target = pendingReturn.current;
    if (!target || !board?.date) return;
    pendingReturn.current = null;
    if (target.date !== board.date) {
      setError('This check-in link is for a different field day. Scan or search for the player for today.');
      return;
    }
    void run(signal => loadLookup(signal, { playerId: target.playerId }, false, target.date, target.playerId));
    // Consume the incoming player once after the authoritative field day loads.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [board?.date]);

  useEffect(() => {
    if (!selected || (selected.player.membershipStatus === 'guest' && !selected.player.side)) return;
    const { date, player: { playerId } } = selected;
    const restore = event => {
      if (event.persisted) void run(signal => loadLookup(signal, { playerId }, false, date, playerId));
    };
    window.addEventListener('pageshow', restore);
    return () => window.removeEventListener('pageshow', restore);
    // The read uses this selected player and the current staff request exclusively.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selected, request]);

  function clearReturnSelection() {
    pendingReturn.current = null;
    const url = new URL(window.location.href);
    if (!checkInSelection(url.search)) return;
    url.searchParams.delete('player');
    url.searchParams.delete('date');
    window.history.replaceState(window.history.state, '', url.pathname + url.search + url.hash);
  }

  function resetLookup() {
    arrival.current = { rapid: false, holdId: null };
    setRapidPlayer(null);
    clearReturnSelection();
    setRentalRequested(false);
    setSelected(null);
    setMatches([]);
    setWalkOnWaiverQuery(null);
    setStatus('');
    setError('');
  }

  async function loadLookup(signal, input, guest, expectedGroupDate, expectedPlayerId) {
    setRapidPlayer(null);
    setWalkOnWaiverQuery(null);
    setSelected(null);
    setMatches([]);
    setStatus(guest ? 'Checking today’s walk-on roster…' : 'Looking up the player…');
    try {
      const data = await request(path, {
        method: 'POST', signal,
        body: guest ? { action: 'guestPreview', ...input, ...(input.waiverRef && arrival.current.holdId && { holdId: arrival.current.holdId }) } : { action: 'lookup', includeBalance: true, ...input },
      });
      if (signal.aborted) return;
      if (expectedPlayerId && (data.date !== expectedGroupDate || data.player?.playerId !== expectedPlayerId)) {
        throw new Error('This player could not be confirmed for this field day. Scan or search for the player again.');
      }
      if (expectedGroupDate && data.date !== expectedGroupDate) throw new Error('The field day changed. Find the group again before checking in.');
      if (data.counts && data.balance) setBoard(current => putResult(current, data));
      else if (data.player) setBoard(invalidateSwapRoster);
      if (data.player) {
        if (arrival.current.rapid && data.player.side) {
          resetLookup();
          setRapidPlayer({ player: data.player, date: data.date, rosterVersion: data.rosterVersion });
          setStatus(data.player.displayName + ' already checked in · ' + deskSide(data.player.side) + admissionTime(data.player.checkedInAt) + '. Ready for the next card.');
          return;
        }
        if (data.player.membershipStatus !== 'active') arrival.current.rapid = false;
        setEntryMode(data.player.membershipStatus === 'guest' ? 'walk-in' : 'member');
        const memberWarning = guest && !data.player.side && data.memberWarning;
        setSelected({ date: data.date, rosterVersion: data.rosterVersion, player: data.player, memberWarning,
          preferredSide: arrival.current.preferredSide, experienceEdited: guest && input.experienceBand !== undefined });
        setStatus(data.player.side ? 'This player is already checked in.' : memberWarning ? 'Review membership before check-in.'
          : data.player.waiverStatus === 'signed' ? 'Choose a side to check in.' : 'Verify the player’s signed waiver below.');
      } else if (data.matches?.length) {
        setMatches(data.matches);
        setStatus(data.directoryUnavailable ? 'Showing today’s walk-ons. Account search is temporarily unavailable.' : 'Select the matching player.');
      } else {
        if (input.query) setWalkOnWaiverQuery(input.query);
        setStatus(input.query ? 'No matching player account. Choose a signed waiver below for a walk-on.' : 'No matching player. Check the name or use Find a waiver for a walk-on.');
      }
    } catch (failure) {
      if (!signal.aborted) {
        if (failure.status === 409 && failure.data?.counts && failure.data?.players) {
          setBoard(current => putResult(current, failure.data));
        }
        setStatus('');
      }
      throw failure;
    }
  }

  function lookup(input, guest = false, expectedGroupDate, withRental = false, desk = null) {
    if (clearConfirmation || rosterEdit || operation.current) return;
    if (!input.playerId || input.playerId !== checkInSelection(window.location.search)?.playerId) clearReturnSelection();
    arrival.current = desk || { rapid: input.deskScan === true, holdId: null };
    setRentalRequested(withRental);
    void run(signal => loadLookup(signal, input, guest, expectedGroupDate));
  }

  function verifySelected(waiverRef) {
    if (!selected || clearConfirmation) return;
    const { player, date, rosterVersion } = selected;
    if (player.side && waiverRef) {
      void run(async signal => {
        setStatus('Verifying the waiver for ' + player.displayName + '…');
        try {
          const result = await request(path, { method: 'POST', signal, body: {
            action: 'linkPlayerWaiver', playerId: player.playerId, date, rosterVersion, revision: player.revision, waiverRef,
          } });
          if (signal.aborted) return;
          applyAssignment(result, player);
          setCheckInRevision(value => value + 1);
          setStatus('Waiver linked to ' + player.displayName + '.');
        } catch (failure) {
          if (!signal.aborted) {
            setStatus('');
            if (failure.status === 409) await loadLookup(signal, { playerId: player.playerId }, false);
          }
          throw failure;
        }
      });
      return;
    }
    const proof = waiverRef || player.waiverRef;
    const isNewGuest = !player.side && player.membershipStatus === 'guest';
    lookup({
      ...(isNewGuest ? { displayName: player.displayName } : { playerId: player.playerId }),
      ...(isNewGuest && selected.experienceEdited ? { experienceBand: player.experienceBand } : {}),
      ...(!player.side && proof ? { waiverRef: proof } : {}),
    }, isNewGuest, undefined, rentalRequested, { ...arrival.current, preferredSide: selected.preferredSide });
  }

  function pauseVisit() {
    if (!selected || selected.player.side) return;
    const { date, player } = selected;
    const desk = arrival.current;
    void run(async signal => {
      if (!desk.holdId) desk.holdId = crypto.randomUUID();
      const result = await request(path, { method: 'POST', signal, body: {
        action: 'pauseDesk', date, holdId: desk.holdId, displayName: player.displayName,
        ...(player.membershipStatus !== 'guest' && { playerId: player.playerId }),
        experienceBand: player.experienceBand || 'unrated', needsRental: rentalRequested,
      } });
      if (signal.aborted) return;
      nextPlayer();
      setPausedTicket({ id: result.id });
      setStatus(player.displayName + ' is in Finish later. Show them their waiver QR below.');
    });
  }

  function resumeVisit(row) {
    const guest = !row.playerId;
    lookup({ ...(guest ? { displayName: row.displayName, experienceBand: row.experienceBand } : { playerId: row.playerId }),
      ...(row.waiverRef && { waiverRef: row.waiverRef }) }, guest, undefined, row.needsRental, { rapid: false, holdId: row.id });
  }

  function reviewMember(playerId) {
    const { player, date, preferredSide } = selected;
    // Standard member lookup revalidates the waiver. A guest's waiting ticket
    // and walk-on confirmation must never authorize a different account.
    lookup({ playerId, ...(player.waiverStatus === 'signed' && player.waiverRef && { waiverRef: player.waiverRef }) },
      false, date, rentalRequested, { rapid: false, holdId: null, preferredSide });
  }

  // Keep the group selection locked while staff review this exact admission.
  // Only an affirmative choice can retry it, with the original roster version.
  const groupRequest = useCallback(async (url, options) => {
    const { body, signal } = options || {};
    if (url !== path || !['arriveGroup', 'assignGroup'].includes(body?.action)) return request(url, options);
    let attempt = body;
    for (;;) {
      try {
        return await request(url, { ...options, body: attempt });
      } catch (failure) {
        const warning = failure.data?.memberWarning;
        if (signal.aborted || failure.status !== 409 || !warning || attempt.memberConfirmation === warning.confirmation) throw failure;
        const confirmed = await new Promise(resolve => {
          const cancel = () => resolve(false);
          signal.addEventListener('abort', cancel, { once: true });
          setGroupReview({ warning, date: body.date, side: body.side, finish: value => {
            signal.removeEventListener('abort', cancel);
            resolve(value);
          } });
        });
        if (!confirmed || signal.aborted) {
          throw Object.assign(new Error('Group check-in paused. Review the selected guests before continuing.'), { cancelled: true });
        }
        attempt = { ...body, memberConfirmation: warning.confirmation };
      }
    }
  }, [request]);

  function applyAssignment(data, player, nextStop) {
    if (data.counts && data.players) setBoard(current => putResult(current, data));
    else setBoard(invalidateSwapRoster);
    if (data.player) {
      setSelected({
        date: data.date,
        rosterVersion: data.rosterVersion,
        nextStop,
        player: {
          canSetExperience: player.canSetExperience, experienceOptions: player.experienceOptions, ...data.player,
          assignedBalanceScore: data.player.balanceScore, assignedExperienceBand: data.player.experienceBand,
          assignedClassificationBand: data.player.classificationBand ?? null,
        },
      });
    }
  }

  function renameWalkOn(displayName) {
    if (!selected || selected.player.membershipStatus !== 'guest' || clearConfirmation) return;
    const { player, date, rosterVersion } = selected;
    if (!player.side) {
      lookup({ displayName, ...(player.waiverRef && { waiverRef: player.waiverRef }),
        ...(selected.experienceEdited && { experienceBand: player.experienceBand }) },
      true, date, rentalRequested, { ...arrival.current, preferredSide: selected.preferredSide });
      return;
    }
    void run(async signal => {
      try {
        const data = await request(path, { method: 'POST', signal, body: { action: 'renameWalkOn', playerId: player.playerId,
          displayName, date, rosterVersion, revision: player.revision } });
        if (signal.aborted) return;
        applyAssignment(data, player);
        setCheckInRevision(value => value + 1);
        setStatus('Walk-on name saved.');
      } catch (failure) {
        if (!signal.aborted && failure.status === 409) await loadLookup(signal, { playerId: player.playerId }, false);
        throw failure;
      }
    });
  }

  function focusEntry(mode, options) {
    // Reveal the field during the tap so iPad Safari can open its keyboard.
    if (mode !== entryMode) flushSync(() => setEntryMode(mode));
    (mode === 'member' ? memberInput : guestInput).current?.focus(options);
  }

  function chooseEntry(mode) {
    if (checkInLocked || operation.current) return;
    if (mode !== entryMode) resetLookup();
    focusEntry(mode);
  }

  function nextPlayer() {
    resetLookup();
    memberInput.current.value = '';
    if (guestInput.current) guestInput.current.value = '';
    focusEntry('member');
  }

  function assign(side) {
    if (!selected || clearConfirmation || needsConfirmation) return;
    const { player, date, rosterVersion } = selected;
    if (!player.side && player.waiverStatus !== 'signed') return;
    const newGuest = player.membershipStatus === 'guest' && !player.side;
    const action = player.side ? 'reassign' : newGuest ? 'guestCheckIn' : 'checkIn';
    void run(async signal => {
      setStatus('Saving the check-in…');
      try {
        const data = await request(path, {
          method: 'POST', signal,
          body: {
            action, date, side,
            ...(!player.side && rentalRequested && { needsRental: true, rentalPackage: 'standard' }),
            ...(!player.side && arrival.current.holdId && { holdId: arrival.current.holdId }),
            ...(!player.side && arrival.current.rapid && player.membershipStatus === 'active' && { rapid: true }),
            ...(!player.side && player.waiverRef ? { waiverRef: player.waiverRef } : {}),
            ...(rosterVersion ? { rosterVersion } : {}),
            ...(newGuest ? { displayName: player.displayName } : { playerId: player.playerId, revision: player.revision }),
            ...(newGuest && selected.memberConfirmation && { memberConfirmation: selected.memberConfirmation }),
            ...(player.canSetExperience && (!newGuest || selected.experienceEdited) ? { experienceBand: player.experienceBand } : {}),
          },
        });
        if (signal.aborted) return;
        const requested = !player.side && rentalRequested;
        const queued = requested && data.outcome === 'checked-in' && data.rentalPackage === 'standard';
        const nextStop = player.side || data.outcome === 'already-checked-in' || (requested && !queued) ? null
          : queued || player.rentalIntent === 'requested' ? 'Rental Pick Up' : 'Barracks for briefing';
        const message = assignmentMessage(data) + (queued ? ' Package sent to Rental Pick Up.'
          : requested ? ' Package unconfirmed. Check Rental Pick Up before issuing gear.' : '');
        applyAssignment(data, player, nextStop);
        setCheckInRevision(value => value + 1);
        setStatus(message);
        if (arrival.current.rapid && data.player?.side) {
          nextPlayer();
          setRapidPlayer({ player: data.player, date: data.date, rosterVersion: data.rosterVersion });
          setStatus(message + ' ' + deskSide(data.player.side) + admissionTime(data.player.checkedInAt)
            + (nextStop && !requested ? ' · Next stop · ' + nextStop : '') + '. Ready for the next card.');
          return;
        }
        const input = player.membershipStatus === 'guest' ? guestInput.current : memberInput.current;
        if (input) {
          input.value = '';
          if (window.matchMedia?.('(pointer:fine)').matches) input.focus({ preventScroll: true });
        }
      } catch (failure) {
        if (!signal.aborted) {
          if (newGuest && failure.status === 409 && failure.data?.memberWarning) {
            setSelected({ ...selected, memberWarning: failure.data.memberWarning, memberConfirmation: null });
            setStatus('Review membership before check-in.');
            return;
          }
          if (rosterVersion && failure.data?.rosterVersion && failure.data.rosterVersion !== rosterVersion) {
            if (failure.data.counts && failure.data.players) setBoard(current => putResult(current, failure.data));
            setSelected(null);
          } else if (failure.data?.player) {
            applyAssignment(failure.data, player);
          }
          setStatus('');
        }
        throw failure;
      }
    });
  }

  async function swapPlayers(camo, solid, undoId) {
    if (operation.current || checkInLocked || roundTarget || !board?.fullRoster || board.swapLocked) return;
    const { date, rosterVersion, swapVersion } = board;
    if (undoId ? board.undoSwap?.id !== undoId : !swapVersion) return;
    const body = undoId ? { action: 'undoSwap', date, rosterVersion, swapId: undoId, confirmed: true } : {
      action: 'swapPlayers', date, rosterVersion, swapVersion, confirmed: true,
      camoId: camo.playerId, camoRevision: camo.revision, solidId: solid.playerId, solidRevision: solid.revision,
    };
    const unverified = `Could not verify the ${undoId ? 'undo' : 'swap'}. Check the current teams before trying again.`;
    let needsRefresh = false;
    await run(async signal => {
      setSwapNotice({ date, message: undoId ? 'Restoring both players…' : 'Swapping both players…' });
      const affected = player => player && [camo.playerId, solid.playerId].includes(player.playerId);
      if (affected(selected?.player) || affected(rapidPlayer?.player)) resetLookup();
      setMatches([]);
      try {
        const data = await request(path, { method: 'POST', signal, body });
        if (signal.aborted) return;
        if (data?.outcome !== (undoId ? 'swapUndone' : 'swapped') || data.date !== date || data.rosterVersion !== rosterVersion ||
            !Array.isArray(data.players) || data.players.length !== data.counts?.total || (undoId && data.undoSwap !== null) ||
            !data.players.some(row => row.playerId === camo.playerId && row.side === 'solid') ||
            !data.players.some(row => row.playerId === solid.playerId && row.side === 'camo')) {
          throw new Error(unverified);
        }
        setBoard(current => putResult(current, data));
        setCheckInRevision(value => value + 1);
        setSwapNotice({ date, swapVersion: data.swapVersion, swapId: data.undoSwap?.id ?? null,
          message: undoId ? `Swap undone. ${solid.displayName} returned to Camo. ${camo.displayName} returned to Solid.`
            : `${camo.displayName} moved to Solid. ${solid.displayName} moved to Camo.` });
      } catch (failure) {
        if (signal.aborted) return;
        const current = failure.data;
        if (failure.status === 409 && current?.counts && Array.isArray(current.players)) {
          setBoard(previous => putResult(previous, current));
        } else {
          setBoard(invalidateSwapRoster);
          needsRefresh = true;
        }
        setSwapNotice({ date: current?.date ?? date, error: true,
          message: failure.message || unverified });
      }
    });
    if (needsRefresh) void refreshRoster();
  }

  function acceptGroupBoard(result) {
    ++generation.current;
    setBoard(current => putResult(current, result));
  }

  function openClearConfirmation() {
    setRosterError('');
    setRosterNotice('');
    setClearConfirmation({ date: board.date, rosterVersion: board.rosterVersion });
  }

  function dismissClearConfirmation() {
    restoreClearFocus.current = true;
    setClearConfirmation(null);
  }

  function clearPlayers() {
    if (!clearConfirmation) return;
    void run(async signal => {
      setRosterError('');
      setStatus('');
      try {
        const data = await request(path, { method: 'POST', signal, body: { action: 'clearPlayers', ...clearConfirmation } });
        if (signal.aborted) return;
        setBoard(current => putResult(current, data));
        setSelected(null);
        setMatches([]);
        setWalkOnWaiverQuery(null);
        if (memberInput.current) memberInput.current.value = '';
        if (guestInput.current) guestInput.current.value = '';
        setClearConfirmation(null);
        setStatus(`Cleared ${countFormat.format(data.clearedCount)} ${data.clearedCount === 1 ? 'check-in' : 'check-ins'} for today.`);
        focusEntry('member', { preventScroll: true });
      } catch (failure) {
        if (signal.aborted) return;
        if (failure.data?.counts && failure.data?.players) setBoard(current => putResult(current, failure.data));
        setRosterError(failure.message || 'The check-ins could not be cleared. Refresh the roster and try again.');
        dismissClearConfirmation();
      }
    });
  }

  function openRosterEdit(action, player, trigger) {
    if (!board?.rosterVersion || operation.current || groupWorking || clearConfirmation) return;
    rosterTrigger.current = trigger;
    setRosterError('');
    setRosterNotice('');
    setRosterEdit({ action, player, date: board.date, rosterVersion: board.rosterVersion });
  }

  function saveRosterEdit(displayName) {
    if (!rosterEdit) return;
    const { action, player, date, rosterVersion } = rosterEdit;
    const removing = action === 'removePlayer';
    if (!removing && (displayName.length < 2 || displayName.length > 80)) {
      setRosterError('Enter a walk-on name or callsign of 2–80 characters.');
      return;
    }
    void run(async signal => {
      setRosterError('');
      try {
        const data = await request(path, { method: 'POST', signal, body: {
          action, date, playerId: player.playerId, rosterVersion, revision: player.revision,
          ...(!removing && { displayName }),
        } });
        if (signal.aborted) return;
        setRosterEdit(null);
        setBoard(current => putResult(current, data));
        setCheckInRevision(value => value + 1);
        setMatches(current => removing ? current.filter(row => row.playerId !== player.playerId) :
          current.map(row => row.playerId === player.playerId ? { ...row, displayName: data.player.displayName } : row));
        if (removing && checkInSelection(window.location.search)?.playerId === player.playerId) clearReturnSelection();
        if (selected?.player.playerId === player.playerId) {
          if (removing) {
            setSelected(null);
            setRentalRequested(false);
            setStatus('');
          } else applyAssignment(data, selected.player);
        } else if (removing && selected?.date === date && selected.rosterVersion === rosterVersion) {
          // Removing one player rotates the board version. Keep an unrelated,
          // still-current selection usable without asking staff to scan again.
          const row = data.players.find(entry => entry.playerId === selected.player.playerId);
          if (selected.player.side ? row?.revision === selected.player.revision : !row) {
            setSelected({ ...selected, rosterVersion: data.rosterVersion });
          }
        }
        setRosterNotice(removing ? `${player.displayName} removed from today’s check-in roster.` : `Walk-on name saved as ${data.player.displayName}.`);
      } catch (failure) {
        if (signal.aborted) return;
        if (failure.status === 409 || failure.status === 404) {
          setRosterEdit(null);
          if (failure.data?.players && failure.data.counts) setBoard(current => putResult(current, failure.data));
          if (selected?.player.playerId === player.playerId) { setSelected(null); setStatus(''); }
        }
        setRosterError(failure.message || 'Could not update this check-in. Refresh the roster and try again.');
      }
    });
  }

  function openRound(player, button) {
    if (working || groupWorking || clearConfirmation || rosterEdit) return;
    roundTrigger.current = button;
    setRoundTarget({ playerId: player.playerId, displayName: player.displayName, date: board.date });
  }

  function roundSaved(data) {
    setBoard(invalidateSwapRoster);
    const row = data.players?.find(player => player.playerId === selected?.player.playerId);
    if (row && selected.date === data.date) {
      setSelected({ ...selected, player: { ...selected.player, side: row.side, revision: row.revision, buddyName: row.buddyName, sittingOut: row.sittingOut } });
    }
    void refreshRoster();
  }

  function closeRound() {
    setRoundTarget(null);
    (roundTrigger.current?.isConnected ? roundTrigger.current : rosterHeading.current)?.focus();
  }

  function wristbandAction(player, locked = false) {
    const label = wristbandLabel(bands, player.playerId);
    return label && <button type="button" className="btn btn-outline-primary admin-checkin__wristband"
      aria-label={`Skirmesh wristband for ${player.displayName} · ${label}`}
      disabled={locked || checkInLocked} onClick={() => bandDesk.current?.open(player.playerId)}>
      Wristband · {label}
    </button>;
  }

  async function addRentalPackage(player, date, fromRoster) {
    if (checkInLocked || operation.current || date !== board?.date) return;
    const { playerId, checkedInAt, displayName } = player;
    const sameVisit = row => row?.playerId === playerId && row.checkedInAt === checkedInAt;
    const selectedHere = selected?.date === date && sameVisit(selected.player);
    const rapidHere = rapidPlayer?.date === date && sameVisit(rapidPlayer.player);
    let refresh = false;
    await run(async signal => {
      if (fromRoster) { setRosterError(''); setRosterNotice(''); }
      try {
        const data = await request(path, { method: 'POST', signal,
          body: { action: 'addRentalPackage', date, playerId, checkedInAt } });
        if (signal.aborted) return;
        if (data?.date !== date || !sameVisit(data) || data.rentalPackage !== 'standard') {
          throw new Error('Package unconfirmed. Check Rental Pick Up before trying again.');
        }
        const message = displayName + (data.alreadyRequested ? ' already has a package in Rental Pick Up.' : ' · Package sent to Rental Pick Up.');
        const queued = row => sameVisit(row) ? { ...row, rentalStatus: 'standard' } : row;
        setBoard(current => current?.date === date ? { ...current, players: current.players.map(queued) } : current);
        if (selectedHere) setSelected(current => current && { ...current, admittedAtAnotherDesk: false,
          nextStop: 'Rental Pick Up', player: queued(current.player) });
        if (rapidHere) setRapidPlayer(current => current && { ...current, player: queued(current.player) });
        if (selectedHere || rapidHere) setStatus(message);
      } catch (failure) {
        if (signal.aborted) return;
        refresh = true;
        if (fromRoster) setRosterNotice(failure.message || 'Package unconfirmed. Check Rental Pick Up.');
        else throw failure;
      }
    });
    if (refresh) void refreshRoster();
  }

  function packageAction(player, date, fromRoster = false) {
    if (!player?.side || !player.checkedInAt || !date) return null;
    if (player.rentalStatus === 'issued' || player.rentalStatus === 'standard') {
      return <span role="status" className="admin-checkin__package-state">{player.rentalStatus === 'issued'
        ? 'Gear picked up' : 'Package waiting at Rental Pick Up'}</span>;
    }
    if (!savedRentalLink(player, date)) return null;
    return <button type="button" className="btn btn-outline-primary admin-checkin__add-package"
      aria-label={fromRoster ? 'Add rental package for ' + player.displayName : undefined}
      disabled={checkInLocked || date !== board?.date} onClick={() => addRentalPackage(player, date, fromRoster)}>
      Add rental package
    </button>;
  }

  function rosterActions(player) {
    const editing = rosterEdit?.player.playerId === player.playerId;
    const disabled = checkInLocked || !board.rosterVersion;
    return <>
      <div className="admin-checkin__row-actions">
        {wristbandAction(player)}
        {packageAction(player, board.date, true)}
        <button type="button" className="btn btn-outline-primary" disabled={disabled} onClick={event => openRound(player, event.currentTarget)}
          aria-label={`Round status and Battle Buddy for ${player.displayName}`}>Round &amp; buddy</button>
        {player.membershipStatus === 'guest' && <button className="btn btn-outline-primary" type="button" disabled={disabled}
          aria-label={`Edit name for ${player.displayName}`} onClick={event => openRosterEdit('renameWalkOn', player, event.currentTarget)}>Edit name</button>}
        <button className="btn btn-outline-danger admin-checkin__clear-button" type="button" disabled={disabled}
          aria-label={`Remove ${player.displayName} from roster`} onClick={event => openRosterEdit('removePlayer', player, event.currentTarget)}>Remove</button>
      </div>
      {editing && (rosterEdit.action === 'removePlayer' ?
        <section aria-label="Confirm player removal" className="admin-checkin__clear-confirmation">
          <h3>Remove {rosterEdit.player.displayName} from today’s {sides[rosterEdit.player.side]} roster?</h3>
          <p>Any rental wristband stays checked out until staff record its return.</p>
          <div className="admin-checkin__buttons">
            <button type="button" className="btn btn-outline-secondary" autoFocus disabled={working} onClick={() => setRosterEdit(null)}>Cancel</button>
            <button type="button" className="btn btn-danger" disabled={working} onClick={() => saveRosterEdit()}>Confirm removal</button>
          </div>
        </section> :
        <form className="admin-checkin__form" onSubmit={event => {
          event.preventDefault(); saveRosterEdit(event.currentTarget.elements.displayName.value.trim());
        }}>
          <label>New walk-on name or callsign<input name="displayName" defaultValue={rosterEdit.player.displayName}
            minLength={2} maxLength={80} required autoFocus readOnly={working} /></label>
          <button type="submit" className="btn btn-primary" disabled={working}>Save name</button>
          <button type="button" className="btn btn-outline-secondary" disabled={working} onClick={() => setRosterEdit(null)}>Cancel</button>
        </form>)}
    </>;
  }

  function submitLookup(event) {
    event.preventDefault();
    try {
      lookup(lookupInput(memberInput.current.value));
    } catch (failure) {
      resetLookup();
      setError(failure.message);
    }
  }

  function updateAssessment(experienceBand) {
    setSelected(current => {
      const balanceScore = current?.player.experienceOptions?.[experienceBand];
      if (!Number.isFinite(balanceScore)) return current;
      return { ...current, experienceEdited: true, player: { ...current.player, experienceBand, balanceScore } };
    });
  }

  const players = board?.players ?? [];
  const checkInLocked = working || groupWorking || Boolean(clearConfirmation || rosterEdit);
  const warning = !selected?.player.side && selected?.memberWarning;
  const needsConfirmation = Boolean(warning && (!warning.confirmation || selected.memberConfirmation !== warning.confirmation));
  const canClear = Boolean(board?.rosterVersion && board.counts?.total > 0);
  const dateLabel = board?.date ? `${fieldDate.format(new Date(board.date + 'T00:00:00Z'))} · Pacific time` : 'Today at the field · Pacific time';
  const selectedRow = selected?.player.side && board?.players?.find(row => row.playerId === selected.player.playerId);
  const visibleSelection = selected && {
    ...selected.player,
    preferredSide: selected.preferredSide ?? selected.player.preferredSide,
    ...(selectedRow && {
      buddyName: selectedRow.buddyName, buddySide: selectedRow.buddySide, sittingOut: selectedRow.sittingOut,
    }),
  };
  const recommendation = selected?.date === board?.date && !visibleSelection?.side
    ? recommendCheckInPlacement(board, visibleSelection) : null;

  return (
    <div className="admin-checkin">
      <p className="admin-checkin__date">{dateLabel}</p>
      <div className="admin-checkin__columns">
        <section className="admin-checkin__card" aria-label="Player intake">
          <div className="admin-checkin__entry-actions" role="group" aria-label="Player check-in options">
            <button id="admin-checkin-find" type="button" aria-label="Find a member" aria-describedby="admin-checkin-find-hint"
              aria-pressed={entryMode === 'member'} aria-controls="admin-checkin-member-entry"
              disabled={checkInLocked} onClick={() => chooseEntry('member')}>
              <FontAwesomeIcon icon={faMagnifyingGlass} aria-hidden="true" />
              <strong>Find a member</strong>
              <small id="admin-checkin-find-hint">Search or scan an ID card</small>
            </button>
            <button id="admin-checkin-walk-on" type="button" aria-label="Create a walk-in" aria-describedby="admin-checkin-guest-hint"
              aria-pressed={entryMode === 'walk-in'} aria-controls="admin-checkin-guest-entry"
              disabled={checkInLocked} onClick={() => chooseEntry('walk-in')}>
              <FontAwesomeIcon icon={faUserPlus} aria-hidden="true" />
              <strong>Create a walk-in</strong>
              <small id="admin-checkin-guest-hint">Enter a name or callsign</small>
            </button>
          </div>
          <div id="admin-checkin-member-entry" hidden={entryMode !== 'member'}>
            <form className="admin-checkin__form admin-checkin__member-form" role="search" aria-label="Member search" onSubmit={submitLookup}>
              <label htmlFor="admin-checkin-player">
                Member name, ID or card link
                <input id="admin-checkin-player" ref={memberInput} type="search" enterKeyHint="search" maxLength={500} autoCapitalize="none" autoComplete="off" autoCorrect="off" spellCheck={false} required readOnly={checkInLocked} onChange={resetLookup} />
              </label>
              <button className="btn btn-primary" type="submit" disabled={checkInLocked}>Search members</button>
            </form>
          </div>
          <div id="admin-checkin-guest-entry" hidden={entryMode !== 'walk-in'}>
            <form className="admin-checkin__form" onSubmit={event => {
              event.preventDefault();
              lookup({ displayName: guestInput.current.value.trim() }, true);
            }}>
              <label htmlFor="admin-checkin-guest">
                Player name or callsign
                <input id="admin-checkin-guest" ref={guestInput} type="text" minLength={2} maxLength={80} autoComplete="off" required readOnly={checkInLocked}
                  onChange={resetLookup} />
              </label>
              <button className="btn btn-primary" type="submit" disabled={checkInLocked}>Continue</button>
              <button className="btn btn-outline-primary" type="button" disabled={checkInLocked}
                onClick={event => {
                  if (event.currentTarget.form.reportValidity()) lookup({ displayName: guestInput.current.value.trim() }, true, undefined, true);
                }}>Continue with rental</button>
            </form>
          </div>
          <div className="admin-checkin__scan-tools">
            {entryMode === 'member' && <StaffCardScanner verifyLegacyCards continuous disabled={checkInLocked} paused={Boolean(selected || matches.length || walkOnWaiverQuery !== null)}
              onScan={input => lookup({ ...input, deskScan: true })} />}
            {!selected && <button type="button" className="btn btn-outline-secondary admin-checkin__find-waiver" disabled={checkInLocked}
              aria-expanded={walkOnWaiverQuery !== null} aria-controls="admin-checkin-waiver-search"
              onClick={() => {
                const open = walkOnWaiverQuery === null;
                resetLookup();
                if (open) {
                  const field = entryMode === 'member' ? memberInput : guestInput;
                  setWalkOnWaiverQuery(field.current.value.trim());
                }
              }}>Find a waiver</button>}
          </div>
          {status && <p className="admin-checkin__status" role="status">{selected?.admittedAtAnotherDesk ? selected.player.displayName + ' was checked in at another desk.' : status}</p>}
          {rapidPlayer && status && !selected && rapidPlayer.date === board?.date &&
            rapidPlayer.rosterVersion === board?.rosterVersion && <div className="admin-checkin__buttons">
              {wristbandAction(rapidPlayer.player)}
              {packageAction(rapidPlayer.player, rapidPlayer.date)}
            </div>}
          {error && <p className="alert alert-danger" role="alert">{error}</p>}
          {matches.length > 0 && <><PlayerRows players={matches} onSelect={input => lookup({ ...input, ...(arrival.current.rapid && { deskScan: true }) })} disabled={checkInLocked} />
            <button className="btn btn-outline-secondary" type="button" disabled={checkInLocked} onClick={nextPlayer}>Back to search</button></>}
          {selected && <SelectedPlayer needsConfirmation={needsConfirmation} player={visibleSelection} date={selected.date} rentalRequested={rentalRequested} onRentalChange={setRentalRequested} suggestion={recommendation} projectedCounts={recommendation && projectedTeamCounts(board, recommendation.side, 1)} working={checkInLocked} request={request} onRound={event => openRound(selected.player, event.currentTarget)}
            wristbandAction={wristbandAction(visibleSelection)}
            packageAction={packageAction(visibleSelection, selected.date)}
            onPreference={preferredSide => setSelected(current => current && { ...current, preferredSide })}
            onPause={pauseVisit} rapid={arrival.current.rapid} nextStop={selected.nextStop} onWaiver={match => verifySelected(match.ref)} onRetry={() => verifySelected()} onAssessment={updateAssessment} onAssign={assign} onRename={renameWalkOn} onNext={nextPlayer}>
            {warning && <MembershipWarning warning={warning} onReview={reviewMember} disabled={checkInLocked} confirmed={!needsConfirmation}
              onConfirm={checked => {
                setSelected({ ...selected, memberConfirmation: checked ? warning.confirmation : null });
                setStatus(checked ? 'Walk-on confirmed. Verify the waiver and choose a side.' : 'Review membership before check-in.');
              }} />}
          </SelectedPlayer>}
          {walkOnWaiverQuery !== null && !selected && <section id="admin-checkin-waiver-search" aria-labelledby="admin-checkin-waiver-title">
            <h3 id="admin-checkin-waiver-title">Check in a walk-on by waiver</h3>
            <p>Choose the participant’s signed waiver to review their walk-on check-in.</p>
            <StaffWaiverPicker request={request} name={walkOnWaiverQuery} autoSearch focus disabled={checkInLocked}
              onChoose={match => lookup({ displayName: match.name, waiverRef: match.ref }, true)} />
          </section>}
          <FieldSectionLinks label="Check-in sections" items={checkInSections} />
          <DeskWaiting request={request} ticket={pausedTicket} disabled={checkInLocked} onResume={resumeVisit} revision={checkInRevision} />
          {groupReview && <GroupMembershipReview key={groupReview.warning.confirmation} review={groupReview}
            onClose={choice => {
              setGroupReview(null);
              groupReview.finish(choice?.confirmed);
              if (choice?.playerId) lookup({ playerId: choice.playerId }, false, groupReview.date);
            }} />}
          {/* A party gear request can be for individual items. Only the desk chooses a full package. */}
          <StaffGroupLookup request={groupRequest} board={board} onSelect={(input, guest, day) => lookup(input, guest, day)} disabled={working || Boolean(clearConfirmation || rosterEdit)}
            wristbandAction={wristbandAction}
            rosterVersion={board?.rosterVersion} checkInRevision={checkInRevision} onWorking={setGroupWorking}
            onBoardRead={acceptGroupBoard} onAssigned={result => {
              acceptGroupBoard(result);
              setSelected(null); setMatches([]); setWalkOnWaiverQuery(null); setStatus(''); setError('');
            }} />

        </section>
        <div className="admin-checkin__roster-column">
        <div ref={bandRoot} />
        <section className="admin-checkin__card" aria-labelledby="admin-checkin-roster">
          <div className="admin-checkin__heading">
            <h2 id="admin-checkin-roster" ref={rosterHeading} tabIndex={-1}>Check-in roster</h2>
            <div className="admin-checkin__buttons">
              <button className="btn btn-outline-primary" type="button" disabled={working || refreshing} onClick={refreshRoster}>Refresh</button>
              {canClear && (
                <button className="btn btn-outline-danger admin-checkin__clear-button" type="button" ref={clearTrigger}
                  disabled={checkInLocked} onClick={openClearConfirmation}>
                  Clear players
                </button>
              )}
            </div>
          </div>
          {roundTarget && board?.date === roundTarget.date && <section key={roundTarget.playerId} className="admin-checkin__selection" aria-labelledby="admin-round-selection">
            <h3 ref={roundHeading} tabIndex={-1} id="admin-round-selection">{roundTarget.displayName} · Round &amp; buddy</h3>
            <RoundParticipation request={request} playerId={roundTarget.playerId} onSaved={roundSaved} />
            <button type="button" className="btn btn-secondary" onClick={closeRound}>Close round controls</button>
          </section>}
          {clearConfirmation && (
            <section className="admin-checkin__clear-confirmation" aria-labelledby="admin-checkin-clear-title" aria-describedby="admin-checkin-clear-description">
              <h3 id="admin-checkin-clear-title">Clear today’s check-ins?</h3>
              <p id="admin-checkin-clear-description">Clear every Camo and Solid check-in for today and start over with an empty roster.</p>
              <p>Rental wristbands stay checked out until staff record their returns.</p>
              <div className="admin-checkin__buttons">
                <button className="btn btn-outline-secondary" type="button" ref={cancelClear}
                  disabled={working} onClick={dismissClearConfirmation}>
                  Cancel
                </button>
                <button className="btn btn-danger" type="button" disabled={working} onClick={clearPlayers}>
                  {working ? 'Clearing…' : 'Clear check-ins'}
                </button>
              </div>
            </section>
          )}
          {rosterError && <p className="alert alert-danger" role="alert">{rosterError}</p>}
          {rosterNotice && <p className="admin-checkin__status" role="status">{rosterNotice}</p>}
          {!board && !rosterError && <p role="status">Loading today’s roster…</p>}
          {board?.counts?.total === 0 && <p>No players have checked in today.</p>}
          {players.length < (board?.counts?.total ?? 0) && <p>Showing the latest {players.length} of {board.counts.total} check-ins.</p>}
          {players.length > 0 && <PlayerRows players={players} onSelect={lookup} checkedIn disabled={checkInLocked} rowActions={rosterActions} />}
        </section>
        </div>
      </div>
      <TeamTalent board={board} rosterError={rosterError} updating={checkInLocked || Boolean(roundTarget) || (refreshing && !board?.fullRoster)}
        onSwap={swapPlayers} swapNotice={swapNotice} />
      <MemberWaiverSync request={request} />
    </div>
  );
}
