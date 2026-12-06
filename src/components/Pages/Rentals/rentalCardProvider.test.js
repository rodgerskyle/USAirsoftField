import {httpsCallable} from 'firebase/functions';
import {submitCard} from './rentalCardProvider';

jest.mock('firebase/functions', () => ({httpsCallable:jest.fn()}));
const rental = {key:'0', createRequestId:'one',reference:'ABC'};
test('only sends a one-use token and approved fields to the rental function', async () => {
    const call=jest.fn(async () => ({data:{verified:true,live:true}}));
    httpsCallable.mockReturnValue(call);
    const card={tokenize:jest.fn(async () => ({status:'OK',token:'cnon:test',details:{untrusted:'ignored'}}))};
    expect(await submitCard({func:{}},card,'Test Renter', {...rental, extra:'ignored'})).toBe(true);
    expect(card.tokenize).toHaveBeenCalledWith({intent:'STORE',customerInitiated:true,sellerKeyedIn:false,
        billingContact:{givenName:'Test',familyName:'Renter'}});
    expect(call).toHaveBeenCalledWith({...rental,sourceId:'cnon:test',cardholderName:'Test Renter',consentVersion:'rental-v1'});
});
test('a failed tokenization makes no server request', async () => {
    await expect(submitCard({}, {tokenize:async()=>({status:'INVALID'})},'Test',rental)).rejects.toThrow();
    expect(httpsCallable).not.toHaveBeenCalled();
});
