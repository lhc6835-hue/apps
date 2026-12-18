// MECHFORGE Worker: serves the app and forwards /api to the Hub Durable Object.
import { FILES } from './static.js';
export { Hub } from './hub.js';

const cache = new Map();
function body(f) {
  if (f.text != null) return f.text;
  if (!cache.has(f)) cache.set(f, Uint8Array.from(atob(f.b64), (c) => c.charCodeAt(0)));
  return cache.get(f);
}

export default {
  async fetch(req, env) {
    const url = new URL(req.url);
    if (url.pathname.startsWith('/api/')) {
      const hub = env.HUB.get(env.HUB.idFromName('main'));
      return hub.fetch(req);
    }
    let path = url.pathname;
    if (!FILES[path] && !path.includes('.')) path = '/index.html';
    const f = FILES[path];
    if (!f) return new Response('Not found', { status: 404 });
    const immutable = path.startsWith('/fonts/') || path.startsWith('/media/') || path.startsWith('/sfx/');
    return new Response(body(f), { headers: { 'content-type': f.type, 'cache-control': immutable ? 'public, max-age=31536000, immutable' : 'no-cache' } });
  },
};
