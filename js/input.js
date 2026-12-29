// Two on-screen joysticks plus mouse and keyboard.
// Left stick: the whole body (top = walk, bottom = back up, sides = turn).
// Right stick: arms (left side = left arm, right side = right arm, middle column = both).
// The ring around the right stick fires, grabs and uses.
import { clamp } from './util.js';

export const input = {
  move: 0, turn: 0, strafe: 0, lookX: 0, lookY: 0,
  arm: [null, null], // {x, y} in -1..1 while that arm is being steered
  use: [false, false], drop: [false, false], cam: false, next: 0, locked: false, touch: false,
};
const $ = id => document.getElementById(id);
let body, pad, bodyNub, padNub, ringL, ringR, canvas;
const keys = new Set();
let B = null, looks = new Map(), arms = new Map(), mouseUse = [false, false], keyArm = [{ x: 0, y: 0 }, { x: 0, y: 0 }];

function bodyAt(e) {
  const r = body.getBoundingClientRect(), k = r.width / 2; let x = (e.clientX - r.left - k) / (k * 0.8), y = (e.clientY - r.top - k) / (k * 0.8);
  const l = Math.hypot(x, y); if (l > 1) { x /= l; y /= l; }
  B.x = x; B.y = y;
}
// Which arms a point on the right stick steers.
const sides = x => (x < -0.24 ? [0] : x > 0.24 ? [1] : [0, 1]);
function armAt(p, e) {
  const r = pad.getBoundingClientRect(), k = r.width / 2, x = (e.clientX - r.left - k) / k, y = (e.clientY - r.top - k) / k, l = Math.hypot(x, y);
  const INNER = 0.68;
  p.ring = l > INNER + 0.03;
  if (!p.ring) p.began = 'pad';
  p.on = p.ring && p.began === 'ring' ? sides(x / Math.max(l, 0.01)) : sides(x / INNER);
  // A finger that starts on the ring only pulls the trigger; one dragged out from the pad keeps steering.
  p.aim = p.began === 'pad' ? { x: clamp(x / INNER, -1, 1), y: clamp(y / INNER, -1, 1) } : null;
  p.nx = clamp(x, -1, 1); p.ny = clamp(y, -1, 1); if (l > 1) { p.nx = x / l; p.ny = y / l; }
}
function refresh() {
  bodyNub.style.transform = B ? `translate(${B.x * 78}%, ${B.y * 78}%)` : '';
  body.classList.toggle('on', !!B);
  let lead = null; for (const p of arms.values()) if (!lead || p.aim) lead = p;
  padNub.style.transform = lead && lead.aim ? `translate(${lead.nx * 208}%, ${lead.ny * 208}%)` : ''; pad.classList.toggle('on', !!lead);
}

export function initInput(cv) {
  canvas = cv; body = $('body'); pad = $('arms'); bodyNub = $('bodyNub'); padNub = $('armNub'); ringL = $('ringL'); ringR = $('ringR');
  const grab = (el, down, move, up) => {
    el.addEventListener('pointerdown', e => { e.preventDefault(); e.stopPropagation(); if (e.pointerType !== 'mouse') input.touch = true; try { el.setPointerCapture(e.pointerId); } catch { /* pointer already gone */ } down(e); refresh(); });
    el.addEventListener('pointermove', e => { move(e); refresh(); });
    for (const t of ['pointerup', 'pointercancel', 'lostpointercapture']) el.addEventListener(t, e => { up(e); refresh(); });
  };
  grab(body, e => { B = { id: e.pointerId }; bodyAt(e); }, e => { if (B && B.id === e.pointerId) bodyAt(e); }, e => { if (B && B.id === e.pointerId) B = null; });
  grab(pad, e => { const p = { began: 'ring' }; arms.set(e.pointerId, p); armAt(p, e); }, e => { const p = arms.get(e.pointerId); if (p) armAt(p, e); }, e => arms.delete(e.pointerId));
  grab(canvas, e => {
    if (e.pointerType === 'mouse') { if (input.locked || document.pointerLockElement) { mouseUse[e.button === 2 ? 1 : 0] = true; return; } try { const q = canvas.requestPointerLock?.(); q?.catch?.(() => {}); } catch { /* dragging still looks around */ } }
    looks.set(e.pointerId, { x: e.clientX, y: e.clientY, sx: e.clientX, t: performance.now() });
  }, e => {
    if (document.pointerLockElement) return;
    const l = looks.get(e.pointerId); if (!l) return; const k = e.pointerType === 'mouse' ? 0.004 : 0.0062; mouse((e.clientX - l.x) * k, (e.clientY - l.y) * k); l.x = e.clientX; l.y = e.clientY;
  }, e => {
    if (e.pointerType === 'mouse' && document.pointerLockElement) { mouseUse[e.button === 2 ? 1 : 0] = false; }
    const l = looks.get(e.pointerId); if (l && e.type === 'pointerup' && performance.now() - l.t < 260 && Math.abs(e.clientX - l.sx) < 12) input.next = e.clientX < innerWidth / 2 ? -1 : 1; looks.delete(e.pointerId);
  });
  const mouse = (dx, dy) => { let any = false; [['KeyQ', 0], ['KeyE', 1]].forEach(([k, i]) => { if (keys.has(k)) { any = true; keyArm[i].x = clamp(keyArm[i].x + dx * 0.9, -1, 1); keyArm[i].y = clamp(keyArm[i].y + dy * 0.9, -1, 1); } }); if (!any) { input.lookX += dx; input.lookY += dy; } };
  document.addEventListener('mousemove', e => { if (document.pointerLockElement) mouse(clamp(e.movementX, -200, 200) * 0.0024, clamp(e.movementY, -200, 200) * 0.0024); });
  document.addEventListener('pointerlockchange', () => { input.locked = !!document.pointerLockElement; if (!input.locked) mouseUse = [false, false]; document.body.classList.toggle('locked', input.locked); });
  addEventListener('contextmenu', e => e.preventDefault());
  addEventListener('keydown', e => {
    if (e.repeat || /INPUT|SELECT|TEXTAREA/.test(e.target.tagName)) return; keys.add(e.code);
    if (e.code === 'KeyV') input.cam = true; if (e.code === 'KeyZ') input.drop[0] = true; if (e.code === 'KeyX') input.drop[1] = true;
    if (e.code === 'KeyQ') keyArm[0] = { x: 0, y: 0 }; if (e.code === 'KeyE') keyArm[1] = { x: 0, y: 0 };
    if (e.code === 'ArrowLeft') input.next = -1; if (e.code === 'ArrowRight') input.next = 1;
    if (/^Arrow|Space/.test(e.code) && document.body.classList.contains('playing')) e.preventDefault();
  });
  addEventListener('keyup', e => keys.delete(e.code));
  addEventListener('blur', () => { keys.clear(); mouseUse = [false, false]; B = null; arms.clear(); looks.clear(); refresh(); });
  $('cam').addEventListener('click', () => { input.cam = true; });
  $('dropL').addEventListener('click', () => { input.drop[0] = true; }); $('dropR').addEventListener('click', () => { input.drop[1] = true; });
}
export function readInput() {
  const k = (...c) => (c.some(x => keys.has(x)) ? 1 : 0), dz = v => (Math.abs(v) < 0.14 ? 0 : (v - Math.sign(v) * 0.14) / 0.86);
  input.move = clamp((B ? -dz(B.y) : 0) + k('KeyW', 'ArrowUp') - k('KeyS', 'ArrowDown'), -1, 1);
  input.turn = clamp((B ? dz(B.x) : 0) + k('ArrowRight') - k('ArrowLeft'), -1, 1); input.strafe = k('KeyD') - k('KeyA');
  const L = [null, null], use = [mouseUse[0] || !!k('KeyF', 'Space'), mouseUse[1] || !!k('KeyG', 'Space')];
  for (const p of arms.values()) for (const i of p.on) { if (p.aim) L[i] = { x: p.on.length > 1 ? 0 : p.aim.x + (i ? -0.6 : 0.6), y: -p.aim.y }; if (p.ring) use[i] = true; }
  ['KeyQ', 'KeyE'].forEach((c, i) => { if (keys.has(c)) L[i] = { x: keyArm[i].x, y: -keyArm[i].y }; });
  input.arm = L; input.use = use; ringL.classList.toggle('on', use[0]); ringR.classList.toggle('on', use[1]);
}
