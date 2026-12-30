// A positive legacy signal keeps existing boards compatible during a rolling deployment.
// Reject malformed results instead of inventing an operation, winner or date.
const legacy = { title: 'Operation Hivefall', team: 'solid', date: '2026-12-12', theme: 'hivefall' };
const monthDay = new Intl.DateTimeFormat('en-US', {
    timeZone: 'UTC', month: 'long', day: 'numeric', year: 'numeric',
});
const assets = 'https://app.usairsoftfield.com/assets/';

export function operationChampion(board) {
    if (!board) return null;
    const value = 'operationChampion' in board ? board.operationChampion
        : board.hivefallDefending === true ? legacy : null;
    if (!value || !['solid', 'camo'].includes(value.team) ||
        !['hivefall', 'cold-start', 'series'].includes(value.theme) ||
        typeof value.title !== 'string' || !value.title.trim() || value.title.length > 80 ||
        /[\p{Cc}\p{Cs}\u202a-\u202e\u2066-\u2069]/u.test(value.title) ||
        typeof value.date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value.date)) return null;
    const { team, date, theme } = value;
    const day = new Date(date + 'T12:00:00Z');
    if (!Number.isFinite(day.getTime()) || day.toISOString().slice(0, 10) !== date) return null;
    const title = value.title.trim();
    const length = Array.from(title).length;
    const hive = theme === 'hivefall';
    return {
        title, team, date, theme,
        titleLength: length > 48 ? 'extra' : length > 30 ? 'long' : length > 20 ? 'medium' : 'short',
        dateLabel: monthDay.format(day),
        teamLabel: team === 'camo' ? 'Camo' : 'Solid',
        mascot: assets + (team === 'camo' ? 'series/camo-grizzly.webp' : 'series/solid-wolf.webp'),
        patch: assets + (hive ? 'badges/hivefall-victor.webp' : 'usaw-shield.png'),
        patchAlt: hive ? 'Hivefall Victor patch' : 'US Airsoft World shield',
    };
}
