import React from 'react';
import { Helmet } from 'react-helmet-async';
import { Link } from 'react-router-dom';
import { withFirebase } from '../Firebase';
import { usePlayerAccount } from './PlayerHubAccount';
import PlayerMissions from './PlayerMissions';
import PlayerBattleReports from './PlayerBattleReports';
import './PlayerHub.css';

function MissionContent({ firebase }) {
  const account = usePlayerAccount(firebase, { loadDisplayName: false });
  if (account === undefined || account?.loading) {
    return <p role="status">Checking your player account…</p>;
  }
  if (!account) return (
    <section className="ph-account" aria-labelledby="mission-signin">
      <div>
        <h2 id="mission-signin">Track your progress</h2>
        <p>Sign in with your USAW player account to see daily goals, the weekly challenge and Skirmesh objectives.</p>
      </div>
      <Link className="ph-button ph-button-primary" to="/login?from=missions">Sign in to view missions</Link>
    </section>
  );
  if (!account.record?.showSkirmesh || !account.record.hasPlayerName ||
      typeof firebase.auth.currentUser?.getIdToken !== 'function') {
    return <p role="status">Use a registered USAW player account with a name or username to view missions.</p>;
  }
  return (
    <React.Fragment key={account.uid}>
      <PlayerMissions auth={firebase.auth} uid={account.uid} expanded />
      <PlayerBattleReports auth={firebase.auth} uid={account.uid} />
    </React.Fragment>
  );
}

function PlayerMissionsPage({ firebase }) {
  return (
    <main className="player-hub">
      <Helmet>
        <title>My missions | US Airsoft World</title>
        <meta name="robots" content="noindex" />
      </Helmet>
      <header className="ph-hero">
        <div className="ph-wrap ph-missions-header">
          <h1>My missions</h1>
          <Link className="ph-button ph-button-secondary" to="/player-hub">Player Hub</Link>
        </div>
      </header>
      <div className="ph-wrap ph-content">
        <MissionContent firebase={firebase} />
      </div>
    </main>
  );
}

export default withFirebase(PlayerMissionsPage);
