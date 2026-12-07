import React, { useEffect, useState } from 'react';

import { playerIdPattern } from '../constants/playerExperience';

const metrics = [
  ['gamesPlayed', 'Games played'], ['points', 'Skirmesh points'], ['interactions', 'Interactions'],
  ['deaths', 'Deaths'], ['respawns', 'Respawns'], ['survivalPoints', 'Survival points'],
  ['captureAttempts', 'Capture attempts'], ['captures', 'Captures'], ['stabilizations', 'Stabilizations'], ['assists', 'Assists'],
  ['medicCheckIns', 'Medic check-ins'], ['medicCheckOuts', 'Medic check-outs'], ['loot', 'Loot'], ['propRecoveries', 'Prop recoveries'],
  ['bombPlants', 'Bomb plants'], ['bombDefuses', 'Bomb defuses'], ['bombDetonations', 'Bomb detonations'],
];
const fieldResults = 'https://play.skirmesh.net/public/past-games?field=530';
const updatedDate = new Intl.DateTimeFormat('en-US', { dateStyle: 'medium', timeZone: 'America/Los_Angeles' });
const numberFormat = new Intl.NumberFormat('en-US', { maximumSignificantDigits: 17 });

async function getStats(playerId, signal) {
  const query = new URLSearchParams({ playerId });
  const response = await fetch('https://app.usairsoftfield.com/api/skirmesh/player-stats?' + query, {
    credentials: 'omit', cache: 'no-store', redirect: 'error', headers: { Accept: 'application/json' }, signal,
  });
  if (response.status === 404 || response.status === 403) return { status: 'hidden' };
  if (!response.ok) throw new Error('Skirmesh stats unavailable');
  const data = await response.json();
  if (data?.fieldId === 530) {
    if (data.status === 'pending' && data.stats === null && data.updatedAt === null) return { status: 'pending' };
    if (data.status === 'ready' && data.stats && typeof data.updatedAt === 'string' && Number.isFinite(Date.parse(data.updatedAt))) {
      const rows = [];
      for (const [key, label] of metrics) {
        const value = data.stats[key];
        if (value == null) continue;
        const isScore = key === 'points' || key === 'survivalPoints';
        const valid = isScore ? Number.isFinite(value) && Math.abs(value) <= Number.MAX_SAFE_INTEGER
          : Number.isSafeInteger(value) && value >= 0;
        if (!valid) throw new Error('Invalid Skirmesh stat');
        rows.push([label, value]);
      }
      if (rows.length) return { status: 'ready', rows, updatedAt: data.updatedAt };
    }
  }
  throw new Error('Invalid Skirmesh results');
}

function SkirmeshAccountLink() {
  const [expanded, setExpanded] = useState(false);
  return (
    <div className="player-profile__skirmesh-link">
      <button type="button" className="player-profile__link" aria-expanded={expanded}
        aria-controls="skirmesh-link-details" onClick={() => setExpanded(open => !open)}>
        Link my Skirmesh account
      </button>
      <div id="skirmesh-link-details" hidden={!expanded}>
        <p>Account linking is coming soon. When it opens, sign in to Skirmesh to find your player ID or callsign, then return here to connect it.</p>
        <a className="player-profile__link" href="https://play.skirmesh.net/" target="_blank" rel="noopener noreferrer">Open Skirmesh</a>
      </div>
    </div>
  );
}

export default function PlayerSkirmeshStats({ playerId, isOwner = false }) {
  const [record, setRecord] = useState(null);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (!playerIdPattern.test(playerId)) return undefined;
    const controller = new AbortController();
    async function load() {
      let result;
      try {
        result = await getStats(playerId, controller.signal);
      } catch {
        result = { status: 'error' };
      }
      if (!controller.signal.aborted) setRecord({ ...result, playerId, attempt });
    }
    load();
    return () => controller.abort();
  }, [playerId, attempt]);

  const status = record?.playerId === playerId && record.attempt === attempt ? record.status : 'loading';
  if (!playerIdPattern.test(playerId) || (status === 'hidden' && !isOwner)) return null;
  return (
    <section className="player-profile__panel player-profile__skirmesh" aria-labelledby="skirmesh-stats-title">
      <h2 id="skirmesh-stats-title">Skirmesh stats</h2>
      {status === 'loading' && <p role="status">Loading Skirmesh stats…</p>}
      {status === 'error' && <>
        <p role="status">Skirmesh stats are temporarily unavailable.</p>
        <button type="button" className="player-profile__link" onClick={() => setAttempt(n => n + 1)}>Retry Skirmesh stats</button>
      </>}
      {status === 'pending' && <p>Stats will appear here once a USAW Skirmesh game result is verified for this player.</p>}
      {status === 'ready' && <>
        <dl className="player-profile__stats">
          {record.rows.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{numberFormat.format(value)}</dd></div>)}
        </dl>
        <p className="player-profile__muted">Updated <time dateTime={record.updatedAt}>{updatedDate.format(new Date(record.updatedAt))}</time></p>
      </>}
      {isOwner && <SkirmeshAccountLink key={playerId} />}
      {(status === 'pending' || status === 'ready') && <a className="player-profile__link" href={fieldResults}>View USAW game results on Skirmesh</a>}
    </section>
  );
}
