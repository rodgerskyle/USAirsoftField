import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { operationChampion } from './operation-champion';

export function OperationBanner({ champion }) {
    const { title, team, teamLabel, theme, titleLength, mascot, patch, patchAlt, date, dateLabel } = champion;
    return <div className="hf-reign" data-team={team} data-theme={theme}>
        <div className="hf-reign-field" aria-hidden="true"></div>
        <div className="hf-reign-rays" aria-hidden="true"></div>
        <div className="hf-reign-wolf" aria-hidden="true">
            <div className="hf-reign-hex"></div>
            <img src={mascot} alt="" />
            <i></i><i></i>
        </div>
        <div className="hf-reign-streaks" aria-hidden="true"><i></i><i></i><i></i><i></i><i></i></div>
        <div className="hf-reign-copy">
            <div className="hf-reign-event" data-length={titleLength}>{title}</div>
            <div className="hf-reign-team"><span>Team</span> <strong>{teamLabel}</strong></div>
            <div className="hf-reign-award">Champions</div>
            <div className="hf-reign-date">
                <img src={patch} alt={patchAlt} />
                <div><span>US Airsoft World</span><time dateTime={date}>{dateLabel}</time></div>
            </div>
        </div>
    </div>;
}

// No field feed or staff session. Examples never affect or impersonate a live result.
export function OperationPreview({ coldStart, team }) {
    const [run, setRun] = useState(0);
    const champion = operationChampion(coldStart ? { operationChampion: {
        team: team === 'camo' ? 'camo' : 'solid', theme: 'cold-start', title: 'Operation Cold Start', date: '2027-01-16',
    } } : { hivefallDefending: true });
    const alternate = champion.team === 'camo' ? 'Solid' : 'Camo';
    return <main className="motm-tv hf-reign-tv" aria-label={champion.title + ' preview'}>
        <OperationBanner champion={champion} key={champion.team + champion.theme + run} />
        <div className="motm-tv-next hf-reign-preview">
            <span>{coldStart ? 'Example only' : 'Banner preview'}</span>
            {coldStart && <Link to={'/barracks-tv?preview=cold-start&team=' + alternate.toLowerCase()}>
                Show {alternate}
            </Link>}
            <button type="button" onClick={() => setRun(run + 1)}>Replay</button>
            <Link to="/barracks-tv">Barracks TV</Link>
        </div>
    </main>;
}
