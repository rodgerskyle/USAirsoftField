import React from 'react';
import { act, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { HelmetProvider } from 'react-helmet-async';
import PlayerHub from './PlayerHub';

jest.mock('./PlayerHubAccount', () => () => <section aria-label="Current player account">Current player</section>);

const originalFetch = global.fetch;
beforeEach(() => {
  global.fetch = jest.fn().mockResolvedValue({ ok: true, json: async () => ({ url: '' }) });
});
afterEach(() => { global.fetch = originalFetch; });

function openHub() {
  return render(<HelmetProvider><MemoryRouter future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
    <PlayerHub />
  </MemoryRouter></HelmetProvider>);
}

test('headlines the branded app install link and QR before a signed-in player card', () => {
  openHub();
  const install = screen.getByRole('region', { name: 'Install the USAW Field Companion' });
  const account = screen.getByRole('region', { name: 'Current player account' });
  expect(install.compareDocumentPosition(account) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  expect(screen.getByRole('link', { name: 'Install the app' })).toHaveAttribute('href', 'https://app.usairsoftfield.com/#install');
  expect(screen.getByRole('link', { name: 'Open the USAW app installation page' })).toHaveAttribute('href', 'https://app.usairsoftfield.com/#install');
  expect(screen.getByAltText('Scan to install the USAW Field Companion on your phone')).toHaveAttribute('src', '/assets/usaw-companion-install-qr.png');
  expect(screen.getByText(/iPhone · Add to Home Screen/)).toBeInTheDocument();
  expect(screen.getByRole('link', { name: /Compare players/ })).toHaveAttribute('href', '/player-comparison');
  expect(screen.getByRole('link', { name: /Group check-in/ })).toHaveAttribute('href', '/group-check-in');
  expect(screen.getByRole('link', { name: 'USAW Skirmesh results' })).toHaveAttribute('href', 'https://play.skirmesh.net/public/past-games?field=530');
  expect(screen.getByRole('link', { name: 'Skirmesh player sign-in' })).toHaveAttribute('href', 'https://play.skirmesh.net/');
});

const game = 'https://play.skirmesh.net/public/past-games?gameID=42&field=530&gameMode=2';

test('opens the configured USAW game without sending member credentials', async () => {
  global.fetch.mockResolvedValue({ ok: true, json: async () => ({ url: game }) });
  openHub();
  expect(await screen.findByRole('link', { name: 'Featured USAW game' })).toHaveAttribute('href', game);
  expect(global.fetch).toHaveBeenCalledWith('https://app.usairsoftfield.com/api/skirmesh/scoreboard',
    expect.objectContaining({ credentials: 'omit', redirect: 'error', cache: 'no-store' }));
});

test.each([
  '', game.replace('field=530', 'field=73'), game + '&gameID=84', game + '#stats',
  game.replace('play.skirmesh.net', 'play.skirmesh.net.invalid'), game.replace('gameID=42', 'gameID=x'),
])('keeps the field archive available with no usable featured link (%s)', async url => {
  global.fetch.mockResolvedValue({ ok: true, json: async () => ({ url }) });
  await act(async () => { openHub(); });
  expect(screen.queryByRole('link', { name: 'Featured USAW game' })).not.toBeInTheDocument();
  expect(screen.getByRole('link', { name: 'USAW Skirmesh results' })).toBeVisible();
});

test('keeps the field links available offline', async () => {
  global.fetch.mockRejectedValue(new Error('offline'));
  await act(async () => { openHub(); });
  expect(screen.queryByRole('link', { name: 'Featured USAW game' })).not.toBeInTheDocument();
  expect(screen.getByRole('link', { name: 'Skirmesh player sign-in' })).toBeVisible();
});
