import { push, set } from 'firebase/database';
import { membershipWaiverRequest } from './MembershipWaiverCheck';
import { WaiverPageFormBase } from './FillOutWaiver';

jest.mock('firebase/database', () => ({ push: jest.fn(), set: jest.fn() }));
jest.mock('./MembershipWaiverCheck', () => ({ membershipWaiverRequest: jest.fn() }));
jest.mock('@react-pdf/renderer', () => ({ pdf: jest.fn() }));
jest.mock('./SignedWaiver', () => () => null);
jest.mock('./Rentals/utils/waiverRentalParticipant', () => ({ appendWaiverParticipant: jest.fn(), selectWaiverRental: jest.fn() }));

beforeEach(() => { jest.clearAllMocks(); });

function deskForm(member) {
  const desk = new WaiverPageFormBase({ firebase: { auth: { currentUser: { uid: 'staff' } }, digitalWaivers: () => 'digital' } });
  desk.setState = patch => Object.assign(desk.state, patch);
  Object.assign(desk.state, { fname: 'River', lname: 'Test', phone: '5555550100', state: 'CA', zipcode: '96000',
    age: 20, dob: '2006-01-01', participantImg: 'data:image/png;base64,ABC', selectedMember: member, acceptEmailSubscription: false });
  return desk;
}

test('desk signing retries the same signed record for the chosen member', async () => {
  push.mockReturnValue({ key: 'waiver-key' });
  set.mockResolvedValue();
  membershipWaiverRequest.mockRejectedValueOnce(new Error('Could not confirm the link'))
    .mockImplementation(async (_, { signedAt }) => ({ check: { status: 'signed', signedAt } }));
  const desk = deskForm({ id: 'player', name: 'River Test' });
  await desk.completeWaiver();
  expect(desk.state.submitted).toBe(false);
  expect(desk.state.showSuccessScreen).toBeFalsy();
  expect(desk.state.errorWaiver).toBe('Could not confirm the link');
  expect(desk.pendingWaiver.written).toBe(true);
  await desk.completeWaiver();
  expect(desk.state.submitted).toBe(true);
  expect(desk.state.showSuccessScreen).toBe(true);
  expect(desk.pendingWaiver).toBeNull();
  expect(push).toHaveBeenCalledTimes(1);
  expect(set).toHaveBeenCalledTimes(1);
  expect(membershipWaiverRequest.mock.calls[0][1]).toEqual({
    action: 'link', memberId: 'player', ref: 'waiver-key', dob: '2006-01-01', signedAt: expect.any(Number),
  });
  expect(membershipWaiverRequest.mock.calls[1][1]).toEqual(membershipWaiverRequest.mock.calls[0][1]);
});

test('a selected guardian cannot receive the waiver for a different participant', async () => {
  const desk = deskForm({ id: 'guardian', name: 'Another Person' });
  await desk.completeWaiver();
  expect(desk.state.errorWaiver).toMatch(/must match the selected member/);
  expect(push).not.toHaveBeenCalled();
  expect(membershipWaiverRequest).not.toHaveBeenCalled();
});

test('a walk-on waiver at the same desk never binds to the signed-in staff member', async () => {
  push.mockReturnValue({ key: 'walk-on-waiver' });
  set.mockResolvedValue();
  const desk = deskForm(null);
  await desk.completeWaiver();
  expect(desk.state.submitted).toBe(true);
  expect(desk.state.showSuccessScreen).toBe(true);
  expect(desk.pendingWaiver).toBeNull();
  expect(membershipWaiverRequest).not.toHaveBeenCalled();
});

test('desk does not subscribe anyone before a successful signature and submits only one opt-in', async () => {
  push.mockReturnValue({ key: 'desk-waiver' });
  set.mockRejectedValueOnce(new Error('Offline')).mockResolvedValue();
  const desk = deskForm(null);
  const subscribe = jest.fn().mockResolvedValue({ data: { status: 'Subscribed' } });
  desk.props.firebase.emailOptMenu = () => subscribe;
  Object.assign(desk.state, { email: 'Sample@Example.test', acceptEmailSubscription: true });
  await desk.completeWaiver();
  expect(subscribe).not.toHaveBeenCalled();
  await desk.completeWaiver();
  await desk.completeWaiver();
  expect(subscribe).toHaveBeenCalledTimes(1);
  expect(subscribe.mock.calls[0][0].choice).toEqual('in');
  expect(desk.state.submitted).toBe(true);
  expect(desk.state.showSuccessScreen).toBe(true);
  expect(desk.pendingWaiver).toBeNull();
  expect(push).toHaveBeenCalledTimes(1);
});

test('a child guest requires a parent, both signatures and no newsletter, even with stale opt-in', async () => {
  push.mockReturnValue({ key: 'family-waiver' });
  set.mockResolvedValue();
  const desk = deskForm(null);
  desk.props.firebase.emailOptMenu = jest.fn();
  Object.assign(desk.state, { dob: '2018-01-01', age: 30, pgphone: '5555550123', pgname: 'Parent', acceptEmailSubscription: true });
  await desk.completeWaiver();
  expect(desk.state.errorWaiver).toMatch(/guardian/);
  desk.state.guardianManaged = true;
  await desk.completeWaiver();
  expect(desk.state.errorWaiver).toMatch(/signatures/);
  desk.state.pgImg = 'data:image/png;base64,ABC';
  desk.state.selectedMember = { id: 'guardian', name: 'River Test' };
  await desk.completeWaiver();
  expect(desk.state.errorWaiver).toMatch(/guest waiver/);
  expect(push).not.toHaveBeenCalled();
  desk.state.selectedMember = null;
  await desk.completeWaiver();
  expect(set).toHaveBeenCalledTimes(1);
  expect(set.mock.calls[0][1]).toMatchObject({
    acceptEmailSubscription: false, guardian: { name: 'Parent' },
  });
  expect(desk.props.firebase.emailOptMenu).not.toHaveBeenCalled();
});

test('a mailing service failure never makes the guest sign twice', async () => {
  push.mockReturnValue({ key: 'desk-waiver' });
  set.mockResolvedValue();
  const desk = deskForm(null);
  Object.assign(desk.state, { email: 'Sample@Example.test', acceptEmailSubscription: true });
  desk.props.firebase.emailOptMenu = () => jest.fn().mockRejectedValue(new Error('Temporarily unavailable'));
  await desk.completeWaiver();
  expect(desk.state.submitted).toBe(true);
  expect(desk.state.showSuccessScreen).toBe(true);
  expect(desk.state.newsletterNotice).toMatch(/could not be confirmed/);
  expect(set).toHaveBeenCalledTimes(1);
});

test.each([['dob','2017-09-04'], ['fname','Someone'], ['email','new@example.test']])(
  'editing %s clears both saved signatures, ink and previous choices', async (name, value) => {
    const desk = deskForm(null);
    desk.sigRef = { clear: jest.fn() };
    desk.sigRef2 = { clear: jest.fn() };
    Object.assign(desk.state, { pgImg: 'old guardian', saveButton: false, saveButton2: false,
      guardianManaged: true, acceptEmailSubscription: true });
    desk.onChange({ target: { name, value } });
    expect(desk.state).toMatchObject({ participantImg: null, pgImg: null, saveButton: true,
      saveButton2: true, guardianManaged: false, acceptEmailSubscription: false });
    expect(desk.sigRef.clear).toHaveBeenCalledTimes(1);
    expect(desk.sigRef2.clear).toHaveBeenCalledTimes(1);
    await desk.completeWaiver();
    expect(set).not.toHaveBeenCalled();
  }
);

test('guardian details follow participant signing and require a fresh guardian signature when changed', () => {
  const desk = deskForm(null);
  const signed = desk.state.participantImg;
  Object.assign(desk.state, { pgImg: 'old guardian', saveButton2: false, guardianManaged: true });
  desk.onChange({ target: { name: 'pgname', value: 'New Guardian' } });
  expect(desk.state).toMatchObject({ participantImg: signed, pgImg: null, saveButton2: true, guardianManaged: false });
  desk.onChangeCheckbox({ target: { name: 'guardianManaged', checked: false } });
  expect(desk.state.participantImg).toBeNull();
});


test('the desk starts with no subscription and refuses a restricted profile even with an adult form', async () => {
  const initial = new WaiverPageFormBase({firebase:{}});
  expect(initial.state.acceptEmailSubscription).toBe(false);
  const desk = deskForm({id:'fixture-member', name:'River Test', under13:true});
  await desk.completeWaiver();
  expect(desk.state.errorWaiver).toMatch(/guest waiver/);
  expect(push).not.toHaveBeenCalled();
});

test('desk guest can reconfirm after fixing guardian details and finish with a fresh guardian signature', async () => {
  const desk = deskForm(null);
  push.mockReturnValue({ key: 'family-waiver' });
  set.mockResolvedValue();
  Object.assign(desk.state, { dob: '2017-07-01', age: 9, pgname: 'Guardian', pgphone: '5555550100',
    pgImg: 'old signature', guardianManaged: true });
  const participantSignature = desk.state.participantImg;
  desk.onChange({ target: { name: 'pgphone', value: '5555550101' } });
  expect(desk.state).toMatchObject({ participantImg: participantSignature, pgImg: null, guardianManaged: false, saveButton2: true });
  desk.state.pgImg = 'new guardian signature';
  desk.onChangeCheckbox({ target: { name: 'guardianManaged', checked: true } });
  await desk.completeWaiver();
  expect(desk.state.showSuccessScreen).toBe(true);
  expect(set).toHaveBeenCalledTimes(1);
  expect(set.mock.calls[0][1]).toMatchObject({ participantSignature, acceptEmailSubscription:false,
    guardian:{ signature:'new guardian signature', phone:'555-555-0101' } });
});
