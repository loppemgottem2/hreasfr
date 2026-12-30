// Menu, wardrobe and the frame loop.
import { Game } from './game.js';
import { LOOK, LOOK_KEYS, TONES, DYES, randomLook, cleanLook } from './body.js';
import { initInput } from './input.js';
import { unlock } from './audio.js';

const $ = id => document.getElementById(id), KEY = 'irredeemable-look';
const TABS = { Skin: ['tone', 'skin'], Face: ['face', 'hair', 'hairC'], Top: ['shirt', 'shirtC'], Legs: ['pants', 'pantsC', 'shoeC'], Hands: ['glove'] };
let look, tab = 'Skin', busy = false;
try { look = JSON.parse(localStorage.getItem(KEY)); } catch { /* private window */ }
look = look ? cleanLook(look) : randomLook();
const save = () => { try { localStorage.setItem(KEY, JSON.stringify(look)); } catch { /* private window */ } };

let game;
try { game = new Game($('view')); } catch (e) { console.error(e); $('nogl').hidden = false; throw e; }
initInput($('view'));

const css = h => '#' + h.toString(16).padStart(6, '0');
function wardrobe() {
  $('tabs').replaceChildren(...Object.keys(TABS).map(t => { const b = document.createElement('button'); b.type = 'button'; b.textContent = t; b.setAttribute('aria-pressed', t === tab); b.onclick = () => { tab = t; wardrobe(); }; return b; }));
  $('opts').replaceChildren(...TABS[tab].map(k => {
    const f = document.createElement('fieldset'), l = document.createElement('legend'), o = LOOK[k]; l.textContent = o.label; f.append(l);
    (o.names || o.colors).forEach((v, i) => {
      const b = document.createElement('button'); b.type = 'button'; b.setAttribute('aria-pressed', look[k] === i);
      if (o.colors) { b.className = 'dye'; b.style.background = css(v); b.setAttribute('aria-label', `${o.label} ${i + 1}`); } else b.textContent = v;
      b.onclick = () => { look[k] = i; game.setLook(look); save(); f.querySelectorAll('button').forEach((q, j) => q.setAttribute('aria-pressed', j === i)); }; f.append(b);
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
$('dice').onclick = () => { look = randomLook(); game.setLook(look); save(); wardrobe(); };
$('how').onclick = () => $('help').showModal(); $('helpClose').onclick = () => $('help').close();
addEventListener('pagehide', () => game.net.close());
addEventListener('resize', () => game.gfx.resize());
// Drag the character in the menu to look at the back.
let drag = null; $('view').addEventListener('pointerdown', e => { drag = e.clientX; }); addEventListener('pointermove', e => { if (drag !== null && !game.playing) { game.turn = (game.turn || 0) + (e.clientX - drag) * 0.01; drag = e.clientX; } }); addEventListener('pointerup', () => { drag = null; });

game.setLook(look); game.menu(); wardrobe();
let last = performance.now();
function step(now) {
  const gap = now - last; last = now;
  if (gap > 9000 && game.playing && game.net.mode === 'host') { game.hostPid = 0; game.onLost(game.net.room); } // woke up after others moved on
  const dt = gap / 1000; if (dt <= 0) return; game.gfx.pace(dt); game.tick(dt);
}
const loop = () => { requestAnimationFrame(loop); step(performance.now()); };
requestAnimationFrame(loop);
// Browsers pause drawing in background tabs; a worker keeps a hosted game alive for the others.
try { const w = new Worker(URL.createObjectURL(new Blob(['setInterval(()=>postMessage(0),33)']))); w.onmessage = () => { if (document.hidden && game.playing && game.net.mode !== 'solo') step(performance.now()); }; } catch { /* no workers: host tab must stay visible */ }
if (new URLSearchParams(location.search).has('debug')) window.game = game;
