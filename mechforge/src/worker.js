// MECHFORGE Worker: serves the app, forwards /api to the Hub Durable Object,
// and connects live battles to the Matchmaker and the Duel rooms.
import { FILES } from './static.js';
export { Hub } from './hub.js';
export { Matchmaker, Duel } from './live.js';

const cache = new Map();
function body(f) {
  if (f.text != null) return f.text;
  if (!cache.has(f)) cache.set(f, Uint8Array.from(atob(f.b64), (c) => c.charCodeAt(0)));
  return cache.get(f);
}
const CODE = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
const code = () => { let s = ''; for (const b of crypto.getRandomValues(new Uint8Array(6))) s += CODE[b % CODE.length]; return s; };
const json = (d, status = 200) => Response.json(d, { status });
const withColo = (req) => { const r = new Request(req); r.headers.set('x-colo', req.cf?.colo || ''); return r; };
const duel = (env, room) => env.DUEL.get(env.DUEL.idFromName('room:' + room));

export default {
  async fetch(req, env) {
    const url = new URL(req.url);
    const p = url.pathname;
    if (p === '/api/live/queue') return env.MATCH.get(env.MATCH.idFromName('main')).fetch(withColo(req));
    let m;
    if ((m = p.match(/^\/api\/live\/room\/([A-Za-z0-9]{6,12})\/ws$/))) return duel(env, m[1]).fetch(withColo(req));
    if (p === '/api/live/room' && req.method === 'POST') {
      // a friend room: anyone signed in (guests too) can open one and share the code
      const token = req.headers.get('authorization')?.replace(/^Bearer /, '') || '';
      const who = await env.HUB.get(env.HUB.idFromName('main')).liveWho(token);
      if (!who) return json({ error: '계정을 확인하지 못했어요. 새로고침해 주세요.' }, 401);
      for (let i = 0; i < 5; i++) {
        const room = code();
        const r = await duel(env, room).setup({ room, ranked: false, host: who.id, seats: [{ uid: who.id, nick: who.nick, rating: who.rating }] });
        if (r.ok) return json({ room });
      }
      return json({ error: '방을 만들지 못했어요. 다시 시도해 주세요.' }, 503);
    }
    if (p.startsWith('/api/')) return env.HUB.get(env.HUB.idFromName('main')).fetch(req);
    let path = p;
    if (!FILES[path] && !path.includes('.')) path = '/index.html';
    const f = FILES[path];
    if (!f) return new Response('Not found', { status: 404 });
    const immutable = path.startsWith('/fonts/') || path.startsWith('/media/') || path.startsWith('/sfx/');
    return new Response(body(f), { headers: { 'content-type': f.type, 'cache-control': immutable ? 'public, max-age=31536000, immutable' : 'no-cache' } });
  },
};
