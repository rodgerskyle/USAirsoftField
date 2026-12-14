import React, { useEffect, useState } from 'react';

const localTime = new Intl.DateTimeFormat('en-US', { dateStyle: 'medium', timeStyle: 'short' });

// Only read again when the server gives a time. The next response decides
// whether another check is necessary. A hidden tab never starts a retry.
export function useSkirmeshRetry(sync, paused, reload) {
  const [attempts, setAttempts] = useState(0);
  const seconds = sync?.retryAfterSeconds;
  const automatic = !paused && Number.isFinite(seconds) && seconds > 0 && seconds <= 600 && attempts < 8;

  useEffect(() => {
    if (!seconds) setAttempts(0);
    if (!automatic) return;
    let timer;
    const due = Date.now() + Math.ceil(seconds * 1000);
    function schedule() {
      clearTimeout(timer);
      if (document.hidden) return;
      timer = setTimeout(() => {
        if (document.hidden) return;
        setAttempts(n => n + 1);
        reload();
      }, Math.max(0, due - Date.now()));
    }
    schedule();
    document.addEventListener('visibilitychange', schedule);
    return () => {
      clearTimeout(timer);
      document.removeEventListener('visibilitychange', schedule);
    };
  }, [automatic, seconds, sync, reload]);

  return { automatic, retry: () => { setAttempts(0); reload(); } };
}

export function SkirmeshSync({ sync, automatic, busy, pending, label, className }) {
  const asOf = sync?.asOf;
  const synced = !pending && typeof asOf === 'string' && /^\d{4}-\d{2}-\d{2}T/.test(asOf) && Number.isFinite(Date.parse(asOf));
  const stale = sync?.stale === true;
  if (!synced && !pending && !stale) return null;
  return <p role="status" className={className}>
    {pending ? 'Skirmesh is busy. ' : stale && 'Showing saved ' + label + '. '}
    {synced && <>Last synced <time dateTime={asOf}>{localTime.format(new Date(asOf))}</time>. </>}
    {!busy && (automatic ? 'We’ll check again automatically.' : (pending || stale) && 'Try refreshing later.')}
  </p>;
}
