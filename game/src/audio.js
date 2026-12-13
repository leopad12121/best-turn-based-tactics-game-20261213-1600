// Synthesized WebAudio sfx — no assets, no network. Created lazily on the
// first user gesture so browsers never block it.
let ac = null, muted = false;
export function setMuted(m) { muted = m; }
export function isMuted() { return muted; }
function ctx() {
  if (!ac) { try { ac = new (window.AudioContext || window.webkitAudioContext)(); } catch { return null; } }
  if (ac.state === 'suspended') ac.resume();
  return ac;
}
function tone(freq, dur, type = 'sine', vol = 0.12, slide = 0, delay = 0) {
  if (muted) return;
  const a = ctx(); if (!a) return;
  const t = a.currentTime + delay;
  const o = a.createOscillator(), g = a.createGain();
  o.type = type; o.frequency.setValueAtTime(freq, t);
  if (slide) o.frequency.exponentialRampToValueAtTime(Math.max(30, freq + slide), t + dur);
  g.gain.setValueAtTime(vol, t);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g).connect(a.destination);
  o.start(t); o.stop(t + dur + 0.02);
}
function noise(dur, vol = 0.1, freq = 800, delay = 0) {
  if (muted) return;
  const a = ctx(); if (!a) return;
  const t = a.currentTime + delay;
  const len = Math.max(1, (a.sampleRate * dur) | 0);
  const buf = a.createBuffer(1, len, a.sampleRate);
  const d = buf.getChannelData(0);
  for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / len);
  const src = a.createBufferSource(); src.buffer = buf;
  const f = a.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = freq;
  const g = a.createGain(); g.gain.value = vol;
  src.connect(f).connect(g).connect(a.destination);
  src.start(t);
}
export const sfx = {
  select() { tone(660, 0.07, 'triangle', 0.06); },
  move()   { noise(0.12, 0.05, 500); },
  swing()  { noise(0.14, 0.09, 1800); },
  hit()    { tone(140, 0.16, 'square', 0.1, -70); noise(0.1, 0.08, 700); },
  crit()   { tone(220, 0.2, 'square', 0.12, -120); tone(880, 0.18, 'triangle', 0.1, 300, 0.03); },
  miss()   { noise(0.16, 0.06, 2400); },
  bow()    { tone(320, 0.12, 'sawtooth', 0.05, 500); noise(0.1, 0.05, 3000, 0.02); },
  boom()   { noise(0.55, 0.22, 320); tone(70, 0.5, 'sine', 0.2, -35); },
  heal()   { tone(523, 0.22, 'sine', 0.08); tone(659, 0.26, 'sine', 0.08, 0, 0.1); tone(784, 0.34, 'sine', 0.07, 0, 0.2); },
  shield() { tone(196, 0.3, 'triangle', 0.1); tone(294, 0.3, 'triangle', 0.07, 0, 0.06); },
  die()    { tone(300, 0.4, 'sawtooth', 0.07, -220); },
  turn()   { tone(440, 0.12, 'triangle', 0.07); tone(587, 0.16, 'triangle', 0.07, 0, 0.1); },
  foeTurn(){ tone(233, 0.16, 'triangle', 0.08); tone(175, 0.22, 'triangle', 0.08, 0, 0.12); },
  win()    { [523, 659, 784, 1047].forEach((f, i) => tone(f, 0.4, 'triangle', 0.1, 0, i * 0.14)); },
  lose()   { [392, 330, 262, 196].forEach((f, i) => tone(f, 0.45, 'triangle', 0.09, 0, i * 0.18)); },
  bless()  { [659, 784, 988].forEach((f, i) => tone(f, 0.35, 'sine', 0.09, 0, i * 0.1)); },
};
