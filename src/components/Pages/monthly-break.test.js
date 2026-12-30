import React from 'react';
import { render } from '@testing-library/react';
import { useMonthlyBreak } from './monthly-break';

const base = Date.parse('2026-12-30T18:00:00Z');
const stamp = seconds => new Date(base + seconds * 1000).toISOString();
const active = { id: 'round-a', startsAt: stamp(-1500), endsAt: stamp(0), status: 'live' };
const next = { id: 'round-b', startsAt: stamp(300), endsAt: stamp(1800), status: 'scheduled' };
const clock = (kind, end) => ({ kind, endsAt: stamp(end) });

function Display(props) {
    return useMonthlyBreak(props) ? <div>Monthly winner</div> : null;
}

function createTV() {
    const { rerender, container } = render(<Display now={base} upcoming={[]} blocked />);
    return (second, { current, upcoming = [next], past = [], blocked = false, timer, mvpPoll } = {}) => {
        const games = [...past, ...upcoming];
        if (current) games.push(current);
        const board = { games, serverNow: stamp(second), barracksClock: timer, mvpPoll };
        rerender(<Display board={board} now={base + second * 1000} current={current}
            upcoming={upcoming} blocked={blocked} />);
        return Boolean(container.firstChild);
    };
}

test('opening hours, canceled rounds, closing time and tomorrow’s schedule are not intermissions', () => {
    const show = createTV();
    for (const time of [0, 10, 20]) expect(show(time)).toBe(false);
    for (const time of [30, 40]) expect(show(time, { past: [{ ...active, status: 'cancelled' }] })).toBe(false);
    for (const time of [50, 60]) expect(show(time, { past: [active], upcoming: [] })).toBe(false);
    for (const time of [70, 80]) expect(show(time, { past: [active], upcoming: [{ ...next, startsAt: stamp(86400) }] })).toBe(false);
    for (const time of [1000, 1010]) expect(show(time, { past: [active], upcoming: [{ ...next, startsAt: stamp(1200) }] })).toBe(false);
});

test('one 12s spot after a recent finish, including a TV first opened during the gap', () => {
    const show = createTV();
    const details = { past: [{ ...active, status: 'scheduled' }] };
    expect(show(0, details)).toBe(false);
    expect(show(5, details)).toBe(false);
    expect(show(6, details)).toBe(true);
    expect(show(17, { ...details, timer: clock('break', 300) })).toBe(true);
    expect(show(18, details)).toBe(false);
    expect(show(30, { timer: clock('break', 310) })).toBe(false);
    expect(show(60, { upcoming: [{ ...next, id: 'replacement' }] })).toBe(false);
});

test('manual finish works when past rounds disappear, and an early start ends the spot immediately', () => {
    const show = createTV();
    const queued = { upcoming: [{ ...next, status: 'queued', startsAt: stamp(-20) }] };
    expect(show(-15, { current: active, ...queued })).toBe(false);
    expect(show(-10, queued)).toBe(false);
    expect(show(-4, queued)).toBe(true);
    expect(show(-2, { current: { ...next, status: 'live' }, upcoming: [] })).toBe(false);
    const delayed = { upcoming: [{ ...next, id: 'round-c', status: 'delayed' }] };
    expect(show(25, delayed)).toBe(false);
    expect(show(31, delayed)).toBe(true);
});

test.each(['break', 'lunch'])('%s works without a scheduled next game and respects shortened clocks', kind => {
    const show = createTV();
    const timed = { upcoming: [], timer: clock(kind, 300) };
    expect(show(0, timed)).toBe(false);
    expect(show(6, timed)).toBe(true);
    expect(show(7, { upcoming: [], timer: clock(kind, 37) })).toBe(false);
    expect(show(8, timed)).toBe(false);
    expect(show(18, timed)).toBe(false);
});

test('skip safety briefings, short starts, insufficient time and the last 30 seconds of any countdown', () => {
    const show = createTV();
    for (const time of [0, 10]) expect(show(time, { past: [active], timer: clock('safetyBrief', 60) })).toBe(false);
    for (const time of [80, 90]) expect(show(time, { timer: clock('break', 128) })).toBe(false);
    const close = { past: [active], upcoming: [{ ...next, startsAt: stamp(175) }] };
    expect(show(140, close)).toBe(false);
    expect(show(146, close)).toBe(false);
    expect(show(180, { past: [active] })).toBe(false);
    expect(show(186, { past: [active] })).toBe(true);
    expect(show(187, { upcoming: [{ ...next, startsAt: stamp(205) }] })).toBe(false);
});

test('defer for a higher priority display, then conceal an interrupted spot without replaying it', () => {
    const show = createTV();
    const timed = { timer: clock('break', 180) };
    expect(show(0, timed)).toBe(false);
    expect(show(6, { ...timed, blocked: true })).toBe(false);
    expect(show(10, timed)).toBe(false);
    expect(show(16, timed)).toBe(true);
    expect(show(17, { ...timed, blocked: true })).toBe(false);
    expect(show(18, timed)).toBe(false);
    expect(show(28, timed)).toBe(false);
    expect(show(60, { ...timed, current: { ...active, endsAt: stamp(120) } })).toBe(false);
    expect(show(80, { ...timed, current: { ...active, endsAt: stamp(120) } })).toBe(false);
});

test('an existing MVP ballot gets 20 seconds first and the full final minute', () => {
    const show = createTV();
    const timed = { timer: clock('break', 300), mvpPoll: { id: 'mvp', closesAt: stamp(300) } };
    expect(show(0, timed)).toBe(false);
    expect(show(19, timed)).toBe(false);
    expect(show(20, timed)).toBe(true);
    expect(show(31, timed)).toBe(true);
    expect(show(32, timed)).toBe(false);
    const late = createTV();
    expect(late(0, { ...timed, mvpPoll: { id: 'mvp', closesAt: stamp(85) } })).toBe(false);
    expect(late(20, { ...timed, mvpPoll: { id: 'mvp', closesAt: stamp(85) } })).toBe(false);
    expect(late(25, { ...timed, mvpPoll: { id: 'mvp', closesAt: stamp(85) } })).toBe(false);
});

test('a newly opened vote stops an active spot and a closed vote never delays one', () => {
    const show = createTV();
    const timed = { timer: clock('break', 300), mvpPoll: { id: 'first', closesAt: stamp(300), closed: true } };
    expect(show(0, timed)).toBe(false);
    expect(show(6, timed)).toBe(true);
    expect(show(7, { ...timed, mvpPoll: { id: 'new', closesAt: stamp(300) } })).toBe(false);
    expect(show(8, timed)).toBe(false);
});
