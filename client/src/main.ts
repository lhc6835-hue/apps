import './style.css';
import { sfx } from './audio';
import { Game } from './game';
import type { Quality } from './render/stage';

const canvas = document.getElementById('gl') as HTMLCanvasElement;
const game = new Game(canvas);

// ── 설정 (브라우저에 저장)
const nick = document.getElementById('nick') as HTMLInputElement;
const quality = document.getElementById('quality') as HTMLSelectElement;
const musicVol = document.getElementById('music-vol') as HTMLInputElement;
const sens = document.getElementById('sens') as HTMLInputElement;
const err = document.getElementById('join-err')!;
const btn = document.querySelector('#join button') as HTMLButtonElement;

nick.value = localStorage.getItem('mc.nick') ?? '';
quality.value = localStorage.getItem('mc.quality') ?? 'high';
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
    await game.join(name);
    document.getElementById('title')!.classList.add('hidden');
    if (!game.bot) canvas.requestPointerLock();
  } catch {
    err.textContent = '서버에 연결하지 못했어요. 잠시 뒤 다시 시도해 주세요.';
    btn.disabled = false;
  }
});

// ── 메인 루프
let last = performance.now();
function loop(now: number) {
  const dt = (now - last) / 1000;
  last = now;
  game.frame(dt);
  requestAnimationFrame(loop);
}
requestAnimationFrame(loop);
