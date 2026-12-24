/** @jest-environment node */
import { execFileSync } from 'child_process';
import { Buffer } from 'buffer';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { holidayThemes } from './holiday-themes';

test('each holiday has a distinct border on the same host as the board', () => {
  const frames = holidayThemes.map(({id}) => {
    const bytes = fs.readFileSync(path.resolve(__dirname, '../../../public/assets/usaw-trim-' + id + '.webp'));
    expect(bytes.toString('ascii', 8, 12)).toBe('WEBP');
    return bytes.toString('base64');
  });
  expect(new Set(frames).size).toBe(22);
});

test('the actual postbuild packages every holiday track and effect for the website mixer', () => {
  const root = path.resolve(__dirname, '../../..');
  const build = fs.mkdtempSync(path.join(os.tmpdir(), 'usaw-tv-'));
  try {
    execFileSync(process.execPath, [path.join(root, 'scripts/build-tv-audio.js')], {
      cwd: root, env: { ...process.env, BUILD_PATH: build },
    });
    const names = new Set(holidayThemes.flatMap(t => [t.music, t.effect]));
    names.add('rally-point');
    for (const name of names) {
      const file = 'usaw-' + name;
      const audio = fs.readFileSync(path.join(root, 'public/assets', file + '.mp3'));
      const json = fs.readFileSync(path.join(build, 'assets', file + '.json'), 'utf8');
      expect(audio.length).toBeGreaterThan(10000);
      expect(Buffer.from(JSON.parse(json), 'base64').equals(audio)).toBe(true);
    }
  } finally {
    fs.rmSync(build, {recursive:true, force:true});
  }
});
