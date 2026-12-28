import React from 'react';

// Only official outcomes enter these two figures. Balance ratings and
// Skirmesh activity have different denominators and never enter the record.
export default function PlayerRecordRates({ wins, losses }) {
  if (![wins, losses].every(value => Number.isSafeInteger(value) && value >= 0)) return null;
  const games = wins + losses;
  const winRate = games ? Math.round(wins * 1000 / games) / 10 + '%' : '—';
  const ratio = losses ? (wins / losses).toFixed(2) : wins ? 'Unbeaten' : '—';
  return <>
    <div><dt title="Wins divided by all recorded wins and losses">Win rate</dt><dd>{winRate}</dd></div>
    <div><dt title="Wins divided by losses">W/L ratio</dt>
      <dd className={wins && !losses ? 'player-record-unbeaten' : undefined}>{ratio}</dd>
    </div>
  </>;
}
