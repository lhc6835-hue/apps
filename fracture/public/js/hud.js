// 화면 위 정보와 메뉴. 실제 화면 해상도에 그려서 글자가 선명하다.
import { clamp, lerp, damp, TAU, ease, rgba, len } from './math.js';
import { glow, text, diamond, hexPath, FONT_KO, FONT_EN } from './render.js';
import { BRANCHES, needFor } from './growth.js';
import { Player } from './player.js';
import * as STORY from './story.js';
import { TS } from './world.js';

const C = { ink: '#e8fbff', dim: '#7fa6b0', faint: '#3b5966', teal: '#74f4e2', coral: '#ff8a75', gold: '#ffd98a', bg: '#02060e' };

function wrap(ctx, str, maxW) {
  const out = [];
  let line = '';
  for (const word of str.split(' ')) {
    const t = line ? line + ' ' + word : word;
    if (ctx.measureText(t).width > maxW && line) { out.push(line); line = word; }
    else line = t;
  }
  if (line) out.push(line);
  return out;
}

export class HUD {
  constructor(game) {
    this.g = game;
    this.menuIndex = 0;
    this.hits = [];
    this.growthPulse = 0;
    this.pipAnim = [];
    this.lastEnergy = null;
    this.prompt = null; this.promptA = 0;
    this.confirmNew = 0;
    this.credits = false;
    this.cardSel = 0;
    this.titleT = 0;
  }

  get u() { return clamp(Math.min(this.g.W / 960, this.g.H / 540), 0.72, 1.5); }

  deviceKey() {
    const d = this.g.input.lastDevice;
    return d === 'touch' ? 'touch' : d === 'pad' ? 'pad' : 'kb';
  }
  showTouch() { return this.g.input.touch.enabled && this.g.input.lastDevice === 'touch'; }

  resize() {
    const g = this.g, u = this.u, W = g.W, H = g.H;
    const bu = clamp(Math.min(W / 800, H / 400), 0.8, 1.5);
    this.touch = {
      stickZoneW: W * 0.42,
      stickR: 46 * bu,
      buttons: [
        { name: 'attack', x: W - 78 * bu, y: H - 74 * bu, r: 34 * bu, label: '공격' },
        { name: 'jump', x: W - 168 * bu, y: H - 52 * bu, r: 27 * bu, label: '점프' },
        { name: 'dash', x: W - 128 * bu, y: H - 146 * bu, r: 25 * bu, label: '대시' },
        { name: 'pause', x: W - 34 * u, y: 34 * u, r: 20 * u },
        { name: 'map', x: W - 84 * u, y: 34 * u, r: 18 * u },
        { name: 'growth', x: 42 * u, y: 40 * u, r: 26 * u },
      ],
    };
    g.input.setTouchLayout(this.touch);
  }

  update(dt) {
    this.titleT += dt;
    const g = this.g;
    for (const t of g.texts) t.t += dt;
    g.texts = g.texts.filter((t) => t.t < t.dur);
    for (const t of g.toasts) t.t += dt;
    g.toasts = g.toasts.filter((t) => t.t < t.dur);
    if (g.zoneCard) { g.zoneCard.t += dt; if (g.zoneCard.t > 6) g.zoneCard = null; }
    if (g.bossCard) { g.bossCard.t += dt; if (g.bossCard.t > 4.2) g.bossCard = null; }
    if (g.introCard) g.introCard.t += dt;
    if (g.endCard) g.endCard.t += dt;
    this.growthPulse = Math.max(0, this.growthPulse - dt * 0.5);
    this.promptA = damp(this.promptA, this.prompt ? 1 : 0, 5, dt);
    for (const p of this.pipAnim) p.t += dt;
    this.pipAnim = this.pipAnim.filter((p) => p.t < 0.6);
    this.confirmNew = Math.max(0, this.confirmNew - dt);
  }

  updatePrompts() {
    const g = this.g, p = g.player;
    let key = null;
    for (const pr of g.room.prompts) {
      if (p.x > pr.x * TS && p.x < (pr.x + pr.w) * TS && p.y > pr.y * TS && p.y < (pr.y + pr.h) * TS) key = pr.key;
    }
    if (key === 'crack') {
      const c = g.world.cracks.find((q) => q.room === g.room.id);
      if (!c || c.broken) key = null;
    }
    if (key) this.promptKey = key;
    this.prompt = key;
  }

  // ---------- 메뉴 입력 ----------
  menuItems() {
    const g = this.g;
    if (g.state === 'boot') return [];
    if (g.state === 'title') {
      if (this.credits) return [{ label: '돌아가기', act: () => { this.credits = false; } }];
      const items = [];
      if (g.hasSave()) items.push({ label: '이어하기', act: () => g.continueGame() });
      items.push({ label: this.confirmNew > 0 ? '한 번 더 누르면 기록을 지우고 시작' : '새로 시작', act: () => {
        if (g.hasSave() && this.confirmNew <= 0) { this.confirmNew = 3; return; }
        g.newGame();
      } });
      items.push({ label: `음악  ${g.settings.music ? '켜짐' : '꺼짐'}`, act: () => { g.settings.music = !g.settings.music; g.applySettings(); } });
      items.push({ label: `효과음  ${g.settings.sfx ? '켜짐' : '꺼짐'}`, act: () => { g.settings.sfx = !g.settings.sfx; g.applySettings(); } });
      items.push({ label: '만든 것들', act: () => { this.credits = true; } });
      return items;
    }
    if (g.state === 'pause') {
      return [
        { label: '계속하기', act: () => { g.state = 'play'; } },
        { label: '지도', act: () => { g.state = 'map'; } },
        { label: `음악  ${g.settings.music ? '켜짐' : '꺼짐'}`, act: () => { g.settings.music = !g.settings.music; g.applySettings(); } },
        { label: `효과음  ${g.settings.sfx ? '켜짐' : '꺼짐'}`, act: () => { g.settings.sfx = !g.settings.sfx; g.applySettings(); } },
        { label: `화면 흔들림  ${g.settings.shake ? '켜짐' : '약하게'}`, act: () => { g.settings.shake = !g.settings.shake; g.applySettings(); } },
        { label: '타이틀로', act: () => { g.writeSave(); g.toTitle(); } },
      ];
    }
    if (g.state === 'end') return [{ label: '타이틀로', act: () => g.toTitle() }];
    return [];
  }

  menuInput() {
    const g = this.g, inp = g.input;
    // 마우스 위치로 고르기
    if (inp.lastDevice === 'mouse' && this.hits.length) {
      for (const h of this.hits) {
        if (inp.mouse.x > h.x && inp.mouse.x < h.x + h.w && inp.mouse.y > h.y && inp.mouse.y < h.y + h.h) {
          if (h.index != null && h.index !== this.menuIndex) { this.menuIndex = h.index; g.audio.play('ui_move'); }
        }
      }
    }
    const taps = [...(inp.tapsThisFrame || [])];
    if (inp.pressed.click) taps.push({ x: inp.mouse.x, y: inp.mouse.y });
    inp.tapsThisFrame = [];

    if (g.state === 'growth') return this.growthInput(taps);
    if (g.state === 'map') {
      if (inp.pressed.back || inp.pressed.map || inp.pressed.confirm || inp.pressed.pause || taps.length) { g.state = 'play'; g.audio.play('ui_click'); }
      return;
    }
    if (g.state === 'end' && (!g.endCard || g.endCard.t < 3)) return;
    const items = this.menuItems();
    if (g.state === 'boot') return;
    if (inp.pressed.up) { this.menuIndex = (this.menuIndex + items.length - 1) % items.length; g.audio.play('ui_move'); }
    if (inp.pressed.down) { this.menuIndex = (this.menuIndex + 1) % items.length; g.audio.play('ui_move'); }
    this.menuIndex = clamp(this.menuIndex, 0, items.length - 1);
    let act = null;
    if (inp.pressed.confirm) act = items[this.menuIndex];
    for (const t of taps) {
      for (const h of this.hits) if (t.x > h.x && t.x < h.x + h.w && t.y > h.y && t.y < h.y + h.h && h.index != null) { this.menuIndex = h.index; act = items[h.index]; }
    }
    if (g.state === 'pause' && (inp.pressed.pause || inp.pressed.back) && !act) { g.state = 'play'; g.audio.play('ui_click'); return; }
    if (act) { g.audio.play('ui_click'); act.act(); }
  }

  growthInput(taps) {
    const g = this.g, inp = g.input;
    if (inp.pressed.left) { this.cardSel = (this.cardSel + 2) % 3; g.audio.play('ui_move'); }
    if (inp.pressed.right) { this.cardSel = (this.cardSel + 1) % 3; g.audio.play('ui_move'); }
    if (inp.lastDevice === 'mouse') {
      for (const h of this.hits) if (h.card != null && inp.mouse.x > h.x && inp.mouse.x < h.x + h.w && inp.mouse.y > h.y && inp.mouse.y < h.y + h.h && this.cardSel !== h.card) { this.cardSel = h.card; g.audio.play('ui_move'); }
    }
    let choose = inp.pressed.confirm;
    let tappedCard = false;
    for (const t of taps) {
      for (const h of this.hits) {
        if (h.card != null && t.x > h.x && t.x < h.x + h.w && t.y > h.y && t.y < h.y + h.h) {
          tappedCard = true;
          if (this.cardSel === h.card || inp.lastDevice === 'mouse') choose = true;
          else { this.cardSel = h.card; g.audio.play('ui_move'); }
        }
      }
    }
    if (choose) {
      const b = BRANCHES[this.cardSel];
      if (g.applyGrowth(b.id)) { g.state = 'play'; return; }
      g.audio.play('deflect', { vol: 0.4, rate: 1.5 });
      this.denyT = 0.4;
      return;
    }
    if (inp.pressed.back || inp.pressed.growth || inp.pressed.pause || (taps.length && !tappedCard)) { g.state = 'play'; g.audio.play('ui_click'); }
  }

  handleTap() {}

  // ---------- 그리기: 게임 중 ----------
  draw(ctx) {
    const g = this.g;
    this.hits = [];
    if (g.introCard) { this.drawIntro(ctx); return; }
    const showHud = !g.cinematic || g.state !== 'play';
    if (showHud && g.player) this.drawStatus(ctx);
    if (g.boss && g.boss.phase >= 1 && g.boss.alive) this.drawBossBar(ctx);
    this.drawTexts(ctx);
    this.drawToasts(ctx);
    if (g.zoneCard) this.drawZoneCard(ctx);
    if (g.bossCard) this.drawBossCard(ctx);
    if (showHud && g.state === 'play') this.drawPrompt(ctx);
    if (this.showTouch() && g.state === 'play' && !g.cinematic) this.drawTouch(ctx);
    if (g.state === 'pause') this.drawPause(ctx);
    if (g.state === 'growth') this.drawGrowth(ctx);
    if (g.state === 'map') this.drawMap(ctx);
  }

  drawStatus(ctx) {
    const g = this.g, u = this.u, p = g.player, st = g.stats;
    const ex = 42 * u, ey = 40 * u;
    // 성장 게이지: 육각형 둘레가 차오른다
    const need = needFor(st.total);
    const k = clamp(g.save.gauge / need, 0, 1);
    const ready = g.growthReady;
    const pulse = ready ? 0.5 + 0.5 * Math.sin(g.realTime * 4) : 0;
    if (ready) glow(ctx, ex, ey, 46 * u, '#46e0d0', 0.25 + pulse * 0.25);
    ctx.lineWidth = 2 * u;
    ctx.strokeStyle = rgba(C.faint, 0.9);
    hexPath(ctx, ex, ey, 20 * u, -Math.PI / 2);
    ctx.stroke();
    // 채움 (둘레를 따라)
    ctx.strokeStyle = ready ? '#bff7f0' : C.teal;
    ctx.lineWidth = 2.4 * u;
    ctx.beginPath();
    const per = 6 * k;
    for (let i = 0; i <= Math.ceil(per); i++) {
      const t = Math.min(i, per);
      const seg = Math.floor(t), f = t - seg;
      const a0 = -Math.PI / 2 + (seg / 6) * TAU, a1 = -Math.PI / 2 + ((seg + 1) / 6) * TAU;
      const x = lerp(ex + Math.cos(a0) * 20 * u, ex + Math.cos(a1) * 20 * u, f);
      const y = lerp(ey + Math.sin(a0) * 20 * u, ey + Math.sin(a1) * 20 * u, f);
      if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
    }
    ctx.stroke();
    // 가운데 작은 다면체
    const fake = { stats: { form: st.form }, pitch: 0.35, roll: 0.15, sqx: 1, sqy: 1, energy: 5 };
    Player.prototype.drawPoly.call(fake, ctx, ex, ey, g.realTime * 0.8, 1.45 * u, null, false);
    glow(ctx, ex, ey, 14 * u, '#46e0d0', 0.25 + k * 0.3);
    if (ready) text(ctx, this.deviceKey() === 'touch' ? '' : (this.deviceKey() === 'pad' ? 'Y' : 'E'), ex, ey + 32 * u, { size: 10 * u, en: true, weight: 500, align: 'center', color: '#bff7f0' });

    // 에너지 마름모
    if (this.lastEnergy != null && p.energy < this.lastEnergy) {
      for (let i = p.energy; i < this.lastEnergy; i++) this.pipAnim.push({ i, t: 0 });
    }
    this.lastEnergy = p.energy;
    const px0 = 78 * u, py = 34 * u;
    for (let i = 0; i < st.maxEnergy; i++) {
      const x = px0 + i * 17 * u;
      const full = i < p.energy;
      diamond(ctx, x, py, 6.5 * u);
      if (full) {
        ctx.fillStyle = p.energy <= 1 ? '#ffb4a6' : '#d6fff9';
        ctx.fill();
        glow(ctx, x, py, 12 * u, p.energy <= 1 ? '#ff8a75' : '#46e0d0', 0.3);
      } else {
        ctx.strokeStyle = rgba(C.dim, 0.6); ctx.lineWidth = 1 * u; ctx.stroke();
      }
    }
    for (const a of this.pipAnim) {
      const x = px0 + a.i * 17 * u, k2 = a.t / 0.6;
      for (let s = 0; s < 4; s++) {
        const ang = s * (TAU / 4) + 0.6;
        const d = ease.outCubic(k2) * 14 * u;
        ctx.fillStyle = `rgba(255,180,166,${1 - k2})`;
        ctx.save(); ctx.translate(x + Math.cos(ang) * d, py + Math.sin(ang) * d + k2 * k2 * 10 * u); ctx.rotate(k2 * 4 + s);
        ctx.beginPath(); ctx.moveTo(0, -3 * u); ctx.lineTo(3 * u, 2 * u); ctx.lineTo(-3 * u, 2 * u); ctx.closePath(); ctx.fill();
        ctx.restore();
      }
    }
    // 파편 수
    text(ctx, ready ? '형태 변화 가능' : `${g.save.gauge} / ${need}`, px0 - 6 * u, py + 20 * u, { size: 11 * u, en: !ready, weight: ready ? 600 : 300, color: ready ? '#bff7f0' : C.dim, spacing: 1 });
    // 성장 단계 표시 (작은 점 3줄)
    const lv = g.levels;
    BRANCHES.forEach((b, bi) => {
      for (let i = 0; i < lv[b.id]; i++) {
        ctx.fillStyle = b.color;
        ctx.fillRect(px0 + 52 * u + i * 5 * u, py + 15 * u + bi * 4 * u, 3 * u, 2 * u);
      }
    });
    if (!this.showTouch()) {
      text(ctx, 'ESC 메뉴   M 지도', g.W - 20 * u, 26 * u, { size: 10 * u, align: 'right', color: rgba(C.dim, 0.55) });
    }
  }

  drawBossBar(ctx) {
    const g = this.g, u = this.u, b = g.boss, W = g.W, H = g.H;
    const w = Math.min(W * 0.5, 420 * u), x = (W - w) / 2, y = H - (this.showTouch() ? 34 : 46) * u;
    const I = b.integrity();
    text(ctx, 'THE COLLAPSED', W / 2, y - 16 * u, { size: 12 * u, en: true, weight: 500, align: 'center', color: '#ffd2c4', spacing: 5 * u });
    if (b.phase <= 1) {
      const gap = 6 * u, sw = (w - gap * 5) / 6;
      for (let i = 0; i < 6; i++) {
        const sx = x + i * (sw + gap);
        ctx.fillStyle = i < I.filled ? '#e8eef3' : 'rgba(255,138,117,0.18)';
        ctx.beginPath(); ctx.moveTo(sx + 3 * u, y); ctx.lineTo(sx + sw, y); ctx.lineTo(sx + sw - 3 * u, y + 5 * u); ctx.lineTo(sx, y + 5 * u); ctx.closePath(); ctx.fill();
      }
    } else {
      ctx.fillStyle = 'rgba(255,138,117,0.18)';
      ctx.fillRect(x, y, w, 4 * u);
      ctx.fillStyle = '#ff8a75';
      ctx.fillRect(x, y, w * clamp(I.core, 0, 1), 4 * u);
      glow(ctx, x + w * I.core, y + 2 * u, 16 * u, '#ff8a75', 0.5);
    }
  }

  drawPrompt(ctx) {
    if (this.promptA < 0.02 || !this.promptKey) return;
    const g = this.g, u = this.u;
    let key = this.promptKey;
    if (key === 'attack' && this.deviceKey() === 'kb' && g.input.lastDevice === 'mouse') key = 'attackMouse';
    const P = STORY.PROMPTS[key];
    const msg = P[this.deviceKey()] || P.kb;
    const y = this.showTouch() ? 92 * u : g.H * 0.8;
    ctx.globalAlpha = this.promptA;
    ctx.font = `400 ${14 * u}px ${FONT_KO}`;
    const w = ctx.measureText(msg).width + 40 * u;
    ctx.fillStyle = 'rgba(2,8,16,0.55)';
    ctx.beginPath();
    const x0 = g.W / 2 - w / 2, h = 30 * u;
    ctx.moveTo(x0 + 10 * u, y - h / 2); ctx.lineTo(x0 + w - 10 * u, y - h / 2); ctx.lineTo(x0 + w, y); ctx.lineTo(x0 + w - 10 * u, y + h / 2);
    ctx.lineTo(x0 + 10 * u, y + h / 2); ctx.lineTo(x0, y); ctx.closePath(); ctx.fill();
    ctx.strokeStyle = rgba(C.teal, 0.35); ctx.lineWidth = 1; ctx.stroke();
    text(ctx, msg, g.W / 2, y + 0.5, { size: 14 * u, align: 'center', color: C.ink });
    ctx.globalAlpha = 1;
  }

  drawTexts(ctx) {
    const g = this.g, u = this.u, W = g.W, H = g.H;
    let yBase = H * 0.3;
    for (const T of g.texts) {
      const fadeOut = clamp((T.dur - T.t) / 0.8, 0, 1);
      if (T.style === 'memory') {
        const a0 = clamp(T.t / 0.8, 0, 1) * fadeOut;
        ctx.globalAlpha = a0;
        const w = Math.min(W * 0.7, 560 * u);
        const grd = ctx.createLinearGradient(W / 2 - w / 2, 0, W / 2 + w / 2, 0);
        grd.addColorStop(0, 'rgba(2,8,16,0)'); grd.addColorStop(0.2, 'rgba(2,8,16,0.6)'); grd.addColorStop(0.8, 'rgba(2,8,16,0.6)'); grd.addColorStop(1, 'rgba(2,8,16,0)');
        ctx.fillStyle = grd;
        ctx.fillRect(W / 2 - w / 2, yBase - 40 * u, w, (T.lines.length * 26 + 70) * u);
        text(ctx, T.title, W / 2, yBase - 16 * u, { size: 12 * u, align: 'center', color: C.gold, spacing: 3 * u, weight: 600 });
        ctx.strokeStyle = rgba(C.gold, 0.4); ctx.lineWidth = 1;
        ctx.beginPath(); ctx.moveTo(W / 2 - 60 * u, yBase); ctx.lineTo(W / 2 + 60 * u, yBase); ctx.stroke();
        T.lines.forEach((l, i) => {
          const a = clamp((T.t - 0.6 - i * 0.9) / 0.8, 0, 1) * fadeOut;
          ctx.globalAlpha = a;
          text(ctx, l, W / 2, yBase + (24 + i * 26) * u + (1 - a) * 6 * u, { size: 16 * u, align: 'center', color: '#fff6e2' });
        });
        ctx.globalAlpha = 1;
        yBase += (T.lines.length * 26 + 90) * u;
      } else {
        T.lines.forEach((l, i) => {
          const a = clamp((T.t - i * 1.1) / 0.9, 0, 1) * fadeOut;
          if (a <= 0) return;
          ctx.globalAlpha = a;
          text(ctx, l, W / 2, yBase + i * 30 * u - (1 - a) * 6 * u, { size: 18 * u, align: 'center', color: C.ink, shadow: 'rgba(0,0,0,0.6)', shadowBlur: 10 });
        });
        ctx.globalAlpha = 1;
        yBase += (T.lines.length * 30 + 30) * u;
      }
    }
  }

  drawToasts(ctx) {
    const g = this.g, u = this.u;
    g.toasts.forEach((T, i) => {
      const a = clamp(T.t / 0.3, 0, 1) * clamp((T.dur - T.t) / 0.5, 0, 1);
      ctx.globalAlpha = a;
      // 상태 표시 아래, 왼쪽에 쌓는다 (보스와 겹치지 않게)
      const y = 122 * u + i * 30 * u, x0 = 28 * u + (1 - clamp(T.t / 0.3, 0, 1)) * -12 * u;
      ctx.font = `400 ${13 * u}px ${FONT_KO}`;
      const w = ctx.measureText(T.msg).width + 30 * u;
      const grd = ctx.createLinearGradient(x0, 0, x0 + w, 0);
      grd.addColorStop(0, 'rgba(2,8,16,0.68)'); grd.addColorStop(1, 'rgba(2,8,16,0)');
      ctx.fillStyle = grd;
      ctx.fillRect(x0, y - 12 * u, w, 24 * u);
      ctx.fillStyle = C.teal;
      ctx.fillRect(x0, y - 12 * u, 2 * u, 24 * u);
      text(ctx, T.msg, x0 + 12 * u, y, { size: 13 * u, align: 'left', color: C.ink });
      ctx.globalAlpha = 1;
    });
  }

  drawZoneCard(ctx) {
    const g = this.g, u = this.u, t = g.zoneCard.t, W = g.W, H = g.H;
    const a = clamp(t / 1.2, 0, 1) * clamp((6 - t) / 1.5, 0, 1);
    const y = H * 0.36;
    ctx.globalAlpha = a;
    const lw = 140 * u * ease.outCubic(clamp(t / 1.6, 0, 1));
    ctx.strokeStyle = rgba(C.teal, 0.7); ctx.lineWidth = 1;
    ctx.beginPath(); ctx.moveTo(W / 2 - lw, y - 30 * u); ctx.lineTo(W / 2 + lw, y - 30 * u); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(W / 2 - lw, y + 34 * u); ctx.lineTo(W / 2 + lw, y + 34 * u); ctx.stroke();
    text(ctx, STORY.ZONE_TITLE.en, W / 2, y, { size: 30 * u, en: true, weight: 300, align: 'center', spacing: 10 * u, color: '#e6fffb', shadow: 'rgba(70,224,208,0.6)', shadowBlur: 18 });
    text(ctx, STORY.ZONE_TITLE.ko, W / 2, y + 22 * u, { size: 13 * u, align: 'center', spacing: 6 * u, color: C.dim });
    ctx.globalAlpha = 1;
  }

  drawBossCard(ctx) {
    const g = this.g, u = this.u, t = g.bossCard.t, W = g.W, H = g.H;
    const a = clamp(t / 0.5, 0, 1) * clamp((4.2 - t) / 1, 0, 1);
    const y = H * 0.72;
    ctx.globalAlpha = a;
    const lw = 180 * u * ease.outExpo(clamp(t / 0.8, 0, 1));
    ctx.strokeStyle = rgba(C.coral, 0.8); ctx.lineWidth = 1.2;
    ctx.beginPath(); ctx.moveTo(W / 2 - lw, y + 18 * u); ctx.lineTo(W / 2 + lw, y + 18 * u); ctx.stroke();
    text(ctx, STORY.BOSS_INTRO.name, W / 2, y - 8 * u, { size: 34 * u, en: true, weight: 300, align: 'center', spacing: 9 * u, color: '#fff1ec', shadow: 'rgba(255,138,117,0.7)', shadowBlur: 20 });
    text(ctx, STORY.BOSS_INTRO.ko, W / 2, y + 34 * u, { size: 13 * u, align: 'center', spacing: 5 * u, color: '#ffb4a6' });
    ctx.globalAlpha = a * clamp((t - 1) / 0.8, 0, 1);
    text(ctx, STORY.BOSS_INTRO.line, W / 2, y + 60 * u, { size: 14 * u, align: 'center', color: C.dim });
    ctx.globalAlpha = 1;
  }

  drawIntro(ctx) {
    const g = this.g, u = this.u, W = g.W, H = g.H, I = g.introCard;
    ctx.fillStyle = C.bg; ctx.fillRect(0, 0, W, H);
    const per = 2.6;
    const i = Math.floor(I.t / per);
    const lt = I.t - i * per;
    if (i < STORY.INTRO.length) {
      const a = clamp(lt / 0.7, 0, 1) * clamp((per - lt) / 0.6, 0, 1);
      ctx.globalAlpha = a;
      const last = i === STORY.INTRO.length - 1;
      text(ctx, STORY.INTRO[i], W / 2, H / 2, { size: 19 * u, align: 'center', color: last ? '#ffd2c4' : C.ink });
      if (last) {
        // 문장을 가로지르는 금
        const k = clamp((lt - 0.8) / 0.3, 0, 1);
        ctx.strokeStyle = `rgba(255,138,117,${k})`;
        ctx.lineWidth = 1.4;
        ctx.beginPath();
        ctx.moveTo(W / 2 - 160 * u, H / 2 + 14 * u);
        ctx.lineTo(W / 2 - 40 * u, H / 2 - 2 * u); ctx.lineTo(W / 2 + 10 * u, H / 2 + 6 * u); ctx.lineTo(W / 2 + 160 * u * k, H / 2 - 16 * u);
        ctx.stroke();
      }
      ctx.globalAlpha = 1;
    }
    // 아주 작은 기하 문양
    ctx.strokeStyle = 'rgba(116,244,226,0.12)';
    ctx.lineWidth = 1;
    ctx.beginPath(); ctx.arc(W / 2, H / 2, Math.min(W, H) * 0.32, 0, TAU); ctx.stroke();
  }

  drawTouch(ctx) {
    const g = this.g, inp = g.input, T = this.touch;
    for (const b of T.buttons) {
      const held = b.name in inp.touch.buttons;
      if (b.name === 'pause') {
        ctx.fillStyle = 'rgba(2,8,16,0.4)';
        ctx.beginPath(); ctx.arc(b.x, b.y, b.r, 0, TAU); ctx.fill();
        ctx.fillStyle = rgba(C.ink, 0.8);
        ctx.fillRect(b.x - b.r * 0.3, b.y - b.r * 0.35, b.r * 0.2, b.r * 0.7);
        ctx.fillRect(b.x + b.r * 0.1, b.y - b.r * 0.35, b.r * 0.2, b.r * 0.7);
        continue;
      }
      if (b.name === 'map') {
        ctx.fillStyle = 'rgba(2,8,16,0.4)';
        ctx.beginPath(); ctx.arc(b.x, b.y, b.r, 0, TAU); ctx.fill();
        ctx.strokeStyle = rgba(C.ink, 0.8); ctx.lineWidth = 1.2;
        ctx.strokeRect(b.x - b.r * 0.45, b.y - b.r * 0.35, b.r * 0.4, b.r * 0.7);
        ctx.strokeRect(b.x + 0.05 * b.r, b.y - b.r * 0.2, b.r * 0.4, b.r * 0.5);
        continue;
      }
      if (b.name === 'growth') continue; // 왼쪽 위 코어 상징이 곧 버튼
      ctx.fillStyle = held ? 'rgba(116,244,226,0.28)' : 'rgba(2,8,16,0.35)';
      hexPath(ctx, b.x, b.y, b.r, Math.PI / 6);
      ctx.fill();
      ctx.strokeStyle = held ? '#bff7f0' : rgba(C.teal, 0.45);
      ctx.lineWidth = 1.5;
      ctx.stroke();
      // 아이콘
      ctx.strokeStyle = rgba(C.ink, held ? 1 : 0.8); ctx.fillStyle = rgba(C.ink, held ? 1 : 0.8);
      ctx.lineWidth = 2;
      const r = b.r * 0.42;
      ctx.beginPath();
      if (b.name === 'attack') { ctx.arc(b.x - r * 0.5, b.y + r * 0.2, r * 1.1, -1.3, 0.5); ctx.stroke(); }
      if (b.name === 'jump') { ctx.moveTo(b.x - r, b.y + r * 0.4); ctx.lineTo(b.x, b.y - r * 0.6); ctx.lineTo(b.x + r, b.y + r * 0.4); ctx.stroke(); }
      if (b.name === 'dash') { ctx.moveTo(b.x - r, b.y - r * 0.6); ctx.lineTo(b.x + r * 0.2, b.y); ctx.lineTo(b.x - r, b.y + r * 0.6); ctx.moveTo(b.x - r * 0.2, b.y - r * 0.6); ctx.lineTo(b.x + r, b.y); ctx.lineTo(b.x - r * 0.2, b.y + r * 0.6); ctx.stroke(); }
    }
    // 스틱
    const s = inp.touch.stick;
    if (s) {
      ctx.strokeStyle = rgba(C.teal, 0.35); ctx.lineWidth = 1.5;
      ctx.beginPath(); ctx.arc(s.ox, s.oy, T.stickR, 0, TAU); ctx.stroke();
      const dx = s.x - s.ox, dy = s.y - s.oy, d = len(dx, dy), m = Math.min(d, T.stickR);
      const kx = s.ox + (d ? dx / d : 0) * m, ky = s.oy + (d ? dy / d : 0) * m;
      ctx.fillStyle = 'rgba(191,247,240,0.35)';
      ctx.beginPath(); ctx.arc(kx, ky, T.stickR * 0.42, 0, TAU); ctx.fill();
    } else {
      const x = 96 * this.u, y = g.H - 96 * this.u;
      ctx.strokeStyle = rgba(C.teal, 0.14); ctx.lineWidth = 1.5;
      ctx.beginPath(); ctx.arc(x, y, T.stickR, 0, TAU); ctx.stroke();
    }
  }

  // ---------- 메뉴 화면 ----------
  drawMenuList(ctx, items, cx, y0, opt = {}) {
    const u = this.u;
    const gap = (opt.gap ?? 40) * u;
    items.forEach((it, i) => {
      const y = y0 + i * gap;
      const sel = i === this.menuIndex;
      ctx.font = `${sel ? 600 : 400} ${16 * u}px ${FONT_KO}`;
      const w = Math.max(200 * u, ctx.measureText(it.label).width + 60 * u);
      this.hits.push({ x: cx - w / 2, y: y - gap / 2, w, h: gap, index: i });
      if (sel) {
        const k = 0.5 + 0.5 * Math.sin(this.titleT * 4);
        ctx.fillStyle = 'rgba(116,244,226,0.08)';
        ctx.fillRect(cx - w / 2, y - 15 * u, w, 30 * u);
        ctx.fillStyle = C.teal;
        diamond(ctx, cx - w / 2 + 14 * u, y, 4 * u); ctx.fill();
        diamond(ctx, cx + w / 2 - 14 * u, y, 4 * u); ctx.fill();
        glow(ctx, cx, y, 60 * u, '#46e0d0', 0.08 + k * 0.05);
      }
      text(ctx, it.label, cx, y, { size: 16 * u, align: 'center', weight: sel ? 600 : 400, color: sel ? '#ffffff' : C.dim });
    });
  }

  drawPause(ctx) {
    const g = this.g, u = this.u, W = g.W, H = g.H;
    ctx.fillStyle = 'rgba(2,6,14,0.72)'; ctx.fillRect(0, 0, W, H);
    text(ctx, 'PAUSE', W / 2, H * 0.2, { size: 22 * u, en: true, weight: 300, align: 'center', spacing: 10 * u, color: C.ink });
    const t = Math.floor(g.save.time);
    text(ctx, `${g.zone.nameKo} · ${g.room.name} · ${Math.floor(t / 60)}분 ${t % 60}초`, W / 2, H * 0.2 + 30 * u, { size: 12 * u, align: 'center', color: C.dim });
    this.drawMenuList(ctx, this.menuItems(), W / 2, H * 0.36, { gap: 42 });
    const hint = this.deviceKey() === 'touch' ? '' : this.deviceKey() === 'pad' ? 'A 결정 · B 돌아가기' : '↑ ↓ 고르기 · Enter 결정 · Esc 돌아가기';
    text(ctx, hint, W / 2, H - 30 * u, { size: 11 * u, align: 'center', color: rgba(C.dim, 0.7) });
  }

  drawGrowth(ctx) {
    const g = this.g, u = this.u, W = g.W, H = g.H;
    ctx.fillStyle = 'rgba(2,6,14,0.82)'; ctx.fillRect(0, 0, W, H);
    const need = needFor(g.stats.total);
    const enough = g.save.gauge >= need && g.stats.total < 15;
    text(ctx, '형태 변화', W / 2, H * 0.12, { size: 22 * u, align: 'center', weight: 600, color: C.ink, spacing: 4 * u });
    text(ctx, 'RESHAPE', W / 2, H * 0.12 + 24 * u, { size: 11 * u, en: true, weight: 300, align: 'center', spacing: 8 * u, color: C.dim });
    text(ctx, enough ? `파편 ${g.save.gauge} / ${need} · 하나를 골라 CORE의 형태를 바꾼다` : `파편이 더 필요하다 · ${g.save.gauge} / ${need}`,
      W / 2, H * 0.12 + 48 * u, { size: 13 * u, align: 'center', color: enough ? '#bff7f0' : C.coral });

    const cw = Math.min(250 * u, (W - 60 * u) / 3 - 14 * u), ch = Math.min(280 * u, H * 0.56);
    const gap = 16 * u;
    const x0 = W / 2 - (cw * 3 + gap * 2) / 2, y0 = H * 0.12 + 72 * u;
    BRANCHES.forEach((b, i) => {
      const sel = i === this.cardSel;
      const lv = g.levels[b.id];
      const x = x0 + i * (cw + gap), y = y0 - (sel ? 6 * u : 0);
      this.hits.push({ x, y, w: cw, h: ch, card: i });
      const cut = 14 * u;
      ctx.beginPath();
      ctx.moveTo(x + cut, y); ctx.lineTo(x + cw, y); ctx.lineTo(x + cw, y + ch - cut); ctx.lineTo(x + cw - cut, y + ch); ctx.lineTo(x, y + ch); ctx.lineTo(x, y + cut); ctx.closePath();
      ctx.fillStyle = sel ? 'rgba(14,32,44,0.95)' : 'rgba(8,18,28,0.9)';
      ctx.fill();
      ctx.strokeStyle = sel ? b.color : rgba(C.faint, 0.9);
      ctx.lineWidth = sel ? 1.6 : 1;
      ctx.stroke();
      if (sel) glow(ctx, x + cw / 2, y + 60 * u, 90 * u, b.color, 0.12);
      // 상징 도형
      const ix = x + cw / 2, iy = y + 56 * u, r = 22 * u;
      ctx.strokeStyle = b.color; ctx.lineWidth = 1.6; ctx.fillStyle = rgba(b.color, 0.15);
      ctx.beginPath();
      if (b.id === 'attack') { ctx.moveTo(ix, iy - r); ctx.lineTo(ix + r * 0.9, iy + r * 0.7); ctx.lineTo(ix - r * 0.9, iy + r * 0.7); ctx.closePath(); ctx.fill(); ctx.stroke(); ctx.beginPath(); ctx.moveTo(ix, iy - r * 0.3); ctx.lineTo(ix + r * 0.3, iy + r * 0.3); ctx.lineTo(ix - r * 0.3, iy + r * 0.3); ctx.closePath(); ctx.stroke(); }
      if (b.id === 'mobility') { for (let k = 0; k < 3; k++) { const ox = ix - r * 0.8 + k * r * 0.6; ctx.moveTo(ox, iy - r * 0.7); ctx.lineTo(ox + r * 0.6, iy); ctx.lineTo(ox, iy + r * 0.7); } ctx.stroke(); }
      if (b.id === 'core') { hexPath(ctx, ix, iy, r, -Math.PI / 2); ctx.fill(); ctx.stroke(); ctx.beginPath(); ctx.arc(ix, iy, r * 0.45, 0, TAU); ctx.stroke(); }
      text(ctx, b.name, ix, y + 104 * u, { size: 19 * u, align: 'center', weight: 600, color: C.ink });
      text(ctx, b.en, ix, y + 126 * u, { size: 10 * u, en: true, weight: 500, align: 'center', spacing: 5 * u, color: b.color });
      // 단계 표시
      for (let k = 0; k < 5; k++) {
        diamond(ctx, ix - 28 * u + k * 14 * u, y + 148 * u, 4.5 * u);
        if (k < lv) { ctx.fillStyle = b.color; ctx.fill(); } else { ctx.strokeStyle = rgba(C.dim, 0.6); ctx.lineWidth = 1; ctx.stroke(); }
      }
      ctx.font = `400 ${13 * u}px ${FONT_KO}`;
      const desc = lv >= 5 ? '형태가 완성되었다' : b.levels[lv];
      const lines = wrap(ctx, desc, cw - 32 * u);
      text(ctx, lv >= 5 ? '' : `${lv + 1}단계`, ix, y + 174 * u, { size: 11 * u, align: 'center', color: C.dim });
      lines.forEach((l, k) => text(ctx, l, ix, y + 196 * u + k * 20 * u, { size: 13 * u, align: 'center', color: sel ? '#ffffff' : '#b9cfd6' }));
    });
    const dk = this.deviceKey();
    const hint = dk === 'touch' ? '카드를 두 번 눌러 결정 · 바깥을 눌러 닫기' : dk === 'pad' ? '← → 고르기 · A 결정 · B 닫기' : '← → 또는 마우스로 고르기 · Enter/클릭 결정 · Esc 닫기';
    text(ctx, hint, W / 2, H - 26 * u, { size: 11 * u, align: 'center', color: rgba(C.dim, 0.8) });
  }

  drawMap(ctx) {
    const g = this.g, u = this.u, W = g.W, H = g.H, world = g.world;
    ctx.fillStyle = 'rgba(2,6,14,0.86)'; ctx.fillRect(0, 0, W, H);
    text(ctx, 'THE REMNANTS', W / 2, 40 * u, { size: 18 * u, en: true, weight: 300, align: 'center', spacing: 8 * u, color: C.ink });
    const mem = g.save.memories.length, sec = g.save.secrets.length;
    text(ctx, `기억 조각 ${mem} / 3   ·   숨겨진 공간 ${sec} / 2`, W / 2, 64 * u, { size: 12 * u, align: 'center', color: C.dim });
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    for (const r of world.rooms) { minX = Math.min(minX, r.gx); minY = Math.min(minY, r.gy); maxX = Math.max(maxX, r.gx + r.w); maxY = Math.max(maxY, r.gy + r.h); }
    const s = Math.min((W * 0.86) / (maxX - minX), (H * 0.62) / (maxY - minY));
    const ox = W / 2 - ((maxX - minX) * s) / 2, oy = H * 0.2;
    for (const r of world.rooms) {
      if (!g.save.visited.includes(r.id)) continue;
      const x = ox + (r.gx - minX) * s, y = oy + (r.gy - minY) * s, w = r.w * s, h = r.h * s;
      const cur = r === g.room;
      ctx.fillStyle = cur ? 'rgba(116,244,226,0.18)' : 'rgba(116,244,226,0.06)';
      ctx.fillRect(x + 1, y + 1, w - 2, h - 2);
      ctx.strokeStyle = cur ? C.teal : rgba(C.teal, 0.45); ctx.lineWidth = 1;
      ctx.strokeRect(x + 1.5, y + 1.5, w - 3, h - 3);
      for (const e of r.ents) {
        const ex = ox + (r.gx + e.x - minX) * s, ey = oy + (r.gy + e.y - minY) * s;
        if (e.type === 'checkpoint') { ctx.fillStyle = '#bff7f0'; diamond(ctx, ex, ey, 4 * u); ctx.fill(); }
        if (e.type === 'boss') { ctx.strokeStyle = C.coral; ctx.lineWidth = 1.5; hexPath(ctx, ex, ey, 6 * u); ctx.stroke(); }
        if (e.type === 'shrine') { ctx.fillStyle = '#c3a4ff'; ctx.fillRect(ex - 2 * u, ey - 5 * u, 4 * u, 10 * u); }
      }
    }
    const p = g.player;
    const px = ox + (p.x / TS - minX) * s, py = oy + (p.y / TS - minY) * s;
    glow(ctx, px, py, 18 * u, '#46e0d0', 0.6 + 0.3 * Math.sin(g.realTime * 5));
    ctx.fillStyle = '#ffffff'; diamond(ctx, px, py, 4 * u); ctx.fill();
    text(ctx, '아무 키나 눌러 닫기', W / 2, H - 26 * u, { size: 11 * u, align: 'center', color: rgba(C.dim, 0.7) });
  }

  // ---------- 타이틀 ----------
  drawTitle(ctx) {
    const g = this.g, u = this.u, W = g.W, H = g.H;
    this.hits = [];
    const t = this.titleT;
    if (g.titleBg) {
      ctx.save();
      const s = g.scale;
      ctx.scale(s, s);
      g.titleBg.draw(ctx, { x: t * 14, y: -40 }, g.cam.w, g.cam.h, t);
      ctx.restore();
    } else {
      ctx.fillStyle = '#050d1c'; ctx.fillRect(0, 0, W, H);
    }
    ctx.fillStyle = 'rgba(2,6,14,0.35)'; ctx.fillRect(0, 0, W, H);
    // 가운데 CORE (낮은 화면에서는 전체를 위로 당긴다)
    const short = H / u < 600;
    const cy = H * (short ? 0.19 : 0.26);
    glow(ctx, W / 2, cy, 120 * u, '#46e0d0', 0.25 + 0.05 * Math.sin(t * 2));
    const fake = { stats: { form: 'octa' }, pitch: 0.35 + Math.sin(t * 0.7) * 0.15, roll: Math.sin(t * 0.5) * 0.2, sqx: 1, sqy: 1, energy: 5 };
    Player.prototype.drawPoly.call(fake, ctx, W / 2, cy + Math.sin(t * 1.4) * 4 * u, t * 0.6, 4.2 * u, null, false);
    glow(ctx, W / 2, cy, 26 * u, '#e6fffb', 0.45);
    for (let i = 0; i < 3; i++) {
      const a = t * 1.6 + (i / 3) * TAU;
      const x = W / 2 + Math.cos(a) * 58 * u, y = cy + Math.sin(a) * 18 * u;
      ctx.fillStyle = Math.sin(a) > 0 ? '#e6fffb' : '#5fb9b2';
      diamond(ctx, x, y, 4 * u); ctx.fill();
    }
    // 제목: 금이 간 글자
    const ty = H * (short ? 0.39 : 0.47), size = Math.min(W * 0.1, 92 * u, H * 0.16);
    const titleOpt = { size, en: true, weight: 300, align: 'center', spacing: size * 0.32, color: '#f2fffd' };
    ctx.save();
    ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(W * 0.56, 0); ctx.lineTo(W * 0.46, H); ctx.lineTo(0, H); ctx.closePath(); ctx.clip();
    text(ctx, 'FRACTURE', W / 2 + size * 0.16, ty, { ...titleOpt, shadow: 'rgba(70,224,208,0.55)', shadowBlur: 24 });
    ctx.restore();
    ctx.save();
    ctx.beginPath(); ctx.moveTo(W * 0.56, 0); ctx.lineTo(W, 0); ctx.lineTo(W, H); ctx.lineTo(W * 0.46, H); ctx.closePath(); ctx.clip();
    ctx.translate(size * 0.05, size * 0.035);
    text(ctx, 'FRACTURE', W / 2 + size * 0.16, ty, { ...titleOpt, color: '#c9ece8', shadow: 'rgba(255,138,117,0.5)', shadowBlur: 24 });
    ctx.restore();
    ctx.strokeStyle = 'rgba(255,180,166,0.8)'; ctx.lineWidth = 1;
    const cxl = (y) => lerp(W * 0.56, W * 0.46, y / H);
    ctx.beginPath(); ctx.moveTo(cxl(ty - size * 0.6), ty - size * 0.6); ctx.lineTo(cxl(ty + size * 0.6), ty + size * 0.6); ctx.stroke();
    text(ctx, 'Nothing remains whole.', W / 2, ty + size * 0.62, { size: 13 * u, en: true, weight: 300, align: 'center', spacing: 4 * u, color: C.dim });

    if (g.state === 'boot') {
      const a = 0.5 + 0.5 * Math.sin(t * 2.5);
      ctx.globalAlpha = 0.4 + a * 0.6;
      text(ctx, '화면을 누르거나 아무 키나 누르세요', W / 2, H * 0.74, { size: 14 * u, align: 'center', color: C.ink });
      ctx.globalAlpha = 1;
      text(ctx, '소리가 함께합니다 · 헤드폰을 권해요', W / 2, H * 0.74 + 26 * u, { size: 11 * u, align: 'center', color: rgba(C.dim, 0.7) });
      return;
    }
    if (this.credits) { this.drawCredits(ctx); return; }
    this.drawMenuList(ctx, this.menuItems(), W / 2, short ? ty + size * 0.62 + 46 * u : Math.max(H * 0.64, ty + size * 0.62 + 46 * u), { gap: short ? 32 : 36 });
    const dk = this.deviceKey();
    const hint = dk === 'touch' ? '가로 화면 · 왼쪽 끌어 이동 · 오른쪽 버튼으로 행동' : dk === 'pad' ? '게임패드 연결됨 · A 결정' : 'A D 이동 · Space 점프 · 클릭/J 공격 · Shift/L 대시 · E 형태 변화';
    text(ctx, hint, W / 2, H - 22 * u, { size: 11 * u, align: 'center', color: rgba(C.dim, 0.75) });
  }

  drawCredits(ctx) {
    const g = this.g, u = this.u, W = g.W, H = g.H;
    ctx.fillStyle = 'rgba(2,6,14,0.85)'; ctx.fillRect(0, H * 0.56, W, H * 0.44);
    const lines = [
      ['음악', 'yoiyami · HitCtrl · Vitalezzz · Matthew Pablo'],
      ['효과음', 'artisticdude · rubberduck · ignasd · Till Behrend · starninjas · qubodup · copyc4t · Berklee'],
      ['출처', 'OpenGameArt.org (CC0, CC-BY 3.0) · 자세한 목록은 CREDITS.txt'],
      ['글꼴', 'Pretendard · Jost (SIL OFL)'],
    ];
    lines.forEach(([k, v], i) => {
      const y = H * 0.6 + i * 26 * u;
      text(ctx, k, W / 2 - 12 * u, y, { size: 12 * u, align: 'right', color: C.teal });
      text(ctx, v, W / 2 + 12 * u, y, { size: 12 * u, align: 'left', color: C.ink });
    });
    this.drawMenuList(ctx, this.menuItems(), W / 2, H * 0.6 + lines.length * 26 * u + 30 * u);
  }

  // ---------- 끝 화면 ----------
  drawEnd(ctx) {
    const g = this.g, u = this.u, W = g.W, H = g.H, t = g.endCard ? g.endCard.t : 0;
    this.hits = [];
    const grd = ctx.createLinearGradient(0, 0, 0, H);
    grd.addColorStop(0, '#0a0a14'); grd.addColorStop(1, '#1a0f14');
    ctx.fillStyle = grd; ctx.fillRect(0, 0, W, H);
    glow(ctx, W / 2, H * 0.3, Math.max(W, H) * 0.5, '#ffd98a', 0.08);
    // 붉은 균열 (다음 지역 예고)
    ctx.strokeStyle = `rgba(255,138,117,${clamp(t / 2, 0, 0.6)})`;
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    let x = W * 0.12, y = H * 0.9;
    ctx.moveTo(x, y);
    for (let i = 0; i < 9; i++) { x += W * 0.09; y -= H * 0.02 + Math.sin(i * 2.3) * H * 0.03; ctx.lineTo(x, y); }
    ctx.stroke();
    const a1 = clamp(t / 1, 0, 1);
    ctx.globalAlpha = a1;
    text(ctx, 'THE REMNANTS', W / 2, H * 0.14, { size: 13 * u, en: true, weight: 500, align: 'center', spacing: 8 * u, color: C.teal });
    text(ctx, '1지역 완료', W / 2, H * 0.14 + 24 * u, { size: 12 * u, align: 'center', color: C.dim });
    STORY.RIFT_END.forEach((l, i) => {
      ctx.globalAlpha = clamp((t - 0.8 - i * 1.2) / 0.8, 0, 1);
      text(ctx, l, W / 2, H * 0.28 + i * 30 * u, { size: 17 * u, align: 'center', color: i === 1 ? '#ffb4a6' : C.ink });
    });
    ctx.globalAlpha = clamp((t - 4.2) / 0.8, 0, 1);
    const s = g.save, tm = Math.floor(s.time);
    const rows = [
      ['걸린 시간', `${Math.floor(tm / 60)}분 ${tm % 60}초`],
      ['모은 파편', `${s.frags}`],
      ['기억 조각', `${s.memories.length} / 3`],
      ['숨겨진 공간', `${s.secrets.length} / 2`],
      ['흩어진 횟수', `${s.deaths}`],
      ['CORE의 형태', `공격 ${s.levels.attack} · 기동 ${s.levels.mobility} · 코어 ${s.levels.core}`],
    ];
    rows.forEach(([k, v], i) => {
      const y = H * 0.5 + i * 24 * u;
      text(ctx, k, W / 2 - 14 * u, y, { size: 13 * u, align: 'right', color: C.dim });
      text(ctx, v, W / 2 + 14 * u, y, { size: 13 * u, align: 'left', color: C.ink });
    });
    ctx.globalAlpha = clamp((t - 5) / 0.8, 0, 1);
    text(ctx, '다음 지역은 아직 열리지 않았다.', W / 2, H * 0.5 + rows.length * 24 * u + 24 * u, { size: 12 * u, align: 'center', color: rgba(C.coral, 0.85) });
    ctx.globalAlpha = 1;
    if (t > 3) this.drawMenuList(ctx, this.menuItems(), W / 2, H - 56 * u);
    text(ctx, 'FRACTURE — Nothing remains whole.', W / 2, H - 20 * u, { size: 10 * u, en: true, weight: 300, align: 'center', spacing: 3 * u, color: rgba(C.dim, 0.6) });
  }
}
