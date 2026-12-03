import { mountBarracksAudio } from './barracks-audio';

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
