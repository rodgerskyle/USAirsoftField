import React, { useContext, useEffect, useRef, useState } from 'react';
import { Link, Navigate, useParams, useSearchParams } from 'react-router-dom';
import { publicProfile, publicStandings } from '../utils/publicStandings';
import { Helmet } from 'react-helmet-async';
import { Pagination } from '@mui/material';
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome';
import { faMagnifyingGlass, faTrophy } from '@fortawesome/free-solid-svg-icons';

import ranks from '../constants/ranks';
import rankImages from '../constants/rankimgs';
import SharePageLink from '../constants/SharePageLink';
import { badgeById } from '../constants/playerBadges';
import { profileRank } from '../constants/playerPrestige';
import { AuthUserContext } from '../session';
import LeaderboardTvDisplay from './LeaderboardTvDisplay';
import { PrestigeEmblem } from './PlayerPrestige';
import './leaderboard.css';

const FIRST_YEAR = 2021;
const MONTHS = [
    'January', 'February', 'March', 'April', 'May', 'June',
    'July', 'August', 'September', 'October', 'November', 'December',
];
const formatScore = new Intl.NumberFormat('en-US').format;

function profilePath(player) {
    return `/profilelookup/${encodeURIComponent(player.uid)}`;
}

function LeaderboardPlayer({ player, featuredBadge, prestige, readOnly }) {
    const rank = profileRank(player.careerPoints, prestige);
    const details = (
        <>
            <span className="field-lb-player-marks">
                <span className="field-lb-insignia">
                    {prestige?.prestigeCount > 0 ? <PrestigeEmblem count={prestige.prestigeCount} />
                        : <img src={rankImages[rank]} alt="" width="46" height="46" loading="lazy" />}
                </span>
                {featuredBadge && (
                    <img className="field-lb-featured-badge" loading="lazy" decoding="async" width="60" height="60"
                        src={featuredBadge.thumbUrl}
                        srcSet={`${featuredBadge.thumbUrl} 72w, ${featuredBadge.artUrl} 256w`}
                        sizes={readOnly ? 'clamp(40px, min(4vw, 7.5vh), 76px)' : '(max-width: 760px) 48px, 60px'}
                        alt={`Featured badge: ${featuredBadge.name}`}
                        title={featuredBadge.name} />
                )}
            </span>
            <span className="field-lb-player-details">
                <span>{player.name}</span>
                <span className="field-lb-player-progression">
                    <span>{ranks[rank]}</span>
                    {prestige && (
                        <span className="field-lb-prestige">
                            <span>Prestige {formatScore(prestige.prestigeCount)}</span>
                        </span>
                    )}
                </span>
            </span>
        </>
    );
    return readOnly
        ? <div className="field-lb-player">{details}</div>
        : <Link className="field-lb-player" to={profilePath(player)}>{details}</Link>;
}

function LeaderboardRows({ players, personalUid, readOnly }) {
    return (
        <tbody>
            {players.map(player => (
                <tr key={player.uid} className={player.uid === personalUid ? 'field-lb-own-row' : undefined}>
                    <td><span className="field-lb-place">#{player.position}</span></td>
                    <th scope="row">
                        <LeaderboardPlayer player={player} featuredBadge={badgeById[player.featuredBadgeId]}
                            prestige={player.prestigeCount === null ? null : player} readOnly={readOnly} />
                    </th>
                    <td className="field-lb-wins">{formatScore(player.wins)}</td>
                    <td className="field-lb-losses">{formatScore(player.losses)}</td>
                    <td className="field-lb-points">{formatScore(player.points)}</td>
                </tr>
            ))}
        </tbody>
    );
}

function LeaderboardTable({ playerBatches, personalUid, period, readOnly = false }) {
    return (
        <table className="field-lb-table">
            <caption className="visually-hidden">{period} player standings</caption>
            <thead>
                <tr>
                    <th scope="col">Place</th>
                    <th scope="col">Player</th>
                    <th scope="col" className="field-lb-wins">Wins</th>
                    <th scope="col" className="field-lb-losses">Losses</th>
                    <th scope="col">Points</th>
                </tr>
            </thead>
            {playerBatches.map((players, index) => (
                <LeaderboardRows key={index} players={players} personalUid={personalUid} readOnly={readOnly} />
            ))}
        </table>
    );
}

function Leaderboard() {
    const authUser = useContext(AuthUserContext);
    const { view: legacyView } = useParams();
    const [params, setParams] = useSearchParams();
    const presentation = params.get('display') === 'tv';
    const legacyMonthly = legacyView === 'query=monthly';
    const monthly = (params.get('view') ?? (legacyMonthly ? 'monthly' : 'all')) === 'monthly';
    const now = new Date();
    const [monthYear, monthNumber] = (params.get('month') ?? '').split('-').map(Number);
    const currentYear = monthYear >= FIRST_YEAR && monthYear <= now.getFullYear() && Number.isInteger(monthYear)
        ? monthYear : now.getFullYear();
    const currentMonth = monthNumber >= 1 && monthNumber <= MONTHS.length && Number.isInteger(monthNumber)
        ? monthNumber - 1 : now.getMonth();
    const period = monthly ? `${MONTHS[currentMonth]} ${currentYear}` : 'All time';
    const [board, setBoard] = useState(null);
    const [status, setStatus] = useState('loading');
    const [search, setSearch] = useState('');
    const [page, setPage] = useState(1);
    const [refresh, setRefresh] = useState(0);
    const [tvBatchCount, setTvBatchCount] = useState(1);
    const tvSwitch = useRef(null);
    const restoreSwitchFocus = useRef(false);

    useEffect(() => {
        if (restoreSwitchFocus.current) tvSwitch.current?.focus();
        restoreSwitchFocus.current = false;
    }, [presentation]);

    const monthKey = monthly ? currentYear + '-' + String(currentMonth + 1).padStart(2, '0') : '';
    const query = presentation ? '' : search.trim();
    const currentUid = !presentation && !authUser?.roles?.WAIVER ? authUser?.uid : null;
    const requestPage = presentation ? tvBatchCount : page;
    const boardKey = JSON.stringify([monthKey, query, currentUid, presentation]);

    useEffect(() => {
        const reload = () => setRefresh(value => value + 1);
        const interval = window.setInterval(reload, 60000);
        window.addEventListener('focus', reload);
        return () => {
            window.clearInterval(interval);
            window.removeEventListener('focus', reload);
        };
    }, []);

    useEffect(() => {
        const controller = new AbortController();
        const { signal } = controller;
        if (!presentation || requestPage === 1) setStatus('loading');
        const timer = window.setTimeout(async () => {
            try {
                const read = (page, q = query) => publicStandings({ month: monthKey, page, query: q, signal });
                const first = await read(presentation ? 1 : requestPage);
                // In TV mode request additional pages only as the viewer scrolls.
                const batches = [first.players];
                if (presentation) {
                    for (let i = 2; i <= Math.min(first.pages, requestPage); i++) {
                        const next = await read(i);
                        if (next.page !== i) break;
                        batches.push(next.players);
                    }
                }
                const top = query || presentation ? [] : first.page === 1 ? first.players : (await read(1)).players;
                const own = currentUid && (first.players.find(player => player.uid === currentUid)
                    || await publicProfile(currentUid, signal, monthKey).catch(() => null));
                if (signal.aborted) return;
                setBoard({ ...first, key: boardKey, batches, own, top });
                setStatus('ready');
            } catch {
                if (signal.aborted) return;
                setBoard(null);
                setStatus('error');
            }
        }, query ? 250 : 0);
        return () => {
            window.clearTimeout(timer);
            controller.abort();
        };
    }, [boardKey, monthKey, query, currentUid, presentation, requestPage, refresh]);

    const current = board?.key === boardKey ? board : null;
    const personalPlayer = current?.own;
    const leaders = (current?.top || []).slice(0, 3).filter(player => !monthly || player.points > 0);
    const results = current?.players || [];
    const pageCount = current?.pages || 1;
    const currentPage = current?.page || 1;

    function changePeriod(view, month = currentMonth, year = currentYear) {
        if (presentation && monthly === (view === 'monthly')) return;
        const next = new URLSearchParams(params);
        next.set('view', view);
        if (view === 'monthly') next.set('month', `${year}-${String(month + 1).padStart(2, '0')}`);
        else next.delete('month');
        setParams(next, { replace: presentation });
        setPage(1);
        if (presentation) setTvBatchCount(1);
    }

    function changeSearch(value) {
        setSearch(value.slice(0, 80));
        setPage(1);
    }

    function toggleTv() {
        const next = new URLSearchParams(params);
        if (presentation) next.delete('display');
        else next.set('display', 'tv');
        restoreSwitchFocus.current = true;
        setTvBatchCount(1);
        setParams(next);
    }

    const tvControl = (
        <button ref={tvSwitch} className="field-lb-tv-switch" type="button" role="switch"
            aria-checked={presentation} onClick={toggleTv}>
            <span className="field-lb-tv-track" aria-hidden="true" /> TV mode
        </button>
    );

    const periodControls = (
        <div className="field-lb-period" role="group" aria-label="Ranking period">
            <button type="button" aria-pressed={!monthly} onClick={() => changePeriod('all')}>All time</button>
            <button type="button" aria-pressed={monthly} onClick={() => changePeriod('monthly')}>Monthly</button>
        </div>
    );

    if (presentation) {
        const playerBatches = current?.batches || [];
        const canLoad = current && tvBatchCount < pageCount && tvBatchCount === playerBatches.length;
        return (
            <LeaderboardTvDisplay status={status} playerCount={current?.ranked || 0}
                title={monthly ? `${period} Leaderboard` : 'All-Time Leaderboard'} periodControls={periodControls}
                tvControl={tvControl}
                onLoadMore={canLoad ? () => setTvBatchCount(tvBatchCount + 1) : undefined}>
                <LeaderboardTable playerBatches={playerBatches} period={period} readOnly />
            </LeaderboardTvDisplay>
        );
    }

    return (
        <main className={`field-lb${legacyMonthly ? ' field-lb-tv' : ''}`}>
            <Helmet><title>US Airsoft Field: Leaderboards</title></Helmet>
            <header className="field-lb-hero">
                <div className="field-lb-wrap field-lb-hero-inner">
                    <div>
                        <Link className="field-lb-back" to="/player-hub">Player Hub</Link>
                        <h1>Leaderboards</h1>
                        <p>See who leads the field and track your progress over time.</p>
                    </div>
                    {status === 'ready' && (
                        <dl className="field-lb-hero-stats">
                            <div><dt>Ranked players</dt><dd>{formatScore(current?.ranked || 0)}</dd></div>
                            {personalPlayer && (
                                <div>
                                    <dt>Your position</dt>
                                    <dd><Link to={profilePath(personalPlayer)}>#{personalPlayer.position}</Link></dd>
                                </div>
                            )}
                        </dl>
                    )}
                </div>
            </header>

            <div className="field-lb-wrap field-lb-content">
                <div className="field-lb-controls" role="group" aria-label="Standings controls">
                    {periodControls}
                    {monthly && !legacyMonthly && (
                        <div className="field-lb-date-controls">
                            <label>
                                <span>Month</span>
                                <select value={currentMonth} onChange={event => changePeriod('monthly', Number(event.target.value))}>
                                    {MONTHS.map((month, index) => <option key={month} value={index}>{month}</option>)}
                                </select>
                            </label>
                            <label>
                                <span>Year</span>
                                <select value={currentYear} onChange={event => changePeriod('monthly', currentMonth, Number(event.target.value))}>
                                    {Array.from({ length: now.getFullYear() - FIRST_YEAR + 1 }, (_, index) => now.getFullYear() - index)
                                        .map(year => <option key={year} value={year}>{year}</option>)}
                                </select>
                            </label>
                        </div>
                    )}
                    {!legacyMonthly && (
                        <label className="field-lb-search">
                            <span className="visually-hidden">Search player names</span>
                            <FontAwesomeIcon icon={faMagnifyingGlass} aria-hidden="true" />
                            <input type="search" value={search} onChange={event => changeSearch(event.target.value)} placeholder="Search players" />
                        </label>
                    )}
                    <div className="field-lb-view-controls">
                        <Link className="field-lb-share" to="/team-leaderboard">Team leaderboard</Link>
                        <Link className="field-lb-share" to="/knife-kill-leaderboard">Knife kill leaderboard</Link>
                        {tvControl}
                    </div>
                </div>

                {!legacyMonthly && !query && leaders.length > 0 && (
                    <section className="field-lb-leaders" aria-labelledby="field-lb-leaders-title">
                        <h2 id="field-lb-leaders-title"><FontAwesomeIcon icon={faTrophy} aria-hidden="true" /> Field leaders</h2>
                        <ol>
                            {leaders.map(player => (
                                <li key={player.uid} className={`field-lb-leader-${player.position}`}>
                                    <Link to={profilePath(player)}>
                                        <span className="field-lb-leader-place">#{player.position}</span>
                                        <span className="field-lb-leader-name">{player.name}</span>
                                        <span className="field-lb-leader-score"><strong>{formatScore(player.points)}</strong> pts</span>
                                    </Link>
                                </li>
                            ))}
                        </ol>
                    </section>
                )}

                <section className="field-lb-standings" aria-labelledby="field-lb-standings-title">
                    <div className="field-lb-standings-header">
                        <div>
                            <h2 id="field-lb-standings-title">{period} standings</h2>
                            {status === 'ready' && (
                                <p aria-live="polite">{formatScore(current?.total || 0)} {current?.total === 1 ? 'player' : 'players'}{query && ' found'}</p>
                            )}
                        </div>
                        {!legacyMonthly && <SharePageLink title={`USAW ${period} standings`} label="Share standings" className="field-lb-share" />}
                    </div>
                    {status === 'loading' && <p className="field-lb-message" role="status">Loading standings…</p>}
                    {status === 'error' && <p className="field-lb-message" role="alert">Standings are temporarily unavailable. Please try again later.</p>}
                    {status === 'ready' && (results.length === 0 ? (
                        <div className="field-lb-message">
                            <p>{query ? 'No players match that name.' : 'No standings are available yet.'}</p>
                            {query && <button type="button" onClick={() => changeSearch('')}>Clear search</button>}
                        </div>
                    ) : (
                        <>
                            <LeaderboardTable playerBatches={[results]}
                                personalUid={personalPlayer?.uid} period={period} />
                            {pageCount > 1 && (
                                <div className="field-lb-pagination">
                                    <Pagination count={pageCount} page={currentPage} onChange={(_, value) => setPage(value)}
                                        showFirstButton showLastButton siblingCount={0} variant="outlined" shape="rounded" size="small"
                                        aria-label="Standings pages" />
                                </div>
                            )}
                        </>
                    ))}
                </section>
            </div>
        </main>
    );
}

export const LEGACY_LEADERBOARD_TV_PATH = '/admin/leaderboard-tv';
export function LegacyLeaderboardTvRedirect() {
    const [params] = useSearchParams();
    const next = new URLSearchParams(params);
    next.set('display', 'tv');
    return <Navigate to={{ pathname: '/leaderboard', search: `?${next}` }} replace />;
}

export default Leaderboard;
