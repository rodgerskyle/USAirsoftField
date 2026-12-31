import { getAuth, signOut } from 'firebase/auth';
import { onValue } from 'firebase/database';
import Firebase from './firebase';

jest.mock('firebase/app', () => ({ initializeApp: jest.fn() }));
jest.mock('firebase/auth', () => ({ getAuth: jest.fn(), signOut: jest.fn() }));
jest.mock('firebase/database', () => ({ getDatabase: jest.fn(), ref: jest.fn(), onValue: jest.fn() }));
jest.mock('firebase/storage', () => ({ getStorage: jest.fn() }));
jest.mock('firebase/functions', () => ({ getFunctions: jest.fn() }));

test('restored and open sessions close on an age restriction without granting context', () => {
  const currentUser = { uid: 'sample-user' };
  const auth = { currentUser, onAuthStateChanged: fn => { fn(currentUser); return jest.fn(); } };
  getAuth.mockReturnValue(auth);
  signOut.mockResolvedValue();
  const next = jest.fn();
  const fallback = jest.fn();
  const stop = new Firebase().onAuthUserListener(next, fallback);
  const receive = onValue.mock.calls[0][1];
  receive({ val: () => ({ dateOfBirth: '01/01/2020' }) });
  expect(signOut).toHaveBeenCalledWith(auth);
  expect(next).not.toHaveBeenCalled();
  receive({ val: () => ({ roles: { ADMIN: true } }) });
  expect(next).toHaveBeenCalledTimes(1);
  receive({ val: () => ({ privacyRestricted: true }) });
  expect(next).toHaveBeenCalledTimes(1);
  expect(fallback).toHaveBeenCalledTimes(2);
  expect(signOut).toHaveBeenCalledTimes(2);
  stop();
});
