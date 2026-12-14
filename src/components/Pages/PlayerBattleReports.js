import React, { useEffect, useRef, useState } from 'react';
import { createBattleReport } from './battle-report';
import './battle-report.css';
import './PlayerBattleReports.css';

const endpoint = 'https://app.usairsoftfield.com/api/round-result-receipts';
const receiptId = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;
const fieldTime = new Intl.DateTimeFormat('en-US', {
  dateStyle: 'medium', timeStyle: 'short', timeZone: 'America/Los_Angeles',
});

function validReceipt(item) {
  return typeof item?.id === 'string' && receiptId.test(item.id) &&
    (item.outcome === 'win' || item.outcome === 'loss') && typeof item.voided === 'boolean' &&
    Number.isSafeInteger(item.at) && item.at > 0 && Number.isFinite(new Date(item.at).getTime()) &&
    (item.mode == null || typeof item.mode === 'string') &&
    (item.side == null || item.side === 'camo' || item.side === 'solid');
}

function mergePage(previous, data, cursor) {
  const items = new Map(cursor ? previous.items.map(item => [item.id, item]) : []);
  data.receipts.forEach(item => items.set(item.id, { ...item, delayed: Boolean(data.syncDelayed) }));
  const visited = cursor ? new Set([...previous.visited, cursor]) : new Set();
  return {
    items: [...items.values()], visited,
    next: visited.has(data.nextCursor) ? null : data.nextCursor,
    delayed: Boolean(data.syncDelayed || (cursor && previous.delayed)),
  };
}

function RoundRow({ item, onSelect, buttonRef }) {
  const pending = item.delayed || item.flagStatus === 'open';
  return <li>
    <button type="button" className="pbr-round" ref={buttonRef} onClick={() => onSelect(item.id)}>
      <strong data-outcome={item.voided ? 'void' : pending ? 'pending' : item.outcome}>
        {item.voided ? 'Voided' : pending ? 'Pending' : item.outcome === 'win' ? 'Win' : 'Loss'}
      </strong>
      <span>
        <strong>{item.mode?.trim() || 'Field round'}</strong>
        <span className="pbr-meta">
          <time dateTime={new Date(item.at).toISOString()}>{fieldTime.format(item.at)} PT</time>
          {item.side && <b data-side={item.side}>{item.side === 'camo' ? 'Camo' : 'Solid'}</b>}
        </span>
      </span>
      <span aria-hidden="true">›</span>
    </button>
  </li>;
}

// Mount only while expanded. Neither receipts nor pagination tokens survive closing or signing out.
function ReportInbox({ auth, uid }) {
  const [page, setPage] = useState(null);
  const [query, setQuery] = useState({});
  const [status, setStatus] = useState('loading');
  const [selected, setSelected] = useState(null);
  const report = useRef(null);
  const back = useRef(null);
  const row = useRef(null);
  const lastSelected = useRef(null);
  const id = query?.id;
  const loading = status === 'loading';

  useEffect(() => {
    if (id) {
      lastSelected.current = id;
      back.current?.focus();
    } else if (lastSelected.current) {
      row.current?.focus();
      lastSelected.current = null;
    }
  }, [id]);

  useEffect(() => {
    if (!query) return;
    const controller = new AbortController();
    const { signal } = controller;
    const user = auth.currentUser;
    const current = () => !signal.aborted && auth.currentUser === user && user?.uid === uid;
    const { id, cursor } = query;
    const timeout = setTimeout(() => {
      if (current()) setStatus('error');
      controller.abort();
    }, 15000);

    async function load() {
      if (!current()) return;
      const token = await user.getIdToken();
      if (!current()) return;
      if (!token) throw new Error();
      const search = id ? '?id=' + id + '&report=1' : cursor ? '?cursor=' + encodeURIComponent(cursor) : '';
      const response = await fetch(endpoint + search, {
        headers: { Authorization: 'Bearer ' + token }, cache: 'no-store',
        credentials: 'omit', redirect: 'error', signal,
      });
      if (!current()) return;
      if (response.status === 401 || response.status === 403) {
        setPage(null);
        setStatus('auth');
        return;
      }
      if (!response.ok) throw new Error();
      const data = await response.json();
      if (!current()) return;
      if (!Array.isArray(data?.receipts) || !data.receipts.every(validReceipt)) throw new Error();
      if (id) {
        const [item] = data.receipts;
        if (data.receipts.length !== 1 || item.id !== id) throw new Error();
        const card = createBattleReport(item, data.battleReport, { syncDelayed: Boolean(data.syncDelayed) });
        report.current.replaceChildren(card);
        setSelected(item);
        // Staff may have voided this score since the list was opened.
        setPage(old => old && ({ ...old, items: old.items.map(entry => entry.id === id ? { ...item, delayed: Boolean(data.syncDelayed) } : entry) }));
      } else {
        if (data.nextCursor != null && (typeof data.nextCursor !== 'string' ||
            !/^[A-Za-z0-9_-]{1,500}$/.test(data.nextCursor))) throw new Error();
        setPage(old => mergePage(old, data, cursor));
      }
      setStatus('ready');
    }
    load().catch(() => { if (current()) setStatus('error'); }).finally(() => clearTimeout(timeout));
    return () => {
      clearTimeout(timeout);
      controller.abort();
    };
  }, [auth, uid, query]);

  function navigate(next) {
    report.current?.replaceChildren();
    setSelected(null);
    setStatus(next ? 'loading' : 'ready');
    setQuery(next);
  }

  const button = 'ph-button ph-button-secondary';
  return <div className="pbr-inbox">
    <div className="ph-actions">
      {id && <button type="button" ref={back} className={button} onClick={() => navigate(page ? null : {})}>
        ← All rounds
      </button>}
      <button type="button" className={button} disabled={loading}
        onClick={() => navigate(id ? { id } : {})}>{id ? 'Refresh report' : 'Refresh rounds'}</button>
    </div>
    {id ? <>
      <div ref={report} aria-live="polite" />
      {selected && !selected.voided && <a className="pbr-link"
        href={'https://app.usairsoftfield.com/#round-receipts/' + id}>
        {selected.flagStatus ? 'Check staff review' : 'Flag this result'} in Field Companion
      </a>}
    </> : page && <>
      {page.delayed && <p role="status">Sync is delayed. Recent changes may be missing.</p>}
      {page.items.length ? <ul className="pbr-rounds" aria-label="Recorded rounds">
        {page.items.map(item => <RoundRow key={item.id} item={item}
          buttonRef={lastSelected.current === item.id ? row : null} onSelect={id => navigate({ id })} />)}
      </ul> : <p role="status">{page.next ? 'No recent results. Try older rounds.'
        : 'No reports to show yet. Your results appear here when staff record a round.'}</p>}
      {page.next && <button type="button" className={button} disabled={loading}
        onClick={() => navigate({ cursor: page.next })}>Older rounds</button>}
    </>}
    {loading && <p role="status">{id ? 'Loading your report…' : 'Loading your rounds…'}</p>}
    {status === 'auth' && <p role="alert">Sign in with your USAW player account to see battle reports.</p>}
    {status === 'error' && <div className="ph-actions" role="alert">
      <span>{id ? 'Couldn’t load this report.' : 'Couldn’t load your rounds.'}</span>
      <button type="button" className={button} onClick={() => navigate({ ...query })}>Try again</button>
    </div>}
  </div>;
}

export default function PlayerBattleReports({ auth, uid }) {
  const [open, setOpen] = useState(false);
  if (!uid || uid !== auth.currentUser?.uid) return null;
  return <section className="pbr" id="battle-reports" aria-labelledby="pbr-title">
    <div className="pbr-header">
      <div>
        <h2 id="pbr-title">Battle reports</h2>
        <p>Review your results and team for each recorded round.</p>
      </div>
      <button type="button" className="ph-button ph-button-secondary" aria-expanded={open}
        aria-controls="pbr-content" onClick={() => setOpen(value => !value)}>
        {open ? 'Hide reports' : 'View reports'}
      </button>
    </div>
    <div id="pbr-content" hidden={!open}>{open && <ReportInbox key={uid} auth={auth} uid={uid} />}</div>
  </section>;
}
