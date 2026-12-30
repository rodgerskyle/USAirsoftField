import { createTVStream } from './tv-stream.js';

// The TV owns the mixer. A staff controller or a board preview never initializes audio.
const themes = {lobby:'rally-point', hive:'sector-rush', victory:'sector-rush'};
const gameDay = {
  airhorn: {label:'Airhorn', duration:2.4},
  patch: {label:'Patch', duration:3.6},
  'round-camo': {label:'Camo Victory', duration:7.7},
  'round-solid': {label:'Solid Victory', duration:7.7},
};
const alertTests = Object.keys(gameDay);
const soundTests = ['camo', 'solid', ...alertTests];
const effects = [...soundTests, 'neutral', 'victor-camo', 'victor-solid'];
const label = name => gameDay[name]?.label ||
  (name.startsWith('victor-') ? 'Victory' : name.charAt(0).toUpperCase() + name.slice(1));
const holidayAsset = name => typeof name === 'string' && /^holiday-[a-z0-9][a-z0-9-]{0,63}$/.test(name);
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
  preview.title = 'Cycle through sound checks on this TV without changing the board or scores';
  host.append(button, volume, status, preview);

  let scene = 'lobby', enabled = false, destroyed = false, away = false;
  let context, master, musicBus, music, effect, pendingCue, horn, pendingHorn, nativeCue;
  let retry = false, stream, issue = '', track, started = false;
  // Never launch a second native player. Some TVs stop the first even
  // before the second starts. In that case, only game-day alerts interrupt music.
  let useStream = false, nextTest = 'camo', cuesReady = false, cuesFailed = false;
  let activation = 0;
  let holiday = null, holidayFx = null, holidayTrackFailed = false, holidayFxFailed = false;
  const lobbyTrack = () => holidayTrackFailed ? themes.lobby : holiday?.music || themes.lobby;
  const song = () => scene === 'lobby' ? lobbyTrack() : themes[scene];
  const cueLabel = name => holidayAsset(name) || (name === 'patch' && holiday && scene === 'lobby')
    ? (holiday?.id === 'christmas' ? 'Christmas bells' : 'Holiday patch') : label(name);
  function firstTest() {
    return holiday && scene === 'lobby' ? 'patch' : stream ? 'airhorn' : 'camo';
  }
  const buffers = new Map();
  const offsets = new Map();
  const abort = new AbortController();

  const pausedForMap = () => scene === 'briefing' || scene === 'skirmesh';
  function audible() {
    return enabled && !destroyed && !away && document.visibilityState !== 'hidden' &&
      !pausedForMap() && (Boolean(stream) || context?.state === 'running');
  }

  function needsResume() {
    return enabled && context && context.state !== 'running';
  }

  function controls() {
    if (retry) button.textContent = 'Retry sound';
    else if (needsResume()) button.textContent = 'Resume sound';
    else button.textContent = enabled ? 'Mute sound' : 'Enable sound';
    volume.hidden = !enabled;
    status.textContent = enabled && scene === 'skirmesh' ? 'Paused for Skirmesh' :
      enabled && scene === 'briefing' ? 'Paused for briefing' :
      retry ? issue : !audible() ? '' : !started ? 'Loading sound…' :
      stream && nativeCue ? 'Playing ' + cueLabel(nativeCue) :
      (scene === 'lobby' ? 'Playing ' + (lobbyTrack() === themes.lobby ? 'Rally Point' : holiday.track) : 'Playing Sector Rush') +
      (stream ? ' · Single player' : horn ? ' + Airhorn' : effect ? ' + ' + effect.label : '');
    status.title = stream ? 'Alerts briefly pause music. Sector sounds need a browser with Web Audio.' : '';
    preview.hidden = !started || !audible() || scene === 'victory';
    const seasonal = !stream && holiday && scene === 'lobby';
    const loadingFx = !stream && (!cuesReady || (seasonal && !holidayFx));
    const reloadFx = !stream && (cuesFailed || (seasonal && holidayFxFailed));
    preview.disabled = (!reloadFx && loadingFx) ||
      Boolean(nativeCue || horn || (effect && !effect.test));
    preview.textContent = reloadFx ? 'Reload effects' :
      loadingFx ? 'Loading effects…' : 'Test ' + cueLabel(nextTest);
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
      // Keep holiday playback on the same origin as the regular game-day mixer.
      const path = fieldSite ? '/assets/usaw-' + name + '.json' : url(name);
      const result = fetch(path, {signal:abort.signal, credentials:'omit'})
        .then(response => {
          if (!response.ok || /text\/html/i.test(response.headers?.get('content-type'))) throw Error('Audio unavailable');
          return fieldSite ? response.json().then(unpack) : response.arrayBuffer();
        })
        .then(bytes => new Promise((resolve, reject) => {
          // Older TVs implement callback-only decodeAudioData.
          const task = context.decodeAudioData(bytes, resolve, reject);
          if (task && task.then) task.then(resolve, reject);
        }))
        .catch(error => { if (buffers.get(name) === result) buffers.delete(name); throw error; });
      buffers.set(name, result);
    }
    return buffers.get(name);
  }

  // Keep only the selected accent. Never hold a victory or a patch for a
  // holiday download: the ordinary cue is ready if the accent isn't.
  async function warmHoliday() {
    if (!context || !holiday || holidayFx || scene !== 'lobby' || !audible()) return;
    const selected = holiday;
    holidayFxFailed = false;
    try {
      const buffer = await decode(selected.effect);
      if (context && holiday === selected && !destroyed) holidayFx = buffer;
    } catch {
      if (context && holiday === selected && !destroyed) holidayFxFailed = true;
    }
    if (!destroyed && holiday === selected) controls();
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

  // A timer always cuts through, even as a patch or victory animation starts.
  // Keep the animation's soundtrack in time and restore it after the horn.
  function mix(seconds) {
    if (effect) ramp(effect.level, horn ? .29 : .79, seconds);
    ramp(musicBus, horn ? .19 : effect ? effect.musicLevel : 1, seconds);
    controls();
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
      if (effect === voice || horn === voice) {
        if (effect === voice) effect = null;
        if (horn === voice) horn = null;
        mix(.45);
      }
    };
    source.start(0, offset);
    return voice;
  }

  function stop(voice, seconds) {
    ramp(voice.level, 0, seconds);
    voice.source.stop(context.currentTime + seconds);
    if (voice.accent) voice.accent.source.stop(context.currentTime + seconds);
  }

  function clearCue() {
    pendingCue = null;
    if (!effect) return;
    stop(effect, .06);
    effect = null;
    mix(.4);
  }

  function clearHorn() {
    pendingHorn = null;
    if (!horn) return;
    stop(horn, .06);
    horn = null;
    mix(.4);
  }

  async function cue(name, test = false) {
    if (destroyed) return;
    if (name === null) {
      // A sector correction can arrive as the winners' circle takes over.
      if (scene === 'hive' && !gameDay[pendingCue?.name]) clearCue();
      return;
    }
    if (!audible() || !effects.includes(name)) return;
    const victory = name.startsWith('victor-');
    const timer = name === 'airhorn';
    if (test ? (scene === 'victory' || (effect && !effect.test)) :
      gameDay[name] ? (!timer && scene === 'victory') :
      scene !== (victory ? 'victory' : 'hive')) return;
    if (test) {
      const tests = stream ? alertTests : soundTests;
      nextTest = tests[(tests.indexOf(name) + 1) % tests.length];
    }
    const seasonal = scene === 'lobby' && holiday;
    const patch = seasonal && name === 'patch';
    if (stream) {
      // One decoder cannot overlay an accent on a team victory.
      if (patch) stream.cue(seasonal.effect, 2.5);
      else if (gameDay[name]) stream.cue(name, gameDay[name].duration);
      return;
    }
    const reveal = {name, time:performance.now()};
    if (timer) { clearHorn(); pendingHorn = reveal; }
    else { clearCue(); pendingCue = reveal; }
    try {
      const accent = seasonal && holidayFx;
      const buffer = patch && accent ? accent : await decode(name);
      const elapsed = (performance.now() - reveal.time) / 1000;
      // Never queue a stale sound behind a download, a map, or a newer reveal.
      if (!audible() || (timer ? pendingHorn : pendingCue) !== reveal || elapsed > .35) return;
      if (timer) {
        horn = play(buffer, master, false, 0);
        ramp(horn.level, .79, .012);
      } else {
        effect = play(buffer, master, false, elapsed);
        effect.test = test;
        effect.label = patch && accent ? cueLabel(name) : label(name);
        if (accent && (name.startsWith('round-') || (test && (name === 'camo' || name === 'solid')))) {
          // Use the same gain bus so the horn ducks both sounds together.
          effect.accent = play(accent, effect.level, false, elapsed);
          ramp(effect.accent.level, .42, .016);
        }
        effect.musicLevel = name.startsWith('round-') ? .20 : victory ? .34 : .46;
      }
      mix(.024);
    } catch {
      if (!destroyed && (timer ? pendingHorn : pendingCue) === reveal) { cuesFailed = true; controls(); }
    }
  }

  preview.onclick = () => {
    if (preview.hidden || preview.disabled) return;
    if (!stream && (cuesFailed || (holidayFxFailed && scene === 'lobby'))) {
      warmHoliday();
      warmCues();
    } else cue(nextTest, true);
  };

  async function sync() {
    if (destroyed) return;
    const name = audible() ? song() : null;
    if (track !== name) { started = false; track = name; }
    controls();
    const fade = !enabled ? .1 : pausedForMap() ? .62 : .8;
    const hidden = away || document.visibilityState === 'hidden' || needsResume();
    if (stream) {
      stream.sync(name, volume.value / 100, hidden ? 0 : fade);
      return;
    }
    if (!master) return;
    ramp(master, name ? volume.value / 100 : 0, hidden ? 0 : name ? .12 : fade);
    if (!name) { clearCue(); clearHorn(); }
    if (name) warmHoliday();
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
      if (useStream || !audible() || song() !== name || music) return;
      music = play(buffer, musicBus, true, offsets.get(name) || 0);
      music.name = name;
      // Retain the current loop through briefings, but release the other
      // decoded theme on track changes to save roughly 50 MB on a TV.
      buffers.delete(name === lobbyTrack() ? themes.hive : lobbyTrack());
      started = true;
      controls();
      ramp(music.level, name === lobbyTrack() ? .6 : .85, 1.2);
    } catch {
      if (!useStream && audible() && song() === name && !tryRegularTrack(name)) fallback();
    }
  }

  // A missing holiday loop must not disable the round horn or tear down the mixer.
  function tryRegularTrack(name) {
    if (!holidayAsset(name) || name !== song() || !audible()) return false;
    holidayTrackFailed = true;
    sync();
    return true;
  }

  function releaseContext() {
    if (!context) return;
    context.onstatechange = null;
    master?.disconnect();
    if (context.close) Promise.resolve(context.close()).catch(() => {});
    context = master = musicBus = music = effect = pendingCue = horn = pendingHorn = null;
    holidayFx = null;
    buffers.clear();
    abort.abort();
  }

  function fallback() {
    if (destroyed || !enabled || useStream) return;
    useStream = true;
    releaseContext();
    soundFailed('Mixer unavailable. Retry with one audio player.');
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
    holidayTrackFailed = false;
    try {
      const AudioEngine = window.AudioContext || window.webkitAudioContext;
      if (useStream || !AudioEngine) {
        useStream = true;
        if (!stream) {
          stream = createTVStream({
            url, fail:soundFailed, tryRegularTrack,
            playing:name => { nativeCue = name; started = true; controls(); },
          });
          nextTest = firstTest();
        }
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
    setHoliday(theme) {
      if (destroyed) return;
      const next = holidayAsset(theme?.music) && holidayAsset(theme?.effect) ? theme : null;
      if (holiday?.music === next?.music && holiday?.effect === next?.effect &&
          holiday?.track === next?.track) return;
      if (holiday?.music !== next?.music) buffers.delete(lobbyTrack());
      if (holiday?.effect !== next?.effect) {
        if (holiday) buffers.delete(holiday.effect);
        holidayFx = null;
        holidayFxFailed = false;
        if (scene === 'lobby') clearCue();
      }
      holiday = next;
      holidayTrackFailed = false;
      if (scene === 'lobby') {
        nextTest = firstTest();
        sync();
      }
    },
    setScene(next) {
      if (destroyed || scene === next) return;
      clearCue();
      scene = next;
      nextTest = firstTest();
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
