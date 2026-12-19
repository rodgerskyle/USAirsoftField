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
