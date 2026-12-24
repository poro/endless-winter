// Endless Winter relay: one Durable Object per room, passing small JSON states between riders.
// It stores nothing on disk. Sockets hibernate, so an idle room costs nothing.
import { DurableObject } from 'cloudflare:workers';

const MAX_BYTES = 2048, MAX_RIDERS = 24, MAX_RATE = 40; // bytes per message, riders per room, messages per second
const STALE = 90_000;       // a silent socket may be dropped after this long, but only when the room is full
const KEEP_EVERY = 1000;    // how often a rider's latest state is copied to the hibernation-proof attachment
const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-methods': 'GET, OPTIONS', 'access-control-allow-headers': '*' };
const json = (body, status = 200) => Response.json(body, { status, headers: CORS });

/** Room names: [A-Za-z0-9_-], at most 32 characters. */
export const cleanRoom = (s) => s.replace(/[^A-Za-z0-9_-]/g, '').slice(0, 32);

export default {
  async fetch(request, env) {
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS });
    const { pathname } = new URL(request.url);
    if (pathname === '/') return json({ ok: true, service: 'endless-winter-mp', maxRiders: MAX_RIDERS });
    const m = pathname.match(/^\/room\/([^/]+)\/?$/);
    if (!m) return json({ error: 'not found' }, 404);
    let room = '';
    try { room = cleanRoom(decodeURIComponent(m[1])); } catch { /* malformed escape */ }
    if (!room) return json({ error: 'bad room name' }, 400);
    if (request.headers.get('upgrade')?.toLowerCase() !== 'websocket') return json({ error: 'expected a websocket' }, 426);
    return env.ROOMS.getByName(room).fetch(request);
  },
};

export class Room extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.riders = new Map(); // socket -> { id, state, at, kept, tokens }
    for (const ws of ctx.getWebSockets()) { // waking from hibernation
      const a = ws.deserializeAttachment();
      if (a) this.riders.set(ws, { ...a, kept: a.at, tokens: MAX_RATE });
    }
    // The usual keepalive is answered without waking the object.
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair('{"t":"ping"}', '{"t":"pong"}'));
  }

  async fetch() {
    const { 0: client, 1: server } = new WebSocketPair(), now = Date.now();
    if (this.riders.size >= MAX_RIDERS) for (const [ws, r] of this.riders) if (now - this.lastSeen(ws, r) > STALE) this.drop(ws, 1001, 'idle');
    if (this.riders.size >= MAX_RIDERS) {
      server.accept();
      server.send('{"t":"full"}');
      server.close(4003, 'room full');
      return new Response(null, { status: 101, webSocket: client });
    }
    const id = crypto.randomUUID().slice(0, 8), rider = { id, state: null, at: now, kept: now, tokens: MAX_RATE };
    const peers = [...this.riders.values()].map((r) => ({ ...r.state, id: r.id }));
    this.ctx.acceptWebSocket(server);
    this.riders.set(server, rider);
    this.keep(server, rider);
    this.send(server, JSON.stringify({ t: 'welcome', id, peers }));
    this.others(server, JSON.stringify({ t: 'join', id }));
    return new Response(null, { status: 101, webSocket: client });
  }

  webSocketMessage(ws, data) {
    const r = this.riders.get(ws);
    if (!r) return;
    if (typeof data !== 'string' || data.length > MAX_BYTES || new TextEncoder().encode(data).length > MAX_BYTES) return;
    const now = Date.now();
    r.tokens = Math.min(MAX_RATE, r.tokens + ((now - r.at) / 1000) * MAX_RATE);
    r.at = now;
    if (r.tokens < 1) return;
    r.tokens--;
    let m;
    try { m = JSON.parse(data); } catch { return; }
    if (!m || typeof m !== 'object') return;
    if (m.t === 'ping') return this.send(ws, '{"t":"pong"}');
    if (m.t !== 'state') return;
    const { t, id, ...state } = m; // the sender does not get to choose an id
    r.state = state;
    if (now - r.kept > KEEP_EVERY || !r.saved) { r.kept = now; r.saved = true; this.keep(ws, r); }
    this.others(ws, JSON.stringify({ ...state, t: 'state', id: r.id }));
  }
  webSocketClose(ws) { this.drop(ws); }
  webSocketError(ws) { this.drop(ws, 1011, 'error'); }

  lastSeen(ws, r) { return Math.max(r.at, this.ctx.getWebSocketAutoResponseTimestamp(ws)?.getTime() ?? 0); }
  keep(ws, { id, state, at }) { try { ws.serializeAttachment({ id, state, at }); } catch { /* socket already gone */ } }
  drop(ws, code = 1000, reason = '') {
    const r = this.riders.get(ws);
    this.riders.delete(ws);
    try { ws.close(code, reason); } catch { /* already closed */ }
    if (r) this.others(ws, JSON.stringify({ t: 'leave', id: r.id }));
  }
  send(ws, text) { try { ws.send(text); } catch { /* its close event will follow */ } }
  others(from, text) { for (const ws of this.riders.keys()) if (ws !== from) this.send(ws, text); }
}
