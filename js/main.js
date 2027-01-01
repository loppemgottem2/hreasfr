// Menu, wardrobe and the frame loop.
import { Game } from './game.js';
import { LOOK, LOOK_KEYS, randomLook, cleanLook } from './body.js';
import { R } from './doll.js';
import { initInput } from './input.js';
import { unlock } from './audio.js';

const $ = id => document.getElementById(id), KEY = 'irredeemable-look-2';
let look, busy = false;
try { look = JSON.parse(localStorage.getItem(KEY)); } catch { /* private window */ }
if (look?.shirt !== undefined && !look.n) look.tail = 1; // 3.9.4 let shirts hang out that used to end at the waist
// Every hair that can be coloured remembers its own colour. The scientist's is white to begin with.
const dyes = { 1: 9, 3: 0, 4: 0, ...look?.dyes }; if (look?.hair === 1 && !look.dyes) look.dye = dyes[1];
look = look ? cleanLook(look) : randomLook(); dyes[look.hair] = look.dye;
const save = () => { try { localStorage.setItem(KEY, JSON.stringify({ ...look, fit: look.shirt, n: 2, dyes })); } catch { /* private window */ } };

let game; await R.init();
try { game = new Game($('view')); } catch (e) { console.error(e); $('nogl').hidden = false; $('loading').remove(); throw e; }
initInput($('view'));

const css = h => '#' + h.toString(16).padStart(6, '0');
function wardrobe() {
  $('opts').replaceChildren(...LOOK_KEYS.map(k => {
    const f = document.createElement('fieldset'), l = document.createElement('legend'), o = LOOK[k]; l.textContent = o.label; f.append(l); f.hidden = !!o.when && !o.when(look); f.show = () => { f.hidden = !!o.when && !o.when(look); f.querySelectorAll('button').forEach(q => q.setAttribute('aria-pressed', +q.value === look[k])); };
    const all = o.names || o.colors; (o.order || all.map((_, i) => i)).forEach(i => {
      const v = all[i], b = document.createElement('button'); b.type = 'button'; b.value = i; b.setAttribute('aria-pressed', look[k] === i);
      if (o.colors) { b.className = 'dye'; b.style.background = css(v); b.setAttribute('aria-label', `${o.label} ${i + 1}`); } else b.textContent = v;
      b.onclick = () => { look[k] = i; if (k === 'hair') look.dye = dyes[i] ?? look.dye; dyes[look.hair] = look.dye; game.setLook(look); save(); for (const q of $('opts').children) q.show(); }; f.append(b);
    });
    return f;
  }));
}
async function start(online) {
  if (busy) return; busy = true; unlock(); save(); game.run = (game.run || 0) + 1;
  $('play').disabled = $('solo').disabled = true; $('play').textContent = online ? 'Finding a server' : 'Play online';
  const how = await game.play(online); $('play').disabled = $('solo').disabled = false; $('play').textContent = 'Play online'; busy = false;
  document.body.classList.add('playing'); game.ui();
  if (online && how === 'solo') game.toast('Could not reach other players here, so this is a solo game.');
}
function leave() { game.run = (game.run || 0) + 1; document.exitPointerLock?.(); document.body.classList.remove('playing', 'dead'); $('win').hidden = true; $('fade').classList.remove('on'); game.turn = 0; game.menu(); }

$('play').onclick = () => start(true); $('solo').onclick = () => start(false); $('leave').onclick = leave;
$('dice').onclick = () => { look = randomLook(); dyes[look.hair] = look.dye; game.setLook(look); save(); wardrobe(); };
$('how').onclick = () => $('help').showModal(); $('helpClose').onclick = () => $('help').close();
addEventListener('pagehide', () => game.net.close());
addEventListener('resize', () => game.gfx.resize());
// Drag the character in the menu to look at the back.
let drag = null; $('view').addEventListener('pointerdown', e => { drag = e.clientX; }); addEventListener('pointermove', e => { if (drag !== null && !game.playing) { game.turn = (game.turn || 0) + (e.clientX - drag) * 0.01; drag = e.clientX; } }); addEventListener('pointerup', () => { drag = null; });

game.setLook(look); game.menu(); wardrobe();
let last = performance.now();
function step(now) {
  const gap = now - last; last = now;
  if (gap > 900 && game.playing) game.woke();
  const dt = gap / 1000; if (dt <= 0) return; game.tick(dt);
}
const loop = () => { requestAnimationFrame(loop); step(performance.now()); };
requestAnimationFrame(loop);
// The menu is uncovered once it has been drawn, not before.
requestAnimationFrame(() => requestAnimationFrame(() => { $('loading').classList.add('off'); setTimeout(() => $('loading').remove(), 500); }));
// Browsers pause drawing in background tabs; a worker keeps a hosted game alive for the others.
try { const w = new Worker(URL.createObjectURL(new Blob(['let t;onmessage=e=>{clearInterval(t);if(e.data)t=setInterval(()=>postMessage(0),33)}']))); document.addEventListener('visibilitychange', () => { w.postMessage(document.hidden); if (game.playing) game.hidden(document.hidden); }); w.onmessage = () => { if (document.hidden && game.playing && game.net.mode !== 'solo') step(performance.now()); }; } catch { /* no workers: host tab must stay visible */ }
if (new URLSearchParams(location.search).has('debug')) window.game = game;
