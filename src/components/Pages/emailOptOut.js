import React, { useState } from 'react';
import { useParams } from 'react-router-dom';
import { Container, Row, Form, Button, Col } from 'react-bootstrap/';
import { encode } from 'firebase-encode';
import { Helmet } from 'react-helmet-async';
import { withFirebase } from '../Firebase';
import logo from '../../assets/usairsoft-small-logo.png';
import '../../App.css';

function EmailOptOut({ firebase }) {
    const { secret } = useParams();
    const [email, setEmail] = useState('');
    const [saving, setSaving] = useState(false);
    const [status, setStatus] = useState('');
    const [error, setError] = useState(false);

    async function unsubscribe(event) {
        event.preventDefault();
        if (saving || !secret || !email.trim()) return;
        setSaving(true);
        setError(false);
        setStatus('');
        try {
            const result = await firebase.emailOptMenu()({
                secret, email: encode(email.trim().toLowerCase()), choice: 'out',
            });
            if (result?.data?.success === false || typeof result?.data?.status !== 'string' || !result.data.status) {
                throw new Error('Unconfirmed request');
            }
            setStatus(result.data.status);
        } catch {
            setError(true);
        } finally {
            setSaving(false);
        }
    }

    return <div className="background-static-all">
        <Helmet>
            <title>US Airsoft Field | Unsubscribe</title>
            <meta name="referrer" content="no-referrer" />
        </Helmet>
        <Container className="container-emailoptout">
            <div className="admin-row-emailoptout">
                <Row className="header-rp"><img src={logo} alt="US Airsoft logo" /></Row>
                <Row className="row-nomargin justify-content-row">
                    <Col md={6}>
                        <h1>Unsubscribe from US Airsoft news and promotions</h1>
                        <Form onSubmit={unsubscribe} aria-busy={saving}>
                            <Form.Group controlId="unsubscribe-email">
                                <Form.Label>Email address that received the newsletter</Form.Label>
                                <Form.Control type="email" required value={email} disabled={saving}
                                    onChange={event => { setEmail(event.target.value); setStatus(''); setError(false); }} />
                            </Form.Group>
                            <Button type="submit" variant="success" disabled={saving || !email.trim() || !secret}>
                                {saving ? 'Sending…' : 'Unsubscribe'}
                            </Button>
                        </Form>
                        {status && <p role="status" className="status-oo-admin">{status}</p>}
                        {error && <p role="alert" className="error-oo-admin">We couldn’t confirm the request. Check your address and the link in your most recent newsletter.</p>}
                        <p>For help, email <a href="mailto:support@usairsoft.com">support@usairsoft.com</a> or call (530) 365-1000.</p>
                    </Col>
                </Row>
            </div>
        </Container>
    </div>;
}

export default withFirebase(EmailOptOut);
