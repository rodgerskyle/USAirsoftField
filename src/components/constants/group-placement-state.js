// A group snapshot and a field roster can be refreshed by different desks.
export function groupPlacementIsCurrent(groupBoard, liveBoard) {
  if (!groupBoard?.groupAssignments) return false;
  if (!liveBoard) return true;
  if (groupBoard.date !== liveBoard.date || groupBoard.rosterVersion !== liveBoard.rosterVersion) return false;
  if (!Array.isArray(liveBoard.players)) return true;

  const total = liveBoard.checkedInTotal ?? liveBoard.counts?.total;
  const complete = liveBoard.players.length === total;
  const byEntry = new Map(liveBoard.players.filter(p => p.groupEntryId).map(p => [p.groupEntryId, p]));
  const byPlayer = new Map(liveBoard.players.map(p => [p.playerId, p]));
  return groupBoard.groupAssignments.entries.every(entry => {
    if (entry.otherGroup) return true;
    const player = byEntry.get(entry.entryId) || byPlayer.get(entry.playerId ?? entry.memberId);
    if (!player) return !complete || !entry.side;
    return player.side === entry.side && (!player.groupEntryId || player.groupEntryId === entry.entryId);
  });
}
