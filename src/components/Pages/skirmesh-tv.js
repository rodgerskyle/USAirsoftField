import { gameFrame, readStatus } from './skirmesh-viewer.js';

// Mount outside the scaling score board. Only the field-scoped status endpoint
// selects a match. Skirmesh itself animates, scores and announces the game.
export function mountSkirmeshTV(host, endpoint, onActive) {
  let game, frame, shown, dismissed, timer, pending, covered = false, disposed = false;
  host.innerHTML = `<div class="uw-tv-strip">
    <strong></strong><span>For live audio, select Announcements in the map.</span>
    <button type="button">Show Barracks</button>
  </div>`;
  host.hidden = true;
  const title = host.querySelector('strong'), hint = host.querySelector('span');
  const toggle = host.querySelector('button');

  function paint() {
    const visible = !!game && !covered && !document.hidden && !disposed;
    const active = visible && game.id !== dismissed;
    host.hidden = !visible;
    host.classList.toggle('uw-tv-live',active);
    if (frame && (!active || shown !== game.id)) {
      frame.remove();
      frame = shown = null;
    }
    if (visible) {
      title.textContent = (game.isPaused ? 'Paused' : 'Live') + ' · ' + game.name;
      hint.hidden = !active;
      toggle.textContent = active ? 'Show Barracks' : 'Return to live map';
    }
    if (active && !frame) {
      frame = gameFrame(game);
      shown = game.id;
      host.append(frame);
    }
    if (active !== playing) {
      playing = active;
      onActive(active);
    }
  }
  let playing = false;
  toggle.onclick = () => {
    if (!game) return;
    dismissed = dismissed === game.id ? null : game.id;
    paint();
    toggle.focus();
  };

  async function check() {
    if (disposed || document.hidden || pending) return;
    clearTimeout(timer);
    const controller = pending = new AbortController();
    const timeout = setTimeout(() => controller.abort(),14000);
    let delay = 90000;
    try {
      const response = await fetch(endpoint,{credentials:'omit',redirect:'error',cache:'no-store',
        headers:{Accept:'application/json, application/vnd.usaw.tv+json'},signal:controller.signal});
      if (!response.ok) throw Error('Unavailable');
      const result = readStatus(await response.json(),response);
      if (pending !== controller) return;
      if (controller.signal.aborted) throw Error('Timeout');
      game = result.game;
      if (game && game.id !== dismissed) dismissed = null;
      delay = result.delay;
    } catch {
      if (pending === controller) game = null;
    } finally {
      clearTimeout(timeout);
      if (pending === controller) {
        pending = null;
        timer = setTimeout(check,delay);
        paint();
      }
    }
  }
  function stop() {
    clearTimeout(timer);
    pending?.abort();
    game = pending = null;
    paint();
  }
  function resume() { if (document.hidden) stop(); else void check(); }
  document.addEventListener('visibilitychange',resume);
  window.addEventListener('pagehide',stop);
  window.addEventListener('pageshow',resume);
  window.addEventListener('online',resume);
  void check();
  return {
    setCovered(value) {
      if (value === covered || disposed) return;
      covered = value;
      paint();
    },
    destroy() {
      disposed = true;
      document.removeEventListener('visibilitychange',resume);
      window.removeEventListener('pagehide',stop);
      window.removeEventListener('pageshow',resume);
      window.removeEventListener('online',resume);
      stop();
      toggle.onclick = null;
      host.replaceChildren();
    },
  };
}
