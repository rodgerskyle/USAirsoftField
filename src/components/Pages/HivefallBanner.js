import React, { useState } from 'react';
import { Link } from 'react-router-dom';

export function HivefallBanner() {
    return <div className="hf-reign">
        <div className="hf-reign-field" aria-hidden="true"></div>
        <div className="hf-reign-rays" aria-hidden="true"></div>
        <div className="hf-reign-wolf" aria-hidden="true">
            <div className="hf-reign-hex"></div>
            <img src="https://app.usairsoftfield.com/assets/series/solid-wolf.webp" alt="" />
            <i></i><i></i>
        </div>
        <div className="hf-reign-streaks" aria-hidden="true"><i></i><i></i><i></i><i></i><i></i></div>
        <div className="hf-reign-copy">
            <div className="hf-reign-event">Operation Hivefall</div>
            <div className="hf-reign-team"><span>Team</span> <strong>Solid</strong></div>
            <div className="hf-reign-award">Champions</div>
            <div className="hf-reign-date">
                <img src="https://app.usairsoftfield.com/assets/badges/hivefall-victor.webp" alt="Hivefall Victor patch" />
                <div><span>US Airsoft World</span><time dateTime="2026-12-12">December 12, 2026</time></div>
            </div>
        </div>
    </div>;
}

// A standalone view lets staff review the artwork without setting the live winner display.
export function HivefallPreview() {
    const [run, setRun] = useState(0);
    return <main className="motm-tv hf-reign-tv" aria-label="Operation Hivefall champions">
        <HivefallBanner key={run} />
        <div className="motm-tv-next hf-reign-preview">
            <span>Banner preview</span>
            <button type="button" onClick={() => setRun(run + 1)}>Replay</button>
            <Link to="/barracks-tv">Barracks TV</Link>
        </div>
    </main>;
}
