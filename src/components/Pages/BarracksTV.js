import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Helmet } from 'react-helmet-async';
import { Link, useSearchParams } from 'react-router-dom';
import { useAppearance } from '../../Appearance';
import wordmark from '../../assets/usairsoft-wide-logo-light.png';
import shield from '../../assets/usairsoft-small-logo.png';
import mvpBallotQr from '../../assets/round-mvp-ballot-qr.png';
import { requestPublicFieldTool } from '../constants/fieldStaffApi';
import {
    barracksClockTitles, formatFieldTime, formatRoundCountdown, isOpenVote, liveRounds, RoundRespawns, runningBarracksClock, useLiveFieldBoard,
} from './FieldRoundsShared';
import { RoundMapViewer, roundPinLocation } from './FieldRoundMap';
import { RoundBriefingDisplay } from './RoundBriefing';
import BarracksEffectsPreview from './BarracksEffectsPreview';
import BarracksPatchCelebrations from './BarracksPatchCelebrations';
import { TVChampion } from './MonthlyChampion';
import { OperationPreview } from './HivefallBanner';
import { fitBarracksScreen } from './barracks-tv-frame';
import { mountBarracksAudio } from './barracks-audio';
import { mountHolidayTV } from './holiday-tv.js';
import { holidayThemes } from './holiday-themes.js';
import { mountHivefallTV } from './hivefall-display';
import { mountHiveSectorsTV } from './hive-sectors-display';
import { mountSkirmeshTV } from './skirmesh-tv';
import './FieldRounds.css';
import './holiday-tv.css';
import './skirmesh-tv.css';

const companionOrigin = 'https://app.usairsoftfield.com';

function soundScene({ briefingActive, hivefallActive, sectorsActive, roundMap, nextMap, skirmeshActive, eventTV }) {
    if (briefingActive) return 'briefing';
    if (hivefallActive) return 'victory';
    if (sectorsActive) return 'hive';
    if (roundMap || nextMap) return 'briefing';
    if (skirmeshActive) return 'skirmesh';
    return eventTV ? 'hive' : 'lobby';
}

function VotingDisplay({ poll, now }) {
    if (!poll) return null;
    const open = isOpenVote(poll, now);
    const winners = poll.winnerModeIds || [];
    return (
        <section className="field-barracks-support" aria-labelledby="barracks-voting">
            <div className="field-barracks-kicker">{open ? 'Voting open' : 'Voting closed'}</div>
            <h2 id="barracks-voting">{poll.title}</h2>
            {open && <p>Closes in <strong role="timer" aria-label="Voting time remaining">
                {formatRoundCountdown(Date.parse(poll.closesAt) - now)}
            </strong></p>}
            <ul className="field-barracks-votes">
                {poll.options.map(option => <li data-winner={!open && winners.includes(option.modeId)} key={option.modeId}>
                    <span>{option.label}</span><strong>{option.votes} {option.votes === 1 ? 'vote' : 'votes'}</strong>
                </li>)}
            </ul>
            {poll.publishedGameId && <p>Winning round is on the schedule.</p>}
        </section>
    );
}

export default function BarracksTV(props) {
    const [params] = useSearchParams();
    if (params.get('preview') === 'hivefall') return <OperationPreview />;
    if (params.get('preview') === 'cold-start') return <OperationPreview coldStart team={params.get('team')} />;
    if (params.get('preview') === 'effects') {
        return <BarracksEffectsPreview />;
    }
    const eventTV = params.get('event') === 'hivefall';
    // Switching displays must also drop the previous screen's overlay and audio state.
    return <LiveBarracksTV key={eventTV ? 'hivefall' : 'regular'} {...props} eventTV={eventTV} />;
}

function LiveBarracksTV({ request = requestPublicFieldTool, eventTV, skirmesh = request === requestPublicFieldTool }) {
    const dark = useAppearance()?.theme === 'dark';
    const { board, error, now, refresh } = useLiveFieldBoard(request);
    const display = useRef(null);
    const winners = useRef(null);
    const sectorHost = useRef(null);
    const sectorReceiver = useRef(null);
    const skirmeshHost = useRef(null);
    const skirmeshReceiver = useRef(null);
    const soundHost = useRef(null);
    const sound = useRef(null);
    const holiday = useRef(null);
    const holidayId = board?.holidayTV?.id || 'standard';
    const layers = useRef({ briefingActive: false, hivefallActive: false, eventTV });
    const [{ briefingActive, hivefallActive, sectorsActive = false, skirmeshActive = false, roundMap, nextMap },
        setLayers] = useState(layers.current);
    const staffDisplay = Boolean(briefingActive || sectorsActive || hivefallActive || roundMap || nextMap);
    const holidayHidden = staffDisplay || skirmeshActive;
    const holidayVisible = !eventTV && !holidayHidden && holidayThemes.some(t => t.id === holidayId);
    const logo = dark || holidayVisible ? shield : wordmark;
    const [fullscreen, setFullscreen] = useState(false);
    const [fullscreenError, setFullscreenError] = useState('');
    const [celebrating, setCelebrating] = useState(false);
    const displayTime = error && board ? Date.parse(board.serverNow) : now;
    const { current, upcoming } = liveRounds(board?.games, displayTime);
    const reminder = board?.skirmeshReminder;
    const registration = !error && !current && !briefingActive && !hivefallActive && !sectorsActive &&
        !roundMap && !nextMap && typeof reminder?.gameId === 'string' && reminder.gameId && Date.parse(reminder.until) > now &&
        upcoming.find(game => game.id === reminder.gameId);
    const round = current || upcoming[0];
    const next = current ? upcoming[0] : upcoming[1];
    const timeRemaining = round ? Date.parse(current ? round.endsAt : round.startsAt) - now : 0;
    const showTimer = Boolean(current || (round && Date.parse(round.startsAt) > displayTime));
    const poll = error ? null : board?.poll;
    const mvp = !error && isOpenVote(board?.mvpPoll, now) ? board.mvpPoll : null;
    const clock = board?.barracksClock;
    const showClock = runningBarracksClock(clock, displayTime);
    const safetyBrief = clock?.kind === 'safetyBrief';
    // An injected schedule provider stays separate from the production USAW feed unless it opts in.
    const followSkirmesh = skirmesh && !eventTV;
    // Give the safety countdown's 2.4 second horn time to finish before switching audio.
    const coverSkirmesh = staffDisplay || (safetyBrief && now < Date.parse(clock.endsAt) + 3000);

    useEffect(() => fitBarracksScreen(display.current), [request]);

    // An animation cue can arrive in the same turn as the scene change, before React renders.
    const updateLayers = useCallback(change => {
        const next = { ...layers.current, ...change };
        layers.current = next;
        // Uncovering the board can synchronously update sectorsActive.
        sectorReceiver.current?.setCovered(next.hivefallActive || next.briefingActive);
        sound.current?.setScene(soundScene(layers.current));
        setLayers(layers.current);
    }, []);
    const onBriefingChange = useCallback(briefingActive => updateLayers({ briefingActive }), [updateLayers]);
    const onRoundMapChange = useCallback(roundMap => updateLayers({ roundMap }), [updateLayers]);
    const onNextMapChange = useCallback(nextMap => updateLayers({ nextMap }), [updateLayers]);

    useEffect(() => {
        const player = mountBarracksAudio(soundHost.current);
        sound.current = player;
        player.setScene(soundScene(layers.current));
        if (!eventTV) holiday.current = mountHolidayTV(display.current, player, { assetOrigin: companionOrigin });
        return () => {
            holiday.current?.destroy();
            holiday.current = null;
            sound.current = null;
            player.destroy();
        };
    }, [eventTV]);

    useEffect(() => {
        holiday.current?.update(holidayId);
    }, [holidayId]);

    // Keep one viewer through board refreshes so the interactive map and its audio survive clock ticks.
    useEffect(() => {
        if (!followSkirmesh) return;
        const viewer = mountSkirmeshTV(skirmeshHost.current, companionOrigin + '/api/skirmesh/live',
            skirmeshActive => updateLayers({ skirmeshActive }));
        skirmeshReceiver.current = viewer;
        return () => {
            skirmeshReceiver.current = null;
            viewer.destroy();
        };
    }, [followSkirmesh, updateLayers]);

    useEffect(() => {
        skirmeshReceiver.current?.setCovered(coverSkirmesh);
    }, [coverSkirmesh, followSkirmesh]);

    useEffect(() => {
        const onCue = name => sound.current?.cue(name);
        const show = mountHivefallTV(winners.current, {
            request: options => request('/api/hivefall', options),
            resolvePhoto: path => /^\/api\/hivefall\?photo=[\da-f-]+$/i.test(path) ? companionOrigin + path : null,
            assetOrigin: companionOrigin,
            onActiveChange: hivefallActive => updateLayers({ hivefallActive }),
            onCue,
        });
        // The event display never subscribes to sector updates, even when another TV is showing them.
        if (eventTV) return () => show.destroy();
        const sectors = mountHiveSectorsTV(sectorHost.current, {
            request: options => request('/api/hivefall/sectors', options),
            assetOrigin: companionOrigin,
            onActive: sectorsActive => updateLayers({ sectorsActive }),
            onCue,
        });
        sectorReceiver.current = sectors;
        sectors.setCovered(layers.current.hivefallActive || layers.current.briefingActive);
        return () => {
            sectorReceiver.current = null;
            sectors.destroy();
            show.destroy();
        };
    }, [request, updateLayers, eventTV]);

    useEffect(() => {
        function updateFullscreen() {
            setFullscreen(document.fullscreenElement === display.current);
            setFullscreenError('');
        }
        document.addEventListener('fullscreenchange', updateFullscreen);
        return () => document.removeEventListener('fullscreenchange', updateFullscreen);
    }, []);

    async function toggleFullscreen() {
        setFullscreenError('');
        try {
            if (document.fullscreenElement === display.current) await document.exitFullscreen();
            else if (display.current?.requestFullscreen) await display.current.requestFullscreen();
            else setFullscreenError('Use your browser’s full screen option on this device.');
        } catch {
            setFullscreenError('Full screen could not be changed. Use your browser’s full screen option.');
        }
    }

    return (
        <main className={'field-barracks tv-frame' + (hivefallActive ? ' hf-takeover-live' : sectorsActive ? ' hive-sectors-visible' : '')}
            data-holiday-hidden={holidayHidden || undefined}
            data-event={eventTV ? 'hivefall' : undefined} data-briefing={briefingActive} ref={display}>
            <Helmet>
                <title>{eventTV ? 'Operation Hivefall | USAW Barracks TV' : 'USAW Barracks TV'}</title>
                <meta name="robots" content="noindex, nofollow" />
            </Helmet>
            <header className="field-barracks-header">
                <Link className="field-barracks-brand" to="/" aria-label="US Airsoft home"><img src={logo} alt="" /></Link>
                <h1>{eventTV ? <>
                    <img src={companionOrigin + '/assets/hivefall/emblem.svg'} width="48" height="48" alt="" />
                    Operation Hivefall
                </> : 'Barracks TV'}</h1>
                <div className="field-barracks-controls">
                    <Link to="/leaderboard">Leaderboard</Link>
                    <button type="button" onClick={toggleFullscreen}>{fullscreen ? 'Exit full screen' : 'Full screen'}</button>
                    <div className="field-barracks-sound" ref={soundHost} hidden={skirmeshActive} />
                </div>
            </header>
            {fullscreenError && <p className="field-barracks-notice" role="status">{fullscreenError}</p>}
            <div ref={winners} hidden />
            {!eventTV && <div ref={sectorHost} hidden />}
            <RoundBriefingDisplay request={request} onActiveChange={onBriefingChange} />
            {followSkirmesh && <section ref={skirmeshHost} className="uw-tv" aria-label="USAW live Skirmesh game" />}
            <div hidden={briefingActive || sectorsActive || hivefallActive || skirmeshActive} className="tv-frame-board">
            <div className="tv-frame-content">
            {error && <div className="field-barracks-notice" role="alert">
                <span>{board ? 'Live updates interrupted. Showing the last field update.' : 'The field board is temporarily unavailable.'}</span>
                <button type="button" onClick={() => void refresh()}>Retry</button>
            </div>}
            {!board && !error && <p className="field-barracks-notice" role="status">Loading the field schedule…</p>}
            {showClock && <section className="field-barracks-break" aria-labelledby="barracks-break">
                <div><h2 id="barracks-break">{barracksClockTitles[clock.kind]}</h2>
                    <p>{safetyBrief ? 'Safety brief starts at' : 'Return at'} {formatFieldTime(clock.endsAt)} Pacific</p></div>
                <strong role="timer" aria-label={safetyBrief ? 'Time until safety brief' : 'Time until break ends'}>{error ? '—' : formatRoundCountdown(Date.parse(clock.endsAt) - now)}</strong>
            </section>}
            {registration && <section className="tv-skirmesh" aria-label="Skirmesh registration">
                <div><strong>Skirmesh registration</strong><span>{registration.title}</span></div>
                <div><strong>Re-tap your wristband at your team’s station before every Skirmesh game.</strong>
                    <span>No personal band? Get a rental at check-in.</span></div>
                <div className="tv-skirmesh-teams"><strong>Camo · Yellow</strong><strong>Solid · Blue</strong></div>
            </section>}
            {board && <div className="field-barracks-grid" data-side={Boolean(next || poll || mvp)}>
                <section className="field-barracks-main" data-live={Boolean(current)} aria-labelledby="barracks-round">
                    <div className="field-barracks-kicker">{current ? 'Now playing' : round ? 'Next on deck' : 'Field schedule'}</div>
                    <h2 id="barracks-round">{round?.title || 'No round on the board'}</h2>
                    {round ? <>
                        <div className="field-barracks-count">
                            <span>
                                {current ? 'Time remaining' : !showTimer ? 'Awaiting staff start' :
                                    round.status === 'delayed' ? 'Delayed · estimated start in' :
                                        round.status === 'queued' ? 'Planned start in' : 'Starts in'}
                            </span>
                            {showTimer ? <strong role="timer" aria-label={current ? 'Round time remaining' : 'Time until next round'}>
                                {error ? '—' : formatRoundCountdown(timeRemaining)}
                            </strong> : <strong>{formatFieldTime(round.startsAt)}</strong>}
                        </div>
                        <dl className="field-barracks-locations">
                            <div><dt>Field location</dt><dd>{round.location || 'Main field'}</dd></div>
                            <div><dt>Briefing</dt><dd>{roundPinLocation(round, 'briefing')}</dd></div>
                        </dl>
                        <RoundRespawns round={round} />
                        <RoundMapViewer key={round.id} round={round} onOpenChange={onRoundMapChange} />
                        {round.notes && <p className="field-barracks-round-note">{round.notes}</p>}
                    </> : <p>Check here for the next round and its briefing location.</p>}
                </section>
                {(next || poll || mvp) && <aside className="field-barracks-side" aria-label="Upcoming rounds and voting">
                    {mvp && <section className="field-barracks-support field-barracks-mvp" aria-labelledby="barracks-mvp">
                        <h2 id="barracks-mvp">Vote for round MVP</h2>
                        <p><strong>{mvp.roundTitle}</strong> · {formatFieldTime(mvp.startsAt)}</p>
                        <Link to="/live-polls#round-mvp" className="field-barracks-mvp-link">
                            <img src={mvpBallotQr} alt="" width="370" height="370" />
                            <span>Scan or tap to vote</span>
                        </Link>
                        <p>Voting closes {formatFieldTime(mvp.closesAt)} Pacific</p>
                    </section>}
                    {next && <section className="field-barracks-support" aria-labelledby="barracks-next-round">
                        <div className="field-barracks-kicker">{current ? 'Next on deck' : 'Then on the field'}</div>
                        <h2 id="barracks-next-round">{next.title}</h2>
                        <p>{formatFieldTime(next.startsAt)} · {roundPinLocation(next, 'briefing')}</p>
                        <p>{Date.parse(next.startsAt) <= displayTime ? 'Awaiting staff start' : <>
                            {next.status === 'delayed' ? 'Delayed · estimated start in' : next.status === 'queued' ? 'Planned start in' : 'Starts in'}{' '}
                            <strong role="timer" aria-label="Time until following round">
                                {error ? '—' : formatRoundCountdown(Date.parse(next.startsAt) - now)}
                            </strong>
                        </>}</p>
                        <RoundMapViewer key={next.id} round={next} onOpenChange={onNextMapChange} />
                    </section>}
                    <VotingDisplay poll={poll} now={displayTime} />
                </aside>}
            </div>}
            {board && <p className="field-barracks-update">Last field update · {formatFieldTime(board.serverNow)} Pacific</p>}
            </div>
            </div>
            {!eventTV && <TVChampion request={request} board={board} now={now} current={current} upcoming={upcoming}
                blocked={Boolean(error || fullscreenError || staffDisplay || skirmeshActive || registration ||
                    celebrating || (mvp && Date.parse(mvp.closesAt) - now <= 60000) || isOpenVote(poll, now))} />}
            <BarracksPatchCelebrations board={board} now={now} request={request} sound={sound} onActiveChange={setCelebrating}
                offline={Boolean(error)} quiet={soundScene(layers.current) === 'briefing'} covered={hivefallActive || skirmeshActive}
                timers={[
                    showClock && clock.endsAt,
                    showTimer && (current ? round.endsAt : round.startsAt),
                    next?.startsAt,
                    isOpenVote(poll, now) && poll.closesAt,
                ].filter(Boolean)} />
        </main>
    );
}
