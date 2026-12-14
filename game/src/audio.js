// Emberfall Tactics — synthesized WebAudio sound effects. No audio files: every sound is
// a few oscillators / filtered noise bursts. The context is created lazily on the first
// user gesture (browser autoplay rules) and every call is a no-op without WebAudio,
// so importing this module under Node for screenshot rendering is safe.

let ctx = null;
let muted = false;

export function setMuted(value) { muted = value; }
export function isMuted() { return muted; }

function ensure() {
  if (ctx || typeof window === 'undefined') return ctx;
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC) return null;
  ctx = new AC();
  return ctx;
}

function tone(freq, dur, { type = 'sine', gain = 0.12, slide = 0, delay = 0 } = {}) {
  const ac = ensure();
  if (!ac || muted) return;
  if (ac.state === 'suspended') ac.resume();
  const t0 = ac.currentTime + delay;
  const osc = ac.createOscillator();
  const g = ac.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, t0);
  if (slide) osc.frequency.exponentialRampToValueAtTime(Math.max(30, freq + slide), t0 + dur);
  g.gain.setValueAtTime(gain, t0);
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  osc.connect(g).connect(ac.destination);
  osc.start(t0);
  osc.stop(t0 + dur + 0.02);
}

function noise(dur, { gain = 0.1, freq = 1200, delay = 0 } = {}) {
  const ac = ensure();
  if (!ac || muted) return;
  if (ac.state === 'suspended') ac.resume();
  const t0 = ac.currentTime + delay;
  const len = Math.max(1, Math.floor(ac.sampleRate * dur));
  const buffer = ac.createBuffer(1, len, ac.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < len; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / len);
  const src = ac.createBufferSource();
  src.buffer = buffer;
  const filter = ac.createBiquadFilter();
  filter.type = 'bandpass';
  filter.frequency.value = freq;
  const g = ac.createGain();
  g.gain.setValueAtTime(gain, t0);
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  src.connect(filter).connect(g).connect(ac.destination);
  src.start(t0);
}

export const sfx = {
  select() { tone(660, 0.07, { type: 'triangle', gain: 0.06 }); },
  move() { noise(0.06, { gain: 0.03, freq: 500 }); },
  confirm() { tone(523, 0.09, { type: 'triangle', gain: 0.08 }); tone(784, 0.12, { type: 'triangle', gain: 0.08, delay: 0.07 }); },
  cancel() { tone(330, 0.09, { type: 'triangle', gain: 0.06, slide: -120 }); },
  sword() { noise(0.14, { gain: 0.14, freq: 2600 }); tone(190, 0.12, { type: 'square', gain: 0.05, slide: -90 }); },
  bow() { noise(0.1, { gain: 0.08, freq: 1800 }); tone(880, 0.14, { type: 'sine', gain: 0.05, slide: -420 }); },
  fire() { noise(0.34, { gain: 0.16, freq: 700 }); tone(140, 0.3, { type: 'sawtooth', gain: 0.06, slide: 160 }); },
  hit() { tone(120, 0.14, { type: 'square', gain: 0.1, slide: -60 }); noise(0.1, { gain: 0.1, freq: 900 }); },
  crit() { tone(1175, 0.1, { type: 'square', gain: 0.08 }); tone(1568, 0.16, { type: 'square', gain: 0.08, delay: 0.08 }); noise(0.2, { gain: 0.16, freq: 3000 }); },
  miss() { noise(0.12, { gain: 0.05, freq: 2200 }); },
  heal() { [523, 659, 784].forEach((f, i) => tone(f, 0.22, { type: 'sine', gain: 0.07, delay: i * 0.09 })); },
  death() { tone(220, 0.4, { type: 'triangle', gain: 0.1, slide: -150 }); noise(0.3, { gain: 0.08, freq: 400 }); },
  levelup() { [440, 554, 659, 880].forEach((f, i) => tone(f, 0.2, { type: 'triangle', gain: 0.09, delay: i * 0.1 })); },
  banner() { tone(392, 0.18, { type: 'triangle', gain: 0.09 }); tone(587, 0.24, { type: 'triangle', gain: 0.09, delay: 0.13 }); },
  emberfall() { noise(0.7, { gain: 0.22, freq: 350 }); tone(70, 0.7, { type: 'sawtooth', gain: 0.12, slide: -30 }); },
  victory() { [523, 659, 784, 1047].forEach((f, i) => tone(f, 0.34, { type: 'triangle', gain: 0.1, delay: i * 0.16 })); },
  defeat() { [392, 330, 262, 196].forEach((f, i) => tone(f, 0.4, { type: 'triangle', gain: 0.1, delay: i * 0.2 })); },
};
