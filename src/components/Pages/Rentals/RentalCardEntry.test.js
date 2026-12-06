import React from 'react';
import {render, fireEvent, screen} from '@testing-library/react';
import RentalCardEntry from './RentalCardEntry';
import {hostedRentalsEnabled, mountCardFields, submitCard} from './rentalCardProvider';

jest.mock('./rentalCardProvider', () => ({
    hostedRentalsEnabled:jest.fn(), mountCardFields:jest.fn(), submitCard:jest.fn(), consent:'Permission'
}));

const form = {key:0, transaction:'R1', createRequestId:'A', hostedCardVersion:1};
const card = {destroy:jest.fn()};
beforeEach(() => {
    hostedRentalsEnabled.mockReturnValue(true);
    mountCardFields.mockResolvedValue(card);
});
test('never opens provider without configuration or a receipt', () => {
    hostedRentalsEnabled.mockReturnValue(false);
    const {rerender}=render(<RentalCardEntry form={form}/>);
    hostedRentalsEnabled.mockReturnValue(true);
    rerender(<RentalCardEntry form={{...form,transaction:''}}/>);
    expect(mountCardFields).not.toHaveBeenCalled();
});

test('requires consent, delegates fields, clears identity when rental changes, blocks sandbox pickup', async () => {
    submitCard.mockResolvedValue(false);
    const {rerender}=render(<RentalCardEntry form={form}/>);
    const button=await screen.findByText('Verify card');
    expect(button).toBeDisabled();
    expect(screen.getAllByRole('textbox')).toHaveLength(1);
    fireEvent.change(screen.getByLabelText('Cardholder name'),{target:{value:'Sample User'}});
    fireEvent.click(screen.getByLabelText('Permission'));
    rerender(<RentalCardEntry form={{...form,transaction:'R2'}}/>);
    expect(await screen.findByText('Verify card')).toBeDisabled();
    expect(screen.getByLabelText('Cardholder name')).toHaveValue('');
    fireEvent.change(screen.getByLabelText('Cardholder name'),{target:{value:'Other User'}});
    fireEvent.click(screen.getByLabelText('Permission'));
    fireEvent.click(screen.getByText('Verify card'));
    expect(await screen.findByText(/Sandbox check/)).toBeVisible();
    expect(submitCard).toHaveBeenCalledWith(undefined,card,'Other User',{key:'0',createRequestId:'A',reference:'R2'});
});

test('hides errors from the provider and permits retry without claiming success', async () => {
    submitCard.mockRejectedValue(new Error('secret-value'));
    render(<RentalCardEntry form={form}/>);
    const button=await screen.findByText('Verify card');
    fireEvent.change(screen.getByLabelText('Cardholder name'),{target:{value:'Sample User'}});
    fireEvent.click(screen.getByLabelText('Permission'));
    fireEvent.click(button);
    expect(await screen.findByRole('alert')).toHaveTextContent('not confirmed');
    expect(screen.queryByText(/secret-value/)).toBeNull();
    expect(button).toBeEnabled();
});

test('the original preview shows a name but never mirrors a number typed into the name field', async () => {
    const {container} = render(<RentalCardEntry form={form}/>);
    await screen.findByText('Verify card');
    const name = screen.getByLabelText('Cardholder name');
    const preview = container.querySelector('.rental-card-image');
    fireEvent.change(name, {target:{value:'Sample Renter'}});
    expect(preview).toHaveTextContent(/Sample Renter/i);
    fireEvent.change(name, {target:{value:'12345678'}});
    expect(preview).not.toHaveTextContent('12345678');
});
