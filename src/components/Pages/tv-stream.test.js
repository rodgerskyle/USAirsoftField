import { mountBarracksAudio } from './barracks-audio';
import { holidayThemes } from './holiday-themes';
import { createTVStream } from './tv-stream';

const url = name => 'https://app.usairsoftfield.com/assets/usaw-' + name + '.mp3';
const lobby = 'rally-point', hive = 'sector-rush';
let stream, requests, fail, playing;

beforeEach(() => {
  jest.useFakeTimers();
  requests = [];
  fail = jest.fn();
  playing = jest.fn();
  // Simulate a slow TV browser whose play promise settles after a scene change.
  const active = new Set();
  const media = window.HTMLMediaElement.prototype;
  jest.spyOn(media, 'paused', 'get').mockImplementation(function () { return !active.has(this); });
  jest.spyOn(media, 'pause').mockImplementation(function () { active.delete(this); });
  jest.spyOn(media, 'load').mockImplementation(() => {});
  jest.spyOn(media, 'play').mockImplementation(function () {
    active.add(this);
    return new Promise((resolve, reject) => requests.push({ player: this, src: this.src, resolve, reject }));
  });
  stream = createTVStream({ url, fail, playing });
});

afterEach(() => {
  stream.destroy();
  jest.restoreAllMocks();
  jest.useRealTimers();
});

function start(request) {
  request.player.dispatchEvent(new Event('playing'));
  request.resolve();
  jest.advanceTimersByTime(1500);
}

test('play is requested during the enable gesture and changing volume does not restart the track', () => {
  stream.sync(lobby, .4, .8);
  expect(requests).toHaveLength(1);
  const track = requests[0];
  expect(track.src).toBe(url(lobby));
  expect(track.player.loop).toBe(true);
  start(track);
  expect(playing).toHaveBeenCalled();
  const volume = track.player.volume;
  stream.sync(lobby, .2, .08);
  jest.advanceTimersByTime(1500);
  expect(requests).toHaveLength(1);
  expect(track.player.volume).toBeLessThan(volume);
});

test('a briefing fades to silence and resumes the same track at its saved position', () => {
  stream.sync(hive, .4, .8);
  const track = requests[0];
  start(track);
  track.player.currentTime = 37;
  const before = track.player.volume;
  stream.sync(null, .4, .62);
  jest.advanceTimersByTime(300);
  expect(track.player.volume).toBeLessThan(before);
  expect(track.player.volume).toBeGreaterThan(0);
  jest.advanceTimersByTime(350);
  expect(track.player.paused).toBe(true);
  expect(track.player.volume).toBe(0);
  stream.sync(hive, .4, .8);
  start(requests[1]);
  expect(requests[1].player).toBe(track.player);
  expect(track.player.paused).toBe(false);
  expect(track.player.currentTime).toBe(37);
});

test('late playback during a briefing cannot undo the fade or mark the track playing', () => {
  stream.sync(hive, .4, .8);
  stream.sync(null, .4, .62);
  start(requests[0]);
  expect(playing).not.toHaveBeenCalled();
  expect(requests[0].player.paused).toBe(true);
  expect(requests[0].player.volume).toBe(0);
});

test('a rejected request for the previous track cannot stop the new track', async () => {
  stream.sync(lobby, .4, .8);
  const first = requests[0];
  stream.sync(hive, .4, .8);
  const next = requests[1];
  expect(next.src).toBe(url(hive));
  first.reject(new Error('Interrupted by track switch'));
  await Promise.resolve();
  start(next);
  expect(fail).not.toHaveBeenCalled();
  expect(next.player.paused).toBe(false);
  expect(next.player.volume).toBeGreaterThan(0);
});

test('a rejected current request reports failure without starting a retry loop', async () => {
  stream.sync(lobby, .4, .8);
  requests[0].reject(new DOMException('Blocked', 'NotAllowedError'));
  await Promise.resolve();
  jest.advanceTimersByTime(30000);
  expect(fail).toHaveBeenCalledTimes(1);
  expect(fail).toHaveBeenCalledWith(expect.stringMatching(/blocked/i));
  expect(requests).toHaveLength(1);
});

test.each(['www.usairsoftfield.com', 'usairsoftfield.com'])(
  '%s uses one player and labels single-player playback without Web Audio', async hostname => {
    const host = document.createElement('div');
    const create = jest.spyOn(document, 'createElement');
    const tv = mountBarracksAudio(host, hostname);
    const toggle = host.querySelector('button');
    toggle.click();
    expect(requests[0].src).toBe(url(lobby));
    expect(host.textContent).toContain('Loading');
    start(requests[0]);
    expect(host.textContent).toContain('Playing Rally Point · Single player');
    tv.setScene('briefing');
    expect(host.textContent).toContain('Paused for briefing');
    jest.advanceTimersByTime(700);
    expect(requests[0].player.paused).toBe(true);
    tv.setScene('hive');
    expect(requests[1].src).toBe(url(hive));
    start(requests[1]);
    expect(requests[1].player).toBe(requests[0].player);
    expect(host.textContent).toContain('Playing Sector Rush · Single player');
    const track = requests[1].player;
    const volume = track.volume;
    for (const owner of ['camo', 'solid', 'neutral']) {
      await tv.cue(owner);
      jest.advanceTimersByTime(3200);
      await tv.cue(null);
      expect(track.paused).toBe(false);
      expect(track.volume).toBe(volume);
    }
    expect(create.mock.calls.filter(([name]) => name === 'audio')).toHaveLength(1);
    expect(requests).toHaveLength(2);
    tv.destroy();
  }
);

test('single-player alerts restore the same song and offset, including after a failed alert', async () => {
  stream.sync(hive, .4, .8);
  start(requests[0]);
  const track = requests[0].player;
  track.currentTime = 43;
  stream.cue('round-solid', 7.7);
  start(requests[1]);
  expect(track.loop).toBe(false);
  expect(track.src).toBe(url('round-solid'));
  track.currentTime = 1;
  stream.cue('airhorn', 2.4);
  expect(track.src).toBe(url('airhorn'));
  start(requests[2]);
  track.dispatchEvent(new Event('ended'));
  expect(track.src).toBe(url(hive));
  expect(track.loop).toBe(true);
  track.dispatchEvent(new Event('loadedmetadata'));
  expect(track.currentTime).toBe(43);
  start(requests[3]);
  stream.cue('patch', 3.6);
  requests[4].reject(new Error('Could not decode'));
  await Promise.resolve();
  expect(track.src).toBe(url(hive));
  expect(requests.every(r => r.player === track)).toBe(true);
  expect(fail).not.toHaveBeenCalled();
});

test('ending a native alert during a briefing never resumes the loop', () => {
  stream.sync(lobby, .4, .8);
  start(requests[0]);
  stream.cue('round-camo', 7.7);
  start(requests[1]);
  stream.sync(null, .4, .62);
  requests[1].player.dispatchEvent(new Event('ended'));
  jest.advanceTimersByTime(15000);
  expect(requests).toHaveLength(2);
  expect(requests[1].player.paused).toBe(true);
});

test('a simultaneous win on a single player follows the horn without losing the music position', () => {
  stream.sync(lobby, .4, .8);
  start(requests[0]);
  const player = requests[0].player;
  player.currentTime = 29;
  stream.cue('airhorn', 2.4);
  stream.cue('round-camo', 7.7);
  expect(player.src).toBe(url('airhorn'));
  start(requests[1]);
  player.dispatchEvent(new Event('ended'));
  expect(player.src).toBe(url('round-camo'));
  start(requests[2]);
  player.dispatchEvent(new Event('ended'));
  player.dispatchEvent(new Event('loadedmetadata'));
  expect(player.src).toBe(url(lobby));
  expect(player.currentTime).toBe(29);
});

test('on a single-player TV a failed holiday loop falls back once and the horn still works', async () => {
  const host = document.createElement('div');
  const tv = mountBarracksAudio(host, 'www.usairsoftfield.com');
  try {
    tv.setHoliday(holidayThemes.find(t => t.id === 'christmas'));
    host.querySelector('button').click();
    expect(requests[0].src).toBe(url('holiday-christmas'));
    requests[0].reject(new Error('Missing track'));
    await Promise.resolve();
    expect(requests[1].src).toBe(url(lobby));
    start(requests[1]);
    expect(host.textContent).toContain('Playing Rally Point');
    await tv.cue('airhorn');
    expect(requests[2].src).toBe(url('airhorn'));
    start(requests[2]);
    requests[2].player.dispatchEvent(new Event('ended'));
    expect(requests[3].src).toBe(url(lobby));
    requests[3].reject(new Error('Offline'));
    await Promise.resolve();
    jest.advanceTimersByTime(30000);
    expect(host.textContent).toContain('Retry sound');
    expect(requests).toHaveLength(4);
    expect(requests.every(r => r.player === requests[0].player)).toBe(true);
  } finally {
    tv.destroy();
  }
});

test('a single-player Christmas TV previews bells first and then resumes the song', () => {
  const host = document.createElement('div');
  const tv = mountBarracksAudio(host, 'www.usairsoftfield.com');
  try {
    tv.setHoliday(holidayThemes.find(t => t.id === 'christmas'));
    host.querySelector('button').click();
    start(requests[0]);
    const testButton = host.querySelectorAll('button')[1];
    expect(testButton.textContent).toBe('Test Christmas bells');
    testButton.click();
    expect(requests[1].src).toBe(url('holiday-christmas-fx'));
    start(requests[1]);
    expect(host.textContent).toContain('Playing Christmas bells');
    requests[1].player.dispatchEvent(new Event('ended'));
    expect(requests[2].src).toBe(url('holiday-christmas'));
    start(requests[2]);
    expect(host.textContent).toContain('Playing Sleigh Bell Rally');
    expect(requests.every(r => r.player === requests[0].player)).toBe(true);
    tv.setHoliday(null);
    start(requests[3]);
    expect(testButton.textContent).toBe('Test Airhorn');
  } finally {
    tv.destroy();
  }
});
