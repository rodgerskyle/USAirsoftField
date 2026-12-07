import React from 'react';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { TechIntake } from './TechIntake';
import { submitTechOrder } from './techApi';

jest.mock('./techApi', () => ({ submitTechOrder: jest.fn() }));
jest.mock('../../Firebase', () => ({ withFirebase: component => component }));

const firebase = {};
const type = (name, value) => fireEvent.change(screen.getByLabelText(name), { target: { value } });
const submit = () => fireEvent.submit(screen.getByRole('form', { name: 'Tech work request' }));

function fillRequest() {
    type('Full name', '  Morgan Example ');
    type('Replica make and model', ' Rental model A ');
    fireEvent.click(screen.getByRole('radio', { name: 'Repair' }));
    type('Work requested', ' Intermittent feed ');
}

beforeEach(() => submitTechOrder.mockReset());

test('a customer submits one replica using a phone number and gets a private-data-free receipt', async () => {
    submitTechOrder.mockResolvedValue({ id: 'TW-EXAMPLE' });
    render(<TechIntake firebase={firebase} />);
    expect(screen.getByRole('img', { name: 'US Airsoft World' })).toBeVisible();
    fillRequest();
    type('Phone number', '(530) 555-0100');
    type('Accessories included (optional)', ' Case ');
    submit();
    expect(await screen.findByText('TW-EXAMPLE')).toBeVisible();
    expect(submitTechOrder).toHaveBeenCalledWith(firebase, {
        requestId: expect.stringMatching(/^[0-9a-f-]{36}$/i), customerName: 'Morgan Example', phone: '(530) 555-0100',
        email: '', replica: 'Rental model A', serviceType: 'repair', request: 'Intermittent feed', accessories: 'Case',
    });
    expect(screen.queryByDisplayValue(/Morgan/)).not.toBeInTheDocument();
    expect(screen.queryByText(/530/)).not.toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Request received' })).toHaveFocus();
    fireEvent.click(screen.getByRole('button', { name: 'Start another request' }));
    expect(screen.getByLabelText('Full name')).toHaveValue('');
});

test('requires a contact, keeps entry on failure, and retries a double-submitted request with the same key', async () => {
    let rejectPending;
    submitTechOrder.mockImplementationOnce(() => new Promise((resolve, reject) => { rejectPending = reject; }))
        .mockResolvedValue({ id: 'TW-RETRY' });
    render(<TechIntake firebase={firebase} />);
    fillRequest();
    submit();
    expect(screen.getByRole('alert')).toHaveTextContent('phone number or email');
    expect(screen.getByLabelText('Phone number')).toHaveFocus();
    expect(submitTechOrder).not.toHaveBeenCalled();
    type('Email address', 'morgan@example.test');
    submit();
    submit();
    expect(submitTechOrder).toHaveBeenCalledTimes(1);
    expect(screen.getByRole('button', { name: 'Submitting…' })).toBeDisabled();
    const submitted = submitTechOrder.mock.calls[0][1];
    await act(async () => { rejectPending(new TypeError('Failed to fetch')); });
    expect(screen.getByRole('alert')).toHaveTextContent('Check your connection');
    expect(screen.getByLabelText('Email address')).toHaveValue('morgan@example.test');
    submit();
    expect(await screen.findByText('TW-RETRY')).toBeVisible();
    expect(submitTechOrder).toHaveBeenNthCalledWith(2, firebase, submitted);
});

test('iPad clears abandoned data and gives the next customer a fresh request', async () => {
    submitTechOrder.mockResolvedValue({ id: 'TW-IPAD' });
    render(<TechIntake firebase={firebase} kiosk />);
    expect(screen.getByLabelText('Full name')).toHaveAttribute('autocomplete', 'off');
    fillRequest();
    type('Phone number', '5305550199');
    fireEvent(window, new Event('pagehide'));
    expect(screen.getByLabelText('Full name')).toHaveValue('');
    expect(screen.getByLabelText('Work requested')).toHaveValue('');
    fillRequest();
    type('Phone number', '5305550100');
    submit();
    await waitFor(() => expect(screen.getByText('TW-IPAD')).toBeVisible());
    fireEvent.click(screen.getByRole('button', { name: 'Next customer' }));
    expect(screen.queryByText('TW-IPAD')).not.toBeInTheDocument();
    expect(screen.getByLabelText('Phone number')).toHaveValue('');
    expect(screen.getByLabelText('Replica make and model')).toHaveValue('');
    fillRequest();
    type('Email address', 'morgan@example.test');
    submit();
    expect(await screen.findByText('TW-IPAD')).toBeVisible();
    expect(submitTechOrder.mock.calls[0][1].requestId).not.toEqual(submitTechOrder.mock.calls[1][1].requestId);
});

test('an abandoned iPad draft warns before clearing and can be kept open', () => {
    jest.useFakeTimers();
    try {
        render(<TechIntake firebase={firebase} kiosk />);
        type('Full name', 'Morgan Example');
        act(() => { jest.advanceTimersByTime(9 * 60000); });
        expect(screen.getByRole('alert')).toHaveTextContent('one minute');
        fireEvent.click(screen.getByRole('button', { name: 'Keep editing' }));
        act(() => { jest.advanceTimersByTime(60000); });
        expect(screen.getByLabelText('Full name')).toHaveValue('Morgan Example');
        act(() => { jest.advanceTimersByTime(9 * 60000); });
        expect(screen.getByLabelText('Full name')).toHaveValue('');
        expect(submitTechOrder).not.toHaveBeenCalled();
    } finally {
        jest.useRealTimers();
    }
});
