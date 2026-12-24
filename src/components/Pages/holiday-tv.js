import { holidayThemes } from './holiday-themes.js';

// Only predefined themes enter this markup, never board or player strings.
export function holidayRibbon(theme) {
  const title = theme.id === 'christmas' ? 'Merry Christmas' : theme.name;
  return `<div class="hol-ribbon hol-${theme.id}${theme.quiet ? ' hol-remembrance' : ''}" data-hol-ribbon>
    <img class="hol-trim" src="/assets/usaw-trim-${theme.id}.webp" alt="" aria-hidden="true" draggable="false">
    <div class="hol-wordmark"><strong>${title}</strong><span>${theme.label}</span></div>
  </div>`;
}

export function mountHolidayTV(root, sound) {
  let current = null;
  function update(id) {
    const theme = holidayThemes.find(t => t.id === id) || null;
    if (theme === current) return;
    root.querySelector('[data-hol-ribbon]')?.remove();
    if (theme) {
      root.dataset.holiday = theme.id;
      root.style.setProperty('--hol-main', theme.main);
      root.style.setProperty('--hol-alt', theme.alt);
      // Keep the border at screen size while the board fits the space below it.
      root.insertAdjacentHTML('afterbegin', holidayRibbon(theme));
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
