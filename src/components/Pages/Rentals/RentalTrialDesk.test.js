import React from 'react';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { child, onValue } from 'firebase/database';
import { issueTrialGear, returnTrialGear } from './utils/trialGearLoans';
import RentalTrialDesk from './RentalTrialDesk';

jest.mock('firebase/database', () => ({child:jest.fn(), onValue:jest.fn()}));
jest.mock('./utils/trialGearLoans', () => ({issueTrialGear:jest.fn(), returnTrialGear:jest.fn()}));

const props = {
    uid:'staff', firebase:{rentals:() => 'rentals'},
    rentalOptions:[{value:1, label:'Mask', max:3, stock:0}], rentalForms:[], birthdayHolds:{},
};
const yesterday = Date.now() - 86400000;
const existing = {id:'loan-id', borrower:'Sam', day:'2020-01-01', issuedAt:yesterday, items:[
    {value:1,label:'Mask',number:'02'}, {value:1,label:'Mask',number:'07'},
]};

function open(loans = {}) {
    let update;
    onValue.mockImplementation((ref, next) => {
        update = data => next({val:() => data});
        update(loans);
        return () => {};
    });
    render(<RentalTrialDesk {...props}/>);
    return data => act(() => update(data));
}

beforeEach(() => {
    jest.clearAllMocks();
    jest.spyOn(window, 'confirm').mockReturnValue(true);
    child.mockImplementation((parent,path) => parent + '/' + path);
});
afterEach(() => jest.restoreAllMocks());

it('hands out a free item with a name and tag, confirms stock changes and retries the same operation after a lost response', async () => {
    issueTrialGear.mockRejectedValueOnce(new Error('Connection lost.')).mockResolvedValueOnce();
    open();
    expect(onValue.mock.calls[0][0]).toBe('rentals/trialLoans');
    const button = screen.getByRole('button',{name:'Hand out loan'});
    expect(button).toBeDisabled();
    fireEvent.change(screen.getByLabelText('Borrower name or label'),{target:{value:' Casey '}});
    fireEvent.change(screen.getByLabelText('Equipment for item 1'),{target:{value:'1'}});
    fireEvent.change(screen.getByLabelText('Number on item 1'),{target:{value:'006'}});
    window.confirm.mockReturnValueOnce(false);
    fireEvent.click(button);
    expect(issueTrialGear).not.toHaveBeenCalled();
    fireEvent.click(button);
    await screen.findByText('Connection lost.');
    fireEvent.click(button);
    await screen.findByText('Gear loaned to Casey.');
    const payload = {uid:props.uid, firebase:props.firebase, borrower:'Casey', items:[{value:1,number:'006'}], operationId:expect.any(String)};
    expect(issueTrialGear.mock.calls).toEqual([[payload],[payload]]);
    expect(issueTrialGear.mock.calls[0][0].operationId).toBe(issueTrialGear.mock.calls[1][0].operationId);
    expect(window.confirm).toHaveBeenCalledWith(expect.stringMatching(/Casey[\s\S]*Mask #006/));
    expect(button).toBeDisabled();
});

it('keeps previous-day loans visible and returns individual items or the whole reviewed loan', async () => {
    const update = open({[existing.id]:existing});
    const card = within(screen.getByRole('article',{name:'Loan to Sam'}));
    expect(card.getByText(/Still out from/)).toBeVisible();
    window.confirm.mockReturnValueOnce(false);
    fireEvent.click(card.getByRole('button',{name:'Return all 2 items'}));
    expect(returnTrialGear).not.toHaveBeenCalled();
    fireEvent.click(card.getByRole('button',{name:'Return Mask #02 from Sam'}));
    await screen.findByText('Returned Mask #02 from Sam.');
    expect(returnTrialGear).toHaveBeenCalledWith({firebase:props.firebase,uid:props.uid,loan:existing,itemKeys:['0'],operationId:expect.any(String)});
    update({[existing.id]:{...existing,items:[{...existing.items[0],returnedAt:Date.now()},existing.items[1]]}});
    expect(card.queryByRole('button',{name:'Return Mask #02 from Sam'})).not.toBeInTheDocument();
    expect(card.getByText(/1 of 2 still out/)).toBeVisible();
    expect(card.getByRole('button',{name:'Return Mask #07 from Sam'})).toBeEnabled();
    update({});
    await waitFor(() => expect(screen.getByText('All loaned gear is back.')).toBeVisible());
});
