import React from 'react';
import { PRIVACY_URL, DELETE_URL } from '../utils/playerPrivacy';

export default function PrivacyLinks() {
  return <p className="my-2">
    <a href={PRIVACY_URL} target="_blank" rel="noreferrer">Player privacy policy</a>
    {' · '}<a href={DELETE_URL} target="_blank" rel="noreferrer">Delete an account</a>
    {' · '}<a href="mailto:support@usairsoft.com">Family and account help</a>
  </p>;
}
