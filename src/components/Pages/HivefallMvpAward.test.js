import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { requestPublicFieldTool, requestStaffFieldTool } from '../constants/fieldStaffApi';
import { getRoundPatchOptions } from '../constants/playerBadges';
import HivefallMvpAward from './HivefallMvpAward';

const endpoint = '/api/hivefall/awards';
const game = { id: 'game-5', startsAt: '2026-12-13T00:00:00.000Z', playDate: '2026-12-12', title: 'Countdown', roundNumber: 5 };
const camo = { playerId: 'camo-player-123', displayName: 'Nova', side: 'camo' };
const solid = { playerId: 'solid-player-234', displayName: 'Rocket', side: 'solid' };
const roster = { rosterKey: 'saved-lineup', players: [solid, camo], winner: null, unlinked: 2 };
const options = body => expect.objectContaining({ method: 'POST', body });

async function chooseFinale(request) {
    const view = render(<HivefallMvpAward request={request} />);
    expect(request).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Award Heart of the Hive MVP' }));
    const selector = await screen.findByRole('combobox', { name: 'Completed Hivefall finale' });
    expect(selector).toHaveTextContent(/Dec 12, 2026.*4:00 PM.*Countdown.*Round 5/);
    fireEvent.change(selector, { target: { value: game.id } });
    return view;
}

afterEach(() => jest.restoreAllMocks());

test('requires confirmation for one linked player from either side and displays the confirmed result', async () => {
    const request = jest.fn().mockResolvedValueOnce({ games: [game] }).mockResolvedValueOnce(roster)
        .mockResolvedValueOnce({ winner: solid });
    const confirm = jest.spyOn(window, 'confirm').mockReturnValueOnce(false).mockReturnValueOnce(true);
    const { rerender } = await chooseFinale(request);
    const select = await screen.findByRole('combobox', { name: 'Final sector MVP' });
    expect(request).toHaveBeenCalledWith(endpoint, options({ action: 'previewMvp', gameId: game.id }));
    expect(screen.getByText(/2 players without a linked USAW profile/)).toBeVisible();
    expect(screen.getByRole('option', { name: 'Nova · Camo' })).toHaveValue(camo.playerId);
    expect(screen.getByRole('option', { name: 'Rocket · Solid' })).toHaveValue(solid.playerId);
    expect(select).toHaveValue('');
    fireEvent.change(select, { target: { value: solid.playerId } });
    const award = screen.getByRole('button', { name: 'Award patch to Rocket · Solid' });
    rerender(<HivefallMvpAward request={request} disabled />);
    expect(award).toBeDisabled();
    rerender(<HivefallMvpAward request={request} />);
    fireEvent.click(award);
    expect(confirm).toHaveBeenCalledWith(expect.stringMatching(/Rocket · Solid[\s\S]*2026-12-12/));
    expect(request).toHaveBeenCalledTimes(2);
    fireEvent.click(award);
    expect(await screen.findByText(/Heart of the Hive MVP awarded to/)).toHaveTextContent('Rocket · Solid');
    expect(request).toHaveBeenLastCalledWith(endpoint, options({
        action: 'awardMvp', gameId: game.id, playerId: solid.playerId, rosterKey: roster.rosterKey,
    }));
    expect(screen.queryByRole('combobox', { name: 'Final sector MVP' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Award patch to/ })).not.toBeInTheDocument();
});

test('changing the finale discards an earlier selection and respects a previously awarded event', async () => {
    const other = { ...game, id: 'other-game', title: 'Battle Flag' };
    const request = jest.fn().mockResolvedValueOnce({ games: [game, other] }).mockResolvedValueOnce(roster)
        .mockResolvedValueOnce({ winner: solid });
    await chooseFinale(request);
    fireEvent.change(await screen.findByLabelText('Final sector MVP'), { target: { value: camo.playerId } });
    expect(screen.getByRole('button', { name: /Award patch to Nova/ })).toBeEnabled();
    fireEvent.change(screen.getByLabelText('Completed Hivefall finale'), { target: { value: other.id } });
    expect(await screen.findByText(/Heart of the Hive MVP awarded to/)).toHaveTextContent('Rocket · Solid');
    expect(screen.queryByRole('button', { name: /Award patch/ })).not.toBeInTheDocument();
    expect(request).toHaveBeenLastCalledWith(endpoint, options({ action: 'previewMvp', gameId: other.id }));
});

test('a stale lineup requires a new preview and never reuses an unverified player', async () => {
    const request = jest.fn().mockResolvedValueOnce({ games: [game] }).mockResolvedValueOnce(roster)
        .mockRejectedValueOnce(new Error('Lineup changed.')).mockResolvedValueOnce({ ...roster, players: [solid] });
    jest.spyOn(window, 'confirm').mockReturnValue(true);
    await chooseFinale(request);
    fireEvent.change(await screen.findByLabelText('Final sector MVP'), { target: { value: camo.playerId } });
    fireEvent.click(screen.getByRole('button', { name: /Award patch to Nova/ }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Lineup changed.');
    expect(screen.queryByRole('button', { name: /Award patch/ })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Refresh lineup' }));
    expect(await screen.findByLabelText('Final sector MVP')).toHaveValue('');
    expect(screen.queryByRole('option', { name: /Nova/ })).not.toBeInTheDocument();
});

test('the regular score entry awards exclude the exclusive event patch even if returned as a choice', async () => {
    const originalFetch = global.fetch;
    global.fetch = jest.fn(async () => ({ ok: true, json: async () => ({ badgeIds: ['countdown', 'heart-of-the-hive'] }) }));
    try {
        expect((await getRoundPatchOptions('Countdown')).map(badge => badge.id)).toEqual(['countdown']);
    } finally {
        global.fetch = originalFetch;
    }
});

test('only the authenticated staff client can request the award endpoint', async () => {
    const originalFetch = global.fetch;
    global.fetch = jest.fn(async () => ({ ok: true, json: async () => ({ games: [game] }) }));
    const user = { uid: 'staff-member', getIdToken: jest.fn(async () => 'test-token') };
    try {
        await expect(requestPublicFieldTool(endpoint)).rejects.toThrow('Invalid public field display endpoint');
        expect(global.fetch).not.toHaveBeenCalled();
        await requestStaffFieldTool({ auth: { currentUser: user } }, user.uid, endpoint);
        expect(global.fetch).toHaveBeenCalledWith('https://app.usairsoftfield.com' + endpoint, expect.objectContaining({
            credentials: 'include', headers: expect.objectContaining({ Authorization: 'Bearer test-token' }),
        }));
    } finally {
        global.fetch = originalFetch;
    }
});
