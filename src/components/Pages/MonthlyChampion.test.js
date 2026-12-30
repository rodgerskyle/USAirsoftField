import React from 'react';
import { act, render, screen } from '@testing-library/react';
import { HelmetProvider } from 'react-helmet-async';
import { MemoryRouter } from 'react-router-dom';
import Home from './home';
import BarracksTV from './BarracksTV';
import { LIVE_ROUNDS_PATH } from './FieldRoundsShared';

jest.mock('../constants/backgroundvideo', () => () => null);
jest.mock('../constants/useFieldResources', () => () => ({ resources: null, failed: false }));

const origin = 'https://app.usairsoftfield.com';
const path = '/api/player-of-month/showcase';
const winner = { playerId: 'fixture-player-001', displayName: 'Redwood', month: '2026-11', points: 447, titles: 2 };
const clock = Date.parse('2026-12-30T20:30:00Z');
const stamp = seconds => new Date(clock + seconds * 1000).toISOString();
const previous = { id: 'previous', title: 'Capture', status: 'ended', startsAt: stamp(-1500), endsAt: stamp(0) };
const next = { id: 'upcoming', title: 'Extraction', status: 'scheduled', startsAt: stamp(300), endsAt: stamp(1800) };
const originalFetch = global.fetch;
// Resolve each ten-second board poll on the tick it started, matching server time.
async function advance(seconds) {
    for (let i = 0; i < seconds; i++) await act(async () => { jest.advanceTimersByTime(1000); });
}
const refresh = () => act(async () => { document.dispatchEvent(new Event('visibilitychange')); });
let showcase, schedule, request, offline, skirmesh, hivefall;

beforeEach(() => {
    jest.useFakeTimers();
    jest.setSystemTime(clock);
    showcase = { currentMonth: '2026-12', winner };
    schedule = { games: [previous, next], victories: [] };
    offline = false;
    skirmesh = null;
    hivefall = { revision: 0, active: false };
    request = jest.fn(async route => {
        const serverNow = new Date().toISOString();
        if (route === path) return showcase;
        if (route === LIVE_ROUNDS_PATH && !offline) return { ...schedule, serverNow };
        if (route === LIVE_ROUNDS_PATH + '?briefing=1') return { briefing: null };
        if (route === '/api/hivefall') return hivefall;
        if (route === '/api/hivefall/sectors') return { revision: 0, active: false, sectors: [] };
        if (route === '/api/skirmesh/live') return { live: Boolean(skirmesh), game: skirmesh, serverNow,
            refreshSeconds: 20, sync: { stale: false, asOf: serverNow } };
        throw new Error('Unavailable');
    });
    global.fetch = jest.fn(async url => {
        const data = await request(url.replace(origin, ''));
        return { ok: true, json: async () => data };
    });
});

afterEach(() => {
    jest.useRealTimers();
    global.fetch = originalFetch;
});

async function mount(node, route = '/barracks-tv') {
    const view = render(<HelmetProvider><MemoryRouter initialEntries={[route]}
        future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>{node}</MemoryRouter></HelmetProvider>);
    await act(async () => {});
    return view;
}

function expectWinner() {
    expect(screen.getByText(winner.displayName)).toBeVisible();
    expect(screen.getByText(/447 points · 2× champion/)).toBeVisible();
    expect(screen.getByText(/reserved parking/i)).toBeVisible();
    expect(screen.getByText(/near the front Barracks entrance/i)).toBeVisible();
    expect(document.querySelector('img[src$="/assets/badges/player-of-the-month.webp"]')).toBeVisible();
}

test('the public homepage shows the closed award, parking reward and the current monthly race', async () => {
    await mount(<Home />, '/home?playerId=other-player-003&month=2022-01');
    expect(global.fetch).toHaveBeenCalledWith(origin + path, expect.objectContaining({
        credentials: 'omit', redirect: 'error', cache: 'no-store', headers: { Accept: 'application/json' },
    }));
    expect(screen.getByRole('region', { name: /player of the month/i })).toHaveTextContent(/november 2026/i);
    expectWinner();
    expect(screen.getByRole('link', { name: 'View profile' })).toHaveAttribute('href', '/profilelookup/fixture-player-001');
    expect(screen.getByRole('link', { name: 'Monthly standings' })).toHaveAttribute('href', '/leaderboard?view=monthly&month=2026-12');
});

test('a vacant award keeps the invitation on Home without naming a winner or playing a TV spot', async () => {
    showcase.winner = null;
    const home = await mount(<Home />, '/home');
    expect(screen.getByRole('region', { name: /player of the month/i })).toHaveTextContent(/reserved parking/i);
    expect(document.querySelector('a[href^="/profilelookup/"]')).toBeNull();
    home.unmount();
    await mount(<BarracksTV request={request} />);
    await advance(7);
    expect(screen.queryByText(/player of the month/i)).toBeNull();
    expect(screen.getByText(next.title)).toBeVisible();
});

test.each([
    { playerId: '../../other-account' },
    { month: '2026-12' },
    { points: 0 },
])('an invalid or unclosed record never impersonates a winner on Home or TV (%j)', async overrides => {
    showcase.winner = { ...winner, ...overrides };
    const home = await mount(<Home />, '/home');
    expect(screen.queryByText(winner.displayName)).toBeNull();
    expect(document.querySelector('a[href^="/profilelookup/"]')).toBeNull();
    home.unmount();
    await mount(<BarracksTV request={request} />);
    await advance(7);
    expect(screen.queryByText(winner.displayName)).toBeNull();
});

test('regular TV runs the same award once after six clear seconds for twelve seconds', async () => {
    const view = await mount(<BarracksTV request={request} />);
    await advance(5);
    expect(screen.queryByText(winner.displayName)).toBeNull();
    await advance(1);
    expectWinner();
    await advance(11);
    expect(screen.getByText(winner.displayName)).toBeVisible();
    await advance(1);
    expect(screen.queryByText(winner.displayName)).toBeNull();
    expect(screen.getByText(next.title)).toBeVisible();
    await advance(9);
    expect(screen.queryByText(winner.displayName)).toBeNull();
    expect(request.mock.calls.filter(([route]) => route === path)).toHaveLength(1);
    view.unmount();
    const calls = request.mock.calls.length;
    await advance(120);
    expect(request).toHaveBeenCalledTimes(calls);
});

test.each(['round', 'victory', 'safety', 'vote', 'MVP', 'offline', 'Skirmesh', 'Hivefall'])(
    'the monthly spotlight yields immediately to %s', async interruption => {
        await mount(<BarracksTV request={request} skirmesh />);
        await advance(7);
        expect(screen.getByText(winner.displayName)).toBeVisible();
        const poll = { title: 'Open poll', roundTitle: 'Round MVP', startsAt: stamp(0), closesAt: stamp(120), options: [] };
        if (interruption === 'round') schedule.games = [{ ...next, startsAt: stamp(7), status: 'live' }];
        if (interruption === 'victory') schedule.victories = [{ id: 'result-1', team: 'solid', recordedAt: stamp(7) }];
        if (interruption === 'safety') schedule.barracksClock = { endsAt: stamp(120), kind: 'safetyBrief' };
        if (interruption === 'vote') schedule.poll = poll;
        if (interruption === 'MVP') schedule.mvpPoll = poll;
        if (interruption === 'offline') offline = true;
        if (interruption === 'Skirmesh') skirmesh = { fieldId: 530, id: 182863, name: 'Gridlock', startTime: stamp(7),
            isPaused: false, teams: [{ name: 'Solid', players: 7, color: '#0044ff' }] };
        if (interruption === 'Hivefall') hivefall = { revision: 1, team: 'solid', active: true, showId: 'fixture-winners' };
        await refresh();
        expect(screen.queryByText(winner.displayName)).toBeNull();
        if (interruption === 'round') expect(screen.getByRole('timer', { name: 'Round time remaining' })).toBeVisible();
        if (interruption === 'victory') expect(document.querySelector('.usaw-win[data-team="solid"]')).toBeVisible();
        if (interruption === 'Skirmesh') expect(document.querySelector('.uw-tv iframe')).toBeVisible();
        if (interruption === 'Hivefall') expect(screen.getByRole('main')).toHaveClass('hf-takeover-live');
    });

test('the dedicated event display never runs a regular intermission spot', async () => {
    await mount(<BarracksTV request={request} />, '/barracks-tv?event=hivefall');
    await advance(7);
    expect(screen.queryByText(winner.displayName)).toBeNull();
    expect(screen.getByText(next.title)).toBeVisible();
});

test('a five-minute MVP ballot keeps its QR code during the delayed spotlight and takes priority in its last minute', async () => {
    schedule.mvpPoll = { id: 'mvp-1', roundTitle: 'Capture', startsAt: stamp(0), closesAt: stamp(300) };
    await mount(<BarracksTV request={request} />);
    await advance(19);
    expect(screen.queryByText(winner.displayName)).toBeNull();
    await advance(1);
    expect(screen.getByText(winner.displayName)).toBeVisible();
    expect(screen.getByRole('link', { name: 'Vote for MVP' }).querySelector('img')).toBeVisible();
    schedule.mvpPoll = { ...schedule.mvpPoll, closesAt: stamp(78) };
    await refresh();
    expect(screen.queryByText(winner.displayName)).toBeNull();
    expect(screen.getByRole('link', { name: 'Scan or tap to vote' })).toBeVisible();
});

test('TV discards a stale award and removes a withdrawn one on refresh', async () => {
    let release;
    let initialSignal;
    const stale = new Promise(resolve => { release = resolve; });
    const delayedRequest = (route, options) => {
        if (route === path && !initialSignal) {
            initialSignal = options.signal;
            return stale;
        }
        return request(route, options);
    };
    await mount(<BarracksTV request={delayedRequest} />);
    await refresh();
    expect(initialSignal.aborted).toBe(true);
    await act(async () => { release({ ...showcase, winner: { ...winner, displayName: 'Old award' } }); });
    await advance(7);
    expect(screen.queryByText('Old award')).toBeNull();
    expectWinner();
    showcase = { ...showcase, winner: null };
    await refresh();
    expect(screen.queryByText(winner.displayName)).toBeNull();
    expect(screen.getByText(next.title)).toBeVisible();
});

test('a failed award fetch leaves the home page and live TV timer available', async () => {
    global.fetch.mockRejectedValueOnce(new Error('Internal service details'));
    const home = await mount(<Home />, '/home');
    expect(screen.getByRole('link', { name: 'Monthly standings' })).toHaveAttribute('href', '/leaderboard?view=monthly');
    expect(screen.queryByText(/Internal service details/)).toBeNull();
    home.unmount();
    const withoutAward = (route, options) => route === path
        ? Promise.reject(new Error('Internal service details')) : request(route, options);
    await mount(<BarracksTV request={withoutAward} />);
    await advance(7);
    expect(screen.queryByText(/Internal service details|Redwood/)).toBeNull();
    expect(screen.getByRole('timer', { name: 'Time until next round' })).toHaveTextContent('04:53');
});

test('the dedicated preview replays without touching the live board or staff controls', async () => {
    await mount(<BarracksTV request={request} />, '/barracks-tv?preview=hivefall');
    const before = screen.getByText('Operation Hivefall');
    expect(before).toBeVisible();
    expect(screen.getByRole('link', { name: 'Barracks TV' })).toHaveAttribute('href', '/barracks-tv');
    await act(async () => { screen.getByRole('button', { name: 'Replay' }).click(); });
    expect(screen.getByText('Operation Hivefall')).not.toBe(before);
    expect(request).not.toHaveBeenCalled();
    expect(global.fetch).not.toHaveBeenCalled();
});

const tribute = () => screen.queryByRole('region', { name: 'Operation Hivefall champions' });

test('a break rotates the monthly award and one silent Solid tribute, with six seconds of board in between', async () => {
    schedule.hivefallDefending = true;
    await mount(<BarracksTV request={request} />);
    await advance(6);
    expectWinner();
    expect(tribute()).toBeNull();
    await advance(12);
    expect(screen.queryByText(winner.displayName)).toBeNull();
    await advance(5);
    expect(tribute()).toBeNull();
    await advance(1);
    expect(tribute()).toBeVisible();
    expect(tribute()).toHaveTextContent(/Team Solid.*Champions.*December 12, 2026/);
    expect(tribute()).toHaveTextContent(/Next up · Extraction.*04:36/);
    expect(tribute().querySelector('audio, video')).toBeNull();
    expect(tribute().querySelector('img[src$="/solid-wolf.webp"]')).toBeTruthy();
    expect(screen.getByAltText('Hivefall Victor patch')).toBeVisible();
    expect(screen.queryByText(winner.displayName)).toBeNull();
    await advance(11);
    expect(tribute()).toBeVisible();
    await advance(1);
    expect(tribute()).toBeNull();
    await advance(27);
    expect(tribute()).toBeNull();
    expect(screen.queryByText(winner.displayName)).toBeNull();
});

test('an MVP break retains the ballot and timer while Cold Start retirement takes effect on the next read', async () => {
    schedule.hivefallDefending = true;
    schedule.mvpPoll = { id: 'mvp-1', roundTitle: 'Capture', startsAt: stamp(0), closesAt: stamp(300) };
    await mount(<BarracksTV request={request} />);
    await advance(38);
    expect(tribute()).toBeVisible();
    expect(tribute().querySelector('a[href="/live-polls#round-mvp"] img')).toBeVisible();
    schedule.hivefallDefending = false;
    await refresh();
    expect(tribute()).toBeNull();
    expect(screen.getByRole('link', { name: 'Scan or tap to vote' })).toBeVisible();
    await advance(20);
    expect(tribute()).toBeNull();
});

test.each([false, undefined, 'true'])('only an affirmative Series result allows a tribute (%j)', async flag => {
    schedule.hivefallDefending = flag;
    await mount(<BarracksTV request={request} />);
    await advance(7);
    expectWinner();
    await advance(18);
    expect(tribute()).toBeNull();
});

test.each(['live', 'briefing', 'staff', 'vote', 'offline', 'clock', 'patch', 'map'])(
    'the tribute works independently of the award and immediately yields to %s', async interruption => {
        schedule.hivefallDefending = true;
        showcase.winner = null;
        await mount(<BarracksTV request={request} skirmesh />);
        await advance(7);
        expect(tribute()).toBeVisible();
        if (interruption === 'live') schedule.games = [{ ...next, startsAt: stamp(7), status: 'live' }];
        if (interruption === 'briefing') schedule.barracksClock = { kind: 'safetyBrief', endsAt: stamp(120) };
        if (interruption === 'staff') hivefall = { revision: 1, team: 'solid', active: true, showId: 'staff-show' };
        if (interruption === 'vote') schedule.poll = { title: 'Round vote', startsAt: stamp(7), closesAt: stamp(140), options: [] };
        if (interruption === 'offline') offline = true;
        if (interruption === 'clock') schedule.barracksClock = { kind: 'break', endsAt: stamp(30) };
        if (interruption === 'patch') schedule.victories = [{ id: 'result-2', team: 'camo', recordedAt: stamp(7) }];
        if (interruption === 'map') skirmesh = { fieldId: 530, id: 182863, name: 'Gridlock', startTime: stamp(7),
            isPaused: false, teams: [{ name: 'Solid', players: 7, color: '#0044ff' }] };
        await refresh();
        expect(tribute()).toBeNull();
    });

const coldStart = { title: 'Operation Cold Start', date: '2027-01-16', team: 'camo', theme: 'cold-start' };

test.each(['camo', 'solid'])('the %s Cold Start example switches sides without a broadcast or field request', async team => {
    await mount(<BarracksTV request={request} />, '/barracks-tv?preview=cold-start&team=' + team);
    const alternate = team === 'camo' ? 'Solid' : 'Camo';
    expect(screen.getByText('Example only')).toBeVisible();
    expect(screen.getByText('Operation Cold Start')).toBeVisible();
    expect(document.querySelector('.hf-reign').dataset.team).toBe(team);
    await act(async () => { screen.getByRole('link', { name: 'Show ' + alternate }).click(); });
    expect(screen.getByText(alternate)).toBeVisible();
    expect(document.querySelector('.hf-reign').dataset.team).toBe(alternate.toLowerCase());
    expect(request).not.toHaveBeenCalled();
    expect(global.fetch).not.toHaveBeenCalled();
});

test('the current winner replaces Hivefall in place without losing MVP voting or resetting the 12 seconds', async () => {
    schedule.hivefallDefending = true;
    schedule.mvpPoll = { id: 'mvp-2', roundTitle: 'Capture', startsAt: stamp(0), closesAt: stamp(300) };
    await mount(<BarracksTV request={request} />);
    await advance(21);
    expectWinner();
    await advance(17);
    expect(tribute()).toBeVisible();
    schedule.operationChampion = coldStart;
    await refresh();
    const card = screen.getByRole('region', { name: 'Operation Cold Start champions' });
    expect(tribute()).toBeNull();
    expect(card).toHaveTextContent(/Team Camo.*Champions.*January 16, 2027/);
    expect(card.querySelector('[data-team="camo"][data-theme="cold-start"] img[src$="/camo-grizzly.webp"]')).toBeVisible();
    expect(card.querySelector('.motm-vote img')).toBeVisible();
    await advance(4);
    schedule.operationChampion = { ...coldStart, team: 'solid' };
    await refresh();
    expect(card).toHaveTextContent('Team Solid');
    expect(card.querySelector('img[src$="/solid-wolf.webp"]')).toBeVisible();
    expect(card.querySelector('img[src$="/camo-grizzly.webp"]')).toBeNull();
    await advance(8);
    expect(screen.queryByText(coldStart.title)).toBeNull();
    await advance(30);
    expect(screen.queryByText(coldStart.title)).toBeNull();
});

test('future winners get the correct operation name and art without waiting for custom artwork', async () => {
    showcase.winner = null;
    const title = 'Operation <em>Night Shift</em> & the Final Crossing';
    schedule.operationChampion = { title, date: '2027-02-13', team: 'solid', theme: 'series',
        mascot: 'https://example.invalid/untrusted' };
    await mount(<BarracksTV request={request} />);
    await advance(7);
    const label = screen.getByText(title);
    expect(label).toHaveAttribute('data-length', 'extra');
    expect(label.querySelector('em')).toBeNull();
    expect(screen.getByText('February 13, 2027')).toBeVisible();
    expect(document.querySelector('img[src$="/solid-wolf.webp"]')).toBeVisible();
    expect(document.querySelector('img[src*="example.invalid"]')).toBeNull();
    expect(screen.getByAltText('US Airsoft World shield')).toBeVisible();
    expect(screen.queryByAltText('Hivefall Victor patch')).toBeNull();
});

test.each([{ team: 'draw' }, { title: '' }, { title: 'X'.repeat(81) }, { date: '2027-02-30' }, { theme: 'private' }])(
    'a malformed series result suppresses even a stale Hivefall flag (%j)', async overrides => {
        schedule.hivefallDefending = true;
        schedule.operationChampion = { ...coldStart, ...overrides };
        showcase.winner = null;
        await mount(<BarracksTV request={request} />);
        await advance(8);
        expect(document.querySelector('.hf-reign')).toBeNull();
        expect(screen.getByRole('timer', { name: 'Time until next round' })).toBeVisible();
    });
