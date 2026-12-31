import React from 'react';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { HelmetProvider } from 'react-helmet-async';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { onValue } from 'firebase/database';
import { FirebaseContext } from '../Firebase';
import { AuthUserContext } from '../session';
import { getFeaturedBadges } from '../constants/playerBadges';
import { getAllPlayerDisplayNames } from '../constants/playerDisplayNames';
import { getLeaderboardPrestige } from '../constants/playerPrestige';
import Redirect from '../constants/redirect';
import Leaderboard, { LegacyLeaderboardTvRedirect, LEGACY_LEADERBOARD_TV_PATH } from './leaderboard';

jest.mock('../Firebase', () => {
    const context = jest.requireActual('../Firebase/context');
    return { FirebaseContext: context.default, withFirebase: context.withFirebase };
});
jest.mock('firebase/database', () => ({ onValue: jest.fn() }));
jest.mock('../constants/playerBadges', () => ({
    ...jest.requireActual('../constants/playerBadges'),
    getFeaturedBadges: jest.fn(),
}));
jest.mock('../constants/playerDisplayNames', () => ({ getAllPlayerDisplayNames: jest.fn() }));
jest.mock('../constants/playerPrestige', () => ({
    ...jest.requireActual('../constants/playerPrestige'),
    getLeaderboardPrestige: jest.fn(),
}));

const admin = { uid: 'field-admin', roles: { ADMIN: true } };
const member = { uid: 'player-member', roles: {} };
const waiver = { uid: 'player-waiver', roles: { WAIVER: true } };
const fixtures = [
    { id: 'bravo-player', name: 'Bravo', points: 150, wins: 15, losses: 2,
        prestigeCount: 2, featuredBadgeId: 'blackout-protocol' },
    { id: 'alpha-player', name: 'Alpha', points: 130, wins: 12, losses: 3, prestigeCount: 0 },
];
const originalFetch = global.fetch;
const rawUsers = jest.fn();

function renderTv(user = null, path = '/leaderboard?display=tv', withRedirect = false) {
    const firebase = {
        users: rawUsers,
        onAuthUserListener: jest.fn(onUser => {
            onUser(user);
            return jest.fn();
        }),
    };
    const route = authUser => (
        <MemoryRouter initialEntries={[path]}
            future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
            <FirebaseContext.Provider value={firebase}>
                <AuthUserContext.Provider value={authUser}>
                    <HelmetProvider>
                        {withRedirect && <Redirect />}
                        <Routes>
                            <Route path="/leaderboard" element={<Leaderboard />} />
                            <Route path={LEGACY_LEADERBOARD_TV_PATH} element={<LegacyLeaderboardTvRedirect />} />
                            <Route path="/login" element={<h1>Sign in</h1>} />
                            <Route path="/dashboard" element={<h1>Dashboard</h1>} />
                            <Route path="/dashboard/waiverform" element={<h1>Waiver kiosk</h1>} />
                        </Routes>
                    </HelmetProvider>
                </AuthUserContext.Provider>
            </FirebaseContext.Provider>
        </MemoryRouter>
    );
    const { rerender, unmount } = render(route(user));
    return {
        setUser: next => rerender(route(next)),
        onAuthUserListener: firebase.onAuthUserListener,
        unmount,
    };
}

let players;
let monthlyPlayers;
beforeEach(() => {
    jest.clearAllMocks();
    players = fixtures;
    monthlyPlayers = fixtures;
    global.fetch = jest.fn(async target => {
        const query = new URL(target).searchParams;
        const list = query.get('view') === 'monthly' ? monthlyPlayers : players;
        const page = Number(query.get('page'));
        const offset = (page - 1) * 25;
        return { ok: true, json: async () => ({
            page, totalPages: Math.ceil(list.length / 25), totalPlayers: list.length, rankedPlayers: list.length,
            players: list.slice(offset, offset + 25).map((row, i) => ({
                ...row, careerPoints: row.careerPoints ?? row.points, rank: offset + i + 1,
            })),
        }) };
    });
});

afterEach(() => {
    const requests = global.fetch.mock.calls;
    global.fetch = originalFetch;
    expect(rawUsers).not.toHaveBeenCalled();
    expect(onValue).not.toHaveBeenCalled();
    expect(getAllPlayerDisplayNames).not.toHaveBeenCalled();
    expect(getLeaderboardPrestige).not.toHaveBeenCalled();
    expect(getFeaturedBadges).not.toHaveBeenCalled();
    for (const [target, options] of requests) {
        const url = new URL(target);
        expect(url.origin + url.pathname).toBe('https://app.usairsoftfield.com/api/leaderboard');
        expect(url.searchParams.has('q')).toBe(false);
        expect(options).toMatchObject({ credentials: 'omit', cache: 'no-store', headers: { Accept: 'application/json' } });
        expect(Object.keys(options.headers)).toEqual(['Accept']);
    }
});

test.each([null, member])('opens the direct TV URL without admin access (%p)', async user => {
    const session = renderTv(user);
    const board = await screen.findByRole('table', { name: 'All time player standings' });
    expect(await within(board).findByText('Prestige 2')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'All-Time Leaderboard' })).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Sign in' })).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Back to staff' })).not.toBeInTheDocument();
    expect(session.onAuthUserListener).not.toHaveBeenCalled();
    await waitFor(() => expect(document.head.querySelector('meta[name="robots"]'))
        .toHaveAttribute('content', 'noindex, nofollow'));
});

test('guests can toggle the TV display on and off from monthly standings', async () => {
    renderTv(null, '/leaderboard?view=monthly&month=2024-06');
    expect(screen.getByRole('heading', { name: 'June 2024 standings' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Team leaderboard' })).toHaveAttribute('href', '/team-leaderboard');
    const switchOff = screen.getByRole('switch', { name: 'TV mode', checked: false });
    await act(async () => fireEvent.click(switchOff));
    expect(screen.getByRole('heading', { name: 'June 2024 Leaderboard' })).toBeInTheDocument();
    const switchOn = screen.getByRole('switch', { name: 'TV mode', checked: true });
    expect(switchOn).toHaveFocus();
    expect(screen.queryByRole('searchbox')).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Team leaderboard' })).not.toBeInTheDocument();
    await act(async () => fireEvent.click(switchOn));
    expect(screen.getByRole('heading', { name: 'June 2024 standings' })).toBeInTheDocument();
    expect(screen.getByRole('switch', { name: 'TV mode', checked: false })).toHaveFocus();
    expect(screen.getByRole('searchbox')).toBeInTheDocument();
    expect(await screen.findByRole('table', { name: 'June 2024 player standings' })).toBeVisible();
    expect(global.fetch).toHaveBeenLastCalledWith(
        'https://app.usairsoftfield.com/api/leaderboard?view=monthly&page=1&month=2024-06', expect.any(Object));
});

test('legacy TV links keep their period and open for signed-in waiver players', async () => {
    renderTv(waiver, `${LEGACY_LEADERBOARD_TV_PATH}?view=monthly&month=2024-06`, true);
    expect(await screen.findByRole('heading', { name: 'June 2024 Leaderboard' })).toBeInTheDocument();
    await act(async () => fireEvent.click(screen.getByRole('switch', { name: 'TV mode', checked: true })));
    expect(screen.getByRole('heading', { name: 'June 2024 standings' })).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Dashboard' })).not.toBeInTheDocument();
});

test('the public TV view keeps the waiver kiosk confined to the waiver form', async () => {
    renderTv({ ...waiver, roles: { ...waiver.roles, STATIC: true } }, '/leaderboard?display=tv', true);
    expect(await screen.findByRole('heading', { name: 'Waiver kiosk' })).toBeInTheDocument();
    expect(screen.queryByRole('switch')).not.toBeInTheDocument();
});

test('renders and updates the same all-time standings as read-only TV rows', async () => {
    const session = renderTv();
    const board = await screen.findByRole('table', { name: 'All time player standings' });
    expect(within(board).getAllByRole('row')[1]).toHaveTextContent('Bravo');
    expect(within(board).queryByText('Waiver Only')).not.toBeInTheDocument();
    expect(within(board).queryByRole('link')).not.toBeInTheDocument();
    expect(within(board).getByText('15')).toHaveClass('field-lb-wins');
    expect(within(board).getByText('2')).toHaveClass('field-lb-losses');
    expect(await within(board).findByText('Prestige 2')).toBeInTheDocument();
    expect(within(board).getByRole('img', { name: 'Featured badge: Blackout Protocol' }))
        .toHaveAttribute('src', '/badges/thumbs/blackout-protocol.png');
    expect(global.fetch).toHaveBeenCalledTimes(1);
    const firstSignal = global.fetch.mock.calls[0][1].signal;
    players = [{ ...fixtures[1], points: 160 }, fixtures[0]];
    fireEvent(window, new Event('focus'));
    const updated = await screen.findByRole('table', { name: 'All time player standings' });
    expect(within(updated).getAllByRole('row')[1]).toHaveTextContent('Alpha');
    expect(global.fetch).toHaveBeenCalledTimes(2);
    expect(firstSignal.aborted).toBe(true);
    const currentSignal = global.fetch.mock.calls[1][1].signal;
    session.unmount();
    expect(screen.queryByRole('table')).not.toBeInTheDocument();
    expect(currentSignal.aborted).toBe(true);
});

test('removes stale TV rows on failure and recovers without reading private player records', async () => {
    renderTv();
    expect(await screen.findByText('Bravo')).toBeVisible();
    global.fetch.mockResolvedValueOnce({ ok: false, status: 503 });
    fireEvent(window, new Event('focus'));
    expect(await screen.findByRole('alert')).toHaveTextContent('Standings are temporarily unavailable');
    expect(screen.queryByRole('table')).not.toBeInTheDocument();
    fireEvent(window, new Event('focus'));
    expect(await screen.findByText('Bravo')).toBeVisible();
    expect(global.fetch).toHaveBeenCalledTimes(3);
});

test('scrolls through additional standings and resets to the top when switching periods in fullscreen', async () => {
    const now = new Date();
    const month = now.toLocaleDateString('en-US', { month: 'long', year: 'numeric' });
    const extras = Array.from({ length: 53 }, (_, index) => ({
        id: `extra-player-${index}`, name: `Player ${index}`, points: 60 - index, wins: 0, losses: 0, prestigeCount: 0,
    }));
    players = [...fixtures, ...extras];
    monthlyPlayers = [
        { ...fixtures[1], wins: 3, losses: 1, points: 33, careerPoints: 130 },
        { ...fixtures[0], wins: 1, losses: 2, points: 16, careerPoints: 150 },
        ...extras.map(row => ({ ...row, points: 0, careerPoints: row.points })),
    ];
    renderTv();
    const board = await screen.findByRole('table', { name: 'All time player standings' });
    expect(within(board).getAllByRole('row')).toHaveLength(26);
    expect(within(board).getAllByRole('row')[1]).toHaveTextContent('Bravo');
    expect(screen.queryByRole('navigation', { name: 'Standings pages' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Next' })).not.toBeInTheDocument();
    const scroller = screen.getByRole('region', { name: 'All-Time Leaderboard' });
    expect(scroller).toHaveAttribute('tabindex', '0');
    Object.defineProperties(scroller, {
        clientHeight: { configurable: true, value: 600 },
        scrollHeight: { configurable: true, value: 2400 },
    });

    const display = screen.getByRole('main');
    const fullscreenDescriptor = Object.getOwnPropertyDescriptor(document, 'fullscreenElement');
    const exitFullscreenDescriptor = Object.getOwnPropertyDescriptor(document, 'exitFullscreen');
    let fullscreenElement = null;
    Object.defineProperty(document, 'fullscreenElement', { configurable: true, get: () => fullscreenElement });
    const exitFullscreen = jest.fn(async () => {
        fullscreenElement = null;
        document.dispatchEvent(new Event('fullscreenchange'));
    });
    Object.defineProperty(document, 'exitFullscreen', { configurable: true, value: exitFullscreen });
    display.requestFullscreen = jest.fn(async () => {
        fullscreenElement = display;
        document.dispatchEvent(new Event('fullscreenchange'));
    });

    try {
        await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Full screen' })));
        expect(display.requestFullscreen).toHaveBeenCalledTimes(1);
        expect(screen.getByRole('button', { name: 'Exit full screen' })).toBeInTheDocument();
        expect(screen.queryByRole('link', { name: 'Back to staff' })).not.toBeInTheDocument();
        expect(scroller).toHaveFocus();

        scroller.scrollTop = 400;
        fireEvent.scroll(scroller);
        expect(within(board).queryByText('#26')).not.toBeInTheDocument();
        expect(global.fetch).toHaveBeenCalledTimes(1);
        scroller.scrollTop = 1750;
        fireEvent.scroll(scroller);
        expect(await within(board).findByText('#50')).toBeInTheDocument();
        expect(within(board).queryByText('#51')).not.toBeInTheDocument();
        expect(global.fetch).toHaveBeenLastCalledWith(
            'https://app.usairsoftfield.com/api/leaderboard?view=all&page=2', expect.any(Object));
        fireEvent.scroll(scroller);
        expect(await within(board).findByText('#55')).toBeInTheDocument();
        expect(within(board).getAllByRole('row')).toHaveLength(56);
        expect(global.fetch).toHaveBeenLastCalledWith(
            'https://app.usairsoftfield.com/api/leaderboard?view=all&page=3', expect.any(Object));
        const requestCount = global.fetch.mock.calls.length;
        fireEvent.scroll(scroller);
        expect(global.fetch).toHaveBeenCalledTimes(requestCount);

        const monthly = screen.getByRole('button', { name: 'Monthly', pressed: false });
        await act(async () => fireEvent.click(monthly));
        expect(monthly).toHaveAttribute('aria-pressed', 'true');
        expect(screen.getByRole('heading', { name: `${month} Leaderboard` })).toBeInTheDocument();
        const monthlyBoard = await screen.findByRole('table', { name: `${month} player standings` });
        const firstRow = within(monthlyBoard).getAllByRole('row')[1];
        expect(firstRow).toHaveTextContent('Alpha');
        expect(within(firstRow).getByText('33')).toHaveClass('field-lb-points');
        expect(scroller.scrollTop).toBe(0);
        expect(within(monthlyBoard).queryByText('#51')).not.toBeInTheDocument();
        expect(screen.getByRole('main')).toBe(display);
        expect(document.fullscreenElement).toBe(display);

        await act(async () => fireEvent.click(screen.getByRole('button', { name: 'All time', pressed: false })));
        expect(screen.getByRole('heading', { name: 'All-Time Leaderboard' })).toBeInTheDocument();
        const restored = await screen.findByRole('table', { name: 'All time player standings' });
        expect(within(restored).getAllByRole('row')[1]).toHaveTextContent('Bravo');
        expect(within(restored).queryByText('#26')).not.toBeInTheDocument();
        expect(document.fullscreenElement).toBe(display);
        expect(global.fetch).toHaveBeenLastCalledWith(
            'https://app.usairsoftfield.com/api/leaderboard?view=all&page=1', expect.any(Object));

        await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Exit full screen' })));
        expect(exitFullscreen).toHaveBeenCalledTimes(1);
        expect(screen.getByRole('button', { name: 'Full screen' })).toBeInTheDocument();

        await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Full screen' })));
        act(() => {
            fullscreenElement = null;
            document.dispatchEvent(new Event('fullscreenchange'));
        });
        expect(screen.getByRole('button', { name: 'Full screen' })).toBeInTheDocument();
        expect(screen.queryByRole('link', { name: 'Back to staff' })).not.toBeInTheDocument();
    } finally {
        if (fullscreenDescriptor) Object.defineProperty(document, 'fullscreenElement', fullscreenDescriptor);
        else delete document.fullscreenElement;
        if (exitFullscreenDescriptor) Object.defineProperty(document, 'exitFullscreen', exitFullscreenDescriptor);
        else delete document.exitFullscreen;
    }
});

test('keeps the TV display open when staff signs out', async () => {
    const session = renderTv(admin);
    expect(screen.queryByRole('link', { name: 'Back to staff' })).not.toBeInTheDocument();
    await act(async () => session.setUser(null));
    expect(screen.queryByRole('link', { name: 'Back to staff' })).not.toBeInTheDocument();
    expect(await screen.findByRole('table', { name: 'All time player standings' })).toBeInTheDocument();
    expect(global.fetch).toHaveBeenCalledTimes(1);
});

test('keeps the presentation visible when the browser rejects fullscreen', async () => {
    renderTv();
    await screen.findByRole('table', { name: 'All time player standings' });
    screen.getByRole('main').requestFullscreen = jest.fn().mockRejectedValue(new Error('Permission denied'));
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Full screen' })));
    expect(screen.getByRole('status')).toHaveTextContent('Use your browser’s full screen option');
    expect(await screen.findByRole('table', { name: 'All time player standings' })).toBeInTheDocument();
});
