import { createBarracksEvents } from './barracks-events';

const time = ms => new Date(ms).toISOString();
const teamWin = (id, team) => ({ id, team, recordedAt: time(1000) });

test('simultaneous zeroes sound once and early cancellation, briefing and reconnect stay quiet', () => {
    const cue = jest.fn();
    const player = createBarracksEvents({ cue, show: jest.fn() });
    const tick = (now, ends, options) => player.update({}, now, { timers: ends.map(time), ...options });
    tick(0, [1000, 1000, 2000]); tick(1100, []); tick(2001, []);
    tick(2500, [3000]); tick(3100, [], { quiet: true });
    tick(4000, [4500]); tick(5000, [], { offline: true });
    tick(6000, [6500]); tick(15000, []);
    expect(cue.mock.calls).toEqual([['airhorn']]);
    player.destroy();
});

test('new team wins and virtual awards play in sequence after briefing, with no replay', () => {
    jest.useFakeTimers();
    const cue = jest.fn(), show = jest.fn();
    const player = createBarracksEvents({ cue, show });
    try {
        const victories = [teamWin('a', 'solid')];
        player.update({ victories }, 1000);
        victories.push(teamWin('b', 'camo'), teamWin('c', 'solid'), teamWin('d', 'both'));
        player.update({ victories }, 1500, { quiet: true });
        player.awards([{ kind: 'virtual', sequence: 17 }]);
        expect(cue).not.toHaveBeenCalled();
        player.update({ victories }, 2000);
        jest.advanceTimersByTime(8000);
        expect(show.mock.calls.at(-1)[0].team).toBe('solid');
        jest.advanceTimersByTime(8000);
        expect(cue.mock.calls).toEqual([['round-camo'], ['round-solid'], ['patch']]);
        jest.advanceTimersByTime(6000);
        expect(show).toHaveBeenLastCalledWith(null);
    } finally {
        player.destroy();
        jest.useRealTimers();
    }
});
