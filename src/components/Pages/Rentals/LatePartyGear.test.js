import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import LatePartyGear, { LatePartyGearEditor } from './LatePartyGear';
import { requestStaffFieldTool } from '../../constants/fieldStaffApi';
import { assignLatePartyRental, latePartyGearOptions } from './utils/latePartyRental';

jest.mock('../../constants/fieldStaffApi', () => ({requestStaffFieldTool: jest.fn()}));

jest.mock('./utils/latePartyRental', () => ({
    assignLatePartyRental: jest.fn(),
    latePartyGearOptions: jest.fn(),
}));

const cap = quantity => [{value:'mask', label:'Mask', quantity}];
const player = {displayName:'Casey', groupId:'party', groupEntryId:'guest', date:'2026-12-06'};
const form = {name:'Brown birthday', checkInGroup:{id:'party', name:'Brown birthday'}};
function setup() {
    const props = {player, form, uid:'staff', firebase:{}, rentalForms:[form], rentalOptions:[], birthdayHolds:{},
        onVerifyAdmission:jest.fn().mockResolvedValue({...player, checkedInAt:123}), onAssigned:jest.fn(), onCancel:jest.fn()};
    const view=render(<LatePartyGear {...props}/>);
    fireEvent.click(screen.getByRole('checkbox', {name:'Mask'}));
    return {props,view,submit:screen.getByRole('button', {name:'Assign to Casey'})};
}

beforeEach(() => {
    jest.clearAllMocks();
    jest.spyOn(window,'confirm').mockReturnValue(true);
    latePartyGearOptions.mockReturnValue(cap(2));
});
afterEach(() => jest.restoreAllMocks());

test('confirms the party, player and quantities before verifying the admission or changing the rental', async () => {
    let finish;
    assignLatePartyRental.mockImplementationOnce(() => new Promise(resolve => { finish=resolve; }));
    const {props,submit}=setup();
    fireEvent.click(screen.getByRole('button',{name:'Add one Mask'}));
    expect(screen.getByRole('button',{name:'Add one Mask'})).toBeDisabled();

    window.confirm.mockReturnValueOnce(false);
    fireEvent.click(submit);
    expect(window.confirm).toHaveBeenCalledWith(expect.stringMatching(/Casey.*Brown birthday[\s\S]*2 × Mask/));
    expect(props.onVerifyAdmission).not.toHaveBeenCalled();
    expect(assignLatePartyRental).not.toHaveBeenCalled();

    fireEvent.click(submit);
    fireEvent.click(submit);
    await waitFor(() => expect(assignLatePartyRental).toHaveBeenCalledTimes(1));
    expect(assignLatePartyRental).toHaveBeenCalledWith({
        firebase:props.firebase, uid:props.uid, player:{...player, checkedInAt:123}, form,
        birthdayHolds:{}, selections:[{value:'mask', quantity:2}],
    });
    expect(props.onAssigned).not.toHaveBeenCalled();
    finish();
    await waitFor(() => expect(props.onAssigned).toHaveBeenCalledTimes(1));
});

test('requires a new selection if the item runs out and can recover from a changed admission', async () => {
    const {view,props,submit}=setup();
    latePartyGearOptions.mockReturnValue(cap(0));
    view.rerender(<LatePartyGear {...props}/>);
    expect(submit).toBeDisabled();
    fireEvent.click(screen.getByRole('button',{name:'Clear choices'}));
    expect(screen.getByRole('checkbox',{name:'Mask'})).toBeDisabled();
    latePartyGearOptions.mockReturnValue(cap(1));
    view.rerender(<LatePartyGear {...props}/>);
    fireEvent.click(screen.getByRole('checkbox',{name:'Mask'}));
    props.onVerifyAdmission.mockRejectedValueOnce(new Error('The player’s check-in changed.'));
    fireEvent.click(submit);
    expect(await screen.findByRole('alert')).toHaveTextContent('check-in changed');
    expect(assignLatePartyRental).not.toHaveBeenCalled();
    expect(submit).toBeEnabled();
    fireEvent.click(screen.getByRole('button',{name:'Cancel'}));
    expect(props.onCancel).toHaveBeenCalledTimes(1);
});


test('assigns a late player from the signed waiver picker on a manually created party rental', async () => {
    const manual = {key: '1', name: 'Brown party', createRequestId: 'original', complete: true};
    const onOpenPickup = jest.fn();
    requestStaffFieldTool.mockResolvedValueOnce({matches: [{ref: 'waiver-17', name: 'Casey', signedAt: 1000}]});
    render(<LatePartyGearEditor firebase={{}} uid="staff" form={manual} onOpenPickup={onOpenPickup}/>);
    fireEvent.click(screen.getByRole('button', {name: 'Assign late arrival'}));
    fireEvent.change(screen.getByRole('textbox', {name: 'Participant name or waiver reference'}), {target: {value: 'Casey'}});
    fireEvent.click(screen.getByRole('button', {name: 'Find a signed waiver'}));
    fireEvent.click(await screen.findByRole('button', {name: /Casey ·/}));
    fireEvent.click(screen.getByRole('checkbox', {name: 'Mask'}));
    fireEvent.click(screen.getByRole('button', {name: 'Assign to Casey'}));
    await waitFor(() => expect(onOpenPickup).toHaveBeenCalledWith('1', 'original'));
    expect(assignLatePartyRental).toHaveBeenCalledWith(expect.objectContaining({
        form: manual, player: {displayName: 'Casey', waiverRef: 'waiver-17', isDigital: true},
    }));
});

test('matches the selected check-in against today’s admissions before assigning a scanned late guest', async () => {
    const checked = {...player, playerId: 'player-17'};
    const linked = {...form, complete: true, key: '1', checkInGroup: {...form.checkInGroup, date: checked.date}};
    const live = {...checked, checkedInAt: '2026-12-06T20:00:00Z'};
    const verifyCheckedInPlayer = jest.fn().mockResolvedValue(checked);
    requestStaffFieldTool.mockResolvedValueOnce({date: live.date, admitted: [live], players: [], issued: []});
    render(<LatePartyGearEditor firebase={{}} uid="staff" form={linked} checkedInPlayer={checked}
        verifyCheckedInPlayer={verifyCheckedInPlayer}/>);
    fireEvent.click(screen.getByRole('button', {name: 'Assign late arrival'}));
    fireEvent.click(screen.getByRole('checkbox', {name: 'Mask'}));
    fireEvent.click(screen.getByRole('button', {name: 'Assign to Casey'}));
    await screen.findByText(/Gear assigned to Casey/);
    expect(verifyCheckedInPlayer).toHaveBeenCalledTimes(1);
    expect(assignLatePartyRental).toHaveBeenCalledWith(expect.objectContaining({form: linked, player: live}));
});
