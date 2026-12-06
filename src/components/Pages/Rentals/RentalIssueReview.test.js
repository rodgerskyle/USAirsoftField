import React from 'react';
import {fireEvent, render, screen} from '@testing-library/react';
import {httpsCallable} from 'firebase/functions';
import RentalIssueReview from './RentalIssueReview';
import AuthUserContext from '../../session/context';

jest.mock('firebase/functions', () => ({httpsCallable: jest.fn()}));

const unit = {number:'13', value:'mask', gearOperation:'lost', issuedAt:1234};
const form = {
    createRequestId:'ac38f418-test',
    verifiedCard:{provider:'square', brand:'VISA', last4:'5555'},
    participants:[{rentals:[unit]}],
    rentalIssue:{status:'open', operationId:'lost'},
    issueResolutions:{past:{incidentIds:['past']}},
    gearHistory:{
        past:{condition:'damaged', items:[{label:'Past event'}]},
        damaged:{condition:'damaged', reason:'Cracked', items:[{label:'Vest',from:'31'}]},
        lost:{action:'missing', reason:'Left behind', items:[{label:'Mask', from:'13', personKey:'0', unitKey:'0',value:'mask'}]},
    },
};
const view = (rental = form, roles = {ADMIN:true}) =>
    <AuthUserContext.Provider value={{uid:'staff', roles}}>
        <RentalIssueReview form={rental} rentalKey={41} firebase={{func:'fixture'}} />
    </AuthUserContext.Provider>;
const decision = value => fireEvent.change(screen.getByRole('combobox'), {target:{value}});
const change = (name, value) => fireEvent.change(screen.getByLabelText(name), {target:{value}});
const button = () => screen.getByRole('button');
const call = jest.fn();
beforeEach(() => {
    jest.spyOn(window,'confirm').mockReturnValue(true);
    call.mockReset().mockResolvedValue({data:{resolved:true}});
    httpsCallable.mockReturnValue(call);
});
afterEach(() => jest.restoreAllMocks());

test.each([{WAIVER:true}, {ADMIN:'false'}, {ADMIN:1, STATIC:true}, {SUPER:true}])('only managers can see resolution controls or Square information', roles => {
    render(view(form,roles));
    expect(screen.queryByRole('button')).toBeNull();
    expect(screen.queryByText(/5555/)).toBeNull();
});

test('both no-charge and loss write-offs need explicit review, excluding prior resolutions', async () => {
    render(view());
    expect(screen.getByText('USAW AC38F418')).toBeTruthy();
    expect(screen.getByText('VISA •••• 5555')).toBeTruthy();
    expect(screen.queryByText(/Past event/)).toBeNull();
    expect(button().disabled).toBe(true);
    decision('no-charge');
    window.confirm.mockReturnValueOnce(false);
    fireEvent.click(button());
    expect(window.confirm.mock.calls[0][0]).toMatch(/permanently written off.*Vest #31.*Mask #13/s);
    expect(call).not.toHaveBeenCalled();
    fireEvent.click(button());
    await screen.findByText('Resolution saved');
    expect(httpsCallable).toHaveBeenCalledWith('fixture','resolveRentalIssue');
    expect(call).toHaveBeenCalledWith({key:41, createRequestId:form.createRequestId, issueId:'lost',
        decision:'no-charge', incidentIds:['damaged','lost'],
        losses:[{personKey:'0',unitKey:'0',operationId:'lost',number:'13',value:'mask'}]});
    expect(button().disabled).toBe(true);
});

test('external settlement requires distinct safe references, exact amount and renewed approval after edits', async () => {
    render(view());
    decision('settled-externally');
    change(/Exact amount/,'3.101');
    change(/Prior approval/,'OK-1');
    change(/receipt ID/,'OK-2');
    const check = screen.getByRole('checkbox');
    expect(check.disabled).toBe(true);
    change(/Exact amount/,'3.10');
    change(/receipt ID/,'ok-1');
    expect(check.disabled).toBe(true);
    change(/receipt ID/,'REF0000-0000-0000-0000');
    expect(check.disabled).toBe(true);
    change(/receipt ID/,'PAID-2');
    expect(button().disabled).toBe(true);
    fireEvent.click(check);
    change(/Exact amount/,'3.11');
    expect(button().disabled).toBe(true);
    fireEvent.click(check);
    fireEvent.click(button());
    await screen.findByText('Resolution saved');
    expect(window.confirm.mock.calls[0][0]).toContain('$3.11 already paid');
    expect(call).toHaveBeenCalledWith(expect.objectContaining({decision:'settled-externally', amountCents:311,
        approvalReference:'OK-1', settlementReference:'PAID-2'}));
    expect(call).toHaveBeenCalledTimes(1);
});

test('finding an item cancels the previous decision and removes its loss from review', async () => {
    const {rerender} = render(view());
    decision('no-charge');
    rerender(view({...form, gearHistory:{...form.gearHistory, found:{action:'return'}},
        participants:[{rentals:[{...unit, gearOperation:'found', checked:true, returnedAt:4444, stockReleased:true}]}]}));
    expect(screen.getByText(/Found and returned/)).toBeTruthy();
    expect(button().disabled).toBe(true);
    decision('no-charge');
    call.mockResolvedValueOnce({data:{}});
    fireEvent.click(button());
    await screen.findByRole('alert');
    expect(call).toHaveBeenCalledWith(expect.objectContaining({losses:[]}));
    expect(screen.getByText(/Do not collect payment again/)).toBeTruthy();
});
