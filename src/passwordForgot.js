import React, { Component } from 'react';
import { Link } from 'react-router-dom';
import { Container, Row, Col, Form, Button } from 'react-bootstrap';
import { Helmet } from 'react-helmet-async';
import { withRouter } from './components/constants/withRouter';
import { withFirebase } from './components/Firebase';
import ThemedCaptcha from './components/ThemedCaptcha';
import logo from './assets/usairsoft-small-logo.png';

const sentMessage = 'If an account matches that email, we’ll send a password reset link. Check your inbox and spam folder.';
const challengeError = 'We couldn’t verify the security check. Check your connection and try the challenge again.';

function requestError(code) {
  switch (code) {
    case 'auth/user-not-found':
    case 'auth/user-disabled':
      return '';
    case 'auth/invalid-email':
    case 'auth/missing-email':
      return 'Enter a valid email address and complete the security check again.';
    case 'auth/too-many-requests':
    case 'auth/quota-exceeded':
      return 'Too many requests. Wait a few minutes before trying again.';
    case 'auth/network-request-failed':
      return 'Check your internet connection and try again.';
    default:
      return 'Password reset is unavailable right now. Try again later or contact the field.';
  }
}

class PasswordForgetFormBase extends Component {
  constructor(props) {
    super(props);
    const prefill = props.router.location.state?.resetEmail;
    this.captchaSize = window.matchMedia?.('(max-width: 374px)')?.matches ? 'compact' : 'normal';
    this.state = {
      email: typeof prefill === 'string' ? prefill.trim().slice(0, 254) : '',
      verified: false, verifying: false, sending: false, sent: false, error: '',
    };
  }

  challenge = 0;
  submitting = false;

  componentWillUnmount() {
    this.disposed = true;
    this.challenge++;
  }

  expireCaptcha = () => {
    this.challenge++;
    this.setState({ verified: false, verifying: false });
  };

  captchaFailed = () => {
    this.expireCaptcha();
    this.recaptcha?.reset();
    this.setState({ error: challengeError, sent: false });
  };

  handleCaptchaResponseChange = async response => {
    if (!response) return this.expireCaptcha();
    const attempt = ++this.challenge;
    this.setState({ verified: false, verifying: true, error: '', sent: false });
    try {
      const check = this.props.firebase.checkRecaptcha();
      const result = await check({ response });
      if (this.challenge !== attempt) return;
      if (this.recaptcha?.getValue() === response && result.data?.status === 'success.') {
        this.setState({ verified: true, verifying: false });
      } else {
        this.captchaFailed();
      }
    } catch {
      if (this.challenge === attempt) this.captchaFailed();
    }
  };

  onSubmit = async event => {
    event.preventDefault();
    const email = this.state.email.trim();
    if (this.submitting || !this.state.verified || !this.recaptcha?.getValue() ||
        !email || !event.currentTarget.checkValidity()) return;

    this.submitting = true;
    this.setState({ sending: true, sent: false, error: '' });
    let error = '';
    try {
      await this.props.firebase.doPasswordReset(email);
    } catch (reason) {
      // Unknown and disabled accounts get the same reply as successful requests.
      error = requestError(reason?.code);
    }
    if (this.disposed) return;
    this.submitting = false;
    this.expireCaptcha();
    this.recaptcha?.reset();
    this.setState({ sending: false, sent: !error, error });
  };

  render() {
    const { email, error, sent, verified, verifying, sending } = this.state;
    const fromLogin = this.props.router.location.state?.fromLogin === true;
    return (
      <div className="background-static-all">
        <Helmet><title>US Airsoft Field | Reset password</title></Helmet>
        <Container className="login-container">
          <Col className="login-col px-3 px-sm-4 pb-4" style={{ color: 'var(--usaw-text)' }}>
            <Row className="header-rp">
              <img src={logo} alt="US Airsoft logo" className="small-logo-login" />
            </Row>
            <h1 className="h3">Reset your password</h1>
            <p>Enter the email you use for US Airsoft World or Field Companion.</p>
            <Form onSubmit={this.onSubmit} aria-busy={sending}>
              <Form.Group controlId="reset-email" className="mb-3">
                <Form.Label>Email Address</Form.Label>
                <Form.Control name="email" type="email" autoComplete="email" required maxLength={254}
                  value={email} readOnly={sending} autoCapitalize="none" spellCheck={false}
                  onChange={event => this.setState({ email: event.target.value, sent: false, error: '' })} />
              </Form.Group>
              <div className="d-flex justify-content-center mb-3">
                <ThemedCaptcha ref={widget => { this.recaptcha = widget; }}
                  size={this.captchaSize}
                  sitekey={process.env.REACT_APP_RECAPTCHA_V2_SITE_KEY || '6Lc0JPsUAAAAAGfLV1lzptnyO2V1dTU7GfR5_5h5'}
                  onChange={this.handleCaptchaResponseChange}
                  onExpired={this.expireCaptcha} onErrored={this.captchaFailed} />
              </div>
              <Button className="w-100 py-2" variant="primary" type="submit"
                disabled={sending || !email.trim() || !verified}>
                {sending ? 'Sending…' : 'Send reset email'}
              </Button>
            </Form>
            <div role="status" aria-live="polite" className="mt-3">
              {sent ? sentMessage : verifying ? 'Verifying security check…' : ''}
            </div>
            {error && <p role="alert" className="mt-2">{error}</p>}
            {fromLogin
              ? <Button type="button" variant="link" className="px-0" onClick={() => this.props.history.goBack()}>Back to sign in</Button>
              : <Link to="/login">Back to sign in</Link>}
          </Col>
        </Container>
      </div>
    );
  }
}

const PasswordForgetLink = ({ email = '' }) => (
  <Link className="py-2 fw-semibold" style={{ color: 'var(--usaw-accent)' }} to="/forgotpassword" state={{ resetEmail: email.trim(), fromLogin: true }}>
    Forgot password?
  </Link>
);
const PasswordForgetForm = withRouter(withFirebase(PasswordForgetFormBase));

export { PasswordForgetForm, PasswordForgetLink };
