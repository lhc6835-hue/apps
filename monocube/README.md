# 모노큐브 (MONOCUBE)

전 세계가 함께 잡는 거대 큐브 보스, 1인칭 온라인 PvE 레이드.
기획은 [docs/기획서.md](docs/기획서.md)에 있어요.

## 실행

```bash
npm install
npm run dev        # 서버(wrangler, 8787) + 화면(vite, 5173) 같이 실행 → http://localhost:5173
npm run preview    # 배포와 같은 형태로 빌드해서 실행 → http://localhost:8787
```

조작: WASD 이동 · Space 점프(2단) · Shift 대시 · E 갈고리(큐브에 올라타기) · X 큐브에서 내리기 · 1/2·휠·Q 무기 교체 · 좌클릭 공격 · 우클릭 조준 · F3 네트워크 정보

모바일: 왼쪽 화면을 끌어서 이동 · 오른쪽 화면을 끌어서 시점 · 공격 버튼은 누른 채 끌면 조준도 같이 · 점프/대시/갈고리/조준/무기 교체/내리기 버튼. PC에서 터치 화면을 보려면 주소 뒤에 `?touch=1`

## 테스트

```bash
npm run typecheck
npm test                                                   # 물리·프로토콜·보스 패턴 단위 테스트
npm run test:net -- --bots 4 --lag 150 --jitter 40 --secs 20   # 서버 켠 상태에서 네트워크 테스트
```

네트워크 테스트는 헤드리스 브라우저 봇 여러 명을 붙이고 인위적인 지연·흔들림을 걸어서
내 위치 보정 크기와 다른 플레이어 움직임이 튀는지를 숫자로 보여줘요.
게임 주소에 `?lag=150&jitter=40`을 붙이면 직접 플레이하면서도 지연을 체험할 수 있어요.

보스 패턴을 바로 확인하고 싶으면 로컬 서버에 개발용 변수를 줘요 (배포엔 안 들어가요):

```bash
# 첫 폭주 5초 뒤, 큐블릿(6) → 회전 레이저(4) 순서로 강제, 플레이어 무적
npx wrangler dev --port 8787 --var DEV_FIRST_RAGE:5 --var DEV_PATTERNS:6,4 --var DEV_GOD:1
```
패턴 번호: 1 내려찍기, 2 조준 광선, 3 타일 폭격, 4 회전 레이저, 5 표면 전류, 6 큐블릿, 9 격자 폭발(페이즈 2부터), 10 삼중 파동(페이즈 3부터)

큐브가 부서지는 모습을 빨리 보고 싶으면 보스 체력을 확 낮춰요 (큐브 하나 체력이 십여 정도가 돼요).
`--persist-to`로 새 폴더를 주면 이전에 저장된 보스 상태 없이 새로 시작해요.

```bash
npx wrangler dev --port 8787 --persist-to .wrangler/test-state --var SEASON1_HP:300000 --var DEV_GOD:1
```

페이즈 전환과 시즌 끝(격파 → 보상 → 결과 화면 → 다음 시즌)을 빨리 보려면 `DEV_TOOLS`를 켜고 `/api/dev`로 보스 체력을 조절해요.
`DEV_TOOLS`가 없으면(배포) 이 주소는 막혀 있어요.

```bash
npx wrangler dev --port 8787 --persist-to .wrangler/test-state --var DEV_TOOLS:1 --var INTERMISSION_SEC:120 --var DEV_GOD:1
# 체력을 74%로 → 페이즈 2 전환 연출
curl -X POST localhost:8787/api/dev -H 'content-type: application/json' -d '{"ratio":0.74}'
# 꼭대기 가운데 큐브 2개만 남기기 → 쏴서 부수면 격파
curl -X POST localhost:8787/api/dev -H 'content-type: application/json' -d '{"keep":2}'
# 덩어리를 일부러 떼어내서 다시 붙는 모습 보기: half(가운데를 잘라 반쪽), slab(옆 한 겹), corner(위 모서리)
curl -X POST localhost:8787/api/dev -H 'content-type: application/json' -d '{"cut":"half"}'
```

## 구조

| 폴더 | 내용 |
|---|---|
| `shared/` | 클라이언트와 서버가 같이 쓰는 코드: 물리, 보스 움직임, 보스 몸(작은 큐브 13,824개), 명중 판정, 통신 형식 |
| `server/` | Cloudflare Worker와 Durable Object (`Arena` 경기장, `BossCore` 전 세계 체력·시즌) |
| `client/` | Three.js 게임 화면, HUD, 사운드 |
| `scripts/` | 개발 서버 실행, 네트워크 봇 테스트 |
| `tests/` | 단위 테스트 |

## 계정과 상점

- 계정, 파편, 무기, 뽑기 기록은 Durable Object `Vault`(내장 SQLite) 하나에 저장돼요. 따로 데이터베이스를 만들 필요가 없어요.
- 무기 성능, 뽑기 확률, 파편 버는 양은 전부 `shared/weapons.ts`에 있어요. 서버와 화면이 같은 표를 써요.
- 로컬(`wrangler dev`)에서는 `.wrangler/state`에 따로 저장돼서 배포된 계정과 섞이지 않아요.

## 배포

```bash
npx wrangler login   # 또는 CLOUDFLARE_API_TOKEN 환경 변수 ("Edit Cloudflare Workers" 템플릿 토큰)
npm run deploy       # 빌드 → 게임 화면 파일을 KV에 업로드 → Worker 배포
```

현재 주소: https://monocube.celesta.workers.dev

서버 설정(`wrangler.toml`의 vars): `SEASON1_HP` 시즌 1 체력, `INTERMISSION_SEC` 시즌 사이 쉬는 시간, `SEASON_TARGET_SEC` 시즌 목표 길이.

## 사운드 출처

모든 효과음과 음악은 OpenGameArt의 CC0(퍼블릭 도메인) 에셋이에요. 자세한 출처는 [client/public/audio/CREDITS.md](client/public/audio/CREDITS.md)에 있어요.
