// Funções puras de processamento. Não dependem do DOM, então rodam no navegador e nos testes (Node).

export const dbToGain = db => Math.pow(10, db / 20);

export function peak(channels) {
  let p = 0;
  for (const ch of channels) for (let i = 0; i < ch.length; i++) {
    const v = Math.abs(ch[i]);
    if (v > p) p = v;
  }
  return p;
}

// Copia o trecho [start, end) em segundos e ajusta o número de canais.
export function slice(channels, rate, start, end, outChannels = channels.length) {
  const a = Math.max(0, Math.floor(start * rate));
  const b = Math.min(channels[0].length, Math.ceil(end * rate));
  const len = Math.max(0, b - a);
  const src = channels.map(ch => ch.subarray(a, a + len));
  if (outChannels === src.length) return src.map(ch => Float32Array.from(ch));
  if (outChannels === 1) {
    const mono = new Float32Array(len);
    for (const ch of src) for (let i = 0; i < len; i++) mono[i] += ch[i] / src.length;
    return [mono];
  }
  // mono -> estéreo (ou mais canais): duplica o primeiro
  return Array.from({ length: outChannels }, (_, c) => Float32Array.from(src[Math.min(c, src.length - 1)]));
}

export function applyGain(channels, gain) {
  if (gain === 1) return channels;
  for (const ch of channels) for (let i = 0; i < ch.length; i++) ch[i] *= gain;
  return channels;
}

export function normalize(channels, targetDb = -1) {
  const p = peak(channels);
  if (p > 0) applyGain(channels, dbToGain(targetDb) / p);
  return channels;
}

export function applyFades(channels, rate, fadeIn = 0, fadeOut = 0) {
  const len = channels[0]?.length || 0;
  const fi = Math.min(len, Math.round(fadeIn * rate));
  const fo = Math.min(len, Math.round(fadeOut * rate));
  for (const ch of channels) {
    for (let i = 0; i < fi; i++) ch[i] *= i / fi;
    for (let i = 0; i < fo; i++) ch[len - 1 - i] *= i / fo;
  }
  return channels;
}

// Impede estouro digital depois do ganho extra.
export function clip(channels) {
  for (const ch of channels) for (let i = 0; i < ch.length; i++) {
    if (ch[i] > 1) ch[i] = 1; else if (ch[i] < -1) ch[i] = -1;
  }
  return channels;
}

// Acha onde o som começa e termina, ignorando silêncio abaixo de thresholdDb.
export function findSound(channels, rate, thresholdDb = -45, padding = 0.05) {
  const th = dbToGain(thresholdDb);
  const len = channels[0].length;
  const loud = i => channels.some(ch => Math.abs(ch[i]) > th);
  let a = 0, b = len - 1;
  while (a < len && !loud(a)) a++;
  if (a >= len) return { start: 0, end: len / rate };
  while (b > a && !loud(b)) b--;
  return {
    start: Math.max(0, a / rate - padding),
    end: Math.min(len / rate, (b + 1) / rate + padding),
  };
}

export function process(channels, rate, o) {
  const out = slice(channels, rate, o.start, o.end, o.channels || channels.length);
  if (o.normalize) normalize(out, -1);
  applyGain(out, dbToGain(o.gainDb || 0));
  applyFades(out, rate, o.fadeIn, o.fadeOut);
  return clip(out);
}

export function floatTo16(ch) {
  const out = new Int16Array(ch.length);
  for (let i = 0; i < ch.length; i++) {
    const s = Math.max(-1, Math.min(1, ch[i]));
    out[i] = s < 0 ? s * 0x8000 : s * 0x7fff;
  }
  return out;
}

// WAV PCM 16 bits, canais intercalados.
export function encodeWav(channels, rate) {
  const n = channels.length, len = channels[0].length;
  const data = n * len * 2;
  const buf = new ArrayBuffer(44 + data);
  const v = new DataView(buf);
  const str = (o, s) => { for (let i = 0; i < s.length; i++) v.setUint8(o + i, s.charCodeAt(i)); };
  str(0, 'RIFF'); v.setUint32(4, 36 + data, true); str(8, 'WAVE');
  str(12, 'fmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, n, true);
  v.setUint32(24, rate, true); v.setUint32(28, rate * n * 2, true); v.setUint16(32, n * 2, true); v.setUint16(34, 16, true);
  str(36, 'data'); v.setUint32(40, data, true);
  const pcm = channels.map(floatTo16);
  let o = 44;
  for (let i = 0; i < len; i++) for (let c = 0; c < n; c++, o += 2) v.setInt16(o, pcm[c][i], true);
  return new Uint8Array(buf);
}

export function formatTime(s) {
  if (!isFinite(s) || s < 0) s = 0;
  const m = Math.floor(s / 60);
  const r = s - m * 60;
  return `${m}:${r.toFixed(1).padStart(4, '0')}`;
}

// Aceita "1:23.4", "1:23,4", "83.4" ou "83,4".
export function parseTime(text) {
  const t = String(text).trim().replace(',', '.');
  if (!t) return NaN;
  const parts = t.split(':').map(Number);
  if (parts.some(isNaN)) return NaN;
  return parts.reduce((acc, p) => acc * 60 + p, 0);
}
