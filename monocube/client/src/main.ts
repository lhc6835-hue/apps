import './style.css';
import { sfx } from './audio';
import { Game } from './game';
import { loadGfx, saveGfx, PARTICLE_MUL, type Gfx } from './gfx';
import { Settings } from './settings';
import { IS_TOUCH } from './touch';
import { account } from './account';
import { Shop } from './shop';
import { SeasonBoard } from './season';

if (IS_TOUCH) document.body.classList.add('touch');
const canvas = document.getElementById('gl') as HTMLCanvasElement;
const game = new Game(canvas);

// ── 설정 (브라우저에 저장)
const nick = document.getElementById('nick') as HTMLInputElement;
const musicVol = document.getElementById('music-vol') as HTMLInputElement;
const sens = document.getElementById('sens') as HTMLInputElement;
const err = document.getElementById('join-err')!;
const btn = document.querySelector('#join button') as HTMLButtonElement;
const shop = new Shop();
const board = new SeasonBoard();
game.board = board;
board.onClose = () => {
  if (game.joined && !IS_TOUCH && !game.bot) canvas.requestPointerLock();
};
const freeMouse = () => {
  game.mouseDown = game.rightDown = false;
  game.keys.clear();
  if (document.pointerLockElement) document.exitPointerLock();
};
for (const id of ['rank-btn', 'title-rank', 'inter-chip', 'title-result']) {
  document.getElementById(id)!.addEventListener('pointerdown', (e) => {
    e.stopPropagation();
    freeMouse();
  });
}
document.getElementById('title-result')!.addEventListener('click', () => void board.showResult());
const titleShards = document.querySelector('#title-shards b') as HTMLElement;

// ── 계정과 파편
account.onChange((p) => {
  titleShards.textContent = p.shards.toLocaleString();
  game.hud.setShards(p.shards);
});
if (account.token) void account.refresh().catch(() => {});
game.onShards = (total) => game.hud.setShards(total);
shop.onEquip = () => {
  if (game.joined) game.net.sendJson({ type: 'loadout' });
};
shop.onClose = () => {
  if (game.joined && !IS_TOUCH && !game.bot) canvas.requestPointerLock();
};
const openShop = () => {
  game.mouseDown = game.rightDown = false;
  game.keys.clear();
  if (document.pointerLockElement) document.exitPointerLock();
  shop.show();
};
document.getElementById('shop-btn')!.addEventListener('click', (e) => {
  e.stopPropagation();
  shop.open ? shop.close() : openShop();
});
window.addEventListener('keydown', (e) => {
  if (!game.joined || e.code !== 'KeyB' || (e.target as HTMLElement)?.tagName === 'INPUT') return;
  shop.open ? shop.close() : openShop();
});
document.getElementById('title-shop')!.addEventListener('click', async () => {
  unlock();
  sfx.uiConfirm();
  err.textContent = '';
  try {
    await account.ensure(nick.value.trim());
    shop.show('gacha');
  } catch {
    err.textContent = '서버에 연결하지 못했어요. 잠시 뒤 다시 시도해 주세요.';
  }
});

nick.value = localStorage.getItem('mc.nick') ?? '';
musicVol.value = localStorage.getItem('mc.music') ?? '0.45';
sens.value = localStorage.getItem('mc.sens') ?? '1';
game.sens = Number(sens.value);
sfx.setMusicVolume(Number(musicVol.value));

// ── 그래픽 설정 (휴대폰은 처음엔 "낮음"으로)
const fpsEl = document.getElementById('fps')!;
let gfx: Gfx = loadGfx();
const applyGfx = (g: Gfx) => {
  gfx = { ...g };
  saveGfx(gfx);
  // 설정을 바꾸면 자동 해상도가 낮춰 둔 것도 처음부터 (고른 화질 그대로)
  game.stage.dynRes = 1;
  gov.trial = null;
  gov.cooldown = 0;
  game.stage.apply(gfx);
  game.fx.setBudget(PARTICLE_MUL[gfx.particles]);
  fpsEl.classList.toggle('hidden', !gfx.showFps);
  gov.reset();
};
const settings = new Settings(gfx, applyGfx, { music: musicVol, sens });
const openSettings = () => {
  game.mouseDown = game.rightDown = false;
  game.keys.clear();
  if (document.pointerLockElement) document.exitPointerLock();
  if (shop.open) shop.close();
  settings.show();
};
settings.onClose = () => {
  if (game.joined && !IS_TOUCH && !game.bot) canvas.requestPointerLock();
};
document.getElementById('set-btn')!.addEventListener('click', (e) => {
  e.stopPropagation();
  settings.open ? settings.close() : openSettings();
});
document.getElementById('title-settings')!.addEventListener('click', () => {
  unlock();
  sfx.uiConfirm();
  settings.show();
});
musicVol.oninput = () => {
  localStorage.setItem('mc.music', musicVol.value);
  sfx.setMusicVolume(Number(musicVol.value));
};
sens.oninput = () => {
  localStorage.setItem('mc.sens', sens.value);
  game.sens = Number(sens.value);
};

// 브라우저는 사용자가 한 번 클릭해야 소리를 낼 수 있어요
const unlock = () => {
  sfx.unlock();
  if (!game.joined) sfx.playMusic('title');
};
window.addEventListener('pointerdown', unlock);
window.addEventListener('keydown', unlock);
// iOS 사파리는 손을 뗄 때(touchend)만 소리를 켜 줘요
window.addEventListener('touchend', unlock);

// ── 시작 화면에 실시간 보스 체력
async function pollStatus() {
  if (game.joined) return;
  try {
    const r = await fetch('/api/status');
    if (r.ok) {
      const s = await r.json();
      game.global = { hp: s.hp, maxHp: s.maxHp, dps: s.dps, online: s.online, season: s.season, state: s.state };
      game.hud.setTitleHp(s.hp);
      board.setIntermission(s.state === 1, s.nextIn);
    }
  } catch {
    /* 서버가 아직 안 떠 있음 */
  }
  setTimeout(pollStatus, 3000);
}
void pollStatus();

document.getElementById('join')!.addEventListener('submit', async (e) => {
  e.preventDefault();
  unlock();
  sfx.uiConfirm();
  const name = nick.value.trim() || `큐브헌터${Math.floor(Math.random() * 900 + 100)}`;
  localStorage.setItem('mc.nick', name);
  btn.disabled = true;
  err.textContent = '';
  try {
    // 봇(네트워크 테스트)은 계정 없이 들어가요
    const token = game.bot ? null : (await account.ensure(name), account.token);
    if (account.profile) {
      localStorage.setItem('mc.nick', account.profile.nick);
      game.hud.setShards(account.profile.shards);
    }
    shop.setSeason(game.global.season || 1);
    await game.join(account.profile?.nick ?? name, token);
    document.getElementById('title')!.classList.add('hidden');
    if (IS_TOUCH) enterMobileFullscreen();
    else if (!game.bot) canvas.requestPointerLock();
  } catch {
    err.textContent = '서버에 연결하지 못했어요. 잠시 뒤 다시 시도해 주세요.';
    btn.disabled = false;
  }
});

/** 휴대폰: 전체 화면 + 가로 고정 (지원하는 브라우저에서만, 안 되면 조용히 넘어가요) */
function enterMobileFullscreen() {
  const el = document.documentElement as HTMLElement & { webkitRequestFullscreen?: () => void };
  try {
    const p = el.requestFullscreen ? el.requestFullscreen({ navigationUI: 'hide' }) : el.webkitRequestFullscreen?.();
    Promise.resolve(p)
      .then(() => (screen.orientation as ScreenOrientation & { lock?: (o: string) => Promise<void> }).lock?.('landscape'))
      .catch(() => {});
  } catch {
    /* 지원 안 함 */
  }
}

// ── 메인 루프
/**
 * 자동 해상도: 1초마다 프레임을 재요.
 * - 3초 연속 목표보다 많이 모자랄 때만 해상도를 10% 내려요 (한 번 끊긴 걸로는 안 내려요)
 * - 내린 뒤 2초 동안 프레임이 실제로 좋아지지 않으면 (저전력 모드처럼 해상도 탓이 아닐 때) 바로 되돌리고 한동안 안 건드려요
 * - 3초 연속 넉넉하면 10%씩 되돌려요. 가장 낮아도 70%까지만
 * - 죽어 있을 때, 되살아난 직후, 설정·상점이 열려 있을 때는 재지 않아요
 */
const DYN_MIN = 0.7;
const gov = {
  t: 0,
  n: 0,
  bad: 0,
  good: 0,
  quiet: 0,
  cooldown: 0,
  /** 느렸던 구간들의 fps 합 (내리기 전 평균을 구하려고) */
  badSum: 0,
  /** 해상도를 내린 뒤 효과 확인 중: 내리기 전 평균 fps, 내린 뒤 fps 합, 남은 확인 초 */
  trial: null as null | { before: number; sum: number; left: number },
  wasAlive: true,
  reset() {
    this.t = this.n = this.bad = this.good = this.badSum = 0;
  },
  sample(dt: number) {
    // 탭 전환·로딩처럼 한 번 크게 멈춘 프레임은 판단에서 빼요
    if (dt > 0.25 || document.hidden) {
      this.reset();
      return;
    }
    this.t += dt;
    this.n++;
    if (this.t < 1) return;
    const fps = this.n / this.t;
    this.t = this.n = 0;
    const st = game.stage;
    if (gfx.showFps) fpsEl.textContent = `${Math.round(fps)} FPS · 해상도 ${Math.round(st.pixelRatio() * 100)}%`;
    if (!gfx.autoRes) return;
    // 죽음·부활 직후는 연출 때문에 잠깐 느려질 수 있어 잠시 쉬어요
    if (game.alive !== this.wasAlive) {
      this.wasAlive = game.alive;
      this.quiet = 3;
    }
    if (!game.joined || !game.alive || settings.open || shop.open || board.isOpen || this.quiet > 0) {
      if (this.quiet > 0) this.quiet--;
      this.bad = this.good = this.badSum = 0;
      return;
    }
    if (this.cooldown > 0) this.cooldown--;
    const target = gfx.fpsCap || 60;
    if (this.trial) {
      this.trial.sum += fps;
      if (--this.trial.left > 0) return;
      // 3초 평균으로 비교해요: 한두 프레임 출렁임에 속지 않게
      const avg = this.trial.sum / 3;
      const helped = avg >= this.trial.before * 1.12 || avg >= target * 0.9;
      if (!helped) {
        st.setDynRes(st.dynRes + 0.1);
        this.cooldown = 40;
      }
      this.trial = null;
      this.bad = this.good = this.badSum = 0;
      return;
    }
    if (fps < target * 0.85) {
      this.good = 0;
      this.badSum += fps;
      if (++this.bad >= 3 && st.dynRes > DYN_MIN + 0.01 && this.cooldown <= 0) {
        this.trial = { before: this.badSum / this.bad, sum: 0, left: 3 };
        st.setDynRes(Math.max(DYN_MIN, st.dynRes - 0.1));
        this.bad = this.badSum = 0;
      }
    } else if (fps >= target * 0.9) {
      this.bad = this.badSum = 0;
      if (++this.good >= 3 && st.dynRes < 1) {
        st.setDynRes(st.dynRes + 0.1);
        this.good = 0;
      }
    } else this.bad = this.good = this.badSum = 0;
  },
};

applyGfx(gfx);

let last = performance.now();
function loop(now: number) {
  requestAnimationFrame(loop);
  // 프레임 제한: 화면 주사율이 더 높아도 정한 횟수까지만 그려요 (발열·배터리 절약)
  if (gfx.fpsCap && now - last < 1000 / gfx.fpsCap - 2) return;
  const dt = (now - last) / 1000;
  last = now;
  game.frame(dt);
  gov.sample(dt);
}
requestAnimationFrame(loop);
