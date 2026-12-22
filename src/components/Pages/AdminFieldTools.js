import React, { useCallback, useContext, useEffect, useRef, useState } from 'react';
import { Link, Navigate, useLocation, useNavigate, useParams } from 'react-router-dom';
import { Helmet } from 'react-helmet-async';

import { withFirebase } from '../Firebase';
import { AuthUserContext, withAuthorization } from '../session';
import { ADMIN } from '../constants/roles';
import { fieldStaffPaths, requestStaffFieldTool } from '../constants/fieldStaffApi';
import { canUseOperations, operationLinks } from '../constants/deskTools';
import { mountOperationSeries } from './operation-series';
import './operation-series.css';
import AdminFieldCheckIn from './AdminFieldCheckIn';
import AdminFieldGroups from './AdminFieldGroups';
import AdminFieldRounds from './AdminFieldRounds';
import HivefallMvpAward from './HivefallMvpAward';
import { mountRoundLineup } from './round-lineup-desk';
import { mountSkirmeshGames } from './skirmesh-games-desk';
import AdminFieldMembership from './AdminFieldMembership';
import AdminFieldReports from './AdminFieldReports';
import AdminFieldFeedback from './AdminFieldFeedback';
import AdminFieldMissionTools from './AdminFieldMissionTools';
import AdminAccountUnlock from './AdminAccountUnlock';
import '../constants/admin.css';
import './AdminDashboard.css';
import './AdminFieldTools.css';

function EventSkirmeshReports({ request }) {
  const root = useRef(null);
  useEffect(() => {
    const desk = mountSkirmeshGames(root.current, (body, signal) =>
      request('/api/skirmesh/games', { method: 'POST', body, signal }));
    desk.update(true, false);
    return () => desk.destroy();
  }, [request]);
  return <section ref={root} className="field-rounds field-rounds-panel round-run-desk mt-3" aria-label="Event Skirmesh reports">
    <footer>In Finished games, match the time, mode and players to this event before confirming mission credit.</footer>
  </section>;
}

function OperationSeries({ request }) {
  const root = useRef(null);
  const desk = useRef(null);
  const navigate = useNavigate();
  const { search } = useLocation();
  const query = new URLSearchParams(search).get('view');
  const view = ['rounds', 'history', 'hivefall'].includes(query) ? query : 'events';
  useEffect(() => {
    // Keep the selected event and its clock mounted when a desk tab updates the URL.
    if (desk.current?.view === view && desk.current.request === request) return;
    desk.current?.destroy();
    const active = { view, request };
    desk.current = active;
    active.destroy = mountOperationSeries(root.current, {
      view,
      onViewChange(next) {
        if (desk.current !== active || active.view === next) return;
        active.view = next;
        navigate(fieldStaffPaths.operations + (next === 'events' ? '' : '?view=' + next), { replace: true });
      },
      request: (body, signal) => request('/api/operation-series', {
        method: body ? 'POST' : 'GET', body: body || undefined, signal,
      }),
      links: operationLinks,
    });
  }, [navigate, request, view]);
  useEffect(() => () => {
    desk.current?.destroy();
    desk.current = null;
  }, []);
  return <>
    <div ref={root} />
    {view === 'rounds' && <EventSkirmeshReports request={request} />}
    {view === 'hivefall' && <section className="field-rounds field-rounds-panel mt-3" aria-label="Hivefall awards">
      <HivefallMvpAward request={request} />
    </section>}
  </>;
}

function TeamRoundResults({ request }) {
  const root = useRef(null);
  useEffect(() => {
    const desk = mountRoundLineup(root.current, {
      request: (body, signal) => request('/api/round-roster', { method: 'POST', body, signal }),
      scoresUrl: '/admin/scores',
    });
    desk.update(true, false);
    desk.open();
    return () => desk.destroy();
  }, [request]);
  return <div className="field-rounds field-rounds--staff" ref={root} />;
}

function LiveFieldMonitor() {
  return (
    <section className="field-tool__panel" aria-labelledby="staff-live-monitor">
      <h2 id="staff-live-monitor">Private staff display</h2>
      <p>See members who share their location this round. The roster sets their colors.
        Solid is blue and Camo is yellow.</p>
      <a className="btn btn-primary" href="https://app.usairsoftfield.com/#staff/live-map"
        target="_blank" rel="noopener noreferrer">Open private monitor in new tab</a>
      <p className="mt-3">Unlock staff tools in Field Companion if prompted. On first use,
        calibrate the map at the field. Then choose <strong>Start monitor here</strong>.</p>
      <p>Move the tab to a staff-only screen and select <strong>Full screen</strong>.
        Keep it open while using Round Controls here. Close the monitor tab when you finish.
        Player locations stay off Barracks TV.</p>
      <a href="https://app.usairsoftfield.com/#live-map-demo" target="_blank" rel="noopener noreferrer">
        Preview with simulated players in a new tab
      </a>
    </section>
  );
}

const fieldTools = [
  { id: 'check-in', title: 'Player Check-In', path: fieldStaffPaths.checkIn, Panel: AdminFieldCheckIn },
  { id: 'groups', title: 'Manage Groups', path: fieldStaffPaths.groups, Panel: AdminFieldGroups },
  { id: 'rounds', title: 'Round Controls', path: fieldStaffPaths.rounds, Panel: AdminFieldRounds },
  { id: 'operations', title: 'USAW Operation Series', path: fieldStaffPaths.operations, Panel: OperationSeries },
  { id: 'live-map', title: 'Live Field Monitor', path: fieldStaffPaths.liveMap, Panel: LiveFieldMonitor },
  { id: 'team-results', title: 'Team round results', path: fieldStaffPaths.teamResults, Panel: TeamRoundResults },
  { id: 'mission-tools', title: 'Rotation & Briefings', path: fieldStaffPaths.missionTools, Panel: AdminFieldMissionTools },
  { id: 'membership', title: 'Verify Membership', path: fieldStaffPaths.membership, Panel: AdminFieldMembership },
  { id: 'reports', title: 'Team Reports', path: fieldStaffPaths.reports, Panel: AdminFieldReports },
  { id: 'feedback', title: 'Player Feedback', path: fieldStaffPaths.feedback, Panel: AdminFieldFeedback },
];
const staffSessionPath = '/api/staff-session';
const refreshPeriod = 60_000;

function sessionState(data) {
  if (data.available === false || data.accountStatus === 'unavailable') return { kind: 'unavailable' };
  if (data.accountStatus && data.accountStatus !== 'staff') return { kind: 'denied' };
  const expiresAt = Date.parse(data.expiresAt ?? '');
  if (data.isStaff === true && expiresAt > Date.now()) return { kind: 'unlocked', expiresAt };
  return { kind: 'locked' };
}

function StaffUnlockForm({ busy, onSubmit }) {
  return (
    <form className="field-tools__unlock-form" onSubmit={onSubmit}>
      <div>
        <label className="form-label" htmlFor="field-staff-email">Staff unlock email</label>
        <input className="form-control" id="field-staff-email" name="email" type="email"
          autoComplete="username" autoCapitalize="none" spellCheck={false} maxLength={254} required />
      </div>
      <div>
        <label className="form-label" htmlFor="field-staff-password">Staff unlock password</label>
        <input className="form-control" id="field-staff-password" name="password" type="password"
          autoComplete="current-password" maxLength={512} required />
      </div>
      <button type="submit" className="btn btn-primary" disabled={busy}>
        {busy ? 'Unlocking…' : 'Unlock field tools'}
      </button>
    </form>
  );
}

function StaffToolsWorkspace({ firebase, uid, tool }) {
  const [access, setAccess] = useState({ kind: 'checking' });
  const [pending, setPending] = useState('');
  const [notice, setNotice] = useState('');
  const sessionRequest = useRef(null);
  const mounted = useRef(false);

  const updateSession = useCallback(async (method, body, quiet = false) => {
    if (sessionRequest.current) {
      if (quiet || !sessionRequest.current.quiet) return;
      sessionRequest.current.controller.abort();
    }
    const controller = new AbortController();
    sessionRequest.current = { controller, quiet };
    const { signal } = controller;
    if (!quiet) {
      setPending(method);
      setNotice('');
    }
    if (method === 'DELETE') setAccess({ kind: 'locking' });

    try {
      const data = await requestStaffFieldTool(firebase, uid, staffSessionPath, { method, body, signal });
      if (signal.aborted) return;
      const next = method === 'DELETE' ? { kind: 'locked' } : sessionState(data);
      // A temporary verification outage does not invalidate a confirmed session's local expiry.
      if (quiet && next.kind === 'unavailable') return;
      setAccess(next);
      if (next.kind === 'unlocked' && method === 'GET') setNotice('');
      if (method === 'POST' && next.kind === 'locked') {
        setNotice('Field staff access could not be confirmed. Check access and try again.');
      }
    } catch (error) {
      if (signal.aborted) return;
      if (method === 'DELETE') setAccess({ kind: 'lock-error' });
      if (method === 'GET' && (!quiet || error.status === 401 || error.status === 403)) {
        setAccess({ kind: error.status === 401 || error.status === 403 ? 'denied' : 'unavailable' });
      }
      if (!quiet) setNotice(error.status ? error.message : 'Could not reach the field service. Check your connection and retry.');
    } finally {
      if (sessionRequest.current?.controller === controller) {
        sessionRequest.current = null;
        if (!quiet) setPending('');
      }
    }
  }, [firebase, uid]);

  useEffect(() => {
    mounted.current = true;
    void updateSession('GET');
    return () => {
      mounted.current = false;
      sessionRequest.current?.controller.abort();
      sessionRequest.current = null;
    };
  }, [updateSession]);

  useEffect(() => {
    if (access.kind !== 'unlocked') return undefined;
    const expires = window.setTimeout(() => {
      setAccess({ kind: 'locked' });
      setNotice('Your field staff session expired. Unlock field tools again.');
    }, Math.max(0, access.expiresAt - Date.now()));
    const review = () => {
      if (!document.hidden) void updateSession('GET', undefined, true);
    };
    const interval = window.setInterval(review, refreshPeriod);
    document.addEventListener('visibilitychange', review);
    return () => {
      window.clearTimeout(expires);
      window.clearInterval(interval);
      document.removeEventListener('visibilitychange', review);
    };
  }, [access.kind, access.expiresAt, updateSession]);

  const request = useCallback(async (path, options) => {
    try {
      return await requestStaffFieldTool(firebase, uid, path, options);
    } catch (error) {
      if (mounted.current && !options?.signal?.aborted && (error.status === 401 || error.status === 403)) {
        if (sessionRequest.current?.quiet) sessionRequest.current.controller.abort();
        const accountDenied = error.code === 'staff_role_required' || error.code === 'staff_account_required';
        setAccess(current => current.kind === 'unlocked' ? { kind: accountDenied ? 'denied' : 'locked' } : current);
        setNotice(accountDenied ? error.message : 'USAW staff access must be verified again. Check access to continue.');
      }
      throw error;
    }
  }, [firebase, uid]);

  function submitUnlock(event) {
    event.preventDefault();
    const { email, password } = event.currentTarget.elements;
    const body = { email: email.value.trim(), password: password.value };
    password.value = '';
    void updateSession('POST', body);
  }

  const { Panel, title } = tool;
  const unlocked = access.kind === 'unlocked';
  const canReview = ['locked', 'unavailable', 'denied'].includes(access.kind);
  return (
    <div className="admin-container staff-dashboard field-tools">
      <Helmet><title>{title} | US Airsoft Field</title></Helmet>
      <main className="admin-content staff-dashboard__content">
        <header className="staff-dashboard__hero field-tools__hero">
          <div>
            <Link to="/admin" className="field-tools__return">Staff Operations</Link>
            <h1>{title}</h1>
          </div>
          {unlocked && (
            <button type="button" className="btn btn-outline-secondary" onClick={() => void updateSession('DELETE')}>
              Lock field tools
            </button>
          )}
        </header>

        {notice && <p className="field-tools__notice" role="alert">{notice}</p>}
        {unlocked
          ? <Panel key={tool.id} firebase={firebase} request={request} />
          : (
            <section className="field-tool__panel" aria-label="Field staff access" aria-busy={pending !== ''}>
              {access.kind === 'checking' && <p role="status">Checking your field staff access…</p>}
              {access.kind === 'locking' && <p role="status">Locking field tools…</p>}
              {access.kind === 'locked' && (
                <>
                  <h2>Unlock field tools</h2>
                  <AdminAccountUnlock firebase={firebase} disabled={pending !== ''}
                    setWorking={working => setPending(working ? 'account' : '')}
                    unlock={() => requestStaffFieldTool(firebase, uid, staffSessionPath, {
                      method: 'POST', body: { action: 'unlock-account' },
                    })}
                    onUnlocked={data => {
                      const next = sessionState(data);
                      if (next.kind !== 'unlocked') throw new Error('Field staff access could not be confirmed. Check access and try again.');
                      setNotice('');
                      setAccess(next);
                    }} />
                  <p>Or enter your staff email and password.</p>
                  <StaffUnlockForm busy={pending !== ''} onSubmit={submitUnlock} />
                </>
              )}
              {access.kind === 'unavailable' && <h2>Field staff access is unavailable</h2>}
              {access.kind === 'denied' && <h2>Sign in with your authorized USAW staff account</h2>}
              {access.kind === 'denied' && <Link to="/login">Sign in to USAW</Link>}
              {canReview && (
                <button type="button" className="btn btn-outline-secondary field-tools__check" disabled={pending !== ''}
                  onClick={() => void updateSession('GET')}>
                  {pending === 'GET' ? 'Checking access…' : 'Check access'}
                </button>
              )}
              {access.kind === 'lock-error' && (
                <button type="button" className="btn btn-outline-secondary" disabled={pending !== ''}
                  onClick={() => void updateSession('DELETE')}>
                  Retry locking field tools
                </button>
              )}
            </section>
          )}
      </main>
    </div>
  );
}

function AdminFieldTools({ firebase }) {
  const { tool: id } = useParams();
  const user = useContext(AuthUserContext);
  if (id === 'operations' && !canUseOperations(user?.roles)) return <Navigate to="/admin" replace />;
  const tool = fieldTools.find(candidate => candidate.id === id);
  return tool && user?.uid
    ? <StaffToolsWorkspace key={user.uid} firebase={firebase} uid={user.uid} tool={tool} />
    : <Navigate to="/admin" replace />;
}

export default withAuthorization(user => Boolean(user?.roles?.[ADMIN]), { verifyOnMount: true })(withFirebase(AdminFieldTools));
