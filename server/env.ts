import type { Arena } from './arena';
import type { BossCore } from './core';

export interface Env {
  ARENA: DurableObjectNamespace<Arena>;
  CORE: DurableObjectNamespace<BossCore>;
  ASSETS: Fetcher;
  SEASON1_HP: string;
  INTERMISSION_SEC: string;
  SEASON_TARGET_SEC: string;
}
