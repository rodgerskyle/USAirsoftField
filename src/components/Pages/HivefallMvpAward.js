import React, { useEffect, useRef, useState } from 'react';
import { badgeById } from '../constants/playerBadges';

const endpoint = '/api/hivefall/awards';
const patch = badgeById['heart-of-the-hive'];
const teams = { camo: 'Camo', solid: 'Solid' };
const fieldTime = new Intl.DateTimeFormat('en-US', {
    month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit', timeZone: 'America/Los_Angeles',
});
const gameName = game => fieldTime.format(new Date(game.startsAt)) + ' · ' + game.title + ' · Round ' + game.roundNumber;
const playerName = player => player.displayName + ' · ' + teams[player.side];
function playerLabel(player, players) {
    const duplicate = players.some(row => row.playerId !== player.playerId && row.side === player.side &&
        row.displayName.toLowerCase() === player.displayName.toLowerCase());
    return playerName(player) + (duplicate ? ' · ID ending ' + player.playerId.slice(-6) : '');
}
const validPlayer = player => typeof player?.playerId === 'string' && player.playerId &&
    typeof player.displayName === 'string' && player.displayName.trim() && ['camo', 'solid'].includes(player.side);

export default function HivefallMvpAward({ request, disabled }) {
    const [open, setOpen] = useState(false);
    const [games, setGames] = useState([]);
    const [gameId, setGameId] = useState('');
    const [roster, setRoster] = useState(null);
    const [playerId, setPlayerId] = useState('');
    const [pending, setPending] = useState('');
    const [error, setError] = useState('');
    const active = useRef(null);
    useEffect(() => () => {
        active.current?.abort();
        active.current = null;
    }, []);

    const game = games.find(row => row.id === gameId);
    const player = roster?.players?.find(row => row.playerId === playerId);

    async function load(body) {
        if (disabled || active.current) return;
        const controller = new AbortController();
        active.current = controller;
        const timeout = window.setTimeout(() => controller.abort(), 15000);
        const awarding = body?.action === 'awardMvp';
        setPending(awarding ? 'Confirming MVP…' : body ? 'Checking the final lineup…' : 'Loading completed games…');
        setError('');
        if (!awarding) {
            setGameId(body?.gameId || '');
            setRoster(null);
            setPlayerId('');
            if (!body) setGames([]);
        }
        try {
            const result = await request(endpoint, { signal: controller.signal, ...(body && { method: 'POST', body }) });
            if (controller.signal.aborted) throw new Error();
            if (!body) {
                if (!Array.isArray(result?.games) || !result.games.every(row => row?.id && Number.isFinite(Date.parse(row.startsAt)))) {
                    throw new Error('Could not verify completed games.');
                }
                setGames(result.games);
            } else if (awarding) {
                if (!validPlayer(result?.winner) || result.winner.playerId !== body.playerId) {
                    throw new Error('The MVP award could not be confirmed.');
                }
                setRoster({ winner: result.winner });
            } else {
                if (result?.winner ? !validPlayer(result.winner) :
                    !result?.rosterKey || !Array.isArray(result.players) || !result.players.every(validPlayer)) {
                    throw new Error('Could not verify the final lineup.');
                }
                setRoster(result);
            }
        } catch (failure) {
            if (active.current !== controller) return;
            setRoster(null);
            setPlayerId('');
            setError(controller.signal.aborted ? 'The request timed out. Refresh to check the award.' :
                failure.message || 'Could not verify the award. Refresh and try again.');
        } finally {
            window.clearTimeout(timeout);
            if (active.current === controller) {
                active.current = null;
                setPending('');
            }
        }
    }

    function confirmAward() {
        if (!game || !player || disabled || active.current) return;
        const prompt = 'Award ' + patch.name + ' to ' + playerLabel(player, roster.players) + '?\n' +
            gameName(game) + '\nOnly one player can receive this patch for ' + game.playDate + '.';
        if (window.confirm(prompt)) void load({ action: 'awardMvp', gameId, playerId, rosterKey: roster.rosterKey });
    }

    return <div className="field-rounds-form">
        <button type="button" className="btn btn-outline-primary" aria-expanded={open} disabled={disabled || !!pending}
            onClick={() => { setOpen(!open); if (!open) void load(); }}>
            {open ? 'Close MVP awards' : 'Award Heart of the Hive MVP'}
        </button>
        {open && <fieldset className="mt-3" disabled={disabled || !!pending}>
            <div className="field-rounds-actions">
                <img width="64" height="64" alt="" src={patch.thumbUrl} />
                <h3>{patch.name}</h3>
            </div>
            <p>Choose one player from either team for helping teammates complete objectives and showing outstanding sportsmanship. This award does not change the score.</p>
            {games.length > 0 && <label>Completed Hivefall finale
                <select value={gameId} onChange={event => void load({ action: 'previewMvp', gameId: event.target.value })}>
                    <option value="" disabled>Select the final game</option>
                    {games.map(row => <option key={row.id} value={row.id}>{gameName(row)}</option>)}
                </select>
            </label>}
            {!games.length && !pending && !error && <p>Finish a game with a captured lineup to choose an MVP.</p>}
            {pending && <p role="status">{pending}</p>}
            {error && <p role="alert" className="field-rounds-error">{error}</p>}
            {roster?.winner ? <p role="status" className="field-rounds-success">
                {game.playDate} · {patch.name} awarded to <strong>{playerName(roster.winner)}</strong>.
            </p> : roster && <>
                {roster.unlinked > 0 && <p>{roster.unlinked} {roster.unlinked === 1 ? 'player' : 'players'} without a linked USAW profile. Use the printed certificate for an unlinked player.</p>}
                {roster.players.length ? <label>Final sector MVP
                    <select value={playerId} onChange={event => setPlayerId(event.target.value)}>
                        <option value="">Choose a player</option>
                        {Object.entries(teams).map(([side, name]) => <optgroup key={side} label={name}>
                            {roster.players.filter(row => row.side === side).sort((a, b) => a.displayName.localeCompare(b.displayName))
                                .map(row => <option key={row.playerId} value={row.playerId}>{playerLabel(row, roster.players)}</option>)}
                        </optgroup>)}
                    </select>
                </label> : <p>No linked players on this lineup.</p>}
                {player && <button type="button" className="btn btn-primary" onClick={confirmAward}>Award patch to {playerLabel(player, roster.players)}</button>}
            </>}
            {!pending && <div className="field-rounds-actions">
                <button type="button" className="btn btn-outline-secondary" onClick={() => void load()}>Refresh completed games</button>
                {game && !roster && <button type="button" className="btn btn-outline-secondary"
                    onClick={() => void load({ action: 'previewMvp', gameId })}>Refresh lineup</button>}
            </div>}
        </fieldset>}
    </div>;
}
