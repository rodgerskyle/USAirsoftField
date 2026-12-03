// The field website rewrites MP3 paths to HTML. Serve the original bytes
// as same-origin JSON strings so Web Audio can mix the tracks and cues.
const fs = require('fs');
const path = require('path');
const source = path.join(__dirname, '..', 'public', 'assets');
const out = path.resolve(process.env.BUILD_PATH || 'build', 'assets');
const names = ['rally-point', 'sector-rush', 'camo', 'solid', 'neutral', 'victor-camo', 'victor-solid'];

fs.mkdirSync(out, { recursive: true });
for (const name of names) {
  const audio = fs.readFileSync(path.join(source, `usaw-${name}.mp3`));
  fs.writeFileSync(path.join(out, `usaw-${name}.json`), JSON.stringify(audio.toString('base64')));
}
