import { clearWaiverSignatures, waiverFieldEdit } from './waiverSignatures';
import { requestNewsletter, NEWSLETTER_LABEL, ACCOUNT_HELP } from './waiverConsent';
import { canRegister } from '../utils/playerPrivacy';
import { newSubmissionId } from '../utils/submissionId';
import { waiverAge } from '../utils/waiverAge';
import React, { Component } from 'react';
import { Link } from 'react-router-dom';
import logo from '../../assets/usairsoft-small-logo.png';
import { Button, Form, Container, Row, Col, Breadcrumb, Spinner } from 'react-bootstrap/';
import { LinkContainer } from 'react-router-bootstrap';
import SignatureCanvas from 'react-signature-canvas';
import { memberWaiverSaver } from './saveMemberWaiver';
import MembershipWaiverCheck, { membershipWaiverRequest } from './MembershipWaiverCheck';
import { memberWaiverDocument } from '../utils/memberWaiverDocument';
import '../../App.css';

import cardimages from '../constants/cardimgs';
import waiver from '../../assets/Waiver-cutoff.png'

import { AuthUserContext, withAuthorization } from '../session';

import { withFirebase } from '../Firebase';
import * as ROLES from '../constants/roles';

import PinCode from '../constants/pincode'


//For creating a second reference to Firebase
import { initializeApp } from 'firebase/app';
import { getAuth, createUserWithEmailAndPassword, signOut } from 'firebase/auth';
import { Helmet } from 'react-helmet-async';
import { onValue, set, update } from 'firebase/database';
const config = {
  apiKey: process.env.REACT_APP_API_KEY,
  authDomain: process.env.REACT_APP_AUTH_DOMAIN,
  databaseURL: process.env.REACT_APP_DATABASE_URL,
  projectId: process.env.REACT_APP_PROJECT_ID,
  storageBucket: process.env.REACT_APP_STORAGE_BUCKET,
  messagingSenderId: process.env.REACT_APP_MESSAGING_SENDER_ID,
  appId: process.env.REACT_APP_APP_ID,
  measurementId: process.env.REACT_APP_MEASUREMENT_ID
};


const SignUpPage = () => (
  <AuthUserContext.Consumer>
    {authUser => (
      <div className="admin-container admin-compact-page admin-signup-page">
        <Helmet>
          <title>US Airsoft Field: Account Signup</title>
        </Helmet>
        <Container className="admin-content">
          <div className="admin-page-header admin-signup-header">
            <div className="admin-signup-heading">
              <img src={logo} alt="US Airsoft logo" className="small-logo-home admin-signup-logo" />
              <h2 className="page-header admin-header">New Member</h2>
            </div>
            {authUser && !!authUser.roles[ROLES.ADMIN] ?
              <Breadcrumb className="admin-breadcrumb admin-page-breadcrumb">
                <LinkContainer to="/admin">
                  <Breadcrumb.Item>Admin</Breadcrumb.Item>
                </LinkContainer>
                <Breadcrumb.Item active>New Member</Breadcrumb.Item>
              </Breadcrumb>
              : null}
          </div>
          <SignUpForm key={authUser?.uid} />
        </Container>
      </div>
    )}
  </AuthUserContext.Consumer>
);


const INITIAL_STATE = {
  fname: '',
  lname: '',
  email: '',
  phone: '',
  address: '',
  city: '',
  state: '',
  zipcode: '',
  dob: '',
  passwordOne: '',
  passwordTwo: '',
  roles: [],
  pgname: '',
  pgphone: '',
  //isAdmin: false,
  error: null,
  errorWaiver: null,
  secondaryApp: initializeApp(config, "Secondary"),
  cards: cardimages,
  index: 0,
  pageIndex: 0,
  waiverMethod: 'check',
  selectedWaiver: null,
  hideWaiver: false,
  agecheck: true,
  age: "",
  participantImg: null,
  pgImg: null,
  pdfBlob: null,
  member: true,
  uid: null,
  saveButton: true,
  saveButton2: true,
  showLander: false,
  newsletterNotice: null,
  acceptEmailSubscription: false,
  loading: false,
  status: null,
  submitted: false,
};

class SignUpFormBase extends Component {
  constructor(props) {
    super(props);

    //this.completeWaiver = this.completeWaiver.bind(this);
    this.state = {
      ...INITIAL_STATE, authorized: false,
    };
    this.verifyPin = this.verifyPin.bind(this)
  }


  onChangeCheckbox = event => {
    this.setState({ [event.target.name]: event.target.checked });
  };

  onSubmit = async (event, myProps) => {
    event.preventDefault();
    if (this.creating) return;
    const { dob, acceptEmailSubscription } = this.state;
    if (!canRegister(dob)) {
      this.setState({ error: ACCOUNT_HELP });
      return;
    }
    const { email, passwordOne, fname, lname, selectedWaiver } = this.state;
    if (!this.validateEmail(email)) {
      this.setState({ error: 'Enter a valid sign-in email address.' });
      return;
    }
    this.creating = true;
    this.setState({ submitted: true, error: null });
    const secondary = getAuth(this.state.secondaryApp);
    try {
      // Save the UID before the next network operation. Retrying a waiver or
      // profile write must resume this registration, not create a second login.
      if (!this.pendingRegistration) {
        // Never derive a publicly searchable username from a legal name.
        const username = 'player' + newSubmissionId().replace(/-/g, '').slice(0, 16);
        const name = fname.trim() + ' ' + lname.trim();
        const created = await createUserWithEmailAndPassword(secondary, email, passwordOne);
        this.pendingRegistration = { uid: created.user.uid, profile: {
          name, nameLower: name.toLowerCase(), email, roles: [], points: 50, wins: 0, losses: 0, freegames: 0,
          username, usernameLower: username.trim().toLowerCase(), team: '', cmwins: 0, cmlosses: 0, pmwins: 0, pmlosses: 0, profilepic: false,
        } };
        this.setState({ uid: created.user.uid });
      }
      const registration = this.pendingRegistration;
      if (!registration.profileSaved) {
        await set(this.props.firebase.user(registration.uid), registration.profile);
        registration.profileSaved = true;
      }
      if (registration.profile.email !== email) {
        throw new Error('Use the original sign-in email to complete this registration.');
      }
      if (registration.profile.name.toLowerCase() !== (fname.trim() + ' ' + lname.trim()).toLowerCase()) {
        throw new Error('Use the registered participant name for this account.');
      }
      if (selectedWaiver) {
        await membershipWaiverRequest(this.props.firebase, {
          action: 'link', memberId: registration.uid, dob: this.state.dob, ...selectedWaiver,
        });
      } else {
        await this.completeWaiver(myProps, registration.uid);
      }
      const now = new Date();
      const renewal = (now.getMonth() + 1) + '-' + now.getDate() + '-' + (now.getFullYear() + 1);
      await update(this.props.firebase.user(registration.uid), { renewal });
      const newsletterNotice = await requestNewsletter(this.props.firebase, { email: registration.profile.email, dob, acceptEmailSubscription });
      this.setState({ newsletterNotice, submitted: false, showLander: true, loading: false });
      this.pendingRegistration = null;
      this.saveSignedWaiver = memberWaiverSaver();
    } catch (error) {
      this.setState({ error: error.message || 'Could not finish registration. Retry to continue.', submitted: false });
    } finally {
      this.creating = false;
      await signOut(secondary).catch(() => {});
    }
  }

  onChange = event => {
    const { name, value } = event.target;
    this.setState(waiverFieldEdit(this, name, value));
  };

  // Function to test email input with regex
  validateEmail(email) {
    const re = /^(([^<>()[\]\\.,;:\s@"]+(\.[^<>()[\]\\.,;:\s@"]+)*)|(".+"))@((\[[0-9]{1,3}\.[0-9]{1,3}\.[0-9]{1,3}\.[0-9]{1,3}\])|(([a-zA-Z\-0-9]+\.)+[a-zA-Z]{2,}))$/;
    return re.test(String(email).toLowerCase());
  }

  saveSignedWaiver = memberWaiverSaver();

  async completeWaiver(myProps, memberId) {
    await this.saveSignedWaiver(this.props.firebase, memberId, memberWaiverDocument(myProps));
  }

  componentDidMount() {
    const firebase = this.props.firebase;
    const uid = firebase.auth.currentUser?.uid;
    if (!uid) return;
    this.unsubscribeStaff = onValue(firebase.user(uid), snapshot => {
      if (firebase.auth.currentUser?.uid !== uid) return this.setState({ authUser: null, authorized: false });
      const authUser = snapshot.val();
      const needsPin = Boolean(authUser?.roles?.[ROLES.WAIVER]);
      this.setState(previous => ({
        authUser, loading: false,
        authorized: needsPin ? Boolean(previous.authUser?.roles?.[ROLES.WAIVER] && previous.authUser.pin === authUser.pin && previous.authorized)
          : Boolean(authUser?.roles?.[ROLES.ADMIN]),
      }));
    }, () => this.setState({ authUser: null, authorized: false, loading: false }));
  }

  componentWillUnmount() {
    this.unsubscribeStaff?.();
  }

  // Verify pin from entered in value for passcode
  verifyPin(val) {
    if (this.state.authUser?.pin === parseInt(val)) {
      this.setState({ authorized: true })
    }
    else {
      this.setState({ error: "The pin code entered in was not correct. Please try again." }, () => {
        setTimeout(() => {
          this.setState({ error: null })
        }, 4000)
      })
    }
  }

  render() {
    const {
      authorized,
      fname,
      lname,
      email,
      address,
      city,
      state,
      zipcode,
      phone,
      dob,
      pgname,
      pgphone,
      participantImg,
      pgImg,
      passwordOne,
      passwordTwo,
      //isAdmin,
      error,
      errorWaiver,
      status,
      hideWaiver,
      agecheck,
      age,
      member,
      uid,
      saveButton,
      saveButton2,
      showLander,
      loading,
      acceptEmailSubscription,
      submitted,
    } = this.state;

    const checkFirst = this.state.waiverMethod === 'check';
    const myProps = { fname, lname, email, address, city, state, zipcode, phone, dob, pgname, pgphone, participantImg, pgImg, age, member, uid, }

    const isInvalid =
      passwordOne !== passwordTwo ||
      passwordOne === '' ||
      email === '' ||
      fname === '' ||
      lname === '';


    return (
      <div className="admin-signup-flow">
        {authorized || showLander ?
          !showLander ?
            <div className="admin-signup-stage">
              <div className="admin-signup-stepbar">
                <div className={`admin-signup-step ${this.state.pageIndex === 0 ? 'active' : 'complete'}`}>
                  <span className="admin-signup-step-number">1</span>
                  <span className="admin-signup-step-label">Waiver</span>
                </div>
                <div className={`admin-signup-step ${this.state.pageIndex === 1 ? 'active' : ''}`}>
                  <span className="admin-signup-step-number">2</span>
                  <span className="admin-signup-step-label">Profile</span>
                </div>
              </div>
              {this.state.pageIndex === 0 && <p>For a child under 13, a parent or legal guardian can <Link to="/dashboard/waiverform">complete a guest waiver</Link> instead of registering.</p>}
              <Row className="justify-content-row">
                {this.state.pageIndex === 0 && checkFirst ?
                  <MembershipWaiverCheck firebase={this.props.firebase} initial={{fname,lname,dob}}
                    error={errorWaiver}
                    onNew={identity => {
                      if (identity.dob && !canRegister(identity.dob)) return this.setState({ errorWaiver: ACCOUNT_HELP });
                      const age = waiverAge(identity.dob);
                      this.setState({ ...clearWaiverSignatures(this), ...identity, acceptEmailSubscription: false, age, agecheck: age === null || age >= 18, waiverMethod: 'new', selectedWaiver: null, errorWaiver: '' });
                    }}
                    onUse={(selectedWaiver, identity) => {
                      if (!canRegister(identity.dob)) return this.setState({ errorWaiver: ACCOUNT_HELP });
                      this.setState({ ...clearWaiverSignatures(this), ...identity, acceptEmailSubscription: false, selectedWaiver, pageIndex: 1, error: null });
                    }} />
                  : this.state.pageIndex === 0 ?
                  <Col className="col-waiver">
                    <div className="admin-signup-waiver-layout">
                      <div className="admin-signup-panel admin-signup-preview-panel">
                        <div className="admin-signup-panel-header">
                          <div>
                            <h3 className="admin-signup-panel-title">Waiver Agreement</h3>
                            <p className="admin-signup-panel-copy">Review the waiver, then complete the participant information and signatures below.</p>
                          </div>
                          <Button variant="outline-secondary" type="button" className="button-hidden-rp admin-signup-toggle"
                            onClick={() => {
                              this.setState({ hideWaiver: !hideWaiver })
                            }}>
                            {hideWaiver ? "Show Agreement" : "Hide Agreement"}
                          </Button>
                        </div>
                        {!hideWaiver ?
                          <div className="admin-signup-waiver-image-shell">
                            <img src={waiver} alt="US Airsoft waiver" className="waiver-rp" />
                          </div>
                          : null}
                      </div>
                      <div className="admin-signup-panel admin-signup-form-panel">
                        <div className="admin-signup-panel-header">
                          <div>
                            <h2 className="waiver-header-rp admin-signup-panel-title">Participant Information</h2>
                            <p className="admin-signup-panel-copy">This step collects the waiver details we need before creating the member profile.</p>
                          </div>
                        </div>
                        <Form className="waiver-form-rp admin-signup-form-grid" autoComplete="off" onSubmit={e => { e.preventDefault(); }}>
                        <Row>
                          <Col>
                            <Form.Group controlId="new-member-fname">
                              <Form.Label>First Name:</Form.Label>
                              <Form.Control
                                name="fname"
                                value={fname}
                                onChange={this.onChange}
                                type="text"
                                autoComplete="off"
                                placeholder="First Name"
                              />
                            </Form.Group>
                          </Col>
                          <Col>
                            <Form.Group controlId="new-member-lname">
                              <Form.Label>Last Name:</Form.Label>
                              <Form.Control
                                name="lname"
                                value={lname}
                                onChange={this.onChange}
                                type="text"
                                autoComplete="off"
                                placeholder="Last Name"
                              />
                            </Form.Group>
                          </Col>
                        </Row>
                        <Row>
                          <Col>
                            <Form.Group controlId="new-member-email">
                              <Form.Label>Email:</Form.Label>
                              <Form.Control
                                name="email"
                                value={email}
                                onChange={this.onChange}
                                type="text" inputMode="email"
                                autoComplete="off"
                                placeholder="Email Address"
                              />
                            </Form.Group>
                          </Col>
                          <Col>
                            <Form.Group controlId="new-member-phone">
                              <Form.Label>Phone Number:</Form.Label>
                              <Form.Control
                                name="phone"
                                value={phone}
                                onChange={this.onChange}
                                type="tel"
                                autoComplete="off"
                                placeholder="Phone #"
                              />
                            </Form.Group>
                          </Col>
                        </Row>
                        <Row>
                          <Col>
                            <Form.Group controlId="new-member-address">
                              <Form.Label>Address:</Form.Label>
                              <Form.Control
                                name="address"
                                value={address}
                                onChange={this.onChange}
                                type="text"
                                autoComplete="off"
                                placeholder="Address"
                              />
                            </Form.Group>
                          </Col>
                          <Col>
                            <Form.Group controlId="new-member-city">
                              <Form.Label>City:</Form.Label>
                              <Form.Control
                                name="city"
                                value={city}
                                onChange={this.onChange}
                                type="text"
                                autoComplete="off"
                                placeholder="City"
                              />
                            </Form.Group>
                          </Col>
                          <Col>
                            <Form.Group controlId="new-member-state">
                              <Form.Label>State:</Form.Label>
                              <Form.Control
                                name="state"
                                value={state}
                                onChange={this.onChange}
                                type="text"
                                autoComplete="off"
                                placeholder="State"
                              />
                            </Form.Group>
                          </Col>
                        </Row>
                        <Row>
                          <Col>
                            <Form.Group controlId="new-member-dob">
                              <Form.Label>Date Of Birth:</Form.Label>
                              <Form.Control
                                name="dob"
                                value={dob}
                                onChange={this.onChange}
                                type="date"
                                autoComplete="off"
                                placeholder="Ex: 03-24-1999"
                              />
                            </Form.Group>
                          </Col>
                          <Col>
                            <Form.Group controlId="new-member-zipcode">
                              <Form.Label>Zipcode:</Form.Label>
                              <Form.Control
                                name="zipcode"
                                value={zipcode}
                                onChange={this.onChange}
                                type="text"
                                autoComplete="off"
                                placeholder="Zipcode"
                              />
                            </Form.Group>
                          </Col>
                        </Row>
                        <Row>
                          <Col>
                            <p className="header-sig-rp">
                              Participant Signature:
                            </p>
                          </Col>
                        </Row>
                        <Row className="sig-row-rp">
                          <Col className="justify-content-center-col sig-col-rp">
                            {!this.state.participantImg ?
                              <SignatureCanvas penColor='black' ref={(ref) => { this.sigRef = ref }}
                                canvasProps={{ className: 'participant-sig-rp' }} />
                              : <img className="signBox-image-rt" src={this.state.participantImg} alt="signature" />
                            }
                          </Col>
                        </Row>
                        <Row className="button-row-rp2">
                          <Button variant="secondary" type="button" className="clear-button-rp"
                            onClick={() => {
                              this.setState({ participantImg: null })
                              if (this.sigRef)
                                this.sigRef.clear();
                              this.setState({ saveButton: true })
                            }}>
                            Clear
                          </Button>
                          <Button variant="secondary" type="button" className="save-button-rp" disabled={!saveButton}
                            onClick={() => {
                              if (!this.sigRef.isEmpty()) {
                                this.setState({
                                  participantImg: this.sigRef.getTrimmedCanvas().toDataURL("image/png"), saveButton: false
                                })
                              }
                            }}>
                            Save
                          </Button>
                        </Row>
                        {!agecheck ?
                          <div className="admin-signup-guardian-section">
                            <Row className="justify-content-row">
                              <h2 className="waiver-header-rp admin-signup-panel-title">
                                {"Guardian/Parent Information:"}
                              </h2>
                            </Row>
                            <Row>
                              <Col>
                                <Form.Group controlId="new-member-pgname">
                                  <Form.Label>Parent/Guardian Full Name:</Form.Label>
                                  <Form.Control
                                    name="pgname"
                                    value={pgname}
                                    onChange={this.onChange}
                                    type="text"
                                    autoComplete="off"
                                    placeholder="Full Name"
                                  />
                                </Form.Group>
                              </Col>
                              <Col>
                                <Form.Group controlId="new-member-pgphone">
                                  <Form.Label>Emergency Number:</Form.Label>
                                  <Form.Control
                                    name="pgphone"
                                    value={pgphone}
                                    onChange={this.onChange}
                                    type="tel"
                                    autoComplete="off"
                                    placeholder="Phone"
                                  />
                                </Form.Group>
                              </Col>
                            </Row>
                            <Row>
                              <Col>
                                <p className="header-sig-rp">
                                  Parent/Guardian Signature:
                                </p>
                              </Col>
                            </Row>
                            <Row className="row-rp sig-row-rp">
                              <Col className="justify-content-center-col sig-col-rp">
                                {!this.state.pgImg ?
                                  <SignatureCanvas penColor='black' ref={(ref) => { this.sigRef2 = ref }}
                                    canvasProps={{ className: 'participant-sig-rp' }} />
                                  : <img className="signBox-image-rt" src={this.state.pgImg} alt="signature" />
                                }
                              </Col>
                            </Row>
                            <Row className="button-row-rp2">
                              <Button variant="secondary" type="button" className="clear-button-rp"
                                onClick={() => {
                                  this.setState({ pgImg: null })
                                  if (this.sigRef2)
                                    this.sigRef2.clear();
                                  this.setState({ saveButton2: true })
                                }}>
                                Clear
                              </Button>
                              <Button variant="secondary" type="button" className="save-button-rp" disabled={!saveButton2}
                                onClick={() => {
                                  if (!this.sigRef2.isEmpty()) {
                                    this.setState({
                                      pgImg: this.sigRef2.getTrimmedCanvas().toDataURL("image/png"), saveButton2: false,
                                    })
                                  }
                                }}>
                                Save
                              </Button>
                            </Row>
                          </div>
                          : null}
                        </Form>
                        <Row className="row-rp">
                          {errorWaiver && <p role="alert" className="error-text-rp">{errorWaiver}</p>}
                        </Row>
                      </div>
                    </div>
                  </Col>
                  :
                  <div className="admin-signup-profile-layout">
                    <div className="admin-signup-panel admin-signup-profile-panel">
                      <div className="admin-signup-panel-header">
                        <div>
                          <h3 className="admin-signup-panel-title">Profile Setup</h3>
                          <p className="admin-signup-panel-copy">Finish account creation with a password after the waiver information is complete.</p>
                        </div>
                      </div>
                  <Form className="form-rp admin-signup-profile-form" onSubmit={(e) => this.onSubmit(e, myProps)}>
                    <Row>
                      {/* <Col> */}
                      {/* <Row className="cardpreview-row-rp">
                    <h5>Card Preview:</h5>
                  </Row>
                  <Row className="cardpreview-row-rp card-row-rp">
                    <img src={this.state.cards[this.state.index]} alt="US Airsoft cards" className="card-rp"/>
                  </Row>
                  <Row className="nav-row-rp">
                  <Button className="prev-button-rp" variant="info" type="button" disabled={this.state.index===0}
                  onClick={() => {
                    if (this.state.index!==0)
                      this.setState({index: this.state.index-1,})
                  }}>
                      Previous
                  </Button>
                  <Button className="next-button-rp" variant="info" type="button" disabled={this.state.index===12}
                  onClick={() => {
                    if (this.state.index!==12)
                      this.setState({index: this.state.index+1})
                  }}>
                      Next
                  </Button>
                  </Row> */}
                      {/* </Col> */}
                      <Col>
                        <Row>
                          <Col>
                            <Form.Group controlId="new-member-fname-profile">
                              <Form.Label>First Name:</Form.Label>
                              <Form.Control
                                name="fname"
                                value={fname}
                                onChange={this.onChange}
                                type="text"
                                autoComplete="off"
                                placeholder="First Name"
                                disabled
                              />
                            </Form.Group>
                          </Col>
                          <Col>
                            <Form.Group controlId="new-member-lname-profile">
                              <Form.Label>Last Name:</Form.Label>
                              <Form.Control
                                name="lname"
                                value={lname}
                                onChange={this.onChange}
                                type="text"
                                autoComplete="off"
                                placeholder="Last Name"
                                disabled
                              />
                            </Form.Group>
                          </Col>
                        </Row>
                        <Row>
                          <Col>
                            <Form.Group controlId="new-member-email-profile">
                              <Form.Label>Email:</Form.Label>
                              <Form.Control
                                name="email"
                                value={email}
                                onChange={this.onChange}
                                type="text" inputMode="email"
                                autoComplete="off"
                                placeholder="Email Address"
                                disabled={!this.state.selectedWaiver || Boolean(this.state.uid) || submitted}
                              />
                            </Form.Group>
                          </Col>
                        </Row>
                        <Row>
                          <Col>
                            <Form.Group controlId="new-member-passwordOne">
                              <Form.Label>Password:</Form.Label>
                              <Form.Control
                                name="passwordOne"
                                value={passwordOne}
                                onChange={this.onChange}
                                type="password"
                                autoComplete="off"
                                placeholder="Password"
                              />
                            </Form.Group>
                          </Col>
                          <Col>
                            <Form.Group controlId="new-member-passwordTwo">
                              <Form.Label>Confirm Password:</Form.Label>
                              <Form.Control
                                name="passwordTwo"
                                value={passwordTwo}
                                onChange={this.onChange}
                                type="password"
                                autoComplete="off"
                                placeholder="Confirm Password"
                              />
                            </Form.Group>
                          </Col>
                        </Row>
                        {!loading ?
                          <Row className="button-row-rp">
                            <Col>
                              <Form.Check id="signup-newsletter" name="acceptEmailSubscription"
                                label={NEWSLETTER_LABEL} checked={acceptEmailSubscription}
                                disabled={!canRegister(dob) || submitted} onChange={this.onChangeCheckbox} />
                              <Button variant={isInvalid ? "danger" : "success"} disabled={isInvalid || submitted} type="submit"
                                className="button-signup-rp">
                                Sign Up
                              </Button>
                            </Col>
                          </Row>
                          : null}
                        <Row className="justify-content-row">
                          {status && <p>{status}</p>}
                          {error && <p role="alert">{error.message || error}</p>}
                          {loading ? <Spinner animation="border" /> : null}
                        </Row>
                      </Col>
                    </Row>
                  </Form>
                  </div>
                  </div>
                }
              </Row>
              <Row className="nav-row-rp admin-signup-nav">
                {this.state.pageIndex > 0 ?
                  <Button className="prev-button-rp admin-signup-nav-button" variant="info" type="button" disabled={submitted}
                    onClick={() => {
                      this.setState({ pageIndex: 0, error: null })
                    }}>
                    Back
                  </Button>
                  : <div className="admin-signup-nav-spacer" />
                }
                {this.state.pageIndex === 0 && !checkFirst &&
                  <Button variant="outline-secondary" type="button" onClick={() => this.setState({ waiverMethod: 'check' })}>Check existing waiver</Button>}
                {this.state.pageIndex === 0 && !checkFirst ?
                  <Button className="next-button-rp admin-signup-nav-button" variant="info" type="button"
                    onClick={() => {
                      if (!canRegister(dob)) this.setState({ errorWaiver: ACCOUNT_HELP });
                      else if (address === "" || fname === "" || lname === "" || email === "" || address === "" ||
                        city === "" || state === "" || zipcode === "" || phone === "" || dob === "") {
                        this.setState({ errorWaiver: "Please fill out all boxes with your information." })
                      }
                      else if ((pgname === "" || pgphone === "") && age < 18) {
                        this.setState({ errorWaiver: "Please fill out all boxes with your information." })
                      }
                      else if (this.state.participantImg === null || (this.state.pgImg === null && age < 18)) {
                        this.setState({ errorWaiver: "Please sign and save the signature in the box." })
                      }
                      else if (age > 85) {
                        this.setState({ errorWaiver: "Participant must be younger than 85 years." })
                      }
                      else {
                        this.setState({
                          pageIndex: this.state.pageIndex + 1,
                          errorWaiver: ""
                        })
                      }
                    }}>
                    Continue to Profile
                  </Button>
                  : null}
              </Row>
            </div> :
            <Container className="admin-content">
              <Row className="row-success-rp admin-signup-success-shell">
                <Col className="col-rp admin-signup-success-card">
                  <Row className="row-notice">
                    <h2 className="page-header">Successful Member Registration.</h2>
                    {this.state.newsletterNotice && <p role="status">{this.state.newsletterNotice}</p>}
                  </Row>
                  <Row className="row-notice">
                    <p className="notice-text-g">Please let your U.S. Airsoft employee know that you have finished.</p>
                  </Row>
                  <Row className="justify-content-row">
                    <Button className="next-button-rp admin-signup-nav-button" variant="info" type="button"
                      onClick={() => {
                        const roles = this.state.authUser?.roles;
                        this.setState({ ...INITIAL_STATE, status: 'Completed', authorized: Boolean(roles?.[ROLES.ADMIN] && !roles[ROLES.WAIVER]) });
                      }}>Return</Button>
                  </Row>
                  <Row className="row-notice">
                    <img src={logo} alt="US Airsoft logo" className="small-logo-home" />
                  </Row>
                </Col>
              </Row>
            </Container>
          :
          <div className="admin-pin-shell">
            <Container className="admin-pin-panel">
              <Row className="justify-content-row row-img-logo-dashboard">
                <img src={logo} alt="US Airsoft logo" className="img-logo-dashboard" />
              </Row>
              <Row className="justify-content-row">
                <h5 className="h5-dashboard">Enter the PIN Code:</h5>
              </Row>
              <Row className="justify-content-row">
                <PinCode completePin={this.verifyPin} />
              </Row>
              {this.state.error ?
                <Row className="justify-content-row">
                  <p role="alert" className="p-error-text-dashboard">{this.state.error}</p>
                </Row> : null}
            </Container>
          </div>
        }
      </div>
    );
  };
}

const SignUpLink = () => (
  <p>
    Don't have an account? <Link to={"/register"}>Sign Up</Link>
  </p>
);

/* 
  <label>
      Admin:
      <input
      name="isAdmin"
      type="checkbox"
      checked={isAdmin}
      onChange={this.onChangeCheckbox}
      />
  </label>
*/

const condition = authUser =>
  authUser && (!!authUser.roles[ROLES.ADMIN] || !!authUser.roles[ROLES.WAIVER]);

const SignUpForm = withAuthorization(condition)(withFirebase(SignUpFormBase));

// const SignUpForm = composeHooks(
//     withAuthorization(condition),
//     withFirebase,
//     )(SignUpFormBase);

export default SignUpPage;

export { SignUpForm, SignUpLink };
