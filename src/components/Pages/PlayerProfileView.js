import React, { useContext, useEffect, useRef, useState } from 'react';
import { Helmet } from 'react-helmet-async';
import { Link, useLocation, useSearchParams } from 'react-router-dom';
import { getDownloadURL } from 'firebase/storage';
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome';
import { faArrowLeft, faChevronRight, faPeopleGroup } from '@fortawesome/free-solid-svg-icons';

import defaultProfile from '../../assets/default.png';
import rankImages from '../constants/rankimgs';
import rankNames from '../constants/ranks';
import rankIncrements from '../constants/rankincrements';
import * as ROLES from '../constants/roles';
import { badgeById, getFeaturedBadgeDetails, getMyBadges, setFeaturedBadge } from '../constants/playerBadges';
import { getPlayerDisplayNames } from '../constants/playerDisplayNames';
import { playerIdPattern, requestPlayerExperience } from '../constants/playerExperience';
import { canEarnPrestige, profileRank, usePlayerPrestige } from '../constants/playerPrestige';
import { teamPagePath, usePlayerTeam, useTeamLogo } from '../constants/teamDirectory';
import SharePageLink from '../constants/SharePageLink';
import { AuthUserContext } from '../session';
import PlayerBadgeCollection from './PlayerBadgeCollection';
import BattleBadgeShowcase from './BattleBadgeShowcase';
import PlayerPrestige, { PrestigeEmblem } from './PlayerPrestige';
import PlayerMilestones from './PlayerMilestones';
import PlayerGameHistory from './PlayerGameHistory';
import PlayerRecordRates from './PlayerRecordRates';
import PlayerSkirmeshStats from './PlayerSkirmeshStats';
import './PlayerProfileView.css';

const sections = [
  { id: 'overview', label: 'Overview' },
  { id: 'progression', label: 'Progression' },
  { id: 'game-feed', label: 'Game history' },
  { id: 'milestones', label: 'Milestones' },
];

const numberFormat = new Intl.NumberFormat('en-US');
const dateFormat = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' });

function getBadge(id) {
  const badge = badgeById[id];
  return badge?.id === id ? badge : undefined;
}

function useProfileBadges(firebase, playerId, account, eligible) {
  const [record, setRecord] = useState(null);
  const [error, setError] = useState(null);
  const [feedback, setFeedback] = useState(null);
  const [saving, setSaving] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const request = useRef(null);

  useEffect(() => {
    if (!eligible || !playerId) return undefined;
    const controller = new AbortController();
    request.current = controller;
    const options = { signal: controller.signal };
    const result = account
      ? getMyBadges(firebase, options)
      : getFeaturedBadgeDetails([playerId], options).then(({ featured, featuredCounts }) => ({
          featuredBadgeId: featured[playerId],
          featuredEarnedCount: featuredCounts[playerId],
        }));
    result.then((data) => {
      if (!controller.signal.aborted) setRecord(data);
    }).catch((failure) => {
      if (!controller.signal.aborted) setError(failure);
    });
    return () => controller.abort();
  }, [account, attempt, eligible, firebase, playerId]);

  function retry() {
    setError(null);
    setRecord(null);
    setFeedback(null);
    setAttempt((value) => value + 1);
  }

  async function chooseBadge(badgeId) {
    const current = request.current;
    if (!account || !eligible || !current || current.signal.aborted || saving) return;
    setSaving(true);
    setFeedback(null);
    try {
      const { featuredBadgeId } = await setFeaturedBadge(firebase, badgeId);
      if (current.signal.aborted) return;
      setRecord((previous) => ({ ...previous, featuredBadgeId }));
      setFeedback({ message: featuredBadgeId ? 'Featured badge updated.' : 'Featured badge removed.' });
    } catch (failure) {
      if (!current.signal.aborted) {
        setFeedback({ error: true, message: failure.message || 'Could not save your selection. Try again.' });
      }
    } finally {
      if (!current.signal.aborted) setSaving(false);
    }
  }

  return { record, error, feedback, saving, retry, chooseBadge };
}

function count(value) {
  const number = Number(value);
  return Number.isFinite(number) ? number : 0;
}

function profileName(value) {
  if (typeof value !== 'string' || /\S+@\S+/.test(value)) return '';
  return value.normalize('NFC').trim().replace(/\s+/g, ' ');
}

function getGameDays(games) {
  return Object.entries(games || {}).map(([key, day]) => {
    const [year, month, date] = key.split('-').map(Number);
    // The match record stores the zero-based month from Date#getMonth.
    const time = Date.UTC(year, month, date);
    const wins = count(day?.wins);
    const losses = count(day?.losses);

    return {
      key,
      time,
      date: Number.isFinite(time) ? dateFormat.format(time) : key,
      wins,
      losses,
      points: wins * 10 + losses * 3,
    };
  }).sort((first, second) => (second.time || 0) - (first.time || 0));
}

function useProfileImage(firebase, playerId, hasProfilePicture) {
  const [image, setImage] = useState(null);

  useEffect(() => {
    if (!hasProfilePicture || !playerId) return undefined;

    let active = true;
    getDownloadURL(firebase.pictures(`${playerId}/profilepic.png`))
      .then((url) => { if (active) setImage({ playerId, url }); })
      .catch(() => { if (active) setImage(null); });

    return () => { active = false; };
  }, [firebase, playerId, hasProfilePicture]);

  return hasProfilePicture && image?.playerId === playerId ? image.url : defaultProfile;
}

function ProfileTeamCard({ firebase, team, publicTeam = false }) {
  const teamId = team.id.toLowerCase();
  const validId = !/[.#$[\]/]/.test(teamId);
  const { logo, clearLogo } = useTeamLogo(firebase, {
    id: validId && !publicTeam ? teamId : null,
    source: team.source,
    hasLogo: team.hasLogo,
    user: team.source === 'companion' ? firebase.auth?.currentUser : null,
  });

  return (
    <Link className="player-profile__team-card" to={teamPagePath(team)}>
      <span className="player-profile__team-logo">
        {logo ? <img src={logo} alt="" decoding="async" onError={clearLogo} />
          : <FontAwesomeIcon icon={faPeopleGroup} aria-hidden="true" />}
      </span>
      <span>
        <span className="player-profile__label">Team</span>
        <strong>{team.name}</strong>
      </span>
      <FontAwesomeIcon className="player-profile__team-arrow" icon={faChevronRight} aria-hidden="true" />
    </Link>
  );
}

export function ProfileState({ loading, missing }) {
  return (
    <main className="player-profile">
      <div className="player-profile__wrap player-profile__body">
        <section className="player-profile__panel player-profile__state" role={loading ? 'status' : undefined}>
          <h1>{loading ? 'Loading player profile…' : missing ? 'Player profile not found' : 'Player profile unavailable'}</h1>
          {!loading && (
            <Link className="player-profile__link" to="/leaderboard">
              <FontAwesomeIcon icon={faArrowLeft} aria-hidden="true" /> Back to leaderboard
            </Link>
          )}
        </section>
      </div>
    </main>
  );
}

function KnifeKillStat({ playerId }) {
  const [value, setValue] = useState('Loading…');
  useEffect(() => {
    if (!playerIdPattern.test(playerId)) {
      setValue('Unavailable');
      return;
    }
    const controller = new AbortController();
    requestPlayerExperience('/api/knife-kills?' + new URLSearchParams({ playerId }), controller.signal)
      .then(({ playerId: returnedId, total }) => {
        if (!controller.signal.aborted) {
          setValue(returnedId === playerId && Number.isSafeInteger(total) && total >= 0 ? total : 'Unavailable');
        }
      })
      .catch(() => { if (!controller.signal.aborted) setValue('Unavailable'); });
    return () => controller.abort();
  }, [playerId]);
  return <div>
    <dt>Knife kills</dt>
    <dd aria-live="polite">{typeof value === 'number' ? numberFormat.format(value) : <span className="player-profile__muted">{value}</span>}</dd>
  </div>;
}

function RankProgress({ points, rank, completedPrestiges, unavailable }) {
  if (unavailable) return <section className="player-profile__panel"><h2>Rank progress</h2><p role="status">{unavailable}</p></section>;
  const next = rank + 1;
  const hasNext = next < rankNames.length;
  const span = hasNext ? rankIncrements[next] - rankIncrements[rank] : 1;
  const earned = hasNext ? Math.min(span, Math.max(0, points - rankIncrements[rank])) : span;
  const remaining = span - earned;
  const caption = hasNext
    ? `${numberFormat.format(remaining)} ${remaining === 1 ? 'point' : 'points'} to ${rankNames[next]}`
    : 'Maximum rank reached';
  function endpoint(index, label) {
    return <div className="player-profile__rank-end">
      <span className="player-profile__label">{label}</span>
      {completedPrestiges > 0 ? <PrestigeEmblem count={completedPrestiges} /> :
        <img className="player-profile__progress-emblem" src={rankImages[index]} width="52" height="52" alt="" decoding="async" />}
      <strong>{rankNames[index]}</strong>
      {completedPrestiges > 0 && <small>Prestige {numberFormat.format(completedPrestiges)}</small>}
    </div>;
  }
  return <section className="player-profile__panel">
    <h2>Rank progress</h2>
    <div className="player-profile__rank-ends">
      {endpoint(rank, 'Current rank')}
      {hasNext ? endpoint(next, 'Next rank') : <strong className="player-profile__rank-cap">Highest rank reached</strong>}
    </div>
    <progress className="player-profile__progress" value={earned} max={span} aria-label="Rank progress"
      aria-valuetext={hasNext ? `${rankNames[rank]} to ${rankNames[next]}, ${earned} of ${span} points` : caption} />
    <div className="player-profile__progress-caption">
      <span>{Math.floor(earned / span * 100)}% complete</span><span>{caption}</span>
    </div>
  </section>;
}

function RankGroup({ title, start, end, currentRank }) {
  return (
    <section className="player-profile__panel">
      <h2>{title}</h2>
      <ol className="player-profile__rank-list" start={start + 1}>
        {rankNames.slice(start, end).map((name, offset) => {
          const index = start + offset;
          return (
            <li key={name} aria-current={index === currentRank ? 'true' : undefined}>
              <img src={rankImages[index]} alt="" loading="lazy" />
              <strong>{name}</strong>
              <span>{numberFormat.format(rankIncrements[index])} points</span>
              {index === currentRank && <span className="player-profile__current-rank">Current rank</span>}
            </li>
          );
        })}
      </ol>
    </section>
  );
}

function GameFeed({ games }) {
  const days = getGameDays(games);
  const earned = days.reduce((total, day) => total + day.points, 0);

  return (
    <section className="player-profile__panel">
      <div className="player-profile__panel-header">
        <h2>Game history</h2>
        {days.length > 0 && (
          <p className="player-profile__muted">
            {numberFormat.format(days.length)} {days.length === 1 ? 'game day' : 'game days'} · {numberFormat.format(earned)} points earned
          </p>
        )}
      </div>
      {days.length ? (
        <div className="player-profile__table-wrap">
          <table className="player-profile__table" aria-label="Game history">
            <thead>
              <tr>
                <th scope="col">Date</th>
                <th scope="col">Wins</th>
                <th scope="col">Losses</th>
                <th scope="col">Points</th>
              </tr>
            </thead>
            <tbody>
              {days.map((day) => (
                <tr key={day.key}>
                  <th scope="row">{day.date}</th>
                  <td>{numberFormat.format(day.wins)}</td>
                  <td>{numberFormat.format(day.losses)}</td>
                  <td>{numberFormat.format(day.points)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : <p className="player-profile__empty">Game results will appear here after they’re recorded.</p>}
    </section>
  );
}

export default function PlayerProfileView({ firebase, user, playerId, account = false, publicAlias = '', publicTeams = [] }) {
  const authUser = useContext(AuthUserContext);
  const [params] = useSearchParams();
  const { key: locationKey } = useLocation();
  const badgeHeading = useRef(null);
  const badgeEligible = !user.roles?.[ROLES.WAIVER];
  const canManageBadges = account && badgeEligible;
  const requestedSection = params.get('section');
  const linkedSection = badgeEligible && requestedSection === 'milestones' ? 'milestones'
    : canManageBadges && requestedSection === 'badges' ? 'badges' : 'overview';
  const [section, setSection] = useState(linkedSection);
  useEffect(() => { setSection(linkedSection); }, [linkedSection, playerId, locationKey]);
  const [nameRecord, setNameRecord] = useState(null);

  useEffect(() => {
    if (!account || !playerId) return undefined;
    const controller = new AbortController();
    getPlayerDisplayNames([playerId], { signal: controller.signal })
      .then((names) => {
        if (!controller.signal.aborted) setNameRecord({ playerId, name: names[playerId] });
      })
      .catch(() => {});
    return () => controller.abort();
  }, [account, playerId]);

  useEffect(() => {
    if (section === 'badges' && canManageBadges) badgeHeading.current?.focus();
  }, [canManageBadges, section]);

  const profileImage = useProfileImage(firebase, playerId, account && user.profilepic);
  const canManagePrestige = account && !user.roles?.[ROLES.WAIVER];
  const prestige = usePlayerPrestige(playerId, canManagePrestige ? firebase : undefined);
  const badges = useProfileBadges(firebase, playerId, canManageBadges, badgeEligible);
  const featuredBadge = getBadge(badges.record?.featuredBadgeId);
  const featuredEarnedCount = (canManageBadges
    ? badges.record?.awards?.find(award => award.badgeId === featuredBadge?.id)?.earnedCount
    : badges.record?.featuredEarnedCount) || 1;
  const featuredCountText = numberFormat.format(featuredEarnedCount);
  const profileSections = canManageBadges ? [...sections, { id: 'badges', label: 'Badges' }] : sections;
  const ownPublicProfile = !account && badgeEligible && authUser?.uid === playerId;

  function openBadges() {
    if (section === 'badges') badgeHeading.current?.focus();
    else setSection('badges');
  }

  const customName = nameRecord && nameRecord.playerId === playerId ? profileName(nameRecord.name) : '';
  // A public view must never recover a name from a private account object.
  // The public route supplies the alias selected by the standings service.
  const registeredName = account ? profileName(user.name) : '';
  const displayName = (account
    ? customName || profileName(user.username) || registeredName
    : profileName(publicAlias)) || 'USAW player';
  const showRegisteredName = account && registeredName && registeredName.toLowerCase() !== displayName.toLowerCase();
  const { team, status: teamStatus } = usePlayerTeam(account ? playerId : null, account ? user.team : null);
  const teamStatusText = teamStatus === 'loading' ? 'Checking team…'
    : teamStatus === 'error' ? 'Team unavailable' : 'Unaffiliated';
  const points = count(user.points);
  const completedPrestiges = prestige.record?.prestigeCount ?? 0;
  const wins = count(user.wins);
  const losses = count(user.losses);
  const rank = profileRank(points, prestige.record);
  const validPoints = (typeof user.points === 'number' || (typeof user.points === 'string' && user.points.trim() !== ''))
    && Number.isFinite(Number(user.points)) && Number(user.points) >= 0;
  const rankProgressUnavailable = (!validPoints && !completedPrestiges) || prestige.failed
    ? 'Rank progress is temporarily unavailable.' : !prestige.record ? 'Checking rank progress…' : null;
  const stats = [
    ['Points', points],
    ['Wins', wins],
    ['Losses', losses],
  ];
  const title = account && !customName ? 'US Airsoft Field: Account' : `US Airsoft Field: ${displayName} Profile`;

  return (
    <main className="player-profile" aria-labelledby="player-profile-title">
      <Helmet>
        <title>{title}</title>
        {!account && <meta property="og:title" content={title} />}
        {!account && <meta property="og:image" content={profileImage} />}
      </Helmet>
      <header className="player-profile__hero">
        <div className="player-profile__wrap">
          <nav className="player-profile__hero-nav" aria-label="Profile links">
            <Link className="player-profile__link" to="/leaderboard">
              <FontAwesomeIcon icon={faArrowLeft} aria-hidden="true" /> Leaderboard
            </Link>
            {badgeEligible && <Link className="player-profile__link" to={'/player-comparison?left=' + encodeURIComponent(playerId)}>Compare player</Link>}
            {account && !user.roles?.[ROLES.WAIVER] && (
              <Link className="player-profile__link" to="/profilesettings">Profile settings</Link>
            )}
            {!account && (
              <SharePageLink className="player-profile__link" title={title} label="Share profile" />
            )}
          </nav>
          <div className="player-profile__hero-grid">
            <img className="player-profile__avatar" src={profileImage} alt="" />
            <div className="player-profile__identity">
              <p className="player-profile__label">{account ? 'My profile' : 'Player profile'}</p>
              <h1 id="player-profile-title">{displayName}</h1>
              {showRegisteredName && <p className="player-profile__real-name">{registeredName}</p>}
              {team && <ProfileTeamCard key={`${team.source}:${team.id}`} firebase={firebase} team={team} />}
              {!account && publicTeams.map(item => (
                <ProfileTeamCard key={`${item.source}:${item.id}`} firebase={firebase} team={item} publicTeam />
              ))}
              {account && (!team || user.renewal) && (
                <dl className="player-profile__metadata">
                  {!team && <div><dt>Team</dt><dd>{teamStatusText}</dd></div>}
                  {account && user.renewal && <div><dt>Renewal</dt><dd>{user.renewal}</dd></div>}
                </dl>
              )}
            </div>
            <div className="player-profile__honors">
              <div className="player-profile__rank">
                {completedPrestiges > 0 ? <PrestigeEmblem count={completedPrestiges} /> : <img src={rankImages[rank]} alt="" />}
                <div>
                  <p className="player-profile__label">Current rank</p>
                  <strong>{rankNames[rank]}</strong>
                </div>
              </div>
              {completedPrestiges > 0 && (
                <div className="player-profile__prestige">
                  <span>Prestige {numberFormat.format(completedPrestiges)}</span>
                </div>
              )}
              {canManagePrestige && canEarnPrestige(prestige.record, points) && section !== 'progression' && (
                <button type="button" className="player-profile__link" onClick={() => setSection('progression')}>
                  Prestige available
                </button>
              )}
              {featuredBadge && (
                <div className="player-profile__featured-badge">
                  <span className="player-profile__featured-patch">
                    <img src={featuredBadge.artUrl} alt="" width="68" height="68" decoding="async" />
                    <span className="player-profile__featured-count">
                      <span aria-hidden="true">×{featuredCountText}</span>
                      <span className="visually-hidden">
                        Earned {featuredCountText} {featuredEarnedCount === 1 ? 'time' : 'times'}
                      </span>
                    </span>
                  </span>
                  <div>
                    <p className="player-profile__label">Featured badge</p>
                    <strong><Link to={`/virtual-patches?badge=${featuredBadge.id}`}>{featuredBadge.name}</Link></strong>
                  </div>
                </div>
              )}
              {canManageBadges && (
                <button type="button" className="player-profile__link" onClick={openBadges}>
                  {featuredBadge ? 'Change featured badge' : 'Choose featured badge'}
                </button>
              )}
              {ownPublicProfile && (
                <Link className="player-profile__link" to="/account?section=badges">Manage featured badge</Link>
              )}
            </div>
          </div>
          {badgeEligible && <BattleBadgeShowcase key={playerId} playerId={playerId} />}
        </div>
      </header>
      <div className="player-profile__wrap player-profile__body">
        <div
          className={`player-profile__sections${canManageBadges ? ' player-profile__sections--with-badges' : ''}`}
          role="group"
          aria-label="Profile sections"
        >
          {profileSections.map(({ id, label }) => (
            <button key={id} type="button" aria-pressed={section === id} onClick={() => setSection(id)}>
              {label}
            </button>
          ))}
        </div>
        {section === 'overview' && (
          <div className="player-profile__overview">
            <section className="player-profile__panel">
              <h2>Game record</h2>
              <dl className="player-profile__stats">
                {stats.map(([label, value]) => (
                  <div key={label}>
                    <dt>{label}</dt>
                    <dd>{typeof value === 'number' ? numberFormat.format(value) : value}</dd>
                  </div>
                ))}
                <PlayerRecordRates wins={wins} losses={losses} />
                {account && <div><dt>Free games</dt><dd>{numberFormat.format(count(user.freegames))}</dd></div>}
                {badgeEligible && <KnifeKillStat key={playerId} playerId={playerId} />}
              </dl>
            </section>
            <RankProgress points={points} rank={rank} completedPrestiges={completedPrestiges} unavailable={rankProgressUnavailable} />
            {badgeEligible && !user.accountRemovedAt && (
              <PlayerSkirmeshStats firebase={firebase} key={playerId} playerId={playerId} isOwner={authUser?.uid === playerId}
                startSetup={account && requestedSection === 'skirmesh'} />
            )}
          </div>
        )}
        <div className="player-profile__panels" hidden={section !== 'progression'}>
          {section === 'progression' && <RankProgress points={points} rank={rank} completedPrestiges={completedPrestiges} unavailable={rankProgressUnavailable} />}
          <PlayerPrestige
            key={playerId}
            firebase={firebase}
            playerId={playerId}
            lifetimePoints={points}
            prestige={prestige}
            canManage={canManagePrestige}
          />
          {section === 'progression' && (
            <>
              <RankGroup title="Enlisted ranks" start={0} end={12} currentRank={rank} />
              <RankGroup title="Officer ranks" start={12} end={rankNames.length} currentRank={rank} />
            </>
          )}
        </div>
        {section === 'game-feed' && (badgeEligible ? <PlayerGameHistory key={playerId} playerId={playerId} /> : <GameFeed games={user.games} />)}
        {section === 'milestones' && badgeEligible && <PlayerMilestones playerId={playerId} embedded />}
        {section === 'badges' && canManageBadges && (
          <PlayerBadgeCollection
            headingRef={badgeHeading}
            awards={badges.record?.awards || []}
            featuredBadgeId={featuredBadge?.id}
            loading={!badges.record && !badges.error}
            error={badges.error && (badges.error.message || 'Badge information is temporarily unavailable.')}
            membershipExpired={badges.error?.membershipStatus === 'expired'}
            onRetry={badges.retry}
            onFeature={badges.chooseBadge}
            saving={badges.saving}
            feedback={badges.feedback}
          />
        )}
      </div>
    </main>
  );
}
