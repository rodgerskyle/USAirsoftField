import React, { useState } from 'react';
import { render, screen, fireEvent, within } from '@testing-library/react';
import { runTransaction } from 'firebase/database';
import { QuickGearDesk } from './QuickGearDesk';

jest.mock('firebase/database', () => ({ serverTimestamp: () => Date.now(), runTransaction: jest.fn() }));
jest.mock('../StaffCardScanner', () => ({
    StaffCardScanner: ({ onScan, parseEquipmentTag }) => <button type="button" onClick={() => onScan(parseEquipmentTag('27', 'code_128'))}>Fixture camera</button>,
}));

test('staff can swap a broken unit, then return all remaining gear while the party stays open', async () => {
    const confirm = jest.spyOn(window, 'confirm').mockReturnValueOnce(false).mockReturnValue(true);
    const firebase = { rentals: () => 'rentals' };
    const rentals = ['14', '15'].map(number => ({ value: 'mask', label: 'Mask', id: number, number, checked: false }));
    let desk = { group: { 0: {name: 'Birthday', createRequestId: 'demo', participants: [{name:'Avery', ref:'one', rentals}], cc:{ last4:'1234' }} },
        options: [{value:'mask', stock:2, max:4}] };
    function Fixture() {
        const [form, setForm] = useState(desk.group[0]);
        runTransaction.mockImplementation(async (ref, fn) => {
            desk = fn(desk);
            setForm(desk.group[0]);
            return { committed:true };
        });
        return <QuickGearDesk form={{ ...form, key:'0' }} firebase={firebase} />;
    }
    render(<Fixture />);
    const unit = screen.getByText(/Mask #14/).closest('li');
    fireEvent.click(within(unit).getByRole('button', {name:'Swap'}));
    fireEvent.click(screen.getByRole('button', {name:'Fixture camera'}));
    expect(screen.getByLabelText('Replacement equipment number')).toHaveValue('27');
    expect(screen.getByRole('button', {name:'Save swap'})).toBeDisabled();
    fireEvent.change(screen.getByLabelText('What is wrong with Mask #14?'), {target:{value:'Strap buckle broke'}});
    fireEvent.click(screen.getByRole('button', {name:'Save swap'}));
    expect(confirm).toHaveBeenCalledWith(expect.stringMatching(/Avery[\s\S]*Mask #14 → #27[\s\S]*Hold #14 for inspection[\s\S]*Strap buckle broke/));
    expect(runTransaction).not.toHaveBeenCalled();
    expect(screen.getByLabelText('Replacement equipment number')).toHaveValue('27');
    fireEvent.click(screen.getByRole('button', {name:'Save swap'}));
    expect(await screen.findByText('Mask #14 swapped for #27. Original item held for inspection.')).toBeVisible();
    expect(screen.getByText('2 picked up · 0 awaiting pickup · 0 returned')).toBeVisible();
    fireEvent.click(screen.getByRole('button', {name:'Return all 2 outstanding items'}));
    expect(screen.getByText(/Record these 2 items as returned/)).toBeVisible();
    expect(screen.getByText('Avery · Mask #27')).toBeVisible();
    fireEvent.click(screen.getByRole('button', {name:'Cancel'}));
    expect(runTransaction).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole('button', {name:'Return all 2 outstanding items'}));
    fireEvent.click(screen.getByRole('button', {name:'Confirm return'}));
    expect(await screen.findByText('0 picked up · 0 awaiting pickup · 2 returned')).toBeVisible();
    expect(desk.group[0].cc).toEqual({last4:'1234'});
    expect(desk.options[0].stock).toBe(1);
    expect(Object.values(desk.options[0].repairHolds)[0]).toMatchObject({number:'14', reason:'Strap buckle broke'});
    fireEvent.click(screen.getByText('Equipment history'));
    expect(screen.getByText(/sent for inspection.*Strap buckle broke/)).toBeVisible();
});

test('a single-renter view only offers swaps and returns for that player’s collected items', () => {
    const unit = (id, issued, checked=false) => ({
        id, value:'mask', label:'Mask', number:id, ...(issued && {issuedAt:1700000000000}), checked,
    });
    const form = {key:'0', complete:true, armoryVersion:1, participants:{
        first:{name:'Avery', rentals:[unit('A1',true),unit('A2',false),unit('A3',true,true)]},
        second:{name:'Toby', rentals:[unit('T4',true)]},
    }, gearHistory:{other:{action:'return',at:1,items:[{name:'Toby',label:'Mask',from:'T4'}]}}};
    render(<QuickGearDesk form={form} firebase={{}} personKey="first" />);
    expect(screen.getByText('1 picked up · 1 awaiting pickup · 1 returned')).toBeVisible();
    expect(screen.getAllByRole('button', {name:'Swap'})).toHaveLength(1);
    expect(screen.getAllByRole('button', {name:'Return'})).toHaveLength(1);
    expect(within(screen.getByText('Awaiting pickup').closest('li')).queryByRole('button')).toBeNull();
    expect(within(screen.getByText('Returned').closest('li')).queryByRole('button')).toBeNull();
    expect(screen.queryByText(/Toby|T4|Equipment history|Return all/)).toBeNull();
});

afterEach(() => jest.restoreAllMocks());

test('one player can return their set without returning anyone else’s gear', () => {
    const unit = number => ({id:number, value:'mask', label:'Mask', number, issuedAt:1700000000000});
    const form = {key:'0', complete:true, armoryVersion:1, participants:[
        {name:'Avery', rentals:[unit('12'), unit('112')]}, {name:'Lee', rentals:[unit('31')]},
    ]};
    render(<QuickGearDesk form={form} firebase={{}} initialTag="12" />);
    expect(screen.getByText(/Mask #12/)).toBeVisible();
    expect(screen.queryByText(/Mask #112/)).toBeNull();
    expect(screen.queryByText('Return 2 items for Avery')).toBeNull();
    fireEvent.click(screen.getByText('Show all gear'));
    fireEvent.click(screen.getByText('Return 2 items for Avery'));
    expect(screen.getByText('Avery · Mask #112')).toBeVisible();
    expect(screen.queryByText(/Lee/)).toBeNull();
    expect(screen.getByRole('button', {name:'Confirm return'})).toBeVisible();
});

function hostedDesk() {
    let desk = {group:{0:{name:'Party',createRequestId:'demo',size:1,complete:true,hostedCardVersion:1,
        participants:[{name:'Lee',ref:'lee',armoryIssuedAt:1000,rentals:[
            {value:'mask',id:'mask1',label:'Mask',number:'14',issuedAt:1000}
        ]}]}},options:[{value:'mask',stock:1,max:4}]};
    function Fixture() {
        const [form, setForm] = useState(desk.group[0]);
        runTransaction.mockImplementation(async (_, apply) => {
            desk = apply(desk);
            setForm(desk.group[0]);
            return {committed:true};
        });
        return <QuickGearDesk form={{ ...form, key:'0' }} firebase={{rentals:()=> 'rentals'}} />;
    }
    render(<Fixture/>);
    return () => desk;
}

test('staff can report a missing item, then return it if found without ending the review', async () => {
    const desk = hostedDesk();
    fireEvent.click(screen.getByText('Return or report'));
    expect(screen.getByText('Confirm return')).toBeDisabled();
    fireEvent.click(screen.getByLabelText(/Missing · keep checked out/));
    expect(screen.getByText('Report missing')).toBeDisabled();
    fireEvent.change(screen.getByLabelText('Missing item note'),{target:{value:'Not found at dropoff'}});
    fireEvent.click(screen.getByText('Report missing'));
    fireEvent.click(await screen.findByText('Return found item'));
    expect(desk().group[0].rentalIssue.kind).toBe('missing');
    expect(desk().options[0].stock).toBe(1);
    expect(screen.queryByLabelText(/Missing · keep checked out/)).toBeNull();
    fireEvent.click(screen.getByLabelText('In hand, no damage'));
    fireEvent.click(screen.getByText('Confirm return'));
    expect(await screen.findByText('1 item returned.')).toBeVisible();
    expect(desk().group[0].rentalIssue.kind).toBe('missing');
    expect(desk().group[0].cardCleanupRequested).toBeUndefined();
});

test.each(['Swap','Return or report'])('%s opens damage review and keeps the unit held for inspection',async (action)=>{
    const desk = hostedDesk();
    jest.spyOn(window,'confirm').mockReturnValue(true);
    fireEvent.click(screen.getByText(action));
    if (action==='Swap') fireEvent.click(screen.getByText('Fixture camera'));
    fireEvent.click(screen.getByLabelText('In hand, damaged'));
    fireEvent.change(screen.getByLabelText('What is wrong with Mask #14?'),{target:{value:'Cracked lens'}});
    fireEvent.click(screen.getByText(action==='Swap'?'Save swap':'Return with damage'));
    expect(await screen.findByText(/Original item held for inspection|returned with damage/)).toBeVisible();
    expect(desk().group[0].rentalIssue.kind).toBe('damage');
    expect(desk().group[0].cardCleanupRequested).toBeUndefined();
    expect(Object.values(desk().options[0].repairHolds)[0].number).toBe('14');
});
