import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Helmet } from 'react-helmet-async';
import { Link } from 'react-router-dom';
import { SkirmeshSync, useSkirmeshRetry } from './SkirmeshSync';
import { boardRefreshLimit, scheduleBoardRefresh } from './skirmesh-board-refresh';
import PlayerHubAccount from './PlayerHubAccount';
import { SkirmeshGameDay } from './PlayerSkirmeshStats';
import PlayerHubInstall from './PlayerHubInstall';
import LiveSkirmesh from './LiveSkirmesh';
import './PlayerHub.css';

const STORAGE_KEY = 'usaw-player-hub-v1';
const MAX_LOADOUTS = 24;
const MAX_ITEMS = 80;
const EMPTY_PLANNER = { loadouts: [], activeId: '' };
const STARTER_ITEMS = ['Eye and face protection', 'Barrel cover', 'Magazines and BBs', 'Battery or gas', 'Water'];

const FIELD_LINKS = [
  { to: '/schedule', icon: 'calendar', title: 'Field schedule', copy: 'See upcoming events and open play.' },
  { to: '/live-polls', icon: 'flag', title: 'Live polls', copy: 'Vote for the next game or nominate your round MVP.' },
  { to: '/map', icon: 'map', title: 'Field map', copy: 'Get your bearings before the briefing.' },
  { to: '/information/rules', icon: 'shield', title: 'Field rules', copy: 'Know the safety rules and equipment requirements.' },
  { to: '/information/gametypes', icon: 'flag', title: 'Game modes', copy: 'Learn the objectives for each game.' },
  { to: '/leaderboard', icon: 'trophy', title: 'Leaderboard', copy: 'Look up official player standings.' },
  { to: '/team-leaderboard', icon: 'trophy', title: 'Team leaderboard', copy: 'See casual and competitive team standings.' },
  { to: '/knife-kill-leaderboard', icon: 'patch', title: 'Knife kill leaderboard', copy: 'See referee-recorded totals and member patch milestones.' },
  { to: '/player-comparison', icon: 'trophy', title: 'Compare players', copy: 'Compare points, results, patches, and Prestige.' },
  { to: '/group-check-in', icon: 'team', title: 'Group check-in', copy: 'Prepare your family or friends for arrival together.' },
  { to: '/teams', icon: 'team', title: 'Teams', copy: 'Explore the USAW team directory.' },
  { to: '/virtual-patches', icon: 'patch', title: 'Virtual Patches', copy: 'Explore earnable patches and their all-time standings.' },
  { to: '/suggestions', icon: 'flag', title: 'Suggestion box', copy: 'Share an anonymous idea with the field crew.' },
];

const ICONS = {
  arrow: 'M4 12h15m-6-6 6 6-6 6',
  calendar: 'M8 3v4m8-4v4M4 10h16M5 5h14a1 1 0 0 1 1 1v13a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1Z',
  map: 'm3 6 6-3 6 3 6-3v15l-6 3-6-3-6 3Zm6-3v15m6-12v15',
  shield: 'm12 3 8 4v5c0 5-8 9-8 9s-8-4-8-9V7Zm-3 9 2 2 4-4',
  flag: 'M5 22V4m0 0c4-4 10 4 15 0v11c-5 4-11-4-15 0',
  trophy: 'M8 3h8v6a4 4 0 0 1-8 0Zm0 2H4v2a4 4 0 0 0 4 4m8-6h4v2a4 4 0 0 1-4 4m-4 2v7m-4 0h8',
  patch: 'm8 3-5 5v8l5 5h8l5-5V8l-5-5Zm1 9 2 2 4-4',
  team: 'M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2m20 0v-2a4 4 0 0 0-3-4M9 4a4 4 0 1 0 0 8 4 4 0 0 0 0-8m8 0a4 4 0 0 1 0 8',
  pack: 'M9 6V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2M5 9a3 3 0 0 1 3-3h8a3 3 0 0 1 3 3v11H5Zm0 5h14m-9 0v3m4-3v3',
  remove: 'M6 6l12 12M6 18 18 6',
};

function Icon({ name, size = 22 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor"
      strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={ICONS[name]} />
    </svg>
  );
}

const skirmeshResults = 'https://play.skirmesh.net/public/past-games';
const usawFieldId = '530';

function isUsawGame(url) {
  if (typeof url !== 'string' || url.length > 512 || !url.startsWith(skirmeshResults + '?')) return false;
  const query = url.slice(skirmeshResults.length + 1);
  if (/[^A-Za-z0-9=&]/.test(query)) return false;
  const params = new URLSearchParams(query);
  const gameId = /^[1-9][0-9]{0,14}$/;
  return Array.from(params).length === 3 && params.get('field') === usawFieldId
    && gameId.test(params.get('gameMode') || '') && gameId.test(params.get('gameID') || '');
}

function SkirmeshLinks() {
  const [gameUrl, setGameUrl] = useState('');
  useEffect(() => {
    const controller = new AbortController();
    async function loadGame() {
      try {
        const response = await fetch('https://app.usairsoftfield.com/api/skirmesh/scoreboard', {
          signal: controller.signal, credentials: 'omit', cache: 'no-store', redirect: 'error',
        });
        if (!response.ok) return;
        const data = await response.json();
        if (!controller.signal.aborted && isUsawGame(data?.url)) setGameUrl(data.url);
      } catch {
        // The field archive stays available if the optional featured game cannot load.
      }
    }
    loadGame();
    return () => controller.abort();
  }, []);
  return (
    <div className="ph-link-card ph-skirmesh-card" role="group" aria-label="Skirmesh">
      <span className="ph-icon"><Icon name="flag" /></span>
      <div className="ph-link-copy">
        <strong><a href={skirmeshResults + '?field=' + usawFieldId}>USAW Skirmesh results</a></strong>
        <div className="ph-skirmesh-actions">
          {gameUrl && <a href={gameUrl}>Featured USAW game</a>}
          <a href="https://play.skirmesh.net/">Skirmesh player sign-in</a>
        </div>
      </div>
    </div>
  );
}

const skirmeshPeriods = {
  daily: ['Daily', 'Scores count from midnight UTC today, or yesterday if it’s before 18:00 UTC.'],
  weekly: ['Weekly', 'Scores count from midnight UTC seven days ago.'],
  monthly: ['Monthly', 'Scores count from midnight UTC on the first of this month.'],
};
const scoreNumber = new Intl.NumberFormat('en-US', { maximumSignificantDigits: 17 });

function validStanding(row) {
  return typeof row?.callSign === 'string' && row.callSign.trim() &&
    (row.clanTag === null || typeof row.clanTag === 'string') &&
    Number.isSafeInteger(row.rank) && row.rank > 0 &&
    Number.isSafeInteger(row.gamesPlayed) && row.gamesPlayed >= 0 &&
    Number.isFinite(row.points) && Math.abs(row.points) <= Number.MAX_SAFE_INTEGER;
}

function SkirmeshStandings({ period }) {
  const [result, setResult] = useState(null);
  const [attempt, setAttempt] = useState(0);
  const [expanded, setExpanded] = useState(false);
  const [busy, setBusy] = useState(true);
  const refreshes = useRef(0);
  const reload = useCallback(() => {
    setBusy(true);
    setAttempt(n => n + 1);
  }, []);
  const { automatic, retry } = useSkirmeshRetry(
    result?.pending || result?.sync?.stale ? result.sync : null, busy, reload,
  );
  useEffect(() => {
    const controller = new AbortController();
    async function load() {
      const query = new URLSearchParams({ period, limit: '25' });
      try {
        const response = await fetch('https://app.usairsoftfield.com/api/skirmesh/leaderboard?' + query, {
          credentials: 'omit', cache: 'no-store', redirect: 'error', signal: controller.signal,
          headers: { Accept: 'application/json' },
        });
        const data = await response.json();
        if (controller.signal.aborted) return;
        if (response.status === 503 && data?.code === 'unconfigured') {
          setResult({ message: 'USAW’s Skirmesh leaderboard is not connected yet.' });
        } else if (response.ok && data?.period === period && Array.isArray(data.players) &&
          data.players.length <= 25 && data.players.every(validStanding)) {
          // This request's signal also cancels its timer when the period changes or the board closes.
          const scheduled = refreshes.current < boardRefreshLimit && scheduleBoardRefresh(controller.signal, data.sync, () => {
            refreshes.current += 1;
            reload();
          });
          setResult({ players: data.players, partial: data.partial === true, sync: data.sync, scheduled: !!scheduled });
        } else if ([429, 503].includes(response.status) && data?.sync?.retryAfterSeconds) {
          setResult({ pending: true, sync: data.sync });
        } else {
          throw new Error('Standings unavailable');
        }
      } catch {
        if (!controller.signal.aborted) setResult({ message: 'Standings are temporarily unavailable. Please try again later.' });
      } finally {
        if (!controller.signal.aborted) setBusy(false);
      }
    }
    load();
    return () => controller.abort();
  }, [period, attempt, reload]);

  if (!result) return <p className="ph-empty" role="status">Loading standings…</p>;
  const summary = <>
    <SkirmeshSync sync={result.sync} automatic={automatic} busy={busy} pending={result.pending}
      label="standings" className="ph-description" />
    {result.scheduled && !busy && <p className="ph-description">This board checks for updates about every five minutes while the tab is visible.</p>}
    {busy && <p role="status" className="ph-description">Updating standings…</p>}
    {result.message && <p role="status">{result.message}</p>}
    {result.partial && <p className="ph-description" role="status">Some entries are unavailable. Ranks are shown as reported by Skirmesh.</p>}
    {result.players && !result.sync?.stale && refreshes.current >= boardRefreshLimit &&
      <button className="ph-text-button" type="button" disabled={busy} onClick={retry}>Refresh standings</button>}
    {!automatic && (result.message || result.pending || result.sync?.stale) &&
      <button className="ph-text-button" type="button" disabled={busy} onClick={retry}>Retry standings</button>}
  </>;
  if (!result.players || (result.partial && !result.players.length)) return <div className="ph-empty">
    {summary}
    <p><a className="ph-text-button" href="https://play.skirmesh.net/public/leader-board">View standings on Skirmesh</a></p>
  </div>;
  if (!result.players.length) return <>
    {summary}
    <p className="ph-empty" role="status">No scores recorded for this period yet.</p>
  </>;

  // Gaps can leave no one in the top five. Show every available row on a partial board.
  const top = result.players.filter(row => row.rank <= 5);
  const canExpand = !result.partial && top.length > 0 && top.length < result.players.length;
  const rows = canExpand && !expanded ? top : result.players;
  return <>
    {summary}
    <table className="ph-standings" aria-label={skirmeshPeriods[period][0] + ' Skirmesh standings'}>
      <thead>
        <tr><th scope="col">Rank</th><th scope="col">Callsign</th><th scope="col">Games</th><th scope="col">Points</th></tr>
      </thead>
      <tbody>
        {rows.map(row => <tr key={row.callSign}>
          <td>{row.rank}</td>
          <th scope="row">{row.callSign}{row.clanTag && <span> [{row.clanTag}]</span>}</th>
          <td>{scoreNumber.format(row.gamesPlayed)}</td>
          <td>{scoreNumber.format(row.points)}</td>
        </tr>)}
      </tbody>
    </table>
    {canExpand && <button className="ph-text-button" type="button"
      aria-expanded={expanded} onClick={() => setExpanded(open => !open)}>
      {expanded ? 'Show top five' : 'Show all ' + result.players.length + ' players'}
    </button>}
  </>;
}

function SkirmeshLeaderboard() {
  const [open, setOpen] = useState(false);
  const [period, setPeriod] = useState('weekly');
  return (
    <section className="ph-card" aria-labelledby="ph-skirmesh-heading">
      <header className="ph-card-header ph-standing-header">
        <span className="ph-icon"><Icon name="trophy" /></span>
        <div>
          <p className="ph-kicker">USAW home field</p>
          <h2 id="ph-skirmesh-heading">Skirmesh leaderboard</h2>
        </div>
        <button className="ph-button ph-button-secondary" type="button" aria-expanded={open}
          aria-controls="ph-skirmesh-board" onClick={() => setOpen(shown => !shown)}>
          {open ? 'Hide standings' : 'Show standings'}
        </button>
      </header>
      <SkirmeshGameDay />
      <div id="ph-skirmesh-board" hidden={!open}>
        <p className="ph-description">Choose USAirsoft (US Airsoft World) as your home field in Skirmesh to join these standings.</p>
        <div className="ph-actions" role="group" aria-label="Skirmesh scoring period">
          {Object.entries(skirmeshPeriods).map(([key, [label]]) =>
            <button key={key} type="button" className={'ph-button ph-button-' + (period === key ? 'primary' : 'secondary')}
              aria-pressed={period === key} onClick={() => setPeriod(key)}>{label}</button>)}
        </div>
        <p className="ph-description">Skirmesh posts scores after games end. {skirmeshPeriods[period][1]}</p>
        {open && <SkirmeshStandings key={period} period={period} />}
      </div>
    </section>
  );
}

function makeId() {
  return window.crypto?.randomUUID?.() || `${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

function cleanText(value, maxLength) {
  return typeof value === 'string' ? value.trim().slice(0, maxLength) : '';
}

function readSavedData() {
  const stored = window.localStorage.getItem(STORAGE_KEY);
  try {
    const data = JSON.parse(stored);
    return data?.version === 1 ? data : {};
  } catch {
    return {};
  }
}

function readPlanner() {
  const data = readSavedData();
  const loadouts = (Array.isArray(data.loadouts) ? data.loadouts : [])
    .slice(0, MAX_LOADOUTS)
    .filter(loadout => loadout && cleanText(loadout.id, 80) && cleanText(loadout.name, 50))
    .map(loadout => ({
      id: cleanText(loadout.id, 80),
      name: cleanText(loadout.name, 50),
      items: (Array.isArray(loadout.items) ? loadout.items : [])
        .slice(0, MAX_ITEMS)
        .filter(item => item && cleanText(item.id, 80) && cleanText(item.name, 80))
        .map(item => ({ id: cleanText(item.id, 80), name: cleanText(item.name, 80), packed: item.packed === true })),
    }));

  const activeId = loadouts.some(loadout => loadout.id === data.activeId) ? data.activeId : loadouts[0]?.id || '';
  return { loadouts, activeId };
}

function initialPlanner() {
  try {
    return readPlanner();
  } catch {
    return EMPTY_PLANNER;
  }
}

function Loadouts({ planner, updatePlanner, storageError }) {
  const [newName, setNewName] = useState('');
  const [itemName, setItemName] = useState('');
  const [message, setMessage] = useState('');
  const { loadouts, activeId } = planner;
  const active = loadouts.find(loadout => loadout.id === activeId);
  const packed = active?.items.filter(item => item.packed).length || 0;
  const total = active?.items.length || 0;

  function updateActive(change) {
    updatePlanner({
      ...planner,
      loadouts: loadouts.map(loadout => loadout.id === activeId ? change(loadout) : loadout),
    });
  }

  function createLoadout(name, withStarterItems = false) {
    if (!name) {
      setMessage('Enter a name for your loadout.');
      return;
    }
    if (loadouts.some(loadout => loadout.name.toLowerCase() === name.toLowerCase())) {
      setMessage('You already have a loadout with that name.');
      return;
    }
    if (loadouts.length >= MAX_LOADOUTS) {
      setMessage(`You can save up to ${MAX_LOADOUTS} loadouts. Remove one before adding another.`);
      return;
    }
    const id = makeId();
    const items = withStarterItems ? STARTER_ITEMS.map(item => ({ id: makeId(), name: item, packed: false })) : [];
    updatePlanner({ ...planner, activeId: id, loadouts: [...loadouts, { id, name, items }] });
    setNewName('');
    setItemName('');
    setMessage(`${name} is ready to pack.`);
  }

  function addItem(event) {
    event.preventDefault();
    const name = cleanText(itemName, 80);
    if (!name) {
      setMessage('Enter a gear item to add.');
      return;
    }
    if (total >= MAX_ITEMS) {
      setMessage(`Each loadout can hold up to ${MAX_ITEMS} items.`);
      return;
    }
    if (active.items.some(item => item.name.toLowerCase() === name.toLowerCase())) {
      setMessage('That item is already on this list.');
      return;
    }
    updateActive(loadout => ({ ...loadout, items: [...loadout.items, { id: makeId(), name, packed: false }] }));
    setItemName('');
    setMessage(`Added ${name}.`);
  }

  function removeLoadout() {
    if (!window.confirm(`Delete "${active.name}" and its packing list from this browser?`)) return;
    const remaining = loadouts.filter(loadout => loadout.id !== activeId);
    updatePlanner({ ...planner, activeId: remaining[0]?.id || '', loadouts: remaining });
    setItemName('');
    setMessage('Loadout removed.');
  }

  function addStarterItems() {
    if (!active) {
      createLoadout('Weekend kit', true);
      return;
    }
    const existing = new Set(active.items.map(item => item.name.toLowerCase()));
    const additions = STARTER_ITEMS.filter(name => !existing.has(name.toLowerCase()));
    if (!additions.length) {
      setMessage('The starter items are already on this list.');
      return;
    }
    if (total + additions.length > MAX_ITEMS) {
      setMessage('Remove some items to make room for the starter checklist.');
      return;
    }
    updateActive(loadout => ({
      ...loadout,
      items: [...loadout.items, ...additions.map(name => ({ id: makeId(), name, packed: false }))],
    }));
    setMessage('Starter items added.');
  }

  return (
    <section id="player-loadouts" tabIndex={-1} className="ph-card" aria-labelledby="player-loadouts-heading">
      <header className="ph-card-header">
        <span className="ph-icon"><Icon name="pack" /></span>
        <div>
          <p className="ph-kicker">Game-day prep</p>
          <h2 id="player-loadouts-heading">Loadouts &amp; packing</h2>
        </div>
      </header>
      <p className="ph-description">Build a checklist for each kit, then check off your gear as you pack. Loadouts are saved in this browser.</p>
      {storageError && <p className="ph-storage-error" role="alert">This browser couldn’t save your changes. Keep this tab open to continue using your packing lists.</p>}
      <form className="ph-inline-form" onSubmit={event => {
        event.preventDefault();
        createLoadout(cleanText(newName, 50));
      }}>
        <label>
          New loadout name
          <input required maxLength={50} value={newName} placeholder="e.g. Weekend kit"
            onChange={event => setNewName(event.target.value)} />
        </label>
        <button className="ph-button ph-button-primary" type="submit">Create loadout</button>
      </form>
      {active ? (
        <div className="ph-checklist">
          <label>
            Current loadout
            <select value={activeId} onChange={event => {
              updatePlanner({ ...planner, activeId: event.target.value });
              setItemName('');
              setMessage('');
            }}>
              {loadouts.map(loadout => <option key={loadout.id} value={loadout.id}>{loadout.name}</option>)}
            </select>
          </label>
          <div className="ph-progress-label">
            <strong>Packing progress</strong>
            <span>{packed} of {total} packed</span>
          </div>
          <progress value={packed} max={Math.max(total, 1)} aria-label={`${active.name} packing progress`} />
          {total > 0 ? (
            <ul className="ph-items">
              {active.items.map(item => (
                <li key={item.id}>
                  <label className={item.packed ? 'ph-packed' : undefined}>
                    <input type="checkbox" checked={item.packed} onChange={event => {
                      const isPacked = event.target.checked;
                      updateActive(loadout => ({
                        ...loadout,
                        items: loadout.items.map(entry => entry.id === item.id ? { ...entry, packed: isPacked } : entry),
                      }));
                    }} />
                    <span>{item.name}</span>
                  </label>
                  <button className="ph-icon-button" type="button" aria-label={`Remove ${item.name}`} onClick={() => {
                    updateActive(loadout => ({ ...loadout, items: loadout.items.filter(entry => entry.id !== item.id) }));
                    setMessage(`Removed ${item.name}.`);
                  }}>
                    <Icon name="remove" size={18} />
                  </button>
                </li>
              ))}
            </ul>
          ) : <p className="ph-empty">No gear yet. Add your own items or start with the essentials.</p>}
          <form className="ph-inline-form" onSubmit={addItem}>
            <label>
              Gear item
              <input required maxLength={80} value={itemName} placeholder="e.g. Spare battery"
                onChange={event => setItemName(event.target.value)} />
            </label>
            <button className="ph-button ph-button-secondary" type="submit">Add gear</button>
          </form>
          <div className="ph-actions ph-checklist-actions">
            {total === 0 && <button className="ph-text-button" type="button" onClick={addStarterItems}>Add starter items</button>}
            <button className="ph-text-button" type="button" disabled={!packed} onClick={() => {
              updateActive(loadout => ({ ...loadout, items: loadout.items.map(item => ({ ...item, packed: false })) }));
              setMessage('Packing boxes reset.');
            }}>Reset packed items</button>
            <button className="ph-text-button ph-remove" type="button" onClick={removeLoadout}>Delete loadout</button>
          </div>
        </div>
      ) : (
        <div className="ph-empty">
          <p>Start from scratch or use a checklist with five common essentials.</p>
          <button className="ph-text-button" type="button" onClick={addStarterItems}>Use starter checklist <Icon name="arrow" size={16} /></button>
        </div>
      )}
      <p className="ph-feedback" role="status">{message}</p>
    </section>
  );
}

function focusTool(id) {
  const tool = document.getElementById(id);
  if (!tool) return;
  tool.focus({ preventScroll: true });
  tool.scrollIntoView();
}

export default function PlayerHub() {
  const [planner, setPlanner] = useState(initialPlanner);
  const [storageError, setStorageError] = useState(false);

  useEffect(() => {
    function syncStorage(event) {
      if (event.key === STORAGE_KEY || event.key === null) setPlanner(initialPlanner());
    }
    window.addEventListener('storage', syncStorage);
    return () => window.removeEventListener('storage', syncStorage);
  }, []);

  function updatePlanner(next) {
    setPlanner(next);
    try {
      // Preserve other fields saved by earlier versions of the hub.
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify({ ...readSavedData(), ...next, version: 1 }));
      setStorageError(false);
    } catch {
      setStorageError(true);
    }
  }

  return (
    <main className="player-hub">
      <Helmet>
        <title>Player Hub | US Airsoft World</title>
        <meta name="description" content="Plan your USAW game day, find official field information, and build a packing checklist." />
      </Helmet>
      <header className="ph-hero">
        <div className="ph-wrap ph-hero-layout"><div className="ph-hero-inner">
          <p className="ph-kicker">US Airsoft World <span>·</span> Anderson, CA</p>
          <h1>Player Hub</h1>
          <p className="ph-hero-copy">Your player account, your squad, and your next game day.</p>
          <div className="ph-actions">
            <button className="ph-button ph-button-primary" type="button" onClick={() => focusTool('my-game-day')}>My Game Day <Icon name="arrow" size={18} /></button>
            <button className="ph-button ph-button-secondary" type="button" onClick={() => focusTool('usaw-live-game')}>Live Skirmesh map</button>
            <Link className="ph-button ph-button-secondary" to="/missions">My missions</Link>
            <button className="ph-button ph-button-secondary" type="button" onClick={() => focusTool('player-loadouts')}>Pack your kit <Icon name="arrow" size={18} /></button>
          </div>
        </div><PlayerHubInstall /></div>
      </header>
      <div className="ph-wrap ph-content" id="my-game-day" tabIndex={-1}>
        <LiveSkirmesh />
        <PlayerHubAccount />
        <SkirmeshLeaderboard />
        <section aria-labelledby="player-field-links">
          <div className="ph-section-header">
            <p className="ph-kicker">At the field</p>
            <h2 id="player-field-links">Game-day essentials</h2>
          </div>
          <div className="ph-links">
            <SkirmeshLinks />
            {FIELD_LINKS.map(link => (
              <Link className="ph-link-card" to={link.to} key={link.to}>
                <span className="ph-icon"><Icon name={link.icon} /></span>
                <span className="ph-link-copy"><strong>{link.title}</strong><span>{link.copy}</span></span>
                <Icon name="arrow" size={17} />
              </Link>
            ))}
          </div>
        </section>
        <Loadouts planner={planner} updatePlanner={updatePlanner} storageError={storageError} />
      </div>
    </main>
  );
}
