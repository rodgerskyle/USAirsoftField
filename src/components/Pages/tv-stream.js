// Reuse the gesture-authorized music player. Native streaming avoids holding
// two fully decoded, multi-minute themes in a TV browser's memory.
export function createTVStream({url, fail, playing}) {
  const music = document.createElement('audio');
  const effect = document.createElement('audio');
  music.loop = true;
  const offsets = new Map();
  let wanted = null, loaded, volume = 0, duck = 1, request = 0;
  let rampTimer, loadTimer, cueTimer, reveal, musicOnly = false, closed = false;

  function setVolume(player, value) {
    try { player.volume = value; } catch { /* Some devices use hardware volume only. */ }
  }

  function fadeTo(target, seconds, done) {
    clearTimeout(rampTimer);
    const from = music.volume, ms = seconds * 1000, until = Date.now() + ms;
    function step() {
      const remaining = Math.min(ms, until - Date.now());
      if (remaining <= 0) {
        setVolume(music, target);
        if (done) done();
      } else {
        setVolume(music, target + (from - target) * remaining / ms);
        rampTimer = setTimeout(step, Math.min(40, remaining));
      }
    }
    step();
  }
  function mix(seconds) {
    if (wanted) fadeTo(volume * duck * (wanted === 'rally-point' ? .6 : .85), seconds);
  }
  function clearCue() {
    if (!reveal) return;
    reveal = null;
    clearTimeout(cueTimer);
    effect.onplaying = effect.onended = effect.onerror = null;
    effect.pause();
    duck = 1;
    mix(.4);
  }
  function play(player, rejected) {
    try {
      const result = player.play();
      if (result && result.catch) result.catch(rejected);
    } catch (error) { rejected(error); }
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
      mix(1.2);
    };
    // Do not defer play until metadata arrives. It needs the Enable click.
    play(music, failed);
  }
  music.onpause = () => {
    // Some TVs allow just one active decoder. Keep the soundtrack running.
    if (wanted && reveal && music.paused) {
      musicOnly = true;
      clearCue();
      start();
    }
  };

  function sync(name, level, fade) {
    if (closed) return;
    const previous = wanted;
    wanted = name;
    volume = level;
    if (!name) {
      ++request;
      clearTimeout(loadTimer);
      clearCue();
      if (previous || !fade) fadeTo(0, fade, () => music.pause());
      return;
    }
    if (name === previous) {
      if (reveal) setVolume(effect, .79 * volume);
      mix(.08);
      return;
    }
    clearCue();
    clearTimeout(rampTimer);
    if (name === loaded && !music.paused && music.readyState >= 3) {
      // The map closed before the fade finished. No new playing event is due.
      playing();
      mix(.8);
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
    setVolume(music, volume * .01);
    start();
  }

  function cue(name) {
    clearCue();
    if (!name || closed || musicOnly || wanted !== 'sector-rush') return;
    const token = {time: Date.now()};
    reveal = token;
    const end = () => { if (reveal === token) clearCue(); };
    effect.src = url(name);
    effect.onended = effect.onerror = end;
    effect.onplaying = () => {
      if (reveal !== token) return;
      const elapsed = (Date.now() - token.time) / 1000;
      if (elapsed > .35) { end(); return; }
      effect.onplaying = null;
      clearTimeout(cueTimer);
      cueTimer = setTimeout(end, 8000);
      if (elapsed > .08) {
        try { effect.currentTime = elapsed; } catch { /* Nonseekable stream. */ }
      }
      duck = name.startsWith('victor-') ? .34 : .46;
      mix(.09);
    };
    setVolume(effect, .79 * volume);
    cueTimer = setTimeout(end, 350);
    play(effect, end);
  }

  return {
    sync, cue,
    destroy() {
      if (closed) return;
      sync(null, 0, 0);
      closed = true;
      music.onplaying = music.onloadedmetadata = music.onerror = music.onpause = null;
      for (const player of [music, effect]) {
        player.removeAttribute('src');
        player.load();
      }
    },
  };
}
