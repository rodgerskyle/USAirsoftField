// The field website rewrites MP3 paths to HTML. Serve the original bytes
// as same-origin JSON strings so Web Audio can mix the tracks and cues.
const fs = require('fs');
const path = require('path');
const source = path.join(__dirname, '..', 'public', 'assets');
const out = path.resolve(process.env.BUILD_PATH || 'build', 'assets');
const names = ['rally-point', 'sector-rush', 'camo', 'solid', 'neutral', 'victor-camo', 'victor-solid'];
// The board downloads only the selected pair. Package both loops and short cues
// beside the regular tracks so playback never depends on cross-site MP3 access.
for (const file of fs.readdirSync(source)) {
  const match = /^usaw-(holiday-[a-z0-9-]+)\.mp3$/.exec(file);
  if (match) names.push(match[1]);
}

fs.mkdirSync(out, { recursive: true });
for (const name of names) {
  const audio = fs.readFileSync(path.join(source, `usaw-${name}.mp3`));
  fs.writeFileSync(path.join(out, `usaw-${name}.json`), JSON.stringify(audio.toString('base64')));
}

// Use the same wrapper for the spectator callouts. Keep the master recording
// in one place alongside the player, outside the public MP3 rewrite.
const calls = fs.readFileSync(path.join(__dirname, '..', 'src', 'components', 'Pages', 'skirmesh-calls.mp3'));
fs.writeFileSync(path.join(out, 'usaw-skirmesh-calls.json'), JSON.stringify(calls.toString('base64')));
