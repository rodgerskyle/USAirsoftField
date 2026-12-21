import React, { useEffect, useRef } from 'react';
import { mountPlayerMissions } from './player-missions';
import './player-missions.css';

const endpoint = 'https://app.usairsoftfield.com/api/player-missions';

export default function PlayerMissions({ auth, uid, expanded = false }) {
  const root = useRef(null);
  const user = auth.currentUser;
  const eligible = !!uid && user?.uid === uid && typeof user.getIdToken === 'function';

  useEffect(() => {
    if (!eligible) return;
    let mounted = true;
    const isCurrent = () => mounted && auth.currentUser === user && user.uid === uid;

    async function read(signal, previous) {
      // A token refresh or a slow response can outlive the signed-in player.
      const ensureCurrent = () => {
        if (signal.aborted || !isCurrent()) throw new DOMException('Session changed', 'AbortError');
      };
      ensureCurrent();
      const token = await user.getIdToken();
      ensureCurrent();
      if (!token) throw new Error('Sign in to view missions.');
      const response = await fetch(previous ? endpoint + '?period=previous' : endpoint, {
        headers: { Authorization: 'Bearer ' + token },
        credentials: 'omit', cache: 'no-store', redirect: 'error', signal,
      });
      ensureCurrent();
      if (!response.ok) {
        const error = new Error('Missions unavailable.');
        error.status = response.status;
        throw error;
      }
      const data = await response.json();
      ensureCurrent();
      return data;
    }

    const dispose = mountPlayerMissions(root.current, {
      read, isCurrent, expanded, reportsUrl: '#battle-reports', assetOrigin: new URL(endpoint).origin,
      skirmeshUrl: '/account?section=skirmesh',
      skirmeshReportsUrl: '/account?section=skirmesh&reports=1',
    });
    return () => {
      mounted = false;
      dispose();
    };
  }, [auth, eligible, uid, user, expanded]);

  return eligible ? <div key={uid} ref={root} style={{ minWidth: 0 }} /> : null;
}
