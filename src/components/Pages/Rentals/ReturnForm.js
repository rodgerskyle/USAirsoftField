import React, { useState, useRef } from 'react';
import '../../../App.css';
import { withFirebase } from '../../Firebase';
import { TextField, Typography, Button, Paper, CircularProgress, Snackbar } from '@mui/material';
import { ArrowBack } from '@mui/icons-material';
import MuiAlert from '@mui/lab/Alert';
import { v4 as uuid } from 'uuid';
import { runTransaction } from 'firebase/database';
import RentalFinder, { matchesGear } from './RentalFinder';
import RentalIssueReview from './RentalIssueReview';
import { QuickGearDesk } from './QuickGearDesk';
import { releaseUnissuedBirthdayClaim } from './utils/birthdayHolds';
import { gearRows, reservationCounts } from './utils/rentalGear';
import { archiveClosedGear, reservedGearReview } from './utils/closedGearReceipt';
import { confirmInventoryChange } from './utils/confirmInventoryChange';
import { cardCleanupMessage, usesHostedCard } from './utils/rentalHold';
import { matchesRental, rentalIdentity, rentalRows } from './utils/openRental';

const Alert = React.forwardRef((props, ref) => (
    <MuiAlert elevation={6} ref={ref} variant="filled" {...props} />
));

const returnIdentity = form => ({ ...rentalIdentity(form), transaction: form.transaction || null });
const isSelected = (form, identity) => matchesRental(form, identity) && (!identity?.transaction || identity.transaction === form.transaction);
const hasPickupHistory = (form, rows = gearRows(form)) => rows.some(row => row.physicallyIssued || row.checked) ||
    rentalRows(form.gearHistory).some(entry => ['issue', 'swap', 'return'].includes(entry.action));
const owesGear = rows => rows.some(row => row.physicallyIssued && !row.checked);

// Binding the review to the current proof prevents closing a card added at another desk.
const conditionKey = form => usesHostedCard(form) && !cardCleanupMessage(form)
    ? JSON.stringify([form.createRequestId, form.transaction, form.verifiedCard?.proofId]) : null;
const openReviewMessage = 'Resolve the missing or damaged equipment review before closing this rental.';

async function closeRental(firebase, key, expected, discard, review) {
    const fallbackId = uuid();
    const closedAt = new Date().toISOString();
    let receipt;
    let cleanup;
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
        if (form.rentalIssue != null) {
            reason = openReviewMessage;
            return undefined;
        }
        const required = conditionKey(form);
        if (required && required !== review.condition) {
            reason = 'Review the condition of the equipment and current rental card before closing.';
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
        const archive = discard && !usesHostedCard(form) ? {} :
            archiveClosedGear(rentals, form, key, fallbackId, closedAt, discard);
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
                const heldElsewhere = (otherHolds.get(option.value) || 0) + rentalRows(option.repairHolds).length + rentalRows(option.trialHolds).length;
                const released = Math.min(count, Math.max(0, stock - heldElsewhere));
                if (released) options[index] = { ...option, stock: stock - released };
            }
        }
        // Removing the server proof requests cleanup. Only the server can confirm completion.
        cleanup = cardCleanupMessage({
            cardCleanupStatus: form.cardCleanupStatus,
            cardCleanupRequested: form.cardCleanupRequested || form.verifiedCard?.provider === 'square',
        });
        receipt = { name: form.name || '', receipt: form.transaction || '',
            last4: usesHostedCard(form) ? null : String(form.cc?.last4 || form.cc?.number || '').replace(/\D/g, '').slice(-4) || null };
        const next = { ...rentals, ...archive, group: groups, ...(release.size && { options }) };
        return discard ? releaseUnissuedBirthdayClaim(rentals, next, key) : next;
    }, { applyLocally: false });
    if (!result.committed || !receipt) throw new Error(reason || 'The rental form could not be closed. Refresh the rental desk.');
    return { receipt, cleanup };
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
    const cardStatus = index >= 0 ? cardCleanupMessage(rentalForms[index]) : null;
    const needsReview = index >= 0 && rentalForms[index].rentalIssue != null;
    const requiredCondition = index >= 0 ? conditionKey(rentalForms[index]) : null;
    const [reviewedCondition, setReviewedCondition] = useState(null);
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
        if (form.rentalIssue != null) { setError(openReviewMessage); return; }
        const reservations = reservedGearReview(form, props.rentalOptions);
        if (discard && !confirmInventoryChange('Discard ' + (form.name || 'this damaged rental form') + '?', [
            reservations.labels.length ? 'Remove this rental and release its unissued reservations.' : 'Remove this rental form.',
            ...(conditionKey(form) ? ['Confirm no gear was handed out and there is no missing or damaged gear.',
                'Any saved rental card will be disabled in Square.'] : []),
            ...reservations.labels,
        ])) return;
        submitting.current = true;
        setLoading(true);
        setError(null);
        setSuccess(false);
        try {
            const review = discard ? {...reservations, condition:conditionKey(form)} :
                { ...complete, signature: reviewedRelease || '', condition:reviewedCondition };
            const {receipt, cleanup} = await closeRental(firebase, form.key, discard ? returnIdentity(form) : selection.identity, discard, review);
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
            if (cleanup) message += ' ' + cleanup;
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

        setReviewedCondition(null);
        setReviewedRelease(null);
        setComplete(unissued);
    };

    const renderFormList = () => (
        <RentalFinder returning forms={rentalForms} query={query} setQuery={setQuery} busy={loading}
            canDiscard={form => form.rentalIssue == null && (form.size == null || !form.complete) && !hasPickupHistory(form)}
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
            {cardStatus && <p role="status">{cardStatus}</p>}
            {complete.returned.length > 0 && <><p>Save these returns and release any remaining reservations.</p>
                <ul>{complete.returned.map((line, i) => <li key={i}>{line}</li>)}</ul></>}
            {complete.lost?.length > 0 && <><p>Written off as lost</p>
                <ul>{complete.lost.map((line, i) => <li key={i}>{line}</li>)}</ul></>}
            {needsReview && <p role="alert">{openReviewMessage} Select Cancel to review it.</p>}
            {!needsReview && requiredCondition && <label className="rental-reserve-confirm"><input type="checkbox"
                checked={reviewedCondition === requiredCondition}
                onChange={event => setReviewedCondition(event.target.checked ? requiredCondition : null)} />
                All gear is accounted for. No unresolved damage or loss. Disable any saved rental card in Square.
            </label>}
            {complete.signature && <label className="rental-reserve-confirm"><input type="checkbox"
                checked={reviewedRelease === complete.signature}
                onChange={event => setReviewedRelease(event.target.checked ? complete.signature : null)} />
                Release unissued reservations ({complete.labels.join(', ')}).
            </label>}
            <Typography variant="body1" className="completion-text">Email receipt (optional)</Typography>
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
                disabled={loading || needsReview || Boolean(requiredCondition && reviewedCondition !== requiredCondition) || Boolean(complete.signature && reviewedRelease !== complete.signature)}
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
                {cardStatus ? <p role="status">{cardStatus}</p> :
                    <QuickGearDesk key={JSON.stringify(selection)} form={rentalForms[index]} firebase={firebase} initialTag={numberFilter} />}
                {needsReview && <RentalIssueReview form={rentalForms[index]} rentalKey={rentalForms[index].key} firebase={firebase}/>}
                <div className="rental-close-action">
                    {needsReview ? <p>{openReviewMessage}</p> : owesGear(gearRows(rentalForms[index]))
                        ? <p>Return the equipment still with players before closing this form.</p>
                        : <p>Finished with this entire rental? Review and close it.</p>}
                    <Button variant="outlined" disabled={needsReview || owesGear(gearRows(rentalForms[index]))}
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
