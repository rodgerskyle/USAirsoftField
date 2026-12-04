import React, { useEffect, useRef, useState } from 'react';
import BarracksVictory from './BarracksVictory';
import { PatchCard } from './BarracksPatchCelebrations';
import { mountBarracksAudio } from './barracks-audio';
import crest from '../../assets/usairsoft-small-logo.png';

const effects = [
    ['airhorn', 'Timer airhorn', 2400], ['patch', 'Virtual patch', 6000],
    ['round-camo', 'Camo Victory', 8000], ['round-solid', 'Solid Victory', 8000],
];
const patch = {
    kind: 'virtual', sequence: 1, playerName: 'Demo player', patchName: 'Player of the Month',
    imageUrl: 'https://app.usairsoftfield.com/assets/badges/player-of-the-month.webp',
};

export default function BarracksEffectsPreview() {
    const host = useRef(null);
    const player = useRef(null);
    const timer = useRef(null);
    const [active, setActive] = useState('');
    useEffect(() => {
        player.current = mountBarracksAudio(host.current);
        player.current.setScene('lobby');
        return () => {
            window.clearTimeout(timer.current);
            player.current.destroy();
        };
    }, []);
    function play(name, ms) {
        setActive(name);
        player.current.cue(name);
        timer.current = window.setTimeout(() => setActive(''), ms);
    }
    return (
        <main className="field-barracks usaw-effects">
            <header className="field-barracks-header">
                <a href="/barracks-tv">Back to live TV</a>
                <div className="field-barracks-sound" ref={host} />
            </header>
            <section className="usaw-effects-menu">
                <img src={crest} alt="US Airsoft World" width="120" />
                <h1>Barracks TV effects</h1>
                <p>Turn on sound at low volume, then choose an effect.<br />This preview does not change scores or awards.</p>
                <div>{effects.map(([name, label, ms]) => (
                    <button key={name} type="button" data-effect={name} disabled={Boolean(active)}
                        onClick={() => play(name, ms)}>{label}</button>
                ))}</div>
            </section>
            {active && <strong className="usaw-effects-mark">PREVIEW</strong>}
            {active === 'patch' && <PatchCard award={patch} />}
            {active.startsWith('round-') && <BarracksVictory team={active.slice(6)} />}
        </main>
    );
}
