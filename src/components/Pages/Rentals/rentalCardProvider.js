import { httpsCallable } from 'firebase/functions';

const mode = process.env.REACT_APP_USAW_RENTAL_CARDS;
export const hostedRentalsEnabled = () => mode === 'live' || mode === 'sandbox';

let sdk;
function loadSdk(url) {
    if (sdk) return sdk;
    sdk = new Promise((resolve, reject) => {
        if (!window.isSecureContext) { reject(); return; }
        const script = document.createElement('script');
        script.src = url;
        script.async = true;
        const fail = () => { clearTimeout(timer); script.remove(); reject(); };
        const timer = setTimeout(fail, 20000);
        script.onerror = fail;
        script.onload = () => {clearTimeout(timer); resolve();};
        document.head.appendChild(script);
    }).catch(() => {sdk = null; throw new Error('Card entry unavailable');});
    return sdk;
}

const appId = process.env.REACT_APP_USAW_SQUARE_APP_ID;
const locationId = process.env.REACT_APP_USAW_SQUARE_LOCATION_ID;
export const consent = 'By typing my name and checking this box, I authorize US Airsoft World to verify and save my card in Square for this rental. Any charge for missing or damaged gear requires my separate approval of the amount. USAW will request card removal after all returns and issues are settled. I can request removal sooner.';
export const sandbox = mode === 'sandbox';

export async function mountCardFields(host) {
    if (!hostedRentalsEnabled() || !appId || !locationId ||
        sandbox !== appId.startsWith('sandbox-')) throw new Error('Check the card configuration');
    await loadSdk(sandbox ? 'https://sandbox.web.squarecdn.com/v1/square.js' : 'https://web.squarecdn.com/v1/square.js');
    const card = await window.Square.payments(appId, locationId).card();
    try {
        if (!host.isConnected) throw new Error('Card entry closed');
        await card.attach(host);
        return card;
    } catch {
        await card.destroy();
        throw new Error('Card entry unavailable');
    }
}

export async function submitCard(firebase, card, name, rental) {
    const [givenName, ...surname] = name.split(/\s+/);
    const result = await card.tokenize({
        intent:'STORE', customerInitiated:true, sellerKeyedIn:false,
        billingContact:{givenName, ...(surname.length && {familyName:surname.join(' ')})},
    });
    if (result?.status !== 'OK' || !result.token) throw new Error('Card not verified');
    const {data} = await httpsCallable(firebase.func, 'verifyRentalCard')({
        key:rental.key, createRequestId:rental.createRequestId, reference:rental.reference,
        sourceId:result.token, cardholderName:name, consentVersion:'rental-v1',
    });
    if (data?.verified !== true || data.live !== !sandbox) throw new Error('Confirmation unavailable');
    return data.live;
}
