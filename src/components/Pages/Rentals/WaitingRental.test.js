import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { runTransaction } from 'firebase/database';
import { requestStaffFieldTool } from '../../constants/fieldStaffApi';
import { armoryFieldDay } from './utils/armoryQueue';
import { needsRentalIntake, rentalPickupProgress } from './utils/rentalActivation';
import RentalPickupQueue from './RentalPickupQueue';

jest.mock('../../constants/fieldStaffApi');
jest.mock('../../Firebase',()=>({withFirebase:Component=>Component}));
jest.mock('firebase/database',()=>({
    runTransaction:jest.fn(), serverTimestamp:()=>Date.now(), onValue:()=>()=>{}, child:jest.fn(),
}));
const date=armoryFieldDay();
const uid='armory-staff';
const firebase={auth:{currentUser:{uid}},rentals:()=> 'desk'};
const playerId='guest:'+'e'.repeat(64);
const checkedInAt=new Date().toISOString();
const admission={date,playerId,checkedInAt};
const row={...admission,displayName:'River',rentalPackage:'standard'};
const proof={status:'signed',ref:'proof',signedAt:Date.now()-60000,expiresAt:Date.now()+86400000};
const items=['Rental gun','Vest','Mask'].map((label,i)=>({label,id:'item'+i,value:'type'+i,number:''}));
const person={name:'River',ref:playerId,date,waiverProof:proof,rentals:items};
const form={name:'River rental',complete:true,armoryVersion:1,activatedAt:12345,transaction:'R35',
    size:1,createRequestId:'initial',playDate:date,walkOnCheckIn:admission,participants:{3:person}};
const remove=()=>screen.findByRole('button',{name:'Remove River from Waiting'});
function setup({saved, pending=[row], fail=false}={}) {
    let desk={group:saved?{8:saved}:{},options:items.map(({label,value})=>({label,value,max:20,stock:saved?1:0}))};
    const data={date,players:pending,issued:[],admitted:[admission]};
    const writes=[];
    runTransaction.mockImplementation(async (ref,update)=>{
        expect(ref).toBe('desk');
        const next=update(desk);
        if (next) desk=next;
        return {committed:Boolean(next),snapshot:{exists:()=>true,val:()=>desk}};
    });
    requestStaffFieldTool.mockImplementation(async (_firebase,_uid,path,options)=>{
        if (path.startsWith('/api/rental-groups?')) return {...data};
        if (path==='/api/rental-waivers') return {proofs:[proof]};
        const {body}=options;
        writes.push(body);
        if (fail || body.action!=='removeWaiting') throw new Error('Desk offline');
        data.players=data.players.filter(p=>p.playerId!==body.playerId);
        return {...admission,needsGear:false};
    });
    const view=()=> <MemoryRouter><RentalPickupQueue firebase={firebase} uid={uid} isAdmin
        rentalForms={Object.entries(desk.group).map(([key,item])=>({...item,key}))}
        rentalOptions={desk.options} birthdayHolds={{}} /></MemoryRouter>;
    const ui=render(view());
    return {writes,data,db:()=>desk,update:()=>ui.rerender(view())};
}

beforeEach(()=>{
    jest.spyOn(window,'confirm').mockReturnValue(true);
    requestStaffFieldTool.mockReset();
    runTransaction.mockReset();
});
afterEach(()=>jest.restoreAllMocks());

test('cancel keeps the request, confirm removes only that exact arrival even on a double click',async()=>{
    const {writes}=setup({pending:[row,{...row,displayName:'Other',playerId:'a-member-123'}]});
    const button=await remove();
    window.confirm.mockReturnValueOnce(false);
    fireEvent.click(button);
    expect(writes).toEqual([]);
    fireEvent.click(button);fireEvent.click(button);
    await screen.findByText(/River removed from Waiting/);
    expect(writes).toEqual([{...admission,action:'removeWaiting',rentalPackage:'standard',groupEntryId:null,requestedGear:null}]);
    expect(runTransaction).not.toHaveBeenCalled();
    expect(screen.getByRole('button',{name:'Waiting 1'})).toBeVisible();
    expect(screen.getByText('Other')).toBeVisible();
    expect(screen.queryByText('River')).toBeNull();
});
test('a newer package, changed visit, or recorded handout blocks stale removal before stock changes',async()=>{
    const {writes,data}=setup({saved:form});
    const button=await remove();
    data.players=[{...row,rentalPackage:null}];
    data.issued=[{...admission,handedOutAt:new Date().toISOString()}];
    fireEvent.click(button);
    await screen.findByText(/This pickup changed/);
    expect(runTransaction).not.toHaveBeenCalled();
    expect(writes).toEqual([]);
    await waitFor(()=>expect(screen.queryByRole('button',{name:/Remove River/})).toBeNull());
});
test('removing an assigned reservation keeps the form and allows the same visit to request a fresh package',async()=>{
    const {db,writes,update,data}=setup({saved:form});
    const button=await remove();
    fireEvent.click(button);
    await screen.findByText(/River removed from Waiting/);
    expect(window.confirm).toHaveBeenCalledWith(expect.stringMatching(/River[\s\S]*Rental gun[\s\S]*Vest[\s\S]*Mask[\s\S]*payment/));
    expect(db().options.map(o=>o.stock)).toEqual([0,0,0]);
    expect(db().group[8]).toMatchObject({transaction:'R35',complete:true,walkOnCheckIn:admission});
    expect(needsRentalIntake(db().group[8])).toBe(false);
    expect(rentalPickupProgress(db().group[8])).toEqual({ready:0,pending:0});
    expect(writes).toHaveLength(1);
    update();
    await screen.findByRole('button',{name:'Waiting 0'});
    data.players=[row];
    fireEvent.click(screen.getByRole('button',{name:'Refresh pickups'}));
    fireEvent.click(await screen.findByRole('button',{name:'Assign gear'}));
    fireEvent.click(await screen.findByRole('button',{name:'Assign to River'}));
    await screen.findByText(/Gear assigned to River/);
    expect(db().options.map(o=>o.stock)).toEqual([1,1,1]);
    expect(Object.keys(db().group)).toEqual(['8']);
    expect(db().group[8].participants[3].rentals).toHaveLength(3);
    expect(Object.keys(db().group[8].participants[3].waitingReleases)).toHaveLength(1);
});
test('a standalone unissued form needs only an inventory transaction and stays available for records',async()=>{
    const {db,writes,update}=setup({saved:{...form,walkOnCheckIn:null,participants:[{...person,ref:'manual'}]},pending:[]});
    fireEvent.click(await remove());
    await screen.findByText(/River removed from Waiting/);
    update();
    expect(db().group[8].transaction).toBe('R35');
    expect(writes).toEqual([]);
    await screen.findByRole('button',{name:'Waiting 0'});
});
test('a failed stock change never removes the waiting request',async()=>{
    const {writes,db}=setup({saved:form});
    runTransaction.mockResolvedValueOnce({committed:false});
    fireEvent.click(await remove());
    await screen.findByRole('alert');
    expect(writes).toEqual([]);
    expect(db().options.map(o=>o.stock)).toEqual([1,1,1]);
    expect(await remove()).toBeEnabled();
});
test('a draft releases only the requested items and reports an interrupted request removal',async()=>{
    const draft={...form,complete:false,available:items,participants:[{name:'River',ref:playerId,date,
        requestedItems:[{value:'type2',quantity:1}]}]};
    const {db}=setup({saved:draft,fail:true});
    fireEvent.click(await remove());
    await screen.findByText(/Gear was released and the form was kept/);
    expect(db().options.map(o=>o.stock)).toEqual([1,1,0]);
    expect(db().group[8]).toMatchObject({transaction:'R35',complete:false});
    expect(screen.queryByText(/River removed from Waiting/)).toBeNull();
});
test('there is no removal action for issued gear',async()=>{
    const issued={...person,armoryIssuedAt:Date.now(),rentals:items.map(item=>({...item,issuedAt:Date.now(),number:'N1'}))};
    setup({saved:{...form,participants:[issued]}});
    fireEvent.click(await screen.findByRole('button',{name:'Picked up 1'}));
    await screen.findByRole('button',{name:'Swap or return gear'});
    expect(screen.queryByRole('button',{name:/from Waiting/})).toBeNull();
});
