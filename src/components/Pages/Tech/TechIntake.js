import React, { useEffect, useRef, useState } from 'react';
import { v4 as uuid } from 'uuid';
import wordmark from '../../../assets/usairsoft-wide-logo.png';
import { withFirebase } from '../../Firebase';
import { submitTechOrder } from './techApi';
import './TechIntake.css';

const blank = {
    customerName: '', phone: '', email: '', replica: '',
    serviceType: '', request: '', accessories: '',
};

function validate(details) {
    if (!details.customerName) return ['customerName', 'Enter your name.'];
    if (!details.phone && !details.email) return ['phone', 'Enter a phone number or email address so the shop can reach you.'];
    if (details.phone) {
        const digits = details.phone.replace(/\D/g, '');
        if (!/^[\d+().\s-]+$/.test(details.phone) || digits.length < 7 || digits.length > 15) {
            return ['phone', 'Enter a phone number with 7 to 15 digits.'];
        }
    }
    if (details.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(details.email)) return ['email', 'Enter a valid email address.'];
    if (!details.replica) return ['replica', 'Enter the replica’s make and model, or describe it if you’re unsure.'];
    if (!details.serviceType) return ['serviceType', 'Choose repair, upgrade, or both.'];
    if (!details.request) return ['request', 'Tell us what work you would like done.'];
    return null;
}

export function TechIntake({ firebase, kiosk = false }) {
    const [details, setDetails] = useState(blank);
    const [reference, setReference] = useState('');
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState(null);
    const [idleWarning, setIdleWarning] = useState(false);
    const form = useRef(null);
    const receiptHeading = useRef(null);
    const requestId = useRef(null);
    const submitting = useRef(false);
    const session = useRef(null);

    function clearForm() {
        session.current = {};
        submitting.current = false;
        requestId.current = null;
        setBusy(false);
        setDetails(blank);
        setReference('');
        setError(null);
        setIdleWarning(false);
    }

    useEffect(() => {
        function clearSharedPage() { if (kiosk) clearForm(); }
        function handlePageShow(event) { if (event.persisted) clearSharedPage(); }
        window.addEventListener('pagehide', clearSharedPage);
        window.addEventListener('pageshow', handlePageShow);
        return () => {
            session.current = {};
            window.removeEventListener('pagehide', clearSharedPage);
            window.removeEventListener('pageshow', handlePageShow);
        };
    }, [kiosk]);

    useEffect(() => {
        if (reference) receiptHeading.current?.focus();
    }, [reference]);

    const hasDraft = Object.values(details).some(Boolean);
    useEffect(() => {
        if (!kiosk) return undefined;
        if (reference) {
            const timer = window.setTimeout(clearForm, 120000);
            return () => window.clearTimeout(timer);
        }
        if (!hasDraft) return undefined;
        let warningTimer, clearTimer;
        function restart() {
            window.clearTimeout(warningTimer);
            window.clearTimeout(clearTimer);
            setIdleWarning(false);
            warningTimer = window.setTimeout(() => setIdleWarning(true), 9 * 60000);
            clearTimer = window.setTimeout(clearForm, 10 * 60000);
        }
        restart();
        const events = ['pointerdown', 'keydown', 'input', 'click'];
        events.forEach(name => window.addEventListener(name, restart, true));
        return () => {
            window.clearTimeout(warningTimer);
            window.clearTimeout(clearTimer);
            events.forEach(name => window.removeEventListener(name, restart, true));
        };
    }, [kiosk, hasDraft, reference]);

    function change(event) {
        const { name, value } = event.target;
        setDetails(previous => ({ ...previous, [name]: value }));
        setError(null);
    }

    function inputProps(name) {
        return {
            name,
            value: details[name],
            onChange: change,
            'aria-invalid': error?.field === name || undefined,
            'aria-describedby': error?.field === name ? 'tech-intake-error' : undefined,
        };
    }

    async function submit(event) {
        event.preventDefault();
        if (submitting.current) return;
        const data = Object.fromEntries(Object.entries(details).map(([key, value]) => [key, value.trim()]));
        const issue = validate(data);
        if (issue) {
            const [field, message] = issue;
            setError({ field, message });
            form.current.querySelector('[name="' + field + '"]')?.focus();
            return;
        }
        const currentSession = session.current;
        requestId.current ||= uuid();
        submitting.current = true;
        setBusy(true);
        setError(null);
        try {
            const { id } = await submitTechOrder(firebase, { ...data, requestId: requestId.current });
            if (session.current !== currentSession) return;
            if (!id) throw new Error('The shop could not confirm your submission. Try submitting again.');
            setDetails(blank);
            setReference(id);
        } catch (failure) {
            if (session.current === currentSession) {
                const message = failure instanceof TypeError ? 'Check your connection, then submit again to confirm this request.' : failure.message;
                setError({ message: message || 'The shop could not confirm your submission. Try submitting again.' });
            }
        } finally {
            if (session.current === currentSession) {
                submitting.current = false;
                setBusy(false);
            }
        }
    }

    return <main className="tech-intake">
        <div className="tech-intake__sheet">
            <header className="tech-intake__masthead">
                <img src={wordmark} alt="US Airsoft World" width="265" height="62" />
                <h1>Tech work request</h1>
                {!reference && <p>Submit one form for each airsoft replica you’re bringing in for repair or upgrades.</p>}
            </header>
            {reference ? <section className="tech-intake__receipt">
                <h2 ref={receiptHeading} tabIndex={-1}>Request received</h2>
                <p>Your tech ticket number is <strong className="tech-intake__reference">{reference}</strong></p>
                <p>{kiosk ? 'Show this number to the counter staff when you hand over your replica.' :
                    'Keep this number for drop-off and pickup at US Airsoft World.'}</p>
                <button type="button" className="tech-intake__submit" onClick={clearForm}>{kiosk ? 'Next customer' : 'Start another request'}</button>
            </section> : <form ref={form} onSubmit={submit} noValidate autoComplete={kiosk ? 'off' : 'on'} aria-label="Tech work request">
                <fieldset disabled={busy} className="tech-intake__section">
                    <legend>Contact information</legend>
                    <label>Full name
                        <input {...inputProps('customerName')} required maxLength={100} autoComplete={kiosk ? 'off' : 'name'} />
                    </label>
                    <p id="tech-intake-contact">Enter a phone number or an email so the shop can reach you about this replica.</p>
                    <div className="tech-intake__pair">
                        <label>Phone number
                            <input {...inputProps('phone')} type="tel" maxLength={32} autoComplete={kiosk ? 'off' : 'tel'}
                                aria-describedby={error?.field === 'phone' ? 'tech-intake-error' : 'tech-intake-contact'} />
                        </label>
                        <label>Email address
                            <input {...inputProps('email')} type="email" maxLength={254} autoCapitalize="none" spellCheck={false}
                                autoComplete={kiosk ? 'off' : 'email'} aria-describedby={error?.field === 'email' ? 'tech-intake-error' : 'tech-intake-contact'} />
                        </label>
                    </div>
                </fieldset>
                <fieldset disabled={busy} className="tech-intake__section">
                    <legend>Replica and service</legend>
                    <label>Replica make and model
                        <input {...inputProps('replica')} required maxLength={160} placeholder="If you’re unsure, describe the replica" />
                    </label>
                    <fieldset className="tech-intake__services">
                        <legend>What do you need?</legend>
                        <div>{[['repair', 'Repair'], ['upgrade', 'Upgrade'], ['both', 'Both']].map(([value, label]) =>
                            <label className={details.serviceType === value ? 'is-selected' : ''} key={value}>
                                <input type="radio" name="serviceType" value={value} checked={details.serviceType === value}
                                    required onChange={change} aria-invalid={error?.field === 'serviceType' || undefined}
                                    aria-describedby={error?.field === 'serviceType' ? 'tech-intake-error' : undefined} />{label}
                            </label>)}</div>
                    </fieldset>
                    <label>Work requested
                        <textarea {...inputProps('request')} required rows={4} maxLength={2000} placeholder="Describe the issue or the upgrade you’d like." />
                    </label>
                    <label>Accessories included (optional)
                        <textarea {...inputProps('accessories')} rows={2} maxLength={500} placeholder="List anything you’re leaving with the replica, such as a magazine or case." />
                    </label>
                </fieldset>
                <div className="tech-intake__actions">
                    {error && <p id="tech-intake-error" className="tech-intake__error" role="alert">{error.message}</p>}
                    <button type="submit" className="tech-intake__submit" disabled={busy}>{busy ? 'Submitting…' : 'Submit tech request'}</button>
                    {kiosk && <button type="button" className="tech-intake__clear" disabled={busy} onClick={() => {
                        if (!Object.values(details).some(Boolean) || window.confirm('Clear this customer’s unfinished request?')) clearForm();
                    }}>Clear form</button>}
                </div>
            </form>}
            {idleWarning && <aside className="tech-intake__idle" role="alert">
                <p>This shared iPad will clear your unfinished form in one minute.</p>
                <button type="button" className="tech-intake__submit" onClick={() => setIdleWarning(false)}>Keep editing</button>
            </aside>}
        </div>
    </main>;
}

export default withFirebase(TechIntake);
