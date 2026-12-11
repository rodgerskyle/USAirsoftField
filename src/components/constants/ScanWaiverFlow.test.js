import React from 'react';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { webcrypto } from 'crypto';
import { TextEncoder } from 'util';
import { onValue, runTransaction } from 'firebase/database';
import { uploadBytes } from 'firebase/storage';
import { fieldDate, recentPaperWaivers, waiverNameMatcher } from '../utils/waiverArchive';
import { requestStaffFieldTool } from './fieldStaffApi';
import CameraModule from './CameraModule';

jest.mock('../Firebase', () => ({ withFirebase: Component => Component }));
jest.mock('firebase/database', () => ({ onValue: jest.fn(), runTransaction: jest.fn() }));
jest.mock('firebase/storage', () => ({ uploadBytes: jest.fn() }));
jest.mock('./fieldStaffApi', () => ({ requestStaffFieldTool: jest.fn() }));
jest.mock('react-html5-camera-photo', () => ({
  __esModule: true, default: () => null, FACING_MODES: {}, IMAGE_TYPES: {},
}));
jest.mock('jspdf', () => function PDF() {
  this.addImage = () => {};
  this.output = () => new Blob(['fixture'], { type: 'application/pdf' });
});

const originalProperties = ['crypto', 'TextEncoder'].map(name => [name, Object.getOwnPropertyDescriptor(window, name)]);
beforeAll(() => {
  Object.defineProperty(window, 'crypto', { configurable: true, value: webcrypto });
  Object.defineProperty(window, 'TextEncoder', { configurable: true, value: TextEncoder });
});
afterAll(() => {
  for (const [name, descriptor] of originalProperties) {
    if (descriptor) Object.defineProperty(window, name, descriptor);
    else delete window[name];
  }
});

const firebase = {
  auth: { currentUser: { uid: 'staff-fixture' } },
  calendar: () => 'calendar',
  rentalGroups: () => 'rentals/group',
  rentalGroup: key => 'rentals/group/' + key,
  nonmembersWaivers: name => ({ name, fullPath: 'waivers/non-members/' + name }),
};
const bookingStart = fieldDate().plus({ days: 1 }).set({ hour: 17, minute: 0 });
const booking = {
  title: 'Evergreen birthday', bookingId: 'd'.repeat(64), partyType: 'airsoft', size: 8,
  start: bookingStart.toUTC().toISO(), end: bookingStart.plus({ hours: 2 }).toUTC().toISO(),
  notes: 'Private fixture notes',
};
const rental = { name: 'Sequoia rentals', size: 5, createRequestId: 'fixture-rental' };
const player = 'Taylor Rivera';

beforeEach(() => {
  onValue.mockImplementation((path, callback) => {
    callback({ val: () => path === 'calendar' ? { 7: booking } : { 4: rental } });
    return () => {};
  });
  requestStaffFieldTool.mockImplementation(async (_, uid, path) => {
    const params = new URL(path, 'https://example.test').searchParams;
    const date = params.get('date');
    const page = Number(params.get('page'));
    const name = page === 1 ? 'First party' : 'Redwood group';
    return { groups: [{ id: 'fixture-' + page, name, date, kind: 'party' }], date, page, totalPages: 2 };
  });
  uploadBytes.mockImplementation(async ref => ({ ref, metadata: { generation: '123' } }));
});

async function reviewScan() {
  const camera = React.createRef();
  render(<CameraModule ref={camera} firebase={firebase} />);
  // Start after capture so this exercises the real review form without a camera or canvas.
  const photo = 'data:image/jpeg;base64,YWJj';
  await act(async () => {
    camera.current.setState({ photo, imgWidth: 600, imgHeight: 800, blob: photo });
  });
  fireEvent.change(screen.getByPlaceholderText('First and last name'), { target: { value: player } });
}

function search(text) {
  const picker = screen.getByPlaceholderText('Search parties or rental groups');
  fireEvent.focus(picker);
  fireEvent.change(picker, { target: { value: text } });
}

async function choose(text) {
  search(text);
  fireEvent.click(await screen.findByRole('option', { name: new RegExp(text, 'i') }));
}

function submit() {
  fireEvent.click(screen.getByRole('button', { name: 'Submit waiver' }));
}

test('a calendar-only booking is saved with the scan and does not enroll a renter', async () => {
  await reviewScan();
  await choose('Evergreen');
  submit();
  await waitFor(() => expect(screen.queryByAltText('Scanned waiver preview')).toBeNull());
  expect(uploadBytes).toHaveBeenCalledTimes(1);
  const metadata = uploadBytes.mock.calls[0][2].customMetadata;
  expect(metadata).toMatchObject({
    usawBookingId: booking.bookingId, usawPartyLabel: booking.title, usawPartyDate: bookingStart.toISODate(),
  });
  expect(JSON.stringify(metadata)).not.toContain(booking.notes);
  expect(runTransaction).not.toHaveBeenCalled();
});

test('a check-in party on a later page is selectable without a rental', async () => {
  await reviewScan();
  await choose('Redwood');
  submit();
  await waitFor(() => expect(screen.queryByAltText('Scanned waiver preview')).toBeNull());
  expect(uploadBytes.mock.calls[0][2].customMetadata).toMatchObject({
    usawPartyLabel: 'Redwood group', usawGroupId: 'fixture-2',
  });
  expect(runTransaction).not.toHaveBeenCalled();
});

test('typing a party name without selecting the matching result blocks upload', async () => {
  await reviewScan();
  search(booking.title);
  expect(await screen.findByRole('option', { name: /Evergreen/ })).toBeVisible();
  submit();
  expect(await screen.findByText(/select a current party or rental/i)).toBeVisible();
  expect(uploadBytes).not.toHaveBeenCalled();
  expect(runTransaction).not.toHaveBeenCalled();
});

test('choosing a rental appends the saved scan to the exact rental once', async () => {
  let saved;
  runTransaction.mockImplementation(async (path, change) => {
    saved = change(rental);
    return { committed: true };
  });
  await reviewScan();
  await choose('Sequoia');
  submit();
  await waitFor(() => expect(runTransaction).toHaveBeenCalledTimes(1));
  expect(runTransaction.mock.calls[0][0]).toBe('rentals/group/4');
  const filename = uploadBytes.mock.calls[0][0].name;
  expect(Object.values(saved.participants)).toEqual([{ name: filename.slice(0, -4), gamepass: false }]);
});

test('a same-name replacement rental cannot inherit a pending scan', async () => {
  await reviewScan();
  await choose('Sequoia');
  const [, refreshRentals] = onValue.mock.calls.find(([path]) => path === 'rentals/group');
  act(() => refreshRentals({ val: () => ({ 4: { ...rental, createRequestId: 'replacement' } }) }));
  submit();
  expect(await screen.findByText(/select a current party or rental/i)).toBeVisible();
  expect(uploadBytes).not.toHaveBeenCalled();
  expect(runTransaction).not.toHaveBeenCalled();
});

test('a walk-on can retry a failed upload and immediately be found by first and last name', async () => {
  uploadBytes.mockRejectedValueOnce(new Error('offline'));
  await reviewScan();
  submit();
  expect(await screen.findByText(/waiver could not be uploaded/i)).toBeVisible();
  expect(screen.getByPlaceholderText('First and last name')).toHaveValue(player);
  expect(screen.getByAltText('Scanned waiver preview')).toBeVisible();
  submit();
  await waitFor(() => expect(screen.queryByAltText('Scanned waiver preview')).toBeNull());
  expect(uploadBytes).toHaveBeenCalledTimes(2);
  const ref = uploadBytes.mock.calls[1][0];
  const matches = waiverNameMatcher('taylor rivera');
  expect(recentPaperWaivers([ref]).filter(row => matches(row.name))).toMatchObject([{ name: player, ref }]);
  expect(runTransaction).not.toHaveBeenCalled();
});

test('parties remain available if the rental desk fails, with separate choices for same-name bookings', async () => {
  onValue.mockImplementation((path, callback, fail) => {
    if (path === 'rentals/group') fail();
    else callback({ val: () => ({
      1: booking, 11: { ...booking, bookingId: 'a'.repeat(64) },
      32: { ...booking, title: 'Cancelled', cancelled: true },
      88: { ...booking, title: 'Expired', start: '2020-01-04T21:00:00Z', end: '2020-01-05T01:00:00Z' },
      91: null,
    }) });
    return () => {};
  });
  await reviewScan();
  expect(screen.getByText(/open rentals unavailable/i)).toBeVisible();
  fireEvent.focus(screen.getByPlaceholderText('Search parties or rental groups'));
  await waitFor(() => expect(screen.getAllByRole('option', { name: /Evergreen/ })).toHaveLength(2));
  expect(screen.queryByRole('option', { name: /Cancelled|Expired/ })).toBeNull();
  const options = screen.getAllByRole('option', { name: /Evergreen/ });
  expect(options[0].textContent).not.toEqual(options[1].textContent);
  fireEvent.click(options[1]);
  submit();
  await waitFor(() => expect(uploadBytes).toHaveBeenCalledTimes(1));
  expect(uploadBytes.mock.calls[0][2].customMetadata.usawBookingId).toBe('a'.repeat(64));
});

test('after a successful upload a failed rental update tells the desk to fix the roster without rescanning', async () => {
  runTransaction.mockRejectedValueOnce(new Error('Form closed'));
  await reviewScan();
  await choose('Sequoia');
  submit();
  expect(await screen.findByText(/waiver was uploaded, but it could not be added/i)).toBeVisible();
  expect(screen.queryByAltText('Scanned waiver preview')).toBeNull();
  expect(uploadBytes).toHaveBeenCalledTimes(1);
});
