import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { HelmetProvider } from 'react-helmet-async';
import { encode } from 'firebase-encode';
import EmailOptOut from './emailOptOut';
import Footer from './Footer';

jest.mock('../Firebase', () => ({ withFirebase: component => component }));

function mount(path, menu) {
    const firebase = { emailOptMenu: () => menu };
    render(<HelmetProvider><MemoryRouter initialEntries={[path]} future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
        <Routes>
            <Route path="/emailoptout/:secret" element={<EmailOptOut firebase={firebase} />} />
            <Route path="/" element={<Footer firebase={firebase} />} />
        </Routes>
    </MemoryRouter></HelmetProvider>);
}

test('the unsubscribe link requires confirmation and sends only an opt-out', async () => {
    const menu = jest.fn().mockResolvedValue({data: {status: 'Removed'}});
    mount('/emailoptout/example-token', menu);
    const button = screen.getByRole('button', {name: 'Unsubscribe'});
    expect(button).toBeDisabled();
    expect(menu).not.toHaveBeenCalled();
    fireEvent.change(screen.getByLabelText(/address that received/), {target: {value: 'Player@Example.test'}});
    fireEvent.click(button);
    expect(await screen.findByRole('status')).toHaveTextContent('Removed');
    expect(menu).toHaveBeenCalledWith({secret: 'example-token', email: encode('player@example.test'), choice:'out'});
});

test('an unconfirmed opt-out provides help and never claims success', async () => {
    mount('/emailoptout/example-token', jest.fn().mockRejectedValue(new Error('Offline')));
    fireEvent.change(screen.getByLabelText(/address that received/), {target: {value: 'Player@Example.test'}});
    fireEvent.click(screen.getByRole('button', {name: 'Unsubscribe'}));
    expect(await screen.findByRole('alert')).toHaveTextContent(/couldn’t confirm/);
    expect(screen.queryByRole('status')).toBeNull();
    expect(screen.getByText('support@usairsoft.com')).toBeVisible();
});

test('newsletter footer requires fresh age confirmation and opt-in for each address', async () => {
    const menu = jest.fn().mockResolvedValue({ data: { status: 'Subscribed' } });
    mount('/', menu);
    const button = screen.getByRole('button', {name: 'Subscribe'});
    const check = screen.getByRole('checkbox', {name: /at least 13/});
    const input = screen.getByLabelText('Subscribe to our mailing list');
    expect(check).not.toBeChecked();
    expect(button).toBeDisabled();
    fireEvent.click(check);
    fireEvent.change(input, {target: {value: 'player@example.test'}});
    expect(check).not.toBeChecked();
    expect(button).toBeDisabled();
    fireEvent.click(check);
    fireEvent.click(button);
    expect(await screen.findByText('Subscribed')).toBeVisible();
    expect(menu).toHaveBeenCalledWith({secret: null, email: encode('player@example.test'), choice: 'in'});
    expect(check).not.toBeChecked();
});
