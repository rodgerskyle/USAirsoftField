import React from 'react';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { HelmetProvider } from 'react-helmet-async';
import { MemoryRouter } from 'react-router-dom';
import { mountBarracksAudio } from './barracks-audio';
import BarracksTV from './BarracksTV';
import { LIVE_ROUNDS_PATH } from './FieldRoundsShared';
import { holidayForDate, holidayThemes } from './holiday-themes';

jest.mock('./barracks-audio', () => ({ mountBarracksAudio: jest.fn() }));

async function openTV(path = '/barracks-tv') {
    const audio = { setScene: jest.fn(), setHoliday: jest.fn(), cue: jest.fn(), destroy: jest.fn() };
    mountBarracksAudio.mockReturnValue(audio);
    const serverNow = '2026-07-04T19:00:00.000Z';
    const game = { id: '1', status: 'live', title: 'Gridlock', startsAt: serverNow,
        endsAt: '2026-07-04T19:18:00.000Z', mapPins: { briefing: { x: .2, y: .5 } } };
    let holidayTV = { mode: 'auto', id: 'fourth' };
    const request = jest.fn(async route => route === LIVE_ROUNDS_PATH ? { serverNow, games: [game], holidayTV } : {});
    const tv = render(<HelmetProvider><MemoryRouter initialEntries={[path]}
        future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
        <BarracksTV request={request} />
    </MemoryRouter></HelmetProvider>);
    await screen.findByRole('heading', { name: 'Gridlock' });
    const refresh = value => act(async () => {
        holidayTV = value;
        document.dispatchEvent(new Event('visibilitychange'));
    });
    return { audio, request, refresh, tv };
}

test('the public board follows staff changes, preserves the timer and mixer, and falls back safely', async () => {
    const { audio, request, refresh, tv } = await openTV();
    const root = screen.getByRole('main');
    const timer = screen.getByRole('timer', { name: 'Round time remaining' });
    expect(audio.setHoliday).toHaveBeenLastCalledWith(expect.objectContaining({ id: 'fourth' }));
    for (const theme of holidayThemes) {
        await refresh({ mode: 'manual', id: theme.id });
        expect(audio.setHoliday).toHaveBeenLastCalledWith(theme);
        expect(root).toHaveAttribute('data-holiday', theme.id);
        expect(root.querySelectorAll('[data-hol-ribbon]')).toHaveLength(1);
        expect(root.querySelector('[data-hol-ribbon]')).toHaveTextContent(theme.name);
        const trim = root.querySelector('[data-hol-ribbon] img');
        expect(trim).toHaveAttribute('src', 'https://app.usairsoftfield.com/assets/usaw-trim-' + theme.id + '.webp');
        expect(trim).toHaveAttribute('alt', '');
        expect(trim.closest('.tv-frame-content')).toBeNull();
        expect(root.querySelector('header')).toBeVisible();
        expect(screen.getByRole('timer', { name: 'Round time remaining' })).toBe(timer);
    }
    fireEvent.error(root.querySelector('.hol-trim'));
    expect(root.querySelector('.hol-trim')).toBeNull();
    expect(root.querySelector('[data-hol-ribbon]')).toHaveTextContent('New Year’s Eve');
    expect(screen.getByRole('timer', { name: 'Round time remaining' })).toBe(timer);
    const map = screen.getByRole('button', { name: 'Show Briefing on map' });
    fireEvent.click(map);
    expect(root).toHaveAttribute('data-holiday-hidden', 'true');
    expect(audio.setScene).toHaveBeenLastCalledWith('briefing');
    fireEvent.click(map);
    expect(root).not.toHaveAttribute('data-holiday-hidden');
    expect(audio.setScene).toHaveBeenLastCalledWith('lobby');

    await refresh({ id: 'not-in-the-catalog' });
    expect(audio.setHoliday).toHaveBeenLastCalledWith(null);
    expect(root).not.toHaveAttribute('data-holiday');
    expect(root.querySelector('[data-hol-ribbon]')).toBeNull();
    await refresh({ id: 'winter' });
    await refresh(undefined);
    expect(audio.setHoliday).toHaveBeenLastCalledWith(null);
    expect(root.querySelector('[data-hol-ribbon]')).toBeNull();
    expect(mountBarracksAudio).toHaveBeenCalledTimes(1);
    expect(request.mock.calls.every(([, options]) => !options?.method || options.method === 'GET')).toBe(true);
    tv.unmount();
    expect(audio.destroy).toHaveBeenCalledTimes(1);
});

test('the Hivefall screen keeps its own soundtrack even on a holiday', async () => {
    const { audio } = await openTV('/barracks-tv?event=hivefall');
    expect(screen.getByRole('heading', { name: 'Operation Hivefall' })).toBeVisible();
    expect(audio.setScene).toHaveBeenLastCalledWith('hive');
    expect(audio.setHoliday).not.toHaveBeenCalled();
});

test('the Christmas theme takes over from Winter Break only on December 24–26', async () => {
    const { audio, refresh } = await openTV();
    const root = screen.getByRole('main');
    const winter = holidayThemes.find(theme => theme.id === 'winter');
    const christmas = holidayThemes.find(theme => theme.id === 'christmas');
    expect(christmas.name).toMatch(/Christmas/);
    expect(christmas.music).not.toBe(winter.music);
    expect(christmas.effect).not.toBe(winter.effect);
    const calendar = [
        [20, 'standard'], [21, 'winter'], [22, 'winter'], [23, 'winter'],
        [24, 'christmas'], [25, 'christmas'], [26, 'christmas'],
        [27, 'winter'], [28, 'winter'], [29, 'winter'], [30, 'winter'], [31, 'nye'],
    ];
    for (const [day, expected] of calendar) {
        const id = holidayForDate('2026-12-' + day);
        expect(id).toBe(expected);
        await refresh({ mode: 'auto', id });
        expect(root.dataset.holiday || 'standard').toBe(expected);
        expect(audio.setHoliday).toHaveBeenLastCalledWith(holidayThemes.find(theme => theme.id === expected) || null);
    }
    expect(mountBarracksAudio).toHaveBeenCalledTimes(1);
});
