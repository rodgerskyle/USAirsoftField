import React, { useEffect, useRef, useState } from 'react';
import { v4 as uuid } from 'uuid';
import { TECH_STATUSES } from './techApi';

const blank = {
    customerName: '', phone: '', email: '', replica: '', serviceType: 'repair', request: '',
    accessories: '', receivedDate: '', status: 'received', binNumber: '', note: '',
};
const dateAtField = new Intl.DateTimeFormat('sv-SE', {
    timeZone: 'America/Los_Angeles', year: 'numeric', month: '2-digit', day: '2-digit',
});

export default function ExistingTechJob({ initialBin, availableTotes, toteLabel, serviceLabels, onCreate, onCancel, refresh }) {
    const [fields, setFields] = useState(() => ({ ...blank, binNumber: String(initialBin) }));
    const [requestId] = useState(uuid);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState('');
    const [unconfirmed, setUnconfirmed] = useState(null);
    const lock = useRef(false);
    const mounted = useRef(false);
    const heading = useRef(null);
    useEffect(() => {
        mounted.current = true;
        heading.current?.focus();
        return () => { mounted.current = false; };
    }, []);

    function input(name) {
        return { name, value: fields[name], onChange: event => {
            const value = event.target.value;
            setFields(current => ({ ...current, [name]: value }));
            setError('');
        } };
    }
    const binNumber = Number(fields.binNumber);
    const taken = binNumber > 0 && !availableTotes.includes(binNumber);
    // An interrupted response may belong to an order that now occupies its tote.
    const retrying = unconfirmed === fields;
    async function submit(event) {
        event.preventDefault();
        if (lock.current || !binNumber || (taken && !retrying)) return;
        const payload = Object.fromEntries(Object.entries(fields).map(([key, value]) => [key, value.trim()]));
        if (!payload.customerName || !payload.replica || !payload.request) {
            setError('Enter the customer name, replica, and work requested.');
            return;
        }
        lock.current = true;
        setBusy(true);
        setError('');
        try {
            await onCreate({ ...payload, requestId, binNumber });
        } catch (failure) {
            if (!mounted.current) return;
            setError(failure.message || 'Could not confirm the save. Try saving this job again.');
            setUnconfirmed(!failure.status || failure.status >= 500 ? fields : null);
            if ([401, 403, 409].includes(failure.status)) await refresh();
        } finally {
            lock.current = false;
            if (mounted.current) setBusy(false);
        }
    }
    return <form className="tech-desk__panel tech-desk__existing" aria-labelledby="tech-existing" autoComplete="off" onSubmit={submit}>
        <h2 id="tech-existing" tabIndex="-1" ref={heading}>Add existing job</h2>
        <p>Log one replica already in the shop. If the customer already has a work order, open it from Work orders to assign the tote.</p>
        <fieldset disabled={busy}>
            <legend>Customer and replica</legend>
            <label>Customer name<input {...input('customerName')} required maxLength={100} /></label>
            <label>Replica make and model<input {...input('replica')} required maxLength={160} /></label>
            <label>Phone (optional)<input {...input('phone')} type="tel" maxLength={32} /></label>
            <label>Email (optional)<input {...input('email')} type="email" autoCapitalize="none" maxLength={254} /></label>
        </fieldset>
        <fieldset disabled={busy}>
            <legend>Work order and tote</legend>
            <label>Service type<select {...input('serviceType')}>
                {Object.entries(serviceLabels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
            </select></label>
            <label>Original drop-off date (optional)<input {...input('receivedDate')} type="date" max={dateAtField.format(new Date())} /></label>
            <label>Current status<select {...input('status')}>
                {['received', 'in_progress', 'ready'].map(value => <option key={value} value={value}>{TECH_STATUSES[value]}</option>)}
            </select></label>
            <label>Tote number<select {...input('binNumber')} required>
                <option value="">Choose a tote</option>
                {availableTotes.map(number => <option key={number} value={number}>{toteLabel(number)}</option>)}
                {taken && <option value={binNumber} disabled>{toteLabel(binNumber)} · now in use</option>}
            </select></label>
            <label className="tech-desk__wide">Work requested<textarea {...input('request')} required rows={2} maxLength={2000} /></label>
            <label>Accessories (optional)<textarea {...input('accessories')} rows={2} maxLength={500} /></label>
            <label>Staff note (optional)<textarea {...input('note')} rows={2} maxLength={2000} /></label>
        </fieldset>
        {!retrying && !availableTotes.length && <p className="tech-desk__notice" role="status">All totes are in use. Refresh after a tote becomes available.</p>}
        {!error && taken && !retrying && availableTotes.length > 0 && <p className="tech-desk__notice" role="alert">This tote is now in use. Choose another tote.</p>}
        {error && <p className="tech-desk__notice" role="alert">{error}</p>}
        <div className="tech-desk__actions">
            <button type="submit" className="tech-desk__primary" disabled={busy || (!retrying && (!availableTotes.length || taken))}>
                {busy ? 'Saving…' : 'Save existing job'}
            </button>
            <button type="button" disabled={busy} onClick={onCancel}>Cancel</button>
        </div>
    </form>;
}
