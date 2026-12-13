// 진입점: 정적 파일(게임 화면)은 assets가 주고, /ws 와 /api 만 여기서 처리해요.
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

    return env.ASSETS.fetch(req);
  },
} satisfies ExportedHandler<Env>;
