import React, { useState, useRef } from 'react';
import '../../../App.css';
import { withFirebase } from '../../Firebase';
import { TextField, Typography, Button, Paper, CircularProgress, Snackbar } from '@mui/material';
import { ArrowBack } from '@mui/icons-material';
import MuiAlert from '@mui/lab/Alert';
import { v4 as uuid } from 'uuid';
import { runTransaction } from 'firebase/database';
import RentalFinder, { matchesGear } from './RentalFinder';
import { QuickGearDesk } from './QuickGearDesk';
import { releaseUnissuedBirthdayClaim } from './utils/birthdayHolds';
import { gearRows, reservationCounts } from './utils/rentalGear';
import { archiveClosedGear, reservedGearReview } from './utils/closedGearReceipt';
import { confirmInventoryChange } from './utils/confirmInventoryChange';
import { matchesRental, rentalIdentity, rentalRows } from './utils/openRental';

const Alert = React.forwardRef((props, ref) => (
    <MuiAlert elevation={6} ref={ref} variant="filled" {...props} />
));

const returnIdentity = form => ({ ...rentalIdentity(form), transaction: form.transaction || null });
const isSelected = (form, identity) => matchesRental(form, identity) && (!identity?.transaction || identity.transaction === form.transaction);
const hasPickupHistory = (form, rows = gearRows(form)) => rows.some(row => row.physicallyIssued || row.checked) ||
    rentalRows(form.gearHistory).some(entry => ['issue', 'swap', 'return'].includes(entry.action));
const owesGear = rows => rows.some(row => row.physicallyIssued && !row.checked);

async function closeRental(firebase, key, expected, discard, review) {
    const fallbackId = uuid();
    const closedAt = new Date().toISOString();
    let receipt;
    let reason;
    const result = await runTransaction(firebase.rentals(), rentals => {
        receipt = null;
        reason = '';
        // Null on a cold client still needs a compare against the server.
        if (rentals === null) return null;
        const form = rentals.group?.[key];
        if (!isSelected(form, expected)) {
            reason = 'This rental form changed or was already closed. Reopen the rental desk.';
            return undefined;
        }
        const assigned = gearRows(form);
        if (discard && (hasPickupHistory(form, assigned) || (form.size != null && form.complete))) {
            reason = 'This rental has been issued. Open it to check the equipment before returning it.';
            return undefined;
        }
        if (!discard && owesGear(assigned)) {
            reason = 'Check all rental numbers before completing the return.';
            return undefined;
        }

        const currentReview = reservedGearReview(form, rentals.options);
        if (currentReview.signature !== review.signature) {
            reason = 'The unissued reservations changed. Review them before releasing equipment.';
            return undefined;
        }
        if (currentReview.returnedSignature !== review.returnedSignature) {
            reason = 'The returned equipment changed. Review the rental before closing it.';
            return undefined;
        }
        const archive = discard ? {} : archiveClosedGear(rentals, form, key, fallbackId, closedAt);
        const groups = { ...rentals.group };
        delete groups[key];
        const options = { ...rentals.options };
        const catalog = rentalRows(options);
        const byValue = new Map();
        for (const option of catalog) {
            if ((typeof option.value === 'string' && option.value) || Number.isFinite(option.value)) {
                // A duplicated catalog value is ambiguous for older form rows.
                byValue.set(option.value, byValue.has(option.value) ? null : option);
            }
        }
        const release = reservationCounts(form, byValue);
        if (release.size) {
            const otherHolds = new Map();
            for (const other of rentalRows(groups)) {
                if (other.returned) continue;
                for (const [value, count] of reservationCounts(other, byValue)) {
                    otherHolds.set(value, (otherHolds.get(value) || 0) + count);
                }
            }
            for (const [index, option] of Object.entries(options)) {
                const count = option && release.get(option.value);
                if (!count) continue;
                const stock = Number(option.stock) || 0;
                // Historical inventory can be undercounted. Never release units
                // held by another form or inflate stock while closing this one.
                const heldElsewhere = (otherHolds.get(option.value) || 0) + rentalRows(option.repairHolds).length;
                const released = Math.min(count, Math.max(0, stock - heldElsewhere));
                if (released) options[index] = { ...option, stock: stock - released };
            }
        }
        receipt = { name: form.name || '', receipt: form.transaction || '',
            last4: String(form.cc?.last4 || form.cc?.number || '').replace(/\D/g, '').slice(-4) || null };
        const next = { ...rentals, ...archive, group: groups, ...(release.size && { options }) };
        return discard ? releaseUnissuedBirthdayClaim(rentals, next, key) : next;
    }, { applyLocally: false });
    if (!result.committed || !receipt) throw new Error(reason || 'The rental form could not be closed. Refresh the rental desk.');
    return receipt;
}

const ReturnForm = (props) => {
    const { firebase, rentalForms } = props;
    const [selection, setSelection] = useState(() => {
        const form = rentalForms.find(form => props.initialFormKey != null && String(form.key) === String(props.initialFormKey));
        return form ? { key: form.key, identity: returnIdentity(form) } : null;
    });
    const [query, setQuery] = useState('');
    const [numberFilter, setNumberFilter] = useState('');
    const index = rentalForms.findIndex(form => form.key === selection?.key && isSelected(form, selection?.identity));
    const submitting = useRef(false);
    const [error, setError] = useState(null);
    const [complete, setComplete] = useState(false);
    const [reviewedRelease, setReviewedRelease] = useState(null);
    const unissued = index >= 0 ? reservedGearReview(rentalForms[index], props.rentalOptions) : null;
    const [email, setEmail] = useState('');
    const [success, setSuccess] = useState(false);
    const [successMessage, setSuccessMessage] = useState('');
    const [loading, setLoading] = useState(false);

    const handleFormSelect = (selectedIndex) => {
        setReviewedRelease(null);
        setComplete(false);
        setEmail('');
        const matched = gearRows(rentalForms[selectedIndex]).some(row => matchesGear(row, query.trim().toLowerCase()));
        setNumberFilter(matched ? query.trim() : '');
        setSelection({ key: rentalForms[selectedIndex].key, identity: returnIdentity(rentalForms[selectedIndex]) });
    };

    const finish = async (form, discard) => {
        if (!form || submitting.current) return;
        const reservations = reservedGearReview(form, props.rentalOptions);
        if (discard && !confirmInventoryChange('Discard ' + (form.name || 'this damaged rental form') + '?', [
            reservations.labels.length ? 'Remove this rental and release its unissued reservations.' : 'Remove this rental form.',
            ...reservations.labels,
        ])) return;
        submitting.current = true;
        setLoading(true);
        setError(null);
        setSuccess(false);
        try {
            const review = discard ? reservations : { ...complete, signature: reviewedRelease || '' };
            const receipt = await closeRental(firebase, form.key, discard ? returnIdentity(form) : selection.identity, discard, review);
            setSelection(null);
            setQuery('');
            setComplete(false);
            setEmail('');
            const saved = discard ? 'Rental form discarded.' : 'Rental return completed.';
            let message = saved;
            if (!discard && email.trim()) {
                setSuccessMessage(saved + ' Sending receipt…');
                setSuccess(true);
                try {
                    await firebase.sendReceipt()({ ...receipt, email: email.trim() });
                    message = saved + ' Receipt sent.';
                } catch {
                    message = saved + ' Receipt delivery could not be confirmed.';
                }
            }
            setSuccessMessage(form.depositHold ? message + ' Review and release the hold on the payment terminal. Reference: ' + receipt.receipt : message);
            setSuccess(true);
        } catch (failure) {
            setError(failure.message || 'Unable to close the rental. Refresh the rental desk.');
            setComplete(false);
        } finally {
            submitting.current = false;
            setLoading(false);
        }
    };

    const handleValidateAndComplete = () => {
        if (owesGear(gearRows(rentalForms[index]))) {
            setError('Return the equipment still with players before closing this form.');
            return;
        }

        setReviewedRelease(null);
        setComplete(unissued);
    };

    const renderFormList = () => (
        <RentalFinder returning forms={rentalForms} query={query} setQuery={setQuery} busy={loading}
            canDiscard={form => (form.size == null || !form.complete) && !hasPickupHistory(form)}
            discard={form => finish(form, true)}
            onSelect={form => handleFormSelect(rentalForms.indexOf(form))} />
    );

    // Form completion view
    const renderCompletion = () => (
        <Paper elevation={3} className="rental-close-review">
            <Typography variant="h4" className="completion-title">
                Complete rental return
            </Typography>
            <Typography variant="body1">Close the rental for {rentalForms[index].name || 'this group'}.</Typography>
            {complete.returned.length > 0 && <><p>Save these returns and release any remaining reservations.</p>
                <ul>{complete.returned.map((line, i) => <li key={i}>{line}</li>)}</ul></>}
            <Typography variant="body1" className="completion-text">
                Email receipt (optional)
            </Typography>
            {complete.signature && <label className="rental-reserve-confirm"><input type="checkbox"
                checked={reviewedRelease === complete.signature}
                onChange={event => setReviewedRelease(event.target.checked ? complete.signature : null)} />
                Release unissued reservations ({complete.labels.join(', ')}).
            </label>}
            <TextField
                fullWidth
                variant="outlined"
                label="Email Address"
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="email-input"
            />
            <Button
                variant="contained"
                color="primary"
                onClick={() => finish(rentalForms[index], false)}
                className="complete-button"
                disabled={loading || Boolean(complete.signature && reviewedRelease !== complete.signature)}
            >
                {loading ? <CircularProgress size={32} color="inherit" /> : 'Confirm rental close'}
            </Button>
            <Button type="button" disabled={loading} onClick={() => { setComplete(false); setReviewedRelease(null); }}>Cancel</Button>

        </Paper>
    );

    // Return form details view
    const renderReturnFormDetails = () => (
        <div className="return-form-details">
            <div className="header-actions">
                <Button
                    variant="outlined"
                    startIcon={<ArrowBack />}
                    onClick={() => setSelection(null)}
                >
                    Back
                </Button>

            </div>

            <Paper elevation={3} className="rentals-table-container">
                <Typography variant="h6" className="group-name">
                    Group: {rentalForms[index]?.name}
                </Typography>
                <QuickGearDesk key={JSON.stringify(selection)} form={rentalForms[index]} firebase={firebase} initialTag={numberFilter} />
                <div className="rental-close-action">
                    {owesGear(gearRows(rentalForms[index]))
                        ? <p>Return the equipment still with players before closing this form.</p>
                        : <p>Finished with this entire rental? Review and close it.</p>}
                    <Button variant="outlined" disabled={owesGear(gearRows(rentalForms[index]))}
                        onClick={handleValidateAndComplete}>Complete Form</Button>
                </div>
            </Paper>
        </div>
    );

    return (
        <div className="return-form-root">
            <>
                {index === -1 ? (
                    renderFormList()
                ) : complete ? (
                    renderCompletion()
                ) : (
                    renderReturnFormDetails()
                )}
                <Snackbar
                    open={!!error || success}
                    autoHideDuration={6000}
                    onClose={() => {
                        setError(null);
                        setSuccess(false);
                    }}
                >
                    <Alert
                        severity={error ? "error" : "success"}
                        onClose={() => {
                            setError(null);
                            setSuccess(false);
                        }}
                    >
                        {error || successMessage}
                    </Alert>
                </Snackbar>
            </>
        </div>
    );
};

export default withFirebase(ReturnForm);
