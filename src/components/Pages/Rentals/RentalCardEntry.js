import React, { useEffect, useRef, useState } from 'react';
import { validReceiptReference } from './utils/rentalHold';
import { hostedRentalsEnabled, mountCardFields, sandbox, consent, submitCard } from './rentalCardProvider';
import Cards from './components/ccmodule';
import './components/cc-styles.scss';
import './RentalCardEntry.css';

export { hostedRentalsEnabled };

export default function RentalCardEntry({ form, firebase }) {
    if (!hostedRentalsEnabled()) return <p>Card entry is unavailable. Pickup stays pending.</p>;
    if (form?.hostedCardVersion !== 1 || !form.createRequestId || form.key == null ||
        !validReceiptReference(form.transaction)) return <p>Save the rental receipt first.</p>;
    const rental = { key:String(form.key), createRequestId:form.createRequestId, reference:form.transaction.trim() };
    return <Entry key={JSON.stringify(rental)} rental={rental} firebase={firebase}/>;
}

function Entry({ rental, firebase }) {
    const host = useRef(null);
    const owner = useRef(null);
    const fields = useRef(null);
    const lock = useRef(false);
    const [load, setLoad] = useState(0);
    const [state, setState] = useState('loading');
    const [previewName, setPreviewName] = useState('');
    const [allowed, setAllowed] = useState(false);
    const [error, setError] = useState('');
    useEffect(() => {
        let stopped = false;
        const element = host.current;
        setState('loading');
        setError('');
        mountCardFields(element).then(card => {
            if (stopped) { card.destroy(); return; }
            fields.current = card;
            setState('ready');
        }).catch(() => {
            if (!stopped) setState('unavailable');
        });
        return () => {
            stopped = true;
            fields.current?.destroy();
            fields.current = null;
        };
    }, [load]);

    async function confirm() {
        const card = fields.current;
        if (!card || !allowed || lock.current) return;
        const name = owner.current.value.trim();
        if (!/^[\p{L}\p{M} .,'’-]{1,96}$/u.test(name) || !/\p{L}/u.test(name)) {
            setError('Enter the name on the card.'); owner.current.focus(); return;
        }
        lock.current = true;
        setState('busy');
        setError('');
        try {
            const live = await submitCard(firebase, card, name, rental);
            if (fields.current !== card) return;
            owner.current.value = '';
            setPreviewName('');
            fields.current = null;
            card.destroy();
            setState(live ? 'done' : 'test');
        } catch {
            if (fields.current !== card) return;
            setError('Card verification was not confirmed. Check the fields and rental status before retrying.');
            setState('ready');
        } finally {
            lock.current = false;
        }
    }
    if (state === 'done') return <p role="status">Card verified. Checking pickup requirements…</p>;
    if (state === 'test') return <p role="status">Sandbox check finished. Pickup remains blocked.</p>;
    return <section className="rental-card-entry" aria-label="Rental card">
        <h3>Card information</h3>
        {sandbox && <strong>Sandbox · test cards only</strong>}
        <p>Receipt {rental.reference}</p>
        <p>Cardholder, enter your details below. No charge or deposit hold will be made.</p>
        {state === 'loading' && <p role="status">Opening secure card entry…</p>}
        {state === 'unavailable' && <>
            <p role="alert">Secure card entry is unavailable. Keep the rental pending.</p>
            <button className="btn btn-outline-primary" type="button" onClick={() => setLoad(load + 1)}>Retry card entry</button>
        </>}
        <div className="rental-card-layout">
            <div className="rental-card-image" aria-hidden="true">
                <Cards number="" name={previewName} expiry="" cvc="" />
            </div>
            <div className="rental-card-fields">
        <label hidden={!['ready','busy'].includes(state)}>Cardholder name
            <input ref={owner} className="form-control" maxLength={96} autoComplete="off"
                disabled={state !== 'ready'} onChange={event => {
                    setAllowed(false);
                    const typed = event.target.value;
                    setPreviewName(/^[\p{L}\p{M} .,'’-]+$/u.test(typed) ? typed : '');
                }}
                onKeyDown={event => { if (event.key === 'Enter') event.preventDefault(); }}/>
        </label>
        <p>Square will ask for a billing ZIP when you enter a U.S. card.</p>
        <div ref={host} className="rental-card-entry__host"/>
            </div>
        </div>
        {['ready','busy'].includes(state) && <>
            <label className="rental-card-entry__consent">
                <input type="checkbox" disabled={state === 'busy'} checked={allowed}
                    onChange={event => setAllowed(event.target.checked)}/>
                {consent}
            </label>
            {error && <p role="alert">{error}</p>}
            <button type="button" className="btn btn-primary" disabled={!allowed || state === 'busy'} onClick={confirm}>
                {state === 'busy' ? 'Verifying…' : 'Verify card'}
            </button>
        </>}
    </section>;
}
