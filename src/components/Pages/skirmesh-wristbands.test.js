import { fireEvent, screen, within } from '@testing-library/react';
import { mountWristbands, validWristbands, wristbandLabel } from './skirmesh-wristbands';

const date = '2026-12-11';
const pending = {
  playerId: 'new', displayName: 'Late Arrival', side: 'camo', status: 'needed', band: null, link: 'none',
};
const personal = { ...pending, playerId: 'self', displayName: 'Personal', status: 'own', link: 'review' };
const current = { ...pending, playerId: 'today', displayName: 'Hunter', status: 'rental', side: 'solid', band: 2, link: 'saved' };
const borrowed = { displayName: current.displayName, playerId: current.playerId, date, side: 'solid', band: 2, onRoster: true };
const former = { displayName: 'Past Guest', playerId: 'removed', date: '2026-12-10', side: 'camo', band: 1, onRoster: false };
const data = {
  date, version: 'v1', capacity: 100, players: [pending, personal, current],
  outstanding: [former, borrowed], unavailable: [{ band: 3, reason: 'service' }],
};
const find = name => screen.getByRole('button', {name});
const click = name => fireEvent.click(find(name));
const payload = { action: 'wristband', date, version: data.version };
let desk;
function setup(initial = data) {
  const save = jest.fn().mockResolvedValue({...data, version: 'v2'});
  const onRefresh = jest.fn();
  const host = document.createElement('div');
  document.body.append(host);
  desk = mountWristbands(host, { save, onRefresh });
  desk.update(initial);
  return { save, onRefresh };
}
afterEach(() => {
  desk.destroy();
  document.body.replaceChildren();
});

test('shows staff link status and treats all players without a personal band as rental candidates', () => {
  const { save, onRefresh } = setup();
  expect(wristbandLabel(data, 'today')).toBe('R002 · Callsign saved');
  expect(wristbandLabel(data, 'new')).toBe('Rental needed · No callsign');
  expect(wristbandLabel(data, 'self')).toBe('Own band · Check callsign');
  expect(wristbandLabel(data, 'other')).toBeNull();
  expect(screen.getByText('Available')).toHaveTextContent('97');
  expect(find('Manage bands')).toHaveAttribute('aria-expanded', 'false');
  desk.open('new');
  expect(screen.queryByText(/Hunter/)).toBeNull();
  expect(screen.getByText(/Late Arrival/)).toHaveTextContent('Rental needed');
  click(/Own band · Late Arrival/);
  click('Cancel');
  expect(onRefresh).not.toHaveBeenCalled();
  click(/Own band · Late Arrival/);
  expect(save).not.toHaveBeenCalled();
  click('Confirm own band');
  expect(save).toHaveBeenCalledWith({...payload, op:'own', playerId:'new'});
});

test('only the second action issues a band, with next available, typed IDs and stale-stock checks', async () => {
  const { save } = setup();
  desk.open('new');
  click(/Issue rental · Late Arrival/);
  const field = screen.getByRole('textbox', {name:'Rental number'});
  expect(field).toHaveValue('4');
  for (const input of ['0', '001', 'r002', '3', '101', '2.5', '']) {
    fireEvent.input(field, {target:{value:input}});
    expect(find('Confirm rental')).toBeDisabled();
  }
  fireEvent.input(field, {target:{value:'R100'}});
  expect(save).not.toHaveBeenCalled();
  const confirm = find('Confirm issue R100');
  fireEvent.click(confirm);
  fireEvent.click(confirm);
  expect(save).toHaveBeenCalledTimes(1);
  expect(save).toHaveBeenCalledWith({...payload, op:'issue', band:100, playerId:'new'});
  expect(await screen.findByText('R100 issued to Late Arrival.')).toBeVisible();
});

test('changes an issued rental only after confirming collection of the old band', async () => {
  const {save} = setup();
  desk.open('today');
  click(/Own band · Hunter/);
  expect(screen.getByText(/Collect R002/)).toBeVisible();
  click('Cancel');
  click(/Swap · Hunter/);
  expect(screen.getByText(/Collect R002/)).toBeVisible();
  click('Confirm swap to R004');
  expect(save).toHaveBeenCalledWith({...payload, op:'issue', playerId:'today', band:4});
  expect(await screen.findByText('R004 issued to Hunter.')).toBeVisible();
});

test('a previous day loan can be found and returned without touching a new roster', async () => {
  const {save} = setup();
  click('Manage bands');
  click('Returns');
  const search = screen.getByRole('searchbox');
  fireEvent.input(search, {target:{value:'yellow'}});
  expect(screen.queryByText(/Hunter/)).toBeNull();
  fireEvent.input(search, {target:{value:'R001'}});
  expect(screen.getByText(/Off roster/)).toHaveTextContent('2026-12-10');
  click(/Return · Past Guest/);
  expect(screen.getByText(/collected R001 from Past Guest/)).toBeVisible();
  click('Confirm return R001');
  expect(save).toHaveBeenCalledWith({...payload, op:'return', band:1});
  expect(await screen.findByText('R001 returned from Past Guest.')).toBeVisible();
});

test.each([
  ['Missing · Hunter · R002', 'Confirm missing R002', 'missing', 2],
  ['Out of service · R004', 'Confirm set aside R004', 'service', 4],
  ['Restore · R003', 'Confirm restore R003', 'restore', 3],
])('inventory action %s always needs a second confirmation', (start, final, op, band) => {
  const {save} = setup();
  click('Manage bands');
  click('Inventory');
  click(start);
  expect(save).not.toHaveBeenCalled();
  click(final);
  expect(save).toHaveBeenCalledWith({...payload, op, band});
});

test('a new snapshot cancels stale review and a sold-out pool still accepts personal bands', () => {
  const { save } = setup();
  desk.open('new');
  click(/Issue rental · Late Arrival/);
  desk.update({...data, version:'v2', capacity:3});
  expect(screen.getByText(/Wristbands changed/)).toBeVisible();
  expect(screen.queryByRole('button', {name:/Confirm issue/})).toBeNull();
  expect(find(/Issue rental · Late Arrival/)).toBeDisabled();
  expect(find(/Own band · Late Arrival/)).toBeEnabled();
  expect(save).not.toHaveBeenCalled();
});

test('an unrelated loan during review preserves the typed band and original revision', async () => {
  const { save } = setup({...data, version:'1:initial'});
  desk.open('new');
  click(/Issue rental · Late Arrival/);
  const field = screen.getByRole('textbox', {name:'Rental number'});
  fireEvent.input(field, {target:{value:'R050'}});
  desk.update({...data, version:'2:initial', outstanding:[borrowed]});
  expect(field).toBeVisible();
  expect(field).toHaveValue('R050');
  click('Confirm issue R050');
  expect(save).toHaveBeenCalledWith({...payload, version:'1:initial', op:'issue', playerId:'new', band:50});
  expect(await screen.findByText('R050 issued to Late Arrival.')).toBeVisible();
});

test.each([
  { version:'2:initial', unavailable:[{band:4,reason:'missing'}] },
  { version:'1:initial', players:[personal, current] },
  { version:'1:reset' },
])('a changed selection or a reset prevents a stale issue for %o', change => {
  const { save } = setup({...data, version:'1:initial'});
  desk.open('new');
  click(/Issue rental · Late Arrival/);
  desk.update({...data, ...change});
  expect(screen.getByText(/Wristbands changed/)).toBeVisible();
  expect(screen.queryByRole('button', {name:/Confirm issue/})).toBeNull();
  expect(save).not.toHaveBeenCalled();
});

test('invalid stock and unavailable service fail closed without blocking the rest of the desk', () => {
  const {onRefresh, save} = setup(null);
  expect(validWristbands({...data, unavailable:[{band:1,reason:'missing'}]})).toBe(false);
  expect(validWristbands({...data, outstanding:[borrowed, borrowed]})).toBe(false);
  expect(validWristbands({...data, players:null})).toBe(false);
  click('Manage bands');
  expect(onRefresh).toHaveBeenCalledTimes(1);
  expect(screen.getByText(/Player check-in still works/)).toBeVisible();
  desk.update({...data, players:'bad'});
  expect(screen.queryByRole('button', {name:/Issue rental/})).toBeNull();
  click('Refresh bands');
  expect(onRefresh).toHaveBeenCalledTimes(2);
  expect(save).not.toHaveBeenCalled();
});

test('names and server errors are treated as plain text and rejected actions do not change counts', async () => {
  const {save} = setup({...data, players:[{...pending, displayName:'<b>A</b>'}]});
  save.mockRejectedValueOnce(new Error('Changed by another desk.'));
  desk.open('new');
  const panel = within(screen.getByRole('region', {name:'Skirmesh wristbands'}));
  expect(panel.getByText(/<b>A<\/b>/)).toBeVisible();
  expect(document.querySelector('b')).toBeNull();
  click(/Issue rental/);
  click('Confirm issue R004');
  expect(await panel.findByText(/Changed by another desk/)).toBeVisible();
  expect(panel.getByText('Available')).toHaveTextContent('97');
});

test('someone returning on a later day must resolve their previous loan before reissue', async () => {
  const {save} = setup({...data, outstanding:[{...former,playerId:pending.playerId}, borrowed]});
  desk.open('new');
  expect(screen.getByText(/Resolve the loan from 2026-12-10/)).toBeVisible();
  expect(screen.queryByRole('button', {name:/Issue rental/})).toBeNull();
  click(/Return · Late Arrival/);
  click('Confirm return R001');
  expect(save).toHaveBeenCalledWith({...payload, op:'return', band:1});
  expect(await screen.findByText(/R001 returned from/)).toBeVisible();
});
