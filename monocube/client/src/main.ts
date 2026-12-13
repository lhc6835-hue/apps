import './style.css';
import { sfx } from './audio';
import { Game } from './game';
import type { Quality } from './render/stage';
import { IS_TOUCH } from './touch';
import { account } from './account';
import { Shop } from './shop';

if (IS_TOUCH) document.body.classList.add('touch');
const canvas = document.getElementById('gl') as HTMLCanvasElement;
const game = new Game(canvas);

// ── 설정 (브라우저에 저장)
const nick = document.getElementById('nick') as HTMLInputElement;
const quality = document.getElementById('quality') as HTMLSelectElement;
const musicVol = document.getElementById('music-vol') as HTMLInputElement;
const sens = document.getElementById('sens') as HTMLInputElement;
const err = document.getElementById('join-err')!;
const btn = document.querySelector('#join button') as HTMLButtonElement;
const shop = new Shop();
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
// 휴대폰은 처음엔 가벼운 설정으로
quality.value = localStorage.getItem('mc.quality') ?? (IS_TOUCH ? 'low' : 'high');
musicVol.value = localStorage.getItem('mc.music') ?? '0.45';
sens.value = localStorage.getItem('mc.sens') ?? '1';
game.stage.setQuality(quality.value as Quality);
game.sens = Number(sens.value);
sfx.setMusicVolume(Number(musicVol.value));

quality.onchange = () => {
  localStorage.setItem('mc.quality', quality.value);
  game.stage.setQuality(quality.value as Quality);
};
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
let last = performance.now();
function loop(now: number) {
  const dt = (now - last) / 1000;
  last = now;
  game.frame(dt);
  requestAnimationFrame(loop);
}
requestAnimationFrame(loop);
