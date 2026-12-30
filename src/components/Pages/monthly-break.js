import { useLayoutEffect, useRef, useState } from 'react';

const settleMs = 6000;
const spotlightMs = 12000;
const countdownMs = 30000;
const recentMs = 15 * 60000;

function inSpotlight(gap, { board, now, current, upcoming, blocked }) {
    if (current) {
        // Staff can finish a round early. Its row then disappears from the public board.
        gap.liveEnd = Date.parse(current.endsAt);
        gap.finished = null;
        gap.ready = null;
        gap.until = null;
        return false;
    }
    if (gap.liveEnd != null) {
        gap.finished = Math.min(now, gap.liveEnd);
        gap.liveEnd = null;
    }

    // A TV opened during a gap can also see naturally expired rounds for 15 minutes.
    for (const game of board?.games || []) {
        const end = Date.parse(game.endsAt);
        if (['live', 'scheduled', 'ended'].includes(game.status) && end <= now &&
            end > now - recentMs && end > (gap.finished || 0)) {
            gap.finished = end;
            gap.ready = null;
            gap.until = null;
        }
    }
    const clock = board?.barracksClock;
    const clockEnd = Date.parse(clock?.endsAt);
    const timed = ['break', 'lunch'].includes(clock?.kind) && clockEnd > now;
    const safety = clock?.kind === 'safetyBrief' && clockEnd + 3000 > now;
    // Ignore the following day's schedule. Queued games can remain past their
    // planned start while the field waits for staff to start them manually.
    const starts = upcoming.map(game => Date.parse(game.startsAt));
    const between = timed || (gap.finished > now - recentMs && starts.some(start => start <= now + 90 * 60000));
    const deadline = Math.min(timed ? clockEnd : Infinity, ...starts.filter(start => start > now));
    // The optional MVP ballot normally runs through the entire five-minute break.
    // Give it the screen first, keep its QR visible during the spot, and leave the final minute clear.
    const poll = board?.mvpPoll;
    const voteLeft = !poll?.closed ? Date.parse(poll?.closesAt) - now : 0;
    const ballot = voteLeft > 0 ? poll.id || poll.closesAt : null;
    if (gap.ballot !== ballot) {
        gap.ballot = ballot;
        gap.ready = null;
        if (ballot && gap.until != null) gap.until = 0;
    }
    if (!board || blocked || document.hidden || safety || !between || deadline - now <= countdownMs ||
        (ballot && voteLeft <= 60000)) {
        gap.ready = null;
        if (gap.until != null) gap.until = 0; // Interrupted spots never resume over a later cue.
        return false;
    }
    if (gap.until != null) return now < gap.until;
    if (gap.ready == null) gap.ready = now + (ballot ? 20000 : settleMs);
    if (now < gap.ready || deadline - now < countdownMs + spotlightMs ||
        (ballot && voteLeft < 60000 + spotlightMs)) return false;
    gap.until = now + spotlightMs;
    return true;
}

// Reuse the server-adjusted TV tick. Board refreshes, revised deadlines and
// replacement queued games do not start a new intermission.
export function useMonthlyBreak({ board, now, current, upcoming, blocked }) {
    const gap = useRef({});
    const [visible, setVisible] = useState(false);
    useLayoutEffect(() => {
        setVisible(inSpotlight(gap.current, { board, now, current, upcoming, blocked }));
    }, [board, now, current, upcoming, blocked]);
    return visible;
}
