import { mountSkirmeshGames } from './skirmesh-games-desk';

test('a confirmed Skirmesh profile with no game-day check-in is linked but excluded from private reports', async () => {
  const section = document.createElement('section');
  section.innerHTML = '<footer></footer>';
  document.body.appendChild(section);
  const game = { id:42, name:'Sticky Bomb', startTime:'2026-12-18T22:44:00Z', endTime:'2026-12-18T22:50:00Z' };
  const callSign = 'Test Operator';
  const desk = mountSkirmeshGames(section, async ({ action, eligible = [], modeId }) => {
    if (action === 'live') return { live:false, game:null };
    if (action === 'archive') return { games:[{ ...game, imported:true }] };
    return {
      game, teams:[], matches:[], modes:[{ id:'report-only', name:'Game report only' }],
      modeId, eligible, reviewed:false, reviewVersion:'v1',
      players:[{ callSign, team:'Camo', rank:1, points:11, objectives:2, assists:0, impact:6, actions:{}, locations:[] }],
      profileLinks:[{ callSign, status:'no-check-in', displayName:'Operator <img src=x>' }],
      awards:{ reason:'unsupported', players:[] },
    };
  });
  const find = selector => section.querySelector(selector);
  const click = async action => {
    find('[data-sg="' + action + '"]').click();
    await Promise.resolve();
  };
  try {
    desk.update(true, false);
    const panel = find('details');
    panel.open = true;
    panel.dispatchEvent(new Event('toggle'));
    await Promise.resolve();
    await click('archive');
    await click('open');
    const row = find('.sg-player');
    expect(row.textContent).toContain('USAW profile linked · Operator');
    expect(row.textContent).toContain('No USAW check-in for this date · Preview only');
    expect(row.textContent).not.toContain('No USAW match');
    expect(row.querySelector('img')).toBeNull();
    expect(row.querySelector('label').textContent).toContain('Include in preview');
    find('[data-member-index]').click();
    find('[data-mode]').value = 'report-only';
    find('[data-mode]').dispatchEvent(new Event('change', { bubbles:true }));
    await click('preview');
    expect(find('.sg-proposal').textContent).toContain('No private reports to share');
    expect(find('.sg-proposal').textContent).toContain('1 selected for preview only');
  } finally {
    desk.destroy();
    section.remove();
  }
});

test('staff can send a single automatic award to the Barracks TV after checking the game and player', async () => {
  const section = document.createElement('section');
  section.innerHTML = '<footer></footer>';
  document.body.appendChild(section);
  const first = {gameId:42, mode:'Gridlock', playedAt:'2026-12-20T18:52:00Z', callSign:'Scout <img src=x>',
    kind:'virtual', name:'Gridlock MVP', reason:'3 captures', announced:true, grantId:'mvp', sequence:9};
  const awards = [first, {...first, callSign:'Ace', kind:'battle', name:'Point Guard', reason:'Take two points',
    announced:false, grantId:'mission', sequence:8}];
  const calls = [];
  let failed = true;
  const desk = mountSkirmeshGames(section, async body => {
    calls.push(body);
    if (body.action === 'live') return { live:false, game:null };
    if (body.action === 'awards') {
      if (failed) { failed = false; throw Error(); }
      return body.before ? {awards:[],next:null} : {awards,next:8};
    }
    if (body.action === 'announce') return {announced:true, grantId:body.grantId};
    throw Error('Unexpected request');
  });
  const find = selector => section.querySelector(selector);
  const click = async action => {
    find('[data-sg="' + action + '"]').click();
    await Promise.resolve();
  };
  try {
    desk.update(true, false);
    const panel = find('details');
    panel.open = true;
    panel.dispatchEvent(new Event('toggle'));
    await Promise.resolve();
    await click('awards');
    expect(panel.textContent).toContain('Couldn’t load automatic awards');
    await click('refresh');
    expect(find('img')).toBeNull();
    expect(find('h3').textContent).toContain('Gridlock · #42');
    expect(panel.textContent).toContain('MVP patch · Gridlock MVP');
    expect(panel.textContent).toContain('Battle Badge · Point Guard');
    expect(panel.textContent).toContain('Take two points');
    expect(find('[data-award-index="0"]').disabled).toBe(true);
    await click('next');
    expect(calls[calls.length - 1]).toEqual({action:'awards',before:8});
    expect(panel.textContent).toContain('No automatic awards');
    await click('prev');
    expect(calls.some(body => body.action === 'announce')).toBe(false);
    const send = find('[data-award-index="1"]');
    send.click();
    await Promise.resolve();
    send.click();
    expect(calls.filter(body => body.action === 'announce')).toEqual([{action:'announce',grantId:'mission'}]);
    expect(send.disabled).toBe(true);
    expect(panel.textContent).toContain('Ace · Point Guard queued for the Barracks TV.');
    desk.update(false, false);
    expect(panel.textContent).not.toContain('Scout');
  } finally {
    desk.destroy();
    section.remove();
  }
});
