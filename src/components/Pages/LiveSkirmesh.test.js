import React from 'react';
import { act, fireEvent, render, screen } from '@testing-library/react';
import LiveSkirmesh from './LiveSkirmesh';

const endpoint = 'https://app.usairsoftfield.com/api/skirmesh/live';
const originalFetch = global.fetch;
const snapshot = (game, sync = {}) => ({live: Boolean(game), game,
  sync:{asOf:new Date().toISOString(), stale:false, ...sync}});
const game = {id:182863, name:'Gridlock', startTime:'2026-12-20T21:00:00Z', isPaused:false,
  teams:[{name:'Camo',color:'#ffcc00',players:18},{name:'Solid',color:'#0044ff',players:17}]};
const reply = data => ({ok:true, json: async () => data});
const click = name => fireEvent.click(screen.getByRole('button', {name}));
const map = () => document.querySelector('iframe');
const start = async data => {
  global.fetch.mockResolvedValueOnce(reply(data));
  render(<LiveSkirmesh />);
  await act(async () => click('Check for a game'));
};

beforeEach(() => { global.fetch = jest.fn(); });
afterEach(() => { global.fetch = originalFetch; jest.useRealTimers(); });

test('a guest sees USAW team counts and opens only the server-selected game',async () => {
  window.history.replaceState({}, '', '/map?field=4&gameid=23#gameid=123');
  await start({...snapshot({...game, url:'https://other.invalid', roster:['Private']}), url:'https://other.invalid'});
  expect(global.fetch).toHaveBeenCalledWith(endpoint, expect.objectContaining({
    credentials:'omit', cache:'no-store', redirect:'error', headers:{Accept:'application/json'},
  }));
  expect(screen.getByText('Gridlock')).toBeVisible();
  expect(screen.getByText('Camo').parentElement).toHaveTextContent('18 players');
  expect(screen.getByText('Solid').parentElement).toHaveTextContent('17 players');
  expect(screen.getByText(/Started 1:00 PM PT/)).toBeVisible();
  expect(screen.queryByText('Private')).toBeNull();
  expect(map()).toBeNull();
  click('Watch live map');
  const link = 'https://play.skirmesh.net/public/live-games?gameid=182863&layout=map&rosters=false&feed=false';
  expect(map().src).toBe(link);
  expect(map()).toHaveAttribute('sandbox','allow-scripts allow-same-origin');
  expect(map()).not.toHaveAttribute('inert');
  expect(map()).toHaveAttribute('allow',expect.stringContaining('autoplay'));
  expect(map()).toHaveAttribute('allowfullscreen');
  expect(map()).toHaveAttribute('referrerpolicy','no-referrer');
  expect(screen.getByRole('link').href).toBe(link);
  click('Hide map');
  expect(map()).toBeNull();
  expect(document.querySelector('a[href]')).toBeNull();
  window.history.replaceState({}, '', '/');
});

test('keeps the same map on pause, removes it on game change, stop or network failure',async () => {
  await start(snapshot(game));
  click('Watch live map');
  const original = map();
  for (const next of [{...game,isPaused:true}, {...game,id:182864}, null,game]) {
    global.fetch.mockResolvedValueOnce(reply(snapshot(next)));
    await act(async () => click('Refresh'));
    if (next?.isPaused) {
      expect(screen.getByText('Paused')).toBeVisible();
      expect(map()).toBe(original);
    } else {
      expect(map()).toBeNull();
      if (next) click('Watch live map');
      else expect(screen.getByText('No game in progress')).toBeVisible();
    }
  }
  global.fetch.mockRejectedValueOnce(Error('offline'));
  await act(async () => click('Refresh'));
  expect(screen.getByText('Live status unavailable')).toBeVisible();
  expect(map()).toBeNull();
  expect(document.querySelector('a[href]')).toBeNull();
});

test.each([snapshot({...game,id:0}),snapshot({...game,id:'1&field=2'}),snapshot({...game, fieldId:531}),
  {...snapshot(game),field:{id:123}},snapshot(game,{stale:true}),snapshot(game,{asOf:'2020-01-01T01:00:00Z'}),
  {...snapshot(game),live:false},snapshot({...game,teams:[{name:'Yellow',players:['Private']}]})])(
  'rejects wrong-field, malformed and outdated records %#',async data => {
    await start(data);
    expect(screen.getByText('Live status unavailable')).toBeVisible();
    expect(screen.queryByRole('button',{name:'Watch live map'})).toBeNull();
    expect(document.querySelector('iframe,a[href]')).toBeNull();
  });

test('refreshes while visible, never duplicates a pending read and aborts on unmount',async () => {
  jest.useFakeTimers();
  const oldObserver = window.IntersectionObserver;
  let visibility, request;
  const disconnect = jest.fn();
  window.IntersectionObserver = class {
    constructor(callback) { visibility = isIntersecting => callback([{isIntersecting}]); }
    observe() {}
    disconnect() { disconnect(); }
  };
  try {
    global.fetch.mockResolvedValueOnce(reply(snapshot(null))).mockImplementationOnce((url,{signal}) => {
      request = signal;
      return new Promise(() => {});
    });
    const view = render(<LiveSkirmesh />);
    expect(fetch).not.toHaveBeenCalled();
    await act(async () => visibility(true));
    expect(screen.getByText('No game in progress')).toBeVisible();
    visibility(false);
    act(() => { jest.advanceTimersByTime(120000); });
    expect(fetch).toHaveBeenCalledTimes(1);
    visibility(true);
    visibility(true);
    expect(fetch).toHaveBeenCalledTimes(2);
    view.unmount();
    expect(request.aborted).toBe(true);
    expect(disconnect).toHaveBeenCalled();
  } finally { window.IntersectionObserver = oldObserver; }
});

const recent = games => ({games, serverNow:'2026-12-29T01:30:00Z', sync:{stale:false,asOf:'2026-12-29T01:29:00Z'}});
const finished = (id, hour=20) => ({id, name:'Gridlock', teams:game.teams,
  startTime:'2026-12-21T'+hour+':00:00Z', endTime:'2026-12-21T'+hour+':25:00Z'});
test('finished maps are on demand, newest first, separate from the live refresh and cleared on close',async () => {
  await start(snapshot(null));
  expect(fetch).toHaveBeenCalledTimes(1);
  const rows = [finished(71,11),finished(82,12),finished(83,13),finished(84,14),finished(85,15),
    {...finished(86,16),url:'https://other.invalid',privateNotes:'Personal detail'}];
  global.fetch.mockResolvedValueOnce(reply(recent(rows)));
  await act(async () => click('Past games'));
  expect(fetch).toHaveBeenLastCalledWith('https://app.usairsoftfield.com/api/skirmesh/recent',
    expect.objectContaining({headers:{Accept:'application/json'},credentials:'omit',redirect:'error',cache:'no-store'}));
  expect(screen.getAllByRole('listitem')).toHaveLength(5);
  expect(screen.getAllByRole('listitem')[0]).toHaveTextContent('Dec 21, 2026 · 8:00 AM PT · 25 min');
  expect(screen.queryByText('Personal detail')).toBeNull();
  expect(map()).toBeNull();
  click('Show more games');
  expect(screen.getAllByRole('listitem')).toHaveLength(6);
  expect(fetch).toHaveBeenCalledTimes(2);
  click('Watch replay for Gridlock game 86');
  expect(map().src).toBe('https://play.skirmesh.net/public/past-games?field=530&gameMode=8205&gameID=86');
  expect(map()).not.toHaveAttribute('inert');
  expect(map()).toHaveAttribute('allow',expect.stringContaining('autoplay'));
  expect(map()).toHaveAttribute('allowfullscreen');
  expect(screen.getByText('USAW archive on Skirmesh')).toHaveAttribute('href','https://play.skirmesh.net/public/past-games?field=530');
  const frame=map();
  global.fetch.mockResolvedValueOnce(reply(snapshot(null)));
  await act(async () => click('Refresh'));
  expect(map()).toBe(frame);
  click('Watch replay for Gridlock game 71');
  expect(map().src).toContain('gameID=71');
  expect(document.querySelectorAll('iframe')).toHaveLength(1);
  click('Hide past games');
  expect(map()).toBeNull();
  expect(document.querySelector('a[href]')).toBeNull();
});

test('past games exclude mismatches, future, private, malformed and duplicate results', async () => {
  await start(snapshot(game));
  click('Watch live map');
  const row=finished(90);
  global.fetch.mockResolvedValueOnce(reply(recent([
    {...row,id:1,fieldId:42},{...row,id:2,private:true},{...row,id:3,endTime:'2027-01-05T21:12:00Z'},
    {...row,id:'1&field=20'},{...row,id:4,startTime:'invalid'},row,row,
  ])));
  await act(async () => click('Past games'));
  expect(map()).toBeNull();
  expect(screen.getAllByRole('listitem')).toHaveLength(1);
  click('Watch replay for Gridlock game 90');
  expect(map().src).toContain('gameID=90');
  click('Watch live map');
  expect(map().src).toContain('gameid=182863&');
  expect(screen.queryByRole('list')).toBeNull();
});

test('failed, empty or closed past requests never leave a previous game displayed', async () => {
  await start(snapshot(null));
  global.fetch.mockResolvedValueOnce(reply({...recent([finished(91)]),field:{id:12}}))
    .mockResolvedValueOnce(reply(recent([])));
  await act(async () => click('Past games'));
  expect(screen.getByText('Past games are temporarily unavailable.')).toBeVisible();
  expect(document.querySelector('a[href]')).toBeNull();
  await act(async () => click('Try again'));
  expect(screen.getByText('No finished USAW games available yet.')).toBeVisible();
  let end, signal;
  global.fetch.mockImplementationOnce((url,options) => {
    signal = options.signal;
    return new Promise(done => {end=done;});
  });
  click('Refresh results');
  click('Hide past games');
  expect(signal.aborted).toBe(true);
  await act(async () => end(reply(recent([finished(71)]))));
  expect(screen.queryByRole('listitem')).toBeNull();
  expect(document.querySelector('a[href]')).toBeNull();
});

test('narrated replay uses the chosen match, clears old events on seek, and stops every cue when closed', async () => {
  const previousContext = window.AudioContext;
  const startCue = jest.fn(), stop = jest.fn(), close = jest.fn(async () => {});
  window.AudioContext = class {
    constructor() { this.currentTime = 0; this.close = close; }
    async resume() {}
    async decodeAudioData(bytes) {
      if (Array.from(new Uint8Array(bytes)).join(',') !== '73,68,51,255') throw Error('Wrong audio bytes');
      return {duration:23.45};
    }
    createBufferSource() { return {start:startCue,stop,disconnect(){},connect(){}}; }
  };
  try {
    await start(snapshot(null));
    global.fetch.mockResolvedValueOnce(reply(recent([finished(93)])));
    await act(async () => click('Past games'));
    click('Watch replay for Gridlock game 93');
    global.fetch.mockResolvedValueOnce(reply({id:93,events:[
      {ms:1000,team:'Camo',action:'CAPTURE COMPLETE',location:'Wash Room'},
      {ms:88000,team:'Solid',action:'TASK COMPLETE',location:'East Blue Conex'},
    ]}));
    await act(async () => click('USAW audio replay'));
    expect(map()).toBeNull();
    expect(fetch).toHaveBeenLastCalledWith('https://app.usairsoftfield.com/api/skirmesh/replay?id=93',
      expect.objectContaining({credentials:'omit',redirect:'error',cache:'no-store'}));
    const seek = screen.getByRole('slider',{name:'Match position'});
    expect(seek.max).toBe('1500000');
    click('Next action');
    expect(seek.value).toBe('1000');
    expect(document.querySelector('.uw-pins button').title).toContain('Wash Room');
    fireEvent.input(seek,{target:{value:'88000'}});
    expect(document.querySelector('.uw-pins button').title).toContain('East Blue Conex');
    fireEvent.input(seek,{target:{value:'0'}});
    expect(document.querySelector('.uw-pins button')).toBeNull();
    global.fetch.mockResolvedValueOnce(reply('SUQz/w=='));
    await act(async () => click('Audio off'));
    expect(fetch).toHaveBeenLastCalledWith('/assets/usaw-skirmesh-calls.json',expect.objectContaining({credentials:'omit'}));
    expect(startCue).toHaveBeenCalledWith(0,0,1.55);
    click('Play');
    expect(screen.getByRole('button',{name:'Pause'})).toBeVisible();
    click('Skirmesh');
    expect(stop).toHaveBeenCalled();
    expect(close).toHaveBeenCalled();
    expect(map().src).toContain('field=530&gameMode=8205&gameID=93');
    expect(screen.queryByRole('slider')).toBeNull();
  } finally {
    window.AudioContext = previousContext;
  }
});

test('an unknown mode retains the final scoreboard, and late replay responses cannot reopen it',async () => {
  await start(snapshot(null));
  global.fetch.mockResolvedValueOnce(reply(recent([{...finished(421),name:'New mode',gameMode:1234}])));
  await act(async () => click('Past games'));
  click('Map & scores for New mode game 421');
  expect(map().src).toContain('/public/live-games?gameid=421&');
  let finish,signal;
  global.fetch.mockImplementationOnce((url,options) => {
    signal=options.signal;
    return new Promise(resolve=>{finish=resolve;});
  });
  click('USAW audio replay');
  click('Hide past games');
  expect(signal.aborted).toBe(true);
  await act(async () => finish(reply({id:421,events:[]})));
  expect(document.querySelector('iframe,.uw-action-screen')).toBeNull();
});
