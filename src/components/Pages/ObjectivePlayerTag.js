import React from 'react';
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome';
import { faCrosshairs } from '@fortawesome/free-solid-svg-icons';

export const objectiveCriteria = 'Credited objective or assist in at least 60% of the last 10 verified Skirmesh rounds. Requires 5 rounds.';

// Only the staff check-in API decides this. Never infer a tag from standings.
export default function ObjectivePlayerTag({ player }) {
  const id = player?.memberId || player?.playerId;
  if (player?.objectivePlayer !== true || player.membershipStatus === 'guest' ||
      typeof id !== 'string' || !id || id.startsWith('guest:')) return null;
  return <span className="admin-checkin__objective" title={objectiveCriteria}>
    <FontAwesomeIcon icon={faCrosshairs} aria-hidden="true" /> Objective Player
  </span>;
}
