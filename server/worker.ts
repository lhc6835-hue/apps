// 진입점: /ws 와 /api 를 처리하고, 나머지는 게임 화면 파일을 돌려줘요.
import type { Env } from './env';

export { Arena } from './arena';
export { BossCore } from './core';

export default {
  async fetch(req: Request, env: Env): Promise<Response> {
    const url = new URL(req.url);
    const core = env.CORE.get(env.CORE.idFromName('global'));

    if (url.pathname === '/ws') {
      if (req.headers.get('Upgrade') !== 'websocket') return new Response('websocket only', { status: 426 });
      const arenaId = await core.assign();
      const stub = env.ARENA.get(env.ARENA.idFromName(arenaId));
      const fwd = new URL(req.url);
      fwd.searchParams.set('arena', arenaId);
      return stub.fetch(new Request(fwd.toString(), req));
    }

    if (url.pathname === '/api/status') {
      const s = await core.status();
      return Response.json(s, { headers: { 'cache-control': 'no-store' } });
    }

    if (env.ASSETS) return env.ASSETS.fetch(req);
    if (env.STATIC) return serveStatic(env.STATIC, url.pathname);
    return new Response('not found', { status: 404 });
  },
} satisfies ExportedHandler<Env>;

const TYPES: Record<string, string> = {
  html: 'text/html; charset=utf-8',
  js: 'text/javascript; charset=utf-8',
  css: 'text/css; charset=utf-8',
  mp3: 'audio/mpeg',
  ogg: 'audio/ogg',
  png: 'image/png',
  svg: 'image/svg+xml',
  ico: 'image/x-icon',
  json: 'application/json',
  md: 'text/markdown; charset=utf-8',
};

async function serveStatic(kv: KVNamespace, path: string): Promise<Response> {
  let key = decodeURIComponent(path.replace(/^\/+/, ''));
  if (!key || key.endsWith('/')) key += 'index.html';
  let body = await kv.get(key, { type: 'arrayBuffer', cacheTtl: 300 });
  // 주소창에서 아무 경로로 들어와도 게임 화면이 뜨게 (확장자 없는 경로만)
  if (!body && !/\.[a-z0-9]+$/i.test(key)) {
    key = 'index.html';
    body = await kv.get(key, { type: 'arrayBuffer', cacheTtl: 300 });
  }
  if (!body) return new Response('not found', { status: 404 });
  const ext = key.split('.').pop()!.toLowerCase();
  // assets/ 아래는 파일 이름에 해시가 붙어 있어서 오래 캐시해도 돼요
  const cache = key.startsWith('assets/') ? 'public, max-age=31536000, immutable' : key === 'index.html' ? 'no-cache' : 'public, max-age=3600';
  return new Response(body, { headers: { 'content-type': TYPES[ext] ?? 'application/octet-stream', 'cache-control': cache } });
}
