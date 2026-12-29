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
  expect(map()).toHaveAttribute('inert');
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
