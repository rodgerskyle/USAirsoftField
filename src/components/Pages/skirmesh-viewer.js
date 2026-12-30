// Only open an ID verified by the field-scoped server feed. Never pass on
// a supplied URL, page query, arbitrary mode identifier or untrusted field.
export const label = value => typeof value === 'string' && value.trim();
const validField = value => value === undefined || value === 530 || value === '530';
export const usaw = row => validField(row.fieldId) && validField(row.fieldID) &&
  (validField(row.field) || (row.field?.id != null && validField(row.field.id)));

export function currentGame(data) {
  if (!data || !usaw(data) || data.sync?.stale !== false ||
      !Number.isFinite(Date.parse(data.sync.asOf))) throw Error('Unavailable game status');
  const game = data.game;
  if (data.live === false && game === null) return null;
  if (data.live !== true || !game || !usaw(game) || game.private || game.isPrivate || game.isPublic === false ||
      (game.visibility !== undefined && game.visibility !== 'public') || !Number.isSafeInteger(game.id) || game.id < 1 ||
      !label(game.name) || typeof game.isPaused !== 'boolean' || !Number.isFinite(Date.parse(game.startTime)) ||
      !Array.isArray(game.teams) || !game.teams.every(team => label(team?.name) &&
        Number.isSafeInteger(team.players) && team.players >= 0 && /^#[a-f\d]{6}$/i.test(team.color))) {
    throw Error('Unavailable game');
  }
  return game;
}

export function readStatus(data, response) {
  const game = currentGame(data);
  const stamp = Date.parse(data.sync.asOf);
  const serverTime = Date.parse(data.serverNow ?? response.headers?.get('date'));
  const age = (Number.isFinite(serverTime) ? serverTime : Date.now()) - stamp;
  if (age < -60000 || age > 95000) throw Error('Expired');
  const lifetime = data.refreshSeconds === 20 ? 21000 : 91000;
  return {game, stamp, delay: Math.max(3000, lifetime - Math.max(0,age))};
}

// Public mode keys from the USAirsoft archive, independent of local briefing IDs.
// Unknown modes keep the final map and the field archive instead of guessing.
const modes = new Map([
  ['Capture the Flag',8139], ['The Enemy within',8140], ['Medic!',8141], ['Bottle Domination',8142],
  ['Flag Domination “Downtown”',8143], ['Flag Domination “Full Map”',8144], ['Battle Buddy',8146],
  ['Downed Pilot',8147], ['Interrogation',8148], ['Pilot Rescue',8149], ['Wolf',8150],
  ['General',8151], ['Team Death Match',8152], ['Sticky Bomb',8145], ['Countdown',8158], ['Ring the Bell - Operation Alamo',8160],
  ['Power Struggle',8173], ['Battle Flag',8175], ['Progressive Countdown',8177],
  ['Gridlock',8205], ['Dead Drop',8206], ['Ghost Run',8207], ['Last Reserves',8208],
  ['Vault Shift',8209], ['Shield Down',8210], ['Crosswire',8238], ['Crown Jewel',8239],
  ['Switchback',8240], ['Full Sweep',8241], ['Failsafe',8242],
]);
export const hasReplay = game => modes.has(game.name);

export function gameFrame(game, replay = false) {
  if (!Number.isSafeInteger(game.id) || game.id < 1 || !usaw(game)) throw Error('Invalid match');
  const mode = replay && modes.get(game.name);
  const frame = document.createElement('iframe');
  frame.title = 'USAW · ' + game.name + (mode ? ' match replay' : ' map and scores');
  frame.setAttribute('sandbox', 'allow-scripts allow-same-origin');
  // Open public games as a guest, even on a shared signed-in staff tablet.
  frame.setAttribute('credentialless', '');
  frame.setAttribute('allow', 'autoplay https://play.skirmesh.net; fullscreen https://play.skirmesh.net');
  frame.setAttribute('allowfullscreen', '');
  frame.setAttribute('referrerpolicy','no-referrer');
  frame.src = 'https://play.skirmesh.net/public/' + (mode
    ? 'past-games?field=530&gameMode=' + mode + '&gameID=' + game.id
    : 'live-games?gameid=' + game.id + '&layout=map&rosters=false&feed=false');
  return frame;
}
