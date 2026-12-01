import React from 'react';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import BirthdayHoldBoard from './BirthdayHoldBoard';
import { releaseBirthdayHold } from './utils/birthdayHolds';

jest.mock('./utils/birthdayHolds', () => ({releaseBirthdayHold: jest.fn()}));

const now = Date.parse('2026-12-06T00:00:00Z'); // Saturday afternoon in Anderson.
const hold = { bookingId:'cal1', groupId:'party1', title:'Alex’s birthday', revision:'v1',
    start:'2026-12-06T00:30:00Z', end:'2026-12-06T02:00:00Z',
    items:[{value:'mask', label:'Mask', requested:7, quantity:5, claimed:3}] };
const form = { key:'2', createRequestId:'open2', armoryVersion:1, birthdayHoldId:'cal1',
    participants:{ a:{ rentals:[{value:'mask', number:'M02', issuedAt:now - 60000}] } },
    available:[{value:'mask', id:'available'}] };
const receipt = { key:'1', createRequestId:'closed1', birthdayHoldId:'cal1', armoryVersion:1,
    participants:{ a:{ rentals:[{value:'mask', number:'M01', issuedAt:now - 90000, returnedAt:now - 5000, checked:true}] } } };
const firebase = {rentals:()=>'rentals'};
const view = (changes={}) => <MemoryRouter future={{v7_startTransition:true,v7_relativeSplatPath:true}}>
    <BirthdayHoldBoard firebase={firebase} isAdmin={false} availabilityTime={now} rentalForms={[form]}
        archivedForms={[receipt]} birthdayHolds={{cal1:hold}} {...changes}/>
</MemoryRouter>;
afterEach(() => jest.clearAllMocks());

test('uses the Pacific field day, sorts party times and counts unclaimed, allocated, and issued equipment separately', () => {
    const tomorrow = {...hold, bookingId:'tomorrow', title:'Sunday party', start:'2026-12-06T08:00:00Z',end:'2026-12-06T12:00:00Z'};
    const morning = {...hold, bookingId:'morning', title:'Morning party', groupId:'other',start:'2026-12-05T16:00:00Z',end:'2026-12-05T18:00:00Z'};
    render(view({birthdayHolds:{cal1:hold,tomorrow,morning}}));
    expect(screen.getAllByRole('article').map(article => within(article).getByRole('heading').textContent))
        .toEqual(['Morning party','Alex’s birthday']);
    const party = within(screen.getByRole('article',{name:hold.title}));
    const equipment = within(party.getByRole('row',{name:/Mask/}));
    expect(equipment.getAllByRole('cell').map(cell => cell.textContent)).toEqual(['7','5','2 (1 still out)','2','3']);
    expect(party.getByText('Short 2')).toBeVisible();
    expect(party.getByRole('link',{name:'Open booking'})).toHaveAttribute('href','/dashboard/birthday?bookingId=cal1');
    expect(party.getByRole('link',{name:'Open rental form'}).getAttribute('href')).toContain('instance=open2');
    const ended = within(screen.getByRole('article',{name:'Morning party'}));
    expect(ended.queryByRole('button',{name:'Release unallocated hold'})).toBeNull();
});

test('uses reviewed quantities for release and allows a retry after a failure', async () => {
    const page = render(view());
    fireEvent.click(screen.getByRole('button',{name:'Release unallocated hold'}));
    const revised = {...hold, items:[{...hold.items[0],claimed:4}]};
    page.rerender(view({birthdayHolds:{cal1:revised}}));
    expect(screen.queryByRole('button',{name:'Confirm release'})).toBeNull();
    fireEvent.click(screen.getByRole('button',{name:'Release unallocated hold'}));
    expect(screen.getByText(/Release 1 unallocated unit/)).toBeVisible();
    releaseBirthdayHold.mockRejectedValueOnce(new Error('Connection interrupted')).mockResolvedValueOnce({});
    fireEvent.click(screen.getByRole('button',{name:'Confirm release'}));
    expect(await screen.findByRole('alert')).toHaveTextContent('Connection interrupted');
    fireEvent.click(screen.getByRole('button',{name:'Confirm release'}));
    await waitFor(()=>expect(screen.getByRole('status')).toHaveTextContent('Released the unused birthday hold'));
    expect(releaseBirthdayHold).toHaveBeenCalledWith('rentals','cal1','v1',expect.any(Function));
    const validateReview = releaseBirthdayHold.mock.calls[0][3];
    expect(() => validateReview({birthdayHolds:{cal1:hold}})).toThrow(/confirm again/);
});

test('does not count another booking or a replayed active receipt as an extra pickup', () => {
    const tagged = {...form, birthdayHoldId:'cal2', checkInGroup:{id:'party1',date:'2026-12-05'}};
    render(view({rentalForms:[form,tagged], archivedForms:[{...receipt,createRequestId:'open2'}]}));
    const equipment = within(screen.getByRole('row',{name:/Mask/}));
    expect(equipment.getAllByRole('cell').map(cell => cell.textContent)).toEqual(['7','5','1','2','3']);
});

test('pending and failed reads do not claim there are no holds', () => {
    const page = render(view({holdsPending:true,birthdayHolds:null}));
    expect(screen.getByRole('status')).toHaveTextContent('Loading birthday holds');
    page.rerender(view({holdsError:'Access denied'}));
    expect(screen.getByRole('alert')).toHaveTextContent('Couldn’t load birthday holds');
    expect(screen.queryByText('No birthday holds scheduled today.')).toBeNull();
});

test('a recreated hold excludes earlier receipts and extra gear outside its claim', () => {
    const current = {...hold, instance:'new'};
    const claimed = {...form, birthdayHoldInstance:'new', birthdayClaims:[{value:'mask',quantity:1}]};
    const first = {...receipt, birthdayHoldInstance:'old', birthdayClaims:[{value:'mask',quantity:1}]};
    render(view({birthdayHolds:{cal1:current},rentalForms:[claimed],archivedForms:[first]}));
    expect(within(screen.getByRole('row',{name:/Mask/})).getAllByRole('cell').map(cell => cell.textContent))
        .toEqual(['7','5','1','2','2']);
});
