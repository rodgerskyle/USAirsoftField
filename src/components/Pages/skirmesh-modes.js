import { defaultObjectives, objectivePoints } from './skirmesh-layouts.js';

// Shared field rules. These are placement labels, independent of the operator's device IDs.
export const SPAWNS = ['Alpha', 'Bravo', 'Charlie', 'Foxtrot'];
export const OBJECTIVES = ['Blue Conex 1', 'Blue Conex 2', 'Field 1', 'Field 2'];
export const SKIRMESH_LAYOUT = 'Four boxes serve the respawns. A and B start at the Blue Conexes by default. The referee can move any objective for the round. Watch Barracks TV for the briefing map and highlighted objectives for all 12 modes.';
export const SKIRMESH_CHECK_IN = 'Before each game, tap your wristband at your assigned spawn and check your team color. Camo is yellow and Solid is blue. Once play starts, Alpha, Bravo, Charlie and Foxtrot are for respawns only.';
export const SKIRMESH_RESPAWN = 'Call your hit, drop any carried prop and go to a spawn assigned to your team. Tap in, wait for the release, then tap out and confirm green. Returns are unlimited.';
export const SKIRMESH_CHECK = 'Use Team Registry at Alpha, Bravo, Charlie and Foxtrot before each game, then switch all four to Medic Station for play. In a private test, check both colors through the switch, a respawn and a scoring action. Clear the test, register everyone again and verify all four spawns are ready. Keep all objectives and tag scans away from the spawns.';

const teamDrops = 'For each drop, select Checkpoint with no sub-mode, enable Loot Drop and set the matching Team Designator.';
const fourBoxKey = OBJECTIVES.map((name, index) => 'ABCD'[index] + ' = ' + name).join(', ') + '.';
const fourBoxCapture = 'Label the boxes A–D and start all four as neutral Capture Points. Use 1× value unless noted, 30-second stabilization, Delay First Capture on, 20% assist and Allow Medic off. Verify steady, flashing and neutral states.';
const clearCalls = 'Save the referee tally before clearing the score sheet. Confirm all four boxes are neutral.';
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
  {
    id: 'skirmesh-crosswire', name: 'Crosswire', kind: 'Linked control', icon: 'bolt', playtest: true,
    roles: ['A · Capture point', 'B · Capture point', 'C · Capture point', 'D · Capture point'],
    tags: 0, targets: 0,
    copy: 'Split your squad to link two boxes at once. The pairs change every five minutes.',
    area: fourBoxKey,
    play: 'Tap to capture a box or help a teammate finish a takeover. At minutes 5 and 15, link A with C and B with D. At 10 and 20, link A with D and B with C. At 25, link A with B and C with D.',
    win: 'At each call, earn one point per pair showing your steady color on both boxes. A neutral or flashing box breaks the link. The ref adds the five calls. The team with more points wins. A tie is a draw.',
    setup: fourBoxCapture + ' At 5, 10, 15, 20 and 25 minutes elapsed, record both pairs together. Use AC + BD, AD + BC, AC + BD, AD + BC, then AB + CD. Score both pairs independently. Ignore the Skirmesh hold totals.',
    reset: clearCalls,
  },
  {
    id: 'skirmesh-crown-jewel', name: 'Crown Jewel', kind: 'Weighted control', icon: 'flag', playtest: true,
    roles: ['A · Capture point', 'B · Capture point', 'C · Capture point', 'D · Crown Jewel'],
    tags: 0, targets: 0,
    copy: 'Fight for a high-value box or spread out to outscore it with the other three.',
    area: fourBoxKey + ' Field 2 is the Crown Jewel.',
    play: 'Tap your band to take a box. Teammates can help. The Crown Jewel normally earns double. Listen for its exact value at briefing. Only steady team colors earn hold points.',
    win: 'The higher Skirmesh team total for objective control at 25 minutes wins. Equal totals mean a draw.',
    setup: fourBoxCapture + ' Leave A, B and C at 1×. Set D to 2×. If unavailable, choose a supported multiplier above 1× and below 3×. Verify the relative scores over equal hold times and announce the value. If no suitable value works, skip this mode.',
    reset: 'Record both objective totals. Clear control and restore all four multipliers to 1×.',
  },
  {
    id: 'skirmesh-full-sweep', name: 'Full Sweep', kind: 'Collection race', icon: 'pin', playtest: true,
    roles: ['A · Collection', 'B · Collection', 'C · Collection', 'D · Collection'],
    tags: 0, targets: 0,
    copy: 'Every teammate can score at all four boxes. Help each other reach the ones you missed.',
    area: fourBoxKey + ' Start anywhere and visit the boxes in any order.',
    play: 'Hold your own wristband to the box for five seconds and wait for confirmation. Each box scores once per player. After a hit, respawn normally. Your confirmed collections still count.',
    win: 'Each verified collection earns one point for your team, up to four per player. Partial routes count. The team with more collections at 25 minutes wins. A tie is a draw.',
    setup: 'Use Collection at all four boxes. Set a five-second hold and turn Collection Limit on at 1 per player per box. Turn Reset, Pool, Add Respawn and Coin off. In a private test confirm one record per player per box, including after respawn. Try two players on one box and one player on two boxes. Verify that interrupted scans earn nothing and that both team totals can be checked.',
    reset: 'Record confirmed collections by team. Clear the collection history for the next game and verify a fresh scan can count again.',
  },
  {
    id: 'skirmesh-failsafe', name: 'Failsafe', kind: 'Bomb attack and defense', icon: 'target', playtest: true,
    roles: ['A · Conex site', 'B · Conex site', 'C · Field site', 'D · Field site'],
    tags: 0, targets: 0,
    copy: 'Detonate one Blue Conex site and one field site. Trade roles and beat the other team’s run.',
    area: fourBoxKey + ' Camo attacks for 10 minutes. After a five-minute reset, Solid attacks for 10 minutes.',
    play: 'Attackers use their wristbands to arm sites and protect the timers. Defenders can disarm them. Choose either Conex and either field site in any order. Only confirmed detonations before the leg horn count.',
    win: 'Earn one point for the Conexes and one for the field sites, at most two per attack. More points wins. If both teams score two, the team that completed both categories in less time wins. Matching times or any other tie mean a draw.',
    setup: 'Set all four sites to Bomb. Aim for 30 seconds to arm, 30 seconds to disarm and a two-minute fuse. Skip this mode unless the four sites work independently by wristband and play continues after a detonation. Track the first detonation in each category for each attack. Time each leg separately. Record elapsed time when both categories are complete.',
    reset: 'Between legs, save the first result, reset all four sites, switch attacking roles, re-register players and restore Medic Stations. After both legs, compare results and clear the sites.',
  },
  {
    id: 'skirmesh-switchback', name: 'Switchback', kind: 'Rotating control', icon: 'flag', playtest: true,
    roles: ['A · Capture point', 'B · Capture point', 'C · Capture point', 'D · Capture point'],
    tags: 0, targets: 0,
    copy: 'Defend the next scoring box or get ahead of the rotation. All four matter at the final horn.',
    area: fourBoxKey,
    play: 'Tap to capture any box at any time. Only A scores at minute 5, D at 10, B at 15 and C at 20. At minute 25, all four boxes score independently.',
    win: 'Each called box showing your steady color earns one point. Flashing and neutral boxes earn nothing. The higher referee tally wins. A tie is a draw.',
    setup: fourBoxCapture + ' Score A, D, B and C at 5, 10, 15 and 20 minutes elapsed, respectively. At 25 minutes record all four together. Use the eight possible points from the calls and ignore the Skirmesh hold totals.',
    reset: clearCalls,
  },
];

// The catalog describes the defaults. The briefing can move each objective independently for each round.
function placement(mode) {
  const defaults = defaultObjectives(mode.id);
  if (!mode.playtest || !defaults) return {};
  const points = objectivePoints(defaults);
  const locations = points.map(({ letter, name }) => letter + ' at ' + name).join(', ');
  const readers = points.map(({ letter, device }) => letter + ' (' + device + ')').join(', ');
  return {
    area: mode.area + ' The default sites are ' + locations + '. Check the briefing map for this round’s locations.',
    setup: 'Match the readers to ' + readers + '. Moving an objective on the briefing map changes this round only. Move the boxes and update their locations in Skirmesh separately. ' + mode.setup,
  };
}

// Only the four objective positions can take mission roles. Spawn boxes never enter that count.
export const SKIRMESH_MODES = missions.map(mode => ({
  ...mode,
  ...placement(mode),
  objectiveBoxes: mode.roles.filter(role => role !== 'Unused').length,
  stations: OBJECTIVES.map((name, index) => ({name, role: mode.roles[index]})),
}));
