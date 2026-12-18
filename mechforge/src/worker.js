// MECHFORGE Worker: serves the app. (Accounts, gallery API and ranked
// matches arrive in phase 2 with Durable Objects.)
import { FILES } from './static.js';

const cache = new Map();
function body(f) {
  if (f.text != null) return f.text;
  if (!cache.has(f)) cache.set(f, Uint8Array.from(atob(f.b64), (c) => c.charCodeAt(0)));
  return cache.get(f);
}

export default {
  async fetch(req) {
    const url = new URL(req.url);
    let path = url.pathname;
    if (!FILES[path] && !path.includes('.')) path = '/index.html';
    const f = FILES[path];
    if (!f) return new Response('Not found', { status: 404 });
    const immutable = path.startsWith('/fonts/');
    return new Response(body(f), { headers: { 'content-type': f.type, 'cache-control': immutable ? 'public, max-age=31536000, immutable' : 'no-cache' } });
  },
};
