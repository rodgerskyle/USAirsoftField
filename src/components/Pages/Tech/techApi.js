import { FieldStaffError, requestStaffFieldTool } from '../../constants/fieldStaffApi';

export const TECH_TOTE_COUNT = 90;
export const TECH_STATUSES = Object.freeze({
    submitted: 'Awaiting drop-off',
    received: 'Received',
    in_progress: 'In progress',
    ready: 'Ready for pickup',
    picked_up: 'Picked up',
});

export async function submitTechOrder(_firebase, intake) {
    const response = await fetch('https://app.usairsoftfield.com/api/tech-intake', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        credentials: 'omit',
        cache: 'no-store',
        redirect: 'error',
        body: JSON.stringify(intake),
    });
    const data = await response.json().catch(() => null);
    if (!response.ok) {
        throw new FieldStaffError(data?.error || 'Your request could not be confirmed. Please try again.', response.status, data);
    }
    if (!data?.id || typeof data.id !== 'string') throw new Error('Your request could not be confirmed. Please try again.');
    return { id: data.id };
}

export async function listTechOrders(firebase) {
    const uid = firebase.auth.currentUser?.uid;
    const orders = [];
    const cursors = new Set();
    let cursor;
    do {
        const path = '/api/tech-work' + (cursor ? '?cursor=' + encodeURIComponent(cursor) : '');
        const data = await requestStaffFieldTool(firebase, uid, path);
        if (!Array.isArray(data.orders)) throw new Error('Could not load the tech desk. Refresh to try again.');
        orders.push(...data.orders);
        cursor = data.nextCursor;
        if (cursor && (typeof cursor !== 'string' || cursors.has(cursor))) throw new Error('Could not load all tech orders. Refresh to try again.');
        cursors.add(cursor);
    } while (cursor);
    return { orders };
}

export function updateTechOrder(firebase, update) {
    return requestStaffFieldTool(firebase, firebase.auth.currentUser?.uid, '/api/tech-work', { method: 'POST', body: update });
}

export function createExistingTechOrder(firebase, intake) {
    return requestStaffFieldTool(firebase, firebase.auth.currentUser?.uid, '/api/tech-work', {
        method: 'POST',
        body: { ...intake, action: 'createExisting' },
    });
}
