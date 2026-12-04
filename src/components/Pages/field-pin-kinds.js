// Coordinates are fractions of the base map. Optional locations can have a name,
// a pin, or both. An FOB marker identifies a candidate site, never team ownership.
export const pinKinds = [
  { key: 'briefing', label: 'Briefing', letter: 'B', color: '#ffc675', location: 'briefingLocation' },
  { key: 'camo', label: 'Camo respawn', letter: 'C', color: '#ffdf50', location: 'camoSpawn' },
  { key: 'solid', label: 'Solid respawn', letter: 'S', color: '#72bcff', location: 'solidSpawn' },
  { key: 'camoSecondary', label: 'Camo secondary respawn', letter: 'C2', color: '#ffdf50' },
  { key: 'solidSecondary', label: 'Solid secondary respawn', letter: 'S2', color: '#72bcff' },
  ...[1, 2, 3, 4].map(i => ({ key: 'fob' + i, label: 'Possible FOB ' + i, letter: 'F' + i, color: '#a9f0d4' })),
];

export const pinGroups = [
  { title: 'Briefing & primary respawns', kinds: pinKinds.slice(0, 3) },
  { title: 'Secondary respawns', kinds: pinKinds.slice(3, 5) },
  { title: 'Possible FOB sites', hint: 'Either team can claim a site with a FOB flag. These pins do not show control.', kinds: pinKinds.slice(5) },
];

const unit = v => Number.isFinite(v) && v >= 0 && v <= 1;
export const isMapPoint = p => unit(p?.x) && unit(p?.y);

export function readMapPins(pins) {
  const clean = {};
  for (const { key, location } of pinKinds) {
    const value = pins?.[key];
    const label = !location && typeof value?.label === 'string' && value.label.trim().slice(0, 100);
    if (isMapPoint(value)) clean[key] = { x: value.x, y: value.y };
    if (label) clean[key] = { ...clean[key], label };
  }
  return clean;
}
