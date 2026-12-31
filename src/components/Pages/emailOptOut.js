import React, { useRef, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { Button, Form } from 'react-bootstrap';
import { encode } from 'firebase-encode';
import { Helmet } from 'react-helmet-async';
import { withFirebase } from '../Firebase';

function UnsubscribeForm({ firebase, secret }) {
  const [email, setEmail] = useState('');
  const [saving, setSaving] = useState(false);
  const [reply, setReply] = useState('');
  const [error, setError] = useState(false);
  const pending = useRef(false);

  async function unsubscribe(event) {
    event.preventDefault();
    const address = email.trim().toLowerCase();
    if (pending.current || !address || !event.currentTarget.checkValidity()) return;
    pending.current = true;
    setSaving(true);
    setError(false);
    setReply('');
    try {
      const { data } = await firebase.emailOptMenu()({
        secret, email: encode(address), choice: 'out',
      });
      // Display the service's response. A resolved call alone does not confirm removal.
      if (data?.success === false || data?.error || typeof data?.status !== 'string' || !data.status.trim()) {
        throw new Error('Unconfirmed request');
      }
      setReply(data.status.trim());
    } catch {
      setError(true);
    } finally {
      pending.current = false;
      setSaving(false);
    }
  }

  return (
    <Form onSubmit={unsubscribe} aria-busy={saving} aria-label="Unsubscribe from field emails">
      <Form.Group controlId="unsubscribe-email" className="mb-3">
        <Form.Label>Email address that received the newsletter</Form.Label>
        <Form.Control type="email" required autoComplete="email" value={email} disabled={saving}
          onChange={event => { setEmail(event.target.value); setReply(''); setError(false); }} />
      </Form.Group>
      <Button type="submit" disabled={saving || !email.trim()}>
        {saving ? 'Sending…' : 'Unsubscribe'}
      </Button>
      {reply && <p className="mt-3" role="status">{reply}</p>}
      {error && <p className="mt-3" role="alert">
        We couldn’t confirm your request. Check your address and try the link in your latest newsletter.
      </p>}
    </Form>
  );
}

function EmailOptOut({ firebase }) {
  const { secret } = useParams();
  return (
    <main className="public-page-shell">
      <Helmet>
        <title>Unsubscribe | US Airsoft</title>
        <meta name="referrer" content="no-referrer" />
        <meta name="robots" content="noindex, nofollow" />
      </Helmet>
      <section className="public-section mx-auto" style={{ maxWidth: '38rem' }}>
        <div className="public-section-heading">
          <p className="public-section-kicker">US Airsoft newsletter</p>
          <h1 className="public-section-title">Unsubscribe</h1>
          <p className="public-section-copy">Stop receiving field news and promotions.</p>
        </div>
        {secret?.trim()
          ? <UnsubscribeForm key={secret} secret={secret} firebase={firebase} />
          : <p role="alert">This link is incomplete. Open the unsubscribe link in your latest newsletter.</p>}
        <p className="mt-4 mb-0">Need help? <Link to="/contact">Contact the field</Link> or call <a href="tel:5303651000">(530) 365-1000</a>.</p>
      </section>
    </main>
  );
}

export default withFirebase(EmailOptOut);
