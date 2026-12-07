import React, { useEffect, useRef, useState } from 'react';
import { child, onValue } from 'firebase/database';
import { v4 as uuid } from 'uuid';
import { GearTime } from './GearMovementTimes';
import { availableDeskUnits } from './utils/birthdayHolds';
import { confirmInventoryChange } from './utils/confirmInventoryChange';
import { rentalFieldDay } from './utils/rentalActivation';
import { validGearTag } from './utils/rentalGear';
import { issueTrialGear, returnTrialGear } from './utils/trialGearLoans';
import './RentalTrialDesk.css';

const blankItem = () => ({key: uuid(), type: '', number: ''});
const itemText = item => (item.label || item.value) + ' #' + item.number;
const normalize = text => String(text || '').trim().toLowerCase();

export default function RentalTrialDesk({firebase, uid, rentalOptions, catalogPending, rentalForms, birthdayHolds, holdsPending, holdsError}) {
    const [loans, setLoans] = useState(null);
    const [readError, setReadError] = useState('');
    const [retry, setRetry] = useState(0);
    const [borrower, setBorrower] = useState('');
    const [items, setItems] = useState(() => [blankItem()]);
    const [search, setSearch] = useState('');
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState('');
    const [notice, setNotice] = useState('');
    const pending = useRef(false);
    const attempt = useRef(null);

    useEffect(() => {
        setLoans(null);
        setReadError('');
        if (!uid) return;
        let active = true;
        const fail = () => {
            if (active) {
                setLoans(null);
                setReadError('Couldn’t load the outstanding loans.');
            }
        };
        let stop;
        try {
            stop = onValue(child(firebase.rentals(), 'trialLoans'), snapshot => {
                if (active) setLoans(snapshot.val() || {});
            }, fail);
        } catch { fail(); }
        return () => { active = false; stop?.(); };
    }, [firebase, uid, retry]);

    if (!uid) return null;
    const today = rentalFieldDay();
    const catalog = Object.values(rentalOptions || {}).filter(option => option?.value != null);
    const available = new Map(catalog.map(option => [String(option.value), availableDeskUnits(
        {group:rentalForms, options:rentalOptions, trialLoans:loans, birthdayHolds}, option, {date:today}
    )]));
    const selected = items.map(item => catalog.find(option => String(option.value) === item.type));
    const requested = new Map();
    items.forEach(item => requested.set(item.type, (requested.get(item.type) || 0) + 1));
    const exceedsStock = [...requested].some(([type, count]) => type && count > (available.get(type) || 0));
    const tags = items.filter(item => item.type && item.number.trim())
        .map(item => JSON.stringify([item.type, normalize(item.number)]));
    const duplicateTag = tags.length !== new Set(tags).size;
    const blocked = busy || !loans || catalogPending || holdsPending || Boolean(holdsError);
    const complete = borrower.trim() && items.every((item, i) => selected[i] && validGearTag(item.number));
    const canIssue = complete && !blocked && !exceedsStock && !duplicateTag;

    function updateItem(key, field, value) {
        setItems(current => current.map(item => item.key === key ? {...item, [field]:value} : item));
    }

    async function save(signature, write, completeAction) {
        if (pending.current) return;
        pending.current = true;
        setBusy(true);
        setNotice('');
        setError('');
        if (attempt.current?.signature !== signature) attempt.current = {signature, id:uuid()};
        try {
            await write(attempt.current.id);
            attempt.current = null;
            completeAction();
        } catch (failure) {
            setError(failure.message || 'Couldn’t confirm this change. Review the loan and try again.');
        } finally {
            pending.current = false;
            setBusy(false);
        }
    }

    function issue(event) {
        event.preventDefault();
        if (!canIssue || pending.current) return;
        const name = borrower.trim();
        const gear = items.map((item, i) => ({value:selected[i].value, number:item.number.trim()}));
        const labels = gear.map((item, i) => itemText({...item, label:selected[i].label}));
        if (!confirmInventoryChange('Loan this gear to ' + name + ' for today?', labels)) return;
        save(JSON.stringify(['issue', name, gear]), operationId =>
            issueTrialGear({firebase, uid, borrower:name, items:gear, operationId}), () => {
                setNotice('Gear loaned to ' + name + '.');
                setBorrower('');
                setItems([blankItem()]);
                setSearch('');
            });
    }

    function receive(loan, entries) {
        if (pending.current || !entries.length) return;
        if (!confirmInventoryChange('Return gear from ' + loan.borrower + ' to available stock?', entries.map(([,item]) => itemText(item)))) return;
        const itemKeys = entries.map(([key]) => key);
        save(JSON.stringify(['return', loan.id, itemKeys]), operationId =>
            returnTrialGear({firebase, uid, loan, itemKeys, operationId}), () => {
                setNotice('Returned ' + entries.map(([,item]) => itemText(item)).join(', ') + ' from ' + loan.borrower + '.');
            });
    }

    const term = normalize(search);
    const outstanding = Object.values(loans || {}).filter(Boolean).sort((a,b) => a.issuedAt - b.issuedAt);
    const matches = outstanding.filter(loan => normalize(loan.borrower).includes(term) ||
        Object.values(loan.items || {}).some(item => item && normalize(item.number).includes(term)));

    return <section className="rental-trial-desk" aria-label="Free gear loans">
        <h2>Free gear loans</h2>
        <p>Hand out trial gear for the day. Collect it here when the borrower is finished.</p>
        <form className="rental-trial-panel" onSubmit={issue} aria-label="Loan gear">
            <fieldset disabled={blocked}>
                <legend>Loan gear</legend>
                <label>Borrower name or label
                    <input className="form-control" autoComplete="off" maxLength={60} value={borrower}
                        onChange={event => setBorrower(event.target.value)} placeholder="e.g. Jamie, Avery’s parent" required/>
                </label>
                {items.map((item, index) => <div className="rental-trial-item" key={item.key}>
                    <label>Equipment
                        <select className="form-select" required aria-label={'Equipment for item ' + (index + 1)} value={item.type}
                            onChange={event => updateItem(item.key, 'type', event.target.value)}>
                            <option value="">Choose equipment</option>
                            {catalog.map(option => <option key={option.value} value={String(option.value)} disabled={available.get(String(option.value)) <= 0}>
                                {option.label || option.value} ({available.get(String(option.value))} available)
                            </option>)}
                        </select>
                    </label>
                    <label>Item number
                        <input className="form-control" autoComplete="off" spellCheck="false" required maxLength={80}
                            aria-label={'Number on item ' + (index + 1)} value={item.number}
                            onKeyDown={event => { if (event.key === 'Enter') event.preventDefault(); }}
                            onChange={event => updateItem(item.key, 'number', event.target.value)}/>
                    </label>
                    {items.length > 1 && <button type="button" className="btn btn-outline-secondary" aria-label={'Remove item ' + (index + 1)}
                        onClick={() => setItems(current => current.filter(row => row.key !== item.key))}>Remove</button>}
                </div>)}
                {exceedsStock && !blocked && <p role="alert">Fewer units are available. Review the equipment selected.</p>}
                {duplicateTag && <p role="alert">Each unit of the same equipment needs its own item number.</p>}
                {!blocked && !catalog.some(option => available.get(String(option.value)) > 0) && <p role="status">No gear is currently available to loan.</p>}
                <div className="rental-trial-actions">
                    {items.length < 20 && <button type="button" className="btn btn-outline-secondary"
                        onClick={() => setItems(current => [...current, blankItem()])}>Add another item</button>}
                    <button className="btn btn-primary" type="submit" disabled={!canIssue}>Hand out loan</button>
                </div>
            </fieldset>
        </form>
        {error && <p className="alert alert-danger" role="alert">{error}</p>}
        {notice && <p className="alert alert-success" role="status">{notice}</p>}
        <section className="rental-trial-panel" aria-label="Outstanding loans">
            <h3>Gear on loan{loans && ' (' + outstanding.length + ')'}</h3>
            {readError ? <div role="alert">{readError} <button type="button" className="btn btn-link" onClick={() => setRetry(value => value + 1)}>Retry</button></div>
                : !loans ? <p role="status">Loading gear loans…</p> : !outstanding.length ? <p>All loaned gear is back.</p> : <>
                    <label>Find borrower or item number<input type="search" className="form-control" autoComplete="off" value={search}
                        onChange={event => setSearch(event.target.value)}/></label>
                    {!matches.length && <p>No matching loan.</p>}
                    {matches.map(loan => {
                        const entries = Object.entries(loan.items || {}).filter(([, item]) => item);
                        const remaining = entries.filter(([,item]) => !item.returnedAt);
                        return <article className="rental-trial-record" key={loan.id} aria-label={'Loan to ' + loan.borrower}>
                            <h4>{loan.borrower}</h4>
                            <p>{loan.day < today ? 'Still out from ' : 'Issued '}<GearTime value={loan.issuedAt}/>{entries.length > remaining.length && ' · ' + remaining.length + ' of ' + entries.length + ' still out'}</p>
                            <ul>{entries.map(([key, item]) => <li key={key}><span>{itemText(item)}</span>
                                {item.returnedAt ? <small>Returned <GearTime value={item.returnedAt}/></small> :
                                    <button type="button" className="btn btn-outline-primary" disabled={busy}
                                        aria-label={'Return ' + itemText(item) + ' from ' + loan.borrower}
                                        onClick={() => receive(loan, [[key, item]])}>Return</button>}
                            </li>)}</ul>
                            {remaining.length > 1 && <button type="button" className="btn btn-primary" disabled={busy}
                                onClick={() => receive(loan, remaining)}>Return all {remaining.length} items</button>}
                        </article>;
                    })}
                </>}
        </section>
    </section>;
}
