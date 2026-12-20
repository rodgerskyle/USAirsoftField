// Shared field rules. These are placement labels, independent of the operator's device IDs.
export const SPAWNS = ['Alpha', 'Bravo', 'Charlie', 'Foxtrot'];
export const OBJECTIVES = ['Blue Conex 1', 'Blue Conex 2', 'Field 1', 'Field 2'];
export const SKIRMESH_LAYOUT = 'Four boxes serve the respawns. Two objective boxes stay in the Blue Conexes. The referee points out the two flexible positions, Field 1 and Field 2, before play.';
export const SKIRMESH_CHECK_IN = 'Before each game, tap your wristband at your assigned spawn and check your team color. Camo is yellow and Solid is blue. Once play starts, Alpha, Bravo, Charlie and Foxtrot are for respawns only.';
export const SKIRMESH_RESPAWN = 'Call your hit, drop any carried prop and go to a spawn assigned to your team. Tap in, wait for the release, then tap out and confirm green. Returns are unlimited.';
export const SKIRMESH_CHECK = 'Use Team Registry at Alpha, Bravo, Charlie and Foxtrot before each game, then switch all four to Medic Station for play. In a private test, check both colors through the switch, a respawn and a scoring action. Clear the test, register everyone again and verify all four spawns are ready. Keep all objectives and tag scans away from the spawns.';

const teamDrops = 'For each drop, select Checkpoint with no sub-mode, enable Loot Drop and set the matching Team Designator.';
const missions = [
  {
    id: 'skirmesh-gridlock', name: 'Gridlock', kind: 'Territory control', icon: 'flag',
    roles: ['Capture point', 'Capture point', 'Capture point', 'Capture point'],
    tags: 0, targets: 0,
    copy: 'Hold the two Blue Conexes and fight for two more points across the field.',
    play: 'Hold your band to a station to start a takeover. Teammates can tap to help. A flashing station earns no hold points until its lights settle on one color.',
    win: 'The higher Skirmesh team score at the 25-minute horn wins. Equal points mean a draw.',
    area: 'Both Blue Conexes, Field 1 and Field 2 score equally. Split up to cover all four approaches.',
    setup: 'Choose two separated field positions with similar travel times from each side. Start all four Capture Points neutral. Use 1× value, 30-second stabilization, Delay First Capture on, 20% assist and Allow Medic off.',
    reset: 'Record both totals. Clear control and confirm all four points are neutral.',
  },
  {
    id: 'skirmesh-dead-drop', name: 'Dead Drop', kind: 'Loot race', icon: 'kit',
    roles: ['Camo drop', 'Solid drop', 'Unused', 'Unused'],
    tags: 24, targets: 0,
    copy: 'Race to bank 24 supply packs. Each pack can score only once.',
    play: 'Carry one pack at a time to your team’s Blue Conex. Scan the tag and hand the accepted pack to the ref. If hit, leave the pack where you fell. Either side can recover it.',
    win: 'Each accepted delivery is worth 300 loot points. The team with more loot wins when all 24 are banked or time expires. A tie is a draw.',
    area: 'Camo delivers to Blue Conex 1 and Solid to Blue Conex 2. Find six packs at each of four marked caches. The caches need no boxes.',
    setup: teamDrops + ' Mark both Blue Conexes by team and exclude Field 1 and Field 2. Place four equally accessible caches away from spawns. Enroll tags 01–24 as Loot, 300 points each, use limit 1. Verify a second scan cannot score.',
    reset: 'Check accepted packs against the loot log. Recover all 24, restore one use per tag and restock six per cache.',
  },
  {
    id: 'skirmesh-ghost-run', name: 'Ghost Run', kind: 'Checkpoint mission', icon: 'pin',
    roles: ['Task', 'Task', 'Entry', 'Exit'],
    tags: 0, targets: 0,
    copy: 'Start at Field 1, tag both Blue Conexes and extract at Field 2.',
    play: 'Use the same wristband from entry to exit. Visit both Blue Conexes in either order. A repeat visit cannot replace the other stop. Your 20-minute mission clock keeps running after a hit. Return to entry after a finish or timeout to run again.',
    win: 'The ref counts confirmed finishes by team at the 25-minute horn. The team with more finishes wins. Partial routes earn nothing. Equal totals draw.',
    area: 'Both teams use the same entry at Field 1 and exit at Field 2, with the two Blue Conexes between them on the route.',
    setup: 'Use Checkpoint with Missions. Require two tasks and set a 20-minute timeout. Limit repeats with Max Repeatable. Test an early exit, a duplicate tap and a full run. If duplicate taps count, a ref verifies both distinct stops before credit.',
    reset: 'Save completion totals and clear the mission session. Verify that a fresh entry scan is required.',
  },
  {
    id: 'skirmesh-last-reserves', name: 'Last Reserves', kind: 'Medic supply run', icon: 'heart',
    roles: ['Capture point', 'Capture point', 'Camo supply drop', 'Solid supply drop'],
    tags: 8, targets: 0,
    copy: 'Hold both Blue Conexes while runners recover medical packs to keep teammates in play.',
    play: 'Capture either Blue Conex with your band. Carry one medical pack at a time to your team’s field drop. Scan it and surrender it to the ref for four team respawn tickets. Drop it on a hit. Either side can recover it.',
    win: 'At the horn, the team holding more steady Blue Conex lights wins. Flashing lights count for neither side. If tied, the team with more accepted packs wins. If still tied, the round is a draw.',
    respawn: 'Each return costs one team ticket. At your assigned spawn, wait for the ref to confirm a ticket, then tap in, wait two minutes, tap out and confirm green. At zero, wait for a resupply. If nobody remains in play and your team is out of tickets, your team stays out.',
    area: 'Place four packs near each Blue Conex. Camo delivers to Field 1 and Solid to Field 2. Both drops sit outside the respawn areas.',
    setup: 'Start both Blue Conexes as neutral Capture Points with Allow Medic off. ' + teamDrops + ' Set tags 33–40 to single-use Loot. One ref keeps a manual team tally. Radio in each release from every spawn. Start both teams with two tickets per player on the smaller side. Add four per accepted pack and deduct one per return. Use a two-minute medic delay with automatic limits off.',
    reset: 'Recover eight packs, reset uses and clear both points. Check that a repeated tag gives no extra tickets. Reset the ref’s tally.',
  },
  {
    id: 'skirmesh-vault-shift', name: 'Vault Shift', kind: 'Reversible loot', icon: 'bolt',
    roles: ['Capture point', 'Capture point', 'Camo vault', 'Solid vault'],
    tags: 8, targets: 0,
    copy: 'Steal data drives from the Blue Conexes or raid the opposing vault. A drive can change hands.',
    play: 'Take one starting drive only while its Blue Conex shows your steady color. Scan the drive at your vault and leave it on the rack. Opponents may steal banked drives. Credit moves only after a successful deposit at the other vault. Drop your drive if hit.',
    win: 'Each drive gives its last credited team 300 points. A repeat deposit on the same side adds nothing. Compare Unique Loot totals alone at the horn. Equal totals draw.',
    area: 'Four drives start in each Blue Conex. Field 1 is the Camo vault and Field 2 is the Solid vault. Defend your rack while teammates make runs.',
    setup: 'Set both Blue Conexes to neutral Capture Points with Allow Medic and Transfer Loot off. ' + teamDrops + ' Use the two field drops as vaults. Enroll tags 25–32 as Unique Loot at 300 points each. Refs check the first pickup and score loot separately from control.',
    reset: 'Test a transfer between vaults and verify the first team loses the same amount the second gains. Clear possession and return four drives to each Blue Conex.',
  },
  {
    id: 'skirmesh-shield-down', name: 'Shield Down', kind: 'Target finale', icon: 'target',
    roles: ['Relay', 'Relay', 'Relay', 'Linked checkpoint'],
    tags: 0, targets: 1,
    copy: 'Control more of the three relays to earn a ten-minute attack on the shield target.',
    play: 'Capture relays with your wristband. At minute 15 the ref makes the side with more steady relays the attackers. Stop scanning relays. Only attackers may hit the target face once the ref opens the lane. Defenders protect it until time runs out.',
    win: 'If relay control is tied at minute 15, the higher Skirmesh score earns the attack. If still tied, the round is a draw. Attackers win if the linked box confirms target destruction before the horn. Otherwise defenders win.',
    area: 'The two Blue Conexes and Field 1 are relays. Field 2 hosts the shield and its linked box. The referee marks the target lane before play.',
    setup: 'Set three equal, neutral Capture Points with Allow Medic off. At Field 2 pair a Checkpoint and the single Targeting Node at the same location. Enable Link with Check-in Node and Detonate Objective. Set HP and max HP to 100, healing off and Disable Inert Period on. Keep the target inactive and lane closed until the attack call.',
    reset: 'Restore the linked box and reset the target to 100 HP. Check that both respond. Deactivate the target and clear all three relays.',
  },
];

// Only the four objective positions can take mission roles. Spawn boxes never enter that count.
export const SKIRMESH_MODES = missions.map(mode => ({
  ...mode,
  objectiveBoxes: mode.roles.filter(role => role !== 'Unused').length,
  stations: OBJECTIVES.map((name, index) => ({name, role: mode.roles[index]})),
}));
