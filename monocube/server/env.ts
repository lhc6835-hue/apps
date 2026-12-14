import type { Arena } from './arena';
import type { BossCore } from './core';
import type { Vault } from './vault';

export interface Env {
  ARENA: DurableObjectNamespace<Arena>;
  CORE: DurableObjectNamespace<BossCore>;
  VAULT: DurableObjectNamespace<Vault>;
  /** 로컬 개발(wrangler dev): Workers 정적 에셋 */
  ASSETS?: Fetcher;
  /** 배포: 게임 화면 파일을 KV에 올려두고 여기서 꺼내 줘요 (scripts/deploy.mjs) */
  STATIC?: KVNamespace;
  SEASON1_HP: string;
  INTERMISSION_SEC: string;
  SEASON_TARGET_SEC: string;
  /** 개발용(배포엔 없음): 첫 폭주까지 걸리는 초 */
  DEV_FIRST_RAGE?: string;
  /** 개발용(배포엔 없음): 이 순서대로 패턴을 강제 (예: "3,4,6") */
  DEV_PATTERNS?: string;
  /** 개발용(배포엔 없음): 플레이어가 피해를 받지 않음 */
  DEV_GOD?: string;
  /** 개발용(배포엔 없음): /api/dev 로 보스 체력 조절 */
  DEV_TOOLS?: string;
}
