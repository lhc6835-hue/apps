// Shared pieces: top bar with account menu, robot cards, badges.
import { canFullscreen, isFull, toggleFull, onFullChange } from './fullscreen.js';
import { h, icon, logo, modal, toast } from './ui.js';
import { profile, setNick, tierOf, BADGES } from './store.js';
import { auth, useAccountCode, ensureSession, login, applyLogin, register, logout, changePassword } from './api.js';
import { ask } from './widgets.js';
import { robotThumbnail } from './robot3d.js';
import { PARTS } from '../shared/parts.js';
import { audioPrefs, setAudio, onAudioChange } from './audio.js';
import { creditChip } from './wallet.js';

export function badgeEl(key, small) {
  const b = BADGES[key];
  if (!b) return null;
  return h('span', { class: 'badge solid' + (small ? ' sm' : ''), style: { background: b.color, borderColor: b.color, color: b.ink } }, key === 'staff' ? icon('star', 11) : null, b.label);
}

export function ratingChip(r) {
  if (r.placing) return h('span', { class: 'rating placing' }, `배치 ${r.games}/5`);
  const t = tierOf(r.rating || 0);
  return h('span', { class: 'rating', style: { color: t.color } }, t.name, ' ', h('b', {}, String(r.rating)));
}

export function robotCard(r) {
  const go = () => (location.hash = '#/robot/' + encodeURIComponent(r.id));
  const badges = r.badges || [];
  return h('article', { class: 'card', tabindex: 0, onclick: go, onkeydown: (e) => e.key === 'Enter' && go() },
    h('div', { class: 'card-img', style: { '--glow': r.colors?.main || '#3fe0b5' } },
      h('img', { src: robotThumbnail(r.parts, r.colors), alt: '', loading: 'lazy' }),
      h('div', { class: 'card-badges' }, ...badges.slice(0, 2).map((b) => badgeEl(b, true))),
      ratingChip(r)),
    h('div', { class: 'card-body' },
      h('h3', {}, r.name),
      h('div', { class: 'maker' }, r.official ? h('span', { class: 'official' }, '공식') : null, r.maker),
      h('p', { class: 'desc' }, r.desc || '소개가 없어요.'),
      h('div', { class: 'card-foot' },
        h('span', { class: 'parts' }, `${PARTS.weapon[r.parts.weapon]?.name} · ${PARTS.mobility[r.parts.mobility]?.name}`),
        h('span', { class: 'counts' }, h('span', { class: r.liked ? 'liked' : '' }, '♥ ', String(r.likes || 0)), h('span', {}, icon('swords', 12), ' ', String(r.plays || 0))))),
    h('button', { class: 'card-cta', onclick: (e) => { e.stopPropagation(); go(); } }, icon('swords', 15), '도전'));
}

export function topbar() {
  const me = profile();
  const nick = h('button', { class: 'nick' + (me.username ? '' : ' guest'), title: '내 계정', onclick: () => accountMenu() }, h('span', { class: 'avatar' }, me.nick.slice(0, 1)), h('span', { class: 'nick-name' }, me.nick));
  const loginBtn = me.username ? null : h('button', { class: 'btn small login-btn', onclick: () => accountMenu('login') }, '로그인');
  return h('header', { class: 'topbar' },
    logo(),
    h('nav', {},
      h('a', { href: '#/' }, '갤러리'),
      h('a', { href: '#/ranking' }, '랭킹'),
      h('a', { href: '#/learn' }, '학습'),
      h('a', { href: '#/live' }, '실시간 대전'),
      h('a', { href: '#/tournaments' }, '대회'),
      h('a', { href: '#/shop' }, '상점'),
      auth.adminKey || me.admin ? h('a', { href: '#/admin', class: 'admin-link' }, '개발자 콘솔') : null),
    h('div', { class: 'spacer' }),
    creditChip(),
    audioToggles(),
    loginBtn,
    nick);
}

// music and sound effect switches, kept in sync wherever they appear
export function audioToggles() {
  const mk = (k, ic, label) => {
    const b = h('button', { class: 'snd-btn', title: label, 'aria-label': label, onclick: (e) => { e.stopPropagation(); setAudio(k, !audioPrefs()[k]); } }, icon(ic, 16));
    const sync = () => { const on = audioPrefs()[k]; b.classList.toggle('off', !on); b.title = `${label} ${on ? '끄기' : '켜기'}`; };
    sync(); const off = onAudioChange(() => { if (!b.isConnected) return off(); sync(); });
    return b;
  };
  let fs = null;
  if (canFullscreen) {
    fs = h('button', { class: 'snd-btn fs-btn', onclick: (e) => { e.stopPropagation(); toggleFull(); } });
    const sync = (on) => { fs.replaceChildren(icon(on ? 'shrink' : 'expand', 16)); fs.title = on ? '전체화면 끝내기' : '전체화면'; fs.setAttribute('aria-label', fs.title); };
    sync(isFull()); const off = onFullChange((on) => { if (!fs.isConnected) return off(); sync(on); });
  }
  return h('div', { class: 'snd' }, mk('music', 'music', '음악'), mk('sfx', 'speaker', '효과음'), fs);
}

// The account window. Guests can log in or sign up (signing up keeps everything
// this guest made); members can change their nickname or password and log out.
export function accountMenu(tab) {
  const me = profile();
  if (me.username) return memberPanel(me);
  return guestPanel(tab === 'register' ? 'register' : 'login');
}

const field = (label, input, note) => h('label', { class: 'field' }, label, input, note ? h('span', { class: 'muted small' }, note) : null);
const pw = (ph) => h('input', { class: 'search', type: 'password', placeholder: ph, maxlength: 64, autocomplete: 'current-password' });

function guestPanel(start) {
  const me = profile();
  const tabs = h('div', { class: 'auth-tabs' });
  const pane = h('div', { class: 'auth-pane' });
  const body = h('div', { class: 'account' },
    h('p', { class: 'auth-lead' }, '지금은 ', h('b', {}, '게스트'), '로 플레이하고 있어요. 가입하면 지금까지 만든 로봇, 크레딧, 학습 기록이 그대로 계정에 남고, 어느 기기에서든 로그인해서 이어 할 수 있어요.'),
    tabs, pane,
    h('details', { class: 'guest-more' }, h('summary', {}, '게스트 설정'), guestTools(me)),
    h('a', { class: 'dev-link', href: '#/admin', onclick: () => m.close() }, '개발자 콘솔'));
  const m = modal('내 계정', body);
  const show = (which) => {
    tabs.replaceChildren(
      h('button', { class: 'auth-tab' + (which === 'login' ? ' on' : ''), onclick: () => show('login') }, '로그인'),
      h('button', { class: 'auth-tab' + (which === 'register' ? ' on' : ''), onclick: () => show('register') }, '가입하기'));
    pane.replaceChildren(which === 'login' ? loginForm(m) : registerForm(m, me));
    pane.querySelector('input')?.focus();
  };
  show(start);
  ensureSession().catch(() => {});
  return m;
}

function loginForm(m) {
  const id = h('input', { class: 'search', placeholder: '아이디', maxlength: 16, autocomplete: 'username', autocapitalize: 'off', spellcheck: false });
  const pass = pw('비밀번호');
  const btn = h('button', { class: 'btn primary wide', type: 'submit' }, '로그인');
  const go = async (e) => {
    e.preventDefault();
    if (!id.value.trim() || !pass.value) return toast('아이디와 비밀번호를 입력해 주세요.', 'bad');
    btn.disabled = true;
    try {
      const d = await login(id.value.trim(), pass.value);
      if (d.left) {
        const what = [d.left.robots && `올린 로봇 ${d.left.robots}개`, d.left.lessons && `미션 기록 ${d.left.lessons}개`, d.left.items && `산 아이템 ${d.left.items}개`].filter(Boolean).join(', ');
        const code = auth.token;
        const okGo = await ask(`이 브라우저의 게스트 기록(${what})은 로그인한 계정으로 옮겨지지 않아요. 게스트 계정 코드를 복사해 두면 나중에 다시 들어갈 수 있어요.`, { title: '게스트 기록', ok: '코드 복사하고 로그인' });
        if (!okGo) { btn.disabled = false; return; }
        await navigator.clipboard?.writeText(code).catch(() => {});
      }
      applyLogin(d);
      toast(`${d.user.nick}님, 어서 오세요.`);
      m.close(); location.reload();
    } catch (err) { toast(err.message, 'bad'); btn.disabled = false; }
  };
  return h('form', { class: 'auth-form', onsubmit: go },
    field('아이디', id), field('비밀번호', pass), btn);
}

function registerForm(m, me) {
  const id = h('input', { class: 'search', placeholder: '영문 소문자, 숫자, _ 4~16자', maxlength: 16, autocomplete: 'username', autocapitalize: 'off', spellcheck: false });
  const nick = h('input', { class: 'search', value: me.nick, maxlength: 16 });
  const pass = pw('6자 이상'); pass.autocomplete = 'new-password';
  const pass2 = pw('한 번 더'); pass2.autocomplete = 'new-password';
  const btn = h('button', { class: 'btn primary wide', type: 'submit' }, '가입하기');
  id.addEventListener('input', () => { id.value = id.value.toLowerCase().replace(/[^a-z0-9_]/g, ''); });
  const go = async (e) => {
    e.preventDefault();
    if (!/^[a-z0-9_]{4,16}$/.test(id.value)) return toast('아이디는 영문 소문자, 숫자, 밑줄(_)로 4~16자예요.', 'bad');
    if (pass.value.length < 6) return toast('비밀번호는 6자 이상으로 정해 주세요.', 'bad');
    if (pass.value !== pass2.value) return toast('비밀번호 두 칸이 서로 달라요.', 'bad');
    btn.disabled = true;
    try {
      const u = await register(id.value, pass.value, nick.value.trim());
      toast(`가입했어요. 이제 ${u.username} 아이디로 로그인할 수 있어요.`);
      m.close(); location.reload();
    } catch (err) { toast(err.message, 'bad'); btn.disabled = false; }
  };
  return h('form', { class: 'auth-form', onsubmit: go },
    field('아이디', id, '로그인할 때 쓰는 이름이에요. 나중에 바꿀 수 없어요.'),
    field('닉네임', nick, '갤러리와 대전에서 보이는 이름이에요.'),
    field('비밀번호', pass), field('비밀번호 확인', pass2),
    btn,
    h('p', { class: 'muted small' }, '이 브라우저에서 게스트로 한 기록이 이 계정으로 그대로 이어져요.'));
}

function nickRow(me, m) {
  const nickIn = h('input', { class: 'search', value: me.nick, maxlength: 16 });
  return h('label', { class: 'field' }, '닉네임', h('div', { class: 'row' }, nickIn, h('button', { class: 'btn', onclick: async () => {
    try { await setNick(nickIn.value.trim()); toast('닉네임을 바꿨어요.'); m?.close(); location.reload(); } catch (e) { toast(e.message, 'bad'); }
  } }, '저장')));
}

function guestTools(me) {
  const codeIn = h('input', { class: 'search', placeholder: '다른 기기의 계정 코드' });
  const code = auth.token;
  return h('div', { class: 'account' },
    nickRow(me),
    h('div', { class: 'field' }, '게스트 계정 코드',
      h('p', { class: 'muted small' }, '가입하지 않고 다른 기기에서 이어 할 때 쓰는 코드예요. 비밀번호처럼 남에게 알려 주지 마세요.'),
      h('div', { class: 'row' }, h('code', { class: 'code' }, code ? code.slice(0, 6) + '•'.repeat(10) : '아직 없음'),
        code ? h('button', { class: 'btn', onclick: async () => { await navigator.clipboard?.writeText(code); toast('계정 코드를 복사했어요.'); } }, '복사') : null)),
    h('label', { class: 'field' }, '다른 계정 코드로 들어가기', h('div', { class: 'row' }, codeIn, h('button', { class: 'btn', onclick: async () => {
      if (!codeIn.value.trim()) return;
      try { const u = await useAccountCode(codeIn.value); toast(`${u.nick} 계정으로 들어왔어요.`); location.reload(); } catch (e) { toast(e.message, 'bad'); }
    } }, '들어가기'))),
    h('p', { class: 'muted small' }, '내 로봇 초안은 이 브라우저에 저장돼요. 갤러리에 올린 로봇은 계정에 남아요.'));
}

function memberPanel(me) {
  const old = pw('지금 비밀번호'), next = pw('새 비밀번호 (6자 이상)'), next2 = pw('새 비밀번호 한 번 더');
  next.autocomplete = next2.autocomplete = 'new-password';
  const body = h('div', { class: 'account' },
    h('div', { class: 'member-head' }, h('span', { class: 'avatar big' }, me.nick.slice(0, 1)), h('div', {}, h('b', {}, me.nick), h('span', { class: 'muted' }, '아이디 ', me.username))),
    nickRow(me, null),
    h('details', { class: 'guest-more' }, h('summary', {}, '비밀번호 바꾸기'),
      h('form', { class: 'auth-form', onsubmit: async (e) => {
        e.preventDefault();
        if (next.value.length < 6) return toast('새 비밀번호는 6자 이상이에요.', 'bad');
        if (next.value !== next2.value) return toast('새 비밀번호 두 칸이 서로 달라요.', 'bad');
        try { await changePassword(old.value, next.value); toast('비밀번호를 바꿨어요. 다른 기기에서는 다시 로그인해야 해요.'); old.value = next.value = next2.value = ''; } catch (err) { toast(err.message, 'bad'); }
      } }, field('지금 비밀번호', old), field('새 비밀번호', next), field('새 비밀번호 확인', next2), h('button', { class: 'btn', type: 'submit' }, '바꾸기'))),
    h('div', { class: 'row-btns end' },
      h('button', { class: 'btn ghost', onclick: async () => {
        if (!(await ask('이 기기에서 로그아웃할까요? 다시 로그인하면 기록은 그대로예요.', { title: '로그아웃', ok: '로그아웃' }))) return;
        await logout(); toast('로그아웃했어요.'); location.reload();
      } }, '로그아웃')),
    h('a', { class: 'dev-link', href: '#/admin', onclick: () => m.close() }, '개발자 콘솔'));
  const m = modal('내 계정', body);
  return m;
}
