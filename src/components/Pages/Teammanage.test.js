import React from 'react';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { HelmetProvider } from 'react-helmet-async';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { onValue, update } from 'firebase/database';
import { AuthUserContext } from '../session';
import { FirebaseContext } from '../Firebase';
import { publicProfile } from '../utils/publicStandings';
import TeamManage from './Teammanage';

jest.mock('../Firebase', () => {
    const context = jest.requireActual('../Firebase/context');
    return { FirebaseContext: context.default, withFirebase: context.withFirebase };
});
jest.mock('firebase/database', () => ({
    child: (ref, key) => ref + '/' + key, onValue: jest.fn(), update: jest.fn(),
}));
jest.mock('firebase/storage', () => ({ getDownloadURL: () => Promise.reject(new Error('No logo')) }));
jest.mock('../utils/publicStandings', () => ({ publicProfile: jest.fn() }));

const user = { uid: 'captain-one', team: 'Rebels', name: 'Private Name', email: 'test@example.test', roles: {} };
const team = { leader: user.uid, members: [['Private member', 'member-one']],
    requests: [['Private applicant', 'applicant-one']], description: 'Private team details' };
const snapshot = value => ({ val: () => value });

function mount(person = user) {
    const subscriptions = [];
    let changeAccount;
    onValue.mockImplementation((path, next, denied) => {
        const stop = jest.fn();
        subscriptions.push({ path, next, denied, stop });
        return stop;
    });
    const auth = { currentUser: person, onAuthStateChanged: next => {
        changeAccount = next;
        next(auth.currentUser);
        return jest.fn();
    } };
    const quit = jest.fn().mockResolvedValue({ data: { message: 'Complete' } });
    const firebase = {
        auth, team: name => 'teams/' + name, teamsPictures: name => name,
        onAuthUserListener: next => { next(person); return jest.fn(); },
        quitTeam: () => quit,
    };
    const view = render(<MemoryRouter initialEntries={['/manageteam']} future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
        <FirebaseContext.Provider value={firebase}>
            <AuthUserContext.Provider value={person}><HelmetProvider><Routes>
                <Route path="/manageteam" element={<TeamManage />} />
                <Route path="/teams" element={<p>Back in directory</p>} />
            </Routes></HelmetProvider></AuthUserContext.Provider>
        </FirebaseContext.Provider>
    </MemoryRouter>);
    const send = (index, value) => act(() => subscriptions[index].next(snapshot(value)));
    const deny = index => act(() => subscriptions[index].denied(new Error('Private database detail')));
    return { ...view, subscriptions, quit, send, deny, change: actor => act(() => {
        auth.currentUser = actor;
        changeAccount(actor);
    }) };
}

beforeEach(() => {
    jest.clearAllMocks();
    update.mockResolvedValue(undefined);
    publicProfile.mockResolvedValue({ name: 'Public alias', publicAlias: 'Public alias' });
});

test('a teammate can leave with only a leader check and never reads the private roster', async () => {
    const { send, subscriptions, quit } = mount();
    send(0, 'someone-else');
    expect(subscriptions.map(row => row.path)).toEqual(['teams/rebels/leader']);
    expect(screen.queryByText('Team Members')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Quit Team' }));
    expect(await screen.findByText('Back in directory')).toBeVisible();
    expect(quit).toHaveBeenCalledWith({ user });
    expect(update).not.toHaveBeenCalled();
    expect(subscriptions[0].stop).toHaveBeenCalled();
});

test.each(['', 'team/other', 'illegal.name'])('invalid or absent team "%s" never opens a database listener', teamName => {
    const { subscriptions } = mount({ ...user, team: teamName });
    expect(subscriptions).toHaveLength(0);
    expect(screen.queryByText('Quit Team')).toBeNull();
});

test('the captain alone can load a team and losing leadership immediately removes private details', () => {
    const { subscriptions, send, unmount } = mount();
    send(0, user.uid);
    expect(subscriptions.map(row => row.path)).toEqual(['teams/rebels/leader', 'teams/rebels']);
    send(1, team);
    expect(screen.getByText('Private member')).toBeVisible();
    expect(screen.getByText('Private applicant')).toBeVisible();
    expect(screen.getByDisplayValue(team.description)).toBeVisible();
    send(0, 'another-captain');
    expect(subscriptions[1].stop).toHaveBeenCalledTimes(1);
    send(1, team);
    expect(screen.queryByText('Private member')).toBeNull();
    expect(screen.queryByText('Private applicant')).toBeNull();
    expect(screen.queryByDisplayValue(team.description)).toBeNull();
    expect(screen.getByRole('button', { name: 'Quit Team' })).toBeVisible();
    unmount();
    expect(subscriptions[0].stop).toHaveBeenCalledTimes(1);
});

test.each(['denied', 'missing', 'other leader', 'invalid roster', 'account change'])(
    '%s hides team state and disables private actions', reason => {
        const { send, deny, change, subscriptions } = mount();
        send(0, user.uid);
        send(1, team);
        if (reason === 'denied') deny(1);
        if (reason === 'missing') send(1, null);
        if (reason === 'other leader') send(1, { ...team, leader: 'other' });
        if (reason === 'invalid roster') send(1, { ...team, members: [null] });
        if (reason === 'account change') change({ uid: 'different-person' });
        send(1, team);
        expect(screen.queryByText('Private member')).toBeNull();
        expect(screen.queryByText('Private applicant')).toBeNull();
        expect(screen.queryByDisplayValue(team.description)).toBeNull();
        expect(screen.queryByRole('button', { name: 'Update' })).toBeNull();
        expect(screen.queryByText(/Private database/)).toBeNull();
        expect(subscriptions[1].stop).toHaveBeenCalled();
        expect(update).not.toHaveBeenCalled();
    }
);

test('a denied leader check fails closed without a broader read', () => {
    const { deny, subscriptions } = mount();
    deny(0);
    expect(screen.getByRole('alert')).toHaveTextContent('could not verify');
    expect(subscriptions.map(row => row.path)).toEqual(['teams/rebels/leader']);
    expect(screen.queryByText('Quit Team')).toBeNull();
});

test('a leadership transfer writes only the public alias and IDs, leaving the original snapshot unchanged', async () => {
    const { send } = mount();
    send(0, user.uid);
    send(1, team);
    fireEvent.change(screen.getByLabelText('Team Members'), { target: { value: 'member-one' } });
    fireEvent.click(screen.getByRole('button', { name: 'Promote to leader' }));
    expect(await screen.findByText('Back in directory')).toBeVisible();
    expect(update).toHaveBeenCalledWith('teams/rebels', { members: [['Public alias', user.uid]], leader: 'member-one' });
    expect(team.members).toEqual([['Private member', 'member-one']]);
});

test('a leadership transfer keeps the registered name out of the roster when no alias was chosen', async () => {
    publicProfile.mockResolvedValueOnce({ name: user.name });
    const { send } = mount();
    send(0, user.uid);
    send(1, team);
    fireEvent.change(screen.getByLabelText('Team Members'), { target: { value: 'member-one' } });
    fireEvent.click(screen.getByRole('button', { name: 'Promote to leader' }));
    expect(await screen.findByText('Back in directory')).toBeVisible();
    expect(update).toHaveBeenCalledTimes(1);
    expect(update).toHaveBeenCalledWith('teams/rebels', { members: [['USAW player', user.uid]], leader: 'member-one' });
});

test('a delayed promotion cannot modify a changed team', async () => {
    const { send } = mount();
    send(0, user.uid);
    send(1, team);
    let resume;
    publicProfile.mockImplementationOnce(() => new Promise(resolve => { resume = resolve; }));
    fireEvent.change(screen.getByLabelText('Team Members'), { target: { value: 'member-one' } });
    fireEvent.click(screen.getByRole('button', { name: 'Promote to leader' }));
    send(0, 'another-captain');
    await act(async () => resume({ name: 'Alias', publicAlias: 'Alias' }));
    expect(update).not.toHaveBeenCalled();
});

test('a denied team edit clears the spinner without exposing the service error', async () => {
    const { send } = mount();
    send(0, user.uid);
    send(1, team);
    update.mockRejectedValueOnce(new Error('Private database detail'));
    fireEvent.change(screen.getByLabelText('Team description'), { target: { value: 'Updated' } });
    fireEvent.click(screen.getByRole('button', { name: 'Update' }));
    await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('could not be confirmed'));
    expect(screen.queryByText(/Private database/)).toBeNull();
    expect(update).toHaveBeenCalledWith('teams/rebels', { description: 'Updated' });
    expect(screen.getByRole('button', { name: 'Update' })).toBeEnabled();
});
