// Shared presentation for the private staff preview and the remote Barracks TV.
const teamNames = {camo:['Camo', 'Yellow'], solid:['Solid', 'Blue']};
const hasTeam = team => Object.prototype.hasOwnProperty.call(teamNames, team);
const patchPath = '/assets/badges/hivefall-victor.webp';
const lastShowKey = 'usaw:hivefall-tv:last-show';

function loadStyles(assetOrigin) {
  if (document.querySelector('link[data-hivefall-display-css]')) return;
  const sheet = document.createElement('link');
  sheet.rel = 'stylesheet';
  sheet.href = assetOrigin + '/hivefall-display.css';
  sheet.dataset.hivefallDisplayCss = '';
  document.head.append(sheet);
}

function setPhoto(screen, url) {
  const portrait = screen.querySelector('.hf-photo');
  if (!url) {
    portrait.removeAttribute('src');
    screen.classList.remove('hf-has-photo');
    return;
  }
  // Keep the crest visible while the phone photo loads or if the picture is unavailable.
  portrait.onload = () => screen.classList.add('hf-has-photo');
  portrait.onerror = () => screen.classList.remove('hf-has-photo');
  portrait.src = url;
}

export function renderHivefallDisplay({team, photoUrl}, {animate = true, assetOrigin = ''} = {}) {
  if (!hasTeam(team)) throw new Error('Choose Camo or Solid.');
  loadStyles(assetOrigin);
  const patch = assetOrigin + patchPath;
  const [name, color] = teamNames[team];
  const screen = document.createElement('section');
  screen.className = 'hf-screen hf-' + team + (animate ? ' hf-animate' : '');
  screen.setAttribute('aria-label', 'Operation Hivefall winners’ circle: ' + name + ', ' + color + ' team.');
  screen.innerHTML = `
    <div class="hf-panel-seams" aria-hidden="true"></div>
    <div class="hf-frame">
      <header class="hf-mast"><span class="hf-operation"><i class="hf-insignia" aria-hidden="true"></i>Operation <b>Hivefall</b></span><span class="hf-circle">Winners’ Circle</span></header>
      <div class="hf-results">
        <div class="hf-verdict">
          <p class="hf-citation">The Hive belongs to</p>
          <h2 class="hf-team-name">${name}</h2>
          <div class="hf-team-color"><i aria-hidden="true"></i>${color} team</div>
        </div>
        <div class="hf-portrait">
          <div class="hf-orbit" aria-hidden="true"></div>
          <img class="hf-award" src="${patch}" alt="Hivefall Victor embroidered event patch" width="640" height="640">
          <figure class="hf-photo-frame"><img class="hf-photo" alt="${name} team winners"></figure>
        </div>
      </div>
      <footer class="hf-signature"><span>US Airsoft World</span><i aria-hidden="true"></i></footer>
    </div>
    ${animate ? `<div class="hf-opening" aria-hidden="true"><div class="hf-stage-light"></div><div class="hf-aperture hf-insignia"></div>
      <div class="hf-shock hf-shock-a"></div><div class="hf-shock hf-shock-b"></div>
      <div class="hf-sparks"></div><img class="hf-opening-patch" src="${patch}" alt=""></div>` : ''}`;
  setPhoto(screen, photoUrl);
  return screen;
}

export function mountHivefallTV(container, {request, resolvePhoto = path => path, onActiveChange, onCue, assetOrigin = ''} = {}) {
  if (!container) return {refresh() {}, destroy() {}};
  container.hidden = true;
  container.classList.add('hf-tv-host');
  let pending, ended = false, currentId = null, currentPhoto = null, revision = -1;
  function reset() {
    const wasActive = currentId !== null;
    currentId = currentPhoto = null;
    container.hidden = true;
    container.textContent = '';
    if (wasActive) onActiveChange?.(false);
  }
  async function refresh() {
    if (ended || pending || document.visibilityState === 'hidden') return;
    const controller = new AbortController();
    pending = controller;
    const timeout = setTimeout(() => controller.abort(), 8000);
    try {
      const state = await request({signal:controller.signal});
      if (ended || controller.signal.aborted || !Number.isSafeInteger(state?.revision) ||
          state.revision < revision || typeof state.active !== 'boolean') return;
      if (!state.active) {
        revision = state.revision;
        if (currentId !== null) reset();
        return;
      }
      if (!hasTeam(state.team) || typeof state.showId !== 'string' || !state.showId) return;
      const url = state.photoUrl ? resolvePhoto(state.photoUrl) : null;
      revision = state.revision;
      if (state.showId === currentId) {
        if (currentPhoto !== url) setPhoto(container.firstElementChild, url);
      } else {
        let animate = true;
        try {
          animate = sessionStorage.getItem(lastShowKey) !== state.showId;
          sessionStorage.setItem(lastShowKey, state.showId);
        } catch { /* Some kiosk browsers disable session storage. */ }
        const scene = renderHivefallDisplay({team:state.team, photoUrl:url}, {animate,assetOrigin});
        container.textContent = '';
        container.appendChild(scene);
        container.hidden = false;
        if (currentId === null) onActiveChange?.(true);
        currentId = state.showId;
        if (animate) onCue?.('victor-' + state.team);
      }
      currentPhoto = url;
    } catch { /* A transient disconnect holds the last confirmed screen. */ }
    finally { clearTimeout(timeout); if (pending === controller) pending = null; }
  }
  // Only TVs poll this endpoint. A local staff preview never opens a connection.
  const interval = setInterval(refresh, 4000);
  document.addEventListener('visibilitychange', refresh);
  window.addEventListener('online', refresh);
  refresh();
  return {refresh, destroy() {
    ended = true;
    clearInterval(interval);
    pending?.abort();
    document.removeEventListener('visibilitychange', refresh);
    window.removeEventListener('online', refresh);
    reset();
  }};
}
