// Codifica MP3 fora da thread da página, para a interface não travar.
import { Mp3Encoder } from './vendor/lamejs.js';
import { floatTo16 } from './audio.js';

const BLOCK = 1152 * 20;

self.onmessage = ({ data }) => {
  const { channels, rate, kbps } = data;
  const pcm = channels.map(floatTo16);
  const stereo = pcm.length > 1;
  const enc = new Mp3Encoder(stereo ? 2 : 1, rate, kbps);
  const parts = [];
  const len = pcm[0].length;
  for (let i = 0; i < len; i += BLOCK) {
    const l = pcm[0].subarray(i, i + BLOCK);
    const out = stereo ? enc.encodeBuffer(l, pcm[1].subarray(i, i + BLOCK)) : enc.encodeBuffer(l);
    if (out.length) parts.push(new Uint8Array(out));
    self.postMessage({ progress: Math.min(1, (i + BLOCK) / len) });
  }
  const end = enc.flush();
  if (end.length) parts.push(new Uint8Array(end));
  self.postMessage({ done: true, parts });
};
