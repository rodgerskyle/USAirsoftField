// Use the same decoder for a brief game-day alert and the loop it interrupts.
// Never load a second audio element when a sector changes on a single-player TV.
export function createTVStream({url, fail, playing, tryRegularTrack}) {
  const music = document.createElement('audio');
  music.loop = true;
  const offsets = new Map();
  let wanted = null, loaded, volume = 0, request = 0;
  let rampTimer, loadTimer, alert, afterHorn, closed = false;

  function setVolume(value) {
    try { music.volume = value; } catch { /* Some devices use hardware volume only. */ }
  }

  function fadeTo(target, seconds, done) {
    clearTimeout(rampTimer);
    const from = music.volume, ms = seconds * 1000, until = Date.now() + ms;
    function step() {
      const remaining = Math.min(ms, until - Date.now());
      if (remaining <= 0) {
        setVolume(target);
        if (done) done();
      } else {
        setVolume(target + (from - target) * remaining / ms);
        rampTimer = setTimeout(step, Math.min(40, remaining));
      }
    }
    step();
  }
  function fadeIn(seconds) {
    const lobby = wanted === 'rally-point' || wanted?.startsWith('holiday-');
    if (wanted) fadeTo(volume * (alert ? .79 : lobby ? .6 : .85), seconds);
  }
  function start() {
    const id = ++request;
    function failed(error) {
      if (!wanted || request !== id) return;
      if (alert) { resume(); return; }
      if (error?.name !== 'NotAllowedError' && tryRegularTrack?.(wanted)) return;
      sync(null, volume, 0);
      loaded = null;
      fail(error?.name === 'NotAllowedError' ? 'Playback blocked. Allow sound on this TV.'
        : music.error?.code === 3 ? 'This browser could not play the track.'
        : 'Track did not load. Check the TV connection.');
    }
    clearTimeout(loadTimer);
    function resume() {
      if (closed || request !== id || !alert) return;
      const next = afterHorn;
      alert = afterHorn = null;
      if (next && Date.now() - next.time < 3000) {
        cue(next.name, next.duration);
        return;
      }
      const song = wanted;
      wanted = null;
      sync(song, volume, .08);
    }
    loadTimer = setTimeout(failed, alert ? 1500 : 20000);
    music.onended = alert ? resume : null;
    music.onerror = failed;
    music.onplaying = () => {
      if (!wanted || request !== id) return;
      clearTimeout(loadTimer);
      if (alert) loadTimer = setTimeout(resume, alert.duration * 1000 + 600);
      playing(alert?.name);
      fadeIn(alert ? .01 : .55);
    };
    // Do not defer play until metadata arrives. It needs the Enable click.
    try {
      const result = music.play();
      if (result && result.catch) result.catch(failed);
    } catch (error) { failed(error); }
  }

  function cue(name, duration) {
    if (closed || !wanted) return;
    if (alert?.name === 'airhorn' && name !== 'airhorn') {
      afterHorn = {name, duration, time:Date.now()};
      return;
    }
    clearTimeout(rampTimer);
    if (loaded) offsets.set(loaded, music.currentTime);
    loaded = null;
    alert = {name, duration};
    music.loop = false;
    music.onloadedmetadata = null;
    music.src = url(name);
    setVolume(volume * .79);
    start();
  }

  function sync(name, level, fade) {
    if (closed) return;
    const previous = wanted;
    wanted = name;
    volume = level;
    if (!name) {
      ++request;
      clearTimeout(loadTimer);
      if (alert) { fade = Math.min(.06, fade); alert = afterHorn = null; }
      if (previous || !fade) fadeTo(0, fade, () => music.pause());
      return;
    }
    if (previous !== name) {
      if (afterHorn?.name.startsWith('holiday-')) afterHorn = null;
      if (alert?.name.startsWith('holiday-')) alert = null;
    }
    if (name === previous || alert) {
      fadeIn(.08);
      return;
    }
    clearTimeout(rampTimer);
    if (name === loaded && !music.paused && music.readyState >= 3) {
      // The map closed before the fade finished. No new playing event is due.
      playing();
      fadeIn(.8);
      return;
    }
    if (name !== loaded || music.error) {
      if (loaded) offsets.set(loaded, music.currentTime);
      loaded = name;
      music.loop = true;
      music.onloadedmetadata = () => {
        const offset = offsets.get(name);
        if (offset && loaded === name) {
          try { music.currentTime = offset; } catch { /* Nonseekable stream. */ }
        }
      };
      music.src = url(name);
    }
    setVolume(volume * .01);
    start();
  }

  return {
    sync, cue,
    destroy() {
      if (closed) return;
      sync(null, 0, 0);
      closed = true;
      music.onplaying = music.onloadedmetadata = music.onerror = music.onended = null;
      music.removeAttribute('src');
      music.load();
    },
  };
}
