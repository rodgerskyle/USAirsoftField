import { runTransaction, serverTimestamp } from 'firebase/database';
import { assertBirthdayCapacity, availableDeskUnits } from './birthdayHolds';
import { rentalRows } from './openRental';
import { checkNumber, heldCount, operationKey, rentalInventoryCount, tag, validGearTag } from './rentalGear';
import { rentalFieldDay } from './rentalActivation';

const copy = rows => Array.isArray(rows) ? [...rows] : { ...rows };
const sameNumber = (a, b) => tag(a).toUpperCase() === tag(b).toUpperCase();
const validType = value => (typeof value === 'string' && value.trim()) || Number.isSafeInteger(value);
const activeKey = (id, index) => id + '_' + index;

function catalogSlot(options, value) {
    const matches = Object.entries(options).filter(([, option]) => option && String(option.value) === String(value));
    if (matches.length !== 1) throw new Error('The equipment catalog changed. Review the item type.');
    return matches[0];
}

// A root transaction couples the physical serial claim, the stock count and the
// borrower's loan, even when the pickup or returns desk is open on another device.
async function changeLoans(firebase, uid, change) {
    const checkActor = () => {
        if (!uid || firebase.auth?.currentUser?.uid !== uid) throw new Error('Sign in to the rental desk to manage loan gear.');
    };
    checkActor();
    let reviewed = false;
    const result = await runTransaction(firebase.rentals(), desk => {
        reviewed = desk !== null;
        if (!reviewed) return null;
        checkActor();
        return change(desk);
    }, { applyLocally: false });
    if (!reviewed || !result.committed) throw new Error('The loan could not be confirmed. Refresh and try again.');
}

function sameUnits(previous, requested) {
    return previous.length === requested.length && previous.every((item, i) =>
        String(item.value) === String(requested[i].value) && sameNumber(item.number, requested[i].number));
}

export async function issueTrialGear({firebase, uid, borrower, items, operationId}) {
    const id = operationKey(operationId);
    const name = typeof borrower === 'string' && borrower.trim();
    if (!name || name.length > 60) throw new Error('Enter a borrower name or label of up to 60 characters.');
    if (!Array.isArray(items) || !items.length || items.length > 20 ||
        items.some(item => !item || !validType(item.value) || !validGearTag(item.number))) {
        throw new Error('Choose an equipment type and enter its item number for each loan item.');
    }
    const at = serverTimestamp();
    await changeLoans(firebase, uid, desk => {
        const prior = desk.trialLoans?.[id] || desk.trialLoanReceipts?.[id];
        if (prior) {
            if (prior.borrower === name && prior.issuedBy === uid && sameUnits(rentalRows(prior.items), items)) return desk;
            throw new Error('This handout was already saved with different details. Review the loan.');
        }
        const options = copy(desk.options);
        const issued = items.map((item, index) => {
            const [key, option] = catalogSlot(options, item.value);
            const number = tag(item.number);
            // Earlier items in this handout already hold their numbers in this copy.
            checkNumber(desk, null, {value:option.value}, number, option);
            if (availableDeskUnits(desk, option) < 1) throw new Error('No ' + (option.label || option.value) + ' is available to loan.');
            const stock = Math.max(rentalInventoryCount(option.stock ?? 0), heldCount(desk.group, option));
            options[key] = { ...option, stock:stock + 1,
                trialHolds:{ ...option.trialHolds, [activeKey(id, index)]:{number} } };
            return { value:option.value, label:option.label || String(option.value), number };
        });
        const loan = {id, borrower:name, issuedBy:uid, issuedAt:at, day:rentalFieldDay(), items:issued};
        const next = { ...desk, options, trialLoans:{...desk.trialLoans, [id]:loan} };
        assertBirthdayCapacity(desk, next);
        return next;
    });
}

export async function returnTrialGear({firebase, uid, loan, itemKeys, operationId}) {
    if (typeof loan?.id !== 'string') throw new Error('Select an open loan to return.');
    const id = operationKey(loan.id), operation = operationKey(operationId);
    if (operation === id || !Array.isArray(itemKeys) || !itemKeys.length || itemKeys.length > 20 ||
        itemKeys.some(key => !/^(0|[1-9]\d*)$/.test(String(key)) || !loan.items?.[key])) {
        throw new Error('Select the loan items being returned.');
    }
    const keys = new Set(itemKeys.map(String));
    if (keys.size !== itemKeys.length) throw new Error('Each returned item can be selected once.');
    const at = serverTimestamp();
    await changeLoans(firebase, uid, desk => {
        const current = desk.trialLoans?.[id] || desk.trialLoanReceipts?.[id];
        if (!current || current.issuedAt !== loan.issuedAt || current.issuedBy !== loan.issuedBy) {
            throw new Error('This loan changed. Refresh the loan list.');
        }
        const options = copy(desk.options), items = copy(current.items);
        for (const key of keys) {
            if (!items[key] || !sameUnits([items[key]], [loan.items[key]])) throw new Error('The reviewed loan item changed. Refresh the list.');
        }
        const previous = Object.entries(items).filter(([, item]) => item.returnOperation === operation);
        if (previous.length) {
            if (previous.length === keys.size && previous.every(([key, item]) => keys.has(key) && item.returnedBy === uid)) return desk;
            throw new Error('This return was already saved for different items.');
        }
        if (!desk.trialLoans?.[id]) throw new Error('This loan was already returned.');
        for (const key of keys) {
            const item = items[key];
            if (item.returnedAt) throw new Error('This item was already returned. Review the open loan.');
            const [slot, option] = catalogSlot(options, item.value);
            const hold = activeKey(id, key);
            if (!sameNumber(option.trialHolds?.[hold]?.number, item.number)) throw new Error('The loan item no longer matches inventory. Review the item number.');
            const trialHolds = { ...option.trialHolds };
            delete trialHolds[hold];
            const stock = rentalInventoryCount(option.stock);
            if (stock === null) throw new Error('Review the inventory count before returning this item.');
            const released = { ...option, trialHolds };
            options[slot] = { ...released, stock:Math.max(stock - 1, heldCount(desk.group, released)) };
            items[key] = {...item, returnedBy:uid, returnedAt:at, returnOperation:operation};
        }
        const updated = {...current, items};
        const trialLoans = { ...desk.trialLoans, [id]:updated };
        if (rentalRows(items).some(item => !item.returnedAt)) return {...desk, options, trialLoans};
        delete trialLoans[id];
        return {...desk, options, trialLoans, trialLoanReceipts:{ ...desk.trialLoanReceipts, [id]:updated }};
    });
}
