import React, { Component } from 'react';
import '../../App.css';
import './FrontDeskForms.css';

import { withFirebase } from '../Firebase';
import { withAuthorization } from '../session';
import { child, onValue } from 'firebase/database';

import { Container, Col, Breadcrumb, Spinner, Row } from 'react-bootstrap/';

import { Calendar, Views, momentLocalizer } from 'react-big-calendar';
import 'react-big-calendar/lib/css/react-big-calendar.css';
import moment from 'moment';
import { DateTime } from 'luxon';

import { LinkContainer } from 'react-router-bootstrap';

import * as ROLES from '../constants/roles';
import { Helmet } from 'react-helmet-async';
import {
    Dialog, DialogActions, DialogContent, DialogTitle, Button,
    TextField, Checkbox, FormControlLabel, Radio, RadioGroup
} from '@mui/material';
import { Add, Delete, Save } from '@mui/icons-material';
import PartyBookingCheckInLink from './PartyBookingCheckInLink';
import { requestStaffFieldTool } from '../constants/fieldStaffApi';
import { isPartyType, partyTypeLabel, partyBookingKey } from '../constants/partyBookingKey';
import { partyBalance, partyPaymentDraft, partyPaymentError, samePartyPayment } from '../constants/partyPayment';
import { newPartyBookingId, normalizePartyCreator } from '../constants/partyCalendarRecords';

import { mutateCalendarWithBirthdayHold, recoverBirthdayCalendarChange, reviewBirthdayCalendarChange } from '../constants/calendarBirthdayHold';
import AuthUserContext from '../session/context';
import { confirmInventoryChange } from './Rentals/utils/confirmInventoryChange';

const fieldZone = { zone: 'America/Los_Angeles' };
const fieldClock = date => DateTime.fromJSDate(date, fieldZone);
// The calendar grid expects browser-local dates. Keep Pacific wall time on its axes.
const gridDate = date => fieldClock(date).setZone('local', { keepLocalTime: true }).toJSDate();

function samePartyBooking(left, right) {
    return Boolean(left && right && ['bookingId', 'title', 'size', 'start', 'end', 'organizerFirstName', 'organizerPhone'].every(field => left[field] === right[field]));
}

function PartyTypeSelect({ value, onChange }) {
    return <label className="desk-party-type">Party type
        <select className="form-select" value={value} onChange={event => onChange(event.target.value)}>
            {!value && <option value="" disabled>Type not set</option>}
            <option value="airsoft">Airsoft</option>
            <option value="nerf">Nerf</option>
        </select>
    </label>;
}

// Keep the same four symbols on the calendar and the Field Companion day list.
const paymentKey = {
    full: { label: 'Paid in full', path: 'M4 10l4 4 8-9' },
    partial: { label: 'Partially paid', path: 'M10 2a8 8 0 1 0 0 16 8 8 0 1 0 0-16 M10 2v16' },
    deposit: { label: 'Deposit only', path: 'M10 2v10 M5 8l5 5 5-5 M3 15v2h14v-2' },
    unpaid: { label: 'Unpaid', path: 'M10 2a8 8 0 1 0 0 16 8 8 0 1 0 0-16 M10 6v4 M10 14v.1' },
};

function paymentKind(event) {
    if (event.paymentStatus === 'full' || event.paymentStatus === 'partial') return event.paymentStatus;
    return event.deposit === true ? 'deposit' : 'unpaid';
}

function PaymentIcon({ kind }) {
    return <svg aria-hidden="true" focusable="false" className="party-payment-icon" viewBox="0 0 20 20"
        fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
        <path d={paymentKey[kind].path} />
        {kind === 'partial' && <path d="M10 2a8 8 0 0 0 0 16Z" fill="currentColor" stroke="none" />}
    </svg>;
}

function PaymentLegend() {
    return <div className="party-payment-legend" role="group" aria-label="Payment legend">
        <strong>Payment status</strong>
        {Object.entries(paymentKey).map(([kind, item]) =>
            <span key={kind} className={'party-payment-' + kind}><PaymentIcon kind={kind} />{item.label}</span>)}
    </div>;
}

const partyTitle = event => `${partyTypeLabel(event.partyType)} · ${event.title}${event.size ? ' (' + event.size + ')' : ''}`;
const partyTooltip = event => partyTitle(event) + ' · ' + paymentKey[paymentKind(event)].label;
const partyStyle = event => ({ className: 'party-payment-event party-payment-' + paymentKind(event) });

function CalendarParty({ event }) {
    const kind = paymentKind(event);
    return <span className="party-payment-caption" title={partyTooltip(event)}>
        <PaymentIcon kind={kind} />
        <span className="party-payment-name">{event.title}{event.size ? ' (' + event.size + ')' : ''} · {partyTypeLabel(event.partyType)}</span>
        <span className="party-payment-label">{paymentKey[kind].label}</span>
    </span>;
}

const calendarComponents = { event: CalendarParty };

function PartyPayment({ payment, onChange, disabled, error }) {
    const { deposit, depositAmt, receipt, paymentStatus, paidAmount } = payment;
    const balance = partyBalance(payment);
    const total = paymentStatus !== 'basic';
    return <fieldset className="desk-party-payment" disabled={disabled}>
        <legend>Party payment</legend>
        <FormControlLabel label="Deposit received" control={<Checkbox checked={deposit}
            onChange={event => onChange({ deposit: event.target.checked })} />} />
        <RadioGroup row aria-label="Payment status" value={paymentStatus}
            onChange={event => onChange({ paymentStatus: event.target.value, paidAmount: '' })}>
            <FormControlLabel value="basic" control={<Radio />} label={deposit ? 'Deposit only' : 'Unpaid'} />
            <FormControlLabel value="partial" control={<Radio />} label="Partially paid" />
            <FormControlLabel value="full" control={<Radio />} label="Paid in full" />
        </RadioGroup>
        <div className="desk-payment-fields">
            <TextField label="Total party cost ($)" autoComplete="off" value={payment.totalCost ?? ''}
                inputProps={{ inputMode: 'decimal' }} onChange={event => onChange({ totalCost: event.target.value })} />
            {deposit && <TextField label="Deposit amount ($)" required autoComplete="off" value={depositAmt}
                inputProps={{ inputMode: 'decimal' }} onChange={event => onChange({ depositAmt: event.target.value })} />}
            {total && <TextField label="Total paid ($)" required autoComplete="off" value={paidAmount}
                inputProps={{ inputMode: 'decimal' }} helperText="Include any deposit."
                onChange={event => onChange({ paidAmount: event.target.value })} />}
            {(deposit || total) && <TextField label="Receipt #" autoComplete="off" value={receipt}
                onChange={event => onChange({ receipt: event.target.value })} />}
        </div>
        <div className="desk-party-balance" aria-live="polite" aria-atomic="true">
            <span>Balance due</span>
            {balance === null ? <small>{payment.totalCost?.trim() ? 'Check the amounts' : 'Enter the party cost'}</small> : <strong>{balance}</strong>}
        </div>
        {error && <p role="status" className="mb-0 mt-2">{error}</p>}
    </fieldset>;
}

function BookingTime({ label, hour, minute, onHour, onMinute }) {
    const minutes = [0, 10, 20, 30, 40, 50];
    if (Number.isInteger(minute) && !minutes.includes(minute)) minutes.push(minute);
    return (
        <fieldset className="desk-booking-time">
            <legend>{label}</legend>
            <label>Hour
                <select className="form-select" value={hour} onChange={e => onHour(Number(e.target.value))}>
                    {Array.from({ length: 24 }, (_, value) => (
                        <option key={value} value={value}>{value % 12 || 12} {value < 12 ? 'AM' : 'PM'}</option>
                    ))}
                </select>
            </label>
            <label>Minutes
                <select className="form-select" value={minute} onChange={e => onMinute(Number(e.target.value))}>
                    {minutes.sort((a, b) => a - b).map(value => <option key={value} value={value}>{String(value).padStart(2, '0')}</option>)}
                </select>
            </label>
        </fieldset>
    );
}

class Birthday extends Component {
    static contextType = AuthUserContext;

    constructor(props) {
        super(props);

        this.state = {
            events: [],
            obj: null,
            loading: true,
            saving: false,
            saveError: '',
            refreshFailures: [],
            pendingHoldChanges: [],
            recoveryError: '',
            recovering: false,
            lastSaved: null,
            cancellationMessage: '',
            refreshing: false,
            start: null,
            end: null,
            showDialog: false,
            editDialog: false,
            title: '',
            createdByName: '',
            organizerFirstName: '',
            organizerPhone: '',
            size: '',
            partyType: 'airsoft',
            payment: partyPaymentDraft(),
            notes: '',
            index: null,
            startTimeHours: '',
            startTimeMinutes: '',
            endTimeHours: '',
            endTimeMinutes: '',
        }
    }

    // Handles the logic on click for each day on the Calendar
    handleSelect = ({ start }) => {
        const fieldDay = DateTime.fromISO(moment(start).format('YYYY-MM-DD'), fieldZone);
        const opens = fieldDay.set({ hour: 6 }).toJSDate();
        const closes = fieldDay.set({ hour: 20 }).toJSDate();
        this.setState({
            cancellationMessage: '', lastSaved: null, partyType: 'airsoft', start: opens, end: closes, startTimeHours: 6, startTimeMinutes: 0,
            endTimeHours: 20, endTimeMinutes: 0, showDialog: true, saveError: '', createdByName: '',
        });
    }

    // Handles the logic on click for existing event
    handleEdit = (event) => {
        // Use the last saved booking for the check-in link while staff edit the form.
        this.setState({
            cancellationMessage: '', lastSaved: null, index: event.index,
            title: event.title ?? '',
            organizerFirstName: event.organizerFirstName ?? '',
            organizerPhone: event.organizerPhone ?? '',
            partyType: isPartyType(event.partyType) ? event.partyType : '',
            size: event.size ?? '',
            notes: event.notes ?? '',
            payment: partyPaymentDraft(event),
            start: new Date(event.start),
            end: new Date(event.end),
            savedBooking: this.state.obj?.[event.index],
            originalCalendar: this.state.obj,
            startTimeHours: fieldClock(event.start).hour,
            startTimeMinutes: fieldClock(event.start).minute,
            endTimeHours: fieldClock(event.end).hour,
            endTimeMinutes: fieldClock(event.end).minute,
            editDialog: true,
            saveError: '',
        });
    }

    refreshLinkedGroups = async (bookingId, uid) => {
        try {
            await requestStaffFieldTool(this.props.firebase, uid, '/api/check-in-groups', {
                method: 'POST', body: { action: 'refreshPartyCalendar', bookingId },
            });
            if (this.mounted) this.setState(state => ({
                refreshFailures: state.refreshFailures.filter(id => id !== bookingId),
            }));
        } catch {
            if (this.mounted) this.setState(state => ({
                refreshFailures: [...new Set([...state.refreshFailures, bookingId])],
            }));
        }
    }

    retryRefresh = async () => {
        if (this.state.refreshing) return;
        this.setState({ refreshing: true });
        const uid = this.props.firebase.auth.currentUser?.uid;
        for (const id of this.state.refreshFailures) await this.refreshLinkedGroups(id, uid);
        if (this.mounted) this.setState({ refreshing: false });
    }

    saveBooking = async action => {
        if (this.writePending) return;
        const { index, savedBooking, originalCalendar, title, size, partyType, payment, notes, start, end } = this.state;
        const uid = this.props.firebase.auth.currentUser?.uid;
        if (!uid) {
            this.setState({ saveError: 'Sign in again to update the Party Calendar.' });
            return;
        }
        const contact = {
            organizerFirstName: this.state.organizerFirstName.trim() || null,
            organizerPhone: this.state.organizerPhone.trim() || null,
        };
        const values = { title, size, ...contact, ...(partyType && { partyType }), payment, notes, start: start?.toJSON(), end: end?.toJSON() };
        if (action === 'create') values.createdByName = this.state.createdByName;
        const changesRentalWindow = action === 'remove' || (savedBooking && (
            title.trim() !== savedBooking.title.trim() || Date.parse(values.start) !== Date.parse(savedBooking.start) ||
            Date.parse(values.end) !== Date.parse(savedBooking.end)
        ));
        if (savedBooking?.bookingId && changesRentalWindow && !ROLES.canUseRentalDesk(this.context?.roles)) {
            this.setState({ saveError: 'Use a staff rental desk account to rename, move, or cancel this booking and update its rental availability.' });
            return;
        }
        this.writePending = true;
        this.setState({ saving: true, saveError: '' });
        try {
            if (action === 'create' && !this.draftBookingId) this.draftBookingId = newPartyBookingId();
            const saved = await mutateCalendarWithBirthdayHold(this.props.firebase, {
                action, original: savedBooking, originalCalendar, index, values,
                bookingId: action === 'create' ? this.draftBookingId : undefined,
            }, confirmInventoryChange);
            if (!saved) return;
            const { bookingId: savedId, refreshBookingIds } = saved;
            if (this.mounted) {
                this.resetDialog();
                if (action === 'remove') this.setState({ cancellationMessage: 'Party canceled. Review any paid rental form and collect gear already picked up.' });
                if (action !== 'remove') this.setState({ lastSaved: {
                    bookingId: savedId, title, size, ...contact, ...(partyType && { partyType }), start: values.start, end: values.end,
                } });
            }
            for (const bookingId of refreshBookingIds) await this.refreshLinkedGroups(bookingId, uid);
        } catch (error) {
            if (this.mounted) this.setState({ saveError: error.message || 'The booking could not be saved. Reopen it and try again.' });
        } finally {
            this.writePending = false;
            if (this.mounted) this.setState({ saving: false });
        }
    }

    createEvent = () => this.saveBooking('create');
    handleUpdate = () => this.saveBooking('edit');
    handleRemoval = () => this.saveBooking('remove');
    handleClose = () => { if (!this.writePending) this.resetDialog(); };
    handleEditClose = this.handleClose;

    resetDialog = () => {
        this.draftBookingId = null;
        this.setState({
            showDialog: false, editDialog: false, savedBooking: null, originalCalendar: null, saveError: '',
            title: '', size: '', createdByName: '', organizerFirstName: '', organizerPhone: '', partyType: 'airsoft', payment: partyPaymentDraft(), notes: '',
            index: null, start: null, end: null,
            startTimeHours: '', startTimeMinutes: '', endTimeHours: '', endTimeMinutes: '',
        });
    }

    // Handles dialog change for title (group name)
    handleGroupName = (val) => {
        this.setState({ title: val })
    }

    // Handles dialog change for size
    handleSize = (val) => {
        this.setState({ size: val })
    }

    // Handles dialog change for notes
    handleNotes = (val) => {
        this.setState({ notes: val })
    }

    moveBookingDate = value => {
        if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return;
        this.setState(({ start, end }) => {
            const newDate = DateTime.fromISO(value, fieldZone);
            if (!start || !end || !newDate.isValid) return null;
            const days = newDate.diff(fieldClock(start).startOf('day'), 'days').days;
            return { start: fieldClock(start).plus({ days }).toJSDate(), end: fieldClock(end).plus({ days }).toJSDate() };
        });
    };

    // Handles start time for calendar selection
    handleStartHour = (val) => {
        this.setState({ start: fieldClock(this.state.start).set({ hour: val }).toJSDate(), startTimeHours: val });
    }

    // Handles start time for calendar selection
    handleStartMinutes = (val) => {
        this.setState({ start: fieldClock(this.state.start).set({ minute: val }).toJSDate(), startTimeMinutes: val });
    }

    // Handles start time for calendar selection
    handleEndHour = (val) => {
        this.setState({ end: fieldClock(this.state.end).set({ hour: val }).toJSDate(), endTimeHours: val });
    }

    // Handles start time for calendar selection
    handleEndMinutes = (val) => {
        this.setState({ end: fieldClock(this.state.end).set({ minute: val }).toJSDate(), endTimeMinutes: val });
    }

    componentDidMount() {
        this.mounted = true;
        if (ROLES.canUseRentalDesk(this.context?.roles)) {
            const guards = child(this.props.firebase.rentals(), 'birthdayCalendarGuards');
            this.unsubscribeGuards = onValue(guards, snapshot => {
                this.setState({ pendingHoldChanges: Object.entries(snapshot.val() || {}).filter(([, guard]) => guard?.status === 'pending') });
            }, () => this.setState({ recoveryError: 'Could not check for interrupted rental hold changes. Reload the calendar to retry.' }));
        }
        const params = new URLSearchParams(window.location.search);
        const target = params.get('bookingId');
        const partyKey = params.get('partyKey');
        const partyDate = params.get('partyDate');
        const date = params.get('newBooking');
        if (!target && !partyKey && /^\d{4}-\d{2}-\d{2}$/.test(date || '') && DateTime.fromISO(date, fieldZone).isValid) {
            this.handleSelect({ start: new Date(date + 'T12:00:00') });
        }
        let openRequested = /^[a-f0-9]{64}$/.test(target || partyKey || '');
        this.unsubscribe = onValue(this.props.firebase.calendar(), snapshot => {
            const rows = snapshot.val() || {};
            const events = Object.entries(rows)
                .filter(([, row]) => row && typeof row === 'object')
                .map(([index, row]) => ({ ...row, index, start: new Date(row.start), end: new Date(row.end) }));
            this.setState(state => {
                const current = state.lastSaved && Object.values(rows).find(row => row?.bookingId === state.lastSaved.bookingId);
                return {
                    events, obj: rows, loading: false,
                    lastSaved: samePartyBooking(state.lastSaved, current) ? state.lastSaved : current || null,
                };
            }, () => {
                if (!openRequested) return;
                openRequested = false;
                if (!target) {
                    this.openCompanionBooking(partyKey, partyDate);
                    return;
                }
                const selected = events.find(event => event.bookingId === target);
                if (selected) this.handleEdit(selected);
                else this.setState({ recoveryError: 'This party is no longer on the calendar.' });
            });
        });
    }

    // Companion identifies even legacy parties by the saved date and booking key.
    openCompanionBooking = async (key, date) => {
        const rows = this.state.obj;
        const candidates = this.state.events.filter(event => fieldClock(event.start).toISODate() === date);
        const matches = await Promise.all(candidates.map(async event => await partyBookingKey(event) === key ? event : null))
            .then(found => found.filter(Boolean)).catch(() => []);
        if (!this.mounted || this.state.editDialog || this.state.showDialog) return;
        if (matches.length === 1 && this.state.obj === rows) this.handleEdit(matches[0]);
        else this.setState({ recoveryError: 'This party changed or could not be identified. Refresh the calendar and select the booking.' });
    };

    recoverHold = async (id, guard) => {
        if (this.state.recovering || this.writePending) return;
        this.setState({ recovering: true, recoveryError: '' });
        try {
            const review = await reviewBirthdayCalendarChange(this.props.firebase, id, guard.oldBooking, guard.newBooking, confirmInventoryChange, true);
            if (review.declined) return;
            await recoverBirthdayCalendarChange(this.props.firebase, id, guard, review.checkReview);
            await this.refreshLinkedGroups(id, this.props.firebase.auth.currentUser.uid);
        } catch (error) {
            if (this.mounted) this.setState({ recoveryError: error.message || 'Could not finish the rental hold change. Reload and retry.' });
        } finally {
            if (this.mounted) this.setState({ recovering: false });
        }
    };

    componentWillUnmount() {
        this.mounted = false;
        this.unsubscribe?.();
        this.unsubscribeGuards?.();
    }

    render() {
        const localizer = momentLocalizer(moment)
        const {
            events, loading, showDialog, start, end, payment, createdByName,
            notes, editDialog, title, size, organizerFirstName, organizerPhone, savedBooking,
            startTimeHours, startTimeMinutes, endTimeHours, endTimeMinutes
        } = this.state
        const paymentError = samePartyPayment(payment, partyPaymentDraft(savedBooking)) ? '' : partyPaymentError(payment);
        const paymentFields = <PartyPayment payment={payment} disabled={this.state.saving} error={paymentError}
            onChange={patch => this.setState(state => ({ payment: { ...state.payment, ...patch } }))} />;
        const validCreator = Boolean(normalizePartyCreator(createdByName));
        const bookedBy = normalizePartyCreator(savedBooking?.createdByName);
        const bookingChanged = savedBooking && (
            organizerFirstName.trim() !== (savedBooking.organizerFirstName || '') ||
            organizerPhone.trim() !== (savedBooking.organizerPhone || '') ||
            title !== savedBooking.title || String(size) !== String(savedBooking.size ?? '') ||
            start?.getTime() !== Date.parse(savedBooking.start) || end?.getTime() !== Date.parse(savedBooking.end)
        );
        const organizerFields = <Row className="mb-2">
            <Col>
                <TextField label="Organizer first name" value={organizerFirstName} fullWidth autoComplete="off"
                    inputProps={{ maxLength: 60 }} onChange={event => this.setState({ organizerFirstName: event.target.value })} />
            </Col>
            <Col>
                <TextField label="Organizer mobile number" value={organizerPhone} fullWidth autoComplete="off" type="tel"
                    inputProps={{ maxLength: 32 }} onChange={event => this.setState({ organizerPhone: event.target.value })} />
            </Col>
        </Row>;
        const VM = Views.MONTH
        return (
            <div className="admin-container admin-compact-page admin-birthday-page">
                <Helmet>
                    <title>Party Calendar | US Airsoft World</title>
                </Helmet>
                {loading ?
                    <Row className="justify-content-row padding-5px"><Spinner animation="border" /></Row> :
                    <Container className="admin-content">
                        <h2 className="admin-header">Party Calendar</h2>
                        <Breadcrumb className="admin-breadcrumb">
                            {window.location.href.indexOf("admin") > -1 ?
                                <LinkContainer to="/admin">
                                    <Breadcrumb.Item>Admin</Breadcrumb.Item>
                                </LinkContainer>
                                :
                                <LinkContainer to="/dashboard">
                                    <Breadcrumb.Item>Dashboard</Breadcrumb.Item>
                                </LinkContainer>
                            }
                            <Breadcrumb.Item active>Party Calendar</Breadcrumb.Item>
                        </Breadcrumb>
                        {this.state.cancellationMessage && <p role="status">{this.state.cancellationMessage}</p>}
                        {this.state.recoveryError && <p role="alert">{this.state.recoveryError}</p>}
                        {!this.state.saving && this.state.pendingHoldChanges.map(([id, guard]) => <div key={id} className="alert alert-warning">
                            Rental availability is held while the calendar change for {guard.oldBooking?.title || 'this party'} finishes.{' '}
                            <button type="button" className="btn btn-outline-primary" disabled={this.state.recovering}
                                onClick={() => this.recoverHold(id, guard)}>Recover interrupted change</button>
                        </div>)}
                        {this.state.refreshFailures.length > 0 && <div role="status" className="alert alert-warning">
                            The booking change is saved. Linked group details still need to refresh.{' '}
                            <button type="button" className="btn btn-sm btn-outline-primary" disabled={this.state.refreshing} onClick={this.retryRefresh}>
                                {this.state.refreshing ? 'Refreshing…' : 'Retry group update'}
                            </button>
                        </div>}
                        {this.state.lastSaved && <PartyBookingCheckInLink firebase={this.props.firebase} booking={this.state.lastSaved} afterSave />}
                        <form className="desk-booking-create" onSubmit={event => {
                            event.preventDefault();
                            this.handleSelect({ start: new Date(event.currentTarget.elements.bookingDate.value + 'T12:00:00') });
                        }}>
                            <label>Booking date
                                <input name="bookingDate" className="form-control" type="date" required
                                    defaultValue={DateTime.now().setZone(fieldZone.zone).toISODate()} />
                            </label>
                            <button type="submit" className="btn btn-primary">Add booking</button>
                        </form>
                        <div className="div-main-birthday admin-panel-card">
                            <PaymentLegend />
                            <Calendar
                                selectable
                                localizer={localizer}
                                events={events}
                                defaultView={VM}
                                scrollToTime={new Date(1970, 1, 1, 6)}
                                defaultDate={gridDate(new Date())}
                                getNow={() => gridDate(new Date())}
                                onSelectEvent={event => this.handleEdit(event)}
                                onSelectSlot={this.handleSelect}
                                titleAccessor={partyTitle}
                                tooltipAccessor={partyTooltip}
                                eventPropGetter={partyStyle}
                                components={calendarComponents}
                                startAccessor={event => gridDate(event.start)}
                                endAccessor={event => gridDate(event.end)}
                                popup
                            />
                        </div>
                        <div>
                            <Dialog
                                open={showDialog}
                                className="dialog-create-birthday"
                                onClose={this.handleClose}>
                                <DialogTitle>
                                    {`New booking · ${start ? fieldClock(start).toLocaleString(DateTime.DATE_MED) : ''} · Pacific time`}
                                </DialogTitle>
                                <DialogContent className="content-create-birthday">
                                    {this.state.saveError && <p role="alert" className="alert alert-warning">{this.state.saveError}</p>}
                                    <PartyTypeSelect value={this.state.partyType} onChange={partyType => this.setState({ partyType })} />
                                    <div className="desk-booking-times">
                                        <BookingTime label="Start time" hour={startTimeHours} minute={startTimeMinutes}
                                            onHour={this.handleStartHour} onMinute={this.handleStartMinutes} />
                                        <BookingTime label="End time" hour={endTimeHours} minute={endTimeMinutes}
                                            onHour={this.handleEndHour} onMinute={this.handleEndMinutes} />
                                    </div>
                                    <Row className='mb-2'>
                                        <Col>
                                            <TextField
                                                label="Group Name"
                                                type="text"
                                                autoFocus
                                                autoComplete={null}
                                                onChange={(e) => this.handleGroupName(e.target.value)}
                                                variant="outlined" />
                                        </Col>
                                        <Col>
                                            <TextField
                                                label="Group Size"
                                                type="text"
                                                autoComplete={null}
                                                onChange={(e) => this.handleSize(e.target.value)}
                                                variant="outlined" />
                                        </Col>
                                    </Row>
                                    {organizerFields}
                                    <Row className="mb-2">
                                        <Col>
                                            <TextField label="Booked by (staff name)" required fullWidth autoComplete="off"
                                                value={createdByName} inputProps={{ maxLength: 80 }} disabled={this.state.saving}
                                                error={Boolean(createdByName) && !validCreator}
                                                helperText={createdByName && !validCreator ? 'Enter a staff name with at least one letter.' : 'Enter your name to create this booking.'}
                                                onChange={event => this.setState({ createdByName: event.target.value })} />
                                        </Col>
                                    </Row>
                                    <Row className="row-notes-birthday">
                                        <Col>
                                            <TextField
                                                label="Additional Notes"
                                                fullWidth
                                                multiline
                                                rows={4}
                                                value={notes}
                                                onChange={(e) => this.handleNotes(e.target.value)}
                                                variant="outlined"
                                            />
                                        </Col>
                                    </Row>
                                    {paymentFields}
                                </DialogContent>
                                <DialogActions className="actions-create-birthday">
                                    <Col md={8}>
                                        <Button disabled={this.state.saving || !validCreator || Boolean(paymentError)} onClick={this.createEvent} type="button" variant="contained" color="primary"
                                            endIcon={<Add />}>
                                            Create
                                        </Button>
                                    </Col>
                                    <Col md={4} className="justify-content-flex-end-col">
                                        <Button onClick={this.handleClose} color="primary">
                                            Cancel
                                        </Button>
                                    </Col>
                                </DialogActions>
                            </Dialog>
                        </div>
                        <div>
                            <Dialog
                                open={editDialog}
                                className="dialog-edit-birthday"
                                onClose={this.handleEditClose}>
                                <DialogTitle>
                                    {`Edit booking · ${start ? fieldClock(start).toLocaleString(DateTime.DATE_MED) : ''} · Pacific time`}
                                </DialogTitle>
                                <DialogContent className="content-create-birthday">
                                    {this.state.saveError && <p role="alert" className="alert alert-warning">{this.state.saveError}</p>}
                                    <p className="text-break mb-2">{bookedBy ? <>Booked by <strong>{bookedBy}</strong></> : 'Staff name not recorded'}</p>
                                    {editDialog && (samePartyBooking(this.state.savedBooking, this.state.obj?.[this.state.index])
                                        ? <PartyBookingCheckInLink firebase={this.props.firebase} booking={savedBooking} organizerContactChanged={bookingChanged} />
                                        : <p role="status">The saved party changed. Reopen it on the calendar to manage its group code.</p>)}
                                    <label>Party date (Pacific)
                                        <input className="form-control" type="date" value={start ? fieldClock(start).toISODate() : ''}
                                            onChange={event => this.moveBookingDate(event.target.value)} />
                                    </label>
                                    <PartyTypeSelect value={this.state.partyType} onChange={partyType => this.setState({ partyType })} />
                                    <div className="desk-booking-times">
                                        <BookingTime label="Start time" hour={startTimeHours} minute={startTimeMinutes}
                                            onHour={this.handleStartHour} onMinute={this.handleStartMinutes} />
                                        <BookingTime label="End time" hour={endTimeHours} minute={endTimeMinutes}
                                            onHour={this.handleEndHour} onMinute={this.handleEndMinutes} />
                                    </div>
                                    <Row>
                                        <Col>
                                            <TextField
                                                label="Group Name"
                                                type="text"
                                                autoFocus
                                                autoComplete={null}
                                                helperText="Calendar name only. Edit the public name under Linked group."
                                                value={title}
                                                onChange={(e) => this.handleGroupName(e.target.value)}
                                                variant="outlined" />
                                        </Col>
                                        <Col>
                                            <TextField
                                                label="Group Size"
                                                type="text"
                                                autoComplete={null}
                                                value={size}
                                                onChange={(e) => this.handleSize(e.target.value)}
                                                variant="outlined" />
                                        </Col>
                                    </Row>
                                    {organizerFields}
                                    <Row className="row-notes-birthday">
                                        <Col>
                                            <TextField
                                                label="Additional Notes"
                                                fullWidth
                                                multiline
                                                rows={4}
                                                value={notes}
                                                onChange={(e) => this.handleNotes(e.target.value)}
                                                variant="outlined"
                                            />
                                        </Col>
                                    </Row>
                                    {paymentFields}
                                </DialogContent>
                                <DialogActions className="actions-create-birthday">
                                    <Col md={8}>
                                        <Button disabled={this.state.saving || Boolean(paymentError)} onClick={this.handleUpdate} type="button" variant="contained" color="primary"
                                            endIcon={<Save />}>
                                            Update
                                        </Button>
                                        <Button disabled={this.state.saving} onClick={this.handleRemoval} color="error"
                                            endIcon={<Delete />}>
                                            Remove
                                        </Button>
                                    </Col>
                                    <Col md={4} className="justify-content-flex-end-col">
                                        <Button onClick={this.handleEditClose} color="primary">
                                            Cancel
                                        </Button>
                                    </Col>
                                </DialogActions>
                            </Dialog>
                        </div>
                    </Container>}
            </div>
        );
    }
}

const condition = authUser =>
    authUser && (!!authUser.roles[ROLES.ADMIN] || !!authUser.roles[ROLES.WAIVER]);

export default withAuthorization(condition)(withFirebase(Birthday));

// export default composeHooks(
//     withAuthorization(condition),
//     withFirebase,
// )(Birthday);
