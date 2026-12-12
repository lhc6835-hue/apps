/* KEYFALL — 화면, 편집기, 타임라인, 타이틀 모션 */
{
  'use strict';
  const { FPS, W, H, EASES, PROPS } = KF;
  const $ = s => document.querySelector(s);
  const $$ = s => [...document.querySelectorAll(s)];
  const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
  const lerp = (a, b, t) => a + (b - a) * t;
  const CREAM = '#F3F0EA', INK = '#1E2028', WALL = '#D3CCBF';
  const PAL = ['#2F6BFF', '#FFC22E', '#FF5FA2', '#8B5CF6', '#FF8A1F', '#1FB6F0'];
  const EZ = {
    outCubic: t => 1 - (1 - t) ** 3,
    inCubic: t => t * t * t,
    inQuad: t => t * t,
    outQuad: t => 1 - (1 - t) * (1 - t),
    inOut: t => (t < 0.5 ? 4 * t * t * t : 1 - ((-2 * t + 2) ** 3) / 2),
    outBack: t => { const c = 1.70158; return 1 + (c + 1) * (t - 1) ** 3 + c * (t - 1) ** 2; },
    outElastic: t => (t === 0 || t === 1 ? t : 2 ** (-10 * t) * Math.sin((t * 10 - 0.75) * (2 * Math.PI) / 3) + 1),
    outBounce: t => {
      const n = 7.5625, d = 2.75;
      if (t < 1 / d) return n * t * t;
      if (t < 2 / d) return n * (t -= 1.5 / d) * t + 0.75;
      if (t < 2.5 / d) return n * (t -= 2.25 / d) * t + 0.9375;
      return n * (t -= 2.625 / d) * t + 0.984375;
    }
  };
  const tw = (t, t0, d, e) => (e || EZ.outCubic)(clamp((t - t0) / d, 0, 1));
  const pad = n => String(n).padStart(2, '0');
  const tc = f => `0:00:${pad(Math.floor(f / FPS))}:${pad(Math.round(f) % FPS)}`;
  const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const josa = (w, a, b) => { const c = w.charCodeAt(w.length - 1); return w + ((c >= 0xac00 && c <= 0xd7a3 && (c - 0xac00) % 28) ? a : b); };
  const clone = o => JSON.parse(JSON.stringify(o));
  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;

  /* ---------- 저장 ---------- */
  const SAVE_KEY = 'keyfall.v1';
  let save = { stars: {}, best: {}, keys: {}, mute: false };
  try { const s = JSON.parse(localStorage.getItem(SAVE_KEY)); if (s) save = Object.assign(save, s); } catch (e) { /* 저장 불가 환경 */ }
  const persist = () => { try { localStorage.setItem(SAVE_KEY, JSON.stringify(save)); } catch (e) { /* 무시 */ } };

  /* ---------- 소리 ---------- */
  const Snd = (() => {
    let ac = null;
    const ctx = () => {
      if (!ac) { try { ac = new (window.AudioContext || window.webkitAudioContext)(); } catch (e) { ac = null; } }
      if (ac && ac.state === 'suspended') ac.resume();
      return ac;
    };
    const tone = (f, d, type, vol, slide, delay) => {
      if (save.mute) return;
      const a = ctx(); if (!a) return;
      const t = a.currentTime + (delay || 0);
      const o = a.createOscillator(), g = a.createGain();
      o.type = type || 'sine'; o.frequency.setValueAtTime(f, t);
      if (slide) o.frequency.exponentialRampToValueAtTime(Math.max(30, f * slide), t + d);
      g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(vol || 0.06, t + 0.008);
      g.gain.exponentialRampToValueAtTime(0.0001, t + d);
      o.connect(g); g.connect(a.destination); o.start(t); o.stop(t + d + 0.05);
    };
    return {
      ctx,
      click: () => tone(880, 0.05, 'triangle', 0.035),
      key: () => { tone(660, 0.09, 'triangle', 0.06); tone(990, 0.12, 'triangle', 0.045, 0, 0.05); },
      del: () => tone(420, 0.14, 'triangle', 0.05, 0.5),
      hit: v => tone(140 + Math.min(v, 2400) * 0.12, 0.1, 'sine', Math.min(0.14, 0.03 + v / 10000), 0.45),
      win: () => [523, 659, 784, 1047, 1319].forEach((f, i) => tone(f, 0.4, 'triangle', 0.07, 0, i * 0.08)),
      fail: () => { tone(300, 0.3, 'sawtooth', 0.035, 0.45); tone(200, 0.35, 'sine', 0.05, 0.5, 0.05); },
      whoosh: () => tone(180, 0.4, 'sine', 0.045, 3.2),
      star: i => tone(784 * Math.pow(1.26, i), 0.32, 'triangle', 0.07),
      err: () => tone(150, 0.16, 'square', 0.03),
      tick: () => tone(1400, 0.03, 'square', 0.015)
    };
  })();
  function syncMute() { document.body.classList.toggle('mute', !!save.mute); }
  syncMute();

  /* ---------- 토스트 / 모달 ---------- */
  function toast(msg, kind, ms) {
    const el = document.createElement('div');
    el.className = 'toast ' + (kind || '');
    el.textContent = msg;
    const box = $('#toasts');
    box.appendChild(el);
    while (box.children.length > 3) box.firstChild.remove();
    setTimeout(() => { el.classList.add('out'); setTimeout(() => el.remove(), 400); }, ms || 2600);
  }
  let modalOpen = false;
  function showModal(html, wide, onClose) {
    const m = $('#modal'), c = $('#mCard');
    c.className = 'm-card' + (wide ? ' wide' : '');
    c.innerHTML = html;
    m.classList.add('on'); modalOpen = true;
    m._onClose = onClose || null;
    return c;
  }
  function closeModal() {
    const m = $('#modal');
    if (!modalOpen) return;
    m.classList.remove('on'); modalOpen = false;
    if (m._onClose) { const f = m._onClose; m._onClose = null; f(); }
  }
  $('#modal').addEventListener('pointerdown', e => { if (e.target.id === 'modal') closeModal(); });

  function showHelp() {
    const c = showModal(`
      <div class="m-top"><span>도움말 · 플레이 방법</span><button class="ibtn" data-x>✕</button></div>
      <div class="m-body help">
        <h2>키프레임으로 공을 보내세요</h2>
        <p>공은 정해진 시간에 떨어지고, 재료들은 내가 넣은 키프레임대로 움직여요. 렌더를 눌러 결과를 확인하세요.</p>
        <ol>
          <li>타임라인에서 <b>시간을 옮겨요</b>. 0프레임은 시작 배치라 바꿀 수 없어요.</li>
          <li>뷰어에서 재료를 <b>끌거나 돌리거나 키우면</b> 그 시간에 키프레임이 생겨요. 속성 패널의 파란 숫자를 드래그해도 돼요.</li>
          <li>속성 패널의 <b>◆ 버튼</b>은 지금 값 그대로 키를 찍어요. 제자리에서 기다리게 할 때 써요.</li>
          <li>키프레임을 고르면 <b>이징</b>을 바꿀 수 있어요. 가속은 끝에서 세게, 감속은 끝에서 부드럽게 움직여요.</li>
          <li>재료마다 <b>키 한도</b>와 쓸 수 있는 속성이 달라요. 기준 키 수 이하로 깨면 별 세 개!</li>
        </ol>
        <div class="keys">
          <kbd>Space</kbd><span>렌더 / 멈춤</span>
          <kbd>V · W · S</kbd><span>위치 · 회전 · 크기 도구</span>
          <kbd>← →</kbd><span>한 프레임 이동 (Shift: 10프레임)</span>
          <kbd>J · K</kbd><span>이전 · 다음 키프레임으로</span>
          <kbd>1 ~ 4</kbd><span>선형 · 이지 이즈 · 가속 · 감속 (F9: 이지 이즈)</span>
          <kbd>Delete</kbd><span>선택한 키프레임 삭제</span>
          <kbd>Ctrl+Z</kbd><span>실행 취소 (Ctrl+Shift+Z 다시 실행)</span>
          <kbd>Shift + 드래그</kbd><span>축 고정 · 각도 15° 단위</span>
        </div>
        <div class="m-btns"><button class="btn pri" data-x>알겠어요</button></div>
      </div>`, true);
    c.querySelectorAll('[data-x]').forEach(b => b.onclick = () => { Snd.click(); closeModal(); });
  }

  /* ---------- 화면 전환 (셰이프 와이프) ---------- */
  let screen = 'title', busy = false;
  function go(name, before) {
    if (busy) return;
    busy = true; Snd.whoosh();
    closeMenus();
    const w = $('#wipe');
    w.className = ''; void w.offsetWidth; w.className = 'cover';
    setTimeout(() => {
      if (before) before();
      $$('.screen').forEach(s => s.classList.toggle('on', s.id === name));
      screen = name;
      if (name === 'title') Title.start(true);
      if (name === 'select') buildGrid();
      if (name === 'editor') { const ed = $('#editor'); ed.classList.remove('enter'); void ed.offsetWidth; ed.classList.add('enter'); vResize(); layoutTimeline(); }
      w.className = 'reveal';
      setTimeout(() => { w.className = ''; busy = false; }, 760);
    }, reduced ? 50 : 680);
  }

  /* =========================================================
     공통 그리기
     ========================================================= */
  function rr(c, x, y, w, h, r) {
    r = Math.min(r, Math.abs(w) / 2, Math.abs(h) / 2);
    c.beginPath();
    c.moveTo(x + r, y); c.arcTo(x + w, y, x + w, y + h, r); c.arcTo(x + w, y + h, x, y + h, r);
    c.arcTo(x, y + h, x, y, r); c.arcTo(x, y, x + w, y, r); c.closePath();
  }
  function fillParts(c, o) {
    const parts = KF.parts(o);
    for (const p of parts) {
      if (p.c) { c.beginPath(); c.arc(p.x, p.y, p.r, 0, Math.PI * 2); c.fill(); continue; }
      const P = p.p;
      if (P.length === 4 && P[0][1] === P[1][1]) {
        const x = P[0][0], y = P[0][1], w = P[1][0] - x, h = P[2][1] - y;
        rr(c, x, y, w, h, 5); c.fill();
      } else {
        c.beginPath(); c.moveTo(P[0][0], P[0][1]);
        for (let i = 1; i < P.length; i++) c.lineTo(P[i][0], P[i][1]);
        c.closePath(); c.fill();
      }
    }
  }
  function drawObj(c, o, T, color, alpha) {
    c.save();
    c.translate(T.x, T.y); c.rotate(T.a); c.scale(T.k, T.k);
    c.globalAlpha = alpha == null ? 1 : alpha;
    c.fillStyle = color;
    fillParts(c, o);
    c.restore();
  }
  let stripeCache = null;
  function hazardPattern(c) {
    if (stripeCache) return stripeCache;
    const p = document.createElement('canvas'); p.width = p.height = 28;
    const g = p.getContext('2d');
    g.fillStyle = 'rgba(255,70,70,0.16)'; g.fillRect(0, 0, 28, 28);
    g.fillStyle = 'rgba(255,70,70,0.30)';
    g.beginPath(); g.moveTo(0, 0); g.lineTo(14, 0); g.lineTo(0, 14); g.closePath(); g.fill();
    g.beginPath(); g.moveTo(28, 0); g.lineTo(28, 14); g.lineTo(14, 28); g.lineTo(0, 28); g.closePath(); g.fill();
    stripeCache = c.createPattern(p, 'repeat');
    return stripeCache;
  }
  // 장면: 배경, 금지 구역, 목표, 벽, 재료(t 시점), 공
  function drawScene(c, lv, keys, t, o) {
    o = o || {};
    const time = o.time || 0;
    c.fillStyle = CREAM; c.fillRect(0, 0, W, H);
    if (o.grid) {
      c.fillStyle = 'rgba(30,32,40,0.07)';
      for (let x = 80; x < W; x += 80) c.fillRect(x, 0, 1.5, H);
      for (let y = 80; y < H; y += 80) c.fillRect(0, y, W, 1.5);
    }
    for (const z of lv.hazards || []) {
      c.save();
      c.fillStyle = hazardPattern(c);
      c.translate((time * 18) % 28, 0);
      rr(c, z.x - z.w / 2 - (time * 18) % 28, z.y - z.h / 2, z.w, z.h, 6); c.fill();
      c.restore();
    }
    const g = lv.goal, pulse = o.thumb ? 0 : (Math.sin(time * 3) + 1) / 2;
    c.fillStyle = 'rgba(24,182,122,0.16)'; rr(c, g.x - g.w / 2, g.y - g.h / 2, g.w, g.h, 8); c.fill();
    c.fillStyle = `rgba(24,182,122,${0.12 + pulse * 0.12})`;
    const ins = 6 + pulse * 4;
    rr(c, g.x - g.w / 2 + ins, g.y - g.h / 2 + ins, g.w - ins * 2, g.h - ins * 2, 6); c.fill();
    c.fillStyle = '#18B67A'; c.beginPath(); c.arc(g.x, g.y, 15, 0, 7); c.fill();
    c.fillStyle = CREAM; c.beginPath(); c.arc(g.x, g.y, 10, 0, 7); c.fill();
    c.fillStyle = '#18B67A'; c.beginPath(); c.arc(g.x, g.y, 5, 0, 7); c.fill();
    for (const wl of lv.walls || []) drawObj(c, wl, KF.staticX(wl), WALL);
    for (const m of lv.mats) {
      const T = KF.xform(m, keys[m.id], t);
      drawObj(c, m, T, m.color);
    }
    if (!o.noBall) drawBallAt(c, lv, lv.ball.x, lv.ball.y, 1, true);
  }
  function drawBallAt(c, lv, x, y, alpha, spawn, sq) {
    const r = lv.ball.r || 18;
    if (spawn) {
      c.fillStyle = 'rgba(30,32,40,0.85)';
      rr(c, x - 30, y - r - 16, 60, 9, 4.5); c.fill();
      c.fillRect(x - 2, y - r - 30, 4, 16);
    }
    c.save();
    c.globalAlpha = alpha;
    c.fillStyle = INK;
    c.translate(x, y);
    if (sq) c.scale(1 + sq, 1 - sq);
    c.beginPath(); c.arc(0, 0, r, 0, Math.PI * 2); c.fill();
    c.restore();
  }

  /* =========================================================
     타이틀
     ========================================================= */
  const Title = (() => {
    const cv = $('#tcv'), c = cv.getContext('2d');
    const DUR = 3.6;
    let t0 = 0, running = false, done = false, s = 1, ox = 0, oy = 0, d = 1, lastT = 0, burst = [];
    const KEYS = [[0.5, 0.62, 0.74, 0.81, 0.88, 0.95, 1.02, 1.2, 1.4], [0.15, 0.3, 0.45, 0.6, 0.72], [1.85, 2.2, 2.4, 2.6, 2.9, 3.25], [1.45, 3.0]];
    const track = $('#ttrack');
    track.insertAdjacentHTML('afterbegin', KEYS.map(r => `<div class="row">${r.map(k => `<i class="k" data-t="${k}" style="left:${(k / DUR * 100).toFixed(2)}%"></i>`).join('')}</div>`).join(''));
    const kEls = [...track.querySelectorAll('.k')];
    const shapes = [
      { o: { shape: 'rect', w: 230, h: 66 }, x: 205, y: 560, r: -12, col: PAL[0], in: 0.15, kind: 'slideL' },
      { o: { shape: 'circle', r: 72 }, x: 1085, y: 175, r: 0, col: PAL[1], in: 0.3, kind: 'drop' },
      { o: { shape: 'tri', w: 160, h: 140 }, x: 1110, y: 565, r: 12, col: PAL[2], in: 0.45, kind: 'spin' },
      { o: { shape: 'circle', r: 40 }, x: 190, y: 160, r: 0, col: PAL[3], in: 0.6, kind: 'pop' },
      { o: { shape: 'rect', w: 40, h: 40 }, x: 960, y: 92, r: 30, col: PAL[4], in: 0.72, kind: 'pop' },
      { o: { shape: 'rect', w: 120, h: 30 }, x: 330, y: 92, r: 8, col: PAL[5], in: 0.66, kind: 'slideT' }
    ];

    function resize() {
      const r = cv.getBoundingClientRect();
      d = Math.min(2, devicePixelRatio || 1);
      cv.width = Math.round(r.width * d); cv.height = Math.round(r.height * d);
      const availH = r.height - 120;
      s = Math.min(r.width / W, availH / H);
      ox = (r.width - W * s) / 2; oy = Math.max(0, (availH - H * s) / 2);
      $('#tmenu').style.top = (oy + 468 * s) + 'px';
    }
    function start(fresh) {
      if (fresh) { t0 = performance.now(); done = false; burst = []; $('#tmenu').classList.remove('show'); $('#tskip').classList.remove('hide'); $('#ttl').classList.remove('show'); kEls.forEach(k => k.classList.remove('lit')); }
      running = true; resize();
      setTimeout(() => $('#ttl').classList.add('show'), 60);
    }
    function skip() {
      if (done) return;
      t0 = performance.now() - DUR * 1000;
    }
    function finish() {
      done = true;
      $('#tmenu').classList.add('show');
      $('#tskip').classList.add('hide');
    }
    function spawnBurst(x, y, col) {
      for (let i = 0; i < 9; i++) {
        const a = -Math.PI / 2 + (i - 4) * 0.33;
        burst.push({ x, y, vx: Math.cos(a) * (200 + Math.random() * 160), vy: Math.sin(a) * (220 + Math.random() * 160), r: 4 + Math.random() * 5, col: col || PAL[i % PAL.length], life: 0 });
      }
    }
    function draw(now) {
      if (!running) return;
      const t = reduced ? DUR + 1 : (now - t0) / 1000;
      const dt = Math.min(0.05, t - lastT); lastT = t;
      if (t >= DUR && !done) finish();
      const ph = Math.min(t, DUR);
      $('#tph').style.left = (ph / DUR * 100) + '%';
      $('#ttc').textContent = tc(Math.floor(ph * FPS));
      for (const k of kEls) if (!k.classList.contains('lit') && ph >= +k.dataset.t) k.classList.add('lit');

      c.setTransform(d, 0, 0, d, 0, 0);
      c.fillStyle = CREAM; c.fillRect(0, 0, cv.width, cv.height);
      c.translate(ox, oy); c.scale(s, s);
      // 격자 점
      c.fillStyle = 'rgba(30,32,40,0.07)';
      for (let x = 40; x < W; x += 40) for (let y = 40; y < H; y += 40) c.fillRect(x - 1, y - 1, 2, 2);
      const idle = t;
      // 도형
      for (const sh of shapes) {
        const u = tw(t, sh.in, 1.0, EZ.outBack);
        if (t < sh.in) continue;
        let x = sh.x, y = sh.y + Math.sin(idle * 1.3 + sh.x) * 6, r = sh.r, k = 1;
        if (sh.kind === 'slideL') x = lerp(-300, sh.x, u);
        if (sh.kind === 'slideT') y = lerp(-120, y, u);
        if (sh.kind === 'drop') y = lerp(-200, y, tw(t, sh.in, 1.1, EZ.outBounce));
        if (sh.kind === 'spin') { r = lerp(sh.r + 200, sh.r, u); k = u; }
        if (sh.kind === 'pop') k = tw(t, sh.in, 1.1, EZ.outElastic);
        r += Math.sin(idle * 0.9 + sh.y) * 3;
        const a = r * Math.PI / 180;
        drawObj(c, sh.o, { x, y, a, k: Math.max(0.001, k) }, sh.col);
      }
      // 로고
      let size = 168;
      c.font = `900 ${size}px Unbounded, "Arial Black", sans-serif`;
      c.textBaseline = 'alphabetic';
      const word = 'KEYFALL', gap = 6;
      const raw = [...word].reduce((a, ch) => a + c.measureText(ch).width, 0);
      if (raw > 840) { size = Math.floor(size * 840 / raw); c.font = `900 ${size}px Unbounded, "Arial Black", sans-serif`; }
      const ws = [...word].map(ch => c.measureText(ch).width);
      const total = ws.reduce((a, b) => a + b, 0) + gap * (word.length - 1);
      const base = 352;
      let x = W / 2 - total / 2;
      const capTop = base - size * 0.72;
      let lastL = null;
      for (let i = 0; i < word.length; i++) {
        const ch = word[i], w = ws[i], cx = x + w / 2;
        const st = i === 1 ? 0.62 : 0.5 + i * 0.07;
        if (i === 1) {
          // 키프레임 마름모 → E
          const flip = 1.15;
          if (t >= st && t < flip + 0.12) {
            const u = tw(t, st, 0.55, EZ.outBack);
            const sx = t < flip ? 1 : 1 - tw(t, flip, 0.12, EZ.inQuad);
            c.save(); c.translate(cx, base - size * 0.36);
            c.scale(sx, 1); c.rotate((1 - u) * Math.PI + Math.PI / 4); c.scale(u, u);
            const dh = size * 0.27;
            c.fillStyle = '#3D8BFF'; rr(c, -dh, -dh, dh * 2, dh * 2, 10); c.fill();
            c.restore();
          }
          if (t >= flip + 0.12) {
            const sx = tw(t, flip + 0.12, 0.35, EZ.outBack);
            c.save(); c.translate(cx, 0); c.scale(sx, 1);
            c.fillStyle = INK; c.textAlign = 'center'; c.fillText(ch, 0, base);
            c.restore();
          }
        } else if (t >= st) {
          const u = tw(t, st, 0.7, EZ.outBack);
          const yy = lerp(-420, 0, u), rot = (1 - tw(t, st, 0.6)) * -0.3;
          c.save(); c.translate(cx, base + yy); c.rotate(rot);
          c.fillStyle = INK; c.textAlign = 'center'; c.fillText(ch, 0, 0);
          c.restore();
        }
        if (i === word.length - 1) lastL = { x, w };
        x += w + gap;
      }
      // 부제
      if (t > 1.4) {
        const u = tw(t, 1.4, 0.7);
        c.globalAlpha = u;
        c.font = '600 27px "IBM Plex Sans KR", sans-serif';
        c.fillStyle = 'rgba(30,32,40,0.62)'; c.textAlign = 'center';
        c.fillText('키프레임으로 공을 떨어뜨리는 모션 퍼즐', W / 2, base + 70 + (1 - u) * 18);
        c.globalAlpha = 1;
      }
      // 공: L 위로 떨어져 튕기고 굴러 나감
      if (lastL && t > 1.85) {
        const R = 22, stemX = lastL.x + size * 0.13, footY = base - size * 0.14 - R, topY = capTop - R;
        const endX = lastL.x + lastL.w + 18;
        let bx, by, sq = 0;
        if (t < 2.2) { bx = stemX; by = lerp(-80, topY, tw(t, 1.85, 0.35, EZ.inQuad)); }
        else if (t < 2.4) { bx = lerp(stemX, stemX + 30, (t - 2.2) / 0.2); by = lerp(topY, topY - 60, tw(t, 2.2, 0.2, EZ.outQuad)); sq = t < 2.26 ? 0.18 * (1 - (t - 2.2) / 0.06) : 0; }
        else if (t < 2.6) { bx = lerp(stemX + 30, stemX + 62, (t - 2.4) / 0.2); by = lerp(topY - 60, footY, tw(t, 2.4, 0.2, EZ.inQuad)); }
        else if (t < 2.9) { bx = lerp(stemX + 62, endX, tw(t, 2.6, 0.3, EZ.outQuad)); by = footY; sq = t < 2.66 ? 0.2 * (1 - (t - 2.6) / 0.06) : 0; }
        else { const u = clamp((t - 2.9) / 0.6, 0, 1); bx = endX + u * 110; by = footY + u * u * 700; }
        if (!Title._b1 && t >= 2.2) { Title._b1 = 1; spawnBurst(stemX, topY + R); }
        if (!Title._b2 && t >= 2.6) { Title._b2 = 1; spawnBurst(stemX + 62, footY + R, PAL[1]); }
        if (by < H + 60) drawBallAt(c, { ball: { r: R } }, bx, by, 1, false, sq);
      }
      if (t < 2.2) { Title._b1 = 0; Title._b2 = 0; }
      // 파편
      for (const p of burst) {
        p.life += dt; p.vy += 900 * dt; p.x += p.vx * dt; p.y += p.vy * dt;
        const a = 1 - p.life / 0.9; if (a <= 0) continue;
        c.globalAlpha = a; c.fillStyle = p.col;
        c.beginPath(); c.arc(p.x, p.y, p.r * a, 0, 7); c.fill();
      }
      c.globalAlpha = 1;
      burst = burst.filter(p => p.life < 0.9);
    }
    return { start, stop: () => { running = false; }, skip, draw, resize, get done() { return done; } };
  })();

  $('#title').addEventListener('pointerdown', e => {
    Snd.ctx();
    if (e.target.closest('button')) return;
    if (!Title.done) Title.skip();
  });
  $('#tStart').onclick = () => { Snd.click(); go('select', () => Title.stop()); };
  $('#tHelp').onclick = () => { Snd.click(); showHelp(); };

  /* =========================================================
     스테이지 선택
     ========================================================= */
  const unlocked = i => i === 0 || (save.stars[LEVELS[i - 1].id] || 0) > 0;
  function buildGrid() {
    const g = $('#grid');
    let total = 0;
    LEVELS.forEach(l => { total += save.stars[l.id] || 0; });
    $('#starTotal').textContent = `★ ${total} / ${LEVELS.length * 3}`;
    g.innerHTML = LEVELS.map((l, i) => {
      const st = save.stars[l.id] || 0, lock = !unlocked(i);
      const budget = l.mats.reduce((a, m) => a + m.max, 0);
      return `<button class="card${lock ? ' lock' : ''}" data-i="${i}" style="--i:${i}" ${lock ? 'aria-disabled="true"' : ''}>
        <canvas width="480" height="270"></canvas>
        ${lock ? '<div class="lk">이전 컴포지션을 완료하세요</div>' : ''}
        ${st ? '<span class="clr">완료</span>' : ''}
        <div class="cb"><span class="no">${pad(i + 1)}</span><span class="nm">${esc(l.name)}</span>
        <span class="st">${[0, 1, 2].map(k => `<i class="star${k < st ? ' on' : ''}"></i>`).join('')}</span>
        <span class="sub">재료 ${l.mats.length}개 · 키 한도 ${budget} · 기준 ${l.par}</span></div>
      </button>`;
    }).join('');
    g.querySelectorAll('.card').forEach(card => {
      const i = +card.dataset.i, cv = card.querySelector('canvas'), c = cv.getContext('2d');
      c.scale(480 / W, 270 / H);
      drawScene(c, LEVELS[i], {}, 0, { thumb: true });
      requestAnimationFrame(() => card.classList.add('in'));
      card.onclick = () => {
        if (!unlocked(i)) { Snd.err(); card.animate([{ transform: 'translateX(-6px)' }, { transform: 'translateX(6px)' }, { transform: 'none' }], { duration: 300 }); return; }
        Snd.click(); go('editor', () => openLevel(i));
      };
    });
  }
  $('#select').addEventListener('click', e => {
    const b = e.target.closest('[data-act],[data-go]');
    if (!b) return;
    if (b.dataset.go === 'title') { Snd.click(); go('title'); }
    if (b.dataset.act === 'help') { Snd.click(); showHelp(); }
    if (b.dataset.act === 'sound') toggleSound();
  });
  function toggleSound() { save.mute = !save.mute; persist(); syncMute(); Snd.click(); toast(save.mute ? '소리를 껐어요' : '소리를 켰어요'); }

  /* =========================================================
     편집기 상태
     ========================================================= */
  const S = {
    li: 0, lv: null, keys: {}, f: 0, sel: null, selKey: null, tool: 'pos',
    mode: 'edit', sim: null, ghost: null, playStart: 0, playT: 0, hitI: 0,
    undo: [], redo: [], open: {}, fx: [], shake: 0, pending: false, endFx: null,
    opt: { path: true, ghost: true, grid: false }, hint: false, guide: 0
  };
  const F = () => Math.round(S.lv.dur * FPS);
  const mat = id => S.lv.mats.find(m => m.id === id);
  const curVal = (m, p, t) => KF.evalTrack(S.keys[m.id][p], KF.baseVal(m, p), t == null ? S.f / FPS : t);
  const keyAt = (mid, p, f) => (S.keys[mid][p] || []).find(k => k.f === f);
  const selKeyObj = () => S.selKey && keyAt(S.selKey.m, S.selKey.p, S.selKey.f);
  const used = mid => KF.countKeys(S.keys[mid]);

  function openLevel(i) {
    S.li = i; S.lv = LEVELS[i];
    const saved = save.keys[S.lv.id];
    S.keys = {};
    for (const m of S.lv.mats) {
      const k = saved && saved[m.id] ? clone(saved[m.id]) : {};
      for (const p of Object.keys(k)) if (!m.props.includes(p) || !Array.isArray(k[p])) delete k[p];
      S.keys[m.id] = k;
    }
    S.f = 0; S.sel = S.lv.mats[0].id; S.selKey = null; S.mode = 'edit'; S.sim = null; S.ghost = null;
    S.undo = []; S.redo = []; S.fx = []; S.endFx = null; S.hint = false;
    S.open = {}; S.lv.mats.forEach(m => { S.open[m.id] = true; });
    S.tool = S.lv.mats[0].props[0];
    S.guide = i === 0 && !save.stars[S.lv.id] ? 1 : 0;
    buildMenus(); buildLeft(); buildTimeline(); renderProps(); setTool(S.tool, true);
    $('#vTab').textContent = `컴포지션: ${pad(i + 1)} ${S.lv.name}`;
    $('#mbStage').textContent = `${pad(i + 1)} · ${S.lv.name} — ${S.lv.en}`;
    setMsg('재료를 고르고 시간을 옮긴 뒤 움직여 보세요');
    updateRenderBtn(); setFrame(0); updateGuide();
  }

  function snapshot() { return JSON.stringify(S.keys); }
  function pushUndo() { S.undo.push(snapshot()); if (S.undo.length > 120) S.undo.shift(); S.redo = []; }
  function undo() {
    if (S.mode !== 'edit') return;
    if (!S.undo.length) { toast('되돌릴 작업이 없어요'); return; }
    S.redo.push(snapshot()); S.keys = JSON.parse(S.undo.pop()); S.selKey = null;
    keysChanged(); Snd.click(); toast('실행 취소');
  }
  function redo() {
    if (S.mode !== 'edit') return;
    if (!S.redo.length) { toast('다시 실행할 작업이 없어요'); return; }
    S.undo.push(snapshot()); S.keys = JSON.parse(S.redo.pop()); S.selKey = null;
    keysChanged(); Snd.click(); toast('다시 실행');
  }
  function keysChanged() {
    save.keys[S.lv.id] = S.keys; persist();
    if (S.dragging) { renderTrackKeys(); renderLeftBudgets(); updateGuide(); S.needProps = true; return; }
    S.needProps = false;
    renderTrackKeys(); renderLeftBudgets(); renderProps(); updateGuide();
  }

  function clampVal(m, p, v) {
    if (p === 'pos') {
      let x = clamp(v[0], -200, W + 200), y = clamp(v[1], -200, H + 200);
      if (m.lock === 'x') x = m.x;
      if (m.lock === 'y') y = m.y;
      return [Math.round(x * 10) / 10, Math.round(y * 10) / 10];
    }
    if (p === 'rot') return Math.round(clamp(v, -180, 180) * 10) / 10;
    return Math.round(clamp(v, 10, 300) * 10) / 10;
  }
  function budgetFail(mid) {
    const m = mat(mid);
    Snd.err();
    toast(`키프레임 한도 초과! ${josa(m.name, '은', '는')} 키를 ${m.max}개까지만 넣을 수 있어요`, 'bad');
    $$(`.bud[data-m="${mid}"]`).forEach(b => { b.classList.remove('shake'); void b.offsetWidth; b.classList.add('shake'); setTimeout(() => b.classList.remove('shake'), 700); });
  }
  let zeroWarned = 0;
  function setProp(mid, p, v) {
    const m = mat(mid);
    if (S.mode !== 'edit') return false;
    if (!m.props.includes(p)) { Snd.err(); toast(`${josa(m.name, '은', '는')} ${PROPS[p].name}을(를) 바꿀 수 없어요`, 'bad'); return false; }
    if (S.f === 0) {
      if (performance.now() - zeroWarned > 1500) { zeroWarned = performance.now(); Snd.err(); toast('0프레임은 시작 배치예요. 타임라인에서 시간을 앞으로 옮긴 뒤 움직여 주세요', 'bad', 3200); flashRuler(); }
      return false;
    }
    v = clampVal(m, p, v);
    const tr = S.keys[mid][p] || (S.keys[mid][p] = []);
    let k = tr.find(x => x.f === S.f);
    if (!k) {
      if (used(mid) >= m.max) { budgetFail(mid); return false; }
      if (S.pending) { pushUndo(); S.pending = false; }
      k = { f: S.f, v, e: 'linear' };
      tr.push(k); tr.sort((a, b) => a.f - b.f);
      S.selKey = { m: mid, p, f: S.f };
      Snd.key();
      keysChanged();
      return true;
    }
    if (S.pending) { pushUndo(); S.pending = false; }
    k.v = v;
    save.keys[S.lv.id] = S.keys; persist();
    updatePropVals();
    return true;
  }
  function toggleKeyHere(mid, p) {
    const m = mat(mid);
    if (S.mode !== 'edit' || !m.props.includes(p)) return;
    if (S.f === 0) { Snd.err(); toast('0프레임에는 키를 넣을 수 없어요. 시작 배치가 이미 첫 키 역할을 해요', 'bad'); flashRuler(); return; }
    const tr = S.keys[mid][p] || (S.keys[mid][p] = []);
    const i = tr.findIndex(k => k.f === S.f);
    if (i >= 0) { pushUndo(); tr.splice(i, 1); if (!tr.length) delete S.keys[mid][p]; S.selKey = null; Snd.del(); keysChanged(); return; }
    if (used(mid) >= m.max) { budgetFail(mid); return; }
    pushUndo();
    tr.push({ f: S.f, v: clampVal(m, p, curVal(m, p)), e: 'linear' }); tr.sort((a, b) => a.f - b.f);
    S.selKey = { m: mid, p, f: S.f }; S.sel = mid;
    Snd.key(); keysChanged();
  }
  function deleteSelKey() {
    const sk = S.selKey; if (!sk || S.mode !== 'edit') return;
    const tr = S.keys[sk.m][sk.p]; if (!tr) return;
    const i = tr.findIndex(k => k.f === sk.f); if (i < 0) return;
    pushUndo(); tr.splice(i, 1); if (!tr.length) delete S.keys[sk.m][sk.p];
    S.selKey = null; Snd.del(); keysChanged(); toast('키프레임을 지웠어요');
  }
  function setEase(e) {
    const k = selKeyObj();
    if (!k || S.mode !== 'edit') { toast('먼저 타임라인에서 키프레임을 선택하세요'); return; }
    if (k.e === e) return;
    pushUndo(); k.e = e; Snd.click(); keysChanged();
    toast(`이징: ${EASES[e].name} (${EASES[e].en})`);
  }
  function resetLevel() {
    if (S.mode !== 'edit') return;
    pushUndo();
    for (const m of S.lv.mats) S.keys[m.id] = {};
    S.selKey = null; S.ghost = null; keysChanged(); setFrame(0);
    toast('키프레임을 모두 지웠어요. Ctrl+Z로 되돌릴 수 있어요');
  }

  /* ---------- 프레임 ---------- */
  function setFrame(f, quiet) {
    f = clamp(Math.round(f), 0, F());
    if (f !== S.f && !quiet && S.mode === 'edit') Snd.tick();
    S.f = f;
    const t = tc(f);
    $('#tlTc').textContent = t; $('#vTc').textContent = t;
    $('#tlFr').textContent = `${f} 프레임`;
    placePlayhead();
    updatePropVals();
    updateGuide();
  }
  function flashRuler() {
    $('#ruler').animate([{ background: '#3d8bff55' }, { background: 'transparent' }], { duration: 700 });
  }
  function setMsg(t, kind) {
    const el = $('#vMsg'); el.textContent = t; el.className = 'vf-msg' + (kind ? ' ' + kind : '');
  }
  function banner(html) {
    const b = $('#vBanner');
    if (!html) { b.classList.remove('show'); return; }
    b.innerHTML = html; b.classList.add('show');
  }
  function updateGuide() {
    if (!S.guide || S.mode !== 'edit') { if (S.mode === 'edit') banner(''); return; }
    const n = KF.totalKeys(S.keys);
    if (n > 0) banner('③ 좋아요! 이제 <b>Space</b>(렌더)를 눌러 결과를 확인하세요');
    else if (S.f > 0) banner('② 파란 판을 공이 떨어지는 곳 아래로 끌어다 놓으세요');
    else banner('① 타임라인 눈금자에서 1초 근처를 눌러 시간을 옮기세요');
  }

  /* =========================================================
     메뉴
     ========================================================= */
  const MENUS = [
    ['파일', [['컴포지션 목록', 'Esc', () => go('select')], ['타이틀 화면', '', () => go('title')], null, ['이 컴포지션 초기화', '', resetLevel]]],
    ['편집', [['실행 취소', 'Ctrl+Z', undo], ['다시 실행', 'Ctrl+Shift+Z', redo], null, ['키프레임 삭제', 'Del', deleteSelKey]]],
    ['컴포지션', [['렌더', 'Space', () => toggleRender()], ['처음으로', 'Home', () => setFrame(0)], ['이전 키프레임', 'J', () => jumpKey(-1)], ['다음 키프레임', 'K', () => jumpKey(1)]]],
    ['애니메이션', [['선형', '1', () => setEase('linear')], ['이지 이즈', 'F9 · 2', () => setEase('ease')], ['가속 (Ease In)', '3', () => setEase('in')], ['감속 (Ease Out)', '4', () => setEase('out')]]],
    ['보기', [['모션 경로 켜기/끄기', '', () => toggleOpt('path')], ['이전 렌더 궤적 켜기/끄기', '', () => toggleOpt('ghost')], ['격자 켜기/끄기', '', () => toggleOpt('grid')]]],
    ['도움말', [['플레이 방법', '?', showHelp], ['힌트 보기', 'H', showHint]]]
  ];
  function buildMenus() {
    const nav = $('#menus');
    nav.innerHTML = MENUS.map((m, i) => `<div class="menu" data-i="${i}"><button>${m[0]}</button><div class="dd">${m[1].map((it, j) => it ? `<button data-j="${j}">${it[0]}<span>${it[1]}</span></button>` : '<hr>').join('')}</div></div>`).join('');
    nav.querySelectorAll('.menu').forEach(el => {
      const top = el.querySelector(':scope > button');
      top.onclick = e => { e.stopPropagation(); const was = el.classList.contains('open'); closeMenus(); if (!was) { el.classList.add('open'); Snd.click(); } };
      top.onmouseenter = () => { if (nav.querySelector('.menu.open') && !el.classList.contains('open')) { closeMenus(); el.classList.add('open'); } };
      el.querySelectorAll('.dd button').forEach(b => b.onclick = e => { e.stopPropagation(); closeMenus(); Snd.click(); MENUS[+el.dataset.i][1][+b.dataset.j][2](); });
    });
  }
  function closeMenus() { $$('.menu.open').forEach(m => m.classList.remove('open')); }
  document.addEventListener('pointerdown', e => { if (!e.target.closest('.menu')) closeMenus(); });
  function toggleOpt(k) {
    S.opt[k] = !S.opt[k];
    $('#opt' + k[0].toUpperCase() + k.slice(1)).checked = S.opt[k];
  }
  ['path', 'ghost', 'grid'].forEach(k => {
    const el = $('#opt' + k[0].toUpperCase() + k.slice(1));
    el.onchange = () => { S.opt[k] = el.checked; Snd.click(); };
  });
  function showHint() {
    S.hint = true; const h = $('#hintText'); h.textContent = S.lv.hint; h.classList.add('show');
    $('#btnHint').textContent = '힌트';
    if (getComputedStyle($('#pLeft')).display === 'none') toast(S.lv.hint, '', 6000);
  }
  $('#btnHint').onclick = () => { Snd.click(); showHint(); };

  /* =========================================================
     왼쪽 패널
     ========================================================= */
  const propNames = m => m.props.map(p => PROPS[p].name).join(' · ') + (m.lock === 'x' ? ' (세로만)' : m.lock === 'y' ? ' (가로만)' : '');
  const budHTML = m => `<span class="bud" data-m="${m.id}">${Array.from({ length: m.max }, (_, i) => `<i class="${i < used(m.id) ? 'u' : ''}"></i>`).join('')}</span>`;
  function buildLeft() {
    const lv = S.lv;
    $('#bNo').textContent = `컴포지션 ${pad(S.li + 1)} / ${LEVELS.length}`;
    $('#bName').textContent = lv.name;
    $('#bText').textContent = lv.brief;
    $('#matList').innerHTML = lv.mats.map(m => `<li data-m="${m.id}"><i class="sw${m.shape === 'circle' ? ' c' : ''}" style="background:${m.color}"></i><span class="mn">${esc(m.name)}</span>${budHTML(m)}<span class="pp">${propNames(m)}</span></li>`).join('');
    $('#matList').querySelectorAll('li').forEach(li => li.onclick = () => { Snd.click(); select(li.dataset.m); });
    const budget = lv.mats.reduce((a, m) => a + m.max, 0);
    $('#compInfo').innerHTML = [
      ['크기', '1280 × 720'], ['프레임 속도', '30fps'], ['길이', tc(F())], ['공 낙하', tc(Math.round(lv.ball.t * FPS))],
      ['키 한도', `${budget}개`], ['기준 키 수', `${lv.par}개`], ['최고 기록', save.best[lv.id] != null ? `${save.best[lv.id]}개` : '—']
    ].map(r => `<dt>${r[0]}</dt><dd>${r[1]}</dd>`).join('');
    const h = $('#hintText'); h.classList.remove('show'); h.textContent = '';
    $('#btnHint').textContent = '힌트 보기';
    syncSel();
  }
  function renderLeftBudgets() {
    for (const m of S.lv.mats) $$(`.bud[data-m="${m.id}"]`).forEach(b => {
      [...b.children].forEach((i, n) => i.classList.toggle('u', n < used(m.id)));
    });
  }
  function select(mid) {
    if (S.sel === mid) return;
    S.sel = mid;
    if (S.selKey && S.selKey.m !== mid) S.selKey = null;
    if (mid) {
      const m = mat(mid);
      if (!m.props.includes(S.tool)) setTool(m.props[0], true);
    }
    syncSel(); renderProps(); renderTrackKeys();
  }
  function syncSel() {
    $$('#matList li').forEach(li => li.classList.toggle('on', li.dataset.m === S.sel));
    $$('.lrow[data-m]').forEach(r => r.classList.toggle('sel', r.dataset.m === S.sel));
  }

  /* =========================================================
     도구
     ========================================================= */
  function setTool(t, quiet) {
    S.tool = t;
    $$('.tool').forEach(b => b.classList.toggle('on', b.dataset.tool === t));
    if (!quiet) Snd.click();
  }
  $$('.tool').forEach(b => b.onclick = () => setTool(b.dataset.tool));
  function flashTool(t) {
    const b = $(`.tool[data-tool="${t}"]`); if (!b) return;
    b.classList.remove('flash'); void b.offsetWidth; b.classList.add('flash');
  }

  /* =========================================================
     속성 패널
     ========================================================= */
  function renderProps() {
    const box = $('#props');
    if (!S.sel) {
      box.innerHTML = `<div class="p-empty">뷰어나 타임라인에서<br><b>재료를 선택</b>하면<br>트랜스폼 속성이 여기에 나와요.</div>`;
      return;
    }
    const m = mat(S.sel), k = selKeyObj();
    const row = p => {
      const on = m.props.includes(p), anim = (S.keys[m.id][p] || []).length > 0;
      const vals = p === 'pos'
        ? `<span class="num" data-p="pos" data-c="0"></span><span class="num" data-p="pos" data-c="1"></span>`
        : `<span class="num" data-p="${p}"></span>`;
      return `<div class="prow${on ? '' : ' off'}${anim ? ' anim' : ''}" data-p="${p}">
        <i class="sw-t" title="${anim ? '애니메이션 중' : '키프레임 없음'}"></i>
        <span class="pl">${PROPS[p].name}${on ? '' : ' <span class="lock">고정</span>'}</span>
        <span class="vals">${vals}</span>
        <span class="knav">${on ? `<button data-k="-1" title="이전 키프레임"><i class="ar l"></i></button><button data-k="0" title="지금 값으로 키프레임 넣기/빼기"><i class="kd"></i></button><button data-k="1" title="다음 키프레임"><i class="ar r"></i></button>` : ''}</span>
      </div>`;
    };
    const ezCap = {
      linear: '처음부터 끝까지 같은 속도예요.',
      ease: '천천히 출발해서 천천히 멈춰요. 부드럽지만 힘은 약해요.',
      in: '천천히 출발해서 끝에서 가장 빨라져요. 공을 세게 칠 때 좋아요.',
      out: '빠르게 출발해서 끝에서 부드럽게 멈춰요. 공을 받거나 실어 나를 때 좋아요.'
    };
    box.innerHTML = `
      <div class="p-layer"><i class="sw${m.shape === 'circle' ? ' c' : ''}" style="background:${m.color}"></i><div><h3>${esc(m.name)}</h3><small>${propNames(m)}만 움직일 수 있어요</small></div></div>
      <div class="p-bud"><span>키프레임 <b>${used(m.id)} / ${m.max}</b></span>${budHTML(m)}</div>
      <div class="grp">트랜스폼</div>
      ${['pos', 'rot', 'scl'].map(row).join('')}
      <div class="ez-box${k ? '' : ' dim'}">
        <div class="ez-h"><b>키프레임 보간</b><span>${k ? `${PROPS[S.selKey.p].name} · ${tc(k.f)}` : '선택 없음'}</span></div>
        <div class="ez-btns">${Object.keys(EASES).map((e, i) => `<button data-e="${e}" class="${k && k.e === e ? 'on' : ''}">${EASES[e].name} <small>${i + 1}</small></button>`).join('')}</div>
        <canvas id="ezGraph"></canvas>
        <div class="ez-cap">${k ? ezCap[k.e] : '타임라인이나 속성 패널에서 키프레임을 고르면 이징을 바꿀 수 있어요.'}</div>
        ${k ? '<button class="btn p-del" id="btnDelKey">키프레임 삭제</button>' : ''}
      </div>`;
    box.querySelectorAll('.prow').forEach(r => {
      const p = r.dataset.p;
      r.querySelectorAll('.num').forEach(n => bindNum(n, m, p));
      r.querySelectorAll('[data-k]').forEach(b => b.onclick = () => {
        const d = +b.dataset.k;
        if (d === 0) toggleKeyHere(m.id, p);
        else jumpKey(d, m.id, p);
      });
    });
    box.querySelectorAll('[data-e]').forEach(b => b.onclick = () => setEase(b.dataset.e));
    const del = $('#btnDelKey'); if (del) del.onclick = deleteSelKey;
    Graph.target(k ? k.e : null);
    updatePropVals();
  }
  function fmt(p, v, c) {
    if (p === 'pos') return (Math.round(v[c] * 10) / 10).toFixed(1);
    if (p === 'rot') return (v >= 0 ? '+' : '') + (Math.round(v * 10) / 10).toFixed(1) + '°';
    return (Math.round(v * 10) / 10).toFixed(1) + '%';
  }
  function updatePropVals() {
    if (!S.sel || !S.lv) return;
    const m = mat(S.sel); if (!m) return;
    const t = S.mode === 'play' ? S.playT : S.f / FPS;
    $$('#props .num').forEach(n => {
      if (n === editingNum) return;
      const p = n.dataset.p, v = curVal(m, p, t);
      n.textContent = fmt(p, v, +n.dataset.c);
    });
    $$('#props .prow').forEach(r => {
      const kd = r.querySelector('.kd');
      if (kd) kd.classList.toggle('on', !!keyAt(m.id, r.dataset.p, S.f));
    });
  }
  let editingNum = null;
  function bindNum(n, m, p) {
    if (!m.props.includes(p)) return;
    const c = +n.dataset.c;
    const lockedAxis = p === 'pos' && ((m.lock === 'x' && c === 0) || (m.lock === 'y' && c === 1));
    if (lockedAxis) { n.style.color = 'var(--tx3)'; n.style.cursor = 'not-allowed'; n.title = '이 축은 고정이에요'; return; }
    n.addEventListener('pointerdown', e => {
      if (S.mode !== 'edit') return;
      e.preventDefault();
      n.setPointerCapture(e.pointerId);
      const sx = e.clientX, start = curVal(m, p);
      let moved = false;
      S.pending = true; S.dragging = true;
      const step = p === 'pos' ? 1 : 0.5;
      const mv = ev => {
        const dx = ev.clientX - sx;
        if (!moved && Math.abs(dx) < 3) return;
        moved = true;
        const d = dx * step * (ev.shiftKey ? 10 : 1);
        if (p === 'pos') { const v = start.slice(); v[c] += d; setProp(m.id, p, v); }
        else setProp(m.id, p, start + d);
      };
      const up = () => {
        n.removeEventListener('pointermove', mv); n.removeEventListener('pointerup', up); n.removeEventListener('pointercancel', up);
        S.pending = false; S.dragging = false;
        if (S.needProps) renderProps();
        if (!moved) editNum(n, m, p, c);
      };
      n.addEventListener('pointermove', mv); n.addEventListener('pointerup', up); n.addEventListener('pointercancel', up);
    });
  }
  function editNum(n, m, p, c) {
    if (S.f === 0) { setProp(m.id, p, curVal(m, p)); return; }
    const inp = document.createElement('input');
    inp.className = 'num-in'; inp.type = 'text'; inp.inputMode = 'decimal';
    const v = curVal(m, p);
    inp.value = p === 'pos' ? Math.round(v[c] * 10) / 10 : Math.round(v * 10) / 10;
    editingNum = n; n.replaceWith(inp); inp.focus(); inp.select();
    let done = false;
    const fin = ok => {
      if (done) return; done = true;
      editingNum = null;
      if (ok) {
        const x = parseFloat(inp.value);
        if (isFinite(x)) {
          S.pending = true;
          if (p === 'pos') { const nv = curVal(m, p).slice(); nv[c] = x; setProp(m.id, p, nv); } else setProp(m.id, p, x);
          S.pending = false;
        }
      }
      if (inp.isConnected) inp.replaceWith(n);
      updatePropVals();
    };
    inp.onkeydown = e => { e.stopPropagation(); if (e.key === 'Enter') fin(true); if (e.key === 'Escape') fin(false); };
    inp.onblur = () => fin(true);
  }

  /* ---------- 이징 그래프 ---------- */
  const Graph = (() => {
    let cur = null, from = null, to = null, t0 = 0;
    return {
      target(e) { from = cur || e; to = e; t0 = performance.now(); },
      draw(now) {
        const cv = $('#ezGraph'); if (!cv) return;
        const r = cv.getBoundingClientRect(); if (!r.width) return;
        const d = Math.min(2, devicePixelRatio || 1);
        if (cv.width !== Math.round(r.width * d)) { cv.width = Math.round(r.width * d); cv.height = Math.round(r.height * d); }
        const c = cv.getContext('2d');
        c.setTransform(d, 0, 0, d, 0, 0);
        c.clearRect(0, 0, r.width, r.height);
        const px = 14, py = 12, gw = r.width - px * 2, gh = r.height - py * 2;
        c.fillStyle = '#ffffff0c';
        for (let i = 0; i <= 4; i++) { c.fillRect(px + gw * i / 4, py, 1, gh); c.fillRect(px, py + gh * i / 4, gw, 1); }
        const e1 = to || 'linear', e0 = from || e1;
        const u = to ? EZ.outCubic(clamp((now - t0) / 350, 0, 1)) : 1;
        cur = u >= 1 ? e1 : cur;
        const f = x => lerp(EASES[e0].f(x), EASES[e1].f(x), u);
        c.fillStyle = to ? '#3d8bff' : '#6a6e78';
        const N = 60;
        for (let i = 0; i <= N; i++) {
          const x = i / N, y = f(x);
          c.beginPath(); c.arc(px + x * gw, py + gh - y * gh, 1.6, 0, 7); c.fill();
        }
        // 같은 시간 간격의 값 (간격이 넓을수록 빠름)
        c.fillStyle = '#ffffff'; c.globalAlpha = 0.55;
        for (let i = 0; i <= 12; i++) { const y = f(i / 12); c.fillRect(px + gw + 5, py + gh - y * gh - 1, 6, 2); }
        c.globalAlpha = 1;
        const ph = ((now / 1400) % 1.25) / 1.0;
        const x = clamp(ph, 0, 1), y = f(x);
        c.fillStyle = to ? '#ffc22e' : '#8d919b';
        c.beginPath(); c.arc(px + x * gw, py + gh - y * gh, 5, 0, 7); c.fill();
      }
    };
  })();

  /* =========================================================
     타임라인
     ========================================================= */
  function buildTimeline() {
    const lv = S.lv, nF = F();
    const ru = $('#ruler');
    let h = '<div class="wa"></div>';
    for (let f = 0; f <= nF; f += 5) {
      const sec = f % FPS === 0;
      h += `<i class="tk${sec ? ' s' : ''}" style="left:${f / nF * 100}%"></i>`;
      if (sec) h += `<span class="tl${f === 0 ? ' st' : f === nF ? ' end' : ''}" style="left:${f / nF * 100}%">${f / FPS}초</span>`;
    }
    h += `<i class="drop" style="left:${lv.ball.t * FPS / nF * 100}%" title="공 낙하"></i><i class="rph" id="rph"></i>`;
    ru.innerHTML = h;
    let rows = `<div class="lrow static"><div class="ln"><span class="idx">1</span><i class="lab" style="background:${INK};border-radius:50%"></i><span class="nm">공</span><span class="lk">잠김</span></div><div class="trk"><div class="lbar" style="background:${INK}"></div><i class="dropm" style="left:${lv.ball.t * FPS / nF * 100}%"></i></div></div>`;
    lv.mats.forEach((m, i) => {
      rows += `<div class="lrow mat${S.open[m.id] ? ' open' : ''}" data-m="${m.id}"><div class="ln"><i class="tw"></i><span class="idx">${i + 2}</span><i class="lab" style="background:${m.color}"></i><span class="nm">${esc(m.name)}</span>${budHTML(m)}</div><div class="trk" data-m="${m.id}"><div class="lbar" style="background:${m.color}"></div></div></div>`;
      for (const p of m.props) rows += `<div class="lrow sub" data-m="${m.id}" data-p="${p}" ${S.open[m.id] ? '' : 'hidden'}><div class="ln">${PROPS[p].name}${p === 'pos' && m.lock ? (m.lock === 'x' ? ' (세로)' : ' (가로)') : ''}</div><div class="trk" data-m="${m.id}" data-p="${p}"></div></div>`;
    });
    rows += `<div class="lrow static"><div class="ln"><span class="idx">${lv.mats.length + 2}</span><i class="lab" style="background:#18B67A"></i><span class="nm">목표</span><span class="lk">잠김</span></div><div class="trk"><div class="lbar" style="background:#18B67A"></div></div></div>`;
    $('#tlRows').innerHTML = rows;
    $$('.lrow.mat .ln').forEach(ln => {
      const mid = ln.parentElement.dataset.m;
      ln.onclick = e => {
        if (e.target.closest('.tw')) { S.open[mid] = !S.open[mid]; ln.parentElement.classList.toggle('open', S.open[mid]); $$(`.lrow.sub[data-m="${mid}"]`).forEach(r => { r.hidden = !S.open[mid]; }); layoutTimeline(); Snd.click(); return; }
        Snd.click(); select(mid);
      };
    });
    $$('.lrow.sub .ln').forEach(ln => ln.onclick = () => select(ln.parentElement.dataset.m));
    renderTrackKeys(); layoutTimeline(); syncSel();
  }
  function layoutTimeline() {
    if (!S.lv) return;
    const rows = $$('#tlRows .lrow').filter(r => !r.hidden).length;
    const hgt = clamp(44 + rows * 29 + 10, 190, 290);
    document.documentElement.style.setProperty('--tlh', hgt + 'px');
    requestAnimationFrame(placePlayhead);
  }
  function renderTrackKeys() {
    if (!S.lv) return;
    const nF = F();
    for (const m of S.lv.mats) {
      const mk = S.keys[m.id];
      // 요약 트랙
      const st = $(`.lrow.mat .trk[data-m="${m.id}"]`);
      if (st) {
        st.querySelectorAll('.kf').forEach(k => k.remove());
        const fs = new Set();
        for (const p of m.props) (mk[p] || []).forEach(k => fs.add(k.f));
        fs.forEach(f => st.insertAdjacentHTML('beforeend', `<span class="kf sum e-linear" data-f="${f}" style="left:${f / nF * 100}%"><i></i></span>`));
        st.querySelectorAll('.kf').forEach(el => el.onpointerdown = e => { e.stopPropagation(); select(m.id); setFrame(+el.dataset.f); });
      }
      for (const p of m.props) {
        const tr = $(`.trk[data-m="${m.id}"][data-p="${p}"]`); if (!tr) continue;
        const ks = mk[p] || [];
        let h = '';
        let pf = 0, pv = KF.baseVal(m, p);
        for (const k of ks) {
          const hold = JSON.stringify(k.v) === JSON.stringify(pv);
          h += `<i class="seg" style="left:${pf / nF * 100}%;width:${(k.f - pf) / nF * 100}%;background:${hold ? '#6a6e78' : m.color}" title="${hold ? '정지 (값이 같아요)' : '움직임'}"></i>`;
          pf = k.f; pv = k.v;
        }
        h += `<span class="kf base e-linear" style="left:0%" title="시작 배치 (고정)"><i></i></span>`;
        ks.forEach(k => {
          const on = S.selKey && S.selKey.m === m.id && S.selKey.p === p && S.selKey.f === k.f;
          h += `<span class="kf e-${k.e || 'linear'}${on ? ' on' : ''}" data-f="${k.f}" style="left:${k.f / nF * 100}%" title="${PROPS[p].name} · ${tc(k.f)} · ${EASES[k.e || 'linear'].name}"><i></i></span>`;
        });
        tr.innerHTML = h;
        tr.querySelectorAll('.kf:not(.base)').forEach(el => bindKeyDrag(el, m, p, tr));
      }
    }
  }
  function bindKeyDrag(el, m, p, tr) {
    el.addEventListener('pointerdown', e => {
      if (S.mode !== 'edit') return;
      e.stopPropagation(); e.preventDefault();
      const f0 = +el.dataset.f;
      S.sel = m.id; S.selKey = { m: m.id, p, f: f0 };
      syncSel(); renderProps();
      tr.querySelectorAll('.kf').forEach(k => k.classList.toggle('on', k === el));
      el.setPointerCapture(e.pointerId);
      el.classList.add('drag');
      const r = tr.getBoundingClientRect(), nF = F();
      let cur = f0, pushed = false;
      const mv = ev => {
        const f = clamp(Math.round((ev.clientX - r.left) / r.width * nF), 1, nF);
        if (f === cur) return;
        const ks = S.keys[m.id][p];
        if (ks.some(k => k.f === f)) return;
        if (!pushed) { pushUndo(); pushed = true; }
        const k = ks.find(k => k.f === cur);
        k.f = f; ks.sort((a, b) => a.f - b.f);
        cur = f; S.selKey.f = f;
        el.style.left = (f / nF * 100) + '%'; el.dataset.f = f;
        setFrame(f, true);
      };
      const up = () => {
        el.removeEventListener('pointermove', mv); el.removeEventListener('pointerup', up); el.removeEventListener('pointercancel', up);
        el.classList.remove('drag');
        if (pushed) keysChanged(); else setFrame(f0);
      };
      el.addEventListener('pointermove', mv); el.addEventListener('pointerup', up); el.addEventListener('pointercancel', up);
    });
  }
  function scrubFrom(el, e) {
    if (S.mode === 'play') stopRender(true);
    const r = el.getBoundingClientRect(), nF = F();
    const set = ev => setFrame((ev.clientX - r.left) / r.width * nF);
    set(e);
    el.setPointerCapture(e.pointerId);
    const mv = ev => set(ev);
    const up = () => { el.removeEventListener('pointermove', mv); el.removeEventListener('pointerup', up); el.removeEventListener('pointercancel', up); };
    el.addEventListener('pointermove', mv); el.addEventListener('pointerup', up); el.addEventListener('pointercancel', up);
  }
  $('#ruler').addEventListener('pointerdown', e => scrubFrom($('#ruler'), e));
  $('#tlRows').addEventListener('pointerdown', e => {
    const trk = e.target.closest('.trk');
    if (!trk || e.target.closest('.kf')) return;
    if (trk.dataset.m) select(trk.dataset.m);
    if (S.selKey) { S.selKey = null; renderProps(); renderTrackKeys(); }
    scrubFrom(trk, e);
  });
  function placePlayhead() {
    if (!S.lv) return;
    const ru = $('#ruler'), body = $('#tlBody');
    const rr2 = ru.getBoundingClientRect(), br = body.getBoundingClientRect();
    const f = S.mode === 'play' ? S.playT * FPS : S.f;
    const x = rr2.left - br.left + rr2.width * f / F();
    $('#tlPh').style.transform = `translateX(${x}px)`;
    const rp = $('#rph'); if (rp) rp.style.left = (f / F() * 100) + '%';
  }
  function jumpKey(dir, mid, p) {
    const fs = [];
    const ms = mid ? [mat(mid)] : (S.sel ? [mat(S.sel)] : S.lv.mats);
    for (const m of ms) for (const pp of (p ? [p] : m.props)) (S.keys[m.id][pp] || []).forEach(k => fs.push(k.f));
    fs.push(0);
    const sorted = [...new Set(fs)].sort((a, b) => a - b);
    const nx = dir > 0 ? sorted.find(f => f > S.f) : sorted.reverse().find(f => f < S.f);
    if (nx == null) { Snd.err(); return; }
    setFrame(nx);
    if (mid && p && nx > 0) { S.selKey = { m: mid, p, f: nx }; renderProps(); renderTrackKeys(); }
  }
  $('#timeline').addEventListener('click', e => {
    const b = e.target.closest('[data-act]'); if (!b) return;
    Snd.click();
    if (b.dataset.act === 'first') setFrame(0, true);
    if (b.dataset.act === 'prev') setFrame(S.f - 1, true);
    if (b.dataset.act === 'next') setFrame(S.f + 1, true);
  });

  /* =========================================================
     렌더 (재생)
     ========================================================= */
  function updateRenderBtn() {
    const b = $('#btnRender');
    b.classList.toggle('stop', S.mode === 'play');
    b.querySelector('span').textContent = S.mode === 'play' ? '멈춤' : '렌더';
    b.querySelector('svg').innerHTML = S.mode === 'play' ? '<path d="M5 4h4v12H5zM11 4h4v12h-4z"/>' : '<path d="M6 3.5v13l11-6.5z"/>';
  }
  function toggleRender() { if (S.mode === 'play') stopRender(); else startRender(); }
  $('#btnRender').onclick = () => toggleRender();
  function startRender() {
    if (S.mode !== 'edit' || modalOpen) return;
    closeMenus();
    S.sim = KF.simulate(S.lv, S.keys);
    S.mode = 'play'; S.playStart = performance.now(); S.playT = 0; S.hitI = 0; S.fx = []; S.endFx = null;
    $('#editor').classList.add('playing');
    updateRenderBtn();
    banner('<i class="rec"></i>렌더 중…');
    setMsg('렌더 중이에요');
    Snd.click();
  }
  function stopRender(silent) {
    if (S.mode !== 'play') return;
    S.ghost = S.sim; S.mode = 'edit';
    $('#editor').classList.remove('playing');
    updateRenderBtn(); banner(''); setFrame(Math.round(S.playT * FPS), true); updateGuide();
    if (!silent) setMsg('렌더를 멈췄어요');
  }
  function finishRender() {
    const sim = S.sim;
    S.ghost = sim; S.mode = 'edit';
    if (sim.status === 'win') S.guide = 0;
    $('#editor').classList.remove('playing');
    updateRenderBtn(); banner('');
    setFrame(Math.round(sim.t * FPS), true);
    if (sim.status === 'win') {
      Snd.win();
      setMsg('렌더 완료! 공이 목표에 도착했어요', 'ok');
      const last = sim.path[sim.path.length - 1];
      S.endFx = { kind: 'win', x: last[1], y: last[2], t0: performance.now() };
      confetti(S.lv.goal.x, S.lv.goal.y);
      setTimeout(showResult, 900);
    } else {
      Snd.fail();
      S.shake = performance.now();
      const last = sim.path[sim.path.length - 1];
      S.endFx = { kind: 'fail', x: last[1], y: last[2], t0: performance.now() };
      setMsg('렌더 실패: ' + sim.reason, 'bad');
      toast(`${sim.reason}. 점선 궤적을 보고 키프레임을 고쳐 보세요`, 'bad', 3400);
      updateGuide();
    }
  }
  function showResult() {
    const lv = S.lv, n = KF.totalKeys(S.keys), par = lv.par;
    const stars = n <= par ? 3 : n <= par + 1 ? 2 : 1;
    const prev = save.stars[lv.id] || 0;
    save.stars[lv.id] = Math.max(prev, stars);
    save.best[lv.id] = save.best[lv.id] == null ? n : Math.min(save.best[lv.id], n);
    persist(); buildLeft();
    const last = S.li === LEVELS.length - 1;
    const c = showModal(`
      <div class="m-top"><span>렌더 대기열</span><span class="tc">${tc(Math.round(S.sim.t * FPS))}</span></div>
      <div class="m-body">
        <div class="rq-name"><span>${pad(S.li + 1)}_${esc(lv.en.replace(/\s+/g, '_'))}.mp4</span><span id="rqPct">0%</span></div>
        <div class="rq-bar" id="rqBar"><i></i></div>
        <h2 class="res-h" id="resH">렌더 완료${n < par ? '<span class="res-badge">기준 돌파!</span>' : ''}</h2>
        <div class="res-stars">${[0, 1, 2].map(() => '<i class="star"></i>').join('')}</div>
        <div class="res-stats">
          <div><small>사용한 키</small><b>${n}</b></div>
          <div><small>기준 키 수</small><b>${par}</b></div>
          <div><small>도착 시간</small><b>${S.sim.t.toFixed(2)}초</b></div>
        </div>
        <div class="m-btns">
          <button class="btn" id="rEdit">다시 편집</button>
          <button class="btn" id="rList">목록</button>
          <button class="btn pri" id="rNext">${last ? '모두 완료!' : '다음 컴포지션 ▶'}</button>
        </div>
      </div>`);
    requestAnimationFrame(() => $('#rqBar').classList.add('go'));
    const t0 = performance.now();
    const pct = () => { const u = clamp((performance.now() - t0) / 900, 0, 1); const e = $('#rqPct'); if (!e) return; e.textContent = Math.round(EZ.inOut(u) * 100) + '%'; if (u < 1) requestAnimationFrame(pct); };
    pct();
    setTimeout(() => { const h = $('#resH'); if (h) h.classList.add('show'); }, 950);
    c.querySelectorAll('.res-stars .star').forEach((s, i) => setTimeout(() => { s.classList.add('pop'); if (i < stars) { s.classList.add('on'); Snd.star(i); } }, 1150 + i * 220));
    $('#rEdit').onclick = () => { Snd.click(); closeModal(); };
    $('#rList').onclick = () => { Snd.click(); closeModal(); go('select'); };
    $('#rNext').onclick = () => {
      Snd.click(); closeModal();
      if (last) { go('select'); setTimeout(() => toast('모든 컴포지션을 완료했어요! 별 세 개에 도전해 보세요', 'ok', 4000), 1500); }
      else go('editor', () => openLevel(S.li + 1));
    };
  }
  function confetti(x, y) {
    for (let i = 0; i < 46; i++) {
      const a = -Math.PI / 2 + (Math.random() - 0.5) * 2.2, sp = 400 + Math.random() * 700;
      S.fx.push({ x, y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, r: 5 + Math.random() * 7, col: PAL[i % PAL.length], life: 0, max: 1.6 + Math.random() * 0.6, sq: Math.random() < 0.5, rot: Math.random() * 6, vr: (Math.random() - 0.5) * 14 });
    }
  }
  function hitFx(x, y, v, col) {
    const n = Math.min(10, 3 + Math.floor(v / 300));
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2, sp = 120 + Math.random() * v * 0.25;
      S.fx.push({ x, y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, r: 3 + Math.random() * 4, col: col || INK, life: 0, max: 0.45, ring: false });
    }
    S.fx.push({ x, y, ring: true, life: 0, max: 0.35, r: 10 + Math.min(30, v / 60), col: col || INK });
  }

  /* =========================================================
     뷰어
     ========================================================= */
  const V = { cv: $('#vcv'), s: 1, ox: 0, oy: 0, d: 1, w: 0, h: 0, drag: null, hover: null };
  const vc = V.cv.getContext('2d');
  function vResize() {
    const r = V.cv.getBoundingClientRect(); if (!r.width) return;
    V.d = Math.min(2, devicePixelRatio || 1); V.w = r.width; V.h = r.height;
    V.cv.width = Math.round(r.width * V.d); V.cv.height = Math.round(r.height * V.d);
    const padd = r.width < 500 ? 8 : 26;
    V.s = Math.min((r.width - padd * 2) / W, (r.height - padd * 2) / H);
    V.ox = (r.width - W * V.s) / 2; V.oy = (r.height - H * V.s) / 2;
    $('#vZoom').textContent = `맞춤 · ${Math.round(V.s * 100)}%`;
  }
  const roV = new ResizeObserver(() => { vResize(); placePlayhead(); });
  roV.observe($('#vStage'));
  const roT = new ResizeObserver(() => placePlayhead());
  roT.observe($('#timeline'));
  window.addEventListener('resize', () => { Title.resize(); vResize(); placePlayhead(); });

  function toComp(e) { const r = V.cv.getBoundingClientRect(); return [(e.clientX - r.left - V.ox) / V.s, (e.clientY - r.top - V.oy) / V.s]; }
  function bounds(o) {
    let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9;
    for (const p of KF.parts(o)) {
      if (p.c) { x0 = Math.min(x0, p.x - p.r); y0 = Math.min(y0, p.y - p.r); x1 = Math.max(x1, p.x + p.r); y1 = Math.max(y1, p.y + p.r); }
      else for (const q of p.p) { x0 = Math.min(x0, q[0]); y0 = Math.min(y0, q[1]); x1 = Math.max(x1, q[0]); y1 = Math.max(y1, q[1]); }
    }
    return [x0, y0, x1, y1];
  }
  function hitMat(px, py) {
    const t = S.f / FPS;
    for (let i = S.lv.mats.length - 1; i >= 0; i--) {
      const m = S.lv.mats[i], T = KF.xform(m, S.keys[m.id], t);
      const L = KF.toLocal(T, px, py), pad2 = 10 / T.k / V.s * 0.6 + 4;
      for (const p of KF.parts(m)) {
        if (p.c) { if (Math.hypot(L[0] - p.x, L[1] - p.y) <= p.r + pad2) return m; continue; }
        const b = [1e9, 1e9, -1e9, -1e9];
        p.p.forEach(q => { b[0] = Math.min(b[0], q[0]); b[1] = Math.min(b[1], q[1]); b[2] = Math.max(b[2], q[0]); b[3] = Math.max(b[3], q[1]); });
        if (L[0] >= b[0] - pad2 && L[0] <= b[2] + pad2 && L[1] >= b[1] - pad2 && L[1] <= b[3] + pad2) {
          if (p.p.length === 4) return m;
          if (inPoly(L, p.p, pad2)) return m;
        }
      }
    }
    return null;
  }
  function inPoly(L, P, padd) {
    for (let i = 0; i < P.length; i++) {
      const a = P[i], b = P[(i + 1) % P.length];
      const ex = b[0] - a[0], ey = b[1] - a[1], el = Math.hypot(ex, ey);
      const side = ((L[0] - a[0]) * ey - (L[1] - a[1]) * ex) / el;
      if (side > padd) return false;
    }
    return true;
  }
  const CURS = { pos: 'move', rot: 'alias', scl: 'nwse-resize' };
  V.cv.addEventListener('pointerdown', e => {
    if (S.mode === 'play' || !S.lv) return;
    Snd.ctx();
    const [px, py] = toComp(e);
    const m = hitMat(px, py);
    if (!m) { if (S.sel) { select(null); } return; }
    if (S.sel !== m.id) { select(m.id); Snd.click(); }
    let prop = S.tool;
    if (!m.props.includes(prop)) {
      if (m.props.length === 1) { prop = m.props[0]; setTool(prop, true); flashTool(prop); }
      else { Snd.err(); toast(`${josa(m.name, '은', '는')} ${PROPS[prop].name}을(를) 바꿀 수 없어요. ${m.props.map(p => PROPS[p].name).join('·')} 도구를 쓰세요`, 'bad'); return; }
    }
    const T = KF.xform(m, S.keys[m.id], S.f / FPS);
    V.drag = { m, prop, sx: px, sy: py, start: curVal(m, prop), cx: T.x, cy: T.y, a0: Math.atan2(py - T.y, px - T.x), d0: Math.max(12, Math.hypot(px - T.x, py - T.y)), moved: false };
    S.pending = true; S.dragging = true;
    V.cv.setPointerCapture(e.pointerId);
  });
  V.cv.addEventListener('pointermove', e => {
    const [px, py] = toComp(e);
    const D = V.drag;
    if (!D) {
      if (S.mode !== 'edit' || !S.lv) return;
      const m = hitMat(px, py);
      let prop = S.tool;
      if (m && !m.props.includes(prop) && m.props.length === 1) prop = m.props[0];
      V.cv.style.cursor = m ? (m.props.includes(prop) ? CURS[prop] : 'not-allowed') : 'default';
      return;
    }
    if (!D.moved && Math.hypot(px - D.sx, py - D.sy) < 2) return;
    D.moved = true;
    let v;
    if (D.prop === 'pos') {
      let dx = px - D.sx, dy = py - D.sy;
      if (e.shiftKey) { if (Math.abs(dx) > Math.abs(dy)) dy = 0; else dx = 0; }
      v = [D.start[0] + dx, D.start[1] + dy];
    } else if (D.prop === 'rot') {
      let da = (Math.atan2(py - D.cy, px - D.cx) - D.a0) * 180 / Math.PI;
      if (da > 180) da -= 360; if (da < -180) da += 360;
      v = D.start + da;
      if (e.shiftKey) v = Math.round(v / 15) * 15;
    } else {
      v = D.start * Math.hypot(px - D.cx, py - D.cy) / D.d0;
      if (e.shiftKey) v = Math.round(v / 10) * 10;
    }
    if (!setProp(D.m.id, D.prop, v) && S.f === 0) { V.drag = null; S.pending = false; S.dragging = false; }
  });
  const endDrag = () => { S.dragging = false; if (S.needProps) renderProps(); if (V.drag) { V.drag = null; S.pending = false; renderTrackKeys(); } };
  V.cv.addEventListener('pointerup', endDrag);
  V.cv.addEventListener('pointercancel', endDrag);

  function pathPos(path, t) {
    if (t <= path[0][0]) return [path[0][1], path[0][2]];
    let lo = 0, hi = path.length - 1;
    if (t >= path[hi][0]) return [path[hi][1], path[hi][2]];
    while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (path[mid][0] <= t) lo = mid; else hi = mid; }
    const a = path[lo], b = path[hi], u = (t - a[0]) / (b[0] - a[0]);
    return [lerp(a[1], b[1], u), lerp(a[2], b[2], u)];
  }

  let lastNow = 0;
  function drawViewer(now) {
    if (!S.lv || !V.w) return;
    const dt = Math.min(0.05, (now - lastNow) / 1000); lastNow = now;
    const c = vc, time = now / 1000;
    // 재생 진행
    if (S.mode === 'play') {
      S.playT = (now - S.playStart) / 1000;
      const sim = S.sim;
      while (S.hitI < sim.hits.length && sim.hits[S.hitI][0] <= S.playT) {
        const h = sim.hits[S.hitI++];
        const p = pathPos(sim.path, h[0]);
        const m = h[2] === 'wall' ? null : mat(h[2]);
        hitFx(p[0], p[1], h[1], m ? m.color : WALL);
        Snd.hit(h[1]);
      }
      const f = Math.min(F(), Math.floor(S.playT * FPS));
      if (f !== S.f) { S.f = f; const tt = tc(f); $('#tlTc').textContent = tt; $('#vTc').textContent = tt; $('#tlFr').textContent = `${f} 프레임`; updatePropVals(); }
      placePlayhead();
      if (S.playT >= sim.t) { S.playT = sim.t; finishRender(); }
    }
    const t = S.mode === 'play' ? S.playT : S.f / FPS;
    c.setTransform(V.d, 0, 0, V.d, 0, 0);
    c.fillStyle = '#17181b'; c.fillRect(0, 0, V.w, V.h);
    let sx = 0, sy = 0;
    if (S.shake && now - S.shake < 400) { const k = 1 - (now - S.shake) / 400; sx = Math.sin(now * 0.09) * 7 * k; sy = Math.cos(now * 0.11) * 4 * k; }
    c.translate(V.ox + sx, V.oy + sy); c.scale(V.s, V.s);
    // 컴포지션 밖에 있는 재료를 희미하게
    c.globalAlpha = 0.18;
    for (const m of S.lv.mats) drawObj(c, m, KF.xform(m, S.keys[m.id], t), m.color);
    c.globalAlpha = 1;
    c.save();
    c.beginPath(); c.rect(0, 0, W, H); c.clip();
    drawScene(c, S.lv, S.keys, t, { time, grid: S.opt.grid, noBall: true });
    const R = S.lv.ball.r || 18;
    // 이전 렌더 궤적
    if (S.mode === 'edit' && S.opt.ghost && S.ghost) {
      const P = S.ghost.path;
      c.fillStyle = 'rgba(30,32,40,0.28)';
      for (let i = 0; i < P.length; i += 3) { c.beginPath(); c.arc(P[i][1], P[i][2], 2.6, 0, 7); c.fill(); }
      if (t > S.lv.ball.t) { const g = pathPos(P, t); drawBallAt(c, S.lv, g[0], g[1], 0.22); }
    }
    // 모션 경로
    if (S.mode === 'edit' && S.opt.path) {
      for (const m of S.lv.mats) {
        const ks = S.keys[m.id].pos; if (!ks || !ks.length) continue;
        const last = ks[ks.length - 1].f, selM = m.id === S.sel;
        c.fillStyle = m.color; c.globalAlpha = selM ? 0.85 : 0.4;
        for (let f = 0; f <= last; f++) {
          const p = KF.evalTrack(ks, [m.x, m.y], f / FPS);
          c.beginPath(); c.arc(p[0], p[1], selM ? 3 : 2.2, 0, 7); c.fill();
        }
        c.globalAlpha = 1;
        for (const k of ks) {
          const on = S.selKey && S.selKey.m === m.id && S.selKey.p === 'pos' && S.selKey.f === k.f;
          c.fillStyle = on ? '#3D8BFF' : INK;
          c.fillRect(k.v[0] - 5, k.v[1] - 5, 10, 10);
        }
      }
      // 선택한 재료의 키프레임 상태 (어니언 스킨)
      if (S.sel) {
        const m = mat(S.sel), fs = new Set();
        for (const p of m.props) (S.keys[m.id][p] || []).forEach(k => fs.add(k.f));
        fs.forEach(f => { if (f !== S.f) drawObj(c, m, KF.xform(m, S.keys[m.id], f / FPS), m.color, 0.16); });
      }
    }
    // 재료는 drawScene에서 그림. 공
    if (S.mode === 'play' || (S.endFx && now - S.endFx.t0 < 1500 && S.endFx.kind === 'win')) {
      const p = pathPos(S.sim.path, t);
      if (S.mode === 'play' || S.endFx) drawBallAt(c, S.lv, p[0], p[1], 1, t < S.lv.ball.t);
    } else {
      drawBallAt(c, S.lv, S.lv.ball.x, S.lv.ball.y, 1, true);
    }
    // 낙하 시간 라벨
    if (S.mode === 'edit') {
      c.font = '600 16px "IBM Plex Sans KR", sans-serif'; c.textAlign = 'left';
      c.fillStyle = 'rgba(30,32,40,0.55)';
      c.fillText(`${S.lv.ball.t}초에 낙하`, S.lv.ball.x + R + 18, S.lv.ball.y + 6);
    }
    // 결과 표시
    if (S.endFx && S.mode === 'edit') {
      const k = clamp((now - S.endFx.t0) / 400, 0, 1), e = EZ.outBack(k);
      if (S.endFx.kind === 'fail') {
        c.save(); c.translate(S.endFx.x, S.endFx.y); c.rotate(Math.PI / 4); c.scale(e, e);
        c.fillStyle = '#FF4646'; rr(c, -18, -4, 36, 8, 4); c.fill(); rr(c, -4, -18, 8, 36, 4); c.fill();
        c.restore();
      } else {
        const g = S.lv.goal, u = clamp((now - S.endFx.t0) / 900, 0, 1);
        for (let i = 0; i < 3; i++) {
          const uu = clamp(u * 1.4 - i * 0.18, 0, 1); if (uu <= 0 || uu >= 1) continue;
          const rad = 20 + EZ.outCubic(uu) * 160;
          c.fillStyle = `rgba(24,182,122,${0.35 * (1 - uu)})`;
          c.beginPath(); c.arc(g.x, g.y, rad, 0, 7); c.arc(g.x, g.y, rad * 0.8, 0, 7, true); c.fill();
        }
      }
    }
    // 이펙트
    for (const p of S.fx) {
      p.life += dt;
      const a = 1 - p.life / p.max; if (a <= 0) continue;
      if (p.ring) {
        const rad = p.r + EZ.outCubic(p.life / p.max) * 30;
        c.globalAlpha = a * 0.5; c.fillStyle = p.col;
        c.beginPath(); c.arc(p.x, p.y, rad, 0, 7); c.arc(p.x, p.y, Math.max(0, rad - 4), 0, 7, true); c.fill();
        continue;
      }
      p.vy += 1500 * dt; p.vx *= 0.99; p.x += p.vx * dt; p.y += p.vy * dt;
      c.globalAlpha = Math.min(1, a * 1.5); c.fillStyle = p.col;
      if (p.sq) { p.rot += p.vr * dt; c.save(); c.translate(p.x, p.y); c.rotate(p.rot); c.fillRect(-p.r / 2, -p.r / 4, p.r, p.r / 2); c.restore(); }
      else { c.beginPath(); c.arc(p.x, p.y, p.r * (p.max < 1 ? a : 1) * 0.6, 0, 7); c.fill(); }
    }
    c.globalAlpha = 1;
    S.fx = S.fx.filter(p => p.life < p.max);
    c.restore();
    // 선택 기즈모 (UI)
    if (S.sel && S.mode === 'edit') {
      const m = mat(S.sel), T = KF.xform(m, S.keys[m.id], t), b = bounds(m);
      const lw = 1.5 / V.s;
      c.save(); c.translate(T.x, T.y); c.rotate(T.a);
      const k = T.k, x0 = b[0] * k - 6 / V.s, y0 = b[1] * k - 6 / V.s, x1 = b[2] * k + 6 / V.s, y1 = b[3] * k + 6 / V.s;
      c.fillStyle = '#3D8BFF';
      c.fillRect(x0, y0, x1 - x0, lw); c.fillRect(x0, y1 - lw, x1 - x0, lw); c.fillRect(x0, y0, lw, y1 - y0); c.fillRect(x1 - lw, y0, lw, y1 - y0);
      const hs = 7 / V.s;
      for (const [hx, hy] of [[x0, y0], [x1, y0], [x0, y1], [x1, y1]]) { c.fillStyle = '#3D8BFF'; c.fillRect(hx - hs / 2, hy - hs / 2, hs, hs); c.fillStyle = '#fff'; c.fillRect(hx - hs / 2 + lw, hy - hs / 2 + lw, hs - lw * 2, hs - lw * 2); }
      c.rotate(-T.a);
      c.fillStyle = '#3D8BFF';
      const ar = 9 / V.s;
      c.fillRect(-ar, -lw / 2, ar * 2, lw); c.fillRect(-lw / 2, -ar, lw, ar * 2);
      c.beginPath(); c.arc(0, 0, 4 / V.s, 0, 7); c.arc(0, 0, 2.2 / V.s, 0, 7, true); c.fill();
      if (S.tool === 'rot' && m.props.includes('rot')) {
        const rad = Math.max(x1 - x0, y1 - y0) / 2 + 18 / V.s;
        c.globalAlpha = 0.5;
        c.beginPath(); c.arc(0, 0, rad, 0, 7); c.arc(0, 0, rad - lw, 0, 7, true); c.fill();
        c.globalAlpha = 1;
      }
      c.restore();
    }
  }

  /* =========================================================
     편집기 버튼 / 키보드
     ========================================================= */
  $('#editor').addEventListener('click', e => {
    const b = e.target.closest('[data-act]'); if (!b) return;
    if (b.dataset.act === 'home') { Snd.click(); go('select'); }
    if (b.dataset.act === 'sound') toggleSound();
  });
  document.addEventListener('keydown', e => {
    if (e.target.tagName === 'INPUT' && e.target.type !== 'checkbox') return;
    const k = e.key, ctrl = e.ctrlKey || e.metaKey;
    if (modalOpen) {
      if (k === 'Escape') closeModal();
      if ((k === 'Enter' || k === ' ') && $('#rNext')) { e.preventDefault(); $('#rNext').click(); }
      return;
    }
    if (screen === 'title') {
      if (k === 'Enter' || k === ' ') { e.preventDefault(); if (!Title.done) Title.skip(); else $('#tStart').click(); }
      return;
    }
    if (screen === 'select') { if (k === 'Escape') { go('title'); } return; }
    if (screen !== 'editor' || busy) return;
    if (k === 'Escape') { if ($('.menu.open')) closeMenus(); else go('select'); return; }
    if (k === ' ') { e.preventDefault(); toggleRender(); return; }
    if (ctrl && (k === 'z' || k === 'Z')) { e.preventDefault(); if (e.shiftKey) redo(); else undo(); return; }
    if (ctrl && (k === 'y' || k === 'Y')) { e.preventDefault(); redo(); return; }
    if (ctrl) return;
    if (k === 'F9') { e.preventDefault(); setEase(e.shiftKey && (e.ctrlKey || e.metaKey) ? 'out' : e.shiftKey ? 'in' : 'ease'); return; }
    if (S.mode === 'play') return;
    const lk = k.toLowerCase();
    if (lk === 'v') setTool('pos');
    else if (lk === 'w' || lk === 'r') setTool('rot');
    else if (lk === 's') setTool('scl');
    else if (k === 'ArrowRight') { e.preventDefault(); setFrame(S.f + (e.shiftKey ? 10 : 1)); }
    else if (k === 'ArrowLeft') { e.preventDefault(); setFrame(S.f - (e.shiftKey ? 10 : 1)); }
    else if (k === 'Home') setFrame(0);
    else if (k === 'End') setFrame(F());
    else if (lk === 'j') jumpKey(-1);
    else if (lk === 'k') jumpKey(1);
    else if (k === 'Delete' || k === 'Backspace') { e.preventDefault(); deleteSelKey(); }
    else if (k >= '1' && k <= '4') setEase(['linear', 'ease', 'in', 'out'][+k - 1]);
    else if (lk === 'h') showHint();
    else if (k === '?') showHelp();
    else if (k === 'Tab') { e.preventDefault(); const ms = S.lv.mats; const i = ms.findIndex(m => m.id === S.sel); select(ms[(i + 1 + ms.length) % ms.length].id); Snd.click(); }
  });

  /* ---------- 루프 ---------- */
  function loop(now) {
    requestAnimationFrame(loop);
    if (screen === 'title' || busy) Title.draw(now);
    if (screen === 'editor') { drawViewer(now); Graph.draw(now); }
  }
  Title.start(true);
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(() => Title.resize());
  requestAnimationFrame(loop);
  window.__KEYFALL = { S, openLevel, go, LEVELS, setKeys: k => { pushUndo(); for (const m in k) S.keys[m] = clone(k[m]); keysChanged(); } };
}
