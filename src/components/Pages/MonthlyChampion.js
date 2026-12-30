import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { requestPublicFieldTool } from '../constants/fieldStaffApi';
import { formatRoundCountdown, isOpenVote, runningBarracksClock } from './FieldRoundsShared';
import { useMonthlyBreak } from './monthly-break';
import { OperationBanner } from './HivefallBanner';
import { operationChampion } from './operation-champion';
import mvpBallotQr from '../../assets/round-mvp-ballot-qr.png';
import './MonthlyChampion.css';

const patch = 'https://app.usairsoftfield.com/assets/badges/player-of-the-month.webp';
const endpoint = '/api/player-of-month/showcase';
const monthPattern = /^20\d\d-(0[1-9]|1[0-2])$/;
const monthFormat = new Intl.DateTimeFormat('en-US', { month: 'long', year: 'numeric', timeZone: 'UTC' });
const monthName = month => monthFormat.format(new Date(month + '-01T12:00:00Z'));
const pointLabel = n => n.toLocaleString('en-US') + (n === 1 ? ' point' : ' points');

// A current leader is not a winner. Only display the completed award from USAW.
function readAward(data) {
    if (!monthPattern.test(data?.currentMonth)) return null;
    const w = data.winner;
    if (!w || !monthPattern.test(w.month) || w.month >= data.currentMonth ||
        typeof w.playerId !== 'string' || !/^[A-Za-z0-9_-]{10,128}$/.test(w.playerId) ||
        typeof w.displayName !== 'string' || !w.displayName.trim() || w.displayName.length > 100 ||
        !Number.isSafeInteger(w.points) || w.points < 1 || !Number.isSafeInteger(w.titles) || w.titles < 1) {
        return { currentMonth: data.currentMonth, winner: null };
    }
    return { currentMonth: data.currentMonth, winner: w };
}

function useMonthlyAward(request) {
    const [award, setAward] = useState(null);
    useEffect(() => {
        let controller;
        let timer;
        async function refresh() {
            if (document.hidden) return;
            controller?.abort();
            window.clearTimeout(timer);
            const active = new AbortController();
            controller = active;
            timer = window.setTimeout(() => active.abort(), 8000);
            let result = null;
            try {
                const data = await request(endpoint, { signal: active.signal });
                if (!active.signal.aborted) result = readAward(data);
            } catch {
                // A display failure must never block the live schedule.
            }
            if (controller !== active) return;
            window.clearTimeout(timer);
            setAward(result);
        }
        refresh();
        const update = window.setInterval(refresh, 5 * 60 * 1000);
        document.addEventListener('visibilitychange', refresh);
        window.addEventListener('online', refresh);
        return () => {
            window.clearInterval(update);
            window.clearTimeout(timer);
            document.removeEventListener('visibilitychange', refresh);
            window.removeEventListener('online', refresh);
            controller?.abort();
            controller = null;
        };
    }, [request]);
    return award;
}

function Eagle() {
    return <div className="motm-emblem" aria-hidden="true">
        <img src={patch} alt="" width="512" height="512" referrerPolicy="no-referrer" />
        <i /><i /><i />
    </div>;
}

function Parking() {
    return <div className="motm-park">
        <b aria-hidden="true">P</b>
        <div><strong>Reserved parking</strong><span>Near the front Barracks entrance</span></div>
    </div>;
}

function Titles({ winner, home = false }) {
    const name = winner?.displayName || 'Take the crown';
    const length = name.length > 22 ? 'long' : name.length > 12 ? 'medium' : 'short';
    const Heading = home ? 'h2' : 'strong';
    return <div className="motm-titles">
        <Heading className="motm-label">Player of the Month</Heading>
        {winner && <span className="motm-period">{monthName(winner.month)}</span>}
        <strong className="motm-winner" data-length={length}>{name}</strong>
        {winner && <span className="motm-points">{pointLabel(winner.points)} · {winner.titles > 1
            ? winner.titles.toLocaleString('en-US') + '× champion' : '1st place'}</span>}
    </div>;
}

export function HomeChampion() {
    const data = useMonthlyAward(requestPublicFieldTool);
    const winner = data?.winner;
    const standings = '/leaderboard?view=monthly' + (data ? '&month=' + data.currentMonth : '');
    return <section className="field-home__wrap motm-home" aria-label="Player of the Month">
        <div className="motm-card">
            <Eagle />
            <Titles winner={winner} home />
            <div className="motm-perks">
                <Parking />
                <p>Finish first on the monthly leaderboard with an active USAW membership to earn the gold eagle patch and the reserved spot.</p>
                <div className="motm-actions">
                    <Link to={standings}>Monthly standings <span aria-hidden="true">→</span></Link>
                    {winner && <Link to={'/profilelookup/' + encodeURIComponent(winner.playerId)}>View profile</Link>}
                </div>
            </div>
        </div>
    </section>;
}

export function TVChampion({ request, board, now, current, upcoming, blocked }) {
    const winner = useMonthlyAward(request)?.winner;
    const spot = useMonthlyBreak({ board, now, current, upcoming, blocked, hasWinner: Boolean(winner) });
    const champion = spot === 'operation' ? operationChampion(board) : null;
    if (!board || !spot || current || blocked || (spot === 'operation' ? !champion : !winner)) return null;
    const next = upcoming[0];
    const clock = board.barracksClock;
    const timed = runningBarracksClock(clock, now);
    const remaining = Date.parse(timed ? clock.endsAt : next?.startsAt) - now;
    const timerLabel = timed ? (clock.kind === 'lunch' ? 'Lunch' : 'Break') : 'Starts in';
    return <section className={champion ? 'motm-tv hf-reign-tv' : 'motm-tv'}
        aria-label={champion ? champion.title + ' champions' : 'Player of the Month'}>
        {champion ? <OperationBanner champion={champion} /> : <div className="motm-card">
            <Eagle />
            <Titles winner={winner} />
            <Parking />
        </div>}
        <div className="motm-tv-next">
            <span>{next ? 'Next up · ' + next.title : 'US Airsoft World'}</span>
            <strong>{remaining > 0 ? timerLabel + ' · ' + formatRoundCountdown(remaining) : 'Awaiting staff start'}</strong>
            {isOpenVote(board.mvpPoll, now) && <Link className="motm-vote" to="/live-polls#round-mvp">
                <img src={mvpBallotQr} alt="" />Vote for MVP
            </Link>}
        </div>
    </section>;
}
