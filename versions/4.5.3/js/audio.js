// All sound is synthesised, so there is nothing to download.
let ac, noise, out;
export const ear = { x: 0, z: 0, yaw: 0 };
export function unlock() {
  if (ac) { if (!quiet) ac.resume(); return; }
  try {
    ac = new (window.AudioContext || window.webkitAudioContext)();
    const comp = ac.createDynamicsCompressor(); out = ac.createGain(); out.gain.value = 0.55; out.connect(comp); comp.connect(ac.destination);
    noise = ac.createBuffer(1, ac.sampleRate, ac.sampleRate); const d = noise.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  } catch { ac = null; }
}
// Silence while the game is in the background. Some phones only give the sound back once the screen is touched.
let quiet = false;
export function hush(on) { quiet = on; if (ac) (on ? ac.suspend() : ac.resume()).catch(() => {}); }
addEventListener('pointerup', () => { if (ac && !quiet && ac.state !== 'running') ac.resume().catch(() => {}); });
function chain(x, z, vol, reach) {
  const dx = x - ear.x, dz = z - ear.z, d = Math.hypot(dx, dz), g = vol * Math.max(0, 1 - d / reach) ** 1.6;
  if (g < 0.004) return null;
  const n = ac.createGain(); n.gain.value = g; const lp = ac.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 900 + 15000 * Math.max(0, 1 - d / (reach * 0.7));
  n.connect(lp); let end = lp;
  if (ac.createStereoPanner) { const p = ac.createStereoPanner(); p.pan.value = d < 0.5 ? 0 : Math.max(-0.8, Math.min(0.8, (dx * Math.cos(ear.yaw) - dz * Math.sin(ear.yaw)) / d)); lp.connect(p); end = p; }
  end.connect(out); setTimeout(() => { end.disconnect(); n.disconnect(); lp.disconnect(); }, 4500); return n;
}
function burst(to, type, f0, f1, len, vol, q = 0.8, at = 0) {
  const s = ac.createBufferSource(), f = ac.createBiquadFilter(), g = ac.createGain(), t = ac.currentTime + at;
  s.buffer = noise; s.loop = true; f.type = type; f.Q.value = q; f.frequency.setValueAtTime(f0, t); f.frequency.exponentialRampToValueAtTime(f1, t + len);
  g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.001, t + len); s.connect(f); f.connect(g); g.connect(to); s.start(t, Math.random() * 0.8); s.stop(t + len);
}
function tone(to, type, f0, f1, len, vol, at = 0) {
  const o = ac.createOscillator(), g = ac.createGain(), t = ac.currentTime + at; o.type = type; o.frequency.setValueAtTime(f0, t); o.frequency.exponentialRampToValueAtTime(f1, t + len);
  g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.001, t + len); o.connect(g); g.connect(to); o.start(t); o.stop(t + len);
}
const S = {
  pistol: [40, n => { burst(n, 'lowpass', 5200, 500, 0.2, 0.9); tone(n, 'sine', 190, 50, 0.13, 0.9); }],
  smg: [40, n => { burst(n, 'lowpass', 4600, 700, 0.11, 0.7); tone(n, 'sine', 210, 70, 0.08, 0.6); }],
  shotgun: [55, n => { burst(n, 'lowpass', 3200, 180, 0.45, 1.3); tone(n, 'sine', 120, 34, 0.3, 1.3); burst(n, 'bandpass', 1900, 1500, 0.06, 0.25, 4, 0.42); }],
  revolver: [50, n => { burst(n, 'lowpass', 4200, 260, 0.34, 1.1); tone(n, 'sine', 150, 38, 0.22, 1.1); }],
  rifle: [55, n => { burst(n, 'lowpass', 7800, 700, 0.18, 0.9); tone(n, 'square', 160, 50, 0.09, 0.35); }],
  sniper: [70, n => { burst(n, 'lowpass', 8800, 200, 0.7, 1.4); tone(n, 'sine', 130, 28, 0.4, 1.3); }],
  click: [6, n => burst(n, 'bandpass', 3200, 2600, 0.04, 0.5, 5)], reload: [8, n => { burst(n, 'bandpass', 2100, 1400, 0.06, 0.5, 5); burst(n, 'bandpass', 2700, 1900, 0.06, 0.6, 5, 0.22); }],
  metal: [22, n => { for (const f of [1370, 2210, 3170]) tone(n, 'triangle', f, f * 0.98, 0.35, 0.16); burst(n, 'highpass', 4000, 3000, 0.05, 0.4); }],
  ping: [24, n => tone(n, 'sine', 3800, 1500, 0.4, 0.22)], wall: [18, n => burst(n, 'bandpass', 900, 300, 0.12, 0.7)],
  wood: [22, n => { burst(n, 'bandpass', 700, 260, 0.13, 1.1, 1.4); tone(n, 'triangle', 220, 110, 0.09, 0.5); }], crack: [26, n => { burst(n, 'bandpass', 1500, 380, 0.2, 1.2, 1.2); burst(n, 'highpass', 2500, 1500, 0.06, 0.7, 1, 0.05); }],
  flesh: [16, n => { burst(n, 'lowpass', 900, 160, 0.14, 1.1); tone(n, 'sine', 140, 60, 0.1, 0.6); }], chew: [13, n => { burst(n, 'lowpass', 1300, 260, 0.1, 0.8, 2); burst(n, 'bandpass', 700, 1500, 0.08, 0.45, 3, 0.09); }], claw: [14, n => { for (let i = 0; i < 3; i++) burst(n, 'bandpass', 2300, 900, 0.09, 0.42, 2.5, i * 0.025); burst(n, 'lowpass', 700, 200, 0.12, 0.6); }], rip: [15, n => { burst(n, 'bandpass', 1500, 420, 0.3, 0.8, 1.6); burst(n, 'lowpass', 600, 140, 0.22, 0.8); }],
  swing: [8, n => burst(n, 'bandpass', 500, 1300, 0.16, 0.3, 1.5)], grab: [8, n => burst(n, 'bandpass', 1100, 700, 0.07, 0.45, 2)], thud: [16, n => tone(n, 'sine', 120, 45, 0.14, 0.7)],
  door: [16, n => { tone(n, 'sawtooth', 90, 160, 0.3, 0.09); burst(n, 'lowpass', 400, 200, 0.12, 0.6, 1, 0.26); }],
  glass: [30, n => { burst(n, 'highpass', 5200, 2600, 0.35, 1.1); for (const f of [2900, 3900, 5100, 6300]) tone(n, 'triangle', f, f * 0.96, 0.28, 0.12, Math.random() * 0.14); burst(n, 'highpass', 6500, 4200, 0.4, 0.4, 1, 0.16); }], glass1: [18, n => { burst(n, 'highpass', 4600, 3400, 0.09, 0.7); tone(n, 'triangle', 4300, 4100, 0.12, 0.14); }],
  boom: [90, n => { burst(n, 'lowpass', 2600, 60, 1.5, 2); tone(n, 'sine', 95, 22, 1, 2); burst(n, 'lowpass', 700, 50, 2, 0.8, 0.7, 0.2); }],
  step: [9, n => burst(n, 'lowpass', 420, 130, 0.07, 0.35)],
  groan: [22, n => { const f = 62 + Math.random() * 45, l = 0.7 + Math.random() * 0.7; tone(n, 'sawtooth', f * 1.2, f * 0.7, l, 0.2); tone(n, 'square', f * 0.62, f * 0.5, l, 0.07); burst(n, 'bandpass', 420, 260, l, 0.18, 3); }],
};
const last = {};
export function play(name, x, z, vol = 1) {
  if (!ac || ac.state !== 'running') return;
  const now = ac.currentTime; if (now - (last[name] || 0) < 0.025) return; last[name] = now;
  const [reach, fn] = S[name], n = chain(x, z, vol, reach); if (n) fn(n);
}
