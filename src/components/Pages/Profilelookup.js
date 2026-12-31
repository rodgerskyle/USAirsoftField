import React, { useEffect, useState } from 'react';
import { Helmet } from 'react-helmet-async';
import { useParams } from 'react-router-dom';
import { publicPlayerTeams, publicProfile } from '../utils/publicStandings';

import { withFirebase } from '../Firebase';
import PlayerProfileView, { ProfileState } from './PlayerProfileView';

function ProfileLookup({ firebase }) {
  const { id } = useParams();
  const [result, setResult] = useState(null);

  useEffect(() => {
    const controller = new AbortController();
    publicProfile(id, controller.signal).then(user => {
      if (controller.signal.aborted) return;
      setResult({ id, status: user ? 'ready' : 'missing', user });
      if (!user) return;
      publicPlayerTeams(id, controller.signal).then(teams => {
        if (!controller.signal.aborted) setResult({ id, status: 'ready', user, teams });
      }).catch(() => {}); // Keep the verified profile available without team links.
    }).catch(() => {
      if (!controller.signal.aborted) setResult({ id, status: 'unavailable' });
    });
    return () => controller.abort();
  }, [id]);

  if (result?.id === id && result?.status === 'ready') {
    return <PlayerProfileView key={id} firebase={firebase} user={result.user} publicAlias={result.user.name}
      publicTeams={result.teams} playerId={id} />;
  }

  return (
    <>
      <Helmet><title>US Airsoft Field: Player Profile</title></Helmet>
      <ProfileState loading={result?.id !== id} missing={result?.status === 'missing'} />
    </>
  );
}

export default withFirebase(ProfileLookup);
