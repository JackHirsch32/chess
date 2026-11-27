// Cloudflare Worker + Durable Object version of the chess server.
// One Durable Object = one room (named by its 4-letter code).
const A = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
const json = (o, c = 200) => new Response(JSON.stringify(o), { status: c, headers: { 'Content-Type': 'application/json' } });
const stubFor = (env, code) => env.ROOMS.get(env.ROOMS.idFromName(code));
const validCode = c => /^[A-Z]{4}$/.test(c);

export default {
  async fetch(req, env) {
    const u = new URL(req.url);
    const code = (u.searchParams.get('code') || '').toUpperCase();
    if (u.pathname === '/api/info') return json({ ips: [], port: 0 });
    if (u.pathname === '/api/create' && req.method === 'POST') {
      let body = {};
      try { body = await req.json(); } catch { /* use untimed default */ }
      const minutes = [0, 5, 10, 15].includes(body.minutes) ? body.minutes : 0;
      for (let i = 0; i < 8; i++) {
        const c = Array.from({ length: 4 }, () => A[Math.random() * A.length | 0]).join('');
        const r = await stubFor(env, c).fetch('https://room/init', {
          method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ minutes })
        });
        if (r.ok) return json({ code: c });
      }
      return json({ error: 'busy' }, 503);
    }
    if (u.pathname === '/api/room' || u.pathname === '/api/events') {
      if (!validCode(code)) return json({ ok: false }, 404);
      return stubFor(env, code).fetch(req);
    }
    if (u.pathname === '/api/act' && req.method === 'POST') {
      const text = await req.text();
      let m; try { m = JSON.parse(text); } catch { return json({ ok: false }, 400); }
      const c = String(m.code || '').toUpperCase();
      if (!validCode(c)) return json({ ok: false }, 404);
      return stubFor(env, c).fetch('https://room/api/act', { method: 'POST', body: text });
    }
    const asset = await env.ASSETS.fetch(req);
    if ((u.pathname === '/' || u.pathname === '/index.html') && asset.ok) {
      const html = await asset.text();
      return new Response(html.replace('</body>', '<script src="/enhancements.js"></script></body>'), {
        status: asset.status, headers: asset.headers
      });
    }
    return asset;
  },
};

export class Room {
  constructor(state) {
    this.state = state;
    this.clients = [];
    this.r = null;
    this.ready = state.blockConcurrencyWhile(async () => { this.r = (await state.storage.get('r')) || null; });
  }
  save() {
    this.state.storage.put('r', this.r);
    const c = this.r && this.r.clock;
    const delay = c && c.active ? Math.max(1, c[c.active] - (Date.now() - c.lastAt)) : 24 * 3600e3;
    this.state.storage.setAlarm(Date.now() + Math.min(delay, 24 * 3600e3));
  }
  async alarm() {
    if (this.r && !this.r.over && this.r.clock && this.r.clock.active) {
      const c = this.r.clock, now = Date.now();
      c[c.active] -= now - c.lastAt;
      c.lastAt = now;
      if (c[c.active] <= 0) {
        this.r.over = `${c.active === 'w' ? 'Black' : 'White'} wins on time`;
        c[c.active] = 0; c.active = null;
        this.bcast(); this.save(); return;
      }
    }
    if (!this.clients.length) { this.r = null; await this.state.storage.deleteAll(); }
    else this.save();
  }
  colorOf(pid) { return this.r.p.w === pid ? 'w' : this.r.p.b === pid ? 'b' : 's'; }
  online(pid) { return !!pid && this.clients.some(c => c.pid === pid); }
  clockSnapshot() {
    const c = this.r.clock;
    if (!c || !c.baseMs) return null;
    const now = Date.now(), w = c.w, b = c.b;
    if (c.active) {
      const left = Math.max(0, c[c.active] - (now - c.lastAt));
      return { w: c.active === 'w' ? left : w, b: c.active === 'b' ? left : b, active: c.active, lastAt: now, baseMs: c.baseMs };
    }
    return { w, b, active: null, lastAt: now, baseMs: c.baseMs };
  }
  bcast() {
    const r = this.r, enc = new TextEncoder();
    for (const c of [...this.clients]) {
      const d = { color: this.colorOf(c.pid), moves: r.moves, over: r.over, draw: r.draw, rm: r.rm,
        players: { w: this.online(r.p.w), b: this.online(r.p.b) }, clock: this.clockSnapshot() };
      c.w.write(enc.encode('data: ' + JSON.stringify(d) + '\n\n')).catch(() => this.drop(c));
    }
  }
  drop(c) {
    if (!this.clients.includes(c)) return;
    this.clients = this.clients.filter(x => x !== c);
    clearInterval(c.hb); c.w.close().catch(() => {});
    if (this.r) this.bcast();
  }
  async fetch(req) {
    await this.ready;
    const u = new URL(req.url);
    if (u.pathname === '/init') {
      if (this.r) return new Response('exists', { status: 409 });
      let body = {};
      try { body = await req.json(); } catch { /* use untimed default */ }
      const minutes = [0, 5, 10, 15].includes(body.minutes) ? body.minutes : 0;
      const baseMs = minutes * 60 * 1000;
      this.r = { p: {}, moves: [], over: null, draw: null, rm: {}, clock: { baseMs, w: baseMs, b: baseMs, active: null, lastAt: null } };
      this.save(); return new Response('ok');
    }
    if (!this.r) return json({ ok: false }, 404);
    if (u.pathname === '/api/room') return json({ ok: true });
    if (u.pathname === '/api/events') {
      const pid = u.searchParams.get('pid') || '', r = this.r;
      if (r.p.w !== pid && r.p.b !== pid) { if (!r.p.w) r.p.w = pid; else if (!r.p.b) r.p.b = pid; this.save(); }
      const { readable, writable } = new TransformStream();
      const c = { pid, w: writable.getWriter() };
      const enc = new TextEncoder();
      c.hb = setInterval(() => c.w.write(enc.encode(': ping\n\n')).catch(() => this.drop(c)), 15000);
      this.clients.push(c);
      if (r.clock.baseMs && !r.clock.active && r.p.w && r.p.b && !r.moves.length && !r.over) {
        r.clock.active = 'w'; r.clock.lastAt = Date.now(); this.save();
      }
      req.signal.addEventListener('abort', () => this.drop(c));
      this.bcast();
      return new Response(readable, { headers: { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache' } });
    }
    if (u.pathname === '/api/act') {
      let m; try { m = JSON.parse(await req.text()); } catch { return json({ ok: false }, 400); }
      const r = this.r, col = this.colorOf(m.pid), now = Date.now();
      if (col === 's') return json({ ok: false }, 403);
      const turn = r.moves.length % 2 ? 'b' : 'w';
      if (m.type === 'move' && !r.over && col === turn && /^[a-h][1-8][a-h][1-8][qrbn]?$/.test(m.mv || '')) {
        const clock = r.clock;
        if (clock.baseMs && clock.active) {
          clock[clock.active] -= now - clock.lastAt;
          clock.lastAt = now;
          if (clock[clock.active] <= 0) {
            r.over = `${clock.active === 'w' ? 'Black' : 'White'} wins on time`;
            clock[clock.active] = 0; clock.active = null;
            this.save(); this.bcast(); return json({ ok: false, over: r.over });
          }
        }
        r.moves.push(m.mv); r.draw = null;
        if (typeof m.over === 'string') r.over = m.over.slice(0, 80);
        if (clock.baseMs && !r.over) {
          clock.active = col === 'w' ? 'b' : 'w'; clock.lastAt = now;
        } else clock.active = null;
      } else if (m.type === 'resign' && !r.over) {
        r.over = col === 'w' ? 'Black wins — White resigned' : 'White wins — Black resigned';
        r.clock.active = null;
      } else if (m.type === 'draw' && !r.over) {
        if (r.draw && r.draw !== col) { r.over = 'Draw by agreement'; r.draw = null; r.clock.active = null; } else r.draw = col;
      } else if (m.type === 'rematch' && r.over) {
        r.rm[col] = 1;
        if (r.rm.w && r.rm.b) {
          [r.p.w, r.p.b] = [r.p.b, r.p.w]; r.moves = []; r.over = null; r.draw = null; r.rm = {};
          r.clock.w = r.clock.baseMs; r.clock.b = r.clock.baseMs;
          r.clock.active = r.clock.baseMs && r.p.w && r.p.b ? 'w' : null;
          r.clock.lastAt = r.clock.active ? Date.now() : null;
        }
      }
      this.save(); this.bcast(); return json({ ok: true });
    }
    return new Response('Not found', { status: 404 });
  }
}
