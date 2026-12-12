import React from 'react';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { HelmetProvider } from 'react-helmet-async';
import { MemoryRouter } from 'react-router-dom';
import BarracksTV from './BarracksTV';
import { LIVE_ROUNDS_PATH } from './FieldRoundsShared';

test.each(['/barracks-tv', '/barracks-tv?event=hivefall'])('%s only prompts registration between games when requested', async path => {
    jest.useFakeTimers();
    try {
        const start = Date.now();
        const at = seconds => new Date(start + seconds * 1000).toISOString();
        const round = { id: 'round', title: 'Courtyard', status: 'queued', startsAt: at(120), endsAt: at(900),
            mapPins: { briefing: { x: .2, y: .5 } } };
        const reminder = { gameId: 'round', until: at(2), configLabel: 'Private label' };
        let skirmeshReminder;
        let offline = false;
        let games = [round];
        const request = async route => {
            if (route !== LIVE_ROUNDS_PATH) return {};
            if (offline) throw Error('Offline');
            return { serverNow: new Date().toISOString(), games, skirmeshReminder,
                barracksClock: { kind: 'break', endsAt: at(120) } };
        };
        const refresh = () => act(async () => { document.dispatchEvent(new Event('visibilitychange')); });
        const prompt = () => screen.queryByRole('region', { name: 'Skirmesh registration' });
        render(<HelmetProvider><MemoryRouter initialEntries={[path]} future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
            <BarracksTV request={request} />
        </MemoryRouter></HelmetProvider>);
        await act(async () => {});
        const timer = screen.getByRole('timer', { name: 'Time until break ends' });
        expect(prompt()).toBeNull();
        skirmeshReminder = reminder;
        await refresh();
        expect(prompt()).toHaveTextContent('Courtyard');
        expect(prompt()).toHaveTextContent('before every Skirmesh game');
        expect(prompt()).toHaveTextContent('Get a rental at check-in');
        expect(prompt()).toHaveTextContent('Camo · Yellow');
        expect(prompt()).toHaveTextContent('Solid · Blue');
        expect(prompt()).not.toHaveTextContent('Private label');
        const map = screen.getByRole('button', { name: 'Show Briefing on map' });
        fireEvent.click(map);
        expect(prompt()).toBeNull();
        fireEvent.click(map);
        expect(prompt()).toBeVisible();
        await act(async () => { jest.advanceTimersByTime(2500); });
        expect(prompt()).toBeNull();
        expect(screen.getByRole('timer', { name: 'Time until break ends' })).toBe(timer);
        skirmeshReminder = { ...reminder, until: at(90) };
        games = [round, { ...round, id: 'playing', status: 'live', startsAt: at(-20) }];
        await refresh();
        expect(prompt()).toBeNull();
        games = [{ ...round, status: 'cancelled' }];
        await refresh();
        expect(prompt()).toBeNull();
        games = [round];
        await refresh();
        expect(prompt()).toBeVisible();
        skirmeshReminder = null;
        await refresh();
        expect(prompt()).toBeNull();
        skirmeshReminder = { ...reminder, until: at(90) };
        await refresh();
        expect(prompt()).toBeVisible();
        offline = true;
        await refresh();
        expect(prompt()).toBeNull();
    } finally { jest.useRealTimers(); }
});
