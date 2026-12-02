import React from 'react';
import { Helmet } from 'react-helmet-async';
import './party-policy.css';

export default function PartyPolicy({ policy }) {
  return (
    <main className="party-policy">
      <Helmet>
        <title>{policy.title} | US Airsoft World</title>
        <meta name="description" content={policy.description} />
      </Helmet>
      <article>
        <h1>{policy.title}</h1>
        {/* This markup is authored in partyPolicyContent.js and contains no user input. */}
        <div dangerouslySetInnerHTML={{ __html: policy.body }} />
      </article>
    </main>
  );
}
