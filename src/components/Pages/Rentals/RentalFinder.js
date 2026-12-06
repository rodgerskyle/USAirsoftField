import React from 'react';
import { GearScan } from './QuickGearDesk';
import { gearRows } from './utils/rentalGear';
import { rentalRows } from './utils/openRental';
import './rental-service.css';

const normalize = text => String(text || '').trim().toLowerCase();
export const matchesGear = (row, term) => Boolean(term && (normalize(row.name).includes(term) ||
    normalize(row.number) === term || row.previousNumbers?.some(item => normalize(item.number) === term)));

export default function RentalFinder({ forms, query, setQuery, onSelect, returning, discard, canDiscard, busy }) {
    const [showAll, setShowAll] = React.useState(false);
    const term = normalize(query);
    const found = [];
    for (const form of forms) {
        const rows = gearRows(form);
        const out = rows.filter(row => row.physicallyIssued && !row.checked).length;
        const people = rentalRows(form.participants);
        const names = term ? [...new Set([
            ...people.filter(person => normalize(person.name).includes(term)).map(person => person.name),
            ...rows.filter(row => matchesGear(row, term)).map(row => row.name),
        ])] : [];
        if (!term || names.length || normalize(form.name).includes(term)) found.push({form, out, names});
    }
    // Put rentals with equipment still out first. Keep the existing order within each group.
    if (returning) found.sort((a, b) => Number(b.out > 0) - Number(a.out > 0));
    const outOnly = found.filter(record => record.out > 0 || record.form.rentalIssue != null);
    const separateWaiting = returning && !term && outOnly.length > 0 && outOnly.length < found.length;
    const visible = separateWaiting && !showAll ? outOnly : found;
    return <section className="rental-finder">
        <h2>{returning ? 'Return or swap gear' : 'Edit a rental'}</h2>
        <div className="rental-form-search">
            <label>Find group, renter, or equipment number
                <input type="search" className="form-control" autoComplete="off" value={query}
                    placeholder="Name or gear number" onChange={event => setQuery(event.target.value)} />
            </label>
            {query && <button className="btn btn-outline-secondary" type="button" onClick={() => setQuery('')}>Clear</button>}
            {returning && <GearScan onScan={setQuery} />}
        </div>
        {!found.length && <p role="status">{forms.length ? 'No matching open rentals.' : 'No open rentals.'}</p>}
        <ul className="rental-finder-list">
            {visible.map(({ form, out, names }) => {
                const allowDiscard = returning && canDiscard(form);
                const damaged = allowDiscard && form.size == null;
                const name = form.name || 'Unnamed rental';
                return <li key={form.key}>
                    <div>
                        <strong>{name}</strong>
                        {names.length > 0 && <span>{names.join(', ')}</span>}
                        <span>{damaged ? 'Incomplete rental' : out ? out + (out === 1 ? ' item out' : ' items out') :
                            returning ? 'No gear out' : !form.complete ? 'Needs review' : 'Open'}
                            {form.rentalIssue != null && ' · Missing or damaged gear review'}
                            {form.playDate && ' · ' + form.playDate}
                        </span>
                    </div>
                    {allowDiscard && <button type="button" className="btn btn-outline-danger" disabled={busy}
                        aria-label={damaged ? 'Discard damaged rental form' : 'Discard rental reservation for ' + name}
                        onClick={() => discard(form)}>Discard</button>}
                    {!damaged && <button type="button" className={'btn btn-' + (returning && !out ? 'outline-primary' : 'primary')}
                        disabled={busy} onClick={() => onSelect(form)}
                        aria-label={returning ? 'Return rental for ' + name : undefined}>
                        {returning ? (out ? 'Return or swap' : 'Review') : 'Edit Form'}
                    </button>}
                </li>;
            })}
        </ul>
        {separateWaiting && <button type="button" className="btn btn-outline-secondary" aria-expanded={showAll}
            onClick={() => setShowAll(value => !value)}>
            {showAll ? 'Hide rentals with no gear out' : 'Show rentals with no gear out (' + (found.length - outOnly.length) + ')'}
        </button>}
    </section>;
}
