import React from 'react';
import { encode } from 'firebase-encode';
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
    expect(screen.getByRole('link', { name: title })).toHaveAttribute('href', path);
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

describe('Newsletter links', () => {
  function openLink(path, menu) {
    window.history.replaceState(null, '', path);
    const firebase = { auth: { currentUser: null }, onAuthUserListener: () => () => {}, emailOptMenu: () => menu };
    render(<FirebaseContext.Provider value={firebase}><HelmetProvider><App /></HelmetProvider></FirebaseContext.Provider>);
  }

  afterEach(() => window.history.replaceState(null, '', '/'));

  test('a newsletter link opens a working public form without enrolling or unsubscribing on page load', async () => {
    let finish;
    const menu = jest.fn(() => new Promise(resolve => { finish = resolve; }));
    openLink('/emailoptout/Example-Token_9?source=newsletter', menu);
    expect(screen.getByRole('heading', { name: 'Unsubscribe' })).toBeVisible();
    expect(screen.queryByRole('button', { name: 'Subscribe' })).toBeNull();
    const form = screen.getByRole('form', { name: 'Unsubscribe from field emails' });
    const button = within(form).getByRole('button', { name: 'Unsubscribe' });
    expect(button).toBeDisabled();
    const address = within(form).getByLabelText(/address that received/);
    fireEvent.change(address, { target: { value: 'invalid' } });
    fireEvent.submit(form);
    expect(menu).not.toHaveBeenCalled();
    fireEvent.change(address, { target: { value: 'Player+News@Example.test' } });
    fireEvent.click(button);
    expect(button).toBeDisabled();
    fireEvent.submit(form);
    expect(menu).toHaveBeenCalledTimes(1);
    expect(menu).toHaveBeenCalledWith({
      secret: 'Example-Token_9', email: encode('player+news@example.test'), choice: 'out',
    });
    finish({ data: { status: 'Address removed' } });
    expect(await within(form).findByRole('status')).toHaveTextContent('Address removed');
  });

  test.each([null, { status: '' }, { success: false, status: 'Unexpected reply' }])(
    'does not claim a successful unsubscribe for an unconfirmed response %j', async data => {
      const menu = jest.fn().mockResolvedValue({ data });
      openLink('/emailoptout/example-link', menu);
      const form = screen.getByRole('form', { name: 'Unsubscribe from field emails' });
      fireEvent.change(within(form).getByLabelText(/address that received/), { target: { value: 'guest@example.test' } });
      fireEvent.submit(form);
      expect(await within(form).findByRole('alert')).toHaveTextContent(/couldn’t confirm/);
      expect(within(form).queryByRole('status')).toBeNull();
    },
  );

  test('a rejected request keeps the form available for a manual retry', async () => {
    const menu = jest.fn().mockRejectedValueOnce(new Error('internal error')).mockResolvedValueOnce({ data: { status: 'Removed' } });
    openLink('/EmailOptOut/example-link/', menu);
    const form = screen.getByRole('form', { name: 'Unsubscribe from field emails' });
    fireEvent.change(within(form).getByLabelText(/address that received/), { target: { value: 'guest@example.test' } });
    fireEvent.submit(form);
    expect(await within(form).findByRole('alert')).toHaveTextContent(/couldn’t confirm/);
    expect(screen.queryByText(/internal error/)).toBeNull();
    expect(menu).toHaveBeenCalledTimes(1);
    fireEvent.submit(form);
    expect(await within(form).findByRole('status')).toHaveTextContent('Removed');
    expect(within(form).queryByRole('alert')).toBeNull();
  });

  test('an incomplete link shows help without calling Firebase', () => {
    const menu = jest.fn();
    openLink('/emailoptout/', menu);
    expect(screen.getByText(/link is incomplete/)).toBeVisible();
    expect(screen.queryByRole('button', { name: 'Unsubscribe' })).toBeNull();
    expect(menu).not.toHaveBeenCalled();
  });

  test('the public footer on other pages still supports a deliberate opt-in', async () => {
    const menu = jest.fn().mockResolvedValue({ data: { status: 'Subscription received' } });
    openLink('/terms', menu);
    fireEvent.change(screen.getByLabelText('Subscribe to our mailing list'), { target: { value: 'Player@Example.test' } });
    expect(menu).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Subscribe' }));
    expect(await screen.findByText('Subscription received')).toBeVisible();
    expect(menu).toHaveBeenCalledWith({ secret: null, email: encode('player@example.test'), choice: 'in' });
  });
});
