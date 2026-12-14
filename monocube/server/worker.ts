// 진입점: /ws 와 /api 를 처리하고, 나머지는 게임 화면 파일을 돌려줘요.
import type { Env } from './env';
import { normalizeToken } from './vault';

export { Arena } from './arena';
export { BossCore } from './core';
export { Vault } from './vault';

const json = (body: unknown, status = 200) => Response.json(body, { status, headers: { 'cache-control': 'no-store' } });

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

    if (url.pathname.startsWith('/api/')) return api(req, url, env, core);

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

/** 계정, 상점, 뽑기 API. 계정 코드는 x-mc-token 헤더로 받아요 */
async function api(req: Request, url: URL, env: Env, core: DurableObjectStub<import('./core').BossCore>): Promise<Response> {
  const vault = env.VAULT.get(env.VAULT.idFromName('global'));
  const path = url.pathname;
  if (path === '/api/status') return json(await core.status());
  if (path === '/api/top') {
    const st = await core.status();
    return json(await vault.top(st.season, 20));
  }
  if (path === '/api/season') {
    // 결과 화면: 지금 시즌이 격파됐으면 지금 시즌, 아니면 바로 전 시즌 (?s= 로 고를 수도 있어요)
    const st = await core.status();
    const want = Number(url.searchParams.get('s')) || (st.state === 1 ? st.season : st.season - 1);
    if (want < 1 || want > st.season) return json({ error: '아직 끝난 시즌이 없어요' }, 404);
    const rec = want === st.season ? { season: st.season, maxHp: st.maxHp, startedAt: st.startedAt, defeatedAt: st.defeatedAt, killer: st.killer } : await core.record(want);
    const res = await vault.seasonResult(want, normalizeToken(req.headers.get('x-mc-token')));
    return json({ ...res, record: rec, current: st.season, state: st.state, nextIn: st.nextIn });
  }
  if (path === '/api/dev' && env.DEV_TOOLS && req.method === 'POST') {
    // 개발용: 체력을 줄이거나 큐브 몇 개만 남겨서 페이즈·격파를 빨리 확인 (배포엔 DEV_TOOLS가 없어요)
    const b = await req.json<{ ratio?: number; keep?: number; cut?: 'slab' | 'corner' | 'half' }>().catch(() => ({}));
    return json(await core.devSet(b));
  }
  const body = req.method === 'POST' ? await req.json<Record<string, unknown>>().catch(() => ({}) as Record<string, unknown>) : {};

  if (path === '/api/account' && req.method === 'POST') {
    const r = await vault.create(String(body.nick ?? ''), req.headers.get('cf-connecting-ip') ?? 'local');
    return 'error' in r ? json(r, 429) : json(r);
  }

  const token = normalizeToken(req.headers.get('x-mc-token'));
  if (!token) return json({ error: '계정 코드가 없어요' }, 401);

  if (path === '/api/me') {
    const p = await vault.me(token);
    return p ? json(p) : json({ error: '계정을 찾을 수 없어요' }, 404);
  }
  if (req.method !== 'POST') return json({ error: 'POST만 돼요' }, 405);
  if (path === '/api/nick') {
    const p = await vault.setNick(token, String(body.nick ?? ''));
    return p ? json(p) : json({ error: '계정을 찾을 수 없어요' }, 404);
  }
  if (path === '/api/equip') {
    const p = await vault.equip(token, String(body.weapon ?? ''));
    if (!p) return json({ error: '계정을 찾을 수 없어요' }, 404);
    return 'error' in p ? json(p, 400) : json(p);
  }
  if (path === '/api/gacha') {
    const st = await core.status();
    const r = await vault.gacha(token, body.pool as 'ranged' | 'melee', Number(body.count) as 1 | 10, st.season);
    return r.ok ? json(r) : json(r, 400);
  }
  return json({ error: '없는 주소예요' }, 404);
}
