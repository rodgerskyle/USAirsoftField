import { GUARDIAN_CONFIRMATION, NEWSLETTER_LABEL, marketingConsent, participantAge } from './waiverConsent';
import { canRegister, restrictedProfile } from '../utils/playerPrivacy';
import { sendDeskReceipt } from './DeskWaiverReceipt';
import { waiverAge } from '../utils/waiverAge';
import React, { useContext, useEffect, useRef, useState } from 'react';
import { AuthUserContext } from '../session';
import { newSubmissionId } from '../utils/submissionId';
import { memberToken, submitMemberSignature } from './memberSignature';
import PartyGuestWaiver, { partyWaiverRoute } from './PartyGuestWaiver';
import waiver from './waiver.pdf';
import '../../App.css';
import { Helmet } from 'react-helmet-async';
import { Container, Row, Col, Button, Form, Spinner } from 'react-bootstrap/';
import SignaturePad from 'react-signature-pad-wrapper';
import { Checkbox, FormControlLabel } from '@mui/material';
import ReCAPTCHA from "react-google-recaptcha";
import { withFirebase } from '../Firebase';
import { waiverRoute, submitGuest } from '../../guestWaiverV2';
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome';
import { faCheckCircle } from '@fortawesome/free-solid-svg-icons';

import waivercutoff from '../../assets/Waiver-cutoff.png'

const FormField = React.memo(({ label, name, value, onChange, type = "text", placeholder, error }) => (
    <Form.Group className="waiver-field">
        <Form.Label>{label}:</Form.Label>
        <Form.Control
            name={name}
            value={value}
            onChange={(e) => onChange(e.target.value)}
            type={type}
            autoComplete="off"
            placeholder={placeholder || label}
            isInvalid={!!error}
        />
        <Form.Control.Feedback type="invalid">
            {error}
        </Form.Control.Feedback>
    </Form.Group>
));

const WaiverForm = (props) => {
    const { firebase } = props;
    const account = useContext(AuthUserContext);
    const [participantChoice, setParticipantChoice] = useState(null);
    const memberId = account?.name?.trim() && account.uid;
    const sharedAccount = ['ADMIN', 'WAIVER', 'STATIC', 'SUPER'].some(role => Boolean(account?.roles?.[role]));
    const requestedSelf = new URLSearchParams(window.location.search).get('member') === 'self';
    const defaultSelf = Boolean(memberId && !sharedAccount && !props.onSigned && (!props.signPartyWaiver || requestedSelf));
    useEffect(() => {
        if (memberId) setParticipantChoice(previous => previous || { uid: memberId, self: defaultSelf });
    }, [memberId, defaultSelf]);
    const selfUid = participantChoice ? (participantChoice.self && participantChoice.uid) : (defaultSelf && memberId);
    const myProfile = Boolean(selfUid && selfUid === memberId);
    const sending = useRef(false);
    const pending = useRef(null);
    const [retryMember, setRetryMember] = useState(false);
    const [linked, setLinked] = useState(false);
    const active = useRef(true);
    useEffect(() => {
        active.current = true;
        return () => { active.current = false; };
    }, []);

    const [hideWaiver, setHideWaiver] = useState(false);
    const [formState, setFormState] = useState({
        values: {
            fname: '',
            lname: '',
            email: '',
            phone: '',
            address: '',
            city: '',
            state: '',
            zipcode: '',
            dob: '',
            pgname: '',
            pgphone: '',
        },
        errors: {},
    });
    const [participantImg, setParticipantImg] = useState(null);
    const [pgImg, setPgImg] = useState(null);
    const participantSigRef = useRef();
    const guardianSigRef = useRef();
    const [acceptEmailSubscription, setAcceptEmailSubscription] = useState(false);
    const [guardianManaged, setGuardianManaged] = useState(false);
    const clearSignatures = () => {
        participantSigRef.current?.clear?.();
        guardianSigRef.current?.clear?.();
        setParticipantImg(null);
        setPgImg(null);
    };
    const clearPermission = () => {
        clearSignatures();
        setAcceptEmailSubscription(false);
        setGuardianManaged(false);
    };
    const [deskNotice,setDeskNotice] = useState('');
    async function notifyDesk(form) {
        if (!props.deskToken) return;
        try {
            await sendDeskReceipt(props.deskToken,form);
            if (active.current) setDeskNotice('Your waiver confirmation was sent. Return to the check-in desk for your team assignment.');
        } catch {
            if (active.current) setDeskNotice('Your waiver was submitted. Show this confirmation to staff so they can finish check-in.');
        }
    }
    const [loading, setLoading] = useState(false);
    const [errorWaiver, setErrorWaiver] = useState(null);
    const [age, setAge] = useState(null);
    const recaptchaRef = useRef();
    const route = waiverRoute(pending.current?.uid || selfUid, props.signPartyWaiver);
    const [showSuccessScreen, setShowSuccessScreen] = useState(false);
    const isMinor = age !== null && age < 18;
    const child = isMinor && age < 13;
    const restrictedMember = Boolean(myProfile && restrictedProfile(account));

    const handleSetDob = (value) => {
        clearPermission();
        setFormState(prev => ({
            ...prev,
            values: { ...prev.values, dob: value },
            errors: { ...prev.errors, dob: '' }
        }));
        setAge(waiverAge(value));
    };

    const handlePrint = (event) => {
        event.preventDefault();
        window.open(waiver, "_blank");
    };

    const handleSignatureSave = (type) => {
        if (type === 'participant') {
            if (participantSigRef.current.isEmpty()) {
                setErrorWaiver('Please sign the waiver before saving');
                return;
            }
            setParticipantImg(participantSigRef.current.toDataURL());
        } else {
            if (guardianSigRef.current.isEmpty()) {
                setErrorWaiver('Please sign the guardian section before saving');
                return;
            }
            setPgImg(guardianSigRef.current.toDataURL());
        }
    };

    const validateForm = () => {
        const newErrors = {};
        const { values } = formState;

        // Name validation
        if (!values.fname.trim()) newErrors.fname = 'First name is required';
        if (!values.lname.trim()) newErrors.lname = 'Last name is required';

        // Email validation
        if (!values.email) {
            newErrors.email = 'Email is required';
        } else if (!validateEmail(values.email)) {
            newErrors.email = 'Please enter a valid email address';
        }

        // Phone validation
        if (!values.phone) newErrors.phone = 'Phone number is required';

        // Address validation
        if (!values.address) newErrors.address = 'Street address is required';
        if (!values.city) newErrors.city = 'City is required';
        if (!values.state) newErrors.state = 'State is required';
        if (!values.zipcode) newErrors.zipcode = 'Zip code is required';

        // DOB validation
        if (age === null) newErrors.dob = 'Enter a valid date of birth';

        // Guardian info validation for minors
        if (age < 18) {
            if (!values.pgname.trim()) newErrors.pgname = 'Guardian name is required';
            if (!values.pgphone.trim()) newErrors.pgphone = 'Guardian phone is required';
            if (!pgImg) newErrors.guardianSignature = 'Guardian signature is required';
        }

        // Signature validation
        if (!participantImg) newErrors.participantSignature = 'Participant signature is required';

        setFormState(prev => ({
            ...prev,
            errors: newErrors
        }));

        return Object.keys(newErrors).length === 0;
    };

    const validateEmail = (email) => {
        return String(email)
            .toLowerCase()
            .match(/^[^\s@]+@[^\s@]+\.[^\s@]+$/);
    };

    const executeRecaptcha = async (action) => {
        try {
            return await recaptchaRef.current.executeAsync();
        } catch (error) {
            console.error('reCAPTCHA execution failed:', error);
            throw new Error('Failed to verify reCAPTCHA');
        }
    };

    const handleSubmit = async (e) => {
        e.preventDefault();
        if (sending.current) return;
        if (!retryMember && !validateForm()) {
            setErrorWaiver('Please correct the errors in the form');
            return;
        }

        sending.current = true;
        setLoading(true);
        setErrorWaiver(null);

        try {
            const uid = pending.current?.uid || selfUid;
            if (uid && (uid !== memberId || firebase.auth?.currentUser?.uid !== uid)) {
                throw new Error('Your signed-in account changed. Sign back into the participant’s account, or select another participant.');
            }
            if (uid && !pending.current) {
                const normalize = value => value.trim().replace(/\s+/g, ' ').toLowerCase();
                if (normalize(account.name) !== normalize(formState.values.fname + ' ' + formState.values.lname)) {
                    throw new Error('Use the participant name on your member profile, or select “Another participant”.');
                }
            }
            const signingAge = participantAge({
                dob: formState.values.dob, member: uid ? account : null, guardianManaged,
            });
            if (route.v2 && !route.sitekey) throw new Error('Guest verification is unavailable. Please contact the field.');
            const widget = recaptchaRef.current;
            widget?.reset?.();
            const token = await executeRecaptcha('submit_waiver');
            if (!active.current) return;
            if (widget !== recaptchaRef.current) throw new Error('The signing option changed. Please verify again.');

            const bearer = uid ? await memberToken(firebase, uid) : null;
            if (!active.current) return;
            const waiverData = {
                name: `${formState.values.fname} ${formState.values.lname}`,
                email: formState.values.email,
                participantSignature: participantImg,
                recaptchaToken: token,
                additionalFields: {
                    phone: formState.values.phone,
                    address: formState.values.address,
                    city: formState.values.city,
                    state: formState.values.state,
                    zipcode: formState.values.zipcode,
                    dob: formState.values.dob,
                    age: signingAge,
                    acceptEmailSubscription: marketingConsent(formState.values.dob, acceptEmailSubscription),
                    ...(signingAge < 18 && pgImg ? {
                        guardianName: formState.values.pgname,
                        guardianPhone: formState.values.pgphone,
                        guardianSignature: pgImg
                    } : {})
                }
            };

            if (props.signPartyWaiver) {
                await props.signPartyWaiver(waiverData, bearer);
                return;
            }
            if (uid) {
                if (!pending.current) pending.current = { uid, id: newSubmissionId(), waiver: waiverData };
                try {
                    await submitMemberSignature(bearer, pending.current.id, { ...pending.current.waiver, recaptchaToken: token });
                } catch (error) {
                    if (error.definite) pending.current = null;
                    setRetryMember(Boolean(pending.current));
                    throw error;
                }
                if (!active.current) return;
                await notifyDesk(pending.current.waiver);
                pending.current = null;
                setRetryMember(false);
                setLinked(true);
                if (props.onSigned) props.onSigned(waiverData.name.trim());
                else setShowSuccessScreen(true);
                return;
            }
            const result = await submitGuest(firebase, route, waiverData);
            if (!active.current) return;

            if (result.data.success) {
                await notifyDesk(waiverData);
                if (props.onSigned) props.onSigned(waiverData.name.trim());
                else setShowSuccessScreen(true);
            } else {
                throw new Error('Waiver submission failed');
            }
        } catch (error) {
            if (!active.current) return;
            setErrorWaiver(error.message || 'Failed to submit waiver. Please try again.');
        } finally {
            sending.current = false;
            if (active.current) setLoading(false);
        }
    };

    const updateForm = (field, value) => {
        if (formState.values[field] !== value) {
            clearSignatures();
            if (['fname', 'lname', 'email'].includes(field)) setAcceptEmailSubscription(false);
            if (['fname', 'lname', 'email', 'pgname', 'pgphone'].includes(field)) setGuardianManaged(false);
        }
        setFormState(prev => ({
            ...prev,
            values: { ...prev.values, [field]: value },
            errors: { ...prev.errors, [field]: '' }
        }));
    };

    return (
        <div className="background-static-all">
            <Helmet>
                <title>US Airsoft Field: Waiver</title>
            </Helmet>
            <div className="pdfStyle">
                <Container>
                    {!showSuccessScreen && (
                        <div className="waiver-experience">
                            <Row className="justify-content-center mt-4">
                                <Col xl={10}>
                                    <div className="waiver-intro-card">
                                        <div className="waiver-intro-copy">
                                            <p className="waiver-eyebrow">Online Waiver</p>
                                            <h1 className="waiver-title">Fill out your waiver before you arrive.</h1>
                                            <p className="waiver-lead">
                                                You can complete this waiver at home or on one of our iPads in the store.
                                                Review the agreement, fill in your information, and sign before submitting.
                                            </p>
                                        </div>
                                        <div className="waiver-intro-actions">
                                            <Button
                                                variant="primary"
                                                type="button"
                                                onClick={(e) => handlePrint(e)}
                                            >
                                                Open Printable Waiver
                                            </Button>
                                            <Button
                                                variant="outline-secondary"
                                                type="button"
                                                onClick={() => setHideWaiver(!hideWaiver)}
                                            >
                                                {hideWaiver ? 'Show Agreement Preview' : 'Hide Agreement Preview'}
                                            </Button>
                                        </div>
                                    </div>

                                    {!hideWaiver && (
                                        <div className="waiver-agreement-card">
                                            <div className="waiver-agreement-header">
                                                <div>
                                                    <h2 className="waiver-card-title">Agreement Preview</h2>
                                                    <p className="waiver-card-copy">
                                                        Review the waiver here, or open the full printable version if you need it.
                                                    </p>
                                                </div>
                                            </div>
                                            <div className="waiver-agreement-preview">
                                                <img
                                                    src={waivercutoff}
                                                    alt="US Airsoft waiver preview"
                                                    className="waiver-agreement-image"
                                                />
                                            </div>
                                        </div>
                                    )}
                                </Col>
                            </Row>
                        </div>
                    )}
                    {showSuccessScreen ? (
                        <Row className="justify-content-center">
                            <Col md={8} lg={7} className="text-center">
                                <div className="success-screen waiver-success-screen p-4 mt-4">
                                    <FontAwesomeIcon icon={faCheckCircle} style={{ fontSize: '32px' }} />
                                    <h3 className="mb-3">Waiver Submitted Successfully!</h3>
                                    <p>{deskNotice || "Thank you for submitting your waiver. You're now ready to play at US Airsoft Field!"}</p>
                                    {linked && <p>Signed waiver attached to your member profile.</p>}
                                    {acceptEmailSubscription && (
                                        <p className="mt-2">You requested email updates about events and promotions.</p>
                                    )}
                                    <div className="mt-4">
                                        {window.opener && new URLSearchParams(window.location.search).get('from') === 'companion-group' && (
                                            <Button className="me-3" onClick={() => {
                                                const name = [formState.values.fname, formState.values.lname].join(' ').trim();
                                                window.opener.postMessage({ type: 'usaw-signed-participant', name }, 'https://app.usairsoftfield.com');
                                                window.close();
                                            }}>Use signed name in group</Button>
                                        )}
                                        <Button
                                            variant="primary"
                                            href="/"
                                            className="me-3"
                                        >
                                            Return to Home
                                        </Button>
                                        <Button
                                            variant="outline-primary"
                                            onClick={() => {
                                                setShowSuccessScreen(false);
                                                setLinked(false);
                                                setParticipantChoice(memberId ? { uid: memberId, self: false } : null);
                                                // Reset all form fields to initial state
                                                setFormState({
                                                    values: {
                                                        fname: '',
                                                        lname: '',
                                                        email: '',
                                                        phone: '',
                                                        address: '',
                                                        city: '',
                                                        state: '',
                                                        zipcode: '',
                                                        dob: '',
                                                        pgname: '',
                                                        pgphone: '',
                                                    },
                                                    errors: {},
                                                });
                                                setAge(null);
                                                clearPermission();
                                                setDeskNotice('');
                                            }}
                                        >
                                            Submit Another Waiver
                                        </Button>
                                    </div>
                                </div>
                            </Col>
                        </Row>
                    ) : (
                        <Row className="justify-content-center form-container">
                            <Col xl={10}>
                                <Form onSubmit={handleSubmit} className="waiver-form-shell">
                                    <fieldset disabled={loading || retryMember} style={{ minWidth: 0 }}>
                                    {memberId ? <fieldset className="waiver-form-section">
                                        <legend>Who is this waiver for?</legend>
                                        <Form.Check type="radio" id="waiver-self" name="waiver-owner"
                                            label={'My member profile · ' + account.name} checked={Boolean(myProfile)}
                                            onChange={() => { clearPermission(); setParticipantChoice({ uid: memberId, self: true }); }} />
                                        <Form.Check type="radio" id="waiver-other" name="waiver-owner" label="Another participant"
                                            checked={!myProfile} onChange={() => { clearPermission(); setParticipantChoice({ uid: memberId, self: false }); }} />
                                    </fieldset> : !props.onSigned && <p>
                                        Have a membership? <a href={'/login?waiver=member' + (props.partyToken ? '#party/' + props.partyToken : '')}
                                            rel="noreferrer">Sign in to attach this waiver to your profile.</a>
                                        {selfUid && <Button type="button" variant="link" onClick={() => { clearPermission(); setParticipantChoice({ self: false }); }}>
                                            Continue as another participant
                                        </Button>}
                                    </p>}
                                    <div className="waiver-form-section">
                                        <div className="waiver-section-heading">
                                            <h2 className="waiver-section-title">Participant Information</h2>
                                            <p className="waiver-section-copy">For a child under 13, a parent or legal guardian must complete a guest waiver using the adult’s contact details.</p>
                                        </div>
                                        <Row>
                                            <Col md={6}>
                                                <FormField
                                                    label="First Name"
                                                    name="fname"
                                                    value={formState.values.fname}
                                                    onChange={(value) => updateForm('fname', value)}
                                                    error={formState.errors.fname}
                                                />
                                            </Col>
                                            <Col md={6}>
                                                <FormField
                                                    label="Last Name"
                                                    name="lname"
                                                    value={formState.values.lname}
                                                    onChange={(value) => updateForm('lname', value)}
                                                    error={formState.errors.lname}
                                                />
                                            </Col>
                                        </Row>

                                        <Row>
                                            <Col md={6}>
                                                <FormField
                                                    label="Email"
                                                    name="email"
                                                    value={formState.values.email}
                                                    onChange={(value) => updateForm('email', value)}
                                                    type="email"
                                                    error={formState.errors.email}
                                                />
                                            </Col>
                                            <Col md={6}>
                                                <FormField
                                                    label="Phone Number"
                                                    name="phone"
                                                    value={formState.values.phone}
                                                    onChange={(value) => updateForm('phone', value)}
                                                    type="tel"
                                                    error={formState.errors.phone}
                                                />
                                            </Col>
                                        </Row>

                                        <Row>
                                            <Col md={12}>
                                                <FormField
                                                    label="Street Address"
                                                    name="address"
                                                    value={formState.values.address}
                                                    onChange={(value) => updateForm('address', value)}
                                                    error={formState.errors.address}
                                                />
                                            </Col>
                                        </Row>

                                        <Row>
                                            <Col md={4}>
                                                <FormField
                                                    label="City"
                                                    name="city"
                                                    value={formState.values.city}
                                                    onChange={(value) => updateForm('city', value)}
                                                    error={formState.errors.city}
                                                />
                                            </Col>
                                            <Col md={4}>
                                                <FormField
                                                    label="State"
                                                    name="state"
                                                    value={formState.values.state}
                                                    onChange={(value) => updateForm('state', value)}
                                                    error={formState.errors.state}
                                                />
                                            </Col>
                                            <Col md={4}>
                                                <FormField
                                                    label="Zip Code"
                                                    name="zipcode"
                                                    value={formState.values.zipcode}
                                                    onChange={(value) => updateForm('zipcode', value)}
                                                    error={formState.errors.zipcode}
                                                />
                                            </Col>
                                        </Row>

                                        <Row>
                                            <Col md={12}>
                                                <FormField
                                                    label="Date of Birth"
                                                    name="dob"
                                                    value={formState.values.dob}
                                                    onChange={handleSetDob}
                                                    type="date"
                                                    error={formState.errors.dob}
                                                />
                                            </Col>
                                        </Row>
                                    </div>

                                    {myProfile && (child || restrictedMember) && (
                                        <p role="alert">Select “Another participant” to complete a guest waiver without attaching a member profile.</p>
                                    )}
                                    {isMinor && (
                                        <div className="waiver-form-section">
                                            <div className="waiver-section-heading">
                                                <h2 className="waiver-section-title">Parent / Guardian Information</h2>
                                                <p className="waiver-section-copy">Required for participants under 18.</p>
                                            </div>
                                            <Row>
                                                <Col md={6}>
                                                    <FormField
                                                        label="Parent / Guardian Name"
                                                        name="pgname"
                                                        value={formState.values.pgname}
                                                        onChange={(value) => updateForm('pgname', value)}
                                                        error={formState.errors.pgname}
                                                    />
                                                </Col>
                                                <Col md={6}>
                                                    <FormField
                                                        label="Parent / Guardian Phone"
                                                        name="pgphone"
                                                        value={formState.values.pgphone}
                                                        onChange={(value) => updateForm('pgphone', value)}
                                                        type="tel"
                                                        error={formState.errors.pgphone}
                                                    />
                                                </Col>
                                            </Row>
                                        </div>
                                    )}

                                    <div className="waiver-form-section">
                                        <div className="waiver-section-heading">
                                            <h2 className="waiver-section-title">Participant Signature</h2>
                                            <p className="waiver-section-copy">Sign inside the box, then tap save.</p>
                                        </div>
                                        <div className="signature-container waiver-signature-card">
                                            {participantImg ? (
                                                <div className="saved-signature">
                                                    <img src={participantImg} alt="Participant Signature" style={{ maxWidth: '100%', height: 'auto' }} />
                                                    <Button
                                                        variant="secondary"
                                                        onClick={() => {
                                                            setParticipantImg(null);
                                                        }}
                                                        className="mt-2"
                                                    >
                                                        Clear Saved Signature
                                                    </Button>
                                                </div>
                                            ) : (
                                                <>
                                                    <div className="signature-pad-container">
                                                        <SignaturePad
                                                            ref={participantSigRef}
                                                            options={{
                                                                penColor: 'black',
                                                                backgroundColor: 'rgb(255, 255, 255)',
                                                                minWidth: 1,
                                                                maxWidth: 2.5,
                                                            }}
                                                        />
                                                    </div>
                                                    {formState.errors.participantSignature && (
                                                        <div className="text-danger mt-2">
                                                            {formState.errors.participantSignature}
                                                        </div>
                                                    )}
                                                    <div className="signature-buttons">
                                                        <Button
                                                            variant="secondary"
                                                            onClick={() => participantSigRef.current?.clear()}
                                                            className="me-2"
                                                        >
                                                            Clear
                                                        </Button>
                                                        <Button
                                                            variant="primary"
                                                            onClick={() => handleSignatureSave('participant')}
                                                        >
                                                            Save Signature
                                                        </Button>
                                                    </div>
                                                </>
                                            )}
                                        </div>
                                    </div>

                                    {isMinor && (
                                        <div className="waiver-form-section">
                                            <div className="waiver-section-heading">
                                                <h2 className="waiver-section-title">Parent / Guardian Signature</h2>
                                                <p className="waiver-section-copy">Required for minors before submitting.</p>
                                            </div>
                                            <div className="signature-container waiver-signature-card">
                                                {pgImg ? (
                                                    <div className="saved-signature">
                                                        <img src={pgImg} alt="Guardian Signature" style={{ maxWidth: '100%', height: 'auto' }} />
                                                        <Button
                                                            variant="secondary"
                                                            onClick={() => {
                                                                setPgImg(null);
                                                            }}
                                                            className="mt-2"
                                                        >
                                                            Clear Saved Signature
                                                        </Button>
                                                    </div>
                                                ) : (
                                                    <>
                                                        <div className="signature-pad-container">
                                                            <SignaturePad
                                                                ref={guardianSigRef}
                                                                options={{
                                                                    penColor: 'black',
                                                                    backgroundColor: 'rgb(255, 255, 255)',
                                                                    minWidth: 1,
                                                                    maxWidth: 2.5,
                                                                }}
                                                            />
                                                        </div>
                                                        {formState.errors.guardianSignature && (
                                                            <div className="text-danger mt-2">
                                                                {formState.errors.guardianSignature}
                                                            </div>
                                                        )}
                                                        <div className="signature-buttons">
                                                            <Button
                                                                variant="secondary"
                                                                onClick={() => guardianSigRef.current?.clear()}
                                                                className="me-2"
                                                            >
                                                                Clear
                                                            </Button>
                                                            <Button
                                                                variant="primary"
                                                                onClick={() => handleSignatureSave('guardian')}
                                                            >
                                                                Save Guardian Signature
                                                            </Button>
                                                        </div>
                                                    </>
                                                )}
                                            </div>
                                        </div>
                                    )}

                                    <div className="waiver-form-section waiver-submit-section">
                                        <Row className="mt-1">
                                            <Col>
                                                {child && !myProfile ? (
                                                    <Form.Check id="guest-guardian" label={GUARDIAN_CONFIRMATION}
                                                        checked={guardianManaged} onChange={event => {
                                                            if (!event.target.checked) clearSignatures();
                                                            setGuardianManaged(event.target.checked);
                                                        }} />
                                                ) : !child && !restrictedMember && <FormControlLabel
                                                    control={
                                                        <Checkbox
                                                            disabled={!canRegister(formState.values.dob)}
                                                            checked={acceptEmailSubscription}
                                                            onChange={(e) => setAcceptEmailSubscription(e.target.checked)}
                                                            color="primary"
                                                        />
                                                    }
                                                    label={NEWSLETTER_LABEL}
                                                />}
                                            </Col>
                                        </Row>

                                        <div className="waiver-submit-row">
                                            <Button
                                                variant="primary"
                                                type="submit"
                                                disabled={loading || restrictedMember || (child && (myProfile || !guardianManaged))}
                                                className="submit-button"
                                            >
                                                {loading ? (
                                                    <>
                                                        <Spinner animation="border" size="sm" /> Submitting...
                                                    </>
                                                ) : 'Submit Waiver'}
                                            </Button>
                                        </div>

                                        {errorWaiver && (
                                            <Row className="mt-3">
                                                <Col className="text-center">
                                                    <div className="error-message">{errorWaiver}</div>
                                                </Col>
                                            </Row>
                                        )}
                                    </div>
                                    </fieldset>
                                    {retryMember && <div role="status">
                                        <p>Your member waiver is awaiting confirmation. Check again with the same submission.</p>
                                        <Button type="submit" disabled={loading}>Retry member waiver</Button>
                                    </div>}
                                </Form>
                            </Col>
                        </Row>
                    )}
                </Container>
            </div>

            {route.v2 && !route.sitekey ? (
                <p role="alert">Guest verification is unavailable. Please contact the field.</p>
            ) : (
                <ReCAPTCHA
                    key={route.v2 ? 'guest-v2' : 'shared'}
                    ref={recaptchaRef}
                    sitekey={route.sitekey}
                    size="invisible"
                    badge="bottomright"
                />
            )}
        </div>
    );
};

function Waiver(props) {
    const [hash, setHash] = useState(() => window.location.hash);
    useEffect(() => {
        const onChange = () => setHash(window.location.hash);
        window.addEventListener('hashchange', onChange);
        return () => window.removeEventListener('hashchange', onChange);
    }, []);
    const party = !props.onSigned && partyWaiverRoute(hash);
    if (party) return <PartyGuestWaiver token={party.token} key={party.token}>
        {signPartyWaiver => <WaiverForm {...props} partyToken={party.token} signPartyWaiver={signPartyWaiver} />}
    </PartyGuestWaiver>;
    const desk = !props.onSigned && /^#desk\/([a-f0-9]{64})$/.exec(hash);
    return <WaiverForm {...props} key={desk?.[1] || 'waiver'} deskToken={desk?.[1]} />;
}

export default withFirebase(Waiver);
