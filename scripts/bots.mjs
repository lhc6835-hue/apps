// 네트워크 테스트: 헤드리스 브라우저로 플레이어 여러 명을 붙이고,
// 일부러 지연/흔들림을 걸어놓고 예측·보정·보간이 잘 되는지 숫자로 확인해요.
//
//   npm run preview            (다른 터미널에서 서버 켜기)
//   npm run test:net -- --bots 4 --lag 150 --jitter 40 --secs 20
//
// 결과: 플레이어별 보정 크기(평균/최대), 다른 플레이어 움직임의 매끄러움, 스냅샷 수신율
import { chromium } from 'playwright';

const arg = (k, d) => {
  const i = process.argv.indexOf(`--${k}`);
  return i > 0 ? process.argv[i + 1] : d;
};
const URL = arg('url', 'http://127.0.0.1:8787');
const BOTS = Number(arg('bots', 4));
const LAG = Number(arg('lag', 150));
const JITTER = Number(arg('jitter', 40));
const SECS = Number(arg('secs', 20));
const SHOT = arg('shot', '');

const browser = await chromium.launch({
  args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
});
const pages = [];
for (let i = 0; i < BOTS; i++) {
  const ctx = await browser.newContext({ viewport: { width: 480, height: 270 } });
  const p = await ctx.newPage();
  p.setDefaultTimeout(90000);
  p.on('pageerror', (e) => console.log(`[봇${i}] 오류: ${e.message}`));
  await p.goto(`${URL}/?bot=1&lag=${LAG}&jitter=${JITTER}&norender=1`, { waitUntil: 'domcontentloaded' });
  await p.fill('#nick', `봇${i}`);
  await p.click('#join button');
  pages.push(p);
}
await pages[0].waitForTimeout(2500);

// 봇 0은 관찰자(다른 봇들을 바라봄), 나머지는 뛰어다니며 공격
const drive = (p, i) =>
  p.evaluate((i) => {
    const g = window.__game;
    g.setSlot(i % 2);
    let t = 0;
    const timer = setInterval(() => {
      t += 0.1;
      if (!g.alive) return;
      const keys = ['KeyW', 'KeyA', 'KeyD'];
      g.keys.clear();
      g.keys.add('KeyW');
      if (Math.sin(t * 0.7 + i) > 0.3) g.keys.add(keys[1 + (i % 2)]);
      if (Math.random() < 0.05) g.pressCode('Space');
      if (Math.random() < 0.02) g.pressCode('ShiftLeft');
      g.look(14 + i * 3, 0);
      g.mouseDown = Math.sin(t + i) > 0;
    }, 100);
    window.__stop = () => clearInterval(timer);
  }, i);
for (let i = 1; i < pages.length; i++) await drive(pages[i], i);

// 관찰자: 다른 봇이 내 화면에서 얼마나 매끄럽게 움직이는지, 화면 그리는 것과 상관없이 60Hz로 기록
// (헤드리스 소프트웨어 렌더링은 너무 느려서, 그리기는 끄고 보간 결과만 재요)
await pages[0].evaluate(() => {
  const g = window.__game;
  window.__track = [];
  setInterval(() => {
    const ids = g.avatars.ids();
    if (!ids.length) return;
    const sn = g.net.serverNow();
    const r = g.remoteAt(ids[0], sn - g.interpDelay);
    const p = g.targetPos(ids[0], sn, g.pose(sn - g.interpDelay));
    const S = g.snaps;
    const ti = sn - g.interpDelay;
    const edge = !S.length ? 'none' : ti > S[S.length - 1].t ? 'late' : ti < S[0].t ? 'early' : 'in';
    if (r && p) window.__track.push([performance.now(), p[0], p[1], p[2], r.flags & 1, r.mode, edge, S.length ? +(S[S.length - 1].t - ti).toFixed(3) : 0, +g.interpDelay.toFixed(3)]);
  }, 16);
});

await pages[0].waitForTimeout(SECS * 1000);

// 스크린샷용: 그래픽을 켠 관전자 한 명을 잠깐 붙여요
if (SHOT) {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 720 } });
  const p = await ctx.newPage();
  p.setDefaultTimeout(90000);
  await p.goto(`${URL}/?bot=1`, { waitUntil: 'domcontentloaded' });
  await p.fill('#nick', '관전');
  await p.click('#join button');
  await p.waitForTimeout(5000);
  await p.evaluate(() => {
    const g = window.__game;
    const id = g.avatars.ids()[0];
    const a = id !== undefined && g.avatars.map.get(id);
    g.aimAt(a ? [a.root.position.x, a.root.position.y + 1, a.root.position.z] : [0, 8, 0]);
  });
  await p.waitForTimeout(1500);
  await p.screenshot({ path: SHOT });
}

const rows = [];
for (let i = 0; i < pages.length; i++) {
  const s = await pages[i].evaluate(() => {
    const g = window.__game;
    const c = g.corrections;
    const sorted = [...c].sort((a, b) => a - b);
    return {
      rtt: Math.round(g.net.rtt * 1000),
      보정평균cm: +((c.reduce((a, b) => a + b, 0) / Math.max(1, c.length)) * 100).toFixed(2),
      보정p95cm: +((sorted[Math.floor(sorted.length * 0.95)] ?? 0) * 100).toFixed(2),
      확인대기입력: g.pending.length,
      보간지연ms: Math.round(g.interpDelay * 1000),
      보이는다른플레이어: g.avatars.ids().length,
      내누적피해: g.myDamage,
      전세계체력: g.global.hp,
    };
  });
  rows.push({ 봇: i, ...s });
}
console.table(rows);

// 다른 플레이어 움직임의 매끄러움: 보간된 위치의 속도가 게임에서 낼 수 있는 최고 속도(갈고리 85m/s)를
// 크게 넘으면(100m/s 이상) '순간이동처럼 튄 것'으로 셉니다. 부활로 인한 이동은 빼요.
const track = await pages[0].evaluate(() => window.__track);
let jumps = 0;
let maxSpeed = 0;
for (let i = 1; i < track.length; i++) {
  const a = track[i - 1];
  const b = track[i];
  if (!a[4] || !b[4]) continue;
  const dt = (b[0] - a[0]) / 1000;
  if (dt <= 0) continue;
  const v = Math.hypot(b[1] - a[1], b[2] - a[2], b[3] - a[3]) / dt;
  maxSpeed = Math.max(maxSpeed, v);
  if (v > 100) {
    jumps++;
    if (process.env.DEBUG && jumps < 15) console.log('튐', v.toFixed(0), JSON.stringify(a.slice(5)), JSON.stringify(b.slice(5)), (dt * 1000).toFixed(0) + 'ms');
  }
}
console.log(
  `관찰 샘플 ${track.length}개 · 보간된 최고 속도 ${maxSpeed.toFixed(1)}m/s (갈고리 최고 85m/s) · 순간이동처럼 튄 횟수 ${jumps}`,
);
await browser.close();
