import React from 'react';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { HelmetProvider } from 'react-helmet-async';
import { AppearanceProvider, useAppearance } from './Appearance';
import { PasswordForgetForm } from './passwordForgot';
import { SignInForm } from './Login';

jest.mock('./components/Firebase', () => ({ withFirebase: Component => Component }));
jest.mock('firebase/database', () => ({ get: jest.fn() }));
jest.mock('react-google-recaptcha', () => {
  const React = require('react');
  return React.forwardRef(({ theme, onChange, onExpired }, ref) => {
    const response = React.useRef('');
    React.useImperativeHandle(ref, () => ({
      getValue: () => response.current,
      reset: () => { response.current = ''; },
    }));
    return <div aria-label="CAPTCHA challenge" data-theme={theme}>
      <button type="button" onClick={() => {
        response.current = 'solved';
        onChange(response.current);
      }}>Complete challenge</button>
      <button type="button" onClick={() => { response.current = ''; onExpired(); }}>Expire challenge</button>
    </div>;
  });
});

function ThemeToggle() {
  const { onToggle } = useAppearance();
  return <button onClick={onToggle}>Change appearance</button>;
}

function Location() {
  const { pathname, search, hash } = useLocation();
  return <output aria-label="Current route">{pathname + search + hash}</output>;
}

function openPage(initial = '/forgotpassword') {
  const verify = jest.fn().mockResolvedValue({ data: { status: 'success.' } });
  const reset = jest.fn().mockResolvedValue(undefined);
  const firebase = { checkRecaptcha: () => verify, doPasswordReset: reset };
  render(
    <HelmetProvider>
      <MemoryRouter initialEntries={[initial]} future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
        <AppearanceProvider>
          <Routes>
            <Route path="/login" element={<SignInForm firebase={firebase} />} />
            <Route path="/forgotpassword" element={<PasswordForgetForm firebase={firebase} />} />
          </Routes>
          <ThemeToggle />
          <Location />
        </AppearanceProvider>
      </MemoryRouter>
    </HelmetProvider>
  );
  return { verify, reset };
}

const email = () => screen.getByRole('textbox', { name: 'Email Address' });
const submit = () => screen.getByRole('button', { name: 'Send reset email' });
const solve = () => fireEvent.click(screen.getByRole('button', { name: 'Complete challenge' }));
const enter = (value = 'player@example.test') => fireEvent.change(email(), { target: { value } });

test('the login link carries only the email outside the URL and preserves the sign-in handoff', () => {
  const { reset } = openPage('/login?from=missions');
  fireEvent.change(screen.getByPlaceholderText('Email Address'), { target: { value: ' player@example.test ' } });
  fireEvent.change(screen.getByPlaceholderText('Enter Password'), { target: { value: 'fixture-password' } });
  fireEvent.click(screen.getByRole('link', { name: 'Forgot password?' }));
  expect(screen.getByLabelText('Current route')).toHaveTextContent(/^\/forgotpassword$/);
  expect(email()).toHaveValue('player@example.test');
  expect(reset).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: 'Back to sign in' }));
  expect(screen.getByLabelText('Current route')).toHaveTextContent(/^\/login\?from=missions$/);
});

test('password reset opens empty and replaces the challenge on theme changes', async () => {
  window.localStorage.setItem('usaw-field-theme', 'light');
  openPage();
  const firstChallenge = screen.getByLabelText('CAPTCHA challenge');
  expect(email()).toHaveValue('');
  expect(submit()).toBeDisabled();
  expect(firstChallenge).toHaveAttribute('data-theme', 'light');
  expect(screen.getByRole('link', { name: 'Back to sign in' })).toHaveAttribute('href', '/login');
  enter();
  solve();
  await waitFor(() => expect(submit()).toBeEnabled());
  fireEvent.click(screen.getByRole('button', { name: 'Change appearance' }));
  expect(firstChallenge).not.toBeInTheDocument();
  expect(screen.getByLabelText('CAPTCHA challenge')).toHaveAttribute('data-theme', 'dark');
  expect(email()).toHaveValue('player@example.test');
  expect(submit()).toBeDisabled();
  window.localStorage.removeItem('usaw-field-theme');
});

test('the form checks email validity and requires a current verified challenge on submit', async () => {
  const { reset } = openPage();
  const form = email().form;
  enter();
  fireEvent.submit(form);
  enter('not-an-email');
  solve();
  await waitFor(() => expect(submit()).toBeEnabled());
  fireEvent.submit(form);
  enter();
  fireEvent.click(screen.getByRole('button', { name: 'Expire challenge' }));
  fireEvent.submit(form);
  expect(reset).not.toHaveBeenCalled();
});

test('a failed check offers a retry and a stale response cannot re-enable submission', async () => {
  const { verify, reset } = openPage();
  enter();
  verify.mockRejectedValueOnce(new Error('fixture'));
  solve();
  expect(await screen.findByRole('alert')).toHaveTextContent(/try the challenge again/i);
  expect(submit()).toBeDisabled();
  let finish;
  verify.mockReturnValueOnce(new Promise(resolve => { finish = resolve; }));
  solve();
  fireEvent.click(screen.getByRole('button', { name: 'Expire challenge' }));
  await act(async () => { finish({ data: { status: 'success.' } }); });
  expect(submit()).toBeDisabled();
  expect(reset).not.toHaveBeenCalled();
});

test.each(['success', 'auth/user-not-found', 'auth/user-disabled'])(
  'reset requests give a neutral response for %s and require a fresh challenge to resend', async code => {
    const { reset } = openPage();
    if (code !== 'success') reset.mockRejectedValueOnce({ code });
    enter();
    solve();
    await waitFor(() => expect(submit()).toBeEnabled());
    fireEvent.click(submit());
    expect(await screen.findByText(/If an account matches that email/)).toHaveTextContent(/spam/);
    expect(reset).toHaveBeenCalledWith('player@example.test');
    expect(reset).toHaveBeenCalledTimes(1);
    expect(submit()).toBeDisabled();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  }
);

test.each([
  ['auth/network-request-failed', /internet connection/i],
  ['auth/too-many-requests', /wait a few minutes/i],
  ['auth/invalid-email', /valid email/i],
  ['auth/internal-error', /unavailable/i],
])('a provider failure %s shows recovery advice without disclosing raw errors', async (code, message) => {
  const { reset } = openPage();
  reset.mockRejectedValueOnce({ code, message: 'private debug details' });
  enter();
  solve();
  await waitFor(() => expect(submit()).toBeEnabled());
  fireEvent.click(submit());
  expect(await screen.findByRole('alert')).toHaveTextContent(message);
  expect(screen.queryByText(/private debug details|check your inbox/i)).not.toBeInTheDocument();
  expect(email()).toHaveValue('player@example.test');
  expect(submit()).toBeDisabled();
});

test('a second submit while sending cannot trigger another email', async () => {
  const { reset } = openPage();
  let finish;
  reset.mockReturnValueOnce(new Promise(resolve => { finish = resolve; }));
  enter();
  solve();
  await waitFor(() => expect(submit()).toBeEnabled());
  fireEvent.click(submit());
  fireEvent.submit(email().form);
  expect(reset).toHaveBeenCalledTimes(1);
  await act(async () => { finish(); });
  expect(submit()).toBeDisabled();
});
