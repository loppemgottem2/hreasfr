// The version picker and installing the game as an app. Every version of the game loads this same file, so
// it brings its own styles and only relies on the menu's header being there.
const ROOT = new URL('../', import.meta.url), here = location.href.split(/[?#]/)[0].replace(/index\.html$/, ''), $ = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e; };
const embedded = window.top !== window, installed = () => navigator.standalone || /IrredeemableApp/.test(navigator.userAgent) || ['fullscreen', 'standalone'].some(m => matchMedia(`(display-mode: ${m})`).matches && !document.fullscreenElement);

let offer = null; addEventListener('beforeinstallprompt', e => { e.preventDefault(); offer = e; });
if ('serviceWorker' in navigator && !embedded) navigator.serviceWorker.register(new URL('sw.js', ROOT)).catch(() => { /* still playable, just not offline */ });

document.head.append($('style', { textContent: `
.app-row { position: absolute; left: max(24px, calc(var(--pad) + 2vw)); bottom: max(24px, env(safe-area-inset-bottom)); display: flex; gap: 8px; } .app-row button { pointer-events: auto; background: #1b1214d9; } .app-row button:hover { background: #3a282b; }
.app-box { width: min(560px, calc(100vw - 24px)); } .app-box > p { margin: 0 0 14px; } .app-box ol { padding-left: 22px; margin: 0 0 16px; } .app-box li { margin-bottom: 6px; }
.app-list { display: grid; gap: 6px; margin-bottom: 12px; } .app-list button { display: grid; grid-template-columns: 44px 1fr; gap: 2px 10px; align-items: baseline; text-align: left; padding: 11px 14px; line-height: 1.35; width: 100%; }
.app-list b { font-size: 17px; font-variant-numeric: tabular-nums; } .app-list small { grid-column: 2; font-size: 13px; opacity: .8; } .app-list [aria-current] { background: #fff4e2; color: #2a1c1f; }
.app-file { display: block; text-align: center; padding: 14px; margin-bottom: 8px; border-radius: 10px; background: #fff4e2; color: #2a1c1f; font-weight: 700; text-decoration: none; }
.app-close { background: #c8402c; width: 100%; } .app-close:hover { background: #db4b35; }
@media (max-width: 760px) and (orientation: portrait) { .app-row { left: 14px; right: 14px; bottom: calc(46% + 10px); justify-content: space-between; } }
@media (max-height: 480px) and (orientation: landscape) { .app-row { left: var(--pad); bottom: max(14px, env(safe-area-inset-bottom)); } }` }));
const box = (title, ...kids) => { const close = $('button', { type: 'button', className: 'app-close', textContent: 'Close' }), d = $('dialog', { className: 'app-box' }, $('h2', { textContent: title }), ...kids, close); close.onclick = () => d.close(); d.onclose = () => d.remove(); document.body.append(d); d.showModal(); return d; };

function versions(list, now) {
  const day = d => new Date(d + 'T12:00').toLocaleDateString(undefined, { day: 'numeric', month: 'long', year: 'numeric' });
  box('Versions', $('p', { textContent: 'You only meet players on the same version online.' }), $('div', { className: 'app-list' }, ...list.map((e, i) => {
    const b = $('button', { type: 'button' }, $('b', { textContent: e.v }), $('span', { textContent: e.name }), $('small', { textContent: day(e.date) + (i ? '' : ', newest') + (e === now ? ', playing now' : '') }));
    if (e === now) b.setAttribute('aria-current', 'true'); b.onclick = () => { if (e === now) b.closest('dialog').close(); else location.href = new URL(e.path, ROOT).href + location.search; }; return b;
  }))).querySelector('[aria-current]')?.scrollIntoView({ block: 'nearest' });
}
async function install() {
  if (/Android/.test(navigator.userAgent)) { box('Get the app', $('p', { textContent: 'Download the Android app, then open the file to install it. Android may ask you to allow installs from your browser first.' }), $('a', { className: 'app-file', href: new URL('downloads/Irredeemable.apk', ROOT).href, download: 'Irredeemable.apk', textContent: 'Download for Android' })); return; }
  if (offer) { const o = offer; offer = null; o.prompt(); if ((await o.userChoice).outcome !== 'accepted') offer = o; return; }
  const ua = navigator.userAgent, ios = /iPhone|iPad|iPod/.test(ua) || /Macintosh/.test(ua) && navigator.maxTouchPoints > 1, safari = /Safari/.test(ua) && !/Chrome|Chromium|CriOS|FxiOS|Edg|Android/.test(ua);
  const how = ios ? ['Tap the Share button in your browser.', 'Choose Add to Home Screen.', 'Tap Add.'] : safari ? ['Open the File menu.', 'Choose Add to Dock.'] : ['Open this page in Chrome or Edge.', 'Click the install icon at the right end of the address bar.'];
  box('Get the app', $('p', { textContent: 'It gets its own icon, opens without the browser around it, and solo works offline.' }), $('ol', {}, ...how.map(t => $('li', { textContent: t }))));
}

const head = document.querySelector('#menu header');
if (head && !embedded) {
  const row = $('div', { className: 'app-row' }), get = $('button', { type: 'button', textContent: 'Get the app', onclick: install, hidden: installed() }); head.append(row); addEventListener('appinstalled', () => { get.hidden = true; });
  try {
    const list = await (await fetch(new URL('versions.json', ROOT))).json(), now = list.find(e => new URL(e.path, ROOT).href === here) || list[0];
    row.append($('button', { type: 'button', textContent: 'Version ' + now.v, onclick: () => versions(list, now) }));
  } catch { /* no list, no picker */ }
  row.append(get);
}
