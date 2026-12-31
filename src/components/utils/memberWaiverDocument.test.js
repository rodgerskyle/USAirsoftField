import { memberWaiverDocument } from './memberWaiverDocument';

const year = Number(new Intl.DateTimeFormat('en-US', { year: 'numeric', timeZone: 'America/Los_Angeles' }).format(new Date()));
const birthDate = age => String(year - age) + '-01-01';
const input = { fname: 'Ava', lname: 'Reed', dob: birthDate(15), participantImg: 'data:image/png;base64,AA', pgname: 'Rae Reed', pgphone: '555', pgImg: 'data:image/png;base64,BB' };

test('signup and renewal produce the names and signature fields the saved PDF reads', () => {
    expect(memberWaiverDocument(input)).toMatchObject({
        name: 'Ava Reed', agreementVersion: 'us-airsoft-inc-v2', participantSignature: input.participantImg, guardian: { name: 'Rae Reed', phone: '555', signature: input.pgImg },
    });
    expect(() => memberWaiverDocument({ ...input, pgImg: null })).toThrow();
    expect(() => memberWaiverDocument({ ...input, participantImg: null })).toThrow();
    expect(memberWaiverDocument({ ...input, dob: '1980-07-20', pgImg: null }).guardian).toBeUndefined();
});

test('parents use the guest path for children and a newly eligible teen still needs both signatures', () => {
    expect(() => memberWaiverDocument({ ...input, dob: birthDate(12) })).toThrow(/guest waiver/i);
    const teen = memberWaiverDocument({ ...input, dob: birthDate(13) });
    expect(teen.age).toBe(13);
    expect(teen.guardian.signature).toBe(input.pgImg);
    expect(teen.participantSignature).toBe(input.participantImg);
    expect(() => memberWaiverDocument({ ...input, dob: birthDate(13), pgImg: null })).toThrow(/signatures/);
    expect(memberWaiverDocument({ ...input, dob: birthDate(18), pgImg: null }).guardian).toBeUndefined();
});
