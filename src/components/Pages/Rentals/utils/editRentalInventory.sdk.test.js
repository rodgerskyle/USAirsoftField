/** @jest-environment node */
import { deleteApp, initializeApp } from 'firebase/app';
import { child, connectDatabaseEmulator, getDatabase, goOffline, onValue, ref } from 'firebase/database';
import { editRentalInventory } from './editRentalInventory';
import { rentalIdentity } from './openRental';

// Exercise Firebase's actual local cache and transaction queue. Only the
// transport is replaced. A callback-only mock misses writes that stay queued
// after validation fails on a datastale retry.
test.each([false, true])('a rejected increase cannot wipe the desk on the next decrease (concurrent booking: %s)', async concurrent => {
    const app = initializeApp({ projectId: 'demo-rentals' }, 'rental-queue');
    const db = getDatabase(app, 'https://demo-rentals.firebaseio.com');
    connectDatabaseEmulator(db, '127.0.0.1', 13113);
    goOffline(db);
    const desk = ref(db, 'rentals');
    const server = desk._repo.persistentConnection_;
    const form = id => ({ name: id, createRequestId: id, available: { unit: { value: 'vest', id } } });
    const group = { a: form('first'), b: form('second') };
    let saved = { group, options: { vest: { value: 'vest', label: 'Vest', max: concurrent ? 3 : 2, stock: 2 } } };
    const writes = [], errors = [], visible = [];
    const listeners = new Map();
    server.listen = (query, hash, tag, complete) => {
        const path = query._path.toString();
        listeners.set(path, hash);
        queueMicrotask(() => {
            if (listeners.get(path) !== hash) return;
            const data = path === '/rentals' ? saved : saved?.[query.key] ?? null;
            server.onDataUpdate_(path, data, false);
            complete('ok');
        });
    };
    server.unlisten = query => listeners.delete(query._path.toString());
    server.put = (path, data, complete, hash) => {
        writes.push({ path, data });
        queueMicrotask(() => {
            try {
                if (hash !== listeners.get(path)()) return complete('datastale');
                if (concurrent && data && !saved.group.c) {
                    // Another desk reserved the last vest just before this write.
                    saved = {
                        group: { ...group, c: form('third') },
                        options: { vest: { ...saved.options.vest, stock: 3 } },
                    };
                    server.onDataUpdate_(path, saved, false);
                    return complete('datastale');
                }
                saved = data;
                server.onDataUpdate_(path, data, false);
                complete('ok');
            } catch (err) {
                errors.push(err);
            }
        });
    };
    const tick = () => new Promise(resolve => setImmediate(resolve));
    const edit = (key, vest) => editRentalInventory(desk, {
        key, available: group[key].available, identity: rentalIdentity(group[key]), before: { vest: 1 },
    }, { vest }).catch(err => err);
    // Match the staff page: child subscriptions are loaded but the parent is cold.
    const stop = onValue(child(desk, 'group'), snap => visible.push(snap.val()));
    const stopOptions = onValue(child(desk, 'options'), () => {});
    try {
        await tick();
        const increase = edit('a', 2);
        await tick();
        const decrease = edit('b', 0);
        await tick();
        expect(saved?.group).toEqual({
            a: group.a, b: { name: 'second', createRequestId: 'second' },
            ...(concurrent && { c: form('third') }),
        });
        expect(saved.options.vest.stock).toBe(concurrent ? 2 : 1);
        expect(visible).not.toContain(null);
        expect(errors).toEqual([]);
        expect(writes).toHaveLength(concurrent ? 2 : 1);
        expect(writes[writes.length - 1]).toEqual({ path: '/rentals', data: saved });
        expect((await increase).message).toMatch(/not enough available stock/i);
        expect(await decrease).toBeUndefined();
    } finally {
        stop();
        stopOptions();
        await deleteApp(app);
    }
});
