export const PATCH_DIFFICULTIES = Object.freeze([
  Object.freeze({ factor: 1, name: 'Fieldcraft' }),
  Object.freeze({ factor: 2, name: 'Specialist' }),
  Object.freeze({ factor: 3, name: 'Elite' }),
]);

const specialistPatches = new Set([
  'hidden-vip-extraction', 'blackout-protocol-grid-restoration',
  'sticky-bomb', 'three-bomb', 'power-struggle', 'squad-leader', 'field-steward',
  'rookie-mentor', 'interrogation', 'pilot-rescue', 'wolf', 'vip-rescue',
  'bomb-disarmament-bridge', 'multiple-bomb-disarmament', 'red-city-siege',
  'the-purge', 'pfrc', 'icbm-first-strike', 'sabotage', 'operation-airstrike',
  'broken-arrow', 'level-4-biohazard', 'operation-first-strike', 'detonation',
  'fuel-depot-demolition', 'progressive-countdown', 'blackout-protocol',
  'ribbon-flag', 'fallout', 'hvt', 'human-decoy', 'wrong-pocket', 'pocket-bbs',
  'ninja-warrior-50', 'hivefall-victor',
]);

const elitePatches = new Set([
  'skirmesh-gridlock', 'skirmesh-dead-drop', 'skirmesh-ghost-run',
  'skirmesh-last-reserves', 'skirmesh-vault-shift', 'skirmesh-shield-down',
  'skirmesh-crosswire', 'skirmesh-crown-jewel', 'skirmesh-full-sweep',
  'skirmesh-failsafe', 'skirmesh-switchback',
  'ambassador', 'player-of-the-month', 'community-builder', 'objective-mvp', 'buzzer-beater',
  'return-to-sender', 'second-wind', 'no-shots-fired', 'bayonet-100', 'heart-of-the-hive',
]);

export function patchDifficulty(badgeId) {
  if (elitePatches.has(badgeId)) return PATCH_DIFFICULTIES[2];
  if (specialistPatches.has(badgeId)) return PATCH_DIFFICULTIES[1];
  return PATCH_DIFFICULTIES[0];
}
