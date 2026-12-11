import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { HelmetProvider } from 'react-helmet-async';
import { MemoryRouter } from 'react-router-dom';
import { getDownloadURL, getMetadata, listAll } from 'firebase/storage';
import { get, onValue } from 'firebase/database';
import { fieldDate } from '../utils/waiverArchive';
import { requestStaffFieldTool } from '../constants/fieldStaffApi';
import { loadWaiverSearchIndex } from '../utils/waiverArchiveSearch';
import { AuthUserContext } from '../session';
import WaiverLookup from './waiverlookup';

jest.mock('firebase/storage', () => ({ getDownloadURL: jest.fn(), getMetadata: jest.fn(), listAll: jest.fn() }));
jest.mock('firebase/database', () => ({
    get: jest.fn(), endAt: jest.fn(), endBefore: jest.fn(),
    onValue: jest.fn(), query: jest.fn(), orderByChild: jest.fn(), startAt: jest.fn(), limitToLast: jest.fn(),
}));
jest.mock('../Firebase', () => ({ withFirebase: Component => Component }));
jest.mock('../session', () => ({
    AuthUserContext: jest.requireActual('react').createContext(null), withAuthorization: () => Component => Component,
}));
jest.mock('../utils/waiverArchiveSearch');
jest.mock('../constants/fieldStaffApi');
jest.mock('./StaffCardScanner', () => ({ StaffCardScanner: () => null }));
jest.mock('@react-pdf/renderer', () => ({ pdf: jest.fn() }));

const scan = (name, age = 1000, folder = '') => {
    const filename = name + '(' + fieldDate(Date.now() - age).toFormat('M-d-yyyy:H:m:s:SSS') + ').pdf';
    return { name: filename, fullPath: 'waivers/non-members/' + folder + filename };
};

const digitalPage = records => ({
    forEach: visit => records.forEach((record, key) => visit({ key: 'id-' + key, val: () => record })),
});

function renderDesk(records = []) {
    const user = { uid: 'desk', roles: { WAIVER: true } };
    const firebase = { bannedNames: () => 'bans', digitalWaivers: () => 'digital', waiversList: () => 'paper' };
    onValue.mockImplementation((source, loaded) => {
        loaded(source === 'bans' ? { val: () => null } : digitalPage(records));
        return () => {};
    });
    render(<MemoryRouter future={{ v7_startTransition:true,v7_relativeSplatPath:true }}><HelmetProvider>
        <AuthUserContext.Provider value={user}><WaiverLookup firebase={firebase} /></AuthUserContext.Provider>
    </HelmetProvider></MemoryRouter>);
    return screen.getByRole('searchbox', { name: 'Search waivers by name' });
}

it('mixes new scans and digital records newest first, supports first and last name, and retains scanned-only mode', async () => {
    const paper = scan('José T. O’Neil');
    listAll.mockResolvedValue({ items: [paper, scan('Other Person', 4000)] });
    loadWaiverSearchIndex.mockResolvedValue([]);
    const search = renderDesk([{ name: 'Jose Oneil', timestamp: Date.now() - 3000 }]);
    await screen.findByText('Jose Oneil');
    const names = () => Array.from(document.querySelectorAll('.usa-waiver-name'), row => row.textContent);
    expect(names()).toEqual(['José T. O’Neil', 'Jose Oneil', 'Other Person']);
    fireEvent.change(search, { target: { value: 'jose   oneil' } });
    await screen.findByText('Jose Oneil');
    expect(names()).toEqual(['José T. O’Neil', 'Jose Oneil']);
    expect(screen.getByText('Scanned PDF')).toBeVisible();
    expect(screen.getByText('Review for check-in')).toBeEnabled();
    expect(requestStaffFieldTool).not.toHaveBeenCalled();
    expect(getDownloadURL).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('checkbox', { name: 'Scanned waivers only' }));
    expect(names()).toEqual(['José T. O’Neil']);
    expect(listAll).toHaveBeenCalledTimes(1);
});

it('shows new scans when returning to an open search, including dated folders with a failed sibling', async () => {
    const month = fieldDate().toFormat('yyyy-MM');
    const previous = fieldDate().minus({months:1}).toFormat('yyyy-MM');
    listAll.mockResolvedValueOnce({ items: [] })
        .mockResolvedValueOnce({ items: [], prefixes: [{ name: month }, { name: previous }, { name: 'unrelated' }] })
        .mockResolvedValueOnce({ items: [scan('Sample Guest', 1000, month + '/')] })
        .mockRejectedValueOnce(new Error('inaccessible'));
    loadWaiverSearchIndex.mockResolvedValue([]);
    const search = renderDesk();
    fireEvent.change(search, { target: { value: 'Sample Guest' } });
    await screen.findByText(/No waivers found/);
    fireEvent.focus(window);
    await screen.findByText('Sample Guest');
    expect(screen.getByText(/Some months of scanned waivers/)).toBeVisible();
    expect(listAll).toHaveBeenCalledTimes(4);
});

it('refreshes an open desk when searching for a new scan from another device', async () => {
    listAll.mockResolvedValueOnce({ items: [] }).mockResolvedValueOnce({ items: [scan('Walkon Guest')] });
    loadWaiverSearchIndex.mockResolvedValue([]);
    const search = renderDesk();
    await screen.findByText(/No waivers found/);
    const clock = jest.spyOn(Date, 'now').mockReturnValue(Date.now() + 20000);
    try {
        fireEvent.change(search, { target: { value: 'Walkon Guest' } });
        await screen.findByText('Walkon Guest');
        expect(listAll).toHaveBeenCalledTimes(2);
    } finally { clock.mockRestore(); }
});

it('keeps digital matches on a storage failure and refreshes a name search even if the digital index fails', async () => {
    listAll.mockRejectedValueOnce(new Error('denied')).mockResolvedValueOnce({ items: [scan('Sample Guest')] });
    loadWaiverSearchIndex.mockResolvedValueOnce([{ rows: [
        { name: 'Sample Digital', date: new Date(Date.now() - 5000), isDigital: true, ref: 'digital' },
    ] }]).mockRejectedValueOnce(new Error('offline'));
    const search = renderDesk();
    fireEvent.change(search, { target: { value: 'Sample' } });
    await screen.findByText('Sample Digital');
    expect(screen.getByText(/Scanned waivers could not be loaded/)).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: 'Refresh waivers' }));
    await screen.findByText('Sample Guest');
    expect(screen.getByText(/Some months have no search index/)).toBeVisible();
    expect(search).toHaveValue('Sample');
});

it('loads the next digital page before showing scans older than the first page', async () => {
    const records = Array.from({ length: 51 }, (_, i) => ({ name: 'Person ' + i, timestamp: Date.now() - (52 - i) * 1000 }));
    listAll.mockResolvedValue({ items: [scan('Older Paper', 60000)] });
    get.mockResolvedValue(digitalPage(records.slice(0, 1)));
    renderDesk(records);
    fireEvent.click(await screen.findByRole('button', { name: 'Older waivers' }));
    await screen.findByText('Older Paper');
    expect(screen.getByText('Person 0')).toBeVisible();
});

it('opens a retained PDF by the old account ID and never offers a check-in link for it', async () => {
    const user = { uid:'admin-one', roles: { ADMIN:true } };
    const firebase = { auth: { currentUser:user }, membersWaivers: jest.fn(file => ({ fullPath:'waivers/members/' + file })),
        bannedNames: () => 'bans', digitalWaivers: () => 'digital', waiversList: () => 'paper' };
    listAll.mockResolvedValue({ items: [] });
    const createdAt = Date.now() - 1000;
    const member = { memberId:'OldMember123', name:'Sample Rider', generation:'132', createdAt };
    onValue.mockReturnValue(() => {});
    requestStaffFieldTool.mockResolvedValue({ matches:[member] });
    loadWaiverSearchIndex.mockResolvedValue([]);
    getDownloadURL.mockResolvedValue('https://example.test/original.pdf');
    getMetadata.mockResolvedValue({generation:'132',timeCreated:new Date(createdAt).toISOString()});
    const location = {replace:jest.fn()};
    const tab = {location,close:jest.fn()};
    const open = jest.spyOn(window,'open').mockImplementation(() => tab);
    try {
        render(<MemoryRouter future={{ v7_startTransition:true,v7_relativeSplatPath:true }}><HelmetProvider>
            <AuthUserContext.Provider value={user}><WaiverLookup firebase={firebase} /></AuthUserContext.Provider>
        </HelmetProvider></MemoryRouter>);
        const month = screen.getByRole('combobox', { name: 'Month' });
        fireEvent.change(month, { target: { value: '3' } });
        expect(month).toHaveValue('3');
        fireEvent.change(screen.getByRole('searchbox', { name: 'Search waivers by name' }),{target:{value:'Rider'}});
        expect(month).toBeDisabled();
        await screen.findByText('Retained member waiver');
        expect(screen.queryByText('Review for check-in')).toBeNull();
        expect(screen.queryByText('Waiver reference')).toBeNull();
        expect(firebase.membersWaivers).toHaveBeenCalledWith('OldMember123.pdf');
        fireEvent.click(screen.getByRole('button',{name:'Open'}));
        await waitFor(() => expect(location.replace).toHaveBeenCalledWith('https://example.test/original.pdf'));
        getMetadata.mockResolvedValue({generation:'133',timeCreated:new Date(createdAt).toISOString()});
        fireEvent.click(screen.getByRole('button',{name:'Open'}));
        await screen.findByText(/This member waiver could not be opened/);
        expect(tab.close).toHaveBeenCalled();
        expect(location.replace).toHaveBeenCalledTimes(1);
    } finally { open.mockRestore(); }
});
