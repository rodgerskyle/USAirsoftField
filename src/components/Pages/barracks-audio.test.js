import { mountBarracksAudio } from './barracks-audio';
import { holidayThemes } from './holiday-themes';

const flush = () => new Promise(resolve => setTimeout(resolve, 0));
const oldAudio = window.AudioContext;
const oldFetch = window.fetch;
let sources, host, mixer, context, nativePlay;

beforeEach(() => {
  sources = [];
  host = document.createElement('div');
  jest.spyOn(window.navigator, 'userAgent', 'get').mockReturnValue('Mozilla/5.0 (SMART-TV; LINUX; Tizen)');
  nativePlay = jest.spyOn(window.HTMLMediaElement.prototype, 'play');
  window.fetch = jest.fn(async path => {
    // The main website rewrites .mp3 to HTML. Only local JSON can be decoded.
    const match = /^\/assets\/usaw-([a-z-]+)\.json$/.exec(path);
    if (!match) throw new Error('Unexpected audio URL: ' + path);
    return {ok: true, json: async () => btoa(match[1])};
  });
  context = {
    currentTime: 0,
    destination: {},
    state: 'suspended',
    resume() { this.state = 'running'; this.onstatechange?.(); },
    close() { this.state = 'closed'; },
    // Older TV browsers use callbacks without a return value.
    decodeAudioData(bytes, success) {
      const name = String.fromCharCode(...new Uint8Array(bytes));
      success({name, duration: 120});
    },
    createGain() {
      return {
        connect(to) { this.output = to; },
        disconnect() {},
        gain: {
          value: 1, cancelScheduledValues() {},
          setValueAtTime(value) { this.value = value; },
          linearRampToValueAtTime(value) { this.value = value; },
        },
      };
    },
    createBufferSource() {
      return {
        connect(to) { this.output = to; },
        disconnect() {},
        start() { sources.push(this); },
        stop: jest.fn(),
      };
    },
  };
  window.AudioContext = jest.fn(() => context);
  mixer = mountBarracksAudio(host, 'www.usairsoftfield.com');
});

afterEach(() => {
  mixer.destroy();
  window.AudioContext = oldAudio;
  window.fetch = oldFetch;
  jest.restoreAllMocks();
});

test('Tizen mixes sector and victory sounds into one output without restarting the anthem', async () => {
  host.querySelector('button').click();
  await flush();
  expect(sources[0].buffer.name).toBe('rally-point');
  mixer.setScene('hive');
  await flush();
  const anthem = sources[1];
  expect(anthem.buffer.name).toBe('sector-rush');
  const musicBus = anthem.output.output;
  const master = musicBus.output;
  expect(master.output).toBe(context.destination);

  const changes = ['camo', 'solid', 'camo', 'neutral', 'victor-solid', 'victor-camo'];
  const fetchCount = window.fetch.mock.calls.length;
  for (const name of changes) {
    mixer.setScene(name.startsWith('victor') ? 'victory' : 'hive');
    await mixer.cue(name);
    const sound = sources[sources.length - 1];
    expect(sound.buffer.name).toBe(name);
    expect(sound.output.output).toBe(master);
    expect(musicBus.gain.value).toBeGreaterThan(0);
    expect(musicBus.gain.value).toBeLessThan(1);
  }
  sources[sources.length - 1].onended();
  expect(musicBus.gain.value).toBe(1);
  expect(anthem.stop).not.toHaveBeenCalled();
  expect(sources.filter(source => source.loop)).toHaveLength(2);
  expect(window.fetch).toHaveBeenCalledTimes(fetchCount);
  expect(window.AudioContext).toHaveBeenCalledTimes(1);
  expect(nativePlay).not.toHaveBeenCalled();
});

test('local sound checks alternate teams, and a briefing silences previews and captures', async () => {
  host.querySelector('button').click();
  await flush();
  const preview = Array.from(host.querySelectorAll('button')).find(button => button.textContent === 'Test Camo');
  preview.click();
  await flush();
  expect(sources[1].buffer.name).toBe('camo');
  expect(preview.textContent).toBe('Test Solid');
  sources[1].onended();
  preview.click();
  await flush();
  expect(sources[2].buffer.name).toBe('solid');
  expect(sources[0].stop).not.toHaveBeenCalled();

  mixer.setScene('briefing');
  expect(sources[2].stop).toHaveBeenCalled();
  expect(sources[0].stop).toHaveBeenCalled();
  preview.click();
  await mixer.cue('solid');
  await flush();
  expect(sources).toHaveLength(3);
  expect(host.textContent).toContain('Paused for briefing');
});

test('timer and animation cues share the same mixer; the horn takes priority without cutting off a victory', async () => {
  host.querySelector('button').click();
  await flush();
  const music = sources[0];
  const bus = music.output.output;
  const downloads = window.fetch.mock.calls.length;
  await mixer.cue('patch');
  expect(sources[1].buffer.name).toBe('patch');
  await mixer.cue('round-solid');
  const victory = sources[2];
  expect(victory.buffer.name).toBe('round-solid');
  await mixer.cue('airhorn');
  const horn = sources[3];
  expect(horn.buffer.name).toBe('airhorn');
  expect(horn.output.gain.value).toBeGreaterThan(victory.output.gain.value);
  expect(victory.stop).not.toHaveBeenCalled();
  horn.onended();
  expect(victory.output.gain.value).toBeGreaterThan(.7);
  expect(bus.gain.value).toBeLessThan(1);
  victory.onended();
  expect(bus.gain.value).toBe(1);
  await mixer.cue('round-camo');
  expect(sources[4].buffer.name).toBe('round-camo');
  expect(window.fetch).toHaveBeenCalledTimes(downloads);
  expect(music.stop).not.toHaveBeenCalled();
  expect(nativePlay).not.toHaveBeenCalled();
});

test('briefing cancels the horn and pending alerts; neither unmuting nor returning replays them', async () => {
  const button = host.querySelector('button');
  button.click();
  await flush();
  await mixer.cue('airhorn');
  const pending = mixer.cue('patch');
  mixer.setScene('briefing');
  await pending;
  expect(sources[1].stop).toHaveBeenCalled();
  await mixer.cue('round-solid');
  expect(sources).toHaveLength(2);
  button.click();
  mixer.setScene('lobby');
  await mixer.cue('patch');
  button.click();
  await flush();
  expect(sources).toHaveLength(3);
  expect(sources[2].loop).toBe(true);
});

const christmas = holidayThemes.find(t => t.id === 'christmas');

test('Christmas music and patch bells use Companion MP3s while the horn keeps its normal source', async () => {
  const regular = window.fetch;
  window.fetch = jest.fn(async path => {
    const match = /^https:\/\/app\.usairsoftfield\.com\/assets\/usaw-(holiday-christmas(?:-fx)?)\.mp3$/.exec(path);
    if (!match) return regular(path);
    return {ok:true, arrayBuffer: async () => Uint8Array.from(match[1], c => c.charCodeAt(0)).buffer};
  });
  mixer.setHoliday(christmas);
  host.querySelector('button').click();
  await flush();
  expect(host.textContent).toContain('Playing Sleigh Bell Rally');
  expect(sources[0].buffer.name).toBe('holiday-christmas');
  await mixer.cue('patch');
  expect(sources[1].buffer.name).toBe('holiday-christmas-fx');
  await mixer.cue('round-solid');
  expect(sources[2].buffer.name).toBe('round-solid');
  expect(sources[3].buffer.name).toBe('holiday-christmas-fx');
  await mixer.cue('airhorn');
  expect(sources[4].buffer.name).toBe('airhorn');
  mixer.setScene('briefing');
  expect(sources[3].stop).toHaveBeenCalled();
  expect(sources[4].stop).toHaveBeenCalled();
  expect(host.textContent).toContain('Paused for briefing');
  mixer.setHoliday(null);
  mixer.setScene('lobby');
  await flush();
  expect(host.textContent).toContain('Playing Rally Point');
  expect(window.AudioContext).toHaveBeenCalledTimes(1);
});

test('unavailable holiday MP3s leave the regular loop, patch and horn working without a retry', async () => {
  // The default mock rejects cross-origin MP3s but still serves local JSON.
  mixer.setHoliday(christmas);
  host.querySelector('button').click();
  await flush();
  expect(host.textContent).toContain('Playing Rally Point');
  expect(host.textContent).not.toContain('Retry sound');
  await mixer.cue('patch');
  await mixer.cue('airhorn');
  expect(sources.map(s => s.buffer.name)).toEqual(['rally-point', 'patch', 'airhorn']);
  expect(context.state).toBe('running');
  expect(nativePlay).not.toHaveBeenCalled();
});
