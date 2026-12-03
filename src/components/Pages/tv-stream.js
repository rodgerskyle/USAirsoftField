// Music-only fallback for browsers without a working mixer. Reuse one native
// player so selecting a sector can never steal the TV's only audio decoder.
export function createTVStream({url, fail, playing}) {
  const music = document.createElement('audio');
  music.loop = true;
  const offsets = new Map();
  let wanted = null, loaded, volume = 0, request = 0;
  let rampTimer, loadTimer, closed = false;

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
    if (wanted) fadeTo(volume * (wanted === 'rally-point' ? .6 : .85), seconds);
  }
  function start() {
    const id = ++request;
    function failed(error) {
      if (!wanted || request !== id) return;
      sync(null, volume, 0);
      loaded = null;
      fail(error?.name === 'NotAllowedError' ? 'Playback blocked. Allow sound on this TV.'
        : music.error?.code === 3 ? 'This browser could not play the track.'
        : 'Track did not load. Check the TV connection.');
    }
    clearTimeout(loadTimer);
    loadTimer = setTimeout(failed, 20000);
    music.onerror = failed;
    music.onplaying = () => {
      if (!wanted || request !== id) return;
      clearTimeout(loadTimer);
      playing();
      fadeIn(1.2);
    };
    // Do not defer play until metadata arrives. It needs the Enable click.
    try {
      const result = music.play();
      if (result && result.catch) result.catch(failed);
    } catch (error) { failed(error); }
  }

  function sync(name, level, fade) {
    if (closed) return;
    const previous = wanted;
    wanted = name;
    volume = level;
    if (!name) {
      ++request;
      clearTimeout(loadTimer);
      if (previous || !fade) fadeTo(0, fade, () => music.pause());
      return;
    }
    if (name === previous) {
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
    sync,
    destroy() {
      if (closed) return;
      sync(null, 0, 0);
      closed = true;
      music.onplaying = music.onloadedmetadata = music.onerror = null;
      music.removeAttribute('src');
      music.load();
    },
  };
}
