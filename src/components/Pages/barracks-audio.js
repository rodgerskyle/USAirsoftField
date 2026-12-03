import { createTVStream } from './tv-stream.js';

// The TV owns the mixer. A staff controller or a board preview never initializes audio.
const themes = {lobby:'rally-point', hive:'sector-rush', victory:'sector-rush'};
const effects = ['camo', 'solid', 'neutral', 'victor-camo', 'victor-solid'];
const volumeKey = 'usaw:tv:volume';

// The website rewrites .mp3 URLs to HTML. Its build wraps the original
// bytes in JSON for same-origin decoding. The Companion serves MP3 directly.
function unpack(base64) {
  const raw = atob(base64), bytes = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; ++i) bytes[i] = raw.charCodeAt(i);
  return bytes.buffer;
}

export function mountBarracksAudio(host, hostname = window.location.hostname) {
  const fieldSite = /^(www\.)?usairsoftfield\.com$/i.test(hostname);
  const url = name => (fieldSite ? 'https://app.usairsoftfield.com' : '') +
    '/assets/usaw-' + name + '.mp3';
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'usaw-game-day-link';
  const volume = document.createElement('input');
  volume.type = 'range';
  volume.min = '1';
  volume.max = '100';
  volume.value = '40';
  volume.setAttribute('aria-label', 'TV volume');
  try {
    const saved = Number(localStorage.getItem(volumeKey));
    if (saved >= 1 && saved <= 100) volume.value = String(saved);
  } catch { /* Storage is optional on kiosk browsers. */ }
  const status = document.createElement('span');
  status.setAttribute('role', 'status');
  const preview = document.createElement('button');
  preview.type = 'button';
  preview.className = button.className;
  preview.title = 'Hear a sector capture on this TV without changing the board';
  host.append(button, volume, status, preview);

  let scene = 'lobby', enabled = false, destroyed = false, away = false;
  let context, master, musicBus, music, effect, pendingCue;
  let retry = false, stream, issue = '', track, started = false;
  // Never launch a second native player. Some TVs stop the first even
  // before the second starts. Only fall back to music alone if mixing fails.
  let useStream = false, nextTest = 'camo', cuesReady = false, cuesFailed = false;
  let activation = 0;
  const buffers = new Map();
  const offsets = new Map();
  const abort = new AbortController();

  function audible() {
    return enabled && !destroyed && !away && document.visibilityState !== 'hidden' &&
      scene !== 'briefing' && (Boolean(stream) || context?.state === 'running');
  }

  function needsResume() {
    return enabled && context && context.state !== 'running';
  }

  function controls() {
    if (retry) button.textContent = 'Retry sound';
    else if (needsResume()) button.textContent = 'Resume sound';
    else button.textContent = enabled ? 'Mute sound' : 'Enable sound';
    volume.hidden = !enabled;
    status.textContent = enabled && scene === 'briefing' ? 'Paused for briefing' :
      retry ? issue : !audible() ? '' : !started ? 'Loading sound…' :
      (scene === 'lobby' ? 'Playing Rally Point' : 'Playing Sector Rush') +
      (stream ? ' · Music only' : effect ? ' + ' + effect.label : '');
    preview.hidden = !started || !audible() || Boolean(stream) || scene === 'victory';
    preview.disabled = (!cuesReady && !cuesFailed) || Boolean(effect && !effect.test);
    preview.textContent = cuesFailed ? 'Reload effects' : !cuesReady ? 'Loading effects…' :
      nextTest === 'camo' ? 'Test Camo' : 'Test Solid';
  }

  function ramp(node, value, seconds) {
    const now = context.currentTime;
    const gain = node.gain;
    const start = gain.value;
    gain.cancelScheduledValues(now);
    gain.setValueAtTime(start, now);
    if (seconds) gain.linearRampToValueAtTime(value, now + seconds);
    else gain.setValueAtTime(value, now);
  }

  function decode(name) {
    if (!buffers.has(name)) {
      const path = fieldSite ? '/assets/usaw-' + name + '.json' : url(name);
      const result = fetch(path, {signal:abort.signal})
        .then(response => {
          if (!response.ok || /text\/html/i.test(response.headers?.get('content-type'))) throw Error('Audio unavailable');
          return fieldSite ? response.json().then(unpack) : response.arrayBuffer();
        })
        .then(bytes => new Promise((resolve, reject) => {
          // Older TVs implement callback-only decodeAudioData.
          const task = context.decodeAudioData(bytes, resolve, reject);
          if (task && task.then) task.then(resolve, reject);
        }))
        .catch(error => { buffers.delete(name); throw error; });
      buffers.set(name, result);
    }
    return buffers.get(name);
  }

  async function warmCues() {
    cuesFailed = false;
    controls();
    try {
      await Promise.all(effects.map(decode));
      cuesReady = true;
    } catch {
      cuesFailed = true;
    }
    if (!destroyed) controls();
  }

  function play(buffer, bus, loop, offset) {
    const source = context.createBufferSource();
    const level = context.createGain();
    source.buffer = buffer;
    source.loop = loop;
    source.connect(level);
    level.connect(bus);
    level.gain.value = 0;
    const voice = {source, level, start:context.currentTime - offset};
    source.onended = () => {
      source.disconnect();
      level.disconnect();
      if (effect === voice) {
        effect = null;
        ramp(musicBus, 1, .5);
        controls();
      }
    };
    source.start(0, offset);
    return voice;
  }

  function stop(voice, seconds) {
    ramp(voice.level, 0, seconds);
    voice.source.stop(context.currentTime + seconds);
  }

  function clearCue() {
    pendingCue = null;
    if (!effect) return;
    stop(effect, .06);
    effect = null;
    ramp(musicBus, 1, .4);
    controls();
  }

  async function cue(name, test = false) {
    if (destroyed) return;
    if (name === null) {
      // A sector correction can arrive as the winners' circle takes over.
      if (scene === 'hive') clearCue();
      return;
    }
    if (stream || !audible() || !effects.includes(name)) return;
    const victory = name.startsWith('victor-');
    if (test ? (scene === 'victory' || (effect && !effect.test)) :
      scene !== (victory ? 'victory' : 'hive')) return;
    clearCue();
    const reveal = {time:performance.now()};
    pendingCue = reveal;
    try {
      const buffer = await decode(name);
      const elapsed = (performance.now() - reveal.time) / 1000;
      // Never queue a stale sound behind a download, a map, or a newer reveal.
      if (!audible() || pendingCue !== reveal || elapsed > .35) return;
      effect = play(buffer, master, false, elapsed);
      effect.test = test;
      effect.label = victory ? 'Victory' : name.charAt(0).toUpperCase() + name.slice(1);
      if (test) nextTest = name === 'camo' ? 'solid' : 'camo';
      controls();
      ramp(effect.level, .79, .012);
      ramp(musicBus, victory ? .34 : .46, .09);
    } catch {
      if (!destroyed && pendingCue === reveal) { cuesFailed = true; controls(); }
    }
  }

  preview.onclick = () => {
    if (preview.hidden || preview.disabled) return;
    if (cuesFailed) warmCues();
    else cue(nextTest, true);
  };

  async function sync() {
    if (destroyed) return;
    const name = audible() ? themes[scene] : null;
    if (track !== name) { started = false; track = name; }
    controls();
    const fade = !enabled ? .1 : scene === 'briefing' ? .62 : .8;
    const hidden = away || document.visibilityState === 'hidden' || needsResume();
    if (stream) {
      stream.sync(name, volume.value / 100, hidden ? 0 : fade);
      return;
    }
    if (!master) return;
    ramp(master, name ? volume.value / 100 : 0, hidden ? 0 : name ? .12 : fade);
    if (!name) clearCue();
    if (music?.name === name) return;
    if (music) {
      const seconds = hidden ? 0 : fade;
      offsets.set(music.name, (context.currentTime + seconds - music.start) % music.source.buffer.duration);
      stop(music, seconds);
      music = null;
    }
    if (!name) return;
    try {
      const buffer = await decode(name);
      if (useStream || !audible() || themes[scene] !== name || music) return;
      music = play(buffer, musicBus, true, offsets.get(name) || 0);
      music.name = name;
      // Retain the current loop through briefings, but release the other
      // decoded theme on track changes to save roughly 50 MB on a TV.
      buffers.delete(name === themes.lobby ? themes.hive : themes.lobby);
      started = true;
      controls();
      ramp(music.level, name === themes.lobby ? .6 : .85, 1.2);
    } catch {
      if (!useStream && audible() && themes[scene] === name) fallback();
    }
  }

  function releaseContext() {
    if (!context) return;
    context.onstatechange = null;
    master?.disconnect();
    if (context.close) Promise.resolve(context.close()).catch(() => {});
    context = master = musicBus = music = effect = pendingCue = null;
    buffers.clear();
    abort.abort();
  }

  function fallback() {
    if (destroyed || !enabled || useStream) return;
    useStream = true;
    releaseContext();
    soundFailed('Mixer unavailable. Retry for music only.');
  }

  function soundFailed(reason) {
    if (destroyed) return;
    issue = reason;
    enabled = false;
    retry = true;
    sync();
  }

  button.onclick = async () => {
    const attempt = ++activation;
    retry = false;
    enabled = !enabled || Boolean(needsResume());
    controls();
    if (!enabled) { sync(); return; }
    try {
      const AudioEngine = window.AudioContext || window.webkitAudioContext;
      if (useStream || !AudioEngine) {
        useStream = true;
        if (!stream) stream = createTVStream({
          url, fail:soundFailed, playing:() => { started = true; controls(); },
        });
        sync(); // Native play must run synchronously in the remote's click.
        return;
      }
      if (!context) {
        context = new AudioEngine();
        master = context.createGain();
        master.gain.value = 0;
        master.connect(context.destination);
        musicBus = context.createGain();
        musicBus.connect(master);
        context.onstatechange = sync;
      }
      // Resume inside the click, even if the briefing is currently silent.
      await context.resume();
      if (attempt !== activation || !enabled || destroyed || useStream) return;
      sync();
      warmCues();
    } catch {
      if (attempt !== activation || destroyed) return;
      if (useStream) soundFailed('This browser could not start audio.');
      else fallback();
    }
  };
  volume.oninput = () => {
    if (stream) sync();
    else if (audible()) ramp(master, volume.value / 100, .08);
    try { localStorage.setItem(volumeKey, volume.value); } catch { /* Optional. */ }
  };

  const pageHide = () => { away = true; sync(); };
  const pageShow = () => { away = false; sync(); };
  document.addEventListener('visibilitychange', sync);
  window.addEventListener('pagehide', pageHide);
  window.addEventListener('pageshow', pageShow);
  controls();

  return {
    setScene(next) {
      if (destroyed || scene === next) return;
      clearCue();
      scene = next;
      sync();
    },
    cue: name => cue(name),
    destroy() {
      if (destroyed) return;
      destroyed = true;
      abort.abort();
      buffers.clear();
      document.removeEventListener('visibilitychange', sync);
      window.removeEventListener('pagehide', pageHide);
      window.removeEventListener('pageshow', pageShow);
      stream?.destroy();
      releaseContext();
      host.replaceChildren();
    },
  };
}
