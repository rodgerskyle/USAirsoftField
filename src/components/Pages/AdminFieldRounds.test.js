import React from 'react';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { HelmetProvider } from 'react-helmet-async';
import { MemoryRouter } from 'react-router-dom';
import AdminFieldRounds from './AdminFieldRounds';
import BarracksTV from './BarracksTV';
import { COMPANION_GAME_MODES } from './companionGameModes';
import { fieldTimeISO, LIVE_ROUNDS_PATH, ROUND_CATALOG_PATH, STAFF_ROUNDS_PATH } from './FieldRoundsShared';

const serverNow = '2026-11-16T18:00:00.000Z';
const briefingPath = LIVE_ROUNDS_PATH + '?briefing=1';
const scheduled = {
    id: '4705884b-9fea-4206-bb3a-e7cbdebe2184', revision: 6, status: 'queued',
    title: 'Countdown', startsAt: '2026-11-16T18:15:00.000Z', endsAt: '2026-11-16T18:40:00.000Z',
    location: 'Main field', briefingLocation: 'Barracks', camoSpawn: 'Alpha HQ', solidSpawn: 'Foxtrot HQ',
};
const playing = { ...scheduled, status: 'live', revision: 7, startsAt: serverNow, endsAt: '2026-11-16T18:25:00.000Z' };
const catalog = { minOptions: 2, maxOptions: 7, sections: [{ name: 'Field games', modes: [
    { id: 'countdown', name: 'Countdown' }, { id: 'three-flag', name: '3 Flag' }, { id: 'downed-pilot', name: 'Downed Pilot' },
] }] };

function mockStaffRequest({ current, onWrite }) {
    return jest.fn(async (path, options) => {
        if (path === ROUND_CATALOG_PATH) return catalog;
        if (options.method === 'POST') return onWrite(options.body);
        return { serverNow, isStaff: true, poll: null, games: current() };
    });
}

test('starts a staff-controlled round against its revision and reloads the official timer', async () => {
    let game = scheduled;
    const request = mockStaffRequest({ current: () => [game], onWrite: () => {
        game = playing;
        return { ok: true, gameId: game.id };
    } });
    render(<AdminFieldRounds request={request} />);
    expect(await screen.findByRole('link', { name: 'Open Barracks TV' })).toHaveAttribute('href', '/barracks-tv');
    expect(screen.getByRole('link', { name: 'Preview TV effects' })).toHaveAttribute('href', '/barracks-tv?preview=effects');
    expect(screen.queryByRole('link', { name: /Hivefall|Operation Series|Event round controls/i })).toBeNull();
    expect(screen.queryByRole('button', { name: /Heart of the Hive/i })).toBeNull();
    fireEvent.click(await screen.findByRole('button', { name: 'Start now' }));

    await screen.findByRole('button', { name: 'End round' });
    expect(request).toHaveBeenCalledWith(LIVE_ROUNDS_PATH, expect.objectContaining({
        method: 'POST', body: { action: 'startRound', gameId: scheduled.id, revision: 6 },
    }));
    expect(screen.getByRole('timer')).toHaveTextContent('25:00');
});

test('keeps a draft through temporary staff verification failure and retries the protected board', async () => {
    let offline = false;
    const request = jest.fn(async path => {
        if (path === ROUND_CATALOG_PATH) return catalog;
        if (path !== STAFF_ROUNDS_PATH) throw new Error('Expected protected board');
        if (offline) throw Object.assign(new Error('Verification unavailable.'), { status: 503 });
        return { serverNow, isStaff: true, poll: null, games: [] };
    });
    render(<AdminFieldRounds request={request} />);
    const form = within(await screen.findByRole('region', { name: 'Schedule a round' }));
    const field = await form.findByLabelText('Camo respawn');
    fireEvent.change(field, { target: { value: 'Keep this location' } });
    offline = true;
    fireEvent.click(screen.getByRole('button', { name: 'Refresh board' }));
    await screen.findByText(/Verification unavailable/);
    expect(field).toBeDisabled();
    offline = false;
    fireEvent.click(screen.getByRole('button', { name: 'Refresh board' }));
    await waitFor(() => expect(field).toBeEnabled());
    expect(field).toHaveValue('Keep this location');
});

test('writes a scheduled mode with official California time and both team respawns', async () => {
    const request = mockStaffRequest({ current: () => [], onWrite: () => ({ ok: true }) });
    render(<AdminFieldRounds request={request} />);
    const schedule = within(await screen.findByRole('region', { name: 'Schedule a round' }));
    fireEvent.change(await schedule.findByLabelText('Game mode'), { target: { value: 'three-flag' } });
    fireEvent.change(schedule.getByLabelText('Game name'), { target: { value: 'Opening round' } });
    fireEvent.change(schedule.getByLabelText('Start time · California'), { target: { value: '2026-11-16T10:35' } });
    fireEvent.change(schedule.getByLabelText('Camo respawn'), { target: { value: 'Alpha HQ' } });
    fireEvent.change(schedule.getByLabelText('Solid respawn'), { target: { value: 'Foxtrot HQ' } });
    fireEvent.click(schedule.getByRole('button', { name: 'Add to field schedule' }));

    await screen.findByText('Round added to the field schedule.');
    expect(request).toHaveBeenCalledWith(LIVE_ROUNDS_PATH, expect.objectContaining({
        method: 'POST', body: expect.objectContaining({
            action: 'createGame', modeId: 'three-flag', title: 'Opening round', startsAt: '2026-11-16T18:35:00.000Z',
            staffControlled: true, camoSpawn: 'Alpha HQ', solidSpawn: 'Foxtrot HQ',
        }),
    }));
});

test('switches a queued Countdown finale to Operation Hivefall without shortening the round to the objective timer', async () => {
    const game = { ...scheduled, modeId: 'countdown' };
    const onWrite = jest.fn(() => ({ ok: true, gameId: game.id }));
    const request = mockStaffRequest({ current: () => [game], onWrite });
    const finale = COMPANION_GAME_MODES.find(mode => mode.id === 'operation-hivefall');
    const withFinale = (path, options) => path === ROUND_CATALOG_PATH
        ? Promise.resolve({ ...catalog, sections: [...catalog.sections, { name: 'Additional formats', modes: [finale] }] })
        : request(path, options);
    render(<AdminFieldRounds request={withFinale} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Edit round' }));
    const edit = within(screen.getByRole('form', { name: 'Edit Countdown' }));
    fireEvent.change(edit.getByLabelText('Game mode'), { target: { value: 'operation-hivefall' } });
    expect(edit.getByLabelText('Game name')).toHaveValue('Operation Hivefall');
    fireEvent.click(edit.getByRole('button', { name: 'Save changes' }));
    await screen.findByText('Round updated on the field schedule.');
    expect(onWrite).toHaveBeenCalledWith(expect.objectContaining({
        action: 'updateGame', gameId: game.id, modeId: 'operation-hivefall', title: 'Operation Hivefall',
        durationMinutes: 25, startsAt: game.startsAt,
    }));
});

test('edits the selected queued game in place, keeping the mode and untouched pins when renaming it', async () => {
    let game = { ...scheduled, modeId: 'countdown', notes: 'Original briefing', mapPins: { fob2: { label: 'Bridge' } } };
    const first = { ...scheduled, modeId: 'three-flag', title: '3 Flag', id: 'dd24c833-e9ce-4fd1-904d-f31554bf8f30',
        startsAt: '2026-11-16T18:01:00.000Z', endsAt: '2026-11-16T18:11:00.000Z' };
    const onWrite = jest.fn(body => {
        game = { ...game, ...body, status: 'scheduled', revision: 7, endsAt: '2026-11-17T21:30:00.000Z' };
        return { ok: true, gameId: body.gameId };
    });
    render(<AdminFieldRounds request={mockStaffRequest({ current: () => [first, game], onWrite })} />);
    const buttons = await screen.findAllByRole('button', { name: 'Edit round' });
    fireEvent.click(buttons[1]);
    const edit = within(screen.getByRole('form', { name: 'Edit Countdown' }));
    expect(edit.getByLabelText('Game name')).toHaveValue('Countdown');
    expect(edit.getByLabelText('Game mode')).toHaveValue('countdown');
    expect(edit.getByLabelText(/Start date and time/)).toHaveValue('2026-11-16T10:15');
    expect(edit.getByLabelText('Duration (minutes)')).toHaveValue(25);
    expect(edit.getByLabelText('Briefing notes')).toHaveValue('Original briefing');
    expect(edit.getByLabelText(/Wait for staff/)).toBeChecked();
    const fields = [
        ['Game name', 'Heart of the Hive'], [/Start date and time/, '2026-11-17T13:10'],
        ['Duration (minutes)', '20'], ['Field location', 'Hive'], ['Briefing location', 'Courtyard'],
        ['Camo respawn', 'Bravo'], ['Solid respawn', 'Charlie'], ['Briefing notes', 'Final sector'],
    ];
    fields.forEach(([label, value]) => fireEvent.change(edit.getByLabelText(label), { target: { value } }));
    fireEvent.click(edit.getByLabelText(/Wait for staff/));
    fireEvent.click(edit.getByRole('button', { name: 'Save changes' }));
    await screen.findByRole('heading', { name: 'Heart of the Hive' });
    expect(screen.getByRole('heading', { name: '3 Flag' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Save changes' })).not.toBeInTheDocument();
    expect(onWrite).toHaveBeenCalledTimes(1);
    expect(onWrite).toHaveBeenCalledWith({
        action: 'updateGame', gameId: scheduled.id, revision: 6, title: 'Heart of the Hive', modeId: 'countdown',
        startsAt: '2026-11-17T21:10:00.000Z', durationMinutes: 20, staffControlled: false,
        location: 'Hive', briefingLocation: 'Courtyard', camoSpawn: 'Bravo', solidSpawn: 'Charlie', notes: 'Final sector',
    });
});

test('clears the last queued pin, keeps a delayed timestamp, and only updates the default name with the mode', async () => {
    const game = { ...scheduled, modeId: 'countdown', status: 'delayed', mapPins: { briefing: { x: .1, y: .6 } },
        startsAt: '2026-11-16T17:55:14.532Z', endsAt: '2026-11-16T18:20:14.532Z' };
    const onWrite = jest.fn(() => ({ ok: true, gameId: game.id }));
    render(<AdminFieldRounds request={mockStaffRequest({ current: () => [game], onWrite })} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Edit round' }));
    const edit = within(screen.getByRole('form', { name: 'Edit Countdown' }));
    fireEvent.change(edit.getByLabelText('Game mode'), { target: { value: 'three-flag' } });
    expect(edit.getByLabelText('Game name')).toHaveValue('3 Flag');
    fireEvent.change(edit.getByLabelText('Game name'), { target: { value: 'Sector 2' } });
    fireEvent.change(edit.getByLabelText('Game mode'), { target: { value: 'downed-pilot' } });
    expect(edit.getByLabelText('Game name')).toHaveValue('Sector 2');
    fireEvent.click(edit.getByText('Place map pins'));
    fireEvent.click(edit.getByRole('button', { name: 'Clear Briefing pin' }));
    fireEvent.click(edit.getByLabelText(/Wait for staff/));
    fireEvent.click(edit.getByRole('button', { name: 'Save changes' }));
    expect(edit.getByRole('alert')).toHaveTextContent(/future time/);
    expect(onWrite).not.toHaveBeenCalled();
    fireEvent.click(edit.getByLabelText(/Wait for staff/));
    fireEvent.click(edit.getByRole('button', { name: 'Save changes' }));
    await screen.findByText('Round updated on the field schedule.');
    expect(onWrite).toHaveBeenCalledWith(expect.objectContaining({
        action: 'updateGame', gameId: game.id, revision: game.revision, title: 'Sector 2', modeId: 'downed-pilot',
        startsAt: game.startsAt, staffControlled: true, extendedPins: true, mapPins: {},
    }));
});

test('holds edits across refresh, requires reload after a new revision and lets staff discard without writing', async () => {
    let game = { ...scheduled, modeId: 'countdown', status: 'scheduled' };
    const onWrite = jest.fn();
    render(<AdminFieldRounds request={mockStaffRequest({ current: () => [game], onWrite })} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Edit round' }));
    const card = within(screen.getByRole('article'));
    expect(card.getByLabelText(/Wait for staff/)).not.toBeChecked();
    fireEvent.change(card.getByLabelText('Game name'), { target: { value: 'My draft' } });
    game = { ...game, revision: 7, title: 'On another device' };
    fireEvent.click(screen.getByRole('button', { name: 'Refresh board' }));
    await card.findByText(/round changed while you were editing/);
    expect(card.getByLabelText('Game name')).toHaveValue('My draft');
    expect(card.getByRole('button', { name: 'Save changes' })).toBeDisabled();
    fireEvent.click(card.getByRole('button', { name: 'Reload latest round' }));
    expect(card.getByLabelText('Game name')).toHaveValue('On another device');
    fireEvent.change(card.getByLabelText('Game name'), { target: { value: 'Unsaved' } });
    fireEvent.click(card.getByRole('button', { name: 'Discard changes' }));
    fireEvent.click(card.getByRole('button', { name: 'Edit round' }));
    expect(card.getByLabelText('Game name')).toHaveValue('On another device');
    expect(onWrite).not.toHaveBeenCalled();
});

test('an automatic start closes the schedule editor and keeps only live location edits available', async () => {
    let game = { ...scheduled, status: 'scheduled', modeId: 'countdown' };
    const onWrite = jest.fn();
    render(<AdminFieldRounds request={mockStaffRequest({ current: () => [game], onWrite })} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Edit round' }));
    expect(screen.getByRole('button', { name: 'Save changes' })).toBeInTheDocument();
    game = { ...game, startsAt: serverNow };
    fireEvent.click(screen.getByRole('button', { name: 'Refresh board' }));
    await screen.findByText('Edit round locations');
    expect(screen.queryByRole('button', { name: 'Save changes' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Edit round' })).not.toBeInTheDocument();
    expect(onWrite).not.toHaveBeenCalled();
});

test('saves map-relative tap and keyboard positions when scheduling a round', async () => {
    const request = mockStaffRequest({ current: () => [], onWrite: () => ({ ok: true }) });
    render(<AdminFieldRounds request={request} />);
    const schedule = within(await screen.findByRole('region', { name: 'Schedule a round' }));
    fireEvent.click(schedule.getByText('Place map pins'));
    const briefing = await schedule.findByRole('button', { name: 'Place Briefing pin on field map' });
    jest.spyOn(briefing, 'getBoundingClientRect').mockReturnValue({ left: 20, top: 10, width: 400, height: 225 });
    fireEvent.click(briefing, { detail: 1, clientX: 120, clientY: 190 });
    expect(schedule.getByText('Briefing pin placed.')).toBeInTheDocument();

    fireEvent.click(schedule.getByRole('button', { name: 'Camo respawn', exact: true }));
    fireEvent.keyDown(schedule.getByRole('button', { name: 'Place Camo respawn pin on field map' }), { key: 'ArrowRight' });
    fireEvent.click(schedule.getByRole('button', { name: 'Add to field schedule' }));

    await screen.findByText('Round added to the field schedule.');
    expect(request).toHaveBeenCalledWith(LIVE_ROUNDS_PATH, expect.objectContaining({
        method: 'POST', body: expect.objectContaining({
            action: 'createGame', mapPins: { briefing: { x: .25, y: .8 }, camo: { x: .51, y: .5 } },
        }),
    }));
    expect(schedule.getByText('Camo respawn pin unset.')).toBeInTheDocument();
});

test('clears the last pin from an existing round against its revision', async () => {
    let round = { ...playing, mapPins: { solid: { x: .8, y: .25 } } };
    const request = mockStaffRequest({ current: () => [round], onWrite: () => {
        round = { ...round, revision: 8, mapPins: {} };
        return { ok: true };
    } });
    render(<AdminFieldRounds request={request} />);
    const card = within(await screen.findByRole('article'));
    fireEvent.click(card.getByText('Edit round locations'));
    fireEvent.click(card.getByText('Place map pins'));
    fireEvent.click(card.getByRole('button', { name: 'Solid respawn', exact: true }));
    fireEvent.click(card.getByRole('button', { name: 'Clear Solid respawn pin' }));
    fireEvent.change(card.getByLabelText('Briefing location'), { target: { value: 'Hive entry' } });
    fireEvent.click(card.getByRole('button', { name: 'Save round locations' }));

    await screen.findByText('Round locations updated.');
    expect(request).toHaveBeenCalledWith(LIVE_ROUNDS_PATH, expect.objectContaining({
        method: 'POST', body: {
            action: 'updateSpawns', gameId: playing.id, revision: 7,
            briefingLocation: 'Hive entry', camoSpawn: 'Alpha HQ', solidSpawn: 'Foxtrot HQ', mapPins: {},
        },
    }));
});

test('omits unchanged pins when saving an existing round’s text locations', async () => {
    const round = { ...playing, mapPins: { camo: { x: .29, y: .6 } } };
    const request = mockStaffRequest({ current: () => [round], onWrite: () => ({ ok: true }) });
    render(<AdminFieldRounds request={request} />);
    const card = within(await screen.findByRole('article'));
    fireEvent.click(card.getByText('Edit round locations'));
    fireEvent.change(card.getByLabelText('Camo respawn'), { target: { value: 'New Camo HQ' } });
    fireEvent.click(card.getByRole('button', { name: 'Save round locations' }));

    await screen.findByText('Round locations updated.');
    expect(request).toHaveBeenCalledWith(LIVE_ROUNDS_PATH, expect.objectContaining({
        method: 'POST', body: {
            action: 'updateSpawns', gameId: playing.id, revision: 7,
            briefingLocation: 'Barracks', camoSpawn: 'New Camo HQ', solidSpawn: 'Foxtrot HQ',
        },
    }));
});

test('uses catalog options for voting and publishes a staff-selected winner from a tie', async () => {
    const pollId = '95f68466-2c3d-4259-9801-9b449d9be09e';
    let poll = null;
    const request = jest.fn(async (path, options) => {
        if (path === ROUND_CATALOG_PATH) return catalog;
        if (options.method !== 'POST') return { games: [], poll, serverNow, isStaff: true };
        if (options.body.action === 'createPoll') {
            poll = { id: pollId, title: 'What should we play next?', closesAt: options.body.closesAt, closed: false,
                options: [{ modeId: 'countdown', label: 'Countdown', votes: 1 }, { modeId: 'three-flag', label: '3 Flag', votes: 1 }],
                totalVotes: 2, winnerModeIds: ['countdown', 'three-flag'] };
        }
        if (options.body.action === 'closePoll') poll = { ...poll, closed: true };
        if (options.body.action === 'publishWinner') poll = { ...poll, publishedGameId: scheduled.id };
        return { ok: true };
    });
    const confirm = jest.spyOn(window, 'confirm').mockReturnValue(true);
    try {
        render(<AdminFieldRounds request={request} />);
        const voting = within(await screen.findByRole('region', { name: 'Player voting' }));
        fireEvent.click(await voting.findByRole('checkbox', { name: 'Downed Pilot' }));
        fireEvent.click(voting.getByRole('button', { name: 'Open voting' }));
        const close = await voting.findByRole('button', { name: 'Close this vote' });
        expect(request).toHaveBeenCalledWith(LIVE_ROUNDS_PATH, expect.objectContaining({ method: 'POST', body: expect.objectContaining({
            action: 'createPoll', options: ['countdown', 'three-flag'], closesAt: '2026-11-16T18:10:00.000Z',
        }) }));

        fireEvent.click(close);
        const publish = within(await screen.findByRole('region', { name: 'Publish the vote winner' }));
        fireEvent.change(publish.getByLabelText('Winning mode'), { target: { value: 'three-flag' } });
        fireEvent.click(publish.getByRole('button', { name: 'Publish winning round' }));
        await screen.findByText('Winning round published.');
        expect(request).toHaveBeenCalledWith(LIVE_ROUNDS_PATH, expect.objectContaining({ method: 'POST', body: expect.objectContaining({
            action: 'publishWinner', pollId, modeId: 'three-flag',
        }) }));
    } finally {
        confirm.mockRestore();
    }
});

const currentPoll = {
    id: '95f68466-2c3d-4259-9801-9b449d9be09e', title: 'Which mode is next?',
    closesAt: '2026-11-16T18:15:00.000Z', closed: false, totalVotes: 8, winnerModeIds: ['countdown'],
    options: [{ modeId: 'countdown', label: 'Countdown', votes: 5 }, { modeId: 'three-flag', label: '3 Flag', votes: 3 }],
};

test.each([
    ['open', {}],
    ['closed with a scheduled winner', { closed: true, publishedGameId: scheduled.id }],
    ['expired', { closesAt: serverNow }],
])('staff can clear an %s vote and immediately open a fresh vote', async (_, state) => {
    let poll = { ...currentPoll, ...state };
    const request = jest.fn(async (path, options) => {
        if (path === ROUND_CATALOG_PATH) return catalog;
        if (options.method !== 'POST') return { serverNow, isStaff: true, games: [scheduled], poll };
        poll = null;
        return { ok: true };
    });
    const confirm = jest.spyOn(window, 'confirm').mockReturnValueOnce(false).mockReturnValueOnce(true);
    try {
        render(<AdminFieldRounds request={request} />);
        const staffVoting = within(await screen.findByRole('region', { name: 'Player voting' }));
        const clear = await staffVoting.findByRole('button', { name: 'Clear vote' });
        fireEvent.click(clear);
        expect(confirm).toHaveBeenCalledWith(expect.stringContaining(currentPoll.title));
        expect(request.mock.calls.some(([, options]) => options.method === 'POST')).toBe(false);
        expect(staffVoting.getByRole('heading', { name: currentPoll.title })).toBeInTheDocument();
        fireEvent.click(clear);
        expect(await staffVoting.findByText('No vote is on Barracks TV.')).toBeInTheDocument();
        expect(request).toHaveBeenCalledWith(LIVE_ROUNDS_PATH, expect.objectContaining({
            method: 'POST', body: { action: 'clearPoll', pollId: currentPoll.id },
        }));
        expect(screen.getByText('Vote cleared from Barracks TV and player voting.')).toBeInTheDocument();
        expect(staffVoting.queryByRole('button', { name: 'Clear vote' })).not.toBeInTheDocument();
        expect(staffVoting.getByRole('button', { name: 'Open voting' })).toBeEnabled();
        expect(screen.getByRole('heading', { name: scheduled.title })).toBeInTheDocument();
    } finally {
        confirm.mockRestore();
    }
});

test('a stale clear shows the error and reloads the newer vote for review', async () => {
    let poll = currentPoll;
    const request = jest.fn(async (path, options) => {
        if (path === ROUND_CATALOG_PATH) return catalog;
        if (options.method !== 'POST') return { serverNow, isStaff: true, games: [], poll };
        poll = { ...currentPoll, id: '5983801c-1c9b-4a65-ae98-46965c9e1d8b', title: 'New game vote' };
        throw Object.assign(new Error('The vote has changed.'), { status: 409 });
    });
    const confirm = jest.spyOn(window, 'confirm').mockReturnValue(true);
    try {
        render(<AdminFieldRounds request={request} />);
        fireEvent.click(await screen.findByRole('button', { name: 'Clear vote' }));
        expect(await screen.findByRole('alert')).toHaveTextContent('The vote has changed.');
        expect(await screen.findByRole('heading', { name: 'New game vote' })).toBeInTheDocument();
        expect(screen.queryByText('Vote cleared from Barracks TV and player voting.')).not.toBeInTheDocument();
        expect(request.mock.calls.filter(([, options]) => options.method === 'POST')).toHaveLength(1);
    } finally {
        confirm.mockRestore();
    }
});

test('uses a read-only public board and displays live round and both respawns in Barracks TV', async () => {
    const request = jest.fn(async path => path === briefingPath ? { briefing: null, displayRevision: 0 } :
        { serverNow, isStaff: false, poll: null, games: [playing] });
    render(<HelmetProvider><MemoryRouter future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
        <BarracksTV request={request} />
    </MemoryRouter></HelmetProvider>);

    expect(await screen.findByRole('heading', { name: 'Countdown' })).toBeInTheDocument();
    expect(screen.getByText('Alpha HQ')).toBeInTheDocument();
    expect(screen.getByText('Foxtrot HQ')).toBeInTheDocument();
    expect(screen.getByRole('timer', { name: 'Round time remaining' })).toHaveTextContent('25:00');
    expect(screen.queryByRole('button', { name: 'End round' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /on map/i })).not.toBeInTheDocument();
    expect(request.mock.calls.map(([path]) => path).sort()).toEqual(['/api/hivefall', '/api/hivefall/sectors', LIVE_ROUNDS_PATH, briefingPath, '/api/player-of-month/showcase']);
    expect(request).toHaveBeenCalledWith(LIVE_ROUNDS_PATH, { signal: expect.anything() });
});

test('the field TV shows and releases a remote Hivefall winners’ circle', async () => {
    jest.useFakeTimers();
    try {
        const photo = '/api/hivefall?photo=9a547dce-be98-45e1-950a-6ec1784d6db1';
        let state = { revision: 1, active: true, team: 'solid', photoUrl: photo, showId: 'show-one' };
        const request = jest.fn(async path => path === '/api/hivefall' ? state : { serverNow, games: [scheduled] });
        render(<HelmetProvider><MemoryRouter future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
            <BarracksTV request={request} />
        </MemoryRouter></HelmetProvider>);
        await act(async () => {});
        const main = screen.getByRole('main');
        expect(main).toHaveClass('hf-takeover-live');
        expect(screen.getByRole('region', { name: /Hivefall winners.*Solid, Blue team/i })).toBeInTheDocument();
        expect(screen.getByAltText('Solid team winners')).toHaveAttribute('src', 'https://app.usairsoftfield.com' + photo);
        const reveal = main.querySelector('.hf-screen');
        await act(async () => { jest.advanceTimersByTime(4000); });
        expect(main.querySelector('.hf-screen')).toBe(reveal);
        state = { ...state, revision: 2, active: false, photoUrl: null, team: null, showId: null };
        await act(async () => { jest.advanceTimersByTime(4000); });
        expect(main).not.toHaveClass('hf-takeover-live');
        expect(main.querySelector('.hf-screen')).toBeNull();
        expect(screen.getByRole('heading', { name: 'Countdown' })).toBeInTheDocument();
    } finally {
        jest.useRealTimers();
    }
});

test('the public sector board follows captures, yields to briefing and finale, and returns to the schedule', async () => {
    const previousFetch = global.fetch;
    const sectors = Array.from({ length: 5 }, (_, index) => ({ id: index + 1, owner: null, revision: 0, changedAt: 0 }));
    let sectorState = { revision: 1, active: true, sectors };
    let briefing = null;
    let winner = { revision: 0, active: false };
    const refresh = () => act(async () => { window.dispatchEvent(new Event('online')); });
    global.fetch = jest.fn(async url => {
        const path = String(url).replace('https://app.usairsoftfield.com', '');
        const payload = path === '/api/hivefall/sectors' ? sectorState : path === '/api/hivefall' ? winner :
            path === briefingPath ? { briefing } : { serverNow, games: [scheduled] };
        return { ok: true, json: async () => payload };
    });
    try {
        render(<HelmetProvider><MemoryRouter future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
            <BarracksTV />
        </MemoryRouter></HelmetProvider>);
        const board = await screen.findByRole('region', { name: 'Operation Hivefall sector control board' });
        const main = screen.getByRole('main');
        expect(main).toHaveClass('hive-sectors-visible');
        expect(main).not.toHaveClass('hf-takeover-live');
        expect(within(board).getAllByRole('listitem')).toHaveLength(5);
        expect(global.fetch).toHaveBeenCalledWith('https://app.usairsoftfield.com/api/hivefall/sectors',
            expect.objectContaining({ credentials: 'omit', cache: 'no-store' }));
        sectorState = { revision: 2, active: true, sectors: sectors.map(s => s.id === 3 ? { ...s, owner: 'solid', revision: 2 } : s) };
        await refresh();
        expect(within(board).getByRole('listitem', { name: 'Sector 3: Solid' })).toBeVisible();
        expect(within(board).getByRole('status')).toHaveTextContent('Solid captured Sector 3');

        briefing = { gameId: scheduled.id, title: scheduled.title, revision: 1, map: { marks: [], view: { zoom: 1, x: .5, y: .5 } } };
        await refresh();
        expect(screen.getByRole('region', { name: 'Round briefing' })).toBeVisible();
        expect(board).not.toBeVisible();
        briefing = null;
        winner = { revision: 1, active: true, team: 'solid', showId: 'winner', photoUrl: null };
        await refresh();
        expect(screen.getByRole('region', { name: /Hivefall winners.*Solid/i })).toBeVisible();
        expect(main).toHaveClass('hf-takeover-live');
        expect(main).not.toHaveClass('hive-sectors-visible');
        expect(board).not.toBeVisible();

        winner = { ...winner, revision: 2, active: false };
        await refresh();
        expect(within(board).getByRole('listitem', { name: 'Sector 3: Solid' })).toBeVisible();
        expect(main).toHaveClass('hive-sectors-visible');
        expect(main).not.toHaveClass('hf-takeover-live');
        sectorState = { ...sectorState, revision: 3, active: false };
        await refresh();
        expect(board).not.toBeVisible();
        expect(screen.getByRole('heading', { name: scheduled.title })).toBeVisible();
    } finally {
        global.fetch = previousFetch;
    }
});

test('opens the selected public map pin and labels it with the round location', async () => {
    const round = { ...playing, briefingLocation: '', mapPins: { briefing: { x: .25, y: .8 }, camp: { x: .1, y: .2 }, solid: { x: .7, y: .35 } } };
    const request = jest.fn(async path => path === briefingPath ? { briefing: null, displayRevision: 0 } :
        { serverNow, isStaff: false, poll: null, games: [round] });
    render(<HelmetProvider><MemoryRouter future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
        <BarracksTV request={request} />
    </MemoryRouter></HelmetProvider>);

    const solid = await screen.findByRole('button', { name: 'Show Solid respawn on map' });
    expect(screen.getByText('Marked on map')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Show Camo respawn on map' })).not.toBeInTheDocument();
    expect(screen.queryByRole('list', { name: 'Map pin locations' })).not.toBeInTheDocument();
    fireEvent.click(solid);
    expect(solid).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('img', { name: /highlighting Solid respawn/ })).toBeInTheDocument();
    expect(within(screen.getByRole('list', { name: 'Map pin locations' })).getByText(/Foxtrot HQ/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Show Briefing on map' }));
    expect(solid).toHaveAttribute('aria-pressed', 'false');
    expect(screen.getByRole('img', { name: /highlighting Briefing/ })).toBeInTheDocument();
    expect(request.mock.calls.map(([path]) => path).sort()).toEqual(['/api/hivefall', '/api/hivefall/sectors', LIVE_ROUNDS_PATH, briefingPath, '/api/player-of-month/showcase']);
});

test('the staff device can prepare and present a round while a separate TV follows the marks and zoom', async () => {
    let game = { ...scheduled, briefingRevision: 0, briefingMap: { marks: [], view: { zoom: 1, x: .5, y: .5 } } };
    let displayGameId = null;
    let displayRevision = 0;
    const staffRequest = jest.fn(async (path, { body } = {}) => {
        if (path === ROUND_CATALOG_PATH) return catalog;
        if (path === STAFF_ROUNDS_PATH) return { serverNow, games: [game], isStaff: true, briefingGameId: displayGameId, briefingDisplayRevision: displayRevision };
        if (body.gameId !== game.id) throw Error('Wrong round');
        if (body.action === 'saveBriefingMap') {
            expect(body.revision).toBe(game.briefingRevision);
            game = { ...game, briefingMap: body.map, briefingRevision: game.briefingRevision + 1 };
            return { ok: true, revision: game.briefingRevision };
        }
        expect(body.displayRevision).toBe(displayRevision);
        displayGameId = body.action === 'showBriefingMap' ? game.id : null;
        return { ok: true, displayRevision: ++displayRevision };
    });
    const publicRequest = jest.fn(async path => {
        if (path === LIVE_ROUNDS_PATH) return { serverNow, games: [], isStaff: false };
        if (path === briefingPath) return { displayRevision, briefing: displayGameId && {
            gameId: game.id, title: game.title, mapPins: {}, map: game.briefingMap, revision: game.briefingRevision,
        } };
        throw Error('Unexpected public request');
    });
    const staff = within(render(<AdminFieldRounds request={staffRequest} />).container);
    const tv = within(render(<HelmetProvider><MemoryRouter future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
        <BarracksTV request={publicRequest} />
    </MemoryRouter></HelmetProvider>).container);
    const receive = () => act(async () => { window.dispatchEvent(new Event('online')); });

    fireEvent.click(await staff.findByRole('button', { name: 'Open briefing map' }));
    const editor = within(staff.getByRole('region', { name: 'Briefing map for Countdown' }));
    const stage = editor.getByRole('img', { name: 'Official field map' });
    fireEvent.click(editor.getByRole('button', { name: 'Circle' }));
    fireEvent.keyDown(stage, { key: 'Enter' });
    await waitFor(() => expect(game.briefingMap.marks).toEqual([{type:'circle',color:'yellow',x:.5,y:.5}]));
    fireEvent.click(editor.getByRole('button', { name: 'X' }));
    fireEvent.keyDown(stage, { key: 'ArrowRight' });
    fireEvent.keyDown(stage, { key: 'Enter' });
    await waitFor(() => expect(game.briefingMap.marks[1]).toEqual({type:'x',color:'yellow',x:.515,y:.5}));
    expect(tv.queryByRole('region', { name: 'Round briefing' })).not.toBeInTheDocument();
    fireEvent.click(editor.getByRole('button', { name: 'Show on Barracks TV' }));
    await editor.findByRole('button', { name: 'Stop showing on TV' });
    await receive();
    const display = within(tv.getByRole('region', { name: 'Round briefing' }));
    expect(display.getByRole('heading', { name: game.title })).toBeVisible();
    const screenMap = display.getByRole('img', { name: 'Official field map' });
    expect(screenMap.querySelector('[data-layer="drawings"] circle')).toHaveAttribute('r', '36');
    expect(screenMap.querySelector('[data-layer="drawings"] path')).toBeVisible();
    expect(tv.getByRole('button', { name: 'Full screen' })).toBeVisible();
    expect(tv.queryByRole('heading', { name: 'No round on the board' })).not.toBeInTheDocument();
    expect(tv.queryByRole('button', { name: 'Zoom in' })).not.toBeInTheDocument();

    // A round can go live and move to the top of the board while staff are drawing.
    game = { ...game, status: 'live', startsAt: serverNow, revision: game.revision + 1 };
    fireEvent.click(staff.getByRole('button', { name: 'Refresh board' }));
    await staff.findByRole('button', { name: 'End round' });
    expect(editor.getByRole('img', { name: 'Official field map' })).toBe(stage);
    fireEvent.click(editor.getByRole('button', { name: 'Zoom in' }));
    await waitFor(() => expect(game.briefingMap.view.zoom).toBeGreaterThan(1));
    await receive();
    expect(screenMap.getAttribute('viewBox')).toBe(stage.getAttribute('viewBox'));
    fireEvent.click(editor.getByRole('button', { name: 'Stop showing on TV' }));
    await editor.findByRole('button', { name: 'Show on Barracks TV' });
    await receive();
    expect(tv.getByRole('heading', { name: 'No round on the board' })).toBeVisible();
    expect(tv.queryByRole('region', { name: 'Round briefing' })).not.toBeInTheDocument();
    expect(publicRequest.mock.calls.every(([, options]) => !options?.method || options.method === 'GET')).toBe(true);
});

test('rejects nonexistent and repeated times during California clock changes', () => {
    expect(() => fieldTimeISO('2026-03-08T02:30')).toThrow('does not exist');
    expect(() => fieldTimeISO('2026-11-01T01:30')).toThrow('occurs twice');
});

test('staff start a preset TV timer, replace its remaining time and stop it', async () => {
    let clock = { kind: null, endsAt: null, revision: 0 };
    const request = jest.fn(async (path, { method, body }) => {
        if (path === ROUND_CATALOG_PATH) return catalog;
        if (method !== 'POST') return { serverNow, games: [], isStaff: true, barracksClock: clock };
        expect(body.revision).toBe(clock.revision);
        clock = { kind: body.kind ?? null, revision: clock.revision + 1,
            endsAt: body.kind ? new Date(Date.parse(serverNow) + body.durationMinutes * 60000).toISOString() : null };
        return { ok: true };
    });
    render(<AdminFieldRounds request={request} />);
    const region = within(await screen.findByRole('region', { name: 'Barracks TV countdown' }));
    fireEvent.click(region.getByRole('button', { name: '5-minute break' }));
    expect(await region.findByRole('timer')).toHaveTextContent('05:00');
    fireEvent.change(region.getByLabelText('Timer type'), { target: { value: 'lunch' } });
    fireEvent.change(region.getByLabelText('Minutes'), { target: { value: '24' } });
    fireEvent.click(region.getByRole('button', { name: 'Replace timer' }));
    await waitFor(() => expect(region.getByRole('timer')).toHaveTextContent('24:00'));
    expect(clock.kind).toBe('lunch');
    fireEvent.click(region.getByRole('button', { name: '60 min to safety brief' }));
    expect(await region.findByRole('timer', { name: 'Time until safety brief' })).toHaveTextContent('1:00:00');
    expect(request).toHaveBeenCalledWith(LIVE_ROUNDS_PATH, expect.objectContaining({
        method: 'POST', body: { action: 'setBarracksClock', kind: 'safetyBrief', durationMinutes: 60, revision: 2 },
    }));
    expect(region.getByText(/Safety brief starts at/)).toBeInTheDocument();
    expect(region.getByLabelText('Timer type')).toHaveValue('safetyBrief');
    expect(region.getByLabelText('Minutes')).toHaveValue(60);
    fireEvent.change(region.getByLabelText('Minutes'), { target: { value: '12' } });
    fireEvent.click(region.getByRole('button', { name: 'Replace timer' }));
    await waitFor(() => expect(region.getByRole('timer', { name: 'Time until safety brief' })).toHaveTextContent('12:00'));
    expect(request).toHaveBeenCalledWith(LIVE_ROUNDS_PATH, expect.objectContaining({
        method: 'POST', body: { action: 'setBarracksClock', kind: 'safetyBrief', durationMinutes: 12, revision: 3 },
    }));
    fireEvent.click(region.getByRole('button', { name: 'Stop timer' }));
    expect(await region.findByText('No countdown running.')).toBeInTheDocument();
});

test.each([
    ['lunch', 'Lunch break', 'Time until break ends', 'Return at'],
    ['safetyBrief', 'Safety brief', 'Time until safety brief', 'Safety brief starts at'],
])('a public TV reads a remote %s deadline, counts down against server time and returns to the round', async (kind, heading, timerLabel, deadlineText) => {
    jest.useFakeTimers();
    try {
        const request = jest.fn().mockResolvedValue({ serverNow, games: [scheduled], isStaff: false,
            barracksClock: { kind, endsAt: '2026-11-16T18:00:03.000Z', revision: 4 } });
        render(<HelmetProvider><MemoryRouter future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
            <BarracksTV request={request} />
        </MemoryRouter></HelmetProvider>);
        await act(async () => {});
        expect(screen.getByRole('heading', { name: heading })).toBeInTheDocument();
        expect(screen.getByText(new RegExp(deadlineText))).toHaveTextContent(/10:00 AM Pacific/);
        expect(screen.getByRole('timer', { name: timerLabel })).toHaveTextContent('00:03');
        act(() => jest.advanceTimersByTime(2000));
        expect(screen.getByRole('timer', { name: timerLabel })).toHaveTextContent('00:01');
        act(() => jest.advanceTimersByTime(1000));
        expect(screen.queryByRole('heading', { name: heading })).not.toBeInTheDocument();
        expect(screen.getByRole('heading', { name: 'Countdown' })).toBeInTheDocument();
        expect(request).toHaveBeenCalledWith(LIVE_ROUNDS_PATH, { signal: expect.anything() });
    } finally {
        jest.useRealTimers();
    }
});

test('Barracks TV starts with new awards, retries a failed fetch, and plays every patch in a burst while the break clock runs', async () => {
    jest.useFakeTimers();
    try {
        const awards = [
            { sequence: 13, playerName: 'North Star', patchName: 'Tower of Power', kind: 'battle', imageUrl: 'https://app.usairsoftfield.com/assets/battle-badges/field-badges.svg#tower-of-power' },
            { sequence: 14, playerName: 'Mongoose', patchName: 'Battle Buddy', kind: 'virtual', imageUrl: 'https://app.usairsoftfield.com/assets/badges/battle-buddy.webp' },
            { sequence: 15, playerName: 'North Star', patchName: 'Silver Star', kind: 'battle', headline: 'Gridlock mission complete',
                imageUrl: 'https://app.usairsoftfield.com/assets/battle-badges/field-badges.svg#silver-star' },
        ];
        let firstAttempt = true;
        const request = jest.fn(async path => {
            if (path === LIVE_ROUNDS_PATH) return { serverNow, games: [scheduled], isStaff: false, celebrationCursor: firstAttempt ? 12 : 15,
                barracksClock: { kind: 'break', endsAt: '2026-11-16T18:05:00.000Z', revision: 7 } };
            if (path.endsWith('After=12')) {
                if (firstAttempt) { firstAttempt = false; throw Error('Offline'); }
                return { cursor: 14, events: awards.slice(0, 2), hasMore: true };
            }
            if (path.endsWith('After=14')) return { cursor: 15, events: awards.slice(1), hasMore: false };
            return { cursor: 15, events: [], hasMore: false };
        });
        render(<HelmetProvider><MemoryRouter future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
            <BarracksTV request={request} />
        </MemoryRouter></HelmetProvider>);
        await act(async () => {});
        expect(screen.queryByLabelText('Patch celebration')).not.toBeInTheDocument();
        await act(async () => { jest.advanceTimersByTime(3000); });
        let card = screen.getByLabelText('Patch celebration');
        expect(within(card).getByRole('heading', { name: 'North Star' })).toBeInTheDocument();
        expect(card.querySelector('img')).toHaveAttribute('src', awards[0].imageUrl);
        expect(card).toHaveTextContent('Tower of Power');
        expect(card).toHaveTextContent('Game MVP');
        expect(screen.getByRole('timer', { name: 'Time until break ends' })).toHaveTextContent('04:57');
        await act(async () => { jest.advanceTimersByTime(1); });
        await act(async () => { jest.advanceTimersByTime(5999); });
        card = screen.getByLabelText('Patch celebration');
        expect(card).toHaveTextContent('Mongoose');
        expect(card).toHaveTextContent('Battle Buddy');
        await act(async () => { jest.advanceTimersByTime(6000); });
        expect(screen.getByLabelText('Patch celebration')).toHaveTextContent('Silver Star');
        expect(screen.getByLabelText('Patch celebration')).toHaveTextContent('Gridlock mission complete');
        expect(screen.getByLabelText('Patch celebration')).not.toHaveTextContent('Game MVP');
        await act(async () => { jest.advanceTimersByTime(6000); });
        expect(screen.queryByLabelText('Patch celebration')).not.toBeInTheDocument();
        expect(request.mock.calls.some(([path]) => path.endsWith('After=0'))).toBe(false);
        expect(screen.getByRole('heading', { name: 'Countdown' })).toBeInTheDocument();
    } finally {
        jest.useRealTimers();
    }
});

test('staff open an MVP write-in vote for a specific played round and review tied names before clearing', async () => {
    const game = { id: playing.id, title: 'Game one', startsAt: serverNow };
    let poll = null;
    let available = [game];
    let locked = false;
    const saved = [];
    const request = jest.fn(async (path, opts) => {
        if (path === ROUND_CATALOG_PATH) return catalog;
        if (opts.method !== 'POST') {
            expect(path).toBe(STAFF_ROUNDS_PATH);
            if (locked) throw new Error('Staff access expired.');
            return { isStaff: true, serverNow, games: [], mvpRounds: available, mvpPoll: poll, mvpPastResults: [
                {id:'past', roundTitle:'Opening round', startsAt:serverNow, totalVotes:4,
                    leaders:[{nomination:'Quinn River',votes:3}], nominees:[{nomination:'Quinn River',votes:3},{nomination:'Blue scarf',votes:1}]},
                {id:'first', roundTitle:'Warmup', startsAt:serverNow, totalVotes:0, leaders:[]},
            ] };
        }
        const body = opts.body;
        saved.push(body);
        if (body.action === 'createMvpPoll') {
            available = [];
            poll = { id: 'mvp-first', gameId: body.gameId, roundTitle: game.title, startsAt: serverNow,
                closesAt: body.closesAt, closed: false, totalVotes: 2,
                nominees: [{nomination: 'Alex Smith', votes: 1}, {nomination: 'Player in the blue vest', votes: 1}] };
        } else if (body.action === 'closeMvpPoll') poll = {...poll, closed: true};
        else if (body.action === 'clearMvpPoll') { poll = null; available = [game]; }
        return { ok: true, pollId: 'mvp-first' };
    });
    render(<AdminFieldRounds request={request} />);
    const panel = within(await screen.findByRole('region', {name: 'Round MVP voting'}));
    fireEvent.change(panel.getByLabelText('Round for MVP voting'), {target: {value: game.id}});
    fireEvent.change(panel.getByLabelText('MVP voting closes · California'), {target: {value: '2026-11-16T10:22'}});
    fireEvent.click(panel.getByRole('button', {name: 'Open MVP voting'}));
    await panel.findByRole('heading', {name: game.title});
    expect(saved).toEqual([{action: 'createMvpPoll', gameId: game.id, closesAt: '2026-11-16T18:22:00.000Z'}]);
    expect(panel.getByText('Alex Smith')).toBeInTheDocument();
    expect(panel.getByText('Player in the blue vest')).toBeInTheDocument();
    const earlier = panel.getByText('Earlier round results').closest('details');
    expect(earlier.open).toBe(false);
    fireEvent.click(panel.getByText('Earlier round results'));
    expect(within(earlier).getByText('Blue scarf · 1 vote')).toBeInTheDocument();
    expect(within(earlier).getByText('No votes')).toBeInTheDocument();
    expect(screen.getByRole('button', {name: 'Open voting'})).toBeInTheDocument();
    const confirm = jest.spyOn(window, 'confirm').mockReturnValue(false);
    try {
        fireEvent.click(panel.getByRole('button', {name: 'Close MVP voting'}));
        expect(saved).toHaveLength(1);
        confirm.mockReturnValue(true);
        fireEvent.click(panel.getByRole('button', {name: 'Close MVP voting'}));
        await panel.findByRole('link', {name: 'Wins & Losses'});
        expect(saved.at(-1)).toEqual({action: 'closeMvpPoll', pollId: 'mvp-first'});
        locked = true;
        fireEvent.click(screen.getByRole('button', {name: 'Refresh board'}));
        await screen.findByRole('alert');
        expect(screen.queryByText('Alex Smith')).not.toBeInTheDocument();
        locked = false;
        fireEvent.click(screen.getByRole('button', {name: 'Refresh board'}));
        fireEvent.click(await screen.findByRole('button', {name: 'Clear MVP vote'}));
        await waitFor(() => expect(screen.queryByText('Alex Smith')).not.toBeInTheDocument());
        expect(saved.at(-1)).toEqual({action: 'clearMvpPoll', pollId: 'mvp-first'});
        expect(screen.queryByRole('button', {name: 'Clear MVP vote'})).not.toBeInTheDocument();
        expect(screen.getByLabelText('Round for MVP voting').querySelector('option[value="' + game.id + '"]')).toBeInTheDocument();
    } finally { confirm.mockRestore(); }
});


test('round shortcuts focus the chosen controls without submitting an action', async () => {
    const request = jest.fn(async path => path === ROUND_CATALOG_PATH ? catalog : {
        serverNow, isStaff: true, games: [], poll: null, mvpRounds: [],
    });
    render(<AdminFieldRounds request={request} />);
    const sections = await screen.findByRole('navigation', { name: 'Round control sections' });
    fireEvent.click(within(sections).getByRole('link', { name: 'MVP vote' }));
    expect(screen.getByRole('heading', { name: 'Round MVP voting' })).toHaveFocus();
    fireEvent.click(within(sections).getByRole('link', { name: 'TV countdown' }));
    expect(screen.getByRole('heading', { name: 'Barracks TV countdown' })).toHaveFocus();
    expect(request.mock.calls.some(([, options]) => options?.method === 'POST')).toBe(false);
});

test.each([false, true])('one-screen desk ends the selected game with optional nominations (%s)', async openVote => {
    const finishButton = openVote ? 'End game & open MVP nominations' : 'End game';
    const other = { ...scheduled, id: 'c92cb5f1-47d7-4788-8e1f-40ac0ab72812', title: 'Second field game' };
    let selected = other;
    const writes = [];
    const request = mockStaffRequest({ current: () => [scheduled, selected], onWrite: body => {
        writes.push(body);
        if (body.phase === 'start') selected = { ...other, ...playing, id: other.id, title: other.title };
        if (body.phase === 'finish') selected = { ...selected, status: 'ended' };
        return { ok: true, commandId: body.commandId };
    } });
    const oldCrypto = window.crypto;
    if (!window.crypto?.randomUUID) Object.defineProperty(window, 'crypto', { configurable: true, value: { ...oldCrypto,
        randomUUID: () => 'ca19b898-de43-479b-a8e2-f18eb5fa2b88' } });
    const confirm = jest.spyOn(window, 'confirm').mockReturnValue(false);
    try {
        render(<AdminFieldRounds request={request} />);
        const panel = within(await screen.findByRole('region', { name: 'Run the next round' }));
        fireEvent.change(panel.getByRole('combobox'), { target: { value: other.id } });
        expect(panel.getByText('Next on deck')).toBeVisible();
        expect(panel.queryByRole('button', { name: 'End game' })).not.toBeInTheDocument();
        fireEvent.click(panel.getByRole('button', { name: 'Start game' }));
        await waitFor(() => expect(panel.getByRole('button', { name: finishButton })).toBeEnabled());
        expect(panel.getByText('In play')).toBeVisible();
        expect(panel.queryByRole('button', { name: 'Start game' })).not.toBeInTheDocument();
        expect(writes[0]).toEqual(expect.objectContaining({ action: 'runRoundConsole', phase: 'start', gameId: other.id, revision: 6 }));
        fireEvent.click(panel.getByRole('button', { name: finishButton }));
        expect(writes).toHaveLength(1);
        confirm.mockReturnValue(true);
        fireEvent.click(panel.getByRole('button', { name: finishButton }));
        await waitFor(() => expect(writes).toHaveLength(2));
        expect(writes[1]).toEqual(expect.objectContaining({ phase: 'finish', gameId: other.id, revision: 7 }));
        expect(writes[1].openMvpVote).toBe(openVote || undefined);
        await screen.findByText(openVote ? 'Round ended and MVP nominations are open.' : 'Round ended.');
    } finally {
        confirm.mockRestore();
        if (window.crypto !== oldCrypto) Object.defineProperty(window, 'crypto', { value: oldCrypto, configurable: true });
    }
});

test('an existing nomination vote only disables the optional end-and-nominate action', async () => {
    const request = jest.fn(async path => path === ROUND_CATALOG_PATH ? catalog : {
        isStaff: true, serverNow, games: [playing], mvpPoll: {
            id: 'earlier-vote', gameId: 'previous-round', closesAt: playing.endsAt, closed: false,
        },
    });
    render(<AdminFieldRounds request={request} />);
    const panel = within(await screen.findByRole('region', { name: 'Run the next round' }));
    expect(panel.getByRole('button', { name: 'End game' })).toBeEnabled();
    expect(panel.getByRole('button', { name: 'End game & open MVP nominations' })).toBeDisabled();
});

test.each([
    ['Review Yellow / Camo win', 'camo', '1 member win · 1 member loss', 'Yellow / Camo won'],
    ['Both teams win', 'both_win', '2 member wins · 0 member losses', 'Both teams won'],
    ['Both teams lose', 'both_loss', '0 member wins · 2 member losses', 'Both teams lost'],
])('ending a game lets a ref review and confirm “%s”', async (choice, winner, counts, recorded) => {
    let ended = false;
    const lineup = {
        game: { ...playing, status:'ended', startedAt:serverNow }, recentGames: [{ ...playing, startedAt:serverNow }],
        players:[{playerId:'member-a',displayName:'Avery',side:'camo',member:true},
            {playerId:'member-c',displayName:'Cal',side:'solid',member:true},
            {playerId:'guest-b',displayName:'Jordan',side:'solid',member:false}],
        candidates:[], revision:4, winner:null, progress:{saved:0,remaining:0,failed:0}, failures:[],
    };
    const request = jest.fn(async (path, options) => {
        if (path === ROUND_CATALOG_PATH) return catalog;
        if (path === '/api/round-roster') {
            if (options.body.action === 'lineupResult') {
                expect(options.body).toEqual({action:'lineupResult',gameId:playing.id,winner,revision:4});
                return {...lineup, winner, progress:{saved:2,remaining:0,failed:0}};
            }
            expect(options.body).toEqual({action:'lineup',gameId:playing.id,roundNumber:'latest'});
            return lineup;
        }
        if (options.method === 'POST') {
            ended = true;
            return {ok:true,gameId:playing.id};
        }
        return {serverNow,isStaff:true,games:ended ? [] : [playing]};
    });
    const confirm = jest.spyOn(window, 'confirm').mockReturnValue(true);
    try {
        render(<AdminFieldRounds request={request} />);
        fireEvent.click(await screen.findByRole('button',{name:'End round'}));
        const desk = within(await screen.findByRole('region',{name:'Round lineup and result'}));
        const resultButton = await desk.findByRole('button',{name:choice});
        expect(desk.getByRole('heading', {name:'Team wins & losses'})).toHaveFocus();
        fireEvent.click(resultButton);
        expect(desk.getByText(counts + ' · 1 walk-on', {exact:false})).toBeVisible();
        expect(request.mock.calls.filter(([,options]) => options.body?.action === 'lineupResult')).toHaveLength(0);
        fireEvent.click(desk.getByRole('button',{name:'Confirm round result'}));
        expect(await desk.findByText('Round result recorded.')).toBeVisible();
        expect(desk.getByRole('heading', {name:'Round 1 · ' + recorded})).toBeVisible();
        expect(desk.getByRole('link',{name:'Individual score corrections and MVP awards'})).toHaveAttribute('href','/admin/scores');
    } finally { confirm.mockRestore(); }
});

test('one result confirmation saves a 40-member lineup across ten score requests', async () => {
    const game = { ...playing, status:'ended', startedAt:serverNow };
    const players = Array.from({length:40}, (_, i) => ({
        playerId:'member-' + i, displayName:'Member ' + i, side:i < 24 ? 'camo' : 'solid', member:true,
    }));
    const scored = [];
    const batches = [];
    const request = jest.fn(async (path, options) => {
        if (path === ROUND_CATALOG_PATH) return catalog;
        if (path !== '/api/round-roster') return { serverNow, isStaff:true, games:[] };
        const { body } = options;
        if (body.action === 'lineupResult') {
            batches.push(body);
            const page = players.slice(scored.length, scored.length + 4);
            if (!page.length) throw Error('Unexpected request after the final score');
            scored.push(...page.map(player => player.playerId));
        }
        return { game, recentGames:[game], players, candidates:[], revision:9, winner:scored.length ? 'solid' : null,
            progress:{saved:scored.length, remaining:players.length - scored.length, failed:0}, failures:[] };
    });
    render(<AdminFieldRounds request={request} />);
    const desk = within(await screen.findByRole('region',{name:'Round lineup and result'}));
    fireEvent.click(desk.getByRole('button',{name:'Score a game'}));
    const blue = await desk.findByRole('button',{name:'Review Blue / Solid win'});
    const teams = [...desk.getByRole('heading', {name:'Round 1 lineup'}).closest('[data-roster]').querySelectorAll('.lineup-teams summary')];
    expect(teams[0]).toHaveTextContent(/Yellow \/ Camo.*Alpha HQ.*24/);
    expect(teams[1]).toHaveTextContent(/Blue \/ Solid.*Foxtrot HQ.*16/);
    expect(desk.getByText('Adjust players in this round').closest('details')).not.toHaveAttribute('open');
    fireEvent.click(blue);
    expect(desk.getByRole('button',{name:'Confirm round result'})).toHaveFocus();
    expect(desk.getByText(/16 member wins.*24 member losses/)).toBeVisible();
    expect(batches).toHaveLength(0);
    fireEvent.click(desk.getByRole('button',{name:'Confirm round result'}));
    expect(await desk.findByText('Round result recorded.')).toBeVisible();
    expect(batches).toEqual(Array(10).fill({action:'lineupResult',gameId:game.id,winner:'solid',revision:9}));
    expect(scored).toEqual(players.map(player => player.playerId));
    expect(desk.queryByRole('button',{name:'Resume saving results'})).not.toBeInTheDocument();
});

test('scores both legs of a live side-switch game separately and reopens the first result', async () => {
    const game = { ...playing, startedAt: serverNow };
    const players = [
        { playerId: 'a', displayName: 'Avery', side: 'camo', member: true },
        { playerId: 'b', displayName: 'Blake', side: 'solid', member: true },
    ];
    const rounds = [{ roundNumber: 1, winner: null }];
    const writes = [];
    const request = jest.fn(async (path, { body }) => {
        if (path === ROUND_CATALOG_PATH) return catalog;
        if (path !== '/api/round-roster') return { serverNow, isStaff: true, games: [game] };
        const number = body.roundNumber === 'latest' ? rounds.length : body.roundNumber;
        if (body.action === 'lineupNextRound') rounds.push({ roundNumber: number, winner: null });
        if (body.action === 'lineupResult') {
            writes.push(body);
            rounds[number - 1].winner = body.winner;
        }
        const winner = rounds[number - 1].winner;
        return { game, recentGames: [game], players, candidates: [], revision: 7, winner, roundNumber: number,
            rounds: rounds.map(leg => ({ ...leg })), failures: [], progress: { saved: winner ? 2 : 0, remaining: 0, failed: 0 } };
    });
    render(<AdminFieldRounds request={request} />);
    const desk = within(await screen.findByRole('region', { name: 'Round lineup and result' }));
    fireEvent.click(desk.getByRole('button', { name: 'Score a game' }));
    const format = await desk.findByRole('checkbox', { name: /Multiple rounds with a side switch/ });
    expect(desk.queryByRole('button', { name: 'Review Yellow / Camo win' })).toBeNull();
    fireEvent.click(format);
    fireEvent.click(desk.getByRole('button', { name: 'Review Yellow / Camo win' }));
    fireEvent.click(desk.getByRole('button', { name: 'Confirm round result' }));
    fireEvent.click(await desk.findByRole('button', { name: 'Switch sides for round 2' }));
    const blue = await desk.findByRole('button', { name: 'Review Blue / Solid win' });
    expect(desk.getByText('Starts at Alpha HQ').closest('details')).toHaveTextContent('Blake');
    expect(desk.getByText('Starts at Foxtrot HQ').closest('details')).toHaveTextContent('Avery');
    fireEvent.click(blue);
    fireEvent.click(desk.getByRole('button', { name: 'Confirm round result' }));
    await desk.findByRole('heading', { name: 'Round 2 · Blue / Solid won' });
    fireEvent.change(desk.getByRole('combobox', { name: 'Round to review' }), { target: { value: '1' } });
    await desk.findByRole('heading', { name: 'Round 1 · Yellow / Camo won' });
    expect(writes).toEqual([
        { action: 'lineupResult', gameId: game.id, revision: 7, winner: 'camo', roundNumber: 1, multiRound: true },
        { action: 'lineupResult', gameId: game.id, revision: 7, winner: 'solid', roundNumber: 2 },
    ]);
});

test('copies locations for a mode on request and edits separate secondary and FOB pins before publishing', async () => {
    const layout = { ...scheduled, mapPins: { solidSecondary: { label: 'Charlie' }, camo: { x: .8, y: .1 } } };
    const request = mockStaffRequest({ current: () => [], onWrite: body =>
        body.action === 'lastFieldSetup' ? { setup: layout } : { ok: true } });
    render(<AdminFieldRounds request={request} />);
    const schedule = within(await screen.findByRole('region', { name: 'Schedule a round' }));
    fireEvent.change(await schedule.findByLabelText('Game mode'), { target: { value: 'three-flag' } });
    fireEvent.change(schedule.getByLabelText('Duration (minutes)'), { target: { value: '18' } });
    fireEvent.click(schedule.getByRole('button', { name: 'Use last layout for this mode' }));
    await schedule.findByText(/Layout copied/);
    expect(request).toHaveBeenCalledWith(LIVE_ROUNDS_PATH, expect.objectContaining({
        method: 'POST', body: { action: 'lastFieldSetup', modeId: 'three-flag' },
    }));
    expect(schedule.getByLabelText('Camo respawn', { selector: 'input' })).toHaveValue('Alpha HQ');
    fireEvent.click(schedule.getByRole('button', { name: 'Camo secondary respawn' }));
    fireEvent.change(schedule.getByLabelText('Camo secondary respawn name (optional)'), { target: { value: 'Bravo' } });
    fireEvent.keyDown(schedule.getByRole('button', { name: /Place Camo secondary/ }), { key: 'ArrowRight' });
    fireEvent.click(schedule.getByRole('button', { name: 'Possible FOB 4' }));
    fireEvent.keyDown(schedule.getByRole('button', { name: /Place Possible FOB 4/ }), { key: 'ArrowLeft' });
    fireEvent.change(schedule.getByLabelText('Possible FOB 4 name (optional)'), { target: { value: 'Bridge' } });
    fireEvent.click(schedule.getByRole('button', { name: 'Add to field schedule' }));
    await screen.findByText('Round added to the field schedule.');
    expect(request).toHaveBeenCalledWith(LIVE_ROUNDS_PATH, expect.objectContaining({
        body: expect.objectContaining({ action: 'createGame', durationMinutes: 18, mapPins: {
            ...layout.mapPins, camoSecondary: { label: 'Bravo', x: .51, y: .5 }, fob4: { label: 'Bridge', x: .49, y: .5 },
        } }),
    }));
});

test('clearing a candidate pin keeps its name until explicitly removed and preserves unrelated locations', async () => {
    const pins = { camoSecondary: { x: .2, y: .5 }, fob1: { label: 'Bridge', x: .25, y: .55 } };
    const request = mockStaffRequest({ current: () => [{ ...playing, mapPins: pins }], onWrite: () => ({ ok: true }) });
    render(<AdminFieldRounds request={request} />);
    const card = within(await screen.findByRole('article'));
    fireEvent.click(card.getByText('Edit round locations'));
    fireEvent.click(card.getByText('Place map pins'));
    fireEvent.click(card.getByRole('button', { name: 'Possible FOB 1' }));
    fireEvent.click(card.getByRole('button', { name: 'Clear Possible FOB 1 pin' }));
    const name = card.getByLabelText('Possible FOB 1 name (optional)');
    expect(name).toHaveValue('Bridge');
    fireEvent.change(name, { target: { value: '' } });
    fireEvent.click(card.getByRole('button', { name: 'Save round locations' }));
    await screen.findByText('Round locations updated.');
    expect(request).toHaveBeenCalledWith(LIVE_ROUNDS_PATH, expect.objectContaining({
        body: expect.objectContaining({ action: 'updateSpawns', extendedPins: true, mapPins: { camoSecondary: pins.camoSecondary } }),
    }));
});

test('staff can try all twelve maps with an empty schedule without publishing or changing the TV', async () => {
    const write = jest.fn();
    const request = mockStaffRequest({ current: () => [], onWrite: write });
    const { unmount } = render(<AdminFieldRounds request={request} />);
    const panel = within(await screen.findByRole('region', { name: 'Run the next round' }));
    expect(panel.getByLabelText('Game round')).toBeDisabled();
    const preview = panel.getByRole('button', { name: 'Explore Skirmesh maps' });
    expect(preview).toBeEnabled();
    fireEvent.click(preview);
    const dialog = screen.getByRole('dialog', { name: /Skirmesh/i });
    const tools = within(dialog);
    const picker = tools.getByRole('combobox', { name: 'Skirmesh game' });
    expect(picker).toHaveValue('skirmesh-gridlock');
    const names = ['Sticky Bomb', 'Gridlock', 'Dead Drop', 'Ghost Run', 'Last Reserves', 'Vault Shift', 'Shield Down',
        'Crosswire', 'Crown Jewel', 'Full Sweep', 'Failsafe', 'Switchback'];
    expect(Array.from(picker.options, option => option.text).sort()).toEqual([...names].sort());
    for (const name of names) {
        const option = Array.from(picker.options).find(item => item.text === name);
        fireEvent.change(picker, { target: { value: option.value } });
        const legend = dialog.querySelector('.rbm-objectives');
        expect(legend).toHaveTextContent('West Blue Conex');
        expect(legend).toHaveTextContent('East Blue Conex');
        const count = name === 'Sticky Bomb' ? 2 : name === 'Dead Drop' ? 6 : 4;
        expect(dialog.querySelectorAll('[data-box]')).toHaveLength(count);
        const locations = Array.from(dialog.querySelectorAll('[data-objective]'), choice => choice.value);
        expect(locations).toHaveLength(count);
        expect(locations.slice(0, 2)).toEqual(['8', '9']);
        const outlines = Array.from(dialog.querySelectorAll('path[data-landmark]'), path => path.dataset.landmark);
        expect(new Set(outlines)).toEqual(new Set(locations));
        expect(new Set(outlines).size).toBe(count);
        expect(dialog.querySelector('.rbm-stage image')).toHaveAttribute('href', 'https://app.usairsoftfield.com/assets/field-map.jpg');
    }
    fireEvent.change(picker, { target: { value: 'skirmesh-crosswire' } });
    fireEvent.change(dialog.querySelector('[data-objective="c"]'), { target: { value: '36' } });
    fireEvent.click(dialog.querySelector('[data-call="1"]'));
    expect(dialog.querySelector('.rbm-objectives')).toHaveTextContent('Bridge');
    expect(dialog.querySelector('.rbm-objectives')).toHaveTextContent('10 min');
    fireEvent.change(picker, { target: { value: 'sticky-bomb' } });
    fireEvent.click(tools.getByRole('button', { name: 'Use cannon sites' }));
    expect(dialog.querySelector('.rbm-objectives')).toHaveTextContent('West Cannon');
    expect(dialog.querySelector('.rbm-objectives')).toHaveTextContent('East Cannon');
    expect(dialog.querySelector('path[data-landmark="62"]')).toBeInTheDocument();
    expect(dialog.querySelector('path[data-landmark="63"]')).toBeInTheDocument();
    expect(dialog.querySelector('path[data-landmark="8"]')).toBeNull();
    fireEvent.change(picker, { target: { value: 'skirmesh-crosswire' } });
    expect(dialog.querySelector('[data-objective="c"]')).toHaveValue('36');
    expect(dialog.querySelector('.rbm-objectives')).toHaveTextContent('10 min');
    expect(tools.queryByRole('button', { name: /Start game|Add to field schedule/i })).toBeNull();
    fireEvent.click(tools.getByRole('button', { name: 'Player view' }));
    const surface = dialog.querySelector('[data-planner-surface]');
    expect(surface.querySelector('.rbm-edit, .rbm-tools, .rbm-placement, .skm-ref, [data-objective]')).toBeNull();
    expect(surface.querySelector('.rbm-objectives')).toHaveTextContent('Bridge');
    expect(surface.querySelector('.rbm-objectives')).toHaveTextContent('10 min');
    expect(surface.querySelectorAll('[data-box]')).toHaveLength(4);
    expect(surface.querySelector('path[data-landmark="36"]')).toBeInTheDocument();
    fireEvent.click(tools.getByRole('button', { name: 'Edit map' }));
    expect(surface.querySelector('[data-objective="c"]')).toHaveValue('36');
    expect(write).not.toHaveBeenCalled();
    fireEvent.click(tools.getByRole('button', { name: 'Close' }));
    expect(screen.queryByRole('dialog', { name: /Skirmesh/i })).toBeNull();
    expect(preview).toHaveFocus();
    expect(panel.getByLabelText('Game round')).toBeDisabled();
    fireEvent.click(preview);
    const reopened = screen.getByRole('dialog', { name: 'Skirmesh map planner' });
    expect(within(reopened).getByRole('combobox', { name: 'Skirmesh game' })).toHaveValue('skirmesh-crosswire');
    expect(reopened.querySelector('[data-objective="c"]')).toHaveValue('36');
    expect(write).not.toHaveBeenCalled();
    unmount();
    expect(document.querySelector('dialog.skm-planner, .rbm-stage')).toBeNull();
});

test('new Skirmesh landmarks can be briefed while spawns and FOBs stay off objective menus', async () => {
    const writes = jest.fn();
    render(<AdminFieldRounds request={mockStaffRequest({ current: () => [], onWrite: writes })} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Explore Skirmesh maps' }));
    const dialog = screen.getByRole('dialog', { name: 'Skirmesh map planner' });
    const field = dialog.querySelector('[data-objective="c"]');
    expect(Array.from(field.options, option => option.text).join(' ')).not.toMatch(/spawn|FOB/i);
    for (const [value, name] of [['71', 'Armory'], ['23', "Dune's Dinner"], ['90', 'Utilities Building']]) {
        fireEvent.change(field, { target: { value } });
        expect(field).toHaveDisplayValue(name);
        expect(dialog.querySelector('.rbm-objectives')).toHaveTextContent(name);
        expect(dialog.querySelector(`[data-landmark="${value}"]`)).toBeInTheDocument();
    }
    fireEvent.click(within(dialog).getByRole('button', { name: 'Player view' }));
    expect(dialog.querySelector('[data-landmark="90"]')).toBeInTheDocument();
    expect(dialog.querySelector('[data-landmark="71"]')).toBeNull();
    expect(writes).not.toHaveBeenCalled();
});

test('an empty regular desk can present and edit a Skirmesh map on a second TV, then hide it after closing the planner', async () => {
    const board = { serverNow: new Date().toISOString(), isStaff: true, games: [], briefingGameId: null, briefingDisplayRevision: 3, quickBriefing: null };
    const writes = [];
    const request = jest.fn(async (path, options = {}) => {
        if (path === ROUND_CATALOG_PATH) return catalog;
        if (path === STAFF_ROUNDS_PATH) return { ...board };
        if (path !== LIVE_ROUNDS_PATH || options.method !== 'POST') throw Error('Unexpected staff request');
        const { body } = options;
        writes.push(body);
        if (body.displayRevision !== board.briefingDisplayRevision) throw Error('Stale TV request');
        if (body.action === 'showQuickBriefing') {
            board.quickBriefing = { modeId: body.map.objectives.modeId, map: body.map, expiresAt: new Date(Date.now() + 1800000).toISOString() };
        } else if (body.action === 'hideQuickBriefing') board.quickBriefing = null;
        else throw Error('Unexpected TV command');
        return { ok: true, displayRevision: ++board.briefingDisplayRevision, quickBriefing: board.quickBriefing };
    });
    const publicRequest = jest.fn(async path => {
        if (path === LIVE_ROUNDS_PATH) return { serverNow: board.serverNow, games: [], isStaff: false };
        if (path === briefingPath) return { displayRevision: board.briefingDisplayRevision, briefing: board.quickBriefing && {
            gameId: 'quick:skirmesh-crosswire', title: 'Crosswire', map: board.quickBriefing.map, revision: board.briefingDisplayRevision, mapPins: {},
        } };
        throw Error('Unexpected public request');
    });
    const staff = within(render(<AdminFieldRounds request={request} />).container);
    const tv = within(render(<HelmetProvider><MemoryRouter future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
        <BarracksTV request={publicRequest} />
    </MemoryRouter></HelmetProvider>).container);
    const receive = () => act(async () => { window.dispatchEvent(new Event('online')); });
    const desk = await staff.findByRole('region', { name: 'Run the next round' });
    const hide = desk.querySelector('[data-console-quick-hide]');
    expect(hide).not.toBeVisible();
    fireEvent.click(within(desk).getByRole('button', { name: 'Explore Skirmesh maps' }));
    const dialog = screen.getByRole('dialog', { name: 'Skirmesh map planner' });
    const picker = within(dialog).getByLabelText('Skirmesh game');
    fireEvent.change(picker, { target: { value: 'skirmesh-crosswire' } });
    fireEvent.change(dialog.querySelector('[data-objective="c"]'), { target: { value: '36' } });
    fireEvent.change(dialog.querySelector('[data-objective="a"]'), { target: { value: '71' } });
    fireEvent.change(dialog.querySelector('[data-objective="b"]'), { target: { value: '52' } });
    expect(writes).toHaveLength(0);
    fireEvent.click(within(dialog).getByRole('button', { name: 'Show on Barracks TV' }));
    await waitFor(() => expect(dialog.querySelector('[data-quick-hide]')).toBeVisible());
    expect(writes[0]).toMatchObject({ action: 'showQuickBriefing', displayRevision: 3,
        map: { objectives: { modeId: 'skirmesh-crosswire', a: 71, b: 52, c: 36, call: 0 } } });
    expect(writes[0]).not.toHaveProperty('gameId');
    await receive();
    const display = await tv.findByRole('region', { name: 'Round briefing' });
    expect(display).toHaveTextContent('Bridge');
    expect(display.querySelector('path[data-landmark="36"]')).toBeInTheDocument();
    expect(display).toHaveTextContent('Armory');
    expect(display).toHaveTextContent('Pallet Town');
    expect(display).not.toHaveTextContent('Blue Conex');
    expect(display.querySelector('path[data-landmark="71"]')).toBeInTheDocument();
    expect(display.querySelector('path[data-landmark="52"]')).toBeInTheDocument();
    expect(display.querySelector('button,select,[data-quick-status],.rbm-placement')).toBeNull();
    fireEvent.click(dialog.querySelector('[data-call="1"]'));
    await waitFor(() => expect(writes).toHaveLength(2), { timeout: 2500 });
    expect(writes[1]).toMatchObject({ action: 'showQuickBriefing', displayRevision: 4, map: { objectives: { c: 36, call: 1 } } });
    await receive();
    expect(display).toHaveTextContent('10 min');
    fireEvent.change(picker, { target: { value: 'sticky-bomb' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Close' }));
    expect(display).toHaveTextContent('Bridge');
    expect(hide).toBeVisible();
    fireEvent.click(hide);
    await waitFor(() => expect(hide).not.toBeVisible());
    expect(writes).toHaveLength(3);
    expect(writes[2]).toMatchObject({ action: 'hideQuickBriefing', displayRevision: 5 });
    await receive();
    expect(display).not.toBeVisible();
    expect(board.games).toHaveLength(0);
    expect(within(desk).getByLabelText('Game round')).toBeDisabled();
});

test('switching to a private map while sending finishes edits to the original map and frees the show button', async () => {
    const board = { serverNow: new Date().toISOString(), isStaff: true, games: [], briefingDisplayRevision: 0 };
    const writes = [];
    let confirm;
    const first = new Promise(resolve => { confirm = resolve; });
    const request = jest.fn(async (path, { body } = {}) => {
        if (path === ROUND_CATALOG_PATH) return catalog;
        if (path === STAFF_ROUNDS_PATH) return { ...board };
        if (path !== LIVE_ROUNDS_PATH || body.action !== 'showQuickBriefing') throw Error('Unexpected map request');
        writes.push(body);
        if (writes.length === 1) await first;
        board.quickBriefing = { modeId: body.map.objectives.modeId, map: body.map, expiresAt: new Date(Date.now() + 1800000).toISOString() };
        return { ok: true, displayRevision: ++board.briefingDisplayRevision, quickBriefing: board.quickBriefing };
    });
    render(<AdminFieldRounds request={request} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Explore Skirmesh maps' }));
    const dialog = screen.getByRole('dialog', { name: 'Skirmesh map planner' });
    const show = dialog.querySelector('[data-quick-show]');
    fireEvent.click(show);
    fireEvent.change(dialog.querySelector('[data-objective="c"]'), { target: { value: '36' } });
    fireEvent.change(within(dialog).getByLabelText('Skirmesh game'), { target: { value: 'sticky-bomb' } });
    expect(show).toBeDisabled();
    expect(writes).toHaveLength(1);
    await act(async () => { confirm(); });
    await waitFor(() => expect(show).toBeEnabled());
    expect(writes.map(({ map, displayRevision }) => [map.objectives.modeId, map.objectives.c, displayRevision]))
        .toEqual([['skirmesh-gridlock', 12, 0], ['skirmesh-gridlock', 36, 1]]);
    expect(dialog.querySelector('[data-quick-status]')).toHaveTextContent('Gridlock');
    expect(dialog.querySelectorAll('[data-box]')).toHaveLength(2);
    fireEvent.click(show);
    await waitFor(() => expect(writes).toHaveLength(3));
    expect(writes[2]).toMatchObject({ displayRevision: 2, map: { objectives: { modeId: 'sticky-bomb' } } });
});

test('the regular console opens the original Sticky Bomb map even with a custom round title', async () => {
    const game = { ...scheduled, title: 'Final mission', modeId: 'sticky-bomb', briefingRevision: 0 };
    const write = jest.fn();
    render(<AdminFieldRounds request={mockStaffRequest({ current: () => [game], onWrite: write })} />);
    const panel = within(await screen.findByRole('region', { name: 'Run the next round' }));
    fireEvent.click(panel.getByRole('button', { name: 'Skirmesh briefing map' }));
    const map = screen.getByRole('region', { name: 'Briefing map for Final mission' });
    const legend = map.querySelector('.rbm-objectives');
    expect(legend).toHaveTextContent('West Blue Conex');
    expect(legend).toHaveTextContent('East Blue Conex');
    expect(map.querySelectorAll('[data-box]')).toHaveLength(2);
    expect(map.querySelector('.skm-ref')).toBeNull();
    fireEvent.click(panel.getByRole('button', { name: 'Explore Skirmesh maps' }));
    const dialog = screen.getByRole('dialog', { name: 'Skirmesh map planner' });
    expect(within(dialog).getByLabelText('Skirmesh game')).toHaveValue('sticky-bomb');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Use cannon sites' }));
    expect(dialog.querySelector('.rbm-objectives')).toHaveTextContent('West Cannon');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Close' }));
    expect(map.querySelector('.rbm-objectives')).toHaveTextContent('West Blue Conex');
    expect(map.querySelector('.rbm-objectives')).not.toHaveTextContent('West Cannon');
    expect(write).not.toHaveBeenCalled();
});

test('the console opens the selected Skirmesh briefing without starting a round or presenting on TV', async () => {
    const game = { ...scheduled, id: 'c92cb5f1-47d7-4788-8e1f-40ac0ab72812', title: 'Second mission',
        modeId: 'skirmesh-crosswire', briefingRevision: 0, briefingMap: { marks: [], view: { zoom: 1, x: .5, y: .5 },
            objectives: { modeId: 'skirmesh-crosswire', c: 38, d: 49, call: 0 } } };
    const write = jest.fn();
    const request = mockStaffRequest({ current: () => [scheduled, game], onWrite: write });
    render(<AdminFieldRounds request={request} />);
    const panel = within(await screen.findByRole('region', { name: 'Run the next round' }));
    expect(panel.queryByRole('button', { name: 'Skirmesh briefing map' })).toBeNull();
    fireEvent.change(panel.getByLabelText('Game round'), { target: { value: game.id } });
    const shortcut = panel.getByRole('button', { name: 'Skirmesh briefing map' });
    fireEvent.click(shortcut);
    const map = screen.getByRole('region', { name: 'Briefing map for Second mission' });
    expect(map).toHaveTextContent('Supply Depot/MCX');
    expect(map).toHaveTextContent('North Red City');
    expect(screen.getByRole('button', { name: 'Close briefing map' })).toHaveFocus();
    fireEvent.click(shortcut);
    expect(screen.getByRole('region', { name: 'Briefing map for Second mission' })).toBe(map);
    expect(screen.queryByRole('region', { name: 'Briefing map for Countdown' })).toBeNull();
    expect(write).not.toHaveBeenCalled();
});

test('Barracks TV displays the saved objective override without staff controls', async () => {
    let briefing = { gameId: scheduled.id, title: 'Second mission', modeId: 'skirmesh-crosswire',
        revision: 1, mapPins: {}, map: { marks: [], view: { zoom: 1, x: .5, y: .5 },
            objectives: { modeId: 'skirmesh-crosswire', a: 71, c: 36, d: 52, call: 1 } } };
    const request = jest.fn(async path => {
        if (path === LIVE_ROUNDS_PATH) return { serverNow, games: [], isStaff: false };
        if (path === briefingPath) return { displayRevision: 1, briefing };
        throw Error('Unexpected public request');
    });
    render(<HelmetProvider><MemoryRouter future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
        <BarracksTV request={request} />
    </MemoryRouter></HelmetProvider>);
    const display = await screen.findByRole('region', { name: 'Round briefing' });
    expect(display).toHaveTextContent('Bridge');
    expect(display).toHaveTextContent('Pallet Town');
    expect(display).toHaveTextContent('10 min');
    expect(display).not.toHaveTextContent('North Red City');
    expect(display.querySelector('path[data-landmark="36"]')).toBeInTheDocument();
    expect(display).toHaveTextContent('Armory');
    expect(display).toHaveTextContent('East Blue Conex');
    expect(display).not.toHaveTextContent('West Blue Conex');
    expect(display.querySelector('path[data-landmark="71"]')).toBeInTheDocument();
    expect(within(display).queryByRole('combobox')).toBeNull();
    expect(within(display).queryByRole('button', { name: /Show on Barracks TV/ })).toBeNull();
    // A staff edit may change the mode without touching the drawing revision.
    briefing = { ...briefing, title: 'Supply run', modeId: 'skirmesh-dead-drop',
        map: { ...briefing.map, objectives: { modeId: 'skirmesh-dead-drop', c: 38, d: 49, e: 44, f: 52, call: 0 } } };
    fireEvent(window, new Event('online'));
    await waitFor(() => expect(display.querySelectorAll('[data-box]')).toHaveLength(6));
    expect(display).toHaveTextContent('Power Hub Courtyard');
    expect(display).toHaveTextContent('Supply Depot/MCX');
    expect(display).not.toHaveTextContent('Bridge');
    expect(display.querySelector('path[data-landmark="36"]')).toBeNull();
    expect(display.querySelector('path[data-landmark="44"]')).toBeInTheDocument();
    expect(display.querySelector('.skm-ref, select, [data-call]')).toBeNull();
});

test('staff prepares Skirmesh on one selected round and can show or hide the registration reminder', async () => {
    const other = { ...scheduled, id: 'c92cb5f1-47d7-4788-8e1f-40ac0ab72812', title: 'Next game' };
    const board = { isStaff: true, serverNow, games: [scheduled, other], skirmeshPrep: {},
        skirmeshBands: { needed: 6, rental: 7, own: 10, returned: 0, available: 93 } };
    const writes = [];
    const request = jest.fn(async (path, options) => {
        if (path === ROUND_CATALOG_PATH) return catalog;
        if (options.method !== 'POST') return { ...board };
        const { body } = options;
        writes.push(body);
        const prepRevision = body.prepRevision + 1;
        board.skirmeshPrep[body.gameId] = { ...body, revision: prepRevision };
        board.skirmeshReminder = body.tv === 'show' ? { gameId: body.gameId, until: '2026-11-16T18:10:00.000Z' } : null;
        return { ok: true, gameId: body.gameId, prepRevision };
    });
    render(<AdminFieldRounds request={request} />);
    const panel = within(await screen.findByRole('region', { name: 'Run the next round' }));
    fireEvent.click(panel.getByText('Skirmesh setup'));
    const enabled = panel.getByLabelText('Use Skirmesh for this round');
    expect(enabled).not.toBeChecked();
    fireEvent.click(enabled);
    expect(panel.getByText(/6 need a band/)).toBeVisible();
    fireEvent.change(panel.getByLabelText(/Skirmesh game name/), { target: { value: 'Map A' } });
    fireEvent.click(panel.getByLabelText('Game loaded in Skirmesh'));
    fireEvent.click(panel.getByLabelText('Hub and stations tested'));
    fireEvent.click(panel.getByRole('button', { name: /Show registration on TV/ }));
    const hide = await panel.findByRole('button', { name: 'Hide TV reminder' });
    await waitFor(() => expect(hide).toBeEnabled());
    expect(writes).toEqual([{ action: 'saveSkirmeshPrep', gameId: scheduled.id, revision: scheduled.revision,
        prepRevision: 0, enabled: true, configLabel: 'Map A', checks: ['game', 'devices'], tv: 'show' }]);
    fireEvent.click(hide);
    await panel.findByRole('button', { name: 'Show registration on TV' });
    expect(writes[1]).toEqual({ ...writes[0], prepRevision: 1, tv: 'hide' });
    fireEvent.change(panel.getByRole('combobox'), { target: { value: other.id } });
    expect(enabled).not.toBeChecked();
    expect(panel.getByLabelText(/Skirmesh game name/)).toHaveValue('');
});

test('uses the staff endpoint only when Skirmesh games are open and keeps linked counts distinct from rentals', async () => {
    const request = jest.fn(async (path, options) => {
        if (path === ROUND_CATALOG_PATH) return catalog;
        if (path === '/api/skirmesh/games') {
            if (options.body.action === 'live') return {live:false,game:null,sync:{asOf:serverNow,stale:false}};
            if (options.body.action === 'bands') return {players:[{callSign:'Example',wristbands:0}],next:null,sync:null};
            throw Error('Unexpected Skirmesh request');
        }
        return { serverNow, isStaff:true, poll:null, games:[scheduled] };
    });
    render(<AdminFieldRounds request={request} />);
    const summary = await screen.findByText('Skirmesh games & reports');
    expect(request.mock.calls.some(([path]) => path === '/api/skirmesh/games')).toBe(false);
    const desk = summary.closest('details');
    desk.open = true;
    fireEvent(desk, new Event('toggle'));
    expect(await within(desk).findByText('No game running')).toBeInTheDocument();
    fireEvent.click(within(desk).getByRole('button', {name:'Wristbands'}));
    expect(await within(desk).findByText('0 linked')).toBeInTheDocument();
    expect(within(desk).getByText(/offer a rental/)).toBeInTheDocument();
    expect(request).toHaveBeenCalledWith('/api/skirmesh/games', expect.objectContaining({method:'POST',body:{action:'bands'}}));
});

test('map updates compare saved shapes first, require a reviewed version and leave round actions alone', async () => {
    const rows = [['Armory', 'M 4,0 L 8,2 L 4,4 Z']];
    const snapshot = { mapId: 1866, width: 3000, height: 1688, rows };
    const file = { size: 200, text: async () => JSON.stringify(snapshot) };
    const onWrite = jest.fn(async body => body.action === 'previewFieldMap'
        ? { revision: 4, count: 92, canSave: true, different: true, added: ['Armory'], changed: [], retired: [] }
        : { revision: 5, count: 92, saved: true });
    const request = mockStaffRequest({ current: () => [], onWrite });
    render(<AdminFieldRounds request={request} />);
    fireEvent.click(await screen.findByText('Skirmesh map sync'));
    const picker = screen.getByLabelText('Compare saved map');
    fireEvent.change(picker, { target: { files: [file] } });
    const confirm = await screen.findByRole('button', { name: 'Publish map to website and app' });
    expect(onWrite).toHaveBeenCalledTimes(1);
    expect(onWrite).toHaveBeenCalledWith({ ...snapshot, action: 'previewFieldMap' });
    fireEvent.click(confirm);
    expect(await screen.findByText(/Published map version 5 with 92/)).toBeInTheDocument();
    expect(onWrite).toHaveBeenCalledTimes(2);
    expect(onWrite).toHaveBeenLastCalledWith({ ...snapshot, action: 'saveFieldMap', revision: 4 });
    expect(confirm).not.toBeInTheDocument();
});
