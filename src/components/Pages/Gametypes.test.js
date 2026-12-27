import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { HelmetProvider } from 'react-helmet-async';
import { MemoryRouter } from 'react-router-dom';
import Gametypes, { gameModeIds, gameModeNames } from './Gametypes';
import { SKIRMESH_MODES, SKIRMESH_CHECK_IN, SKIRMESH_RESPAWN, SKIRMESH_CHECK } from './skirmesh-modes';
import { SKIRMESH_ROUND_MISSIONS } from './skirmesh-round-rules';

const fieldModes = [
  'The Enemy within', 'Medic!', 'Bottle Domination', 'Flag Domination “Downtown”',
  'Flag Domination “Full Map”', 'Sticky Bomb', 'Capture the Flag', 'Battle Buddy', 'Downed Pilot',
  'Interrogation', 'Pilot Rescue', 'Wolf', 'General', 'Team Death Match', 'VIP Rescue',
  'Bomb Disarmament “Bridge”', 'Multiple Bomb Disarmament', 'Red City Siege', 'The Purge',
  'Countdown', 'P.F.R.C. “Pod Fired Rocket Cluster”', 'Ring the Bell - Operation Alamo',
  'ICBM “First Strike”', 'Demolition', 'Sabotage', 'Operation Airstrike', 'Broken Arrow',
  'Level 4 Biohazard', 'Operation First Strike', 'Detonation', 'Zombie Attack', 'Money Bag',
  'Fuel Depot “Demolition”',
];
const additionalModes = [
  '3 Flag', 'Power Struggle', '3 Bomb', 'Battle Flag', 'Scrambled Eggs', 'Progressive Countdown',
  'Downtown 2-Flag', 'Light Domination', 'Power Rush', 'Blackout Protocol', 'Six Flag', 'Center Flag',
  'Operation Hivefall',
];
const playtestModes = [
  'Horseshoes and Hand Grenades', 'Warm-Up Team Death Match', 'Flag Procurement', 'Fondle the Cone',
  'King of the Flag', 'Ribbon Flag', 'Icy Killers', 'Hidden VIP Extraction', 'Search and Destroy',
  'Fallout', 'HVT', 'Amoeba', 'Blackout Protocol: Grid Restoration',
];

const legacyModes = [...fieldModes, ...additionalModes, ...playtestModes];
const skirmeshNames = SKIRMESH_MODES.map(mode => mode.name);

function show(path = '/information/gametypes') {
  return render(
    <MemoryRouter initialEntries={[path]} future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
      <HelmetProvider><Gametypes /></HelmetProvider>
    </MemoryRouter>
  );
}

test('the first 59 modes keep their numbers and each new Skirmesh mode has a unique tab and score entry', () => {
  show();
  const names = [...legacyModes, ...skirmeshNames];
  const tabs = screen.getAllByRole('tab');
  expect(SKIRMESH_MODES).toHaveLength(11);
  expect(gameModeIds.size).toBe(70);
  expect(new Set(gameModeNames).size).toBe(70);
  expect(screen.getByRole('status')).toHaveTextContent('70 modes found');
  expect(tabs.map(tab => tab.textContent)).toEqual(names);
  expect(tabs[0]).toHaveAttribute('aria-selected', 'true');
  const panelIds = tabs.map(tab => tab.getAttribute('aria-controls'));
  expect(new Set(panelIds).size).toBe(names.length);
  tabs.forEach((tab, index) => {
    const panel = document.getElementById(tab.getAttribute('aria-controls'));
    if (index >= legacyModes.length) {
      const mode = SKIRMESH_MODES[index - legacyModes.length];
      expect(gameModeIds.has(mode.id)).toBe(true);
      expect(gameModeNames).toContain(mode.name);
      expect(panel).toHaveTextContent('Skirmesh · #' + (index + 1));
      return;
    }
    expect(panel.querySelector('ol.ol-rules').start).toBe(index + 1);
    if (index >= fieldModes.length) {
      const rows = Array.from(panel.querySelectorAll('.li-content-rules > ul > li'), row => row.textContent.split(' – '));
      expect(rows.map(([label]) => label)).toEqual(['General Information', 'The Goal', 'Respawn/HQ', 'Needs', 'Game Time', 'Area of play', 'Review overall']);
      expect(rows.every(([, text]) => text?.trim())).toBe(true);
    }
    if (playtestModes.includes(names[index])) {
      const info = Array.from(panel.querySelectorAll('ul > li')).find(item => /general information/i.test(item.textContent));
      expect(info).toHaveTextContent(/staff playtest/i);
    }
  });
});

test('aliases find the right format and clearing an empty search restores the list and focus', () => {
  show();
  const field = screen.getByRole('searchbox', { name: 'Find a game mode' });
  for (const [alias, title] of [['TTCS Center Flag', 'Center Flag'], ['Destroy the Source', 'Search and Destroy']]) {
    fireEvent.change(field, { target: { value: alias } });
    expect(screen.getByRole('status')).toHaveTextContent('1 mode found');
    expect(screen.getByRole('tab', { name: title })).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByRole('tabpanel')).toHaveTextContent(title);
  }
  fireEvent.change(field, { target: { value: 'no-such-format-999' } });
  expect(screen.getByRole('status')).toHaveTextContent('0 modes found');
  expect(screen.queryByRole('tabpanel')).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Clear' }));
  expect(field).toHaveFocus();
  expect(field).toHaveValue('');
  expect(screen.getByRole('status')).toHaveTextContent('70 modes found');
});

test('Skirmesh is a separate set with a single original Sticky Bomb and searchable equipment', () => {
  show();
  const search = screen.getByRole('searchbox');
  fireEvent.change(search, { target: { value: 'skirmesh' } });
  expect(screen.getByRole('status')).toHaveTextContent('12 modes found');
  fireEvent.click(screen.getByRole('button', { name: 'Skirmesh' }));
  expect(search).toHaveValue('');
  expect(screen.getAllByRole('tab').map(tab => tab.textContent)).toEqual([...skirmeshNames, 'Sticky Bomb']);
  fireEvent.click(screen.getByRole('tab', { name: 'Sticky Bomb' }));
  const panel = screen.getByRole('tabpanel');
  expect(panel.querySelector('ol').start).toBe(6);
  expect(panel).toHaveTextContent('hold for three minutes');
  expect(panel).toHaveTextContent('30-minutes max');
  expect(panel).not.toHaveTextContent('25 minutes');
  for (const [term, field] of [['prop tags', 'tags'], ['target node', 'targets']]) {
    fireEvent.change(search, { target: { value: term } });
    expect(screen.getAllByRole('tab').map(tab => tab.textContent))
      .toEqual(SKIRMESH_MODES.filter(mode => mode[field]).map(mode => mode.name));
  }
  fireEvent.click(screen.getByRole('button', { name: 'All modes' }));
  expect(screen.getByRole('status')).toHaveTextContent('70 modes found');
  expect(screen.getByRole('button', { name: 'All modes' })).toHaveAttribute('aria-pressed', 'true');
});

test('the Skirmesh link opens the briefings with playable rules and optional referee instructions', () => {
  show('/information/gametypes?set=skirmesh');
  expect(screen.getByRole('button', { name: 'Skirmesh' })).toHaveAttribute('aria-pressed', 'true');
  expect(screen.getByRole('status')).toHaveTextContent('12 modes found');
  expect(screen.getByRole('tabpanel')).toHaveTextContent(skirmeshNames[0]);
  for (const mode of SKIRMESH_MODES) {
    fireEvent.click(screen.getByRole('tab', {name: mode.name}));
    const panel = screen.getByRole('tabpanel');
    for (const text of [mode.name, mode.copy, mode.area, mode.play, mode.win, SKIRMESH_CHECK_IN, mode.respawn || SKIRMESH_RESPAWN, '25 minutes']) {
      expect(panel).toHaveTextContent(text);
    }
    const setup = panel.querySelector('details');
    expect(setup).not.toHaveAttribute('open');
    fireEvent.click(setup.querySelector('summary'));
    expect(setup).toHaveAttribute('open');
    for (const text of [mode.setup, SKIRMESH_CHECK, mode.reset]) expect(setup).toHaveTextContent(text);
    expect(Array.from(setup.querySelectorAll('dd'), row => row.textContent))
      .toEqual([mode.objectiveBoxes + ' of 4', '4 of 4', mode.tags + ' of 40', mode.targets + ' of 1']);
    expect(mode.objectiveBoxes).toBe(mode.id === 'skirmesh-dead-drop' ? 2 : 4);
    expect(Array.from(setup.querySelectorAll('li strong'), el => el.textContent))
      .toEqual(['Blue Conex 1', 'Blue Conex 2', 'Field 1', 'Field 2']);
    expect(Array.from(setup.querySelectorAll('li span'), el => el.textContent)).toEqual(mode.roles);
    expect(panel).toHaveTextContent('Alpha, Bravo, Charlie and Foxtrot are for respawns only');
    expect(mode.tags).toBeLessThanOrEqual(40);
    expect(mode.targets).toBeLessThanOrEqual(1);
  }
});

test('the five four-box playtests are searchable, keep the existing order and add no automatic rewards', () => {
  const original = ['Gridlock', 'Dead Drop', 'Ghost Run', 'Last Reserves', 'Vault Shift', 'Shield Down'];
  const added = ['Crosswire', 'Crown Jewel', 'Full Sweep', 'Failsafe', 'Switchback'];
  const sites = {
    Crosswire: ['Supply Depot/MCX', 'North Red City'],
    'Crown Jewel': ['Bridge', 'Black Truck'],
    'Full Sweep': ['Bridge', 'Pallet Town'],
    Failsafe: ['Power Hub Courtyard', 'Pallet Town'],
    Switchback: ['Supply Depot/MCX', 'Black Truck'],
  };
  expect(skirmeshNames).toEqual([...original, ...added]);
  show('/information/gametypes?set=skirmesh');
  const search = screen.getByRole('searchbox');
  fireEvent.change(search, { target: { value: 'boxes only' } });
  expect(screen.getAllByRole('tab').map(tab => tab.textContent)).toEqual(['Gridlock', 'Ghost Run', ...added]);
  fireEvent.change(search, { target: { value: 'staff playtest' } });
  expect(screen.getAllByRole('tab').map(tab => tab.textContent)).toEqual(added);
  for (const [index, name] of added.entries()) {
    const mode = SKIRMESH_MODES[index + original.length];
    expect(mode).toMatchObject({ name, playtest: true, objectiveBoxes: 4, tags: 0, targets: 0 });
    expect(SKIRMESH_ROUND_MISSIONS.some(rule => rule.id === mode.id)).toBe(false);
    fireEvent.click(screen.getByRole('tab', { name }));
    const panel = screen.getByRole('tabpanel');
    expect(panel).toHaveTextContent('Skirmesh · #' + (66 + index));
    expect(panel).toHaveTextContent('Staff playtest');
    expect(panel).toHaveTextContent('A = Blue Conex 1, B = Blue Conex 2, C = Field 1, D = Field 2.');
    const [c, d] = sites[name];
    expect(panel).toHaveTextContent(`A at West Blue Conex, B at East Blue Conex, C at ${c}, D at ${d}`);
    expect(panel).toHaveTextContent('A (8B 1E), B (8B 20), C (8B 34), D (8B 47)');
    expect(panel).toHaveTextContent('Moving an objective on the briefing map changes this round only.');
    expect(panel).toHaveTextContent(SKIRMESH_RESPAWN);
    expect(mode.win).toMatch(/draw/i);
  }
  fireEvent.change(search, { target: { value: 'Power Hub Courtyard' } });
  expect(screen.getAllByRole('tab').map(tab => tab.textContent)).toEqual(['Failsafe']);
});

test('Operation Hivefall appears in score entry and both objective locations find the finale rules', () => {
  expect(gameModeIds.has('operation-hivefall')).toBe(true);
  expect(gameModeNames.filter(name => name === 'Operation Hivefall')).toHaveLength(1);
  show();
  for (const query of ['Hivefall', "Stone's Slaughter House", 'Meat Grinder']) {
    fireEvent.change(screen.getByRole('searchbox'), { target: { value: query } });
    expect(screen.getByRole('status')).toHaveTextContent('1 mode found');
    expect(screen.getByRole('tab', { name: 'Operation Hivefall' })).toHaveAttribute('aria-selected', 'true');
  }
  const rules = screen.getByRole('tabpanel');
  expect(rules).toHaveTextContent('Only the team holding the building with its flag in place can start');
  expect(rules).toHaveTextContent('yellow flag for Camo, a blue flag for Solid');
  expect(rules).toHaveTextContent('City Hall’s back hallway (Meat Grinder) inside the Hive');
  expect(rules).toHaveTextContent('three uninterrupted minutes');
  expect(rules).toHaveTextContent('the referee cancels the countdown and resets it to 3:00');
  expect(rules).toHaveTextContent('until the timer reaches zero wins the final sector, worth one point');
  expect(rules).not.toHaveTextContent(/staff playtest/i);
});

test('players can switch between similarly named variants in filtered results', () => {
  show();
  fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'Blackout Protocol' } });
  expect(screen.getAllByRole('tab').map(tab => tab.textContent)).toEqual([
    'Blackout Protocol', 'Blackout Protocol: Grid Restoration',
  ]);
  fireEvent.click(screen.getByRole('tab', { name: 'Blackout Protocol: Grid Restoration' }));
  expect(screen.getByRole('tabpanel').querySelector('ol').start).toBe(59);
  expect(screen.getByRole('tabpanel')).toHaveTextContent(/staff playtest/i);
  fireEvent.click(screen.getByRole('tab', { name: 'Blackout Protocol', exact: true }));
  expect(screen.getByRole('tabpanel').querySelector('ol').start).toBe(43);
});
