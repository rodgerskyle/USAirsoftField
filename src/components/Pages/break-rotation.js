import { operationChampion } from './operation-champion';

// Shared with Field Companion. Use the public board clock, never an independent playback timer.
const settleMs = 6000;
const spotlightMs = 12000;
const countdownMs = 30000;
const recentMs = 15 * 60000;

function reset(gap, finished) {
    gap.finished = finished;
    gap.ready = null;
    gap.until = null;
    gap.shown = new Set();
    gap.showing = null;
}

export function breakSpot(gap, { board, now, current, upcoming, blocked, hasWinner }) {
    if (!gap.shown) reset(gap, null);
    if (current) {
        // Staff can finish a round early. Its row then disappears from the public board.
        gap.liveEnd = Date.parse(current.endsAt);
        if (gap.finished != null || gap.ready != null || gap.shown.size) reset(gap, null);
        return null;
    }
    if (gap.liveEnd != null) {
        reset(gap, Number.isFinite(gap.liveEnd) ? Math.min(now, gap.liveEnd) : now);
        gap.liveEnd = null;
    }
    // A TV opened during a gap can also see naturally expired rounds for 15 minutes.
    for (const game of board?.games || []) {
        const end = Date.parse(game.endsAt);
        if (['live', 'scheduled', 'ended'].includes(game.status) && end <= now &&
            end > now - recentMs && end > (gap.finished || 0)) reset(gap, end);
    }
    const clock = board?.barracksClock;
    const clockEnd = Date.parse(clock?.endsAt);
    const timed = ['break', 'lunch'].includes(clock?.kind) && clockEnd > now;
    const safety = clock?.kind === 'safetyBrief' && clockEnd + 3000 > now;
    const starts = upcoming.map(game => Date.parse(game.startsAt));
    const between = timed || (gap.finished > now - recentMs && starts.some(start => start <= now + 90 * 60000));
    const deadline = Math.min(timed ? clockEnd : Infinity, ...starts.filter(start => start > now));
    const poll = board?.mvpPoll;
    const voteLeft = !poll?.closed ? Date.parse(poll?.closesAt) - now : 0;
    const ballot = voteLeft > 0 ? poll.id || poll.closesAt : null;
    if (gap.ballot !== ballot) {
        gap.ballot = ballot;
        gap.ready = null;
        if (ballot && gap.until != null) gap.until = 0;
    }
    if (!board || blocked || document.visibilityState === 'hidden' || safety || !between ||
        deadline - now <= countdownMs || (ballot && voteLeft <= 60000)) {
        gap.ready = null;
        if (gap.until != null) gap.until = 0;
        return null;
    }

    // Keep one operation slot per break. A corrected result changes the artwork
    // in place without restarting the clock or displacing monthly honors.
    const defending = Boolean(operationChampion(board));
    if (gap.until != null) {
        const eligible = gap.showing === 'monthly' ? hasWinner : defending;
        if (now < gap.until && eligible) return gap.showing;
        // Return to the normal board between spots. A new ballot gets 20 seconds first.
        gap.ready = gap.until === 0 ? null : Math.min(gap.until, now) + settleMs;
        gap.until = null;
        gap.showing = null;
    }
    const next = hasWinner && !gap.shown.has('monthly') ? 'monthly'
        : defending && !gap.shown.has('operation') ? 'operation' : null;
    if (!next) return null;
    if (gap.ready == null) gap.ready = now + (ballot ? 20000 : settleMs);
    if (now < gap.ready || deadline - now < countdownMs + spotlightMs ||
        (ballot && voteLeft < 60000 + spotlightMs)) return null;
    gap.shown.add(next);
    gap.showing = next;
    gap.until = now + spotlightMs;
    return next;
}
