import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { LIVE_ROUNDS_PATH } from './FieldRoundsShared';

import { createBarracksEvents } from './barracks-events';
import BarracksVictory from './BarracksVictory';

const pollMs = 3000;

export default function BarracksPatchCelebrations({ board, now, timers, quiet, covered, offline, sound, request, onActiveChange }) {
    const events = useRef(null);
    const [award, setAward] = useState(null);
    useLayoutEffect(() => {
        onActiveChange?.(Boolean(award));
    }, [award, onActiveChange]);
    const baseline = useRef(null);
    const cursorReady = Number.isSafeInteger(board?.celebrationCursor) && board.celebrationCursor >= 0;
    if (cursorReady && baseline.current == null) baseline.current = board.celebrationCursor;

    useEffect(() => {
        const player = createBarracksEvents({ show: setAward, cue: name => sound.current?.cue(name) });
        events.current = player;
        return () => player.destroy();
    }, [sound]);

    useEffect(() => {
        const update = () => events.current.update(board, now, { timers, quiet, covered, offline, hidden: document.hidden });
        update();
        document.addEventListener('visibilitychange', update);
        return () => document.removeEventListener('visibilitychange', update);
    }, [board, now, timers, quiet, covered, offline]);

    useEffect(() => {
        if (!cursorReady) return;
        let cursor = baseline.current;
        let stopped = false;
        let controller;
        let nextRead;

        async function readPage() {
            if (document.hidden || stopped || controller) return;
            window.clearTimeout(nextRead);
            if (events.current.awardCount() >= 30) {
                nextRead = window.setTimeout(readPage, pollMs);
                return;
            }
            controller = new AbortController();
            const signal = controller.signal;
            const timeout = window.setTimeout(() => controller?.abort(), 8000);
            let followUp = pollMs;
            try {
                const data = await request(LIVE_ROUNDS_PATH + '?celebrationsAfter=' + cursor, { signal });
                if (stopped || signal.aborted || !Array.isArray(data?.events) || !Number.isSafeInteger(data.cursor) || data.cursor < cursor) return;
                const previous = cursor;
                const batch = [];
                for (const event of data.events.slice().sort((a, b) => a?.sequence - b?.sequence)) {
                    if (!Number.isSafeInteger(event?.sequence) || event.sequence <= cursor || event.sequence > data.cursor) continue;
                    if (!['battle', 'virtual'].includes(event.kind) || typeof event.playerName !== 'string' ||
                        typeof event.patchName !== 'string' || !event.playerName.trim() || !event.patchName.trim()) continue;
                    batch.push(event);
                    cursor = event.sequence;
                }
                cursor = data.cursor;
                baseline.current = cursor;
                events.current.awards(batch);
                if (cursor > previous && (data.events.length || data.hasMore)) followUp = 0;
            } catch {
                // A later poll resumes at the same sequence after an interruption.
            } finally {
                window.clearTimeout(timeout);
                controller = null;
                if (!stopped && !document.hidden) nextRead = window.setTimeout(readPage, followUp);
            }
        }

        function visibilityChanged() {
            window.clearTimeout(nextRead);
            if (document.hidden) return;
            void readPage();
        }
        void readPage();
        document.addEventListener('visibilitychange', visibilityChanged);
        return () => {
            stopped = true;
            window.clearTimeout(nextRead);
            controller?.abort();
            document.removeEventListener('visibilitychange', visibilityChanged);
        };
    }, [request, cursorReady]);

    if (!award || quiet || covered) return null;
    if (award.kind === 'victory') return <BarracksVictory key={award.id} team={award.team} />;
    return <PatchCard award={award} />;
}

export function PatchCard({ award }) {
    return (
        <section key={award.sequence} className="field-barracks-award" data-kind={award.kind}
            aria-label="Patch celebration" role="status" aria-live="polite" aria-atomic="true">
            <div className="field-barracks-award-art" aria-hidden="true">
                {award.imageUrl && <img src={award.imageUrl} alt="" />}
            </div>
            <div className="field-barracks-award-copy">
                <p>{award.headline || (award.kind === 'battle' ? 'Game MVP' : 'Patch awarded')}</p>
                <h2>{award.playerName}</h2>
                <strong>{award.patchName}</strong>
            </div>
        </section>
    );
}
