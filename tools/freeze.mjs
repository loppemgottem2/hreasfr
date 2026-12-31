// Freezes the game as it was at a commit into versions/<number>/, so players can still pick it from the menu.
//   node tools/freeze.mjs <commit> <number> "<what was new>"
// Libraries are kept once in versions/lib/, named by their contents, and shared by every version that used them.
import { execFileSync } from 'child_process';
import fs from 'fs';
const [,, commit, v, name] = process.argv; if (!name || !/^\d+\.\d+(\.\d+)?$/.test(v)) { console.error('usage: node tools/freeze.mjs <commit> <number like 3.2> "<what was new>"'); process.exit(1); }
process.chdir(new URL('..', import.meta.url).pathname);
const git = (...a) => execFileSync('git', a, { maxBuffer: 1 << 26 }), out = `versions/${v}`; fs.rmSync(out, { recursive: true, force: true }); fs.mkdirSync(out + '/js', { recursive: true }); fs.mkdirSync('versions/lib', { recursive: true });
const lib = {}, files = git('ls-tree', '-r', commit).toString().trim().split('\n').map(l => l.match(/^\d+ blob (\w+)\t(.+)$/)).map(m => [m[2], m[1]]);
for (const [f, hash] of files) if (f.startsWith('vendor/')) { const n = f.slice(7), to = `${hash.slice(0, 7)}-${n}`; if (!fs.existsSync('versions/lib/' + to)) fs.writeFileSync('versions/lib/' + to, git('show', `${commit}:${f}`)); lib[n] = to; }
const libs = (s, from, to) => s.replace(new RegExp(from + '([\\w.-]+\\.js)', 'g'), (_, n) => { if (!lib[n]) throw new Error('unknown library ' + n); return to + lib[n]; });
for (const [f] of files) {
  if (!/^(index\.html|style\.css|js\/.+\.js)$/.test(f) || f === 'js/app.js') continue; let s = git('show', `${commit}:${f}`).toString();
  if (f === 'index.html') { s = libs(s, '"vendor/', '"../lib/').replace(/"(icons\/|manifest\.)/g, '"../../$1').replace(/<script[^>]*js\/app\.js"[^>]*><\/script>\n?/, ''); s = s.replace('</body>', '<script type="module" src="../../js/app.js"></script>\n</body>'); }
  else if (f.endsWith('.js')) s = libs(s, "'\\.\\./vendor/", "'../../lib/");
  // Versions do not understand each other, so each has rooms of its own. Room names cannot contain dots.
  if (f === 'js/net.js') { const room = /const PREFIX = [^,;]+/; if (!room.test(s)) throw new Error('no room name in net.js'); s = s.replace(room, `const PREFIX = 'irredeemable-${v.replaceAll('.', '-')}-s'`); }
  fs.mkdirSync((out + '/' + f).replace(/\/[^/]+$/, ''), { recursive: true }); fs.writeFileSync(out + '/' + f, s);
}
const list = JSON.parse(fs.readFileSync('versions.json')).filter(e => e.v !== v || !e.path), entry = { v, name, date: git('show', '-s', '--format=%as', commit).toString().trim(), path: out + '/' };
list.push(entry); const num = e => [0, 1, 2].reduce((a, i) => a * 1000 + +(e.v.split('.')[i] || 0), 0); list.sort((a, b) => num(b) - num(a));
fs.writeFileSync('versions.json', '[\n' + list.map(e => '  ' + JSON.stringify(e)).join(',\n') + '\n]\n'); console.log('froze', v, commit);
