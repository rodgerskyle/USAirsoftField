import { checkGuestWaiver, GUARDIAN_CONFIRMATION, canRegister, marketingConsent } from '../utils/playerPrivacy';
import { requestNewsletter } from './requestNewsletter';
import { appendWaiverParticipant, selectWaiverRental } from './Rentals/utils/waiverRentalParticipant';
import { normalizeRentalGroups } from '../constants/CameraModule.utils';
import WaiverMemberPicker from './WaiverMemberPicker';
import { membershipWaiverRequest } from './MembershipWaiverCheck';
import { waiverAge } from '../utils/waiverAge';
import React, { Component } from 'react';
import logo from '../../assets/usairsoft-small-logo.png';
import { Container, Row, Col, Form, Button, Breadcrumb, Spinner } from 'react-bootstrap/';
import { pdf } from '@react-pdf/renderer';
import { LinkContainer } from 'react-router-bootstrap';
import SignatureCanvas from 'react-signature-canvas';
import SignedWaiver from './SignedWaiver';
import '../../App.css';
import { Checkbox, FormControlLabel } from '@mui/material';

import WaiverAgreement from './WaiverAgreement';
import PrivacyLinks from './PrivacyLinks';

import { Typeahead } from 'react-bootstrap-typeahead';

import { AuthUserContext, withAuthorization } from '../session';

import { withFirebase } from '../Firebase';
import * as ROLES from '../constants/roles';
import { Helmet } from 'react-helmet-async';
import { uploadBytes } from 'firebase/storage';
import { onValue, set, push } from 'firebase/database';

// Helper function to convert dataURL to Blob
const dataURLtoBlob = (dataURL) => {
  const arr = dataURL.split(',');
  const mime = arr[0].match(/:(.*?);/)[1];
  const bstr = atob(arr[1]);
  let n = bstr.length;
  const u8arr = new Uint8Array(n);
  while (n--) {
    u8arr[n] = bstr.charCodeAt(n);
  }
  return new Blob([u8arr], { type: mime });
};

const WaiverPage = () => (
  <AuthUserContext.Consumer>
    {authUser => (
      <div className="admin-container admin-compact-page admin-sign-waiver-page">
        <Helmet>
          <title>US Airsoft Field: Fill Out Waiver</title>
        </Helmet>
        <Container className="admin-content">
          <div className="admin-page-header admin-signup-header">
            <div className="admin-signup-heading">
              <img src={logo} alt="US Airsoft logo" className="small-logo-home admin-signup-logo" />
              <h2 className="page-header admin-header">Sign Waiver</h2>
            </div>
            {authUser && !!authUser.roles[ROLES.ADMIN] ?
              <Breadcrumb className="admin-breadcrumb admin-page-breadcrumb">
                <LinkContainer to="/admin">
                  <Breadcrumb.Item>Admin</Breadcrumb.Item>
                </LinkContainer>
                <Breadcrumb.Item active>Fill Out Waiver</Breadcrumb.Item>
              </Breadcrumb>
              : null}
          </div>
          <WaiverForm />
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
  pgname: '',
  pgphone: '',
  hideWaiver: false,
  errorWaiver: null,
  agecheck: true,
  age: "",
  participantImg: null,
  pgImg: null,
  pdfBlob: null,
  member: true,
  uid: null,
  saveButton: true,
  saveButton2: true,
  newsletterNotice: null,
  acceptEmailSubscription: false,
  guardianManaged: false,
  loading: false,
  selectedGroup: [],
  selectedRental: null,
  selectedMember: null,
  submitted: false,
};

class WaiverPageFormBase extends Component {
  constructor(props) {
    super(props);

    //this.completeWaiver = this.completeWaiver.bind(this);
    this.state = { ...INITIAL_STATE, num_waivers: null, groups: null, loading: true, groupIndex: null, groupsObject: null };
  }

  async completeWaiver() {
    if (this.saving) return;
    this.saving = true;
    const { selectedGroup, selectedRental } = this.state;
    try {
      if (selectedGroup.length && !selectedRental) throw new Error('Select a current rental group or clear the group selection.');
      this.setState({ loading: true, errorWaiver: null }); // Only set loading initially

      // More flexible phone validation - strip non-digits and check length
      const cleanPhone = this.state.phone.replace(/\D/g, '');
      if (cleanPhone.length !== 10) {
        this.setState({
          errorWaiver: "Please enter a valid 10-digit phone number",
          loading: false
        });
        return;
      }

      // Format phone number consistently for storage (optional)
      const formattedPhone = cleanPhone.replace(/(\d{3})(\d{3})(\d{4})/, '$1-$2-$3');

      // Validate zipcode
      const zipcodeRegex = /(^\d{5}$)|(^\d{5}-\d{4}$)/;
      if (!zipcodeRegex.test(this.state.zipcode)) {
        this.setState({
          errorWaiver: "Please enter a valid 5-digit zipcode",
          loading: false
        });
        return;
      }

      // Validate state
      if (this.state.state.length !== 2) {
        this.setState({
          errorWaiver: "Please enter a valid 2-letter state code (e.g. CO)",
          loading: false
        });
        return;
      }

      const participant = checkGuestWaiver({
        dob: this.state.dob, member: this.state.selectedMember, guardianManaged: this.state.guardianManaged,
      });
      if (!this.state.participantImg || (participant.age < 18 && (!this.state.pgImg || !this.state.pgname.trim()))) {
        throw new Error('Complete all required signatures and guardian information.');
      }
      const waiverData = {
        ...participant,
        name: `${this.state.fname} ${this.state.lname}`,
        email: this.state.email,
        phone: formattedPhone,
        address: this.state.address,
        city: this.state.city,
        state: this.state.state,
        zipcode: this.state.zipcode,
        dob: this.state.dob,
        participantSignature: this.state.participantImg,
        timestamp: Date.now(),
        acceptEmailSubscription: marketingConsent(this.state.dob, this.state.acceptEmailSubscription)
      };

      // Add guardian info if exists
      if (participant.age < 18 && this.state.pgImg) {
        const cleanGuardianPhone = this.state.pgphone.replace(/\D/g, '');
        if (cleanGuardianPhone.length !== 10) {
          this.setState({
            errorWaiver: "Please enter a valid 10-digit guardian phone number",
            loading: false
          });
          return;
        }

        const formattedGuardianPhone = cleanGuardianPhone.replace(/(\d{3})(\d{3})(\d{4})/, '$1-$2-$3');

        waiverData.guardian = {
          name: this.state.pgname,
          phone: formattedGuardianPhone,
          signature: this.state.pgImg
        };
      }

      const member = this.state.selectedMember;
      const normalize = text => text.trim().replace(/\s+/g, ' ').toLowerCase();
      if (member?.unverified) throw new Error('Verify the member selection before signing.');
      if (member && normalize(member.name) !== normalize(waiverData.name)) {
        throw new Error('The signed participant name must match the selected member profile.');
      }
      const fingerprint = JSON.stringify({ ...waiverData, timestamp: undefined });
      if (!this.pendingWaiver || this.pendingWaiver.fingerprint !== fingerprint) {
        this.pendingWaiver = { ref: push(this.props.firebase.digitalWaivers()), timestamp: waiverData.timestamp, fingerprint };
      }
      const saved = this.pendingWaiver;
      const newWaiverRef = saved.ref;
      if (!saved.written) {
        await set(newWaiverRef, { ...waiverData, timestamp: saved.timestamp });
        saved.written = true;
      }
      if (member) {
        const { check } = await membershipWaiverRequest(this.props.firebase, {
          action: 'link', memberId: member.id, dob: waiverData.dob, ref: newWaiverRef.key, signedAt: saved.timestamp,
        });
        if (check?.status !== 'signed' || check.signedAt !== saved.timestamp) {
          throw new Error('Retry to confirm this waiver on the member profile.');
        }
      }

      if (selectedRental) {
        await appendWaiverParticipant(this.props.firebase, selectedRental, {
          name: `${this.state.fname} ${this.state.lname}`,
          ref: newWaiverRef.key,
          date: saved.timestamp,
          rentals: [],
        });
      }

      const newsletterNotice = await requestNewsletter(this.props.firebase, waiverData);
      this.pendingWaiver = null;
      // Only set submitted and show success screen after everything is complete
      this.setState({
        showSuccessScreen: true, newsletterNotice,
        submitted: true,
        loading: false
      });
    } catch (error) {
      this.setState({
        errorWaiver: error.message || 'Failed to submit waiver. Please try again.',
        loading: false
      });
    } finally {
      this.saving = false;
    }
  }

  componentDidMount() {
    // Listen for waiver numbers
    onValue(this.props.firebase.numWaivers(), snapshot => {
      let num_waivers = snapshot.val()?.total_num || 0;
      this.setState({ num_waivers })
    })

    // Listen for rental groups
    onValue(this.props.firebase.rentalGroups(), obj => {
      this.setState({ ...normalizeRentalGroups(obj.val()), loading: false });
    });
  }

  componentWillUnmount() {
    // this.props.firebase.numWaivers().off();
    // this.props.firebase.rentalGroups().off()
  }

  onChangeCheckbox = event => {
    this.setState({ [event.target.name]: event.target.checked });
  };

  onChange = event => {
    const { name, value } = event.target;
    const reset = ['fname', 'lname', 'email', 'dob'].includes(name);
    this.setState({ [name]: value, ...(reset && { acceptEmailSubscription: false, guardianManaged: false }) });
  };

  checkDOB = event => {
    const { name, value } = event.target;
    const reset = ['fname', 'lname', 'email', 'dob'].includes(name);
    this.setState({ [name]: value, ...(reset && { acceptEmailSubscription: false, guardianManaged: false }) }, function () {
      const age = waiverAge(this.state.dob);
      if (age < 18) {
        this.setState({ agecheck: false, age })
      }
      else {
        this.setState({ agecheck: true, age })
      }
    });
  };

  // Function to test email input with regex
  validateEmail(email) {
    const re = /^(([^<>()[\]\\.,;:\s@"]+(\.[^<>()[\]\\.,;:\s@"]+)*)|(".+"))@((\[[0-9]{1,3}\.[0-9]{1,3}\.[0-9]{1,3}\.[0-9]{1,3}\])|(([a-zA-Z\-0-9]+\.)+[a-zA-Z]{2,}))$/;
    return re.test(String(email).toLowerCase());
  }

  render() {
    const {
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
      errorWaiver,
      hideWaiver,
      agecheck,
      age,
      saveButton,
      saveButton2,
      showSuccessScreen,
      loading,
      acceptEmailSubscription,
      submitted
    } = this.state;

    const myProps = { fname, lname, email, address, city, state, zipcode, phone, dob, pgname, pgphone, participantImg, pgImg, age }

    return (
      <div>
        {!showSuccessScreen ?
          !loading ?
            <div>
              <Row className="justify-content-row">
                <Col className="col-waiver">
                  <Row className="justify-content-row waiver-row-rp">
                    {!hideWaiver && <WaiverAgreement />}<PrivacyLinks />
                    <Row className="text-block-waiver-rp">
                      <Button variant="outline-secondary" type="button" className={hideWaiver ? "button-hidden-rp" : ""}
                        onClick={() => {
                          this.setState({ hideWaiver: !hideWaiver })
                        }}>
                        {hideWaiver ? "Show Agreement" : "Hide Agreement"}
                      </Button>
                    </Row>
                  </Row>
                  <Row className={!hideWaiver ? "row-rp" : "row-rp waiver-input-rp"}>
                    <h2 className="waiver-header-rp">
                      Participant Information:
                    </h2>
                  </Row>
                  <Row className="row-rp">
                    <Form className="waiver-form-rp">
                      <WaiverMemberPicker firebase={this.props.firebase} selected={this.state.selectedMember}
                        disabled={loading} onChange={selectedMember => {
                          const names = selectedMember && !selectedMember.unverified && selectedMember.name.split(/\s+/);
                          this.setState({ selectedMember, guardianManaged: false, acceptEmailSubscription: false, ...(names && !fname && !lname &&
                            { fname: names[0], lname: names.slice(1).join(' ') }) });
                        }} />
                      <Row>
                        <Col>
                          <p className="p-groupname-rp">Party Name: (If Applicable)</p>
                        </Col>
                      </Row>
                      <Row className="row-typeahead-rp">
                        <Col>
                          <Typeahead
                            labelKey="Groupname"
                            id="group-join"
                            onChange={(val) => {
                              this.setState({ selectedGroup: val, selectedRental: selectWaiverRental(this.state.groupsObject, this.state.groupIndex?.[val[0]]) });
                            }}
                            options={this.state.groups}
                            selected={this.state.selectedGroup}
                          />
                        </Col>
                      </Row>
                      <Row>
                        <Col>
                          <Form.Group controlId="sign-waiver-fname">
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
                          <Form.Group controlId="sign-waiver-lname">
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
                          <Form.Group controlId="sign-waiver-email">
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
                          <Form.Group controlId="sign-waiver-phone">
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
                          <Form.Group controlId="sign-waiver-address">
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
                          <Form.Group controlId="sign-waiver-city">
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
                          <Form.Group controlId="sign-waiver-state">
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
                          <Form.Group controlId="sign-waiver-dob">
                            <Form.Label>Date Of Birth:</Form.Label>
                            <Form.Control
                              name="dob"
                              value={dob}
                              onChange={this.checkDOB}
                              type="date"
                              autoComplete="off"
                              placeholder="Ex: 03-24-1999"
                            />
                          </Form.Group>
                        </Col>
                        <Col>
                          <Form.Group controlId="sign-waiver-zipcode">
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
                              canvasProps={{ className: 'participant-sig-rp' }} clearOnResize={false} />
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
                                participantImg: this.sigRef.getTrimmedCanvas().toDataURL("image/png"), saveButton: false,
                              })
                            }
                          }}>
                          Save
                        </Button>
                      </Row>
                      {!agecheck ?
                        <div>
                          <Row className="justify-content-row">
                            <h2 className="waiver-header-rp">
                              {"Guardian/Parent Information:"}
                            </h2>
                          </Row>
                          <Row>
                            <Col>
                              <Form.Group controlId="sign-waiver-pgname">
                                <Form.Label>Parent/Guardian Full Name:</Form.Label>
                                <Form.Control
                                  name="pgname"
                                  value={pgname}
                                  onChange={this.checkDOB}
                                  type="text"
                                  autoComplete="off"
                                  placeholder="Full Name"
                                />
                              </Form.Group>
                            </Col>
                            <Col>
                              <Form.Group controlId="sign-waiver-pgphone">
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
                      <Row className="row-subscribe-email-rp">
                        <Col>
                          <Form.Group>
                            {Number.isInteger(age) && age < 13 ? <>
                              <p>Use a guest waiver for children under 13. Clear any member selection.</p>
                              <Form.Check id="desk-guardian" name="guardianManaged" label={GUARDIAN_CONFIRMATION}
                                checked={this.state.guardianManaged} onChange={this.onChangeCheckbox} />
                            </> : <FormControlLabel label="Email me US Airsoft news and promotions (optional, age 13+)"
                              control={<Checkbox color="primary" name="acceptEmailSubscription" checked={acceptEmailSubscription}
                                disabled={!canRegister(dob)} onChange={this.onChangeCheckbox} />} />}
                          </Form.Group>
                        </Col>
                      </Row>
                    </Form>
                  </Row>
                  {loading ?
                    <Row className="row-rp spinner-row-rp">
                      <Spinner animation="border" />
                    </Row>
                    : null}
                  <Row className="row-rp">
                    {errorWaiver && <p role="alert" className="error-text-rp">{errorWaiver}</p>}
                  </Row>
                </Col>
              </Row>
              {!loading ?
                <div>
                  <Row className="nav-row-rp">
                    <Button className="next-button-rp mt-1" variant="info" type="button"
                      disabled={loading || Boolean(this.state.selectedMember?.unverified)}
                      onClick={() => {
                        if (address === "" || fname === "" || lname === "" || email === "" || address === "" ||
                          city === "" || state === "" || zipcode === "" || phone === "" || dob === "") {
                          this.setState({ errorWaiver: "Please fill out all boxes with your information." })
                        }
                        else if ((pgname === "" || pgphone === "") && age < 18) {
                          this.setState({ errorWaiver: "Please fill out all boxes with your information." })
                        }
                        else if (this.state.participantImg === null || (this.state.pgImg === null && age < 18)) {
                          this.setState({ errorWaiver: "Please sign and save the signature in the box." })
                        }
                        else if (age < 8) {
                          this.setState({ errorWaiver: "Participant must be older than 8 years." })
                        }
                        else if (age > 85) {
                          this.setState({ errorWaiver: "Participant must be younger than 85 years." })
                        }
                        else if (!this.validateEmail(email)) {
                          this.setState({ errorWaiver: "Email must be a valid email." })
                        }
                        else {
                          this.completeWaiver(myProps)
                        }
                      }}>
                      Submit
                    </Button>
                  </Row>
                  {loading ?
                    <Row className="spinner-standard">
                      <Spinner animation="border" />
                    </Row>
                    : null}
                </div>
                : null}
            </div> :
            <Row className="spinner-standard">
              <Spinner animation="border" />
            </Row>
          :
          <Container className="notice-text-container">
            <Row className="row-success-rp">
              <Col className="col-rp">
                <Row className="row-notice">
                  <h2 className="page-header">Successful Waiver Registration.</h2>
                  {this.state.newsletterNotice && <p role="status">{this.state.newsletterNotice}</p>}
                </Row>
                <Row className="row-notice">
                  <p className="notice-text-g">Please let your U.S. Airsoft employee know that you have finished.</p>
                </Row>
                <Row className="justify-content-row">
                  <Button className="next-button-rp" variant="info" type="button"
                    onClick={() => {
                      this.setState({ showSuccessScreen: false })
                      this.setState({ ...INITIAL_STATE, status: "Completed" });
                    }}>Sign Another</Button>
                </Row>
                <Row className="row-notice">
                  <img src={logo} alt="US Airsoft logo" className="small-logo-home" />
                </Row>
              </Col>
            </Row>
          </Container>
        }
      </div>
    );
  };
}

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

const WaiverForm = withAuthorization(condition)(withFirebase(WaiverPageFormBase));

// const WaiverForm = composeHooks(
//   withAuthorization(condition),
//   withFirebase,
// )(WaiverPageFormBase);

export default WaiverPage;

export { WaiverForm, WaiverPageFormBase };
