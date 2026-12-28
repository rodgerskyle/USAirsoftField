// Shared by the Field Companion and website check-in desks.
const experienceScores = { elite: 155, veteran: 125, regular: 108, limited: 95, unrated: 100 };

export const placementReasonLabels = {
  assigned: 'already checked in on this side',
  group: 'keeps the group together',
  buddy: 'keeps Battle Buddies together',
  preference: 'honors the requested side',
  headcount: 'closer team sizes',
  objectives: 'balances Objective Players',
  tierA: 'spreads A Tier players',
  topTiers: 'spreads A and B Tier players',
  experience: 'spreads players with limited experience',
  strength: 'closer estimated team strength',
};

const isSide = value => value === 'camo' || value === 'solid';
const validCount = value => Number.isSafeInteger(value) && value >= 0;

export function projectedTeamCounts(board, side, numberOfArrivals) {
  const counts = board?.playingCounts ?? board?.counts;
  if (!isSide(side) || !validCount(numberOfArrivals) || ![counts?.camo, counts?.solid].every(validCount)) return null;
  return { camo: counts.camo + (side === 'camo' ? numberOfArrivals : 0),
    solid: counts.solid + (side === 'solid' ? numberOfArrivals : 0) };
}

function playerStrength(player) {
  if (Number.isFinite(player.balanceScore) && player.balanceScore > 0) return player.balanceScore;
  return Object.hasOwn(experienceScores, player.experienceBand) ? experienceScores[player.experienceBand] : experienceScores.unrated;
}

// Compare the *average* on each side after the arrivals. With equal numbers,
// simply summing strength sends even the newest player to the weaker team.
// Scaling by the receiving team's size keeps the preference tolerance in
// player-strength units on a 6-person field and on a 100-person field alike.
function differenceAfterArrival(camo, solid, onTeam, incoming, size) {
  const scale = (onTeam + size) / onTeam;
  const camoGap = Math.abs(camo + incoming - solid * scale);
  const solidGap = Math.abs(solid + incoming - camo * scale);
  return solidGap - camoGap;
}

function balancePlacement(board, players) {
  const counts = board?.playingCounts ?? board?.counts;
  if (![counts?.camo, counts?.solid].every(validCount)) return null;
  const size = players.length;
  // For any positive block, the smaller current side also yields the smaller final gap.
  if (counts.camo !== counts.solid) return { side: counts.camo < counts.solid ? 'camo' : 'solid', reason: 'headcount' };

  const preferences = new Set(players.map(player => player.preferredSide).filter(isSide));
  const preferredSide = preferences.size === 1 ? [...preferences][0] : null;
  const onTeam = counts.camo; // Equal projected headcount gaps imply equal starting teams.
  if (!onTeam) return preferredSide ? { side: preferredSide, reason: 'preference' } : null;

  const balance = board.playingBalance ?? board.balance;
  // An intact group adds the same block of Objective Players to either side.
  // Sending a positive block to the side with fewer always minimizes the gap.
  const camoObjectives = balance?.camo?.objectivePlayers;
  const solidObjectives = balance?.solid?.objectivePlayers;
  if (camoObjectives !== solidObjectives &&
      [camoObjectives, solidObjectives].every(value => validCount(value) && value <= onTeam) &&
      players.some(player => player.objectivePlayer === true && player.membershipStatus !== 'guest' &&
        player.membershipStatus !== 'waiver-only' && player.kind !== 'guest' &&
        !String(player.memberId || player.playerId || '').startsWith('guest:'))) {
    return { side: camoObjectives < solidObjectives ? 'camo' : 'solid', reason: 'objectives' };
  }

  const votes = [];
  const camoStrength = balance?.camo?.strength, solidStrength = balance?.solid?.strength;
  if ([camoStrength, solidStrength].every(value => Number.isFinite(value) && value >= 0)) {
    const incoming = players.reduce((sum, player) => sum + playerStrength(player), 0);
    votes.push({ reason: 'strength', value: differenceAfterArrival(camoStrength, solidStrength, onTeam, incoming, size) });
  }

  const tiers = board.playingClassifications ?? board.classifications;
  if ([tiers?.camo?.a, tiers?.camo?.b, tiers?.solid?.a, tiers?.solid?.b].every(validCount)) {
    // Balance the concentration of experienced players as well as average
    // strength. Players without a tier contribute the current field's average
    // tier share, so an unknown record cannot make someone look less skilled.
    const unknown = players.filter(player => !['a','b','c','d'].includes(player.classificationBand)).length;
    const assignedA = players.filter(player => player.classificationBand === 'a').length;
    const assignedAB = assignedA + players.filter(player => player.classificationBand === 'b').length;
    const camoA = tiers.camo.a, solidA = tiers.solid.a;
    const camoAB = camoA + tiers.camo.b, solidAB = solidA + tiers.solid.b;
    const incomingA = assignedA + unknown * (camoA + solidA) / (2 * onTeam);
    const incomingAB = assignedAB + unknown * (camoAB + solidAB) / (2 * onTeam);
    votes.push({ reason: 'tierA', value: 8 * differenceAfterArrival(camoA, solidA, onTeam, incomingA, size) });
    votes.push({ reason: 'topTiers', value: 12 * differenceAfterArrival(camoAB, solidAB, onTeam, incomingAB, size) });
  }

  const camoLimited = balance?.camo?.limited, solidLimited = balance?.solid?.limited;
  if ([camoLimited, solidLimited].every(validCount)) {
    const limited = players.filter(player => player.experienceBand === 'limited').length;
    const unknown = players.filter(player => !['limited','regular','veteran','elite'].includes(player.experienceBand)).length;
    const incoming = limited + unknown * (camoLimited + solidLimited) / (2 * onTeam);
    votes.push({ reason: 'experience', value: 5 * differenceAfterArrival(camoLimited, solidLimited, onTeam, incoming, size) });
  }

  const advantage = votes.reduce((sum, vote) => sum + vote.value, 0);
  // Two score points per arriving player is below our practical rating precision.
  if (preferredSide && Math.abs(advantage) <= 2 * size) return { side: preferredSide, reason: 'preference' };
  if (Math.abs(advantage) < 1e-8) return null;
  const direction = Math.sign(advantage);
  const strongest = votes.reduce((best, vote) => direction * vote.value > direction * best.value ? vote : best);
  return { side: direction > 0 ? 'camo' : 'solid', reason: strongest.reason };
}

export function recommendCheckInPlacement(board, player) {
  if (!player || player.sittingOut) return null;
  if (isSide(player.side)) return { side: player.side, reason: 'assigned' };
  if (isSide(player.buddySide) && isSide(player.groupSide) && player.buddySide !== player.groupSide) return null;
  if (isSide(player.buddySide)) return { side: player.buddySide, reason: 'buddy' };
  if (isSide(player.groupSide)) return { side: player.groupSide, reason: 'group' };
  return balancePlacement(board, [player]);
}

export function recommendGroupPlacement(board, readyPlayers, groupRoster = []) {
  const incoming = readyPlayers.filter(player => player && !isSide(player.side) && !player.sittingOut);
  if (!incoming.length) return null;
  const groupSides = groupRoster.map(player => player?.side).filter(isSide);
  const buddySides = incoming.map(player => player.buddySide).filter(isSide);
  const anchors = new Set([...groupSides, ...buddySides]);
  if (anchors.size > 1) return null;
  if (anchors.size) return { side: [...anchors][0], reason: groupSides.length ? 'group' : 'buddy' };
  return balancePlacement(board, incoming);
}

export function suggestedCheckInSide(board, player) {
  return recommendCheckInPlacement(board, player)?.side ?? null;
}
