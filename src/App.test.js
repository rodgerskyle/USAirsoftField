import React from 'react';
import { webcrypto } from 'crypto';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { onValue } from 'firebase/database';
import { HelmetProvider } from 'react-helmet-async';
import { FirebaseContext } from './components/Firebase';
import App from './App';

jest.mock('./components/Firebase', () => {
  const context = jest.requireActual('./components/Firebase/context');
  return { FirebaseContext: context.default, withFirebase: context.withFirebase };
});
jest.mock('firebase/database', () => ({ onValue: jest.fn() }));
jest.mock('./components/constants/playerDisplayNames', () => ({ getAllPlayerDisplayNames: async () => ({}) }));

// App also imports PDF generation, the party calendar, and the on-device camera.
// They do not participate in routing or the staff authorization check.
jest.mock('@react-pdf/renderer', () => ({}));
jest.mock('jspdf', () => jest.fn());
jest.mock('./components/Pages/Birthday', () => () => null);
jest.mock('./components/Pages/StaffCardScanner', () => ({ StaffCardScanner: () => null }));

test('keeps the staff directory closed until Firebase verifies the account on this device', () => {
  const staff = { uid: 'previous-staff', roles: { ADMIN: true } };
  localStorage.setItem('authUser', JSON.stringify(staff));
  window.history.replaceState(null, '', '/admin');
  const firebase = { auth: { currentUser: null }, onAuthUserListener: () => () => {}, users: () => 'players' };
  const readsBefore = onValue.mock.calls.length;
  try {
    render(<FirebaseContext.Provider value={firebase}><HelmetProvider><App /></HelmetProvider></FirebaseContext.Provider>);
    expect(screen.queryByRole('heading', { name: 'Staff operations' })).not.toBeInTheDocument();
    expect(onValue.mock.calls.length).toBe(readsBefore);
  } finally {
    window.history.replaceState(null, '', '/');
    localStorage.removeItem('authUser');
  }
});

test.each([
  ['/admin/scores', ''],
  ['/admin/enterwins', '?result=win'],
  ['/admin/enterlosses', '?result=loss'],
])('opens the authorized score desk from %s', async (path, search) => {
  const originalCrypto = Object.getOwnPropertyDescriptor(window, 'crypto');
  Object.defineProperty(window, 'crypto', { configurable: true, value: webcrypto });
  const staff = { uid: 'test-staff', roles: { ADMIN: true } };
  onValue.mockImplementation(() => () => {});
  const firebase = {
    auth: { currentUser: staff },
    users: () => 'players',
    onAuthUserListener: notify => {
      notify(staff);
      return () => {};
    },
  };
  window.history.replaceState(null, '', path);
  try {
    render(<FirebaseContext.Provider value={firebase}><HelmetProvider><App /></HelmetProvider></FirebaseContext.Provider>);
    expect(await screen.findByRole('heading', { name: 'Wins and losses' })).toBeInTheDocument();
    expect(window.location.pathname).toBe('/admin/scores');
    expect(window.location.search).toBe(search);
    expect(onValue).toHaveBeenCalledWith('players', expect.any(Function), expect.any(Function));
  } finally {
    if (originalCrypto) Object.defineProperty(window, 'crypto', originalCrypto);
    else delete window.crypto;
    window.history.replaceState(null, '', '/');
    window.localStorage.removeItem('authUser');
  }
});

test.each([
  ['/privacy', 'Privacy Policy', 'How your number is shared'],
  ['/terms', 'Terms & Conditions', 'SMS Terms'],
])('opens the public campaign page at %s without signing in', async (path, title, section) => {
  window.history.replaceState(null, '', path);
  const firebase = {
    auth: { currentUser: null },
    onAuthUserListener: () => () => {},
    emailOptMenu: () => jest.fn(),
  };
  try {
    render(<FirebaseContext.Provider value={firebase}><HelmetProvider><App /></HelmetProvider></FirebaseContext.Provider>);
    expect(await screen.findByRole('heading', { level: 1, name: title })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: section })).toBeInTheDocument();
    const campaignLink = path === '/privacy' ? 'Party text privacy' : title;
    expect(screen.getByRole('link', { name: campaignLink })).toHaveAttribute('href', path);
    expect(screen.getByRole('link', { name: 'Player privacy policy' }))
      .toHaveAttribute('href', 'https://app.usairsoftfield.com/privacy');
    expect(screen.getByRole('link', { name: 'Delete an account' }))
      .toHaveAttribute('href', 'https://app.usairsoftfield.com/#support/delete');
  } finally {
    window.history.replaceState(null, '', '/');
  }
});

test('Missions is in both play menus and invites guests to sign in before opening any private results', async () => {
  window.history.replaceState(null, '', '/missions');
  const firebase = {
    auth: { currentUser: null, onAuthStateChanged: notify => { notify(null); return () => {}; } },
    onAuthUserListener: () => () => {},
    emailOptMenu: () => jest.fn(),
  };
  try {
    render(<FirebaseContext.Provider value={firebase}><HelmetProvider><App /></HelmetProvider></FirebaseContext.Provider>);
    expect(await screen.findByRole('heading', { level: 1, name: 'My missions' })).toBeVisible();
    expect(screen.getByRole('link', { name: 'Sign in to view missions' })).toHaveAttribute('href', '/login?from=missions');
    expect(screen.queryByRole('region', { name: 'Player missions' })).toBeNull();
    const desktop = within(screen.getByRole('navigation', { name: 'Main navigation' }));
    fireEvent.click(desktop.getByRole('button', { name: 'Play the field' }));
    expect(desktop.getByRole('link', { name: 'My missions' })).toHaveAttribute('href', '/missions');
    fireEvent.click(screen.getByRole('button', { name: 'Menu' }));
    const mobile = within(screen.getByRole('navigation', { name: 'Mobile navigation' }));
    expect(mobile.getByRole('link', { name: 'My missions' })).toHaveAttribute('href', '/missions');
  } finally {
    window.history.replaceState(null, '', '/');
  }
});

test.each(['/tech-work', '/tech-work/ipad'])('a customer can open the tech intake at %s without signing in', async path => {
  window.history.replaceState(null, '', path);
  const firebase = { auth: { currentUser: null }, onAuthUserListener: () => () => {}, emailOptMenu: () => jest.fn() };
  try {
    render(<FirebaseContext.Provider value={firebase}><HelmetProvider><App /></HelmetProvider></FirebaseContext.Provider>);
    expect(await screen.findByRole('form', { name: 'Tech work request' })).toBeVisible();
    const navigation = screen.queryByRole('navigation', { name: 'Main navigation' });
    if (path === '/tech-work') {
      fireEvent.click(within(navigation).getByRole('button', { name: 'Plan your visit' }));
      expect(within(navigation).getByRole('link', { name: 'Tech work & repairs' })).toHaveAttribute('href', '/tech-work');
    } else {
      expect(navigation).not.toBeInTheDocument();
      expect(screen.queryByRole('navigation', { name: 'Desk shortcuts' })).not.toBeInTheDocument();
    }
  } finally {
    window.history.replaceState(null, '', '/');
  }
});

test('the authenticated Tech Work route opens the admin tools and loads the work orders', async () => {
  const staff = { uid: 'test-tech-admin', roles: { ADMIN: true }, getIdToken: async () => 'test-token' };
  const firebase = { auth: { currentUser: staff }, onAuthUserListener: notify => { notify(staff); return () => {}; } };
  const originalFetch = global.fetch;
  global.fetch = jest.fn(async () => ({ ok: true, json: async () => ({ orders: [], nextCursor: null }) }));
  window.history.replaceState(null, '', '/admin/tech-work');
  try {
    render(<FirebaseContext.Provider value={firebase}><HelmetProvider><App /></HelmetProvider></FirebaseContext.Provider>);
    expect(await screen.findByRole('heading', { name: 'Tech work' })).toBeVisible();
    expect(await screen.findByRole('heading', { name: 'Work orders' })).toBeVisible();
    expect(global.fetch).toHaveBeenCalledWith('https://app.usairsoftfield.com/api/tech-work', expect.objectContaining({
      headers: expect.objectContaining({ Authorization: 'Bearer test-token' }),
    }));
  } finally {
    global.fetch = originalFetch;
    window.history.replaceState(null, '', '/');
    localStorage.removeItem('authUser');
  }
});
