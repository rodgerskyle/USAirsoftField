import React from 'react';
import { render, fireEvent, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { runTransaction } from 'firebase/database';
import { requestStaffFieldTool } from '../../constants/fieldStaffApi';
import { hostedRentalsEnabled } from './rentalCardProvider';
import { armoryFieldDay } from './utils/armoryQueue';
import { standardItems, packageContents } from './StandardPackage';
import RentalPickupQueue from './RentalPickupQueue';

jest.mock('../../constants/fieldStaffApi');
jest.mock('../../Firebase', () => ({ withFirebase: Component => Component }));
jest.mock('./rentalCardProvider', () => ({ hostedRentalsEnabled:jest.fn() }));
jest.mock('firebase/database', () => ({
    runTransaction:jest.fn(), serverTimestamp:()=>Date.now(),
    onValue:()=>()=>{}, child:jest.fn(),
}));

const inventory = ['Full Face Mask','M4 Magazine','M4 Rental w/ battery','Condor Vest','9.6v Battery'].map((label,i)=>
    ({label, value:'type-'+i, cost:10, stock:0, max:4}));
const guest='guest:'+'c'.repeat(64);
const member='member-test-123';
const proof={status:'signed',ref:'proof-id',signedAt:Date.now()-60000,expiresAt:Date.now()+86400000};
function renderDesk({playerId=guest, options=inventory, waiver=proof, player={}, forms=[], overwrite}={}) {
    const date = armoryFieldDay();
    const arrival = {date,playerId,displayName:'Sample',rentalPackage:'standard',checkedInAt:new Date().toISOString(),...player};
    const queue = {date,players:[arrival],admitted:[],issued:[]};
    let desk={group:{},options};
    runTransaction.mockImplementation(async (_,apply)=>{
        const next=apply(desk);
        if (next) desk=next;
        return {committed:Boolean(next),snapshot:{child:path=>({val:()=>path.split('/').reduce((obj,key)=>obj?.[key],desk)})}};
    });
    requestStaffFieldTool.mockImplementation(async (_fb,uid,path,init)=>{
        if (path.startsWith('/api/rental-groups?')) return {...queue};
        if (path==='/api/rental-waivers') {
            overwrite?.(queue);
            return {proofs:[waiver]};
        }
        if (path==='/api/rental-pickups' && init.body.action==='handOut') {
            const receipt={...init.body,handedOutAt:new Date().toISOString()};
            queue.issued=[receipt];queue.players=[];
            return receipt;
        }
        throw new Error('Unexpected request');
    });
    render(<MemoryRouter future={{v7_startTransition:true,v7_relativeSplatPath:true}}>
        <RentalPickupQueue firebase={{rentals:()=> 'rentals'}} uid="desk-user" isAdmin rentalForms={forms}
            rentalOptions={options} birthdayHolds={{}} />
    </MemoryRouter>);
    return {queue,data:()=>desk,arrival};
}

beforeEach(()=>{
    jest.spyOn(window,'confirm').mockReturnValue(true);
    hostedRentalsEnabled.mockReturnValue(false);
    runTransaction.mockReset();requestStaffFieldTool.mockReset();
});
afterEach(()=>jest.restoreAllMocks());

async function enterNumbers(){
    fireEvent.click(await screen.findByRole('button',{name:'Assign package'}));
    expect(screen.getByText(packageContents)).toBeVisible();
    const submit=screen.getByRole('button',{name:'Confirm handout to Sample'});
    const inputs=screen.getAllByRole('textbox');
    for(const [i,name] of ['Rental gun #','Vest #','Mask #','Receipt #'].entries()){
        const input=screen.getByLabelText(name);
        expect(inputs).toContain(input);
        fireEvent.change(input,{target:{value:['G2','V5','M8','POS-72'][i]}});
        fireEvent.keyDown(input,{key:'Enter'});
    }
    expect(window.confirm).not.toHaveBeenCalled();
    expect(submit).toBeDisabled();
    fireEvent.click(screen.getByLabelText(/verified the deposit hold/));
    return submit;
}

test.each([guest,member])('reserves and issues exactly one numbered package on a signed visit %s', async playerId=>{
    const {queue,data,arrival}=renderDesk({playerId});
    const submit=await enterNumbers();
    window.confirm.mockReturnValueOnce(false);
    fireEvent.click(submit);
    expect(runTransaction).not.toHaveBeenCalled();
    expect(window.confirm).toHaveBeenCalledWith(expect.stringMatching(/Gun #G2[\s\S]*Vest #V5 with 2 magazines and a loader[\s\S]*Mask #M8/));
    fireEvent.click(submit);fireEvent.click(submit);
    await screen.findByText(/Sample has their gear/);
    expect(queue.issued).toHaveLength(1);
    const saved=data().group[0], person=saved.participants[0];
    expect(queue.issued[0]).toMatchObject({playerId,checkedInAt:arrival.checkedInAt,formKey:'0',createRequestId:saved.createRequestId});
    expect(person.armoryAdmission).toMatchObject({playerId,date:arrival.date,checkedInAt:arrival.checkedInAt});
    expect(person.waiverProof).toMatchObject(proof);
    expect(saved.depositHold).toMatchObject({confirmedBy:'desk-user',reference:'POS-72'});
    expect(Object.values(person.rentals).map(item=>[item.label,item.number])).toEqual([
        ['M4 Rental w/ battery','G2'],['Condor Vest','V5'],['Full Face Mask','M8'],
    ]);
    expect(Object.values(data().options).map(item=>item.stock)).toEqual([1,0,1,1,0]);
    expect(Object.keys(saved.gearHistory)).toHaveLength(1);
});

test('a mismatched or missing catalog item cannot silently replace the standard kit',()=>{
    expect(standardItems([...inventory,{label:'Rental gun',value:'other'}])).toEqual([]);
    expect(standardItems(inventory.filter(item=>!item.label.includes('Vest')))).toEqual([]);
    expect(standardItems(inventory.map(item=>({...item,value:'same'})))).toEqual([]);
});

test('a withdrawn package cannot be handed out after the screen loads',async()=>{
    renderDesk({overwrite:q=>{q.players=[];}});
    fireEvent.click(await enterNumbers());
    await waitFor(()=>expect(screen.getAllByText(/package request changed/i).length).toBeGreaterThan(0));
    expect(runTransaction).not.toHaveBeenCalled();
});

test('the armory waits for a current waiver before reserving or issuing',async()=>{
    renderDesk({waiver:{status:'expired'}});
    fireEvent.click(await enterNumbers());
    await waitFor(()=>expect(screen.getAllByText(/current signed waiver needed/i).length).toBeGreaterThan(0));
    expect(runTransaction).not.toHaveBeenCalled();
});

test('changing a receipt requires new verification and stock limits are respected',async()=>{
    const options=inventory.map(o=>o.label==='Condor Vest'?{...o,stock:o.max}:o);
    renderDesk({options});
    const submit=await enterNumbers();
    expect(submit).toBeDisabled();
    expect(screen.getByText(/Condor Vest is unavailable/)).toBeVisible();
    fireEvent.change(screen.getByLabelText('Receipt #'),{target:{value:'Receipt-73'}});
    expect(screen.getByLabelText(/verified the deposit hold/)).not.toBeChecked();
    expect(runTransaction).not.toHaveBeenCalled();
});

test('hosted card verification continues through the protected rental setup',async()=>{
    hostedRentalsEnabled.mockReturnValue(true);
    renderDesk();
    expect(await screen.findByRole('link',{name:'Assign gear'})).toBeVisible();
    expect(screen.queryByRole('button',{name:'Assign package'})).toBeNull();
    expect(screen.getByText(packageContents)).toBeVisible();
});

test('a pre-existing form opens for review instead of a second booking',async()=>{
    renderDesk({forms:[{key:'7',complete:false,name:'Draft',walkOnCheckIn:{date:armoryFieldDay(),playerId:guest}}]});
    expect(await screen.findByRole('link',{name:'Finish rental setup'})).toBeVisible();
    expect(screen.queryByRole('button',{name:'Assign package'})).toBeNull();
});

test('an active form with partial gear is highlighted, never replaced or auto-issued',async()=>{
    const form={key:'9',createRequestId:'active-partial',armoryVersion:1,activatedAt:Date.now(),complete:true,
        walkOnCheckIn:{date:armoryFieldDay(),playerId:guest},
        participants:[{ref:guest,name:'Sample',date:armoryFieldDay(),waiverProof:proof,
            rentals:[{id:'single',value:'type-0',label:'Full Face Mask',number:''}]}]};
    renderDesk({forms:[form]});
    expect(await screen.findByText(/existing rental differs from the package/)).toBeVisible();
    expect(screen.queryByRole('button',{name:'Assign package'})).toBeNull();
    expect(runTransaction).not.toHaveBeenCalled();
});

test('a number in use is caught before a second reservation is made',async()=>{
    const form={key:'7',createRequestId:'other',armoryVersion:1,activatedAt:Date.now(),complete:true,
        participants:[{ref:'other-member',name:'Another person',date:armoryFieldDay(),waiverProof:proof,
            armoryIssuedAt:Date.now(),rentals:[{id:'unit',value:'type-2',label:'M4 Rental w/ battery',number:'g2',issuedAt:Date.now()}]}]};
    renderDesk({forms:[form]});
    fireEvent.click(await enterNumbers());
    expect(await screen.findByText(/already issued on an open form/)).toBeVisible();
    expect(runTransaction).not.toHaveBeenCalled();
});
