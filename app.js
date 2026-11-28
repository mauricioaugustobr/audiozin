import { process, encodeWav, findSound, formatTime, parseTime } from './audio.js';

const $ = id => document.getElementById(id);
const els = {
  drop: $('drop'), editor: $('editor'), file: $('file'), choose: $('choose'), replace: $('replace'),
  name: $('file-name'), meta: $('file-meta'), wave: $('wave'), wrap: document.querySelector('.wave-wrap'),
  sel: $('sel'), hStart: $('h-start'), hEnd: $('h-end'), cursor: $('cursor'),
  play: $('play'), start: $('start'), end: $('end'), selDur: $('sel-dur'),
  trim: $('trim-silence'), all: $('select-all'),
  normalize: $('normalize'), gain: $('gain'), gainOut: $('gain-out'),
  fadeIn: $('fade-in'), fadeOut: $('fade-out'), finOut: $('fin-out'), foutOut: $('fout-out'),
  kbps: $('kbps'), kbpsWrap: $('kbps-wrap'), channels: $('channels'), rate: $('rate'),
  exportBtn: $('export'), progress: $('progress'), bar: $('bar'), estimate: $('estimate'),
  status: $('status'), toast: $('toast'),
};

let ctx;              // AudioContext, criado no primeiro gesto
let buffer;           // AudioBuffer decodificado
let baseName = 'audio';
let sel = { start: 0, end: 0 };
let peaks = null;     // [min,max] por coluna do canvas
let playing = null;   // { src, t0, offset }

const MIN_SEL = 0.05;

function say(msg, toast = false) {
  els.status.textContent = msg;
  if (!toast) return;
  els.toast.textContent = msg;
  els.toast.hidden = false;
  clearTimeout(say.t);
  say.t = setTimeout(() => (els.toast.hidden = true), 4000);
}

function audioCtx() {
  ctx ||= new (window.AudioContext || window.webkitAudioContext)();
  return ctx;
}

// ---------- abrir arquivo ----------
els.choose.onclick = els.replace.onclick = () => els.file.click();
els.file.onchange = () => els.file.files[0] && load(els.file.files[0]);

['dragenter', 'dragover'].forEach(t => document.addEventListener(t, e => { e.preventDefault(); els.drop.classList.add('over'); }));
['dragleave', 'drop'].forEach(t => document.addEventListener(t, e => { e.preventDefault(); if (t === 'drop' || e.target === els.drop) els.drop.classList.remove('over'); }));
document.addEventListener('drop', e => { const f = e.dataTransfer?.files?.[0]; if (f) load(f); });

async function load(file) {
  stop();
  say(`Abrindo ${file.name}…`, true);
  try {
    const data = await file.arrayBuffer();
    buffer = await audioCtx().decodeAudioData(data);
  } catch {
    say('Não consegui ler esse arquivo. Tente MP3, WAV, M4A, OGG ou um vídeo MP4.', true);
    return;
  }
  baseName = file.name.replace(/\.[^.]+$/, '') || 'audio';
  els.name.textContent = file.name;
  const ch = buffer.numberOfChannels === 1 ? 'mono' : buffer.numberOfChannels === 2 ? 'estéreo' : `${buffer.numberOfChannels} canais`;
  els.meta.textContent = `${formatTime(buffer.duration)} · ${(buffer.sampleRate / 1000).toLocaleString('pt-BR')} kHz · ${ch} · ${(file.size / 1048576).toLocaleString('pt-BR', { maximumFractionDigits: 1 })} MB`;
  els.drop.hidden = true;
  els.editor.hidden = false;
  setSel(0, buffer.duration);
  computePeaks();
  draw();
  say(`${file.name} aberto. Escolha o trecho e baixe.`, true);
}

// ---------- onda ----------
function computePeaks() {
  const w = Math.max(300, Math.floor(els.wrap.clientWidth * devicePixelRatio));
  els.wave.width = w;
  els.wave.height = 180 * devicePixelRatio;
  const data = Array.from({ length: buffer.numberOfChannels }, (_, i) => buffer.getChannelData(i));
  const per = buffer.length / w;
  peaks = new Float32Array(w * 2);
  for (let x = 0; x < w; x++) {
    let mn = 0, mx = 0;
    const a = Math.floor(x * per), b = Math.min(buffer.length, Math.floor((x + 1) * per));
    const step = Math.max(1, Math.floor((b - a) / 400));
    for (const ch of data) for (let i = a; i < b; i += step) { const v = ch[i]; if (v < mn) mn = v; if (v > mx) mx = v; }
    peaks[x * 2] = mn; peaks[x * 2 + 1] = mx;
  }
}

function draw() {
  if (!peaks) return;
  const c = els.wave.getContext('2d');
  const w = els.wave.width, h = els.wave.height, mid = h / 2;
  c.clearRect(0, 0, w, h);
  const a = (sel.start / buffer.duration) * w, b = (sel.end / buffer.duration) * w;
  for (let x = 0; x < w; x++) {
    c.fillStyle = x >= a && x <= b ? '#ff8a55' : '#5b4c40';
    const y1 = mid - peaks[x * 2 + 1] * mid * 0.95, y2 = mid - peaks[x * 2] * mid * 0.95;
    c.fillRect(x, y1, 1, Math.max(1, y2 - y1));
  }
  els.sel.style.left = `${(sel.start / buffer.duration) * 100}%`;
  els.sel.style.width = `${((sel.end - sel.start) / buffer.duration) * 100}%`;
}

window.addEventListener('resize', () => { if (buffer) { computePeaks(); draw(); } });

// ---------- seleção ----------
function setSel(start, end) {
  const d = buffer.duration;
  start = Math.max(0, Math.min(start, d - MIN_SEL));
  end = Math.min(d, Math.max(end, start + MIN_SEL));
  sel = { start, end };
  els.start.value = formatTime(start);
  els.end.value = formatTime(end);
  els.selDur.textContent = formatTime(end - start);
  for (const [h, v] of [[els.hStart, start], [els.hEnd, end]]) {
    h.setAttribute('aria-valuemin', '0');
    h.setAttribute('aria-valuemax', d.toFixed(1));
    h.setAttribute('aria-valuenow', v.toFixed(1));
    h.setAttribute('aria-valuetext', formatTime(v));
  }
  updateEstimate();
  draw();
}

const timeAt = clientX => {
  const r = els.wrap.getBoundingClientRect();
  return Math.max(0, Math.min(1, (clientX - r.left) / r.width)) * buffer.duration;
};

let drag = null;
els.wrap.addEventListener('pointerdown', e => {
  if (!buffer) return;
  els.wrap.setPointerCapture(e.pointerId);
  const t = timeAt(e.clientX);
  if (e.target === els.hStart) drag = { mode: 'start' };
  else if (e.target === els.hEnd) drag = { mode: 'end' };
  else drag = { mode: 'new', anchor: t, moved: false };
});
els.wrap.addEventListener('pointermove', e => {
  if (!drag) return;
  const t = timeAt(e.clientX);
  if (drag.mode === 'start') setSel(Math.min(t, sel.end - MIN_SEL), sel.end);
  else if (drag.mode === 'end') setSel(sel.start, Math.max(t, sel.start + MIN_SEL));
  else if (Math.abs(t - drag.anchor) > buffer.duration / 400) { drag.moved = true; setSel(Math.min(t, drag.anchor), Math.max(t, drag.anchor)); }
});
els.wrap.addEventListener('pointerup', e => {
  if (drag?.mode === 'new' && !drag.moved) {
    // clique simples: toca dali até o fim do trecho
    const t = timeAt(e.clientX);
    play(t >= sel.start && t < sel.end ? t : sel.start);
  }
  drag = null;
});

for (const [h, which] of [[els.hStart, 'start'], [els.hEnd, 'end']]) {
  h.addEventListener('keydown', e => {
    const step = e.shiftKey ? 1 : 0.1;
    const delta = { ArrowLeft: -step, ArrowDown: -step, ArrowRight: step, ArrowUp: step }[e.key];
    if (delta === undefined) return;
    e.preventDefault();
    if (which === 'start') setSel(Math.min(sel.start + delta, sel.end - MIN_SEL), sel.end);
    else setSel(sel.start, Math.max(sel.end + delta, sel.start + MIN_SEL));
  });
}

function onTimeInput(input, which) {
  const v = parseTime(input.value);
  if (isNaN(v)) { setSel(sel.start, sel.end); return; }
  which === 'start' ? setSel(v, Math.max(sel.end, v + MIN_SEL)) : setSel(Math.min(sel.start, v - MIN_SEL), v);
}
els.start.addEventListener('change', () => onTimeInput(els.start, 'start'));
els.end.addEventListener('change', () => onTimeInput(els.end, 'end'));

els.all.onclick = () => setSel(0, buffer.duration);
els.trim.onclick = () => {
  const data = Array.from({ length: buffer.numberOfChannels }, (_, i) => buffer.getChannelData(i));
  const s = findSound(data, buffer.sampleRate);
  setSel(s.start, s.end);
  say(`Trecho com som: ${formatTime(s.start)} a ${formatTime(s.end)}.`, true);
};

// ---------- tocar ----------
function stop() {
  if (!playing) return;
  playing.src.onended = null;
  try { playing.src.stop(); } catch {}
  playing = null;
  els.cursor.hidden = true;
  els.play.textContent = '▶ Ouvir trecho';
  els.play.setAttribute('aria-pressed', 'false');
}

function play(from = sel.start) {
  stop();
  const ac = audioCtx();
  ac.resume();
  const src = ac.createBufferSource();
  src.buffer = buffer;
  const g = ac.createGain();
  // prévia aproximada do volume final
  g.gain.value = previewGain();
  src.connect(g).connect(ac.destination);
  src.start(0, from, sel.end - from);
  playing = { src, t0: ac.currentTime, offset: from };
  src.onended = stop;
  els.play.textContent = '■ Parar';
  els.play.setAttribute('aria-pressed', 'true');
  els.cursor.hidden = false;
  requestAnimationFrame(tick);
}

function tick() {
  if (!playing) return;
  const t = playing.offset + (ctx.currentTime - playing.t0);
  els.cursor.style.left = `${(t / buffer.duration) * 100}%`;
  requestAnimationFrame(tick);
}

function previewGain() {
  let g = Math.pow(10, Number(els.gain.value) / 20);
  if (els.normalize.checked && peaks) {
    let p = 0;
    for (const v of peaks) p = Math.max(p, Math.abs(v));
    if (p > 0) g *= Math.pow(10, -1 / 20) / p;
  }
  return Math.min(g, 8);
}

els.play.onclick = () => (playing ? stop() : play());
document.addEventListener('keydown', e => {
  if (e.code === 'Space' && buffer && !['INPUT', 'SELECT', 'BUTTON'].includes(document.activeElement.tagName)) {
    e.preventDefault();
    playing ? stop() : play();
  }
});

// ---------- opções ----------
const sync = () => {
  els.gainOut.textContent = `${els.gain.value > 0 ? '+' : ''}${els.gain.value} dB`;
  els.finOut.textContent = `${Number(els.fadeIn.value).toLocaleString('pt-BR')} s`;
  els.foutOut.textContent = `${Number(els.fadeOut.value).toLocaleString('pt-BR')} s`;
  els.kbpsWrap.hidden = fmt() !== 'mp3';
  updateEstimate();
};
const fmt = () => document.querySelector('input[name=fmt]:checked').value;
document.querySelectorAll('.options input, .options select').forEach(i => i.addEventListener('input', sync));
sync();

function outSpecs() {
  const channels = els.channels.value === 'keep' ? Math.min(2, buffer.numberOfChannels) : Number(els.channels.value);
  const rate = els.rate.value === 'keep' ? buffer.sampleRate : Number(els.rate.value);
  return { channels, rate };
}

function updateEstimate() {
  if (!buffer) return;
  const d = sel.end - sel.start;
  const { channels, rate } = outSpecs();
  const bytes = fmt() === 'mp3' ? (Number(els.kbps.value) * 1000 / 8) * d : rate * channels * 2 * d;
  els.estimate.textContent = `≈ ${(bytes / 1048576).toLocaleString('pt-BR', { maximumFractionDigits: 1 })} MB`;
}

// ---------- exportar ----------
async function resample(channels, from, to) {
  if (from === to) return channels;
  const len = Math.ceil(channels[0].length * to / from);
  const off = new OfflineAudioContext(channels.length, len, to);
  const b = off.createBuffer(channels.length, channels[0].length, from);
  channels.forEach((ch, i) => b.copyToChannel(ch, i));
  const s = off.createBufferSource();
  s.buffer = b;
  s.connect(off.destination);
  s.start();
  const r = await off.startRendering();
  return Array.from({ length: r.numberOfChannels }, (_, i) => r.getChannelData(i));
}

function encodeMp3(channels, rate, kbps) {
  return new Promise((resolve, reject) => {
    const w = new Worker(new URL('./mp3-worker.js', import.meta.url), { type: 'module' });
    w.onmessage = ({ data }) => {
      if (data.progress) els.bar.style.width = `${Math.round(data.progress * 100)}%`;
      if (data.done) { w.terminate(); resolve(new Blob(data.parts, { type: 'audio/mpeg' })); }
    };
    w.onerror = e => { w.terminate(); reject(e); };
    w.postMessage({ channels, rate, kbps });
  });
}

const MP3_RATES = [8000, 11025, 12000, 16000, 22050, 24000, 32000, 44100, 48000];

els.exportBtn.onclick = async () => {
  if (!buffer) return;
  stop();
  els.exportBtn.disabled = true;
  els.progress.hidden = false;
  els.bar.style.width = '5%';
  say('Preparando o áudio…');
  try {
    const src = Array.from({ length: buffer.numberOfChannels }, (_, i) => buffer.getChannelData(i));
    let { channels, rate } = outSpecs();
    const format = fmt();
    if (format === 'mp3' && !MP3_RATES.includes(rate)) rate = 44100;
    let out = process(src, buffer.sampleRate, {
      start: sel.start, end: sel.end, channels,
      normalize: els.normalize.checked, gainDb: Number(els.gain.value),
      fadeIn: Number(els.fadeIn.value), fadeOut: Number(els.fadeOut.value),
    });
    out = await resample(out, buffer.sampleRate, rate);
    els.bar.style.width = '15%';
    const blob = format === 'mp3'
      ? await encodeMp3(out, rate, Number(els.kbps.value))
      : new Blob([encodeWav(out, rate)], { type: 'audio/wav' });
    els.bar.style.width = '100%';
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `${baseName}-audiozin.${format}`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 10000);
    say(`Pronto: ${a.download} (${(blob.size / 1048576).toLocaleString('pt-BR', { maximumFractionDigits: 2 })} MB).`, true);
  } catch (err) {
    console.error(err);
    say('Algo deu errado ao gerar o arquivo. Tente WAV ou um trecho menor.', true);
  } finally {
    els.exportBtn.disabled = false;
    setTimeout(() => { els.progress.hidden = true; els.bar.style.width = '0'; }, 800);
  }
};
