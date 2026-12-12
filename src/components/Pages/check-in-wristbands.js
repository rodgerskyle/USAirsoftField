import { mountWristbands, validWristbands } from './skirmesh-wristbands.js';

const path = '/api/game-day-check-in';

// Both check-in screens use the roster's snapshot. Only an explicit refresh
// or a conflicting write needs a separate inventory read.
export function bindCheckInWristbands(root, { request, signal, onChange }) {
  let date, rosterVersion, snapshot;
  let generation = 0;
  const desk = mountWristbands(root, { save, onRefresh: refresh });
  signal.addEventListener('abort', () => desk.destroy(), { once: true });

  function publish(next) {
    if (signal.aborted) return false;
    if (!validWristbands(next) || (date && next.date !== date)) next = null;
    // A roster poll started before a successful handoff can arrive after it.
    if (next && snapshot && next.date === snapshot.date &&
        parseInt(next.version, 10) < parseInt(snapshot.version, 10)) return false;
    ++generation;
    snapshot = next;
    desk.update(next);
    onChange(next);
    return Boolean(next);
  }

  async function refresh() {
    const sequence = ++generation;
    try {
      const next = await request(path + '?view=wristbands', { signal });
      if (generation === sequence) publish(next);
    } catch {
      if (generation === sequence) publish(null);
    }
  }

  async function save(body) {
    ++generation;
    const sourceRoster = rosterVersion;
    let next;
    try {
      next = await request(path, { method: 'POST', body, signal });
    } catch (error) {
      if (!signal.aborted) {
        if (error.status === 409) void refresh();
        else publish(null);
      }
      throw error;
    }
    // Other desks may have issued unrelated bands during this handoff.
    // The backend resolves those conflicts. Never cross a roster reset.
    const reset = sourceRoster !== rosterVersion || (date && body.date !== date) ||
      (snapshot && snapshot.version.split(':')[1] !== body.version.split(':')[1]);
    if (reset || !publish(next)) {
      if (!signal.aborted) void refresh();
      throw new Error('Check the latest inventory before handing over a band.');
    }
    return next;
  }

  return {
    open: desk.open,
    update(board) {
      if (!board || (date && board.date < date) || signal.aborted) return;
      const changed = date !== board.date || (board.rosterVersion && rosterVersion !== board.rosterVersion);
      date = board.date;
      if (changed || board.rosterVersion) rosterVersion = board.rosterVersion;
      // Partial lookups don't carry inventory. Keep the current handoffs
      // unless the roster has been reset or the field day changed.
      if (changed || board.wristbands !== undefined) publish(board.wristbands);
    },
  };
}
