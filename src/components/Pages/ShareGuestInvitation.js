import React, { useState } from 'react';
import ShareOutlined from '@mui/icons-material/ShareOutlined';
import { websiteInvitationLink } from '../constants/groupInvitationLinks';

export default function ShareGuestInvitation({ group, player, dateLabel }) {
  const [feedback, setFeedback] = useState(null);
  const url = player ? websiteInvitationLink('guest', player.preparation.guestToken) : websiteInvitationLink('join', group.code);
  if (!url) return null;

  const visit = `${group.name} at US Airsoft World on ${dateLabel}`;
  const text = player
    ? `Here’s ${player.displayName}’s personal checklist for ${visit}. Before you arrive, check the waiver and tell us if this player needs rental gear. This link is just for ${player.displayName}.`
    : `You’re invited to ${visit}! Before you arrive, open this link to add your player’s name, check their waiver and tell us if they need rental gear. Your group code is ${group.code}.`;
  const message = text + '\n' + url;
  const result = feedback?.message === message && feedback.result;

  async function share() {
    setFeedback(null);
    if (typeof navigator.share === 'function') {
      try {
        await navigator.share({ text, url });
        return;
      } catch (error) {
        if (error?.name === 'AbortError') return;
      }
    }
    try {
      await navigator.clipboard.writeText(message);
      setFeedback({ message, result: 'copied' });
    } catch {
      setFeedback({ message, result: 'manual' });
    }
  }

  return <div className="party-checklist__share">
    <button className={player ? 'btn btn-outline-primary' : 'btn btn-primary'} type="button" onClick={share}>
      <ShareOutlined fontSize="small" aria-hidden="true" />
      {player ? `Share ${player.displayName}’s checklist` : 'Share guest invitation'}
    </button>
    {result === 'copied' && <p role="status">{player ? 'Checklist copied. Paste it into a message to this player or their parent.' :
      'Invitation copied. Paste it into a text or group chat for the families who need to join.'}</p>}
    {result === 'manual' && <label>Copy and send this message
      <textarea readOnly rows={4} value={message} onFocus={event => event.target.select()} />
    </label>}
  </div>;
}
