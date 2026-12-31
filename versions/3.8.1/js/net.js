// Peer-to-peer rooms. The first player to reach a room hosts it; everyone else connects to them.
// Room names are fixed, so pressing Play always lands in the fullest open server.
const PREFIX = 'irredeemable-3-8-1-s', MAX = 10, CONNECT_MS = 9000;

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

export class Net {
  // cb: hello(key) client may introduce itself, msg(key, data), left(key), lost()
  constructor(cb) { this.cb = cb; this.mode = 'solo'; this.room = 0; this.conns = new Map(); this.key = 0; }
  close() {
    if (this.mode === 'host') this.send({ t: 'bye' });
    this.mode = 'solo'; const p = this.peer; this.peer = this.up = null; this.conns.clear(); clearInterval(this.beat);
    setTimeout(() => { try { p?.destroy(); } catch { /* already closed */ } }, 60); // lets the goodbye leave first
  }
  // claim: take over the room name straight away instead of looking for its host first.
  async join(first = 1, claim = false) {
    this.close();
    if (!window.RTCPeerConnection) return 'solo';
    try { await loadLib(); } catch { return 'solo'; }
    for (let i = 0; claim && i < 2; i++) { if (await this.host(first) === 'ok') return 'host'; await new Promise(f => setTimeout(f, 900)); }
    for (let n = first, tries = 0; n < first + 12;) {
      const r = await this.client(n);
      if (r === 'ok') return 'client';
      if (r === 'none') { const h = await this.host(n); if (h === 'ok') return 'host'; if (h === 'taken' && ++tries < 4) { await new Promise(f => setTimeout(f, 500 + Math.random() * 700)); continue; } if (h === 'err') return 'solo'; }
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
    const [r, peer] = await this.open(); if (r !== 'ok') return 'err';
    return new Promise(done => {
      let settled = false; const end = v => { if (settled) return; settled = true; clearTimeout(t); if (v !== 'ok') peer.destroy(); done(v); };
      const t = setTimeout(() => end('dead'), CONNECT_MS);
      peer.on('error', e => end(e.type === 'peer-unavailable' ? 'none' : 'err'));
      const c = peer.connect(PREFIX + n, { reliable: true });
      c.on('open', () => { this.up = c; c.send(JSON.stringify(this.cb.intro())); });
      c.on('data', d => {
        const m = parse(d); if (!m) return; this.heard = performance.now();
        if (m.t === 'full') return end('full'); if (m.t === 'bye') return lost();
        if (m.t === 'wel' && !settled) { this.peer = peer; this.room = n; this.mode = 'client'; end('ok'); clearInterval(this.beat); this.beat = setInterval(() => { if (performance.now() - this.heard > 6500) lost(); }, 1000); }
        this.cb.msg(0, m);
      });
      const lost = () => { if (this.up === c && this.mode === 'client') { this.close(); this.cb.lost(n); } };
      c.on('close', () => { end('dead'); lost(); });
    });
  }
  async host(n) {
    const [r, peer] = await this.open(PREFIX + n); if (r !== 'ok') return r;
    this.peer = peer; this.room = n; this.mode = 'host'; this.conns.clear();
    peer.on('disconnected', () => { if (this.peer === peer) setTimeout(() => { try { if (this.peer === peer && peer.disconnected && !peer.destroyed) peer.reconnect(); } catch { /* stays playable for people already here */ } }, 2000); });
    peer.on('connection', c => {
      const key = ++this.key, o = { c, heard: performance.now(), in: false };
      c.on('data', d => {
        const m = parse(d); if (!m) return; o.heard = performance.now();
        if (!o.in) { if (m.t !== 'hello') return; if (this.conns.size >= MAX - 1) { c.send('{"t":"full"}'); setTimeout(() => c.close(), 800); return; } o.in = true; this.conns.set(key, o); }
        this.cb.msg(key, m);
      });
      const bye = () => { if (this.conns.get(key) === o) { this.conns.delete(key); this.cb.left(key); } }; o.bye = bye;
      c.on('close', bye); c.on('error', bye);
    });
    clearInterval(this.beat); this.beat = setInterval(() => { for (const o of [...this.conns.values()]) if (performance.now() - o.heard > 12000) { o.bye(); try { o.c.close(); } catch { /* gone */ } } }, 2000);
    return 'ok';
  }
  send(m, key) { // client: to host. host: to one player, or everyone when key is missing
    const s = JSON.stringify(m);
    if (this.mode === 'client') { try { this.up?.send(s); } catch { /* closing */ } return; }
    if (key !== undefined) { try { this.conns.get(key)?.c.send(s); } catch { /* closing */ } return; }
    for (const o of this.conns.values()) if (!(m.t === 's' && o.c.dataChannel?.bufferedAmount > 200000)) try { o.c.send(s); } catch { /* closing */ }
  }
}
function parse(d) { try { const m = typeof d === 'string' && d.length < 2e6 ? JSON.parse(d) : null; return m && typeof m === 'object' ? m : null; } catch { return null; } }
