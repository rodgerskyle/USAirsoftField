import React, { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { unreadReport } from './skirmesh-report-notice';
import './skirmesh-history.css';

export default function ReportNotice({ uid, report }) {
  const [dismissed, setDismissed] = useState(null);
  const notice = useMemo(() => unreadReport(uid, report), [uid, report]);
  if (!notice || dismissed === notice) return null;
  function dismiss() {
    notice.dismiss();
    setDismissed(notice);
  }
  return <aside className="sk-log-wrap" aria-label="Game report">
    <div className="sk-log-section"><div className="sk-log-view">
      <div role="status"><strong>Your game report is ready</strong> · {notice.name}</div>
      <div className="sk-log-tools">
        <Link className="sk-log-button" to="/account?section=skirmesh&reports=1" onClick={dismiss}>View reports</Link>
        <button className="sk-log-button" type="button" onClick={dismiss}>Dismiss</button>
      </div>
    </div></div>
  </aside>;
}
