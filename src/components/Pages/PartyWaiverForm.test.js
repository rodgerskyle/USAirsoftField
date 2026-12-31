import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { HelmetProvider } from 'react-helmet-async';
import Waiver from './Waiver';
import AuthUserContext from '../session/context';

jest.mock('../Firebase', () => ({ withFirebase: Component => Component }));
jest.mock('react-signature-pad-wrapper', () => {
  const React = require('react');
  return React.forwardRef((props, ref) => { React.useImperativeHandle(ref, () => ({ isEmpty: () => false, toDataURL: () => 'data:image/png;base64,abc' })); return null; });
});
jest.mock('react-google-recaptcha', () => {
  const React = require('react');
  return React.forwardRef((props, ref) => { React.useImperativeHandle(ref, () => ({ executeAsync: async () => 'mock-recaptcha' })); return null; });
});
const originalFetch = global.fetch;
const originalCrypto = Object.getOwnPropertyDescriptor(window, 'crypto');
beforeAll(() => Object.defineProperty(window, 'crypto', { configurable: true, value: require('crypto').webcrypto }));
afterAll(() => { if (originalCrypto) Object.defineProperty(window, 'crypto', originalCrypto); else delete window.crypto; });
const reply = waiverStatus => ({ok:true,json:async () => ({role:'guest',group:{name:'Sample party',entries:[{displayName:'Sample Player',preparation:{waiverStatus}}]}})});
afterEach(() => { window.history.replaceState(null, '', '/'); global.fetch = originalFetch; });

async function fillAgreement(container) {
  const submit = await screen.findByRole('button',{name:'Submit Waiver'});
  const values = { dob:'2000-05-10', fname:'Sample', lname:'Player', email:'sample@example.test', phone:'5551234567', address:'Example', city:'Example', state:'CA', zipcode:'96007' };
  for (const [name, value] of Object.entries(values)) fireEvent.change(container.querySelector(`[name="${name}"]`), {target:{value}});
  fireEvent.click(screen.getByRole('button',{name:'Save Signature'}));
  fireEvent.click(submit);
}

test('the official public waiver form sends one protected party submission with its existing CAPTCHA and signature', async () => {
  const token = '1'.repeat(64);
  window.history.replaceState(null, '', '/waiver#party/' + token);
  global.fetch = jest.fn().mockResolvedValueOnce(reply('missing')).mockResolvedValueOnce(reply('signed'));
  const firebase = {submitWaiver:jest.fn()};
  const view = render(<HelmetProvider><Waiver firebase={firebase} /></HelmetProvider>);
  expect(await screen.findByRole('link', { name: /Sign in to attach/ })).toHaveAttribute('href', '/login?waiver=member#party/' + token);
  await fillAgreement(view.container);
  expect(await screen.findByText(/Waiver verified/)).toBeVisible();
  expect(firebase.submitWaiver).not.toHaveBeenCalled();
  expect(fetch.mock.calls.map(([,opts]) => opts.method)).toEqual(['GET','POST']);
  expect(JSON.parse(fetch.mock.calls[1][1].body)).toMatchObject({action:'signWaiver',waiverData:{name:'Sample Player',participantSignature:'data:image/png;base64,abc',recaptchaToken:'mock-recaptcha',additionalFields:{dob:'2000-05-10',acceptEmailSubscription:false}}});
});

test('opening the waiver without a party link still submits through the ordinary Firebase flow', async () => {
  window.history.replaceState(null, '', '/waiver');
  global.fetch = jest.fn();
  const signer = jest.fn().mockResolvedValue({data:{success:true}});
  const view = render(<HelmetProvider><Waiver firebase={{submitWaiver:() => signer}} /></HelmetProvider>);
  await fillAgreement(view.container);
  expect(await screen.findByText('Waiver Submitted Successfully!')).toBeVisible();
  expect(signer).toHaveBeenCalledTimes(1);
  expect(signer.mock.calls[0][0].additionalFields.acceptEmailSubscription).toBe(false);
  expect(fetch).not.toHaveBeenCalled();
});

function memberForm(accountName = 'Sample Player') {
  const account = { uid: 'member-account', name: accountName, roles: {} };
  const user = { uid: account.uid, getIdToken: jest.fn().mockResolvedValue('member-token') };
  const guestSubmit = jest.fn().mockResolvedValue({ data: { success: true } });
  const firebase = { auth: { currentUser: user }, submitWaiver: () => guestSubmit };
  const view = render(<HelmetProvider><AuthUserContext.Provider value={account}>
    <Waiver firebase={firebase} />
  </AuthUserContext.Provider></HelmetProvider>);
  return { ...view, guestSubmit, user };
}

test('member signature retries the same submission and only confirms a durable profile link', async () => {
  global.fetch = jest.fn().mockResolvedValueOnce({ ok: false, json: async () => ({ error: 'Check signature status', code: 'pending' }) })
    .mockResolvedValueOnce({ ok: true, json: async () => ({ success: true, linked: true }) });
  const { container, guestSubmit } = memberForm();
  await fillAgreement(container);
  const retry = await screen.findByRole('button', { name: 'Retry member waiver' });
  expect(screen.getByRole('radio', { name: 'Another participant' })).toBeDisabled();
  fireEvent.click(retry);
  expect(await screen.findByText('Signed waiver attached to your member profile.')).toBeVisible();
  expect(fetch).toHaveBeenCalledTimes(2);
  const [url, options] = fetch.mock.calls[0];
  expect(url).toBe('https://app.usairsoftfield.com/api/waivers/member-signature');
  expect(options.headers.Authorization).toBe('Bearer member-token');
  const payload = JSON.parse(options.body);
  expect(payload).toMatchObject({ submissionId: expect.stringMatching(/^[a-f0-9-]{36}$/), waiver: { name: 'Sample Player' } });
  expect(JSON.parse(fetch.mock.calls[1][1].body).submissionId).toBe(payload.submissionId);
  expect(guestSubmit).not.toHaveBeenCalled();
});

test('an account holder can sign for a different participant without claiming their waiver', async () => {
  global.fetch = jest.fn();
  const { container, guestSubmit, user } = memberForm('Guardian Player');
  await fillAgreement(container);
  expect(await screen.findByText(/Use the participant name on your member profile/)).toBeVisible();
  expect(guestSubmit).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('radio', { name: 'Another participant' }));
  expect(screen.queryByAltText('Participant Signature')).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Submit Waiver' }));
  expect(screen.getByText('Participant signature is required')).toBeVisible();
  expect(guestSubmit).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: 'Save Signature' }));
  fireEvent.click(screen.getByRole('button', { name: 'Submit Waiver' }));
  expect(await screen.findByText('Waiver Submitted Successfully!')).toBeVisible();
  expect(guestSubmit).toHaveBeenCalledTimes(1);
  expect(user.getIdToken).not.toHaveBeenCalled();
  expect(fetch).not.toHaveBeenCalled();
});

test('returning to a personal invitation after member sign-in attaches only with the member token', async () => {
  const token = 'b'.repeat(64);
  window.history.replaceState(null, '', '/waiver?member=self#party/' + token);
  global.fetch = jest.fn().mockResolvedValueOnce(reply('missing')).mockResolvedValueOnce(reply('signed'));
  const { container, guestSubmit } = memberForm();
  expect(await screen.findByRole('radio', { name: /My member profile/ })).toBeChecked();
  await fillAgreement(container);
  expect(await screen.findByText(/Waiver verified/)).toBeVisible();
  const [url, options] = fetch.mock.calls[1];
  expect(url).toBe('https://app.usairsoftfield.com/api/party-readiness');
  expect(options.headers.Authorization).toBe('Party ' + token);
  expect(JSON.parse(options.body).memberToken).toBe('member-token');
  expect(guestSubmit).not.toHaveBeenCalled();
});

test.each(['STATIC', 'WAIVER', 'SUPER', 'ADMIN'])('shared %s sessions always start with another participant', role => {
  render(<HelmetProvider><AuthUserContext.Provider value={{uid: 'desk', name: 'Desk Account', roles: { [role]: true }}}>
    <Waiver firebase={{}} />
  </AuthUserContext.Provider></HelmetProvider>);
  expect(screen.getByRole('radio', { name: 'Another participant' })).toBeChecked();
});

test('online newsletter defaults off and resets on contact or birthday changes', async () => {
  const {container} = render(<HelmetProvider><Waiver firebase={{}} /></HelmetProvider>);
  const input = name => container.querySelector('[name="' + name + '"]');
  const optIn = screen.getByRole('checkbox', { name: /news and promotions/ });
  expect(optIn).toBeDisabled();
  expect(optIn).not.toBeChecked();
  fireEvent.change(input('dob'), {target:{value:'1999-06-15'}});
  fireEvent.click(optIn);
  expect(optIn).toBeChecked();
  fireEvent.change(input('email'), {target:{value:'updated@example.test'}});
  expect(optIn).not.toBeChecked();
  fireEvent.click(optIn);
  fireEvent.change(input('dob'), {target:{value:'2018-06-15'}});
  expect(screen.queryByRole('checkbox', { name: /news and promotions/ })).toBeNull();
});

test('guardian-only online guest signing cannot enroll a child or link an account', async () => {
  const signer = jest.fn().mockResolvedValue({ data: { success: true } });
  const { container } = render(<HelmetProvider><Waiver firebase={{ submitWaiver: () => signer }} /></HelmetProvider>);
  const fill = (name, value) => fireEvent.change(container.querySelector('[name="' + name + '"]'), { target: { value } });
  fill('dob', '2018-06-01');
  fireEvent.click(screen.getByRole('button', {name: 'Submit Waiver'}));
  expect(signer).not.toHaveBeenCalled();
  const values = { fname:'Sample', lname:'Player', email:'parent@example.test', phone:'5551234567', address:'Example',
    city:'Example', state:'CA', zipcode:'96007', pgname:'Adult Guardian', pgphone:'5551234567' };
  for (const [name, value] of Object.entries(values)) fill(name, value);
  expect(screen.getByRole('button', {name:'Submit Waiver'})).toBeDisabled();
  fireEvent.click(screen.getByRole('checkbox', {name: /this child’s parent/}));
  fireEvent.click(screen.getByRole('button', { name:'Save Signature' }));
  fireEvent.click(screen.getByRole('button', { name:'Save Guardian Signature' }));
  for (const clear of screen.getAllByRole('button', { name:'Clear Saved Signature' })) fireEvent.click(clear);
  fireEvent.click(screen.getByRole('button', { name:'Save Signature' }));
  fireEvent.click(screen.getByRole('button', { name:'Save Guardian Signature' }));
  fireEvent.click(screen.getByRole('button', { name:'Submit Waiver' }));
  expect(await screen.findByText('Waiver Submitted Successfully!')).toBeVisible();
  expect(signer.mock.calls[0][0].additionalFields).toMatchObject({
    acceptEmailSubscription: false,
    guardianName: 'Adult Guardian', guardianSignature: 'data:image/png;base64,abc',
  });
  fireEvent.click(screen.getByRole('button', {name:'Submit Another Waiver'}));
  expect(screen.getByRole('checkbox', { name: /news and promotions/ })).not.toBeChecked();
});

test('the public waiver never reuses signatures after changing a signer or date of birth', () => {
  const { container } = render(<HelmetProvider><Waiver firebase={{}} /></HelmetProvider>);
  const fill = (name, value) => fireEvent.change(container.querySelector('[name="' + name + '"]'), { target: { value } });
  fill('dob', '2018-06-01');
  const confirm = () => fireEvent.click(screen.getByRole('checkbox', { name: /this child’s parent/ }));
  const sign = () => {
    fireEvent.click(screen.getByRole('button', { name: 'Save Signature' }));
    fireEvent.click(screen.getByRole('button', { name: 'Save Guardian Signature' }));
    expect(screen.getAllByRole('button', {name: 'Clear Saved Signature'})).toHaveLength(2);
  };
  for (const [name, value] of [['fname', 'Jamie'], ['pgname','New Guardian'], ['dob','2017-05-03']]) {
    confirm();
    sign();
    fill(name, value);
    expect(screen.queryByRole('button', { name: 'Clear Saved Signature' })).not.toBeInTheDocument();
  }
  expect(screen.getByRole('checkbox', { name: /this child’s parent/ })).not.toBeChecked();
  confirm();
  sign();
  confirm();
  expect(screen.queryByRole('button', { name: 'Clear Saved Signature' })).not.toBeInTheDocument();
});


test('the public form sends only an explicit opt-in and starts the next participant unchecked', async () => {
  const send = jest.fn().mockResolvedValue({ data: { success: true } });
  const firebase = { submitWaiver: () => send, emailOptMenu: jest.fn() };
  const { container } = render(<HelmetProvider><Waiver firebase={firebase} /></HelmetProvider>);
  const values = { fname:'Sample', lname:'Player', email:'sample@example.test', phone:'5551234567', address:'Example',
    city:'Example', state:'CA', zipcode:'96007', dob:'1998-06-15' };
  for (const [name, value] of Object.entries(values)) fireEvent.change(container.querySelector('[name="' + name + '"]'), {target:{value}});
  fireEvent.click(screen.getByRole('button', {name:'Save Signature'}));
  fireEvent.click(screen.getByRole('checkbox', {name:/news and promotions/}));
  fireEvent.click(screen.getByRole('button', {name:'Submit Waiver'}));
  expect(await screen.findByText(/You requested email updates/)).toBeVisible();
  expect(send.mock.calls[0][0].additionalFields.acceptEmailSubscription).toBe(true);
  expect(firebase.emailOptMenu).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', {name:'Submit Another Waiver'}));
  expect(screen.getByRole('checkbox', {name:/news and promotions/})).not.toBeChecked();
});

test('child signing has no member link, profile credential or newsletter option', async () => {
  const {container, user, guestSubmit} = memberForm();
  fireEvent.change(container.querySelector('[name="dob"]'), {target:{value:'2017-04-10'}});
  expect(screen.getByRole('alert')).toHaveTextContent(/Another participant/);
  expect(screen.queryByRole('checkbox', {name:/news and promotions/})).toBeNull();
  expect(screen.getByRole('button', {name:'Submit Waiver'})).toBeDisabled();
  fireEvent.click(screen.getByRole('radio', {name:'Another participant'}));
  expect(screen.getByRole('checkbox', {name:/this child’s parent/})).not.toBeChecked();
  expect(user.getIdToken).not.toHaveBeenCalled();
  expect(guestSubmit).not.toHaveBeenCalled();
  const fields = { fname:'Sample', lname:'Player', email:'adult@example.test', phone:'5551234567',
    address:'Example', city:'Example', state:'CA', zipcode:'96007', pgname:'Adult Guardian', pgphone:'5551234567' };
  for (const [name, value] of Object.entries(fields)) fireEvent.change(container.querySelector('[name="' + name + '"]'), {target:{value}});
  fireEvent.click(screen.getByRole('checkbox', {name:/this child’s parent/}));
  fireEvent.click(screen.getByRole('button', {name:'Save Signature'}));
  fireEvent.click(screen.getByRole('button', {name:'Save Guardian Signature'}));
  fireEvent.click(screen.getByRole('button', {name:'Submit Waiver'}));
  expect(await screen.findByText('Waiver Submitted Successfully!')).toBeVisible();
  expect(user.getIdToken).not.toHaveBeenCalled();
  expect(guestSubmit).toHaveBeenCalledTimes(1);
  expect(guestSubmit.mock.calls[0][0].additionalFields.acceptEmailSubscription).toBe(false);
});
