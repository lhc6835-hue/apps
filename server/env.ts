import type { Arena } from './arena';
import type { BossCore } from './core';

export interface Env {
  ARENA: DurableObjectNamespace<Arena>;
  CORE: DurableObjectNamespace<BossCore>;
  /** 로컬 개발(wrangler dev): Workers 정적 에셋 */
  ASSETS?: Fetcher;
  /** 배포: 게임 화면 파일을 KV에 올려두고 여기서 꺼내 줘요 (scripts/deploy.mjs) */
  STATIC?: KVNamespace;
  SEASON1_HP: string;
  INTERMISSION_SEC: string;
  SEASON_TARGET_SEC: string;
}
