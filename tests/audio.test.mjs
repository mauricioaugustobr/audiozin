import test from 'node:test';
import assert from 'node:assert/strict';
import { slice, normalize, peak, applyFades, findSound, process, encodeWav, parseTime, formatTime } from '../audio.js';
import { Mp3Encoder } from '../vendor/lamejs.js';
import { floatTo16 } from '../audio.js';

const RATE = 8000;
const tone = (secs, amp = 0.5) => Float32Array.from({ length: secs * RATE }, (_, i) => amp * Math.sin(2 * Math.PI * 440 * i / RATE));

test('slice corta o trecho e mistura para mono', () => {
  const l = tone(2), r = tone(2, 0.1);
  const [m] = slice([l, r], RATE, 0.5, 1.5, 1);
  assert.equal(m.length, RATE);
  assert.ok(Math.abs(m[100] - (l[4100] + r[4100]) / 2) < 1e-6);
});

test('slice duplica mono para estéreo', () => {
  const out = slice([tone(1)], RATE, 0, 1, 2);
  assert.equal(out.length, 2);
  assert.deepEqual(out[0], out[1]);
});

test('normalize leva o pico a -1 dB', () => {
  const ch = [tone(1, 0.2)];
  normalize(ch, -1);
  assert.ok(Math.abs(peak(ch) - Math.pow(10, -1 / 20)) < 1e-3);
});

test('fades zeram as pontas', () => {
  const ch = [new Float32Array(RATE).fill(1)];
  applyFades(ch, RATE, 0.1, 0.1);
  assert.equal(ch[0][0], 0);
  assert.equal(ch[0][RATE - 1], 0);
  assert.equal(ch[0][RATE / 2], 1);
});

test('findSound ignora silêncio das pontas', () => {
  const ch = new Float32Array(4 * RATE);
  ch.set(tone(1), RATE * 2);
  const s = findSound([ch], RATE, -45, 0);
  assert.ok(Math.abs(s.start - 2) < 0.01, `start ${s.start}`);
  assert.ok(Math.abs(s.end - 3) < 0.01, `end ${s.end}`);
});

test('process não estoura com ganho alto', () => {
  const out = process([tone(1, 0.9)], RATE, { start: 0, end: 1, gainDb: 12, normalize: false });
  assert.ok(peak(out) <= 1);
});

test('WAV tem cabeçalho e tamanho certos', () => {
  const wav = encodeWav([tone(1), tone(1)], RATE);
  assert.equal(wav.length, 44 + RATE * 2 * 2);
  assert.equal(String.fromCharCode(...wav.slice(0, 4)), 'RIFF');
  assert.equal(new DataView(wav.buffer).getUint32(24, true), RATE);
});

test('MP3 sai com frame válido', () => {
  const enc = new Mp3Encoder(1, 44100, 128);
  const pcm = floatTo16(Float32Array.from({ length: 44100 }, (_, i) => 0.5 * Math.sin(2 * Math.PI * 440 * i / 44100)));
  const parts = [];
  for (let i = 0; i < pcm.length; i += 1152) parts.push(enc.encodeBuffer(pcm.subarray(i, i + 1152)));
  parts.push(enc.flush());
  const bytes = parts.reduce((n, p) => n + p.length, 0);
  const first = new Uint8Array(parts.find(p => p.length));
  assert.equal(first[0], 0xff);
  assert.ok((first[1] & 0xe0) === 0xe0);
  assert.ok(bytes > 14000 && bytes < 18500, `bytes ${bytes}`);
});

test('tempo: parse e format', () => {
  assert.equal(parseTime('1:23,5'), 83.5);
  assert.equal(parseTime('83.5'), 83.5);
  assert.ok(isNaN(parseTime('abc')));
  assert.equal(formatTime(83.5), '1:23.5');
  assert.equal(formatTime(5), '0:05.0');
});
