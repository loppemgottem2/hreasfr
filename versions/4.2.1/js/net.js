// Peer-to-peer rooms. The first player to reach a room hosts it; everyone else connects to them.
// Room names are fixed, so pressing Play always lands in the fullest open server.
const PREFIX = 'irredeemable-4-2-1-s', MAX = 10, CONNECT_MS = 9000;

const q = new URLSearchParams(location.search).get('peer'); // ?peer=host:port uses your own PeerJS server
function options() {
  if (!q) return { debug: 0 };
  const [host, port] = q.split(':'), local = /^(localhost|127\.)/.test(host);
  return { host, port: +(port || 443), secure: !local, path: '/', debug: 0 };
}
let lib;
const loadLib = () => (lib ||= new Promise((ok, no) => {
  if (window.Peer) return ok();
  const s = document.createElement('script'); s.src = new URL('../../lib/e120f17-peerjs.min.js', import.meta.url); s.onload = ok; s.onerror = () => { lib = null; no(new Error('peerjs')); }; document.head.append(s);
}));

// Everybody knows everybody else's own address, in the order they came (heirs). When the host goes, the first of them
// leads and the others call them directly, so nobody has to wait for the room's name to come free. The new host takes that
// name for newcomers as soon as it can.
const QUIET = 2000, GONE = 8000, CALL_MS = 3500;
const wait = ms => new Promise(f => setTimeout(f, ms));

export class Net {
  // cb: intro() what to say first, msg(key, data), left(key), lost() the host is gone, orphan() the others are elsewhere
  constructor(cb) { this.cb = cb; this.mode = 'solo'; this.room = 0; this.conns = new Map(); this.key = 0; this.heirs = []; this.turn = 0; } // turn: goes up when a game is left, so that whatever was still being looked for stops
  close() {
    this.turn++;
    if (this.mode === 'host') this.send({ t: 'bye' });
    this.mode = 'solo'; const old = [this.peer, this.front]; this.peer = this.front = this.up = null; this.heirs = []; this.conns.clear(); clearInterval(this.beat);
    setTimeout(() => { for (const p of old) try { p?.destroy(); } catch { /* already closed */ } }, 60); // lets the goodbye leave first
  }
  // Hangs up for now. Says where the others will be: the host, then those who would lead after it.
  away() { const g = { room: this.room || 1, ids: [this.up?.peer, ...this.heirs].filter(x => x && x !== this.peer?.id) }; if (this.mode === 'client') this.send({ t: 'away' }); this.close(); return g; }
  // Asks those people directly first: the room's name may not have found its new host yet.
  async back(n, ids) {
    this.close(); const turn = this.turn; if (!ids.length) return this.join(n); const [r, peer] = await this.open(); if (turn !== this.turn) { if (r === 'ok') peer.destroy(); return 'gone'; }
    if (r === 'ok') { for (const id of ids) { const v = await this.call(peer, id, CALL_MS, n); if (v === 'ok') { this.listen(peer); return 'client'; } if (turn !== this.turn) { peer.destroy(); return 'gone'; } if (v === 'no' || v === 'full') break; } peer.destroy(); }
    return this.join(n);
  }
  async join(first = 1) {
    this.close(); const turn = this.turn;
    if (!window.RTCPeerConnection) return 'solo';
    try { await loadLib(); } catch { return 'solo'; } if (turn !== this.turn) return 'gone';
    for (let n = first, tries = 0; n < first + 12;) {
      const r = await this.client(n);
      if (r === 'ok') return 'client'; if (turn !== this.turn) return 'gone';
      if (r === 'none') { const h = await this.host(n); if (turn !== this.turn) return 'gone'; if (h === 'ok') return 'host'; if (h === 'taken' && ++tries < 4) { await wait(500 + Math.random() * 700); if (turn !== this.turn) return 'gone'; continue; } if (h === 'err') return 'solo'; }
      if (r === 'err') return 'solo';
      n++; tries = 0;
    }
    return 'solo';
  }
  open(id) {
    return new Promise(done => {
      let p; const t = setTimeout(() => end('err'), CONNECT_MS), end = r => { clearTimeout(t); if (r !== 'ok') try { p.destroy(); } catch { /* never opened */ } done([r, p]); };
      try { p = id ? new window.Peer(id, options()) : new window.Peer(options()); } catch { return done(['err']); }
      p.on('open', () => end('ok')); p.on('error', e => end(e.type === 'unavailable-id' ? 'taken' : 'err'));
    });
  }
  async client(n) {
    const turn = this.turn, [r, peer] = await this.open(); if (r !== 'ok') return 'err'; if (turn !== this.turn) { peer.destroy(); return 'gone'; }
    const v = await this.call(peer, PREFIX + n, CONNECT_MS, n); if (v === 'ok') this.listen(peer); else peer.destroy(); return v;
  }
  // Connects to whoever has that address and lets itself be welcomed.
  call(peer, id, ms, room) {
    const turn = this.turn; return new Promise(done => {
      let settled = false, c; const fail = e => end(e.type === 'peer-unavailable' ? 'none' : e.type === 'webrtc' ? 'dead' : 'err'), end = v => { if (settled) return; settled = true; clearTimeout(t); peer.off('error', fail); if (v !== 'ok') try { c?.close(); } catch { /* never opened */ } done(v); };
      const t = setTimeout(() => end('dead'), ms); peer.on('error', fail);
      c = peer.connect(id, { reliable: true }); if (!c) return end('err');
      const mine = () => this.up === c && this.mode === 'client', lost = bye => { if (!mine()) return; this.up = null; this.mode = 'solo'; clearInterval(this.beat); setTimeout(() => { try { c.close(); } catch { /* gone */ } }, 0); this.bye = bye; this.cb.lost(room); };
      c.on('open', () => { if (!settled) c.send(JSON.stringify(this.cb.intro())); });
      c.on('data', d => {
        const m = parse(d); if (!m) return; if (turn !== this.turn) return end('gone'); this.heard = performance.now();
        if (m.t === 'full' || m.t === 'no') return end(m.t); if (m.t === 'bye') return lost(true);
        if (m.t === 'heirs' && Array.isArray(m.l)) this.heirs = m.l.filter(x => typeof x === 'string').slice(0, MAX); // everyone but the host
        if (m.t === 'wel' && !settled) { this.up = c; this.peer = peer; this.room = room; this.mode = 'client'; end('ok'); clearInterval(this.beat); this.beat = setInterval(() => { if (performance.now() - this.heard > QUIET) lost(false); }, 300); }
        if (mine()) this.cb.msg(0, m);
      });
      c.on('close', () => { end('dead'); lost(false); });
    });
  }
  async host(n) {
    const turn = this.turn, [r, peer] = await this.open(PREFIX + n); if (r !== 'ok') return r; if (turn !== this.turn) { peer.destroy(); return 'gone'; }
    this.peer = peer; this.room = n; this.listen(peer); this.lead(); return 'ok';
  }
  lead() {
    this.mode = 'host'; this.conns.clear(); clearInterval(this.beat);
    this.beat = setInterval(() => { for (const o of [...this.conns.values()]) if (performance.now() - o.heard > GONE) { o.bye(); try { o.c.close(); } catch { /* gone */ } } }, 1000);
  }
  // Takes calls, for a host or for one who may have to be.
  listen(peer) {
    const ours = () => this.peer === peer || this.front === peer;
    peer.on('disconnected', () => { if (ours()) setTimeout(() => { try { if (ours() && peer.disconnected && !peer.destroyed) peer.reconnect(); } catch { /* stays playable for people already here */ } }, 2000); });
    peer.on('connection', c => {
      const key = ++this.key, o = { c, id: c.peer, heard: performance.now(), in: false }, no = t => { try { c.send(JSON.stringify({ t })); } catch { /* gone */ } setTimeout(() => c.close(), 800); };
      c.on('data', async d => {
        const m = parse(d); if (!m) return; o.heard = performance.now();
        if (!o.in) {
          if (m.t !== 'hello' || o.asked) return; o.asked = true;
          for (let i = 0; i < 30 && this.mode !== 'host' && ours(); i++) await wait(100); // the caller may have noticed first that the host is gone
          if (this.mode !== 'host' || !ours()) return no('no'); if (this.conns.size >= MAX - 1) return no('full'); if (!c.open) return;
          o.in = true; o.heard = performance.now(); this.conns.set(key, o); this.cb.msg(key, m); return this.tell();
        }
        this.cb.msg(key, m);
      });
      const bye = () => { if (this.conns.get(key) === o) { this.conns.delete(key); this.cb.left(key); this.tell(); } }; o.bye = bye;
      c.on('close', bye); c.on('error', bye);
    });
  }
  tell() { this.heirs = [...this.conns.values()].map(o => o.id); this.send({ t: 'heirs', l: this.heirs }); }
  quiet(key) { const o = this.conns.get(key); return !!o && performance.now() - o.heard > 1200; }
  // The host is gone: lead, or find who does. Nobody has to stand still meanwhile.
  async succeed(n) {
    const peer = this.peer, me = this.heirs.indexOf(peer?.id), list = this.heirs, bye = this.bye; if (!peer || peer.destroyed) return this.join(n);
    for (const id of me < 0 ? list : list.slice(0, me)) { const r = await this.call(peer, id, CALL_MS, n); if (this.peer !== peer) return 'gone'; if (r === 'ok') return 'client'; if (r === 'no') return this.join(n); }
    if (me < 0) return this.join(n); // never heard who else is here
    this.room = n; this.lead(); this.claim(n, peer, !bye && list.length > 1); return 'host';
  }
  // Newcomers look for the room's name. It may take a while until the matchmaking server lets go of it.
  async claim(n, peer, doubt) {
    for (let i = 0; i < 40 && this.peer === peer && this.mode === 'host'; i++) {
      const [r, p] = await this.open(PREFIX + n); if (r === 'ok') { if (this.peer !== peer || this.mode !== 'host') return p.destroy(); this.front = p; return this.listen(p); }
      if (r === 'taken' && doubt && i > 1 && !this.conns.size) return this.cb.orphan(n); // nobody came: it is only this one who lost the host
      await wait(i < 10 ? 1500 : 4000);
    }
  }
  send(m, key) { // client: to host. host: to one player, or everyone when key is missing
    const s = JSON.stringify(m);
    if (this.mode === 'client') { try { this.up?.send(s); } catch { /* closing */ } return; }
    if (key !== undefined) { try { this.conns.get(key)?.c.send(s); } catch { /* closing */ } return; }
    for (const o of this.conns.values()) if (!(m.t === 's' && o.c.dataChannel?.bufferedAmount > 200000)) try { o.c.send(s); } catch { /* closing */ }
  }
}
function parse(d) { try { const m = typeof d === 'string' && d.length < 2e6 ? JSON.parse(d) : null; return m && typeof m === 'object' ? m : null; } catch { return null; } }
