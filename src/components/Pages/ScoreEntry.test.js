import React from 'react';
import { webcrypto } from 'crypto';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { onValue } from 'firebase/database';
import { HelmetProvider } from 'react-helmet-async';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { FirebaseContext } from '../Firebase';
import { requestStaffFieldTool } from '../constants/fieldStaffApi';
import { getAllPlayerDisplayNames } from '../constants/playerDisplayNames';
import { awardRoundPatch, badgeById, getRoundPatchOptions, staffBattleBadgeDay, unlockBadgeStaff } from '../constants/playerBadges';
import { readScannedMemberCard, verifyScannedMemberCard } from '../constants/scoreCards';
import { checkScoreOperation, loadPlayerScoreHistory, recordPlayerResult, voidPlayerResult } from '../constants/scoreRecording';
import { AuthUserContext } from '../session';
import EnterLosses from './enterlosses';
import EnterWins from './enterwins';
import ScoreEntry from './ScoreEntry';
import { StaffCardScanner } from './StaffCardScanner';

// The scanner's native camera/decoder integration has its own StaffCardScanner tests.
jest.mock('./StaffCardScanner', () => ({ StaffCardScanner: jest.fn() }));
jest.mock('../Firebase', () => {
    const context = jest.requireActual('../Firebase/context');
    return { FirebaseContext: context.default, withFirebase: context.withFirebase };
});
jest.mock('firebase/database', () => ({ onValue: jest.fn() }));
jest.mock('../constants/fieldStaffApi', () => ({
    ...jest.requireActual('../constants/fieldStaffApi'), requestStaffFieldTool: jest.fn(),
}));
jest.mock('../constants/playerDisplayNames', () => ({ getAllPlayerDisplayNames: jest.fn() }));
jest.mock('../constants/playerBadges', () => ({
    ...jest.requireActual('../constants/playerBadges'),
    awardRoundPatch: jest.fn(), getRoundPatchOptions: jest.fn(), staffBattleBadgeDay: jest.fn(), unlockBadgeStaff: jest.fn(),
}));
jest.mock('../constants/scoreCards', () => ({
    ...jest.requireActual('../constants/scoreCards'),
    readScannedMemberCard: jest.fn(),
    verifyScannedMemberCard: jest.fn(),
}));
jest.mock('../constants/scoreRecording', () => ({
    ...jest.requireActual('../constants/scoreRecording'),
    checkScoreOperation: jest.fn(),
    loadPlayerScoreHistory: jest.fn(),
    recordPlayerResult: jest.fn(),
    voidPlayerResult: jest.fn(),
}));

let admin;
let deskNumber = 0;
const member = { uid: 'regular-member', roles: {} };
const firstId = 'scorePlayerAlpha123';
const secondId = 'scorePlayerBeta456';
const thirdId = 'scorePlayerCharlie789';
const fourthId = 'scorePlayerDelta321';
const players = {
    [firstId]: { name: 'River Lane', username: 'RivCard', wins: 2, losses: 1, points: 23 },
    [secondId]: { name: 'Sam Hayes', username: 'HayesBlue', wins: 3, losses: 2, points: 36 },
    [thirdId]: { name: 'Sam Hayes', username: 'HayesGold', wins: 1, losses: 2, points: 16 },
    [fourthId]: { name: 'Sky Cameron', wins: 1, losses: 0, points: 10 },
    waiverOnly123: { name: 'Waiver Only', username: 'WaiverCard', roles: { WAIVER: true } },
    invalidRecord123: null,
};

function renderScore(path = '/admin/scores', cachedUser = admin) {
    let onAuthChange;
    let onSignedOut;
    const stopAuth = jest.fn();
    const firebase = {
        auth: { currentUser: { uid: admin.uid } },
        users: () => 'players',
        onAuthUserListener: (success, fallback) => {
            onAuthChange = success;
            onSignedOut = fallback;
            return stopAuth;
        },
    };
    const rendered = render(
        <MemoryRouter initialEntries={[path]} future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
            <FirebaseContext.Provider value={firebase}>
                <AuthUserContext.Provider value={cachedUser}>
                    <HelmetProvider>
                        <Routes>
                            <Route path="/admin/scores" element={<ScoreEntry />} />
                            <Route path="/admin/enterwins" element={<EnterWins />} />
                            <Route path="/admin/enterlosses" element={<EnterLosses />} />
                            <Route path="/login" element={<h1>Sign in</h1>} />
                        </Routes>
                    </HelmetProvider>
                </AuthUserContext.Provider>
            </FirebaseContext.Provider>
        </MemoryRouter>,
    );
    return {
        ...rendered,
        firebase,
        verify: async user => act(async () => { user ? onAuthChange(user) : onSignedOut(); }),
    };
}

const scanField = () => screen.getByRole('textbox', { name: 'Scan a card or find a player' });

let stopDirectory;
const previousCrypto = Object.getOwnPropertyDescriptor(globalThis, 'crypto');
beforeAll(() => {
    Object.defineProperty(globalThis, 'crypto', { configurable: true, value: webcrypto });
});
afterAll(() => {
    if (previousCrypto) Object.defineProperty(globalThis, 'crypto', previousCrypto);
    else delete globalThis.crypto;
});
beforeEach(() => {
    jest.resetAllMocks();
    sessionStorage.clear();
    admin = { uid: `field-admin-${++deskNumber}`, roles: { ADMIN: true } };
    StaffCardScanner.mockReturnValue(null);
    stopDirectory = jest.fn();
    onValue.mockImplementation((_ref, next) => {
        next({ val: () => players });
        return stopDirectory;
    });
    getAllPlayerDisplayNames.mockResolvedValue({});
    getRoundPatchOptions.mockResolvedValue([badgeById.countdown, badgeById['objective-mvp']]);
    unlockBadgeStaff.mockResolvedValue({ staffToken: 'staff-test-token', expiresAt: new Date(Date.now() + 3600000).toISOString() });
    awardRoundPatch.mockResolvedValue({ earnedCount: 1 });
    readScannedMemberCard.mockReturnValue(null);
    recordPlayerResult.mockResolvedValue({ replayed: false });
    loadPlayerScoreHistory.mockResolvedValue({ history: [] });
    requestStaffFieldTool.mockResolvedValue({ ok: true });
});

async function scan(value) {
    const input = scanField();
    fireEvent.change(input, { target: { value } });
    await act(async () => { fireEvent.submit(input.form); });
}

const modeField = () => screen.getByRole('combobox', { name: 'Game mode' });
const teamField = () => screen.getByRole('combobox', { name: /player.s team/i });
const recordButton = outcome => screen.getByRole('button', { name: `Record ${outcome}` });

function selectRound(side = 'camo') {
    fireEvent.change(modeField(), { target: { value: 'Countdown' } });
    fireEvent.change(teamField(), { target: { value: side } });
}

async function record(outcome) {
    await act(async () => { fireEvent.click(recordButton(outcome)); });
}

test.each([
    ['/admin/enterwins', null],
    ['/admin/enterlosses', member],
    ['/admin/scores', member],
])('verifies access to %s before subscribing to member records', async (path, verifiedUser) => {
    const page = renderScore(path);
    expect(screen.queryByRole('textbox')).not.toBeInTheDocument();
    expect(onValue).not.toHaveBeenCalled();
    await page.verify(verifiedUser);
    expect(screen.getByRole('heading', { name: 'Sign in' })).toBeInTheDocument();
    expect(onValue).not.toHaveBeenCalled();
    expect(recordPlayerResult).not.toHaveBeenCalled();
});

test.each(['/admin/enterwins', '/admin/enterlosses'])('preserves staff bookmarks to %s and offers both outcomes', async path => {
    const page = renderScore(path);
    await page.verify(admin);
    await scan(firstId);
    expect(screen.getByRole('heading', { name: /wins and losses/i })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Score team rounds' })).toHaveAttribute('href', '/admin/field/team-results');
    expect(recordButton('win')).toBeDisabled();
    expect(recordButton('loss')).toBeDisabled();
    const firstAction = screen.getAllByRole('button', { name: /^record (win|loss)$/i })[0];
    expect(firstAction).toHaveTextContent(path.endsWith('enterlosses') ? 'Record loss' : 'Record win');
    expect(recordPlayerResult).not.toHaveBeenCalled();
});

test('reads a hardware scan before React receives input and requires the player, mode, team and an explicit result', async () => {
    const page = renderScore();
    await page.verify(admin);
    const input = scanField();
    expect(input).toHaveFocus();
    expect(input).toHaveAttribute('autocomplete', 'off');
    expect(input).toHaveAttribute('autocorrect', 'off');
    expect(input).toHaveAttribute('autocapitalize', 'none');
    expect(input).toHaveAttribute('spellcheck', 'false');
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, `]C0${firstId}`);
    await act(async () => { fireEvent.submit(input.form); });
    expect(recordButton('win')).toBeDisabled();
    fireEvent.change(modeField(), { target: { value: 'Countdown' } });
    expect(recordButton('win')).toBeDisabled();
    fireEvent.change(teamField(), { target: { value: 'solid' } });
    expect(recordPlayerResult).not.toHaveBeenCalled();
    await record('win');
    expect(recordPlayerResult).toHaveBeenCalledWith(page.firebase, firstId, 'win', expect.any(Date),
        expect.stringMatching(/^[\da-f-]{36}$/i), { mode: 'Countdown', side: 'solid' });
    expect(recordPlayerResult).toHaveBeenCalledTimes(1);
    expect(screen.getByText('Win recorded for River Lane.')).toBeInTheDocument();
    expect(input).toHaveValue('');
    expect(input).toHaveFocus();
    expect(modeField()).toHaveValue('Countdown');
    expect(teamField()).toHaveValue('solid');

    // The other team's players can be entered from the same screen and round.
    fireEvent.change(teamField(), { target: { value: 'camo' } });
    await scan(secondId);
    await record('loss');
    expect(recordPlayerResult).toHaveBeenLastCalledWith(page.firebase, secondId, 'loss', expect.any(Date),
        expect.any(String), { mode: 'Countdown', side: 'camo' });
    page.unmount();
    expect(stopDirectory).toHaveBeenCalledTimes(1);
});

test.each([
    ['  sky  cameron  ', fourthId, /Sky Cameron/, null],
    ['Range Scout', secondId, /Range Scout/, null],
    ['Sam Hayes', thirdId, /HayesGold/, /HayesBlue/],
    ['River', firstId, /RivCard/, null],
    [']C0LaneRiver', firstId, /RivCard/, null],
])('staff can confirm a matching identity for %s', async (query, uid, label, alternate) => {
    getAllPlayerDisplayNames.mockResolvedValue({ [secondId]: 'Range Scout' });
    const page = renderScore();
    await page.verify(admin);
    selectRound();
    await scan(query);
    if (alternate) expect(screen.getByRole('button', { name: alternate })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: label }));
    expect(recordPlayerResult).not.toHaveBeenCalled();
    await record('loss');
    expect(recordPlayerResult).toHaveBeenCalledWith(page.firebase, uid, 'loss', expect.any(Date), expect.any(String),
        { mode: 'Countdown', side: 'camo' });
    expect(recordPlayerResult).toHaveBeenCalledTimes(1);
});

test('checks digital cards and only records confirmed members', async () => {
    const token = 'sample-scanned-card-token';
    readScannedMemberCard.mockReturnValue(token);
    verifyScannedMemberCard.mockRejectedValueOnce(new Error('This membership card has expired.')).mockResolvedValue(secondId);
    const page = renderScore();
    await page.verify(admin);
    selectRound('solid');
    await scan('expired digital card');
    expect(screen.getByText('This membership card has expired.')).toBeInTheDocument();
    expect(recordPlayerResult).not.toHaveBeenCalled();
    await scan('scanned digital card');
    expect(verifyScannedMemberCard).toHaveBeenCalledWith(page.firebase, token, expect.objectContaining({ signal: expect.any(AbortSignal) }));
    await record('loss');
    expect(recordPlayerResult).toHaveBeenCalledWith(page.firebase, secondId, 'loss', expect.any(Date), expect.any(String),
        { mode: 'Countdown', side: 'solid' });
});

test('keeps a confirmed player protected after clearing entries and only awards again for a new round', async () => {
    const confirm = jest.spyOn(window, 'confirm').mockReturnValue(true);
    try {
        const page = renderScore();
        await page.verify(admin);
        selectRound('solid');
        await scan(firstId);
        await record('win');
        fireEvent.click(screen.getByRole('button', { name: 'Clear entries' }));
        expect(screen.queryByText('Win recorded for River Lane.')).not.toBeInTheDocument();
        expect(voidPlayerResult).not.toHaveBeenCalled();
        await scan(firstId);
        expect(recordButton('win')).toBeDisabled();
        expect(recordButton('loss')).toBeDisabled();
        expect(recordPlayerResult).toHaveBeenCalledTimes(1);
        fireEvent.click(screen.getByRole('button', { name: /start new round/i }));
        expect(modeField()).toHaveValue('Countdown');
        expect(teamField()).toHaveValue('solid');
        selectRound();
        await scan(firstId);
        await record('loss');
        expect(recordPlayerResult).toHaveBeenCalledTimes(2);
        expect(recordPlayerResult.mock.calls[1][4]).not.toEqual(recordPlayerResult.mock.calls[0][4]);
        expect(recordPlayerResult.mock.calls[1][5]).toEqual({ mode: 'Countdown', side: 'camo' });
    } finally { confirm.mockRestore(); }
});

test('staff can select a new mode after scoring and score the same player in the next game', async () => {
    let page = renderScore();
    await page.verify(admin);
    selectRound('solid');
    await scan(firstId);
    await record('win');
    await scan(firstId);
    expect(recordButton('loss')).toBeDisabled();
    expect(modeField()).toBeEnabled();
    fireEvent.change(modeField(), { target: { value: 'Bottle Domination' } });
    expect(teamField()).toHaveValue('solid');
    expect(recordButton('loss')).toBeEnabled();
    await record('loss');
    page.unmount();
    page = renderScore();
    await page.verify(admin);
    expect(modeField()).toHaveValue('Bottle Domination');
    await scan(firstId);
    expect(recordButton('win')).toBeDisabled();
    const [first, second] = recordPlayerResult.mock.calls;
    expect(first[5]).toEqual({ mode: 'Countdown', side: 'solid' });
    expect(second[5]).toEqual({ mode: 'Bottle Domination', side: 'solid' });
    expect(second[4]).not.toEqual(first[4]);
});

test('retrying a saved submission after changing mode keeps its original game and team', async () => {
    recordPlayerResult.mockRejectedValueOnce(new Error('No response.'));
    checkScoreOperation.mockResolvedValue({ confirmed: false });
    const page = renderScore();
    await page.verify(admin);
    selectRound('solid');
    await scan(firstId);
    await record('win');
    expect(modeField()).toBeEnabled();
    fireEvent.change(modeField(), { target: { value: 'Bottle Domination' } });
    fireEvent.change(teamField(), { target: { value: 'camo' } });
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Retry same submission' })));
    const [first, retry] = recordPlayerResult.mock.calls;
    expect(first[5]).toEqual({ mode: 'Countdown', side: 'solid' });
    expect(retry.slice(1)).toEqual(first.slice(1));
    await scan(firstId);
    expect(recordButton('loss')).toBeEnabled();
    expect(modeField()).toHaveValue('Bottle Domination');
    expect(teamField()).toHaveValue('camo');
});

test('a pending write keeps its original submission after clear and reload and cannot double-submit', async () => {
    const confirm = jest.spyOn(window, 'confirm').mockReturnValue(true);
    let reject;
    recordPlayerResult.mockImplementationOnce(() => new Promise((_resolve, fail) => { reject = fail; }));
    checkScoreOperation.mockResolvedValue({ confirmed: false, eventId: null });
    try {
        let page = renderScore();
        await page.verify(admin);
        selectRound('solid');
        await scan(firstId);
        const win = recordButton('win');
        act(() => { fireEvent.click(win); fireEvent.click(win); });
        expect(recordPlayerResult).toHaveBeenCalledTimes(1);
        await act(async () => { reject(Object.assign(new Error('Network timeout.'), { retryable: true })); });
        expect(screen.queryByText('Win recorded for River Lane.')).not.toBeInTheDocument();
        fireEvent.click(screen.getByRole('button', { name: 'Clear entries' }));
        expect(voidPlayerResult).not.toHaveBeenCalled();
        page.unmount();

        page = renderScore();
        await page.verify(admin);
        await scan(firstId);
        // Once the retry is visible, simulate the live directory going offline.
        act(() => { onValue.mock.calls[1][2](); });
        await act(async () => { fireEvent.click(screen.getByRole('button', { name: /check saved status/i })); });
        expect(checkScoreOperation).toHaveBeenCalled();
        expect(recordPlayerResult).toHaveBeenCalledTimes(1);
        await act(async () => { fireEvent.click(screen.getByRole('button', { name: /retry same submission/i })); });
        expect(recordPlayerResult).toHaveBeenCalledTimes(2);
        const original = recordPlayerResult.mock.calls[0];
        expect(recordPlayerResult.mock.calls[1].slice(1)).toEqual(original.slice(1));
        expect(original[5]).toEqual({ mode: 'Countdown', side: 'solid' });
        expect(screen.getByText('Win recorded for River Lane.')).toBeInTheDocument();
    } finally { confirm.mockRestore(); }
});

test('a recovered result waits for the registered name without displaying a player ID or alias', async () => {
    sessionStorage.setItem('usaw-score-pending-v1:' + admin.uid + ':loss:' + firstId,
        JSON.stringify({ id: webcrypto.randomUUID(), at: Date.now() }));
    let publish;
    onValue.mockImplementationOnce((_ref, next) => { publish = next; return stopDirectory; });
    checkScoreOperation.mockResolvedValue({ confirmed: true });
    const page = renderScore();
    await page.verify(admin);
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: /check saved status/i })); });

    const recent = screen.getByText('Recent results').closest('.card');
    expect(recent).toHaveTextContent('Loss recorded · Player name unavailable.');
    expect(recent).not.toHaveTextContent(firstId);
    act(() => { publish({ val: () => ({ [firstId]: { ...players[firstId], name: firstId } }) }); });
    expect(recent).toHaveTextContent('Player name unavailable.');
    expect(recent).not.toHaveTextContent(firstId);
    expect(recent).not.toHaveTextContent(players[firstId].username);

    act(() => { publish({ val: () => players }); });
    expect(recent).toHaveTextContent('Loss recorded for River Lane.');
    expect(recordPlayerResult).not.toHaveBeenCalled();
});

test('a server-confirmed pending entry completes using a read-only check', async () => {
    const eventId = 'fe7ad277-83e1-458c-84d9-eaecbc3d900a';
    recordPlayerResult.mockRejectedValueOnce(new Error('Acknowledgment timed out.'));
    checkScoreOperation.mockResolvedValue({ confirmed: true, eventId, day: '2026-10-18' });
    const page = renderScore();
    await page.verify(admin);
    selectRound('solid');
    await scan(firstId);
    await record('loss');
    expect(checkScoreOperation).toHaveBeenCalledWith(page.firebase, firstId, expect.objectContaining({
        uid: firstId, outcome: 'loss', side: 'solid', mode: 'Countdown', id: recordPlayerResult.mock.calls[0][4],
    }));
    expect(screen.getByText('Loss recorded for River Lane.')).toBeInTheDocument();
    expect(requestStaffFieldTool).toHaveBeenCalledWith(page.firebase, admin.uid, '/api/staff-round-result-receipts', {
        method: 'POST', body: { action: 'sync', playerId: firstId, id: eventId, day: '2026-10-18' }, signal: expect.any(AbortSignal),
    });
    await scan(firstId);
    expect(recordButton('win')).toBeDisabled();
    expect(recordPlayerResult).toHaveBeenCalledTimes(1);
});

test('the camera can select the legacy name barcode or a signed digital card before scoring', async () => {
    const page = renderScore();
    await page.verify(admin);
    const scanner = () => StaffCardScanner.mock.calls[StaffCardScanner.mock.calls.length - 1][0];
    expect(scanner().verifyLegacyCards).toBe(true);
    await act(async () => { scanner().onScan({ barcodeValue: 'LaneRiver' }); });
    fireEvent.click(screen.getByRole('button', { name: /River Lane/ }));
    expect(screen.getByRole('region', { name: 'Selected player' })).toHaveTextContent(firstId);
    verifyScannedMemberCard.mockResolvedValue(secondId);
    await act(async () => { scanner().onScan({ cardToken: 'verified-card-token' }); });
    expect(verifyScannedMemberCard).toHaveBeenCalledWith(page.firebase, 'verified-card-token', expect.any(Object));
    expect(screen.getByRole('region', { name: 'Selected player' })).toHaveTextContent(secondId);
    expect(recordPlayerResult).not.toHaveBeenCalled();
});

test('a correction to one of two wins on the same day requires separate confirmation and targets the selected receipt', async () => {
    const day = '2026-10-18';
    const events = [
        { id: 'b20bb158-4a61-4104-9df4-8e3cf6caeeae', outcome: 'win', mode: 'Battle Flag', side: 'solid', at: Date.parse('2026-11-18T20:50:00Z') },
        { id: '880cd6a7-62d1-4460-87da-0e9e38e42715', outcome: 'win', mode: 'Countdown', side: 'camo', at: Date.parse('2026-11-18T20:10:00Z') },
    ];
    loadPlayerScoreHistory.mockResolvedValue({ history: [{ day, date: '2026-11-18', wins: 2, losses: 0, events }] });
    voidPlayerResult.mockResolvedValue({ eventId: events[1].id });
    const page = renderScore();
    await page.verify(admin);
    await scan(firstId);
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Review results' })); });
    const history = within(screen.getByRole('list', { name: /dated results/i }));
    expect(history.getByText(/Battle Flag/)).toBeInTheDocument();
    expect(history.getByText(/Countdown/)).toBeInTheDocument();
    fireEvent.click(history.getAllByRole('button', { name: 'Remove this win' })[1]);
    expect(voidPlayerResult).not.toHaveBeenCalled();
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Remove win' })); });
    expect(voidPlayerResult).toHaveBeenCalledWith(page.firebase, firstId, expect.objectContaining({
        day, expectedCount: 2, targetEventId: events[1].id, result: 'win', operationId: expect.any(String),
    }));
    expect(screen.getByText('Win removed for River Lane.')).toBeInTheDocument();
    expect(requestStaffFieldTool).toHaveBeenCalledTimes(1);
    expect(requestStaffFieldTool).toHaveBeenCalledWith(page.firebase, admin.uid, '/api/staff-round-result-receipts', {
        method: 'POST', body: { action: 'sync', playerId: firstId, id: events[1].id, day }, signal: expect.any(AbortSignal),
    });
    expect(recordPlayerResult).not.toHaveBeenCalled();
});

test('confirmed website scores request an immediate Companion receipt without holding the desk open', async () => {
    const eventId = 'c2461ef1-01b5-4794-971c-4e05f2e3752f';
    let finishReceipt;
    requestStaffFieldTool.mockImplementationOnce(() => new Promise((_resolve, reject) => { finishReceipt = reject; }));
    recordPlayerResult.mockResolvedValue({ eventId, day: '2026-10-18' });
    const page = renderScore();
    await page.verify(admin);
    selectRound('solid');
    await scan(firstId);
    await record('win');
    expect(requestStaffFieldTool).toHaveBeenCalledWith(page.firebase, admin.uid, '/api/staff-round-result-receipts', {
        method: 'POST', body: { action: 'sync', playerId: firstId, id: eventId, day: '2026-10-18' }, signal: expect.any(AbortSignal),
    });
    expect(screen.getByText('Win recorded for River Lane.')).toBeInTheDocument();
    await scan(secondId);
    expect(recordButton('loss')).toBeEnabled();
    await act(async () => { finishReceipt(new Error('Receipt service temporarily unavailable')); });
    expect(recordPlayerResult).toHaveBeenCalledTimes(1);
    expect(checkScoreOperation).not.toHaveBeenCalled();
    expect(screen.getByText('Win recorded for River Lane.')).toBeInTheDocument();
});

test('keeps a player from receiving a receipt for an unconfirmed score', async () => {
    recordPlayerResult.mockRejectedValueOnce(new Error('Waiting on Firebase'));
    checkScoreOperation.mockResolvedValue({ confirmed: false, eventId: null });
    const page = renderScore();
    await page.verify(admin);
    selectRound();
    await scan(firstId);
    await record('loss');
    expect(checkScoreOperation).toHaveBeenCalledTimes(1);
    expect(requestStaffFieldTool).not.toHaveBeenCalled();
});

const flag = { playerId: firstId, reason: 'I played on the other side.',
    id: 'c2461ef1-01b5-4794-971c-4e05f2e3752f', day: '2026-10-18', outcome: 'loss',
    at: Date.parse('2026-11-18T20:10:00Z'), mode: 'Countdown', side: 'solid', flagStatus: 'open', voided: false };

test('a flagged receipt shows the registered name when the directory arrives without exposing IDs or aliases', async () => {
    let publish;
    onValue.mockImplementationOnce((_ref, next) => { publish = data => next({ val: () => data }); return stopDirectory; });
    getAllPlayerDisplayNames.mockResolvedValue({ [firstId]: 'RiverAlias' });
    requestStaffFieldTool.mockResolvedValueOnce({ flags: [flag] });
    const page = renderScore();
    await page.verify(admin);
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'View flagged receipts' })));

    const summary = screen.getByText('Loss · Player name unavailable');
    fireEvent.click(summary);
    const row = summary.closest('details');
    expect(within(row).getByText(flag.reason)).toBeVisible();
    const confirm = jest.spyOn(window, 'confirm').mockReturnValue(false);
    try {
        fireEvent.click(within(row).getByRole('button', { name: 'Keep result and close flag' }));
        expect(confirm).toHaveBeenCalledWith(expect.stringContaining('this player'));
        expect(confirm.mock.calls[0][0]).not.toContain(firstId);
    } finally { confirm.mockRestore(); }

    for (const invalid of ['', firstId, 'river@example.com']) {
        act(() => publish({ [firstId]: { ...players[firstId], name: invalid } }));
        expect(row).toHaveTextContent('Player name unavailable');
        expect(row).not.toHaveTextContent(firstId);
        expect(row).not.toHaveTextContent('river@example.com');
        expect(row).not.toHaveTextContent(players[firstId].username);
        expect(row).not.toHaveTextContent('RiverAlias');
    }
    act(() => publish(players));
    expect(within(row).getByText('Loss · River Lane')).toBeVisible();
    expect(row).not.toHaveTextContent(firstId);
    expect(requestStaffFieldTool).toHaveBeenCalledTimes(1);
});

test.each(['open', 'dismissed'])('rechecks a player report currently marked %s before correcting its receipt', async flagStatus => {
    requestStaffFieldTool.mockResolvedValueOnce({ flags: [flag], nextCursor: null })
        .mockResolvedValueOnce({ flag: { ...flag, flagStatus } });
    loadPlayerScoreHistory.mockResolvedValue({ history: [{ day: flag.day, date: '2026-11-18', wins: 0, losses: 1, events: [flag] }] });
    voidPlayerResult.mockResolvedValue({ eventId: flag.id, day: flag.day });
    const page = renderScore();
    await page.verify(admin);
    const click = name => act(async () => { fireEvent.click(screen.getByRole('button', { name })); });
    await click('View flagged receipts');
    fireEvent.click(screen.getByText('Loss · River Lane'));
    await click('Review correction');
    expect(voidPlayerResult).not.toHaveBeenCalled();
    await click('Remove loss');
    const calls = requestStaffFieldTool.mock.calls;
    expect(calls[1][2]).toBe('/api/staff-round-result-receipts?id=' + flag.id + '&playerId=' + flag.playerId);
    if (flagStatus === 'dismissed') {
        expect(voidPlayerResult).not.toHaveBeenCalled();
        expect(calls).toHaveLength(2);
        return;
    }
    expect(voidPlayerResult).toHaveBeenCalledWith(page.firebase, firstId, expect.objectContaining({ targetEventId: flag.id, result: 'loss' }));
    expect(calls.slice(2).map(call => call[3].body)).toEqual([
        { action: 'sync', id: flag.id, playerId: firstId, day: flag.day },
        { action: 'resolve', id: flag.id, playerId: firstId },
    ]);
    expect(screen.getByText('No open receipt flags.')).toBeInTheDocument();
});

async function unlockRoundPatches() {
    fireEvent.change(screen.getByLabelText('Staff badge email'), { target: { value: 'ref@example.com' } });
    fireEvent.change(screen.getByLabelText('Staff badge password'), { target: { value: 'test-password' } });
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Unlock badge awards' })));
}

test('MVP game choices distinguish repeated modes and share a newly logged game between desks', async () => {
    const date = '2026-11-20';
    const games = [
        { id: 'second', title: 'Elimination', startsAt: date + 'T20:00:00Z' },
        { id: 'first', title: 'Elimination', startsAt: date + 'T19:00:00Z' },
    ];
    const winner = { id: 'mvp', gameId: 'first', playerId:firstId, playerName:'River Lane', side:'solid', progress:{totalAwards:1} };
    const day = {date, games, nextGameNumber:1, awards:[winner]};
    const logged = {id:'shared-new',title:'Lunch scrimmage',startsAt:date+'T21:00:00Z'};
    staffBattleBadgeDay.mockResolvedValueOnce(day).mockResolvedValueOnce({
        ...day, games:[logged,...games], registeredGameId: logged.id, nextGameNumber:2,
    });
    const page = renderScore();
    await page.verify(admin);
    await scan(firstId);
    fireEvent.change(teamField(), { target: { value: 'solid' } });
    const desk = within(screen.getByRole('region', { name: 'US Airsoft World Battle Badges' }));
    fireEvent.click(desk.getByRole('button', {name:'Unlock MVP controls'}));
    await unlockRoundPatches();
    const choices = await desk.findByLabelText('Game played');
    expect(desk.getByRole('button', {name:'Award game MVP'})).toBeDisabled();
    fireEvent.change(choices, {target:{value:'first'}});
    expect(desk.getByRole('button', {name:'Remove Battle Badge'})).toBeEnabled();
    fireEvent.change(choices, {target:{value:'second'}});
    expect(desk.getByRole('button', {name:'Award game MVP'})).toBeEnabled();
    fireEvent.click(desk.getByRole('button', {name:'Add an unscheduled game'}));
    fireEvent.change(desk.getByLabelText('Game name'), {target:{value:logged.title}});
    await act(async () => fireEvent.click(desk.getByRole('button', {name:'Save played game'})));
    expect(staffBattleBadgeDay.mock.calls[1][2].body).toEqual({action:'registerGame', number:1, date, title:logged.title});
    expect(choices).toHaveValue(logged.id);
    expect(recordPlayerResult).not.toHaveBeenCalled();
});

test('the score desk can grant a Battle Badge and correct it independently of wins, losses and round patches', async () => {
    const game = {id:'shared-game-id', title:'Capture the Flag', startsAt:'2026-11-20T18:00:00Z'};
    const emptyDay = { date: '2026-11-20', games:[game], nextGameNumber:1, awards: [] };
    const awarded = { id: 'award-id', gameId:game.id, playerId: firstId, playerName: 'River Lane', side: 'solid', progress: { totalAwards: 29 } };
    staffBattleBadgeDay.mockResolvedValueOnce(emptyDay)
        .mockRejectedValueOnce(new Error('Connection lost')).mockResolvedValueOnce({ ...emptyDay, awards: [awarded] })
        .mockResolvedValueOnce(emptyDay);
    const page = renderScore();
    await page.verify(admin);
    await scan(firstId);
    fireEvent.change(teamField(), { target: { value: 'solid' } });
    const desk = within(screen.getByRole('region', { name: 'US Airsoft World Battle Badges' }));
    fireEvent.click(desk.getByRole('button', { name: 'Unlock MVP controls' }));
    expect(staffBattleBadgeDay).not.toHaveBeenCalled();
    await unlockRoundPatches();
    const award = await desk.findByRole('button', { name: 'Award game MVP' });
    await act(async () => fireEvent.click(award));
    expect(await desk.findByText('Connection lost')).toBeVisible();
    await act(async () => fireEvent.click(award));
    expect(staffBattleBadgeDay.mock.calls[1][2].body).toEqual({
        action: 'award', gameId:game.id, date: emptyDay.date, playerId: firstId, side: 'solid', requestId: expect.stringMatching(/^[a-f0-9-]{36}$/),
    });
    expect(staffBattleBadgeDay.mock.calls[1][2].body).toEqual(staffBattleBadgeDay.mock.calls[2][2].body);
    expect(desk.getByText('Solid team · Gold Star')).toBeVisible();
    expect(desk.getByText('Solid team · Gold Star').closest('.staff-battle-recipient').querySelector('img'))
        .toHaveAttribute('src', '/assets/battle-badges/field-badges.svg#gold-star');
    expect(desk.queryByRole('button', { name: 'Award game MVP' })).toBeNull();
    const confirm = jest.spyOn(window, 'confirm').mockReturnValueOnce(false).mockReturnValueOnce(true);
    try {
        const remove = desk.getByRole('button', { name: 'Remove Battle Badge' });
        fireEvent.click(remove);
        expect(staffBattleBadgeDay).toHaveBeenCalledTimes(3);
        await act(async () => fireEvent.click(remove));
        expect(staffBattleBadgeDay.mock.calls[3][2].body).toEqual({ action: 'revoke', id: awarded.id, date: emptyDay.date });
        expect(desk.getByRole('button', { name: 'Award game MVP' })).toBeEnabled();
        expect(recordPlayerResult).not.toHaveBeenCalled();
        expect(awardRoundPatch).not.toHaveBeenCalled();
    } finally { confirm.mockRestore(); }
});

test('patches follow the selected player, survive a pending loss, and are awarded only on confirmation', async () => {
    const eventId = '1f0424db-e3d6-4982-95c7-3843a46243fd';
    const day = '2026-10-19';
    const page = renderScore();
    await page.verify(admin);
    selectRound();
    const patch = await screen.findByRole('button', { name: 'Countdown', pressed: false });
    expect(patch).toBeDisabled();
    expect(patch.querySelector('img')).toHaveAttribute('src', '/badges/thumbs/countdown.png');
    await scan(secondId);
    fireEvent.click(patch);
    expect(patch).toHaveAttribute('aria-pressed', 'true');
    fireEvent.click(patch);
    expect(patch).toHaveAttribute('aria-pressed', 'false');
    fireEvent.click(patch);
    await scan(firstId);
    expect(patch).toHaveAttribute('aria-pressed', 'false');
    fireEvent.click(screen.getByRole('button', { name: 'Objective MVP' }));
    expect(screen.queryByLabelText(/award reason/i)).toBeNull();
    expect(screen.getByText(badgeById['objective-mvp'].description)).toBeVisible();
    await unlockRoundPatches();
    recordPlayerResult.mockRejectedValueOnce(new Error('Waiting for a confirmed score'));
    checkScoreOperation.mockResolvedValueOnce({ confirmed: false }).mockResolvedValueOnce({ confirmed: true, eventId, day });
    await record('loss');
    expect(awardRoundPatch).not.toHaveBeenCalled();
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Check saved status' })));
    expect(awardRoundPatch).toHaveBeenCalledTimes(1);
    expect(awardRoundPatch).toHaveBeenCalledWith(page.firebase, {
        playerId: firstId, eventId, day, badgeId: 'objective-mvp',
    }, 'staff-test-token', expect.any(AbortSignal));
    expect(screen.getByText('Objective MVP awarded to River Lane.')).toBeInTheDocument();
    expect(recordPlayerResult).toHaveBeenCalledTimes(1);
});

test('a pending patch from an older score desk retries after reload without replaying successful awards or the score', async () => {
    const eventId = '1f0424db-e3d6-4982-95c7-3843a46243fd';
    recordPlayerResult.mockResolvedValue({ eventId, day: '2026-10-19' });
    awardRoundPatch.mockResolvedValueOnce({ earnedCount: 2 }).mockRejectedValueOnce(new Error('Badge service temporarily unavailable.'));
    let page = renderScore();
    await page.verify(admin);
    selectRound();
    await scan(firstId);
    fireEvent.click(screen.getByRole('button', { name: 'Countdown', pressed: false }));
    fireEvent.click(screen.getByRole('button', { name: 'Objective MVP', pressed: false }));
    await unlockRoundPatches();
    await record('win');
    expect(screen.getByText('Badge service temporarily unavailable.')).toBeInTheDocument();
    expect(awardRoundPatch.mock.calls.map(([, body]) => body.badgeId)).toEqual(['countdown', 'objective-mvp']);
    page.unmount();
    const key = 'usaw-score-desk-v2:' + admin.uid;
    const savedDesk = JSON.parse(sessionStorage.getItem(key));
    savedDesk.patchJobs[0].reason = 'A previous staff note';
    savedDesk.patchJobs[0].error = 'Enter a reason of 3–160 characters for the first award.';
    sessionStorage.setItem(key, JSON.stringify(savedDesk));
    page = renderScore();
    await page.verify(admin);
    await unlockRoundPatches();
    expect(screen.queryByText(/reason.*first award/i)).toBeNull();
    expect(screen.getByText('Retry to finish this patch award.')).toBeVisible();
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Retry patch' })));
    expect(awardRoundPatch.mock.calls[2][1]).toEqual(awardRoundPatch.mock.calls[1][1]);
    expect(recordPlayerResult).toHaveBeenCalledTimes(1);
    expect(screen.getByText('Objective MVP awarded to River Lane.')).toBeInTheDocument();
});

const overrideEndpoint = '/api/staff-score-overrides';
const sourceId = 'c2461ef1-01b5-4794-971c-4e05f2e3752f';
const sourceDay = '2026-10-18';
const originalScore = { day: sourceDay, eventId: sourceId };
const extraWinId = '59ed427d-ff70-4886-acaa-c01a7e3e9225';

function overrideRequests() {
    return requestStaffFieldTool.mock.calls.filter(call => call[2] === overrideEndpoint).map(call => call[3].body);
}

async function chooseExtra(quantity, result) {
    fireEvent.click(screen.getByRole('button', { name: 'Add extra results' }));
    fireEvent.change(screen.getByRole('spinbutton', { name: 'Number to add' }), { target: { value: String(quantity) } });
    fireEvent.click(screen.getByRole('button', { name: result === 'win' ? 'Add wins' : 'Add losses' }));
}

function officialHistory(events) {
    return { history: [{ day: sourceDay, date: '2026-11-18', wins: events.filter(row => row.outcome === 'win').length,
        losses: events.filter(row => row.outcome === 'loss').length, events }] };
}

test('admin confirms the player, original round, and quantity before granting extra results from Recent results', async () => {
    const page = renderScore();
    await page.verify(admin);
    selectRound('solid');
    await scan(firstId);
    expect(screen.queryByRole('button', { name: 'Add extra results' })).toBeNull();
    recordPlayerResult.mockResolvedValue(originalScore);
    requestStaffFieldTool.mockImplementation(async (_firebase, _actor, endpoint) => endpoint === overrideEndpoint
        ? { ok: true, confirmed: true, day: sourceDay, eventIds: [webcrypto.randomUUID(), webcrypto.randomUUID()], wins: 7, losses: 4 } : {});
    await record('win');

    await chooseExtra(21, 'loss');
    expect(screen.getByRole('button', { name: 'Add losses' })).toBeDisabled();
    expect(overrideRequests()).toHaveLength(0);
    fireEvent.change(screen.getByRole('spinbutton', { name: 'Number to add' }), { target: { value: '2' } });
    fireEvent.click(screen.getByRole('button', { name: 'Add losses' }));
    const panel = screen.getByRole('region', { name: 'Admin score override' });
    expect(panel).toHaveTextContent('River Lane');
    expect(panel).toHaveTextContent('Countdown');
    expect(panel).toHaveTextContent('Solid');
    expect(overrideRequests()).toHaveLength(0);
    fireEvent.click(within(panel).getByRole('button', { name: 'Cancel' }));
    expect(overrideRequests()).toHaveLength(0);
    await chooseExtra(2, 'loss');
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Confirm 2 extra losses' })));
    expect(overrideRequests()).toEqual([{ action: 'override', playerId: firstId, result: 'loss', quantity: 2,
        operationId: expect.any(String), operationAt: expect.any(Number), sourceDay, sourceEventId: sourceId }]);
    expect(screen.getByText('Added 2 extra losses for River Lane. Career totals: 7 wins and 4 losses.')).toBeVisible();
    expect(recordPlayerResult).toHaveBeenCalledTimes(1);
    expect(awardRoundPatch).not.toHaveBeenCalled();
    await scan(firstId);
    expect(recordButton('win')).toBeDisabled();
    expect(recordButton('loss')).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Add extra results' })).toBeEnabled();
});

test('uncertain override retains its original UUID, quantity, and source after a reload and never opens regular scoring', async () => {
    let page = renderScore();
    await page.verify(admin);
    selectRound();
    await scan(firstId);
    recordPlayerResult.mockResolvedValue(originalScore);
    let saved = false;
    requestStaffFieldTool.mockImplementation(async (_firebase, _actor, endpoint, { body }) => {
        if (endpoint !== overrideEndpoint) return {};
        if (body.action === 'status') return { ok: true, confirmed: false, retryable: true };
        if (!saved) throw new Error('No response from service');
        return { ok: true, confirmed: true, eventIds: [extraWinId], day: sourceDay };
    });
    await record('win');
    await chooseExtra(1, 'win');
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Confirm 1 extra win' })));
    const first = overrideRequests()[0];
    expect(overrideRequests()[1]).toEqual({ ...first, action: 'status' });
    expect(screen.getByText(/extra results are pending/i)).toBeVisible();
    page.unmount();
    page = renderScore();
    await page.verify(admin);
    await scan(firstId);
    expect(recordButton('win')).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Add extra results' })).toBeDisabled();
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Check saved status' })));
    saved = true;
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Retry same submission' })));
    expect(overrideRequests().slice(2)).toEqual([{ ...first, action: 'status' }, first]);
    expect(screen.getByText('Added 1 extra win for River Lane.')).toBeVisible();
    expect(recordPlayerResult).toHaveBeenCalledTimes(1);
});

test('history on another desk can add a score to the original field day and excludes extra credit as a source', async () => {
    const page = renderScore();
    await page.verify(admin);
    await scan(firstId);
    const original = { id: sourceId, at: Date.UTC(2026, 10, 19, 0), mode: 'Bottle Domination', outcome: 'win', side: 'camo' };
    loadPlayerScoreHistory.mockResolvedValue(officialHistory([original, { ...original, id: extraWinId, sourceEventId: sourceId }]));
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Review results' })));
    expect(screen.getAllByRole('button', { name: 'Add extra results' })).toHaveLength(1);
    await chooseExtra(3, 'win');
    expect(screen.getByRole('region', { name: 'Admin score override' })).toHaveTextContent('Bottle Domination');
    requestStaffFieldTool.mockRejectedValueOnce(Object.assign(new Error('Original score has been removed.'), {data: {retryable: false}}));
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Confirm 3 extra wins' })));
    expect(overrideRequests()[0]).toMatchObject({ playerId: firstId, sourceDay, sourceEventId: sourceId, quantity: 3 });
    expect(screen.getByText('Original score has been removed.')).toBeVisible();
    expect(screen.queryByRole('button', { name: 'Retry same submission' })).toBeNull();
});

test('removing an original leaves regular scoring locked until every extra is removed', async () => {
    const page = renderScore();
    await page.verify(admin);
    selectRound();
    await scan(firstId);
    recordPlayerResult.mockResolvedValue(originalScore);
    await record('win');
    const original = { id: sourceId, at: Date.now(), mode: 'Countdown', side: 'camo', outcome: 'win' };
    const extra = { ...original, id: extraWinId, sourceEventId: sourceId, outcome: 'loss' };
    // A second desk awarded this extra; it was never in this desk's recent list.
    loadPlayerScoreHistory.mockResolvedValue(officialHistory([original, extra]));
    async function remove(outcome, id) {
        await scan(firstId);
        await act(async () => fireEvent.click(screen.getAllByRole('button', { name: 'Review results' })[0]));
        fireEvent.click(screen.getByRole('button', { name: 'Remove this ' + outcome }));
        voidPlayerResult.mockResolvedValueOnce({ eventId: id, day: sourceDay });
        await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Remove ' + outcome })));
    }
    await remove('win', sourceId);
    await scan(firstId);
    expect(recordButton('win')).toBeDisabled();
    expect(screen.getByText('Extra results remain on this game.')).toBeVisible();
    loadPlayerScoreHistory.mockResolvedValue(officialHistory([extra]));
    await remove('loss', extraWinId);
    await scan(firstId);
    expect(recordButton('win')).toBeEnabled();
});

test('the website rejects a false-valued official admin role', async () => {
    const page = renderScore();
    await page.verify({uid:'non-admin-staff', roles:{ADMIN:'false'}});
    expect(screen.getByRole('heading', { name: 'Sign in' })).toBeVisible();
    expect(requestStaffFieldTool).not.toHaveBeenCalled();
});

describe('individual results for past scheduled games', () => {
    const endpoint = '/api/staff-scheduled-scores';
    const date = '2026-11-18';
    const day = '2026-10-18';
    const game = {
        gameId: 'f4d07ab5-9f9a-4008-8d7e-b4f12c3a8522', roundNumber: 1, title: 'Evening game', mode: 'Countdown',
        startedAt: '2026-11-19T00:00:00.000Z', endsAt: '2026-11-19T00:25:00.000Z',
    };
    const later = { ...game, gameId: 'cb52bed9-ffbb-4009-b927-aab44f8b3398',
        startedAt: '2026-11-19T01:00:00.000Z', endsAt: '2026-11-19T01:25:00.000Z' };
    const requests = () => requestStaffFieldTool.mock.calls
        .filter(call => call[2] === endpoint && call[3].body.action !== 'list').map(call => call[3].body);
    const answered = ({ playerId, result }) => ({ ok: true, playerId, result, duplicate: false, day,
        eventId: playerId === firstId ? sourceId : extraWinId });
    const picker = () => screen.getByRole('combobox', { name: 'Scheduled game and time' });
    const click = name => act(async () => fireEvent.click(screen.getByRole('button', { name })));
    const choose = async selectedGame => {
        await act(async () => fireEvent.change(picker(), { target: { value: selectedGame.gameId + ':' + selectedGame.roundNumber } }));
    };
    async function open(history = answered) {
        requestStaffFieldTool.mockImplementation(async (_firebase, _actor, url, { body }) => {
            if (url !== endpoint) return { ok: true };
            if (body.action === 'list') return { date: body.date, games: body.date === date ? [game, later] : [] };
            return history(body);
        });
        const page = renderScore();
        await page.verify(admin);
        selectRound('solid');
        expect(requestStaffFieldTool).not.toHaveBeenCalled();
        await click('Past scheduled game');
        await act(async () => fireEvent.change(screen.getByLabelText('Game date (Pacific)'), { target: { value: date } }));
        return page;
    }
    let confirm;
    beforeEach(() => { confirm = jest.spyOn(window, 'confirm').mockReturnValue(true); });
    afterEach(() => confirm.mockRestore());

    test('requires a precise time, team and confirmation, then scores only the chosen player on the original field day', async () => {
        const page = await open();
        await scan(firstId);
        expect(picker()).toHaveValue('');
        expect(picker()).toHaveTextContent(/4:00/);
        expect(picker()).toHaveTextContent(/5:00/);
        expect(modeField()).toBeDisabled();
        expect(teamField()).toBeDisabled();
        expect(recordButton('win')).toBeDisabled();
        await choose(game);
        expect(modeField()).toHaveValue('Countdown');
        expect(teamField()).toHaveValue('');
        expect(recordButton('loss')).toBeDisabled();
        fireEvent.change(teamField(), { target: { value: 'camo' } });
        expect(screen.getByRole('region', { name: 'Selected player' })).toHaveTextContent(/Evening game/);
        confirm.mockReturnValueOnce(false);
        await record('win');
        expect(confirm.mock.calls[0][0]).toMatch(/win.+River Lane.+Camo/);
        expect(confirm.mock.calls[0][0]).toContain('4:00');
        expect(requests()).toEqual([]);
        const before = Date.now();
        await record('win');
        expect(requests()).toEqual([{
            action: 'record', gameId: game.gameId, roundNumber: 1, side: 'camo', startedAt: game.startedAt,
            playerId: firstId, result: 'win', mode: game.mode, operationAt: expect.any(Number), operationId: expect.stringMatching(/^[\da-f-]{36}$/i),
        }]);
        expect(requests()[0].operationAt).toBeGreaterThanOrEqual(before);
        expect(requestStaffFieldTool).not.toHaveBeenCalledWith(page.firebase, admin.uid, '/api/staff-round-result-receipts',
            expect.objectContaining({ body: expect.objectContaining({ action: 'sync' }) }));
        expect(screen.getByText(/Win saved for River Lane/)).toHaveTextContent(/Nov 18, 2026.+4:00/);
        expect(screen.getByText('Win recorded for River Lane.').closest('.score-entry-recent')).toHaveTextContent('4:00');
        await click('Add extra results');
        expect(screen.getByRole('region', { name: 'Admin score override' })).toHaveTextContent(/Nov 18.+4:00/);
        await scan(secondId);
        fireEvent.change(teamField(), { target: { value: 'solid' } });
        await record('loss');
        expect(requests()[1]).toMatchObject({ gameId: game.gameId, playerId: secondId, result: 'loss', side: 'solid' });
        await click('Clear entries');
        await scan(firstId);
        expect(recordButton('loss')).toBeEnabled();
        fireEvent.change(teamField(), { target: { value: 'camo' } });
        expect(recordButton('loss')).toBeDisabled();
        await choose(later);
        expect(teamField()).toHaveValue('');
        fireEvent.change(teamField(), { target: { value: 'solid' } });
        expect(recordButton('loss')).toBeEnabled();
        await choose(game);
        fireEvent.change(teamField(), { target: { value: 'camo' } });
        expect(recordButton('loss')).toBeDisabled();
        expect(recordPlayerResult).not.toHaveBeenCalled();
        expect(voidPlayerResult).not.toHaveBeenCalled();
        await click('Score now');
        expect(modeField()).toBeEnabled();
        expect(teamField()).toHaveValue('solid');
        expect(screen.queryByRole('region', { name: 'Selected player' })).toBeNull();
        await scan(firstId);
        await record('loss');
        expect(recordPlayerResult).toHaveBeenCalledTimes(1);
        expect(requests()).toHaveLength(2);
    });

    const correction = { fromSide: 'camo', previous: 'win', version: 'ac'.repeat(32) };
    function challenge(details = correction) {
        throw Object.assign(new Error('Check the saved team.'), { status: 409,
            data: { code: 'team_correction_required', correction: details, retryable: false } });
    }

    test('an opposite-team correction replaces the cached win only after explicit confirmation', async () => {
        await open(body => {
            if (body.side === 'camo') return answered(body);
            if (!body.correction) challenge();
            return { ...answered(body), corrected: true };
        });
        await choose(game);
        fireEvent.change(teamField(), { target: { value: 'camo' } });
        await scan(firstId);
        await record('win');
        await scan(firstId);
        expect(recordButton('loss')).toBeDisabled();
        fireEvent.change(teamField(), { target: { value: 'solid' } });
        expect(recordButton('loss')).toBeEnabled();
        confirm.mockClear();
        confirm.mockReturnValueOnce(true).mockReturnValueOnce(false);
        await record('loss');
        expect(confirm).toHaveBeenCalledTimes(2);
        const message = confirm.mock.calls[1][0];
        expect(message).toMatch(/River Lane.+this round only/);
        expect(message).toMatch(/4:00.+Evening game/);
        expect(message).toMatch(/Saved.+Camo.+win/);
        expect(message).toMatch(/Actual.+Solid.+loss/);
        expect(message).toContain('No extra game');
        expect(requests()).toHaveLength(2);
        expect(screen.queryByText('Pending confirmations')).toBeNull();
        expect(screen.getByText(/correction canceled/)).toBeVisible();
        expect(recordButton('loss')).toBeEnabled();
        await record('loss');
        const [, canceled, requested, approved] = requests();
        expect(requested.operationId).not.toEqual(canceled.operationId);
        expect(approved).toEqual({ ...requested, correction });
        expect(approved).toMatchObject({ action: 'record', playerId: firstId, side: 'solid', result: 'loss' });
        expect(screen.getByText(/Team corrected for River Lane/)).toHaveTextContent(/Solid.+Loss.+Evening game/);
        expect(screen.queryByText('Win recorded for River Lane.')).toBeNull();
        expect(screen.getByText('Loss corrected for River Lane.')).toBeVisible();
        await scan(firstId);
        expect(recordButton('win')).toBeDisabled();
        expect(recordButton('loss')).toBeDisabled();
        expect(voidPlayerResult).not.toHaveBeenCalled();
        expect(recordPlayerResult).not.toHaveBeenCalled();
    });

    test('a confirmed team change keeps its original approval across a timeout, reload, status check and retry', async () => {
        let restored = false;
        const page = await open(body => {
            if (body.action === 'status') return { ok: true, confirmed: false, retryable: true };
            if (!body.correction) challenge();
            if (!restored) throw new Error('Timeout');
            return { ...answered(body), corrected: true };
        });
        await choose(game);
        fireEvent.change(teamField(), { target: { value: 'solid' } });
        await scan(firstId);
        await record('loss');
        const original = requests()[0];
        const approved = { ...original, correction };
        const status = { ...approved, action: 'status' };
        expect(requests()).toEqual([original, approved, status]);
        expect(recordButton('loss')).toBeDisabled();
        page.unmount();
        await renderScore().verify(admin);
        restored = true;
        await click('Check saved status');
        await click('Retry same submission');
        expect(requests().slice(3)).toEqual([status, approved]);
        expect(confirm).toHaveBeenCalledTimes(2);
        expect(screen.getByText('Loss corrected for River Lane.')).toBeVisible();
        expect(screen.queryByText('Pending confirmations')).toBeNull();
    });

    test.each([['missing', 'no result'], ['voided', 'result removed']])('a %s result can be corrected without granting patches', async (previous, expected) => {
        await open(body => {
            if (!body.correction) challenge({ ...correction, fromSide: 'solid', previous });
            return { ...answered(body), corrected: true };
        });
        await choose(game);
        fireEvent.change(teamField(), { target: { value: 'camo' } });
        await scan(firstId);
        fireEvent.click(screen.getByRole('button', { name: 'Countdown', pressed: false }));
        await unlockRoundPatches();
        await record('win');
        expect(confirm.mock.calls.at(-1)[0]).toContain(expected);
        expect(screen.getByText('Win corrected for River Lane.')).toBeVisible();
        expect(awardRoundPatch).not.toHaveBeenCalled();
    });

    test('a stale confirmation cannot trigger another correction automatically', async () => {
        await open(() => challenge());
        await choose(game);
        fireEvent.change(teamField(), { target: { value: 'solid' } });
        await scan(firstId);
        await record('loss');
        expect(requests()).toHaveLength(2);
        expect(confirm).toHaveBeenCalledTimes(2);
        expect(screen.getByText('Check the saved team.')).toBeVisible();
        expect(screen.queryByText('Pending confirmations')).toBeNull();
    });

    test('a retry after a reload preserves the exact game and original operation, while status checks cannot write', async () => {
        let restored = false;
        const page = await open(body => {
            if (body.action === 'status') return { ok: true, confirmed: false, retryable: true };
            if (!restored) throw new Error('Service unavailable.');
            return answered(body);
        });
        await choose(game);
        fireEvent.change(teamField(), { target: { value: 'solid' } });
        await scan(firstId);
        await record('loss');
        const original = requests()[0];
        expect(requests()[1]).toEqual({ ...original, action: 'status' });
        expect(screen.getByText('Pending confirmations').closest('.card')).toHaveTextContent(/Evening game/);
        expect(recordButton('win')).toBeDisabled();
        page.unmount();
        await renderScore().verify(admin);
        expect(modeField()).toBeEnabled();
        await click('Check saved status');
        restored = true;
        await click('Retry same submission');
        expect(requests().slice(2)).toEqual([{ ...original, action: 'status' }, original]);
        expect(screen.getByText('Loss recorded for River Lane.')).toBeVisible();
        expect(recordPlayerResult).not.toHaveBeenCalled();
        expect(checkScoreOperation).not.toHaveBeenCalled();
    });

    test.each([true, false])('patches follow an original confirmed entry and skip team duplicates (duplicate %s)', async duplicate => {
        await open(body => {
            if (body.action === 'record' && !duplicate) throw new Error('Timed out.');
            return { ...answered(body), duplicate, ...(body.action === 'status' && { confirmed: true }) };
        });
        await choose(game);
        fireEvent.change(teamField(), { target: { value: 'camo' } });
        await scan(firstId);
        fireEvent.click(screen.getByRole('button', { name: 'Countdown', pressed: false }));
        await unlockRoundPatches();
        await record('win');
        expect(awardRoundPatch).toHaveBeenCalledTimes(duplicate ? 0 : 1);
        if (duplicate) expect(screen.getByText('Win already recorded for River Lane.')).toBeVisible();
        else expect(awardRoundPatch).toHaveBeenCalledWith(expect.anything(), {
            playerId: firstId, day, eventId: sourceId, badgeId: 'countdown',
        }, 'staff-test-token', expect.any(AbortSignal));
        await scan(firstId);
        expect(recordButton('loss')).toBeDisabled();
    });

    test('a stale or conflicting schedule never falls back to a current score', async () => {
        await open(() => { throw Object.assign(new Error('Game was changed.'), { data: { retryable: false } }); });
        await choose(later);
        fireEvent.change(teamField(), { target: { value: 'solid' } });
        await scan(firstId);
        await record('loss');
        expect(screen.getByText('Game was changed.')).toBeVisible();
        expect(screen.queryByText('Pending confirmations')).toBeNull();
        expect(recordPlayerResult).not.toHaveBeenCalled();
        expect(requests()).toHaveLength(1);
        expect(requests()[0].gameId).toBe(later.gameId);
    });
});
