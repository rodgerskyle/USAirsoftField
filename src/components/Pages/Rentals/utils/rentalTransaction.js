import { onValue, runTransaction } from 'firebase/database';

const blocked = () => new Error('Save stopped to protect existing rentals. Refresh the rental desk and review the change.');

// Capture occupied slots before the edit, including sparse numeric keys. Only
// the reviewed close or calendar cancellation may remove its own record.
function protectedSlots(desk, { closeForm, releaseHold }) {
    const forms = Object.entries(desk.group || {}).filter(([, row]) => row).map(([key, row]) =>
        [key, row.createRequestId, row.returned]);
    const holds = Object.keys(desk.birthdayHolds || {}).filter(key => desk.birthdayHolds[key]);
    const options = Object.keys(desk.options || {}).filter(key => desk.options[key]);
    return next => {
        for (const [key, requestId, returned] of forms) {
            const row = next.group?.[key];
            if (closeForm != null && key === String(closeForm) && row == null) continue;
            if (!row || typeof row !== 'object' || !Object.keys(row).length ||
                (requestId && row.createRequestId !== requestId) || (!returned && row.returned)) throw blocked();
        }
        for (const key of holds) {
            if (key !== releaseHold && !next.birthdayHolds?.[key]) throw blocked();
        }
        for (const key of options) {
            if (!next.options?.[key]) throw blocked();
        }
    };
}

// Firebase validates the return value *after* the update callback. In v9 a
// validation exception on retry can leave the old proposal in the write queue.
// Check changed branches here, while we can still abort the transaction.
function checkValues(next, previous) {
    if (next === undefined || (typeof next === 'number' && !Number.isFinite(next))) throw blocked();
    if (!next || typeof next !== 'object' || next === previous) return;
    for (const key of Object.keys(next)) checkValues(next[key], previous?.[key]);
}

export async function runRentalTransaction(ref, change, rules = {}) {
    let cold = false;
    async function attempt(canInitialize) {
        let error;
        const result = await runTransaction(ref, current => {
            // null is a DELETE proposal in RTDB, even with applyLocally false.
            // undefined aborts without putting anything in the write queue.
            cold = current == null && !canInitialize;
            if (cold) return undefined;
            canInitialize = false;
            try {
                const original = current ?? {};
                const verify = protectedSlots(original, rules);
                const next = change(original);
                if (next === undefined) return undefined;
                if (!next || typeof next !== 'object' || !Object.keys(next).length) throw blocked();
                verify(next);
                checkValues(next, original);
                return next;
            } catch (failure) {
                // Let the SDK remove its previous proposal before reporting the
                // error, including when another desk triggers a server retry.
                error = failure;
                return undefined;
            }
        }, { applyLocally: false });
        if (error) throw error;
        return result;
    }

    const first = await attempt(false);
    if (!cold || first.committed) return first;

    // The UI watches individual children. Keep a complete listener alive
    // through the retry so the SDK has the parent, not a partial desk. Never
    // use the listener's snapshot as a replacement for transactional state.
    let unsubscribe, timer;
    try {
        const exists = await new Promise((resolve, reject) => {
            timer = setTimeout(() => reject(new Error('Rental data did not load. Check the connection and retry.')), 15000);
            unsubscribe = onValue(ref, snapshot => resolve(snapshot.exists()), reject);
        });
        if (!exists && !rules.initialize) return first;
        return await attempt(!exists && rules.initialize);
    } finally {
        clearTimeout(timer);
        unsubscribe?.();
    }
}
