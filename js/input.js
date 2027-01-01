// Two on-screen joysticks plus mouse and keyboard.
// Left stick: walk, in whatever direction the camera looks. Dragging the view swings the camera, pinching or scrolling zooms. Right stick: the four limbs. Where a finger lands picks the limb (top left arm,
// top right arm, bottom left leg, bottom right leg), dragging then moves it. Each quarter reaches from the jump button in the
// middle to the red ring. In the gap between two of them a finger moves both: both arms at the top, both legs at the
// bottom, the arm and the leg of one side at the left and the right.
// Letting go of an arm takes hold of whatever it points at. The ring fires, swings and uses, and only when the
// finger lands on it: a limb can be dragged right across it and beyond without setting it off.
import { clamp } from './util.js';

export const input = {
  move: 0, turn: 0, strafe: 0, lookX: 0, lookY: 0, zoom: 0, // zoom: above 0 is further away
  arm: [null, null], leg: [null, null], // {x, y} in -1..1 while that limb is being steered
  use: [false, false], let: [false, false], drop: [false, false], grab: false, grabbing: false, jump: false, jumping: false, limp: false, cam: false, next: 0, locked: false, touch: false,
};
const $ = id => document.getElementById(id);
let body, pad, bodyNub, nubs, ringL, ringR, zones, canvas, grabbed = false, jumping = false;
const keys = new Set(), KEYED = { KeyQ: 0, KeyE: 1, KeyR: 2, KeyT: 3 };
let B = null, pinch = 0, looks = new Map(), fingers = new Map(), mouseUse = [false, false], keyLimb = [0, 1, 2, 3].map(() => ({ x: 0, y: 0 }));

function bodyAt(e) {
  const r = body.getBoundingClientRect(), k = r.width / 2; let x = (e.clientX - r.left - k) / (k * 0.8), y = (e.clientY - r.top - k) / (k * 0.8);
  const l = Math.hypot(x, y); if (l > 1) { x /= l; y /= l; }
  B.x = x; B.y = y;
}
const sides = x => (x < -0.17 ? [0] : x > 0.17 ? [1] : [0, 1]), INNER = 0.75; // where the red ring begins
// Which limbs a finger lands on, of the left or right arm, the left or right leg (0 to 3). In the gap that can be seen between
// two of them it lands on both: MID is half as wide as that gap in index.html (97 to 103 of 200).
const MID = 0.03, limbsAt = (x, y) => { const a = Math.abs(x), b = Math.abs(y), r = x > 0 ? 1 : 0, d = y > 0 ? 2 : 0; return a < MID ? [d, d + 1] : b < MID ? [r, r + 2] : [r + d]; };
function padAt(p, e, first) {
  const r = pad.getBoundingClientRect(), k = r.width / 2, x = (e.clientX - r.left - k) / k, y = (e.clientY - r.top - k) / k, l = Math.hypot(x, y);
  if (first) { p.ring = l > INNER; p.use = p.ring ? sides(x / Math.max(l, 0.01)) : []; p.limbs = p.ring ? [] : limbsAt(x, y); p.x0 = x; p.y0 = y; }
  p.dx = clamp((x - p.x0) / 0.55, -1, 1); p.dy = clamp((y - p.y0) / 0.55, -1, 1); if (Math.hypot(p.dx, p.dy) > 0.14) p.moved = true;
  p.nx = clamp(x, -1, 1); p.ny = clamp(y, -1, 1); if (l > 1) { p.nx = x / l; p.ny = y / l; }
}
function refresh() {
  bodyNub.style.transform = B ? `translate(${B.x * 78}%, ${B.y * 78}%)` : ''; body.classList.toggle('on', !!B);
  // Every finger that moves a limb has a ball of its own.
  const on = [...fingers.values()].filter(p => p.limbs.length), lit = new Set(on.flatMap(p => p.limbs));
  nubs.forEach((n, i) => { const p = on[i]; n.hidden = !p; n.style.transform = p ? `translate(${p.nx * 208}%, ${p.ny * 208}%)` : ''; }); pad.classList.toggle('on', fingers.size > 0); zones.forEach((z, i) => z.classList.toggle('on', lit.has(i)));
}

// How far apart two fingers on the view are.
const spread = () => { const [a, b] = looks.values(); return b ? Math.hypot(a.x - b.x, a.y - b.y) : 0; };

export function initInput(cv) {
  canvas = cv; body = $('body'); pad = $('arms'); bodyNub = $('bodyNub'); nubs = [...pad.querySelectorAll('.nub')]; ringL = $('ringL'); ringR = $('ringR'); zones = [0, 1, 2, 3].map(i => $('zone' + i));
  const hold = (el, down, move, up) => {
    el.addEventListener('pointerdown', e => { e.preventDefault(); e.stopPropagation(); if (e.pointerType !== 'mouse') input.touch = true; try { el.setPointerCapture(e.pointerId); } catch { /* pointer already gone */ } down(e); refresh(); });
    el.addEventListener('pointermove', e => { move(e); refresh(); });
    for (const t of ['pointerup', 'pointercancel', 'lostpointercapture']) el.addEventListener(t, e => { up(e); refresh(); });
  };
  hold(body, e => { B = { id: e.pointerId }; bodyAt(e); }, e => { if (B && B.id === e.pointerId) bodyAt(e); }, e => { if (B && B.id === e.pointerId) B = null; });
  hold(pad, e => { const p = {}; fingers.set(e.pointerId, p); padAt(p, e, true); }, e => { const p = fingers.get(e.pointerId); if (p) padAt(p, e); }, e => { const p = fingers.get(e.pointerId); if (!p) return; fingers.delete(e.pointerId); if (e.type === 'pointerup') for (const i of p.limbs) if (i < 2) input.let[i] = true; });
  hold($('grab'), () => { input.grab = grabbed = true; }, () => {}, () => { grabbed = false; });
  hold($('jump'), () => { input.jump = jumping = true; $('jump').classList.add('on'); }, () => {}, () => { jumping = false; $('jump').classList.remove('on'); });
  hold(canvas, e => {
    if (e.pointerType === 'mouse') { if (input.locked || document.pointerLockElement) { mouseUse[e.button === 2 ? 1 : 0] = true; return; } if (document.body.classList.contains('playing')) try { const q = canvas.requestPointerLock?.(); q?.catch?.(() => {}); } catch { /* dragging still looks around */ } }
    looks.set(e.pointerId, { x: e.clientX, y: e.clientY, sx: e.clientX, t: performance.now() }); pinch = spread();
  }, e => {
    if (document.pointerLockElement) return;
    const l = looks.get(e.pointerId); if (!l) return; const k = e.pointerType === 'mouse' ? 0.004 : 0.0062; const dx = e.clientX - l.x, dy = e.clientY - l.y; l.x = e.clientX; l.y = e.clientY; if (looks.size < 2) return mouse(dx * k, dy * k); const n = spread(); input.zoom += (pinch - n) / 45; pinch = n; for (const q of looks.values()) q.t = 0;
  }, e => {
    if (e.pointerType === 'mouse' && document.pointerLockElement) { mouseUse[e.button === 2 ? 1 : 0] = false; }
    const l = looks.get(e.pointerId); if (l && e.type === 'pointerup' && performance.now() - l.t < 260 && Math.abs(e.clientX - l.sx) < 12) input.next = e.clientX < innerWidth / 2 ? -1 : 1; looks.delete(e.pointerId); pinch = spread();
  });
  canvas.addEventListener('wheel', e => { e.preventDefault(); input.zoom += clamp(e.deltaY * (e.deltaMode ? 30 : 1) / 100, -3, 3); }, { passive: false });
  const mouse = (dx, dy) => { let any = false; for (const k in KEYED) if (keys.has(k)) { any = true; const l = keyLimb[KEYED[k]]; l.x = clamp(l.x + dx * 0.9, -1, 1); l.y = clamp(l.y + dy * 0.9, -1, 1); } if (!any) { input.lookX += dx; input.lookY += dy; } };
  document.addEventListener('mousemove', e => { if (document.pointerLockElement) mouse(clamp(e.movementX, -200, 200) * 0.0024, clamp(e.movementY, -200, 200) * 0.0024); });
  document.addEventListener('pointerlockchange', () => { input.locked = !!document.pointerLockElement; if (!input.locked) mouseUse = [false, false]; document.body.classList.toggle('locked', input.locked); });
  addEventListener('contextmenu', e => e.preventDefault());
  addEventListener('keydown', e => {
    if (e.repeat || /INPUT|SELECT|TEXTAREA/.test(e.target.tagName)) return; keys.add(e.code);
    if (e.code === 'KeyV') input.cam = true; if (e.code === 'KeyZ') input.drop[0] = true; if (e.code === 'KeyX') input.drop[1] = true; if (e.code === 'KeyF') input.grab = true; if (e.code === 'KeyC') input.jump = true; if (e.code === 'KeyB') input.limp = true;
    if (e.code in KEYED) keyLimb[KEYED[e.code]] = { x: 0, y: 0 };
    if (e.code === 'ArrowLeft') input.next = -1; if (e.code === 'ArrowRight') input.next = 1;
    if (/^Arrow|Space/.test(e.code) && document.body.classList.contains('playing')) e.preventDefault();
  });
  addEventListener('keyup', e => { keys.delete(e.code); if (KEYED[e.code] < 2) input.let[KEYED[e.code]] = true; });
  addEventListener('blur', clearInput);
  // These work the moment they are touched: a phone sends no clicks while other fingers are down. A click without a press
  // before it comes from a keyboard or a screen reader.
  for (const [id, go] of [['cam', () => { input.cam = true; }], ['limp', () => { input.limp = true; }], ['dropL', () => { input.drop[0] = true; }], ['dropR', () => { input.drop[1] = true; }]]) { hold($(id), go, () => {}, () => {}); $(id).addEventListener('click', e => { if (!e.detail) go(); }); }
  refresh();
}
export function readInput() {
  const k = (...c) => (c.some(x => keys.has(x)) ? 1 : 0), dz = v => (Math.abs(v) < 0.14 ? 0 : (v - Math.sign(v) * 0.14) / 0.86);
  input.move = clamp((B ? -dz(B.y) : 0) + k('KeyW', 'ArrowUp') - k('KeyS', 'ArrowDown'), -1, 1);
  input.turn = k('ArrowRight') - k('ArrowLeft'); input.strafe = clamp((B ? dz(B.x) : 0) + k('KeyD') - k('KeyA'), -1, 1); input.zoom += (k('KeyO') - k('KeyI')) * 0.12;
  const L = [null, null, null, null], use = [mouseUse[0] || !!k('Space'), mouseUse[1] || !!k('KeyG', 'Space')];
  for (const p of fingers.values()) { for (const i of p.limbs) L[i] = { x: p.dx, y: -p.dy }; for (const i of p.use) use[i] = true; }
  for (const c in KEYED) if (keys.has(c)) L[KEYED[c]] = { x: keyLimb[KEYED[c]].x, y: -keyLimb[KEYED[c]].y };
  input.arm = [L[0], L[1]]; input.leg = [L[2], L[3]]; input.use = use; input.grabbing = grabbed || !!k('KeyF'); input.jumping = jumping || !!k('KeyC'); ringL.classList.toggle('on', use[0]); ringR.classList.toggle('on', use[1]);
}
// Lets go of everything, whatever a finger or a key is still holding.
export function clearInput() { keys.clear(); mouseUse = [false, false]; B = null; fingers.clear(); looks.clear(); grabbed = input.grabbing = jumping = input.jumping = false; if (body) refresh(); endInput(); }
export function endInput() { input.lookX = input.lookY = input.zoom = 0; input.drop = [false, false]; input.let = [false, false]; input.cam = input.grab = input.jump = input.limp = false; input.next = 0; }
