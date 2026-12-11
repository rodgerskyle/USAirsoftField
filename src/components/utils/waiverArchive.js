import { DateTime } from 'luxon';

const zone = 'America/Los_Angeles';
export const fieldDate = (millis = Date.now()) => DateTime.fromMillis(millis, { zone });

// Preserve partial searches and allow a first and last name around middle names.
const normalize = name => name.normalize('NFD').toLowerCase()
    .replace(/[\p{M}'’]/gu, '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

export function waiverNameMatcher(search) {
    const term = normalize(search);
    const words = term.split(' ');
    return name => {
        if (!term) return false;
        const normalized = normalize(name);
        if (normalized.includes(term)) return true;
        if (words.length !== 2) return false;
        const parts = normalized.split(' ');
        return parts[0] === words[0] && parts.slice(1).some(word => word.startsWith(words[1]));
    };
}

// Date.now() and digital_waivers.timestamp are both milliseconds since the epoch.
export function waiverArchiveStart(now = Date.now()) {
    const date = new Date(now);
    const month = date.getUTCMonth();
    date.setUTCFullYear(date.getUTCFullYear() - 1);
    // February 29 has no calendar anniversary in a non-leap year.
    if (date.getUTCMonth() !== month) date.setUTCDate(0);
    return date.getTime();
}

export function archiveMonthKeys(start, end) {
    const date = new Date(start);
    date.setUTCDate(1);
    date.setUTCHours(0, 0, 0, 0);
    const keys = [];
    while (date.getTime() <= end) {
        keys.push(date.toISOString().slice(0, 7));
        date.setUTCMonth(date.getUTCMonth() + 1);
    }
    return keys;
}

export function recentPaperWaivers(items, now = Date.now()) {
    const cutoff = waiverArchiveStart(now);
    const oldestYear = fieldDate(cutoff).year;
    return items.flatMap(item => {
        // Scanners store the creation time inside the filename, before the extension.
        const match = /\((\d{1,2})[-/](\d{1,2})[-/](\d{4})(?:[ :](\d{1,2}):(\d{1,2})(?::(\d{1,2})(?::(\d{1,3}))?)?)?\)\.pdf$/i.exec(item.name);
        if (!match) return [];
        const [, month, day, year, hour = 0, min = 0, sec = 0, ms = 0] = match;
        if (+year < oldestYear || +hour > 23) return [];
        const date = DateTime.local(+year, +month, +day, +hour, +min, +sec, +ms, { zone });
        if (!date.isValid || date <= cutoff || date > now) return [];
        return [{ name: item.name.slice(0, match.index).trim(), date: date.toJSDate(), ref: item, isDigital: false }];
    });
}

// Build contiguous timestamp ranges so a filter such as "the 20th of each
// month" never reads documents from the days in between.
export function archiveDateRanges(year, month, day, now = Date.now()) {
    const start = waiverArchiveStart(now) + 1;
    let date = fieldDate(start).startOf('day');
    const allYears = fieldDate(now).year + 1;
    const ranges = [];
    if (year === allYears && month === 13 && day === 32) return [{ start, end: now }];
    while (date <= now) {
        const lower = date.toMillis();
        const matches = (year === allYears || year === date.year) &&
            (month === 13 || month === date.month) && (day === 32 || day === date.day);
        date = date.plus({ days: 1 });
        if (!matches) continue;
        const upper = Math.min(now, date.toMillis() - 1);
        const previous = ranges[ranges.length - 1];
        if (previous && previous.end === lower - 1) previous.end = upper;
        else ranges.push({ start: Math.max(start, lower), end: upper });
    }
    return ranges.reverse();
}
