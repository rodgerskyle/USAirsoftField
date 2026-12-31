import { canRegister, restrictedProfile, marketingConsent, checkGuestWaiver, CURRENT_AGREEMENT } from './playerPrivacy';
import { memberWaiverDocument } from './memberWaiverDocument';

const now = new Date('2026-07-01T06:59:59Z'); // June 30 in California.
test('only a valid DOB and explicit opt-in are eligible, including the field birthday boundary', () => {
  for (const dob of [null, '', '2099-02-01', '2013-02-29', '2013-07-01', 'garbage', '1800-01-01']) {
    expect(canRegister(dob, now)).toBe(false);
    expect(marketingConsent(dob, true, now)).toBe(false);
  }
  expect(canRegister('2013-07-01', new Date('2026-07-01T07:00:00Z'))).toBe(true);
  expect(marketingConsent('2013-06-30', true, now)).toBe(true);
  for (const answer of [null, false, undefined, 'false', 'true', 1]) {
    expect(marketingConsent('1995-01-01', answer, now)).toBe(false);
  }
});

test('known restrictions win, and absent age on a legacy staff record is not inferred to be a minor', () => {
  for (const profile of [null, { accountRemovedAt: 1 }, { privacyRestricted: true }, { under13: 'TRUE' },
    { under13: 1 }, { dob: '2015-04-20' }, { dateOfBirth: '4/20/2015' }, { age: '12' }, { age: -1 },
    { age: 29, dob: '2015-03-04' }, { dob: '1991-01-01', privacyRestricted: true }]) {
    expect(restrictedProfile(profile, now)).toBe(true);
  }
  expect(restrictedProfile({ roles: { ADMIN: true } }, now)).toBe(false);
  expect(restrictedProfile({ dob: '12/3/1990', age: 35 }, now)).toBe(false);
});

test('younger children require a guardian guest waiver and cannot be attached to an account', () => {
  const dob = '2017-03-01';
  expect(() => checkGuestWaiver({ dob, guardianManaged: 'true' }, now)).toThrow(/guardian/);
  expect(() => checkGuestWaiver({ dob, guardianManaged: true, member: {} }, now)).toThrow(/guest waiver/);
  expect(() => checkGuestWaiver({ dob: '2020-02-31', guardianManaged: true }, now)).toThrow(/valid/);
  expect(checkGuestWaiver({ dob, guardianManaged: true }, now)).toEqual({ age: 9, guardianManaged: true, agreementVersion: CURRENT_AGREEMENT });
  expect(checkGuestWaiver({ dob: '2004-06-30' }, now)).toEqual({ age: 22, agreementVersion: CURRENT_AGREEMENT });
});

test('fresh member PDFs are versioned and refuse a child DOB even with a forged age', () => {
  const details = { fname: 'Sample', lname: 'Player', dob: '1990-03-23', participantImg: 'data:image/png;base64,YQ==' };
  expect(memberWaiverDocument(details).agreementVersion).toBe('us-airsoft-inc-v2');
  expect(() => memberWaiverDocument({ ...details, dob: '2020-01-01', age: 25 })).toThrow(/13/);
});
