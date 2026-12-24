import { holidayThemes } from './holiday-themes.js';
import { holidayArt } from './holiday-art.js';

// Lights hang from two arcs to the right of the title, clear of the round clock.
function christmasGarland() {
  const colors = ['#ff6965','#fff0ad','#6affac','#94daff'];
  const bulbs = Array.from({length:16}, (_,i) => {
    const n = (i % 8 + .5) / 8;
    const x = 12.5 + i * 25, y = 4 + 90 * n * (1-n);
    return `<g transform="translate(${x} ${y}) rotate(${i % 2 ? 13 : -13})" fill="${colors[i%4]}">
      <path d="M0 0v6" stroke="#cedbcd" stroke-width="2.5"/>
      <circle r="9" cy="11" opacity=".18"/><ellipse cy="11" rx="4" ry="6"/>
    </g>`;
  }).join('');
  return `<svg class="hol-lights" viewBox="0 0 400 52" aria-hidden="true">
    <path d="M0 4Q100 49 200 4Q300 49 400 4" fill="none" stroke="#99cfad" stroke-width="1.6"/>${bulbs}</svg>`;
}

// Only predefined themes enter this markup, never board or player strings.
export function holidayRibbon(theme) {
  const art = holidayArt(theme.id);
  const christmas = theme.id === 'christmas';
  return `<div class="hol-ribbon${christmas ? ' hol-christmas' : ''}${theme.quiet ? ' hol-remembrance' : ''}" data-hol-ribbon>
    <div class="hol-crest" aria-hidden="true">${art}</div>
    <div class="hol-wordmark"><strong>${christmas ? 'Merry Christmas' : theme.name}</strong><span>${theme.label}</span></div>
    <div class="hol-watermark" aria-hidden="true">${art}</div>
    ${christmas ? christmasGarland() : '<div class="hol-bars" aria-hidden="true"></div>'}
  </div>`;
}

export function mountHolidayTV(root, sound) {
  let current = null;
  function update(id) {
    const theme = holidayThemes.find(t => t.id === id) || null;
    if (theme === current) return;
    const content = root.querySelector('.tv-frame-content');
    if (theme && !content) return;
    content?.querySelector('[data-hol-ribbon]')?.remove();
    if (theme) {
      root.dataset.holiday = theme.id;
      root.style.setProperty('--hol-main', theme.main);
      root.style.setProperty('--hol-alt', theme.alt);
      content.insertAdjacentHTML('afterbegin', holidayRibbon(theme));
    } else {
      delete root.dataset.holiday;
      root.style.removeProperty('--hol-main');
      root.style.removeProperty('--hol-alt');
    }
    current = theme;
    sound?.setHoliday?.(theme);
  }
  return { update, destroy() { update('standard'); } };
}
