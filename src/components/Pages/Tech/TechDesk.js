import React, { useCallback, useContext, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { v4 as uuid } from 'uuid';
import { withFirebase } from '../../Firebase';
import { AuthUserContext, withAuthorization } from '../../session';
import { ADMIN } from '../../constants/roles';
import ExistingTechJob from './ExistingTechJob';
import { createExistingTechOrder, listTechOrders, updateTechOrder, TECH_STATUSES, TECH_TOTE_COUNT } from './techApi';
import '../../constants/admin.css';
import './TechDesk.css';

const serviceLabels = { repair: 'Repair', upgrade: 'Upgrade', both: 'Repair and upgrade' };
const totes = Array.from({ length: TECH_TOTE_COUNT }, (_, index) => index + 1);
const toteLabel = number => 'Tote ' + String(number).padStart(2, '0');
const stamp = new Intl.DateTimeFormat('en-US', { timeZone: 'America/Los_Angeles', month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' });
const dropOffDate = new Intl.DateTimeFormat('en-US', { timeZone: 'UTC', year: 'numeric', month: 'short', day: 'numeric' });
const formatTime = time => time ? stamp.format(new Date(time)) : '';
const errorText = (failure, fallback) => failure?.message || fallback;
const lastTote = order => order.binNumber || [...(order.history || [])].reverse().find(entry => entry.binNumber)?.binNumber;

function matchesOrder(order, filter, term) {
    if (filter === 'open' && order.status === 'picked_up') return false;
    if (filter !== 'open' && filter !== 'all' && order.status !== filter) return false;
    const query = term.trim().toLowerCase();
    if (!query) return true;
    const bin = lastTote(order);
    const binQuery = /^(?:tote|bin)\s*#?\s*0*(\d+)$/i.exec(query);
    if (binQuery) return Number(binQuery[1]) === bin;
    if (/^\d{1,2}$/.test(query) && Number(query) === bin) return true;
    return [order.id, order.customerName, order.phone, order.email, order.replica]
        .some(value => String(value || '').toLowerCase().includes(query));
}

function ShareIntake() {
    const [share, setShare] = useState('');
    const url = 'https://www.usairsoftfield.com/tech-work';
    async function copyLink() {
        try {
            await navigator.clipboard.writeText(url);
            setShare('copied');
        } catch {
            setShare('manual');
        }
    }
    return <div className="tech-desk__share">
        <div className="tech-desk__actions">
            <button type="button" onClick={copyLink}>Copy customer link</button>
            <a className="tech-desk__button" href="/tech-work/ipad" target="_blank" rel="noopener noreferrer">Open iPad intake</a>
        </div>
        <small>Use a signed-out browser on the customer iPad.</small>
        {share === 'copied' && <span role="status">Customer form link copied.</span>}
        {share === 'manual' && <label>Customer form link
            <input readOnly value={url} onFocus={event => event.target.select()} />
        </label>}
    </div>;
}

function ToteBoard({ occupied, onOpen, onAdd }) {
    return <section className="tech-desk__panel" aria-labelledby="tech-totes">
        <div className="tech-desk__section-head">
            <h2 id="tech-totes">Tote board</h2>
            <p>{occupied.size} in use · {TECH_TOTE_COUNT - occupied.size} available</p>
        </div>
        <ul className="tech-desk__totes">
            {totes.map(number => {
                const order = occupied.get(number);
                return <li key={number}>{order
                    ? <button type="button" aria-label={toteLabel(number) + ' · ' + order.customerName + ' · ' + order.replica}
                        onClick={() => onOpen(order.id)}><b>{String(number).padStart(2, '0')}</b><small>In use</small></button>
                    : <button type="button" className="tech-desk__tote-free" aria-label={'Add existing job to ' + toteLabel(number)}
                        onClick={() => onAdd(number)}><b>{String(number).padStart(2, '0')}</b><small>Free</small></button>}</li>;
            })}
        </ul>
    </section>;
}

function OrderList({ orders, search, setSearch, filter, setFilter, onOpen }) {
    const visible = orders.filter(order => matchesOrder(order, filter, search))
        .sort((a, b) => b.createdAt - a.createdAt || a.id.localeCompare(b.id));
    return <section className="tech-desk__panel" aria-labelledby="tech-orders">
        <div className="tech-desk__section-head"><h2 id="tech-orders">Work orders</h2>
            <span>{visible.length} {visible.length === 1 ? 'order' : 'orders'}</span></div>
        <div className="tech-desk__filters">
            <label>Find a work order<input type="search" placeholder="Customer, replica, tote or order number"
                value={search} onChange={event => setSearch(event.target.value)} /></label>
            <label>Show<select value={filter} onChange={event => setFilter(event.target.value)}>
                <option value="open">All open orders</option>
                {Object.entries(TECH_STATUSES).map(([value, label]) => <option value={value} key={value}>{label}</option>)}
                <option value="all">All orders</option>
            </select></label>
        </div>
        {visible.length ? <ul className="tech-desk__orders">{visible.map(order => (
            <li key={order.id}><button type="button" onClick={() => onOpen(order.id)}>
                <span><strong>{order.replica}</strong><span>{order.customerName} · {order.id}</span></span>
                <span><span className="tech-desk__status" data-state={order.status}>{TECH_STATUSES[order.status]}</span>
                    {order.binNumber && <b>{toteLabel(order.binNumber)}</b>}</span>
            </button></li>
        ))}</ul> : <p className="tech-desk__empty">{search ? 'No work orders match this search.' : 'No work orders in this view.'}</p>}
    </section>;
}

function OrderDetails({ order, occupied, onSave, refresh }) {
    const [draft, setDraft] = useState(null);
    const [confirming, setConfirming] = useState(false);
    const [working, setWorking] = useState(false);
    const [feedback, setFeedback] = useState(null);
    const heading = useRef(null);
    const mounted = useRef(true);
    useEffect(() => {
        heading.current?.focus();
        mounted.current = true;
        return () => { mounted.current = false; };
    }, []);
    const lock = useRef(false);
    const attempt = useRef(null);
    const fields = draft || { status: order.status, binNumber: order.binNumber, revision: order.revision, note: '' };
    const closed = order.status === 'picked_up';
    const pickingUp = fields.status === 'picked_up';
    const needsBin = fields.status !== 'submitted' && !pickingUp;
    const stale = draft && draft.revision !== order.revision;
    const otherOwner = occupied.get(fields.binNumber);
    const taken = Boolean(otherOwner && otherOwner.id !== order.id);
    const moving = order.binNumber && fields.binNumber && fields.binNumber !== order.binNumber;
    const changed = fields.status !== order.status || fields.binNumber !== order.binNumber || !!fields.note.trim();

    function edit(values) {
        setConfirming(false);
        setFeedback(null);
        setDraft({ ...fields, ...values });
    }
    function setStatus(status) {
        edit({ status, binNumber: status === 'submitted' || status === 'picked_up' ? null : fields.binNumber || order.binNumber });
    }
    function setBin(raw) {
        const binNumber = raw ? Number(raw) : null;
        edit({ binNumber, status: fields.status === 'submitted' && binNumber ? 'received' : fields.status });
    }
    async function save(event) {
        event.preventDefault();
        if (!changed || stale || taken || lock.current || closed || (needsBin && !fields.binNumber)) return;
        if ((moving || pickingUp) && !confirming) {
            setConfirming(true);
            return;
        }
        const payload = { id: order.id, revision: fields.revision, status: fields.status, binNumber: fields.binNumber, note: fields.note.trim() };
        const signature = JSON.stringify(payload);
        if (attempt.current?.signature !== signature) attempt.current = { signature, requestId: uuid() };
        lock.current = true;
        setWorking(true);
        setFeedback(null);
        try {
            await onSave({ ...payload, requestId: attempt.current.requestId });
            if (!mounted.current) return;
            setDraft(null);
            attempt.current = null;
            setFeedback({ text: pickingUp ? 'Pickup recorded. ' + toteLabel(order.binNumber) + ' is available.' : 'Work order saved.' });
        } catch (failure) {
            if (!mounted.current) return;
            setFeedback({ error: true, text: errorText(failure, 'Could not save this work order. Refresh and try again.') });
            if ([401, 403, 404, 409].includes(failure.status)) await refresh();
        } finally {
            lock.current = false;
            if (mounted.current) {
                setWorking(false);
                setConfirming(false);
            }
        }
    }
    const free = totes.filter(number => !occupied.has(number) || occupied.get(number).id === order.id);
    const notes = order.notes || [], history = order.history || [];
    return <div className="tech-desk__detail">
        <section className="tech-desk__panel" aria-labelledby="tech-replica">
            <div className="tech-desk__section-head"><h2 id="tech-replica" tabIndex="-1" ref={heading}>{order.replica}</h2>
                <span className="tech-desk__status" data-state={order.status}>{TECH_STATUSES[order.status]}</span></div>
            <p>{order.id} · {serviceLabels[order.serviceType]} · {order.source === 'staff' ? 'Recorded ' : ''}{formatTime(order.createdAt)}</p>
            <dl className="tech-desk__facts">
                <div><dt>Customer</dt><dd>{order.customerName}</dd></div>
                {order.receivedDate && <div><dt>Original drop-off date</dt><dd><time dateTime={order.receivedDate}>{dropOffDate.format(new Date(order.receivedDate + 'T00:00:00Z'))}</time></dd></div>}
                {order.phone && <div><dt>Phone</dt><dd><a href={'tel:' + order.phone}>{order.phone}</a></dd></div>}
                {order.email && <div><dt>Email</dt><dd><a href={'mailto:' + order.email}>{order.email}</a></dd></div>}
                <div><dt>{closed ? 'Last tote' : 'Assigned tote'}</dt><dd>{lastTote(order) ? toteLabel(lastTote(order)) : 'Unassigned'}</dd></div>
            </dl>
            <h3>Customer request</h3><p className="tech-desk__written">{order.request}</p>
            {order.accessories && <><h3>Accessories</h3><p className="tech-desk__written">{order.accessories}</p></>}
            <h3>Staff notes</h3>
            {notes.length ? <ol className="tech-desk__entries">{[...notes].reverse().map((note, i) =>
                <li key={i}><small>{formatTime(note.at)}</small><p className="tech-desk__written">{note.text}</p></li>)}</ol>
                : <p>No staff notes yet.</p>}
            {history.length > 0 && <details><summary>Order history</summary><ol className="tech-desk__entries">
                {[...history].reverse().map((entry, i) => <li key={i}><small>{formatTime(entry.at)}</small>
                    <p>{TECH_STATUSES[entry.status]}{entry.binNumber ? ' · ' + toteLabel(entry.binNumber) : ''}</p></li>)}
            </ol></details>}
        </section>
        <div>
            {!closed && <form className="tech-desk__panel tech-desk__edit" onSubmit={save}>
                <h2>Update work order</h2>
                {stale && <div className="tech-desk__notice" role="alert">Another staff member updated this order.
                    <button type="button" disabled={working} onClick={() => {
                        setConfirming(false); setFeedback(null);
                        setDraft({ status: order.status, binNumber: order.binNumber, revision: order.revision, note: fields.note });
                    }}>Use latest details and keep my note</button></div>}
                <fieldset disabled={working || stale || confirming}>
                    <label>Status<select value={fields.status} onChange={event => setStatus(event.target.value)}>
                        {Object.entries(TECH_STATUSES).filter(([value]) => !(value === 'submitted' && order.status !== 'submitted') &&
                            !(value === 'picked_up' && order.status === 'submitted')).map(([value, label]) =>
                                <option key={value} value={value}>{label}</option>)}
                    </select></label>
                    {!pickingUp && <label>Tote number<select value={fields.binNumber || ''} required={needsBin} onChange={event => setBin(event.target.value)}>
                        <option value="">{order.status === 'submitted' ? 'Choose a tote at drop-off' : 'Choose a tote'}</option>
                        {free.map(number => <option key={number} value={number}>{toteLabel(number)}</option>)}
                        {taken && <option value={fields.binNumber} disabled>{toteLabel(fields.binNumber)} · now in use</option>}
                    </select></label>}
                    {taken && <p role="alert">This tote was assigned to another order. Choose an available tote.</p>}
                    <label>Add a staff note<textarea maxLength={2000} rows={3} value={fields.note} onChange={event => edit({ note: event.target.value })} /></label>
                </fieldset>
                {confirming && <p className="tech-desk__notice">{pickingUp
                    ? 'Confirm ' + order.customerName + ' picked up ' + order.replica + '. This releases ' + toteLabel(order.binNumber) + '.'
                    : 'Move ' + order.replica + ' from ' + toteLabel(order.binNumber) + ' to ' + toteLabel(fields.binNumber) + '?'}</p>}
                <div className="tech-desk__actions">
                    <button type="submit" className="tech-desk__primary" disabled={!changed || working || stale || taken || (needsBin && !fields.binNumber)}>
                        {working ? 'Saving…' : confirming ? (pickingUp ? 'Confirm pickup' : 'Confirm tote move') :
                            pickingUp ? 'Record pickup' : moving ? 'Move tote' :
                            order.status === 'submitted' && fields.binNumber ? 'Receive into ' + toteLabel(fields.binNumber) : 'Save update'}</button>
                    {confirming && <button type="button" disabled={working} onClick={() => setConfirming(false)}>Cancel</button>}
                </div>
            </form>}
            {feedback && <p className="tech-desk__notice" role={feedback.error ? 'alert' : 'status'}>{feedback.text}</p>}
        </div>
    </div>;
}

export function TechDesk({ firebase }) {
    const [orders, setOrders] = useState(null);
    const [error, setError] = useState('');
    const [loading, setLoading] = useState(false);
    const [section, setSection] = useState('orders');
    const [entry, setEntry] = useState(null);
    const [lastAdded, setLastAdded] = useState(null);
    const [selected, setSelected] = useState(null);
    const [search, setSearch] = useState('');
    const [filter, setFilter] = useState('open');
    const revision = useRef(0);
    const invalidatePending = useCallback(() => { revision.current += 1; }, []);
    const mounted = useRef(false);

    const refresh = useCallback(async () => {
        const sequence = ++revision.current;
        setLoading(true);
        try {
            const data = await listTechOrders(firebase);
            if (!Array.isArray(data?.orders)) throw new Error('Work orders could not be loaded. Try refreshing.');
            if (mounted.current && sequence === revision.current) {
                setOrders(data.orders);
                setError('');
            }
        } catch (failure) {
            if (mounted.current && sequence === revision.current) {
                setError(errorText(failure, 'Could not load work orders. Check your connection and refresh.'));
                if ([401, 403].includes(failure.status) || /permission-denied|unauthenticated/.test(failure.code || '')) {
                    setOrders(null);
                    setSelected(null);
                    setEntry(null);
                    setLastAdded(null);
                }
            }
        } finally {
            if (mounted.current && sequence === revision.current) setLoading(false);
        }
    }, [firebase]);
    useEffect(() => {
        mounted.current = true;
        void refresh();
        const onVisible = () => {
            if (document.visibilityState === 'visible') void refresh();
        };
        document.addEventListener('visibilitychange', onVisible);
        return () => {
            mounted.current = false;
            invalidatePending();
            document.removeEventListener('visibilitychange', onVisible);
        };
    }, [refresh, invalidatePending]);
    async function save(payload) {
        const { order } = await updateTechOrder(firebase, payload);
        if (!order || order.id !== payload.id) throw new Error('Refresh to check whether this update was saved.');
        if (!mounted.current) return;
        invalidatePending();
        setLoading(false);
        setError('');
        setLastAdded(null);
        setOrders(current => current && current.map(old => old.id === order.id && order.revision >= old.revision ? order : old));
    }

    function startEntry(binNumber = '') {
        setSelected(null);
        setLastAdded(null);
        setEntry({ binNumber });
    }
    async function create(payload) {
        const { order } = await createExistingTechOrder(firebase, payload);
        if (!order?.id) throw new Error('Could not confirm the save. Try saving this job again.');
        if (!mounted.current) return;
        invalidatePending();
        setLoading(false);
        setError('');
        setOrders(current => {
            if (!current) return current;
            if (!current.some(old => old.id === order.id)) return [...current, order];
            return current.map(old => old.id === order.id && order.revision >= old.revision ? order : old);
        });
        setEntry(null);
        setSelected(order.id);
        setLastAdded(order.id);
    }

    const occupied = new Map((orders || []).filter(order => order.binNumber && order.status !== 'picked_up')
        .map(order => [order.binNumber, order]));
    const current = orders?.find(order => order.id === selected);
    return <main className="admin-container tech-desk">
        <div className="admin-content tech-desk__content">
            <header className="tech-desk__heading">
                <div><Link to="/admin">Staff operations</Link><h1>Tech work</h1></div>
                <ShareIntake />
            </header>
            <div className="tech-desk__toolbar">
                {current ? <button type="button" onClick={() => { setSelected(null); setLastAdded(null); }}>Back to {section === 'totes' ? 'tote board' : 'work orders'}</button> :
                    !entry && <div className="tech-desk__tabs" role="group" aria-label="Tech desk view">
                        <button type="button" aria-pressed={section === 'orders'} onClick={() => setSection('orders')}>Work orders</button>
                        <button type="button" aria-pressed={section === 'totes'} onClick={() => setSection('totes')}>Tote board</button>
                    </div>}
                <div className="tech-desk__actions">
                    {orders && !current && !entry && <button type="button" className="tech-desk__primary" onClick={() => startEntry()}>Add existing job</button>}
                    <button type="button" disabled={loading} onClick={refresh}>{loading ? 'Refreshing…' : 'Refresh'}</button>
                </div>
            </div>
            {error && <p className="tech-desk__notice" role="alert">{error}</p>}
            {orders === null && loading && <p role="status">Loading work orders…</p>}
            {current && lastAdded === current.id && <div className="tech-desk__notice tech-desk__receipt">
                <span role="status">Added {current.replica}{current.binNumber ? ' to ' + toteLabel(current.binNumber) : ''}.</span>
                <button type="button" onClick={() => startEntry()}>Add another job</button>
            </div>}
            {orders !== null && entry && <ExistingTechJob initialBin={entry.binNumber} availableTotes={totes.filter(number => !occupied.has(number))}
                toteLabel={toteLabel} serviceLabels={serviceLabels} onCreate={create} onCancel={() => setEntry(null)} refresh={refresh}/>}
            {orders !== null && !entry && (current
                ? <OrderDetails key={current.id} order={current} occupied={occupied} onSave={save} refresh={refresh}/>
                : section === 'totes' ? <ToteBoard occupied={occupied} onOpen={setSelected} onAdd={startEntry}/>
                    : <OrderList orders={orders} search={search} setSearch={setSearch} filter={filter} setFilter={setFilter} onOpen={setSelected}/>)}
        </div>
    </main>;
}

function StaffTechDesk({ firebase }) {
    const user = useContext(AuthUserContext);
    return user?.uid ? <TechDesk key={user.uid} firebase={firebase} uid={user.uid} /> : null;
}

export default withAuthorization(user => Boolean(user?.roles?.[ADMIN]), { verifyOnMount: true })(withFirebase(StaffTechDesk));
