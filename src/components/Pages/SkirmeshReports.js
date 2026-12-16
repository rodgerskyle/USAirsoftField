import React, { useEffect, useRef } from 'react';
import { mountSkirmeshReports } from './skirmesh-history';
import './skirmesh-history.css';

// Only the USAW server contacts Skirmesh. Never forward a member token to
// a redirect, a public status request or an arbitrary API destination.
export default function SkirmeshReports({ auth, uid, callSign, day = false }) {
  const root = useRef(null);
  useEffect(() => {
    const user = auth?.currentUser;
    if (!user || user.uid !== uid || !root.current) return undefined;
    const current = () => auth.currentUser === user && user.uid === uid;
    async function load(path, signal, member) {
      if (signal.aborted || !current()) throw Error('Account changed');
      const headers = { Accept: 'application/json' };
      if (member) headers.Authorization = 'Bearer ' + await user.getIdToken();
      if (signal.aborted || !current()) throw Error('Account changed');
      const response = await fetch('https://app.usairsoftfield.com' + path, {
        method: 'GET', headers, signal, cache: 'no-store', redirect: 'error', credentials: 'omit',
      });
      if (!response.ok) throw Object.assign(Error('Request failed'), { status: response.status });
      return response.json();
    }
    const clear = mountSkirmeshReports(root.current, {
      callSign, current, profileLink: '/account?section=skirmesh',
      openReports: !day && new URLSearchParams(window.location.search).get('reports') === '1',
      read: (path, signal) => load(path, signal, true),
      readLive: day ? signal => load('/api/skirmesh/live', signal, false) : undefined,
    });
    return clear;
  }, [auth, uid, callSign, day]);
  return <div ref={root} />;
}
