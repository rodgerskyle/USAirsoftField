import { replayAnnouncer } from './skirmesh-announcer.js';
import { fieldLandmarks } from './skirmesh-layouts.js';

const time = ms => Math.floor(ms/60000) + ':' + String(Math.floor(ms/1000)%60).padStart(2,'0');
const describe = event => [event.team, event.action.toLowerCase(), event.location].filter(Boolean).join(' · ');
const normalize = name => name.replace(/^\d+ /,'').trim().toLowerCase();
const safeText = text => typeof text === 'string' && text.trim() && text.length <= 128;

function timeline(data, game, duration) {
  const teams = new Map(game.teams.map(t => [t.name,t.color]));
  const landmarks = new Map();
  for (const marker of fieldLandmarks) {
    const key = normalize(marker.name);
    landmarks.set(key,landmarks.has(key) ? null : marker);
  }
  if (!duration || data?.id !== game.id || !Array.isArray(data.events) || !data.events.length ||
      data.events.length > 100000) throw Error('No game events');
  return data.events.map((event,i) => {
    if (!event || !Number.isSafeInteger(event.ms) || event.ms < 0 || event.ms > duration ||
        (i && event.ms < data.events[i-1].ms) || !safeText(event.action) ||
        (event.team !== null && !teams.has(event.team)) ||
        (event.location !== null && !safeText(event.location))) throw Error('Invalid event');
    const marker = event.location ? landmarks.get(normalize(event.location)) : null;
    return {...event, marker, color:teams.get(event.team) || '#ffffff'};
  });
}

// Local narration is an alternative to the official replay. The same clock
// drives the event list, map and voice. No inferred scores or player paths.
export function mountActionReplay(root, game, endpoint, mapImage, audioUrl) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(),14000);
  let disposed = false, cleanup;
  const duration = Date.parse(game.endTime) - Date.parse(game.startTime);
  root.innerHTML = '<p class="uw-note" role="status">Loading saved USAW actions…</p>';
  async function load() {
    try {
      const url = new URL('replay?id=' + game.id, endpoint);
      const response = await fetch(url.href,{credentials:'omit',redirect:'error',cache:'no-store',
        headers:{Accept:'application/json'},signal:controller.signal});
      if (!response.ok) throw Error('Unavailable');
      const events = timeline(await response.json(),game,duration);
      if (disposed || controller.signal.aborted) throw Error('Stopped');
      cleanup = controls(root,events,duration,mapImage,audioUrl);
    } catch {
      if (!disposed) root.textContent = 'No USAW action track is available for this game. Select Skirmesh to see its map and scores.';
    } finally {
      clearTimeout(timer);
    }
  }
  void load();
  return () => {
    disposed = true;
    clearTimeout(timer);
    controller.abort();
    cleanup?.();
    root.replaceChildren();
  };
}

function controls(root, events, duration, image, audioUrl) {
  root.innerHTML = `
    <div class="uw-transport">
      <button type="button" class="uw-play">Play</button>
      <span class="uw-stamp"></span>
      <input type="range" aria-label="Match position" min="0" step="1" value="0">
      <select aria-label="Playback speed"><option value=".5">½×</option><option selected value="1">1×</option><option value="2">2×</option><option value="5">5×</option></select>
      <button type="button" class="uw-voice" aria-pressed="false">Audio off</button>
    </div>
    <div class="uw-stage">
      <div class="uw-field"><img alt="USAW Modern Field Map" draggable="false"><div class="uw-pins"></div></div>
      <div class="uw-track">
        <div class="uw-steps">
          <button type="button" aria-label="Previous action">‹</button><strong></strong>
          <button type="button" aria-label="Next action">›</button>
        </div>
        <div class="uw-feed" aria-label="Match actions" role="group"></div>
      </div>
    </div>
    <p class="uw-note">USAW calls out key actions. Select an action to jump to it. Only known field locations are marked.</p>`;
  const q = selector => root.querySelector(selector);
  q('img').src = image;
  const slider = q('input'), play = q('.uw-play'), stamp = q('.uw-stamp'), speed = q('select');
  const pins = q('.uw-pins'), feed = q('.uw-feed'), voice = q('.uw-voice'), count = q('.uw-steps strong');
  const [prev,next] = root.querySelectorAll('.uw-steps button');
  const announcer = replayAnnouncer(voice,audioUrl,q('.uw-note'));
  let index = -2, position = 0, started, animation = null;
  slider.max = String(duration);

  function paintEvents() {
    count.textContent = (index + 1) + ' of ' + events.length;
    prev.disabled = index < 0;
    next.disabled = index === events.length - 1;
    // Rebuild just the visible slice. Scrubbing backwards must not leave
    // a future marker or future ownership on the map.
    const dots = new Map();
    for (let i = index; i >= 0 && position - events[i].ms < 4500; i--) {
      const event = events[i], marker = event.marker;
      if (!marker || dots.has(marker.id)) continue;
      const dot = document.createElement('button');
      dot.type = 'button';
      dot.setAttribute('aria-label',describe(event) + ' at ' + time(event.ms));
      dot.title = describe(event);
      dot.style.left = marker.x / 30 + '%';
      dot.style.top = (marker.y / 1688 * 100) + '%';
      dot.style.background = event.color;
      dot.style.color = event.color;
      dot.dataset.until = String(event.ms + 4500);
      dot.onclick = () => jump(i);
      dots.set(marker.id,dot);
    }
    pins.replaceChildren(...dots.values());
    const from = Math.max(0,Math.min(index - 2, events.length - 5));
    const focus = feed.contains(document.activeElement);
    const rows = events.slice(from,from + 5).map((event,offset) => {
      const row = document.createElement('button');
      row.type = 'button';
      row.style.borderLeftColor = event.color;
      row.textContent = time(event.ms) + ' · ' + describe(event);
      row.setAttribute('aria-current',String(from + offset === index));
      row.onclick = () => jump(from + offset);
      return row;
    });
    feed.replaceChildren(...rows);
    if (focus) feed.querySelector('[aria-current=true]')?.focus({preventScroll:true});
  }

  function draw(ms, exact, announce = false) {
    position = Math.max(0,Math.min(ms,duration));
    slider.value = String(Math.floor(position));
    const label = time(position) + ' / ' + time(duration);
    if (stamp.textContent !== label) {
      stamp.textContent = label;
      slider.setAttribute('aria-valuetext',label);
    }
    // Binary search keeps a long round responsive, even on mobile.
    let lo = 0, hi = events.length;
    while (lo < hi) {
      const mid = (lo + hi) >>> 1;
      if (events[mid].ms <= position) lo = mid + 1;
      else hi = mid;
    }
    const current = exact ?? (lo - 1);
    if (current !== index || !announce) {
      if (announce) {
        for (let i = current; i > index; i--) {
          const event = events[i];
          if (!event || /RESPAWN|VISITED|ASSIST/.test(event.action)) continue;
          announcer.announce(event);
          break;
        }
      }
      index = current;
      paintEvents();
    } else {
      for (const dot of Array.from(pins.children)) if (+dot.dataset.until <= position) dot.remove();
    }
  }
  function pause() {
    if (animation !== null) window.cancelAnimationFrame(animation);
    animation = null;
    play.textContent = position >= duration ? 'Restart' : 'Play';
    announcer.silence();
  }
  function tick(now) {
    const elapsed = Math.max(0,now - started);
    started = now;
    draw(position + elapsed * Number(speed.value),undefined,true);
    if (position >= duration) { pause(); announcer.announce(null); }
    else animation = window.requestAnimationFrame(tick);
  }
  function jump(i) {
    pause();
    draw(i < 0 ? 0 : events[i].ms,i);
    play.textContent = position >= duration ? 'Restart' : 'Play';
  }
  play.onclick = () => {
    if (animation !== null) return pause();
    if (position >= duration) draw(0);
    play.textContent = 'Pause';
    started = window.performance.now();
    animation = window.requestAnimationFrame(tick);
  };
  slider.oninput = () => {
    announcer.silence();
    draw(Number(slider.value));
    started = window.performance.now();
    if (animation === null) play.textContent = position >= duration ? 'Restart' : 'Play';
  };
  prev.onclick = () => jump(index-1);
  next.onclick = () => jump(index+1);
  const visibility = () => { if (document.hidden) pause(); };
  document.addEventListener('visibilitychange',visibility);
  window.addEventListener('pagehide',pause);
  draw(0);
  return () => {
    pause();
    announcer.destroy();
    document.removeEventListener('visibilitychange',visibility);
    window.removeEventListener('pagehide',pause);
  };
}
