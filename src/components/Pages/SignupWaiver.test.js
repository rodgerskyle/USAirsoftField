import React from 'react';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { HelmetProvider } from 'react-helmet-async';
import { MemoryRouter } from 'react-router-dom';
import { createUserWithEmailAndPassword } from 'firebase/auth';
import { onValue, set, update } from 'firebase/database';
import { uploadBytes } from 'firebase/storage';
import { FirebaseContext } from '../Firebase';
import { AuthUserContext } from '../session';
import { requestStaffFieldTool } from '../constants/fieldStaffApi';
import Signup from './Signup';

jest.mock('../Firebase', () => {
    const context = jest.requireActual('../Firebase/context');
    return { FirebaseContext: context.default, withFirebase: context.withFirebase };
});
jest.mock('../constants/fieldStaffApi');
jest.mock('../constants/pincode', () => ({ completePin }) => (
    <button onClick={() => completePin('4825')}>Enter test PIN</button>
));
jest.mock('../utils/submissionId', () => ({ newSubmissionId: () => 'b15a41a0-e982-42cb-a33f-768149ae79cf' }));
jest.mock('firebase/app', () => ({ initializeApp: jest.fn() }));
jest.mock('firebase/auth', () => ({ getAuth: jest.fn(), createUserWithEmailAndPassword: jest.fn(), signOut: () => Promise.resolve() }));
jest.mock('firebase/database', () => ({ onValue: jest.fn(), set: jest.fn(), update: jest.fn(), get: jest.fn() }));
jest.mock('firebase/storage', () => ({ uploadBytes: jest.fn() }));
jest.mock('@react-pdf/renderer', () => ({ pdf: jest.fn() }));
jest.mock('./SignedWaiver', () => () => null);
jest.mock('react-signature-canvas', () => () => null);

beforeEach(() => jest.clearAllMocks());
test.each([false, true])('registration retries the link before any optional subscription (opt-in %s)', async (optIn) => {
    const subscribe = jest.fn().mockResolvedValue({ data: { status: 'Request received' } });
    const authUser = { uid: 'desk', roles: { ADMIN: true } };
    const firebase = { auth: { currentUser: authUser }, uid: () => 'desk', users: () => 'users',
        user: uid => 'users/' + uid, emailOptMenu: () => subscribe,
        onAuthUserListener: callback => { callback(authUser); return () => {}; } };
    onValue.mockImplementation((ref, callback) => { callback({ val: () => authUser }); return () => {}; });
    const row = { ref: 'recent-waiver', signedAt: Date.now() - 5000 };
    requestStaffFieldTool.mockResolvedValueOnce({ matches: [row] }).mockRejectedValueOnce(new Error('Temporary outage'))
        .mockResolvedValueOnce({ check: { status: 'signed', signedAt: row.signedAt } });
    createUserWithEmailAndPassword.mockResolvedValue({ user: { uid: 'new-member' } });
    set.mockResolvedValue();
    update.mockResolvedValue();
    render(<MemoryRouter future={{ v7_startTransition: true, v7_relativeSplatPath: true }}><FirebaseContext.Provider value={firebase}>
        <AuthUserContext.Provider value={authUser}><HelmetProvider><Signup /></HelmetProvider></AuthUserContext.Provider>
    </FirebaseContext.Provider></MemoryRouter>);
    fireEvent.change(screen.getByLabelText('First name'), { target: { value: 'Casey' } });
    fireEvent.change(screen.getByLabelText('Last name'), { target: { value: 'Smith' } });
    fireEvent.change(screen.getByLabelText('Participant date of birth'), { target: { value: '2001-04-02' } });
    fireEvent.click(screen.getByRole('button', { name: 'Find signed waiver' }));
    fireEvent.click(await screen.findByRole('button', { name: /Continue with waiver signed/ }));
    const checkbox = screen.getByRole('checkbox', { name: /news and promotions/ });
    expect(checkbox).not.toBeChecked();
    fireEvent.click(checkbox);
    fireEvent.change(screen.getByPlaceholderText('Email Address'), { target: { value: 'casey@example.org' } });
    expect(checkbox).not.toBeChecked();
    if (optIn) fireEvent.click(checkbox);
    fireEvent.change(screen.getByPlaceholderText('Password'), { target: { value: 'SignupPass123' } });
    fireEvent.change(screen.getByPlaceholderText('Confirm Password'), { target: { value: 'SignupPass123' } });
    fireEvent.click(screen.getByRole('button', { name: 'Sign Up' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Temporary outage');
    expect(update).not.toHaveBeenCalled();
    expect(subscribe).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Sign Up' }));
    expect(await screen.findByText('Successful Member Registration.')).toBeInTheDocument();
    expect(createUserWithEmailAndPassword).toHaveBeenCalledTimes(1);
    expect(requestStaffFieldTool.mock.calls[2][3].body).toEqual({ action: 'link', memberId: 'new-member', dob: '2001-04-02', ...row });
    expect(update).toHaveBeenCalledWith('users/new-member', { renewal: expect.any(String) });
    expect(uploadBytes).not.toHaveBeenCalled();
    expect(set).toHaveBeenCalledTimes(1);
    expect(subscribe).toHaveBeenCalledTimes(optIn ? 1 : 0);
    if (optIn) expect(subscribe.mock.calls[0][0]).toMatchObject({ choice: 'in', secret: null });
    expect(set).toHaveBeenCalledWith('users/new-member', expect.objectContaining({
        username: 'playerb15a41a0e98242cb', usernameLower: 'playerb15a41a0e98242cb',
    }));
    expect(onValue.mock.calls.map(([path]) => path)).toEqual(['users/desk']);
    fireEvent.click(screen.getByRole('button', { name: 'Return' }));
    expect(screen.getByLabelText('First name')).toBeVisible();
});

test('the waiver kiosk unlocks using its own profile and locks again if its PIN changes', () => {
    const actor = { uid: 'kiosk', roles: { WAIVER: 'WAIVER', STATIC: 'STATIC' }, pin: 4825 };
    const firebase = { auth: { currentUser: actor }, uid: () => 'kiosk',
        user: uid => 'users/' + uid,
        onAuthUserListener: callback => { callback(actor); return () => {}; } };
    let notify;
    const stop = jest.fn();
    onValue.mockImplementation((ref, callback) => {
        expect(ref).toBe('users/kiosk');
        notify = callback;
        callback({ val: () => actor });
        return stop;
    });
    const view = render(<MemoryRouter future={{ v7_startTransition: true, v7_relativeSplatPath: true }}><FirebaseContext.Provider value={firebase}>
        <AuthUserContext.Provider value={actor}><HelmetProvider><Signup /></HelmetProvider></AuthUserContext.Provider>
    </FirebaseContext.Provider></MemoryRouter>);
    expect(screen.queryByLabelText('First name')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Enter test PIN' }));
    expect(screen.getByLabelText('First name')).toBeVisible();
    act(() => notify({ val: () => ({ ...actor, pin: 3145 }) }));
    expect(screen.queryByLabelText('First name')).toBeNull();
    firebase.auth.currentUser = null;
    act(() => notify({ val: () => ({ roles: { ADMIN: true } }) }));
    expect(screen.queryByLabelText('First name')).toBeNull();
    view.unmount();
    expect(stop).toHaveBeenCalled();
});


test('a child cannot use a matched waiver or create a new member account', async () => {
    const authUser = { uid: 'desk', roles: { ADMIN: true } };
    const firebase = { auth: { currentUser: authUser }, user: uid => 'users/' + uid, emailOptMenu: jest.fn(),
        onAuthUserListener: callback => { callback(authUser); return () => {}; } };
    onValue.mockImplementation((ref, callback) => { callback({ val: () => authUser }); return () => {}; });
    requestStaffFieldTool.mockResolvedValueOnce({ matches: [{ ref: 'fixture', signedAt: Date.now() - 1000 }] });
    render(<MemoryRouter future={{ v7_startTransition: true, v7_relativeSplatPath: true }}><FirebaseContext.Provider value={firebase}>
        <AuthUserContext.Provider value={authUser}><HelmetProvider><Signup /></HelmetProvider></AuthUserContext.Provider>
    </FirebaseContext.Provider></MemoryRouter>);
    fireEvent.change(screen.getByLabelText('First name'), {target:{value:'Sample'}});
    fireEvent.change(screen.getByLabelText('Last name'), {target:{value:'Player'}});
    fireEvent.change(screen.getByLabelText('Participant date of birth'), {target:{value:'2017-02-01'}});
    fireEvent.click(screen.getByRole('button', {name:'Find signed waiver'}));
    fireEvent.click(await screen.findByRole('button', {name:/Continue with waiver signed/}));
    expect(screen.getByRole('alert')).toHaveTextContent('guest waiver');
    fireEvent.click(screen.getByRole('button', {name:'Sign a new waiver'}));
    expect(screen.getByRole('link', {name:'complete a guest waiver'})).toHaveAttribute('href', '/dashboard/waiverform');
    expect(screen.queryByRole('button', {name:'Sign Up'})).toBeNull();
    expect(createUserWithEmailAndPassword).not.toHaveBeenCalled();
    expect(firebase.emailOptMenu).not.toHaveBeenCalled();
    expect(set).not.toHaveBeenCalled();
});
