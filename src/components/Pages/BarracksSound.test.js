import React from 'react';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { HelmetProvider } from 'react-helmet-async';
import { MemoryRouter } from 'react-router-dom';
import BarracksTV from './BarracksTV';
import { LIVE_ROUNDS_PATH } from './FieldRoundsShared';
import { mountBarracksAudio } from './barracks-audio';

jest.mock('./barracks-audio', () => ({ mountBarracksAudio: jest.fn() }));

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
