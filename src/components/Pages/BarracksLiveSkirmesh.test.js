import React from 'react';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { HelmetProvider } from 'react-helmet-async';
import { MemoryRouter } from 'react-router-dom';
import BarracksTV from './BarracksTV';
import { LIVE_ROUNDS_PATH } from './FieldRoundsShared';

const originalFetch = global.fetch;
const endpoint = 'https://app.usairsoftfield.com/api/skirmesh/live';
const game = {
    id: 182863, name: 'Gridlock', fieldId: 530, isPaused: false,
    startTime: '2026-12-29T21:00:00Z',
    teams: [{ name: 'Camo', color: '#ffcc00', players: 18 }, { name: 'Solid', color: '#0044ff', players: 17 }],
};
let live, briefing, barracksClock, sectors, winner;

beforeEach(() => {
    jest.useFakeTimers();
    live = game;
    briefing = barracksClock = null;
    sectors = { revision: 0, active: false, sectors: Array.from({ length: 5 }, (_, i) => ({
        id: i + 1, owner: null, revision: 0,
    })) };
    winner = { revision: 0, active: false };
    global.fetch = jest.fn(async url => {
        const serverNow = new Date().toISOString();
        const route = url.replace('https://app.usairsoftfield.com', '');
        const data = {
            [LIVE_ROUNDS_PATH]: { serverNow, games: [], barracksClock },
            [LIVE_ROUNDS_PATH + '?briefing=1']: { briefing },
            '/api/hivefall/sectors': sectors,
            '/api/hivefall': winner,
            '/api/skirmesh/live': { live: Boolean(live), game: live, serverNow, refreshSeconds: 20, sync: { stale: false, asOf: serverNow } },
        }[route];
        return { ok: Boolean(data), json: async () => data };
    });
});

afterEach(() => {
    jest.useRealTimers();
    global.fetch = originalFetch;
});

async function showTV(path = '/barracks-tv') {
    const view = render(<HelmetProvider><MemoryRouter initialEntries={[path]}
        future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
        <BarracksTV />
    </MemoryRouter></HelmetProvider>);
    await act(async () => {});
    return view;
}

const advance = ms => act(async () => { jest.advanceTimersByTime(ms); });
const map = () => document.querySelector('.uw-tv iframe');

test('regular TV automatically shows the live USAW game, keeps the viewer on ticks and restores the board', async () => {
    live = null;
    const view = await showTV('/barracks-tv?field=1&gameid=999');
    expect(screen.getByText('No round on the board')).toBeVisible();
    expect(map()).toBeNull();
    live = game;
    await advance(21000);
    expect(global.fetch).toHaveBeenCalledWith(endpoint,
        expect.objectContaining({ credentials: 'omit', redirect: 'error' }));
    const frame = map();
    expect(new URL(frame.src).searchParams.get('gameid')).toBe(String(game.id));
    expect(new URL(frame.src).searchParams.get('layout')).toBe('map');
    expect(frame).not.toHaveAttribute('inert');
    expect(frame.getAttribute('allow')).toContain('autoplay');
    expect(screen.getByText('No round on the board')).not.toBeVisible();
    expect(screen.getByRole('main')).toHaveAttribute('data-holiday-hidden', 'true');
    expect(screen.getByText('Enable sound')).not.toBeVisible();
    expect(screen.getByRole('button', { name: 'Full screen' })).toBeVisible();
    await advance(11000);
    expect(map()).toBe(frame);
    live = null;
    await advance(96000);
    expect(map()).toBeNull();
    expect(screen.getByText('No round on the board')).toBeVisible();
    expect(screen.getByText('Enable sound')).toBeVisible();
    expect(screen.getByRole('main')).not.toHaveAttribute('data-holiday-hidden');
    view.unmount();
    const calls = global.fetch.mock.calls.length;
    await advance(120000);
    expect(global.fetch).toHaveBeenCalledTimes(calls);
});

test('the desk can return to the schedule for one match without disabling the next automatic start', async () => {
    await showTV();
    const refresh = () => act(async () => { window.dispatchEvent(new Event('online')); });
    const first = map();
    live = { ...game, isPaused: true };
    await refresh();
    expect(map()).toBe(first);
    fireEvent.click(screen.getByRole('button', { name: 'Show Barracks' }));
    await refresh();
    expect(map()).toBeNull();
    expect(screen.getByText('No round on the board')).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: 'Return to live map' }));
    expect(map()).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: 'Show Barracks' }));
    live = { ...game, id: game.id + 1 };
    await refresh();
    expect(new URL(map().src).searchParams.get('gameid')).toBe(String(live.id));
    live = { ...game, fieldId: 531 };
    await refresh();
    expect(map()).toBeNull();
    expect(screen.getByText('No round on the board')).toBeVisible();
});

test('a staff briefing and a safety countdown take priority over the live game', async () => {
    await showTV();
    expect(map()).toBeVisible();
    const refresh = () => act(async () => { document.dispatchEvent(new Event('visibilitychange')); });
    briefing = { gameId: 'round', title: 'Briefing', revision: 1, map: { marks: [], view: { zoom: 1, x: .5, y: .5 } } };
    await refresh();
    expect(screen.getByRole('region', { name: 'Round briefing' })).toBeVisible();
    expect(map()).toBeNull();
    briefing = null;
    barracksClock = { kind: 'safetyBrief', endsAt: new Date(Date.now() + 5000).toISOString() };
    await refresh();
    expect(screen.getByRole('timer', { name: 'Time until safety brief' })).toBeVisible();
    expect(map()).toBeNull();
    await advance(6000);
    await refresh();
    expect(screen.queryByRole('timer', { name: 'Time until safety brief' })).toBeNull();
    expect(map()).toBeNull();
    await advance(3000);
    await refresh();
    expect(map()).toBeVisible();
});

test('the live viewer yields to a sector broadcast and a winner reveal until both are off', async () => {
    await showTV();
    expect(map()).toBeVisible();
    const refresh = () => act(async () => { window.dispatchEvent(new Event('online')); });
    sectors = { ...sectors, revision: 1, active: true };
    await refresh();
    expect(screen.getByRole('main')).toHaveClass('hive-sectors-visible');
    expect(map()).toBeNull();
    winner = { revision: 1, active: true, team: 'solid', showId: 'tv-live-game' };
    await refresh();
    expect(screen.getByRole('main')).toHaveClass('hf-takeover-live');
    expect(map()).toBeNull();
    winner = { revision: 2, active: false };
    await refresh();
    expect(screen.getByRole('main')).toHaveClass('hive-sectors-visible');
    expect(map()).toBeNull();
    sectors = { ...sectors, revision: 2, active: false };
    await refresh();
    expect(map()).toBeVisible();
});

test.each(['event=hivefall', 'preview=effects'])('%s never subscribes to the Skirmesh viewer', async query => {
    await showTV('/barracks-tv?' + query);
    expect(document.querySelector('.uw-tv')).toBeNull();
    expect(global.fetch.mock.calls.some(([url]) => url === endpoint)).toBe(false);
});
