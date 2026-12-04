// Per display only. A fresh TV starts at the current board and never replays old scores.
export function createBarracksEvents({ cue, show }) {
    const awards = [], victories = [];
    const seenWins = new Set(), sounded = new Set();
    let ready = false, previousBoard, previousTime, deadlines = [];
    let blocked = true, stopped = false, current, timeout, left, started;
    let hornUntil = 0;

    function remember(set, value) {
        set.add(value);
        if (set.size > 256) set.delete(set.values().next().value);
    }

    function play() {
        if (blocked || stopped || timeout != null) return;
        const fresh = !current;
        if (fresh) {
            if (Date.now() < hornUntil) return;
            while (victories.length && Date.now() - victories[0].queuedAt > 180000) victories.shift();
            current = victories.shift() || awards.shift();
            if (!current) return;
            left = current.kind === 'victory' ? 8000 : 6000;
        }
        started = Date.now();
        timeout = window.setTimeout(() => {
            timeout = null;
            current = null;
            show(null);
            play();
        }, left);
        if (fresh) {
            show(current);
            if (current.kind === 'victory') cue('round-' + current.team);
            if (current.kind === 'virtual') cue('patch');
        }
    }

    return {
        update(board, now, { quiet, hidden, covered, offline, timers = [] } = {}) {
            if (stopped) return;
            const pause = Boolean(quiet || hidden || covered);
            if (pause && timeout != null) {
                window.clearTimeout(timeout);
                timeout = null;
                left = Math.max(0, left - (Date.now() - started));
            }
            // Crossing an observed deadline sounds once. Removed, paused or retimed
            // clocks disarm on refresh. Never announce missed time after a sleep.
            let horn = false;
            if (!offline && !pause && !blocked && now - previousTime <= 4000) {
                for (const end of deadlines) {
                    if (previousTime < end && now >= end && !sounded.has(end)) {
                        remember(sounded, end);
                        horn = true;
                    }
                }
            }
            deadlines = offline || pause ? [] : timers.map(value => Date.parse(value)).filter(end => end > now);
            previousTime = now;
            blocked = pause;
            if (horn) {
                hornUntil = Date.now() + 2400;
                cue('airhorn');
            }

            if (!offline && board && previousBoard !== board && Array.isArray(board.victories)) {
                previousBoard = board;
                for (const win of board.victories) {
                    if (!win || typeof win.id !== 'string' || !win.id || seenWins.has(win.id) ||
                        !['camo', 'solid'].includes(win.team)) continue;
                    const age = now - Date.parse(win.recordedAt);
                    if (!(age >= -5000 && age <= 180000)) continue;
                    remember(seenWins, win.id);
                    if (ready && !hidden) victories.push({kind:'victory', team:win.team, id:win.id, queuedAt:Date.now()});
                }
                ready = true;
            }
            play();
        },
        awards(batch) {
            if (stopped) return;
            awards.push(...batch);
            play();
        },
        awardCount: () => awards.length + Number(Boolean(current && current.kind !== 'victory')),
        destroy() {
            stopped = true;
            window.clearTimeout(timeout);
            awards.length = victories.length = 0;
        },
    };
}
