// Recorded USAW callouts, never audio captured at the field. A single decoded
// file avoids network latency and lets the playhead cancel every pending cue.
const cues = {
  on:[0,1.55], camo:[1.95,.6], solid:[2.95,.65], capture:[4,1.3], lost:[5.7,1.5],
  armed:[7.6,1], disarmed:[9,1.2], detonation:[10.6,1], task:[12,1.1],
  loot:[13.5,1.2], destroyed:[15.1,1.35], assist:[16.85,.75], update:[20,1.4],
  complete:[21.8,1.25],
};
const words = new Map([
  ['CAPTURE COMPLETE','capture'], ['LOST CONTROL','lost'], ['ARM BOMB','armed'],
  ['DISARM BOMB','disarmed'], ['DETONATION EVENT','detonation'], ['TASK COMPLETE','task'],
  ['LOOT RECOVERY','loot'], ['TARGET DESTROYED','destroyed'], ['ASSIST','assist'],
]);
export function replayAnnouncer(button,url,notice) {
  const Context = window.AudioContext || window.webkitAudioContext;
  let audio, buffer, pending, enabled = false, disposed = false;
  const sources = new Set();
  function stop() {
    for (const source of sources) {
      source.onended = null;
      source.stop();
      source.disconnect();
    }
    sources.clear();
  }
  function speak(...keys) {
    if (!enabled || !buffer || sources.size || disposed) return;
    let when = audio.currentTime;
    for (const key of keys) {
      if (!key) continue;
      const [start,length] = cues[key];
      const source = audio.createBufferSource();
      source.buffer = buffer;
      source.connect(audio.destination);
      sources.add(source);
      source.onended = () => { sources.delete(source); source.disconnect(); };
      source.start(when,start,length);
      when += length + .045;
    }
  }
  function mute() {
    enabled = false;
    button.textContent = 'Audio off';
    button.setAttribute('aria-pressed','false');
    stop();
  }
  if (!Context) {
    button.disabled = true;
    button.textContent = 'Audio unavailable';
    notice.textContent = 'This browser cannot play callouts. Select an action to jump to it.';
  }
  button.onclick = async () => {
    if (enabled) return mute();
    if (pending || disposed) return;
    const request = pending = new AbortController();
    const timer = setTimeout(() => request.abort(),12000);
    button.disabled = true;
    button.textContent = 'Loading audio…';
    try {
      audio ??= new Context();
      await audio.resume();
      if (!buffer) {
        const result = await fetch(url,{credentials:'omit',signal:request.signal});
        if (!result.ok || /text\/html/i.test(result.headers?.get('content-type'))) throw Error('Audio unavailable');
        // The website CDN serves the app shell for MP3 paths. Decode the
        // same-origin build wrapper just as the Barracks TV mixer does.
        const bytes = url.endsWith('.json')
          ? Uint8Array.from(window.atob(await result.json()),ch => ch.charCodeAt(0)).buffer
          : await result.arrayBuffer();
        buffer = await audio.decodeAudioData(bytes);
        if (buffer.duration < 23.05) throw Error('Incomplete audio');
      }
      if (disposed || document.hidden || request.signal.aborted) return;
      enabled = true;
      button.setAttribute('aria-pressed','true');
      button.textContent = 'Audio on';
      notice.textContent = 'USAW calls out key actions. Select any action to jump to it. Only known field locations are marked.';
      speak('on');
    } catch {
      if (!disposed && !request.signal.aborted) {
        buffer = null;
        notice.textContent = 'Callouts could not play. Check your connection and try Audio again.';
      }
    } finally {
      clearTimeout(timer);
      if (!enabled) mute();
      pending = null;
      button.disabled = false;
    }
  };
  return {
    silence() { pending?.abort(); stop(); },
    announce(event) {
      if (!event) return speak('complete');
      const side = event.team?.toLowerCase();
      speak(side === 'camo' || side === 'solid' ? side : null,words.get(event.action) || 'update');
    },
    destroy() {
      disposed = true;
      pending?.abort();
      mute();
      button.onclick = null;
      audio?.close().catch(() => {});
    },
  };
}
