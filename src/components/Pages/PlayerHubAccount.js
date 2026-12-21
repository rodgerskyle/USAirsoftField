import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { onValue } from 'firebase/database';

import { withFirebase } from '../Firebase';
import { getPlayerDisplayNames } from '../constants/playerDisplayNames';
import { WAIVER } from '../constants/roles';
import { profileRank, usePlayerPrestige } from '../constants/playerPrestige';
import { teamPagePath, usePlayerTeam } from '../constants/teamDirectory';
import rankImages from '../constants/rankimgs';
import rankNames from '../constants/ranks';
import { PrestigeEmblem } from './PlayerPrestige';
import MyGameDay from './MyGameDay';
import PlayerMissions from './PlayerMissions';
import PlayerBattleReports from './PlayerBattleReports';
import { PlayerRoundCard } from './RoundParticipation';
import { PlayerGameDayRecap } from './PlayerGameDayRecap';
import { getSkirmeshSummary } from './PlayerSkirmeshStats';

const numberFormat = new Intl.NumberFormat('en-US');

function readText(value) {
  return typeof value === 'string' ? value.trim() : '';
}

function count(value) {
  const number = Number(value);
  return Number.isFinite(number) ? number : 0;
}

function playerRecord(record) {
  if (!record || typeof record !== 'object' || Array.isArray(record) || record.accountRemovedAt) return null;
  return {
    name: readText(record.name),
    username: readText(record.username),
    team: readText(record.team),
    renewal: readText(record.renewal),
    // A staff sign-in can have roles and an Auth display name without a
    // player identity. Match the Companion's player check for private reads.
    hasPlayerName: Boolean(readText(record.name) || readText(record.username)),
    showSkirmesh: !record.roles?.[WAIVER],
    points: count(record.points),
    wins: count(record.wins),
    losses: count(record.losses),
  };
}

export function usePlayerAccount(firebase, { loadDisplayName = true } = {}) {
  const [account, setAccount] = useState(undefined);

  useEffect(() => {
    let stopRecord;
    let request;
    const stopAuth = firebase.auth.onAuthStateChanged(user => {
      stopRecord?.();
      request?.abort();
      if (!user) {
        setAccount(null);
        return;
      }

      request = new AbortController();
      const { signal } = request;
      const { uid } = user;
      setAccount({ uid, fallbackName: readText(user.displayName), loading: true });

      function update(fields) {
        if (signal.aborted || firebase.auth.currentUser?.uid !== uid) return;
        setAccount(previous => previous?.uid === uid ? { ...previous, ...fields } : previous);
      }

      stopRecord = onValue(firebase.user(uid), snapshot => {
        update({ record: playerRecord(snapshot.val()), loading: false });
      }, () => update({ record: null, loading: false }));
      if (loadDisplayName) {
        getPlayerDisplayNames([uid], { signal })
          .then(names => update({ displayName: readText(names[uid]) }))
          .catch(() => {});
      }
    });

    return () => {
      stopAuth();
      stopRecord?.();
      request?.abort();
    };
  }, [firebase, loadDisplayName]);

  // A transition between sessions must never display the previous player's card.
  return account && account.uid !== firebase.auth.currentUser?.uid ? undefined : account;
}

function SkirmeshStatus({ auth, uid }) {
  const [status, setStatus] = useState(auth.currentUser?.getIdToken ? '' : null);
  useEffect(() => {
    if (!auth.currentUser?.getIdToken) return;
    const request = new AbortController();
    getSkirmeshSummary(auth, uid, request.signal)
      .then(value => { if (!request.signal.aborted) setStatus(value); })
      .catch(() => { if (!request.signal.aborted) setStatus(null); });
    return () => request.abort();
  }, [auth, uid]);
  const label = status === 'saved' ? 'Callsign saved' : status === 'review' ? 'Check your callsign' :
    status === 'unlinked' ? 'No callsign saved' : status === null ? 'Status unavailable' : 'Checking…';
  return <div className="ph-player-meta ph-actions">
    <span aria-live="polite"><strong>Skirmesh</strong> · {label}</span>
    <Link className="ph-button ph-button-secondary" to="/account?section=skirmesh">
      {status === 'saved' ? 'View my Skirmesh stats' : status === 'review' ? 'Review callsign' : 'Set up Skirmesh'}
    </Link>
  </div>;
}

function PlayerCard({ account, auth }) {
  const { record } = account;
  const { record: prestige } = usePlayerPrestige(account.uid);
  const { team } = usePlayerTeam(record ? account.uid : null, record?.team);
  const displayName = account.displayName || record?.username || record?.name || account.fallbackName || 'USAW player';
  const rank = record ? profileRank(record.points, prestige) : 0;
  const winRate = record && record.wins + record.losses > 0
    ? Math.ceil(record.wins / (record.wins + record.losses) * 100) : 0;

  return (
    <section className="ph-account ph-player-card" aria-labelledby="player-account-heading">
      <div className="ph-player-identity">
        {record && <span className="ph-player-emblem">
          {prestige?.prestigeCount > 0 ? <PrestigeEmblem count={prestige.prestigeCount} /> : <img src={rankImages[rank]} alt="" />}
        </span>}
        <div>
          <p className="ph-kicker">Your player card</p>
          <h2 id="player-account-heading">{displayName}</h2>
          {record && <span className="ph-player-rank">{rankNames[rank]}</span>}
          {prestige?.prestigeCount > 0 && (
            <span className="ph-player-prestige">
              Prestige {numberFormat.format(prestige.prestigeCount)}
            </span>
          )}
        </div>
      </div>
      {record ? (
        <>
          <dl className="ph-player-stats">
            <div><dt>Points</dt><dd>{numberFormat.format(record.points)}</dd></div>
            <div className="ph-player-wins"><dt>Wins</dt><dd>{numberFormat.format(record.wins)}</dd></div>
            <div className="ph-player-losses"><dt>Losses</dt><dd>{numberFormat.format(record.losses)}</dd></div>
            <div><dt>Win rate</dt><dd>{winRate}%</dd></div>
          </dl>
          {(team || record.renewal) && (
            <dl className="ph-player-meta">
              {team && (
                <div>
                  <dt>Team</dt>
                  <dd>{team.source === 'companion' ? <Link to={teamPagePath(team)}>{team.name}</Link> : team.name}</dd>
                </div>
              )}
              {record.renewal && <div><dt>Membership renewal</dt><dd>{record.renewal}</dd></div>}
            </dl>
          )}
          {record.showSkirmesh && record.hasPlayerName && <SkirmeshStatus key={account.uid} uid={account.uid} auth={auth} />}
        </>
      ) : <p role="status">Your player stats are currently unavailable.</p>}
    </section>
  );
}

function PlayerHubAccount({ firebase }) {
  const account = usePlayerAccount(firebase);

  if (account === undefined || account?.loading) {
    return <section className="ph-account ph-account-loading" aria-label="Player account" role="status">Loading your player card…</section>;
  }
  if (account) return (
    <>
      {account.record?.showSkirmesh && firebase.auth.currentUser?.getIdToken && (
        account.record.hasPlayerName
          ? <React.Fragment key={'day-' + account.uid}>
            <MyGameDay auth={firebase.auth} uid={account.uid} />
            <PlayerMissions auth={firebase.auth} uid={account.uid} />
            <PlayerBattleReports auth={firebase.auth} uid={account.uid} />
          </React.Fragment>
          : <section className="ph-account" aria-labelledby="day-account-heading">
            <div>
              <h2 id="day-account-heading">My Game Day</h2>
              <p>Use a USAW player account with a name or username to see your team, wristband and rounds.</p>
            </div>
            <Link className="ph-button ph-button-secondary" to="/map">Field map</Link>
          </section>
      )}
      <PlayerCard account={account} auth={firebase.auth} />
      <PlayerRoundCard key={'round-' + account.uid} firebase={firebase} uid={account.uid} />
      <PlayerGameDayRecap key={account.uid} firebase={firebase} playerId={account.uid} />
    </>
  );

  return (
    <section className="ph-account" aria-labelledby="player-account-heading">
      <div>
        <p className="ph-kicker">USAW player account</p>
        <h2 id="player-account-heading">Your profile and membership</h2>
        <p>Sign in for My Game Day, your USAW player card and stats.</p>
      </div>
      <Link className="ph-button ph-button-primary" to="/login">Sign in</Link>
    </section>
  );
}

export default withFirebase(PlayerHubAccount);
