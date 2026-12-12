import React from 'react';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { HelmetProvider } from 'react-helmet-async';
import { Link, MemoryRouter } from 'react-router-dom';
import BarracksTV from './BarracksTV';
import { LIVE_ROUNDS_PATH } from './FieldRoundsShared';
import { mountBarracksAudio } from './barracks-audio';

jest.mock('./barracks-audio', () => ({ mountBarracksAudio: jest.fn() }));

test('Hivefall TV ignores a live sector broadcast while preserving the round, ballots, maps and winner reveal', async () => {
    const serverNow = '2026-12-12T18:00:00.000Z';
    const endsAt = '2026-12-12T18:25:00.000Z';
    const round = { id: 'round', title: 'Gridlock', startsAt: serverNow, endsAt, status: 'live',
        camoSpawn: 'Bravo', solidSpawn: 'Charlie', mapPins: { briefing: { x: .3, y: .6 } } };
    const next = { id: 'next', title: 'Heart of the Hive', status: 'queued', startsAt: '2026-12-12T18:35:00.000Z',
        endsAt: '2026-12-12T19:00:00.000Z' };
    let briefing = null;
    let winner = { revision: 0, active: false };
    const sectors = Array.from({ length: 5 }, (_, i) => ({ id: i + 1, owner: 'solid', revision: 1 }));
    const request = jest.fn(async path => {
        if (path === '/api/hivefall/sectors') return { active: true, revision: 1, sectors };
        if (path === '/api/hivefall') return winner;
        if (path === LIVE_ROUNDS_PATH + '?briefing=1') return { briefing };
        if (path === LIVE_ROUNDS_PATH + '?celebrationsAfter=1') return { cursor: 2, events: [
            { sequence: 2, kind: 'virtual', playerName: 'Rebel', patchName: 'Heart of the Hive MVP' },
        ] };
        return { serverNow, games: [round, next], celebrationCursor: 1,
            barracksClock: { kind: 'break', endsAt },
            poll: { title: 'Next game', options: [{ modeId: 'three-flag', label: '3 Flag', votes: 4 }], closesAt: endsAt },
            mvpPoll: { roundTitle: 'Supply Lines', startsAt: serverNow, closesAt: endsAt } };
    });
    const refresh = () => act(async () => { window.dispatchEvent(new Event('online')); });
    const audio = { setScene: jest.fn(), cue: jest.fn(), destroy: jest.fn() };
    mountBarracksAudio.mockReturnValue(audio);
    const { container } = render(<HelmetProvider><MemoryRouter initialEntries={['/barracks-tv?event=hivefall']}
        future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
        <Link to="/barracks-tv">Regular TV</Link>
        <Link to="/barracks-tv?event=hivefall">Event TV</Link>
        <BarracksTV request={request} />
    </MemoryRouter></HelmetProvider>);
    expect(await screen.findByRole('heading', { name: 'Gridlock' })).toBeVisible();
    expect(screen.getByRole('heading', { name: 'Operation Hivefall' }).querySelector('img')).toHaveAttribute(
        'src', 'https://app.usairsoftfield.com/assets/hivefall/emblem.svg');
    expect(screen.getByRole('heading', { name: next.title })).toBeVisible();
    expect(screen.getByRole('timer', { name: 'Round time remaining' })).toBeVisible();
    expect(screen.getByRole('timer', { name: 'Time until break ends' })).toBeVisible();
    expect(screen.getByText('4 votes')).toBeVisible();
    expect(screen.getByRole('link', { name: 'Scan or tap to vote' })).toBeVisible();
    expect(await screen.findByText('Heart of the Hive MVP')).toBeVisible();
    expect(audio.cue).toHaveBeenCalledWith('patch');
    expect(audio.setScene).toHaveBeenLastCalledWith('hive');
    const map = screen.getByRole('button', { name: 'Show Briefing on map' });
    fireEvent.click(map);
    expect(audio.setScene).toHaveBeenLastCalledWith('briefing');
    fireEvent.click(map);
    expect(audio.setScene).toHaveBeenLastCalledWith('hive');

    briefing = { gameId: round.id, title: round.title, revision: 1, map: { marks: [], view: { zoom: 1, x: .5, y: .5 } } };
    await refresh();
    expect(screen.getByRole('region', { name: 'Round briefing' })).toBeVisible();
    expect(audio.setScene).toHaveBeenLastCalledWith('briefing');
    briefing = null;
    winner = { revision: 1, active: true, team: 'camo', showId: 'event-victory', photoUrl: '/api/hivefall?photo=abc-123' };
    await refresh();
    expect(screen.getByAltText('Camo team winners')).toHaveAttribute('src', 'https://app.usairsoftfield.com/api/hivefall?photo=abc-123');
    expect(audio.setScene).toHaveBeenLastCalledWith('victory');
    expect(audio.cue).toHaveBeenCalledWith('victor-camo');
    winner = { revision: 2, active: false };
    await refresh();
    expect(screen.getByRole('heading', { name: 'Gridlock' })).toBeVisible();
    expect(audio.setScene).toHaveBeenLastCalledWith('hive');
    const sectorCalls = () => request.mock.calls.filter(([path]) => path === '/api/hivefall/sectors');
    expect(sectorCalls()).toHaveLength(0);
    expect(container.querySelector('.hsc-tv-host')).toBeNull();

    fireEvent.click(screen.getByRole('link', { name: 'Regular TV' }));
    expect(await screen.findByRole('region', { name: 'Operation Hivefall sector control board' })).toBeVisible();
    expect(sectorCalls()).toHaveLength(1);
    fireEvent.click(screen.getByRole('link', { name: 'Event TV' }));
    await refresh();
    expect(screen.getByRole('heading', { name: 'Gridlock' })).toBeVisible();
    expect(screen.getByRole('main')).not.toHaveClass('hive-sectors-visible');
    expect(container.querySelector('.hsc-tv-host')).toBeNull();
    expect(sectorCalls()).toHaveLength(1);
});

test('the effects preview still takes precedence over the event view', () => {
    mountBarracksAudio.mockReturnValue({ setScene: jest.fn(), destroy: jest.fn() });
    const request = jest.fn();
    render(<HelmetProvider><MemoryRouter initialEntries={['/barracks-tv?event=hivefall&preview=effects']}
        future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
        <BarracksTV request={request} />
    </MemoryRouter></HelmetProvider>);
    expect(screen.getByRole('heading', { name: 'Barracks TV effects' })).toBeVisible();
    expect(request).not.toHaveBeenCalled();
});

test('the TV changes scene before a reveal, pauses for both maps, and restores the current board', async () => {
    const serverNow = '2026-11-16T18:00:00.000Z';
    const round = {
        id: '4705884b-9fea-4206-bb3a-e7cbdebe2184', status: 'live', title: 'Countdown',
        startsAt: serverNow, endsAt: '2026-11-16T18:25:00.000Z', mapPins: { briefing: { x: .25, y: .8 } },
    };
    const sectors = Array.from({ length: 5 }, (_, i) => ({ id: i + 1, owner: null, revision: 0 }));
    let board = { revision: 0, active: false, sectors };
    let winner = { revision: 0, active: false };
    let briefing = null;
    const request = async path => {
        if (path === '/api/hivefall/sectors') return board;
        if (path === '/api/hivefall') return winner;
        if (path === LIVE_ROUNDS_PATH + '?briefing=1') return { briefing };
        return { serverNow, games: [round] };
    };
    const refresh = () => act(async () => { window.dispatchEvent(new Event('online')); });
    let scene;
    const reveals = [];
    const destroy = jest.fn();
    mountBarracksAudio.mockReturnValue({
        setScene: value => { scene = value; },
        cue: name => { if (name) reveals.push([scene, name]); },
        destroy,
    });
    const { unmount } = render(<HelmetProvider><MemoryRouter future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
        <BarracksTV request={request} />
    </MemoryRouter></HelmetProvider>);
    const pin = await screen.findByRole('button', { name: 'Show Briefing on map' });
    expect(scene).toBe('lobby');
    fireEvent.click(pin);
    expect(scene).toBe('briefing');
    fireEvent.click(pin);
    expect(scene).toBe('lobby');

    board = { ...board, revision: 1, active: true };
    await refresh();
    expect(scene).toBe('hive');
    board = { ...board, revision: 2, sectors: [{ ...sectors[0], owner: 'camo', revision: 2 }, ...sectors.slice(1)] };
    await refresh();
    winner = { revision: 1, active: true, team: 'solid', showId: 'sound-test', photoUrl: null };
    await refresh();
    expect(reveals).toEqual([['hive', 'camo'], ['victory', 'victor-solid']]);

    briefing = { gameId: round.id, title: round.title, revision: 1, map: { marks: [], view: { zoom: 1, x: .5, y: .5 } } };
    await refresh();
    expect(scene).toBe('briefing');
    winner = { revision: 2, active: false };
    await refresh();
    expect(scene).toBe('briefing');
    briefing = null;
    await refresh();
    expect(scene).toBe('hive');
    expect(reveals).toHaveLength(2);
    board = { ...board, revision: 3, active: false };
    await refresh();
    expect(scene).toBe('lobby');
    expect(mountBarracksAudio).toHaveBeenCalledTimes(1);
    unmount();
    expect(destroy).toHaveBeenCalledTimes(1);
});
