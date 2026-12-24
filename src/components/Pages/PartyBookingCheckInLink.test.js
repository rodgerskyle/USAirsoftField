import React from 'react';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { webcrypto } from 'crypto';
import { TextEncoder } from 'util';
import AuthUserContext from '../session/context';
import PartyBookingCheckInLink from './PartyBookingCheckInLink';

const booking = { title: 'Fixture family', size: '12', start: '2026-12-06T00:00:00Z', end: '2026-12-06T02:00:00Z', receipt: 'PRIVATE FIXTURE' };
const linked = { id: 'group', name: 'Fixture group', date: '2026-12-05', code: 'Abcdef123456_X-y' };
const staff = { uid: 'calendar-fixture', getIdToken: () => Promise.resolve('fixture-token') };
const firebase = { auth: { currentUser: staff } };
const response = (data, status = 200) => ({ ok: status === 200, status, json: async () => data });
const view = (role, record = booking) => <AuthUserContext.Provider value={{ uid: staff.uid, roles: { [role]: true } }}><PartyBookingCheckInLink firebase={firebase} booking={record} /></AuthUserContext.Provider>;
const originalFetch = global.fetch;
let properties;
beforeAll(() => {
  properties = ['crypto', 'TextEncoder'].map(name => [name, Object.getOwnPropertyDescriptor(window, name)]);
  Object.defineProperty(window, 'crypto', { configurable: true, value: webcrypto });
  Object.defineProperty(window, 'TextEncoder', { configurable: true, value: TextEncoder });
});
beforeEach(() => { global.fetch = jest.fn(); });
afterAll(() => {
  global.fetch = originalFetch;
  for (const [name, descriptor] of properties) {
    if (descriptor) Object.defineProperty(window, name, descriptor);
    else delete window[name];
  }
});

test('finds a legacy booking by Pacific date, links an organizer code, and displays the copyable code in the booking', async () => {
  fetch.mockResolvedValueOnce(response({ group: null })).mockResolvedValueOnce(response({ group: linked }));
  render(view('ADMIN'));
  const codeBox = await screen.findByLabelText('Organizer’s group code');
  const link = screen.getByRole('link', { name: /Open group check-in/ });
  expect(link).toHaveAttribute('target', '_blank');
  expect(link.getAttribute('href')).toMatch(/^\/admin\/field\/check-in\?partyDate=2026-12-05&booking=[a-f0-9]{64}#arriving-group$/);
  const [url, request] = fetch.mock.calls[0];
  expect(url).toMatch(/^https:\/\/app.usairsoftfield.com\/api\/party-check-in\?date=2026-12-05&partyKey=[a-f0-9]{64}$/);
  expect(request).toMatchObject({ method: 'GET', credentials: 'omit', headers: { Authorization: 'Bearer fixture-token' } });
  fireEvent.change(codeBox, { target: { value: linked.code } });
  fireEvent.click(screen.getByRole('button', { name: 'Link existing group' }));
  expect(await screen.findByLabelText('Group code')).toHaveAttribute('readonly');
  expect(screen.getByRole('link', { name: 'Open rental form' })).toHaveAttribute('href', '/admin/rentalform?view=new&group=group');
  expect(screen.getByRole('link', { name: /Manage this group/ })).toHaveAttribute('href', '/admin/field/groups?group=group');
  expect(JSON.parse(fetch.mock.calls[1][1].body)).toEqual({ date: linked.date, partyKey: new URL(url).searchParams.get('partyKey'), action: 'link', code: linked.code });
  expect(screen.getByText(linked.name)).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: 'Copy code' }));
  await waitFor(() => expect(screen.getByLabelText('Group code')).toHaveFocus());
  expect(screen.getByLabelText('Group code').selectionEnd).toBe(16);
});

test('calendar-only staff create a code, recover an uncertain save, and see a moved group flagged for review', async () => {
  fetch.mockResolvedValueOnce(response({ group: null })).mockResolvedValueOnce(response({ error: 'Connection interrupted' }, 503))
    .mockResolvedValueOnce(response({ needsReview: true, group: { ...linked, code: 'raptors-12', date: '2026-12-04' } }));
  render(view('WAIVER'));
  fireEvent.change(await screen.findByLabelText('Public group name (optional)'), { target: { value: 'Raptors' } });
  fireEvent.click(screen.getByRole('button', { name: 'Create group code' }));
  expect(await screen.findByText('Connection interrupted')).toBeVisible();
  expect(JSON.parse(fetch.mock.calls[1][1].body)).toMatchObject({ date: linked.date, action: 'create', name: 'Raptors' });
  fireEvent.click(screen.getByRole('button', { name: 'Refresh group status' }));
  expect(await screen.findByLabelText('Group code')).toHaveValue('raptors-12');
  expect(screen.getByText(/reservation changed/i)).toBeVisible();
  expect(screen.queryByRole('button', { name: 'Edit group name' })).toBeNull();
  expect(screen.queryByRole('link')).toBeNull();
});

test('renames the public group after creation without submitting private booking details or changing links', async () => {
  const group = { ...linked, organizerToken: 'c'.repeat(64) };
  fetch.mockResolvedValueOnce(response({ group: null })).mockResolvedValueOnce(response({ group }))
    .mockResolvedValueOnce(response({ group: { ...group, name: 'Blue Team' } }));
  render(view('WAIVER'));
  fireEvent.click(await screen.findByRole('button', { name: 'Create group code' }));
  fireEvent.click(await screen.findByRole('button', { name: 'Edit group name' }));
  const input = screen.getByLabelText('Public group name');
  const save = screen.getByRole('button', { name: 'Save group name' });
  expect(input).toHaveValue(group.name);
  expect(input).toHaveAttribute('maxlength', '80');
  expect(save).toHaveAttribute('type', 'button');
  expect(save).toBeDisabled();
  fireEvent.change(input, { target: { value: '   ' } });
  expect(save).toBeDisabled();
  fireEvent.change(input, { target: { value: ' Blue   Team ' } });
  fireEvent.click(save);
  expect(await screen.findByText('Group name saved.')).toBeVisible();
  expect(screen.getByText('Blue Team')).toBeVisible();
  const partyKey = new URL(fetch.mock.calls[0][0]).searchParams.get('partyKey');
  expect(JSON.parse(fetch.mock.calls[2][1].body)).toEqual({
    action: 'rename', date: linked.date, partyKey, groupId: group.id, expectedName: group.name, name: 'Blue Team',
  });
  expect(screen.getByLabelText('Group code')).toHaveValue(group.code);
  fireEvent.click(screen.getByRole('button', { name: 'Copy organizer link' }));
  expect(await screen.findByLabelText('Copy this private link')).toHaveValue('https://www.usairsoftfield.com/group-check-in#organizer/' + group.organizerToken);
});

test('cancel keeps the current name and a stale rename requires a refresh', async () => {
  fetch.mockResolvedValueOnce(response({ group: linked })).mockResolvedValueOnce(response({ error: 'Group changed.' }, 409))
    .mockResolvedValueOnce(response({ group: { ...linked, name: 'Updated elsewhere' } }));
  render(view('ADMIN'));
  fireEvent.click(await screen.findByRole('button', { name: 'Edit group name' }));
  fireEvent.change(screen.getByLabelText('Public group name'), { target: { value: 'Discard' } });
  fireEvent.click(screen.getByRole('button', { name: 'Cancel rename' }));
  expect(fetch).toHaveBeenCalledTimes(1);
  fireEvent.click(screen.getByRole('button', { name: 'Edit group name' }));
  const input = screen.getByLabelText('Public group name');
  expect(input).toHaveValue(linked.name);
  fireEvent.change(input, { target: { value: 'New draft' } });
  fireEvent.keyDown(input, { key: 'Enter' });
  expect(await screen.findByText('Group changed.')).toBeVisible();
  expect(screen.queryByRole('button', { name: 'Edit group name' })).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Refresh group status' }));
  expect(await screen.findByText('Updated elsewhere')).toBeVisible();
  expect(screen.getByRole('button', { name: 'Edit group name' })).toBeEnabled();
});

test('ignores a late response after selecting another party or losing the calendar role', async () => {
  let first;
  fetch.mockImplementationOnce(() => new Promise(resolve => { first = resolve; })).mockResolvedValueOnce(response({ group: null }));
  const { rerender } = render(view('ADMIN'));
  await waitFor(() => expect(first).toBeDefined());
  rerender(view('ADMIN', { ...booking, title: 'Another party' }));
  await screen.findByRole('button', { name: 'Create group code' });
  await act(async () => { first(response({ group: linked })); });
  expect(screen.queryByDisplayValue(linked.code)).toBeNull();
  rerender(view('MEMBER'));
  expect(screen.queryByRole('region', { name: 'Party group check-in' })).toBeNull();
  expect(fetch).toHaveBeenCalledTimes(2);
});


test('routes confirmed waiver staff to their rental desk and omits booking and participant details', async () => {
  fetch.mockResolvedValueOnce(response({ group: linked }));
  render(view('WAIVER'));
  const rental = await screen.findByRole('link', { name: 'Open rental form' });
  expect(rental).toHaveAttribute('href', '/dashboard/rentalform?view=new&group=group');
  expect(rental).toHaveAttribute('rel', 'noopener noreferrer');
});

test('calendar staff can copy a separate private organizer checklist for a confirmed linked reservation', async () => {
  const organizerToken = 'c'.repeat(64);
  fetch.mockResolvedValueOnce(response({group:{...linked, organizerToken, readiness:{ready:8,expected:10,unlisted:1,rentalsRequested:4}}}));
  render(view('WAIVER'));
  expect(await screen.findByText('8 of 10 ready')).toBeVisible();
  fireEvent.click(screen.getByRole('button',{name:'Copy organizer link'}));
  expect(await screen.findByLabelText('Copy this private link')).toHaveValue('https://www.usairsoftfield.com/group-check-in#organizer/' + organizerToken);
  expect(screen.queryByRole('button',{name:/Copy guest checklist/})).toBeNull();
});

const token = 'e'.repeat(64);
const record = { ...booking, organizerFirstName: 'Jamie', organizerPhone: '(530) 555-0123' };
const unsent = { data: { status: 'unsent', lastFour: '0123', count: 0 } };
const sent = count => ({ data: { status: 'accepted', lastFour: '0123', count, acceptedAt: Date.parse('2026-12-01T00:30:00Z') } });
function openText(send, changed = false) {
  fetch.mockResolvedValueOnce(response({ group: { ...linked, organizerToken: token } }));
  const client = { ...firebase, sendPartyOrganizerText: () => send };
  const show = dirty => <AuthUserContext.Provider value={{ uid: staff.uid, roles: { WAIVER: true } }}>
    <PartyBookingCheckInLink firebase={client} booking={record} organizerContactChanged={dirty} />
  </AuthUserContext.Provider>;
  const rendered = render(show(changed));
  return { ...rendered, edit: dirty => rendered.rerender(show(dirty)) };
}

test('opening the party never sends a text and a first send uses only saved contact details', async () => {
  let finish;
  const send = jest.fn().mockResolvedValueOnce(unsent).mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
  const { edit } = openText(send, true);
  expect(await screen.findByText(/No text recorded/)).toBeVisible();
  expect(send).toHaveBeenCalledTimes(1);
  const details = { date: linked.date, partyKey: new URL(fetch.mock.calls[0][0]).searchParams.get('partyKey'),
    expectedFirstName: 'Jamie', expectedOrganizerToken: token };
  expect(send.mock.calls[0][0]).toEqual({ action: 'status', lookupPhone: '+15305550123', ...details });
  const button = screen.getByRole('button', { name: 'Text organizer link' });
  expect(button).toBeDisabled();
  edit(false);
  expect(screen.getByText(/Jamie.*0123/)).toBeVisible();
  expect(button).toBeEnabled();
  fireEvent.click(button);
  fireEvent.click(button);
  expect(send).toHaveBeenCalledTimes(2);
  expect(send).toHaveBeenLastCalledWith({ action: 'send', expectedPhone: '+15305550123', ...details });
  await act(async () => finish(sent(1)));
  expect(await screen.findByText('1 text sent')).toBeVisible();
  expect(screen.queryByRole('button', { name: 'Text organizer link' })).toBeNull();
});

test('reopens historical receipts in Pacific time, cancels or confirms exactly one resend and displays the new count', async () => {
  const send = jest.fn().mockResolvedValueOnce(sent(1)).mockResolvedValueOnce(sent(2));
  const { edit } = openText(send);
  const resend = await screen.findByRole('button', { name: 'Resend organizer link' });
  expect(screen.getByText(/Last sent Nov 30, 2026.*4:30 PM/)).toBeVisible();
  expect(screen.getByText(/Delivery is unconfirmed/)).toBeVisible();
  fireEvent.click(resend);
  expect(screen.getByText(/Send another copy.*Jamie.*0123/)).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: 'Cancel resend' }));
  expect(send).toHaveBeenCalledTimes(1);
  fireEvent.click(screen.getByRole('button', { name: 'Resend organizer link' }));
  edit(true);
  expect(screen.queryByRole('button', { name: 'Confirm resend' })).toBeNull();
  edit(false);
  fireEvent.click(screen.getByRole('button', { name: 'Resend organizer link' }));
  fireEvent.click(screen.getByRole('button', { name: 'Confirm resend' }));
  expect(await screen.findByText('2 texts sent')).toBeVisible();
  expect(send).toHaveBeenCalledTimes(2);
  expect(send.mock.calls[1][0]).toMatchObject({ action: 'resend', expectedCount: 1,
    expectedPhone: '+15305550123', expectedFirstName: 'Jamie', expectedOrganizerToken: token });
});

test('uncertain history never enables texting and refresh recovers without sending', async () => {
  const send = jest.fn().mockRejectedValueOnce(new Error('Network failure'))
    .mockResolvedValueOnce({ data: { status: 'pending', count: 1, lastFour: '0123' } })
    .mockResolvedValueOnce(sent(2));
  openText(send);
  expect(await screen.findByText(/Text history unavailable/)).toBeVisible();
  expect(screen.getByRole('button', { name: 'Text organizer link' })).toBeDisabled();
  fireEvent.click(screen.getByRole('button', { name: 'Refresh text status' }));
  expect(await screen.findByText(/Send pending or unconfirmed/)).toBeVisible();
  expect(screen.getByRole('button', { name: 'Text organizer link' })).toBeDisabled();
  expect(screen.queryByRole('button', { name: 'Resend organizer link' })).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Refresh text status' }));
  expect(await screen.findByText('2 texts sent')).toBeVisible();
  expect(send.mock.calls.every(([request]) => request.action === 'status' && !request.expectedPhone)).toBe(true);
});

test('a stale confirmation blocks sending until staff refresh and review the newer receipt', async () => {
  const send = jest.fn().mockResolvedValueOnce(sent(1)).mockRejectedValueOnce(new Error('Text history changed.'))
    .mockResolvedValueOnce(sent(2));
  openText(send);
  fireEvent.click(await screen.findByRole('button', { name: 'Resend organizer link' }));
  fireEvent.click(screen.getByRole('button', { name: 'Confirm resend' }));
  expect(await screen.findByText('Text history changed.')).toBeVisible();
  expect(screen.getByRole('button', { name: 'Text organizer link' })).toBeDisabled();
  fireEvent.click(screen.getByRole('button', { name: 'Refresh text status' }));
  expect(await screen.findByText('2 texts sent')).toBeVisible();
  expect(screen.queryByRole('button', { name: 'Confirm resend' })).toBeNull();
});

test('a booking without an organizer number still supports private copy and explains how to enable texting', async () => {
  fetch.mockResolvedValueOnce(response({ group: { ...linked, organizerToken: 'a'.repeat(64) } }));
  render(view('ADMIN'));
  expect(await screen.findByRole('button', { name: 'Text organizer link' })).toBeDisabled();
  expect(screen.getByRole('button', { name: 'Copy organizer link' })).toBeEnabled();
  expect(screen.getByText(/Save the organizer’s first name and mobile number/)).toBeVisible();
});
