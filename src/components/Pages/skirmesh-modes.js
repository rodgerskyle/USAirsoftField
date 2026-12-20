// Shared by the USAW game guides. These are field rules and proposed settings.
// Box numbers refer to placement labels. Tag numbers are reusable kit labels, never hardware IDs.
export const SKIRMESH_CHECK_IN = 'Before every round, tap your wristband at box 1 for Camo (yellow) or box 2 for Solid (blue). Check the color before leaving HQ.';
export const SKIRMESH_RESPAWN = 'Unlimited returns at your own HQ. Call your hit, drop any carried prop in place and return to the spawn line before rejoining.';
export const SKIRMESH_CHECK = 'Reserve 1 at Alpha HQ and 2 at Foxtrot HQ for team registration. Match colors to the briefing. Exclude unused devices, test both teams and every scoring action, then clear the test round. Register everyone again for live play.';

export const SKIRMESH_MODES = [
  {
    id: 'skirmesh-gridlock', name: 'Gridlock', kind: 'Territory control', icon: 'flag',
    boxes: 8, tags: 0, targets: 0,
    copy: 'Six stations score at once. Split up and keep as many lit in your color as you can.',
    play: 'Hold your band to a station to start a takeover. Teammates can tap to help. A flashing station earns no hold points until its lights settle on one color.',
    win: 'The higher Skirmesh team score at the 25-minute horn wins. Equal points mean a draw.',
    area: 'Bravo, Charlie, Bridge, Battlefield, Red Container and Hive Frontage. Bravo and Charlie are objectives for this round. Respawn only at HQ.',
    setup: 'Set boxes 3–8 to Capture Point in the order listed. Use 1× value, 30-second stabilization, Delay First Capture on, 20% assist and Allow Medic off. Start all six neutral.',
    reset: 'Record the final team totals. Clear control and confirm all six stations are neutral.',
  },
  {
    id: 'skirmesh-dead-drop', name: 'Dead Drop', kind: 'Loot race', icon: 'kit',
    boxes: 4, tags: 24, targets: 0,
    copy: 'Recover 24 supply packs from four caches. Each pack can score only once.',
    play: 'Carry one pack at a time. Scan its tag at your team’s drop box and hand the accepted pack to the ref. If hit, leave the pack where you fell. Either side can recover it.',
    win: 'Each accepted delivery is worth 300 loot points. Most loot points wins when all 24 are banked or time expires. A tie is a draw.',
    area: 'Camo banks at Bravo and Solid at Charlie. Find six packs each at Bridge, Battlefield, Red Container and Hive Frontage.',
    setup: 'Set 3 and 4 to Checkpoint with no sub-mode. Enable Loot Drop and set Team Designator to Camo at Bravo and Solid at Charlie. Enroll tags 01–24 as Loot, 300 points each, use limit 1. Verify a second scan cannot score.',
    reset: 'Check the ref’s accepted packs against the loot log. Recover all 24, restore one use per tag and restock six per cache.',
  },
  {
    id: 'skirmesh-ghost-run', name: 'Ghost Run', kind: 'Checkpoint mission', icon: 'pin',
    boxes: 8, tags: 0, targets: 0,
    copy: 'Get a mission at your team’s start, visit three checkpoints and make it out through the Hive.',
    play: 'Tap in at your entry box. Use that same band at Bridge, Battlefield and Red Container in any order, then scan out at Hive Frontage. Your 20-minute mission clock keeps running on the walk back from a hit. Return to entry after a finish or timeout to start another run.',
    win: 'Each confirmed mission finish counts once. The ref totals Mission Complete events by team at 25 minutes. More finishes wins. Equal totals draw. Partial routes earn nothing.',
    area: 'Camo starts at Bravo and Solid at Charlie. Both sides share the three checkpoints and the exit.',
    setup: 'Use Checkpoint with Missions. Make 3 and 4 Entry, 5–7 Task and 8 Exit. Set a 20-minute timeout and require three tasks. Use Max Repeatable to limit repeat credit. Test a duplicate task, three different stops and an early exit. If repeat scans count, a ref checks the three distinct stops before credit.',
    reset: 'Save completion totals and start a fresh mission session. Check that each test band needs a new entry scan.',
  },
  {
    id: 'skirmesh-last-reserves', name: 'Last Reserves', kind: 'Medic supply run', icon: 'heart',
    boxes: 8, tags: 8, targets: 0,
    copy: 'Every respawn costs your team a ticket. Recover medical packs to keep your side in the fight.',
    play: 'A live player may bring one pack to their own medic box. Scan the tag and surrender the pack to the ref for four extra returns. Drop it on a hit. Either side can recover it. Capture the four field stations with your wristband.',
    win: 'At the horn the ref counts one point per fully held station. Flashing stations score zero. Most stations wins and a tie is a draw. Unspent tickets have no point value.',
    respawn: 'Use Bravo for Camo or Charlie for Solid. Check in until red, wait two minutes, then scan for all green and go. If the pool runs out, wait for a resupply. If no teammates remain in play, your side stays out. Do not scan again after green.',
    area: 'Bravo and Charlie are medic stations. Bridge, Battlefield, Red Container and Hive Frontage each have a control point and two medical packs.',
    setup: 'Set 3 and 4 to Medic Station with Limit and Pool on, two minutes to medic and equal starting pools of two returns per player on the smaller side. Verify separate team balances. Set 5–8 to Capture Point with Allow Medic off. Tags 33–40 use Field Medic, Add Respawns 4, use limit 1.',
    reset: 'Collect eight packs, reset their uses, restore equal pools and clear all four stations. Verify one pack adds four returns only to its own side.',
  },
  {
    id: 'skirmesh-vault-shift', name: 'Vault Shift', kind: 'Reversible loot', icon: 'bolt',
    boxes: 8, tags: 8, targets: 0,
    copy: 'Eight data drives can change hands. Decide whether to defend your vault or steal from theirs.',
    play: 'Carry one drive at a time. Scan its tag at your own vault, then leave it on the marked rack. Opponents can take banked drives. Credit changes sides only after the next accepted vault scan. Drop a drive on a hit.',
    win: 'Each drive gives its last credited team 300 points. A repeat deposit by the same team adds nothing. The ref compares Unique Loot totals at the horn. Equal totals draw.',
    area: 'Camo’s vault is at Bravo and Solid’s at Charlie. Bridge, Battlefield, Red Container and Hive Frontage each start with two drives. A station must show your steady color before you can take a starting drive there.',
    setup: 'Set 3 and 4 to Checkpoint with no sub-mode, Loot Drop on and the matching Team Designator. Set 5–8 at Bridge, Battlefield, Red Container and Hive Frontage to Capture Point. Keep Transfer Loot off on those four points. Enroll 25–32 as Unique Loot at 300 points each. Refs enforce the pickup rule and count loot separately from capture points.',
    reset: 'Recover all eight drives and clear possession. Test a transfer between vaults and verify that the first team loses the same amount the second gains.',
  },
  {
    id: 'skirmesh-shield-down', name: 'Shield Down', kind: 'Target finale', icon: 'target',
    boxes: 6, tags: 0, targets: 1,
    copy: 'Win the opening fight for three relays to earn a ten-minute attack on the Hive’s shield.',
    play: 'Capture the relays with your band. At minute 15 the ref calls the team holding more steady lights as attackers. Stop scanning relays. Only attackers may hit the marked target after the ref opens the lane. Defenders protect it until time runs out.',
    win: 'If relay control is tied at minute 15, the higher Skirmesh score gets the attack. If still tied, the round is a draw. Attackers win when the target reaches zero and its linked box confirms destruction before the horn. Otherwise defenders win.',
    area: 'Bridge, Battlefield and Red Container are the relays. The single target and its paired box sit at Hive Frontage. Only the target face is in play.',
    setup: 'Exclude 3 and 4. Set 5–7 to equal Capture Points. At 8 use a Checkpoint and a Targeting Node at the same location. Enable Link with Check-in Node and Detonate Objective. Set HP and max HP to 100, healing off and Disable Inert Period on. The ref keeps the target inactive and the lane closed until the attack call.',
    reset: 'Restore the linked box, reset the target to 100 HP and confirm both are ready. Keep the target inactive for the next opening phase. Clear the three relays.',
  },
];
