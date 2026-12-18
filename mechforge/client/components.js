// Shared pieces: top bar with account menu, robot cards, badges.
import { canFullscreen, isFull, toggleFull, onFullChange } from './fullscreen.js';
import { h, icon, logo, modal, toast } from './ui.js';
import { profile, setNick, tierOf, BADGES } from './store.js';
import { auth, useAccountCode, ensureSession } from './api.js';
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
  const nick = h('button', { class: 'nick', title: '내 계정', onclick: accountMenu }, h('span', { class: 'avatar' }, me.nick.slice(0, 1)), h('span', { class: 'nick-name' }, me.nick));
  return h('header', { class: 'topbar' },
    logo(),
    h('nav', {},
      h('a', { href: '#/' }, '갤러리'),
      h('a', { href: '#/ranking' }, '랭킹'),
      h('a', { href: '#/learn' }, '학습'),
      h('a', { href: '#/tournaments' }, '대회'),
      h('a', { href: '#/shop' }, '상점'),
      auth.adminKey ? h('a', { href: '#/admin', class: 'admin-link' }, '개발자 콘솔') : null),
    h('div', { class: 'spacer' }),
    creditChip(),
    audioToggles(),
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

function accountMenu() {
  const me = profile();
  const nickIn = h('input', { class: 'search', value: me.nick, maxlength: 16 });
  const codeIn = h('input', { class: 'search', placeholder: '다른 기기의 계정 코드' });
  const code = auth.token;
  const m = modal('내 계정', h('div', { class: 'account' },
    h('label', { class: 'field' }, '닉네임', h('div', { class: 'row' }, nickIn, h('button', { class: 'btn', onclick: async () => {
      try { await setNick(nickIn.value.trim()); toast('닉네임을 바꿨어요.'); m.close(); location.reload(); } catch (e) { toast(e.message, 'bad'); }
    } }, '저장'))),
    h('div', { class: 'field' }, '계정 코드',
      h('p', { class: 'muted small' }, '이 코드로 다른 기기에서도 같은 계정을 쓸 수 있어요. 비밀번호처럼 남에게 알려 주지 마세요.'),
      h('div', { class: 'row' }, h('code', { class: 'code' }, code ? code.slice(0, 6) + '•'.repeat(10) : '아직 없음'),
        code ? h('button', { class: 'btn', onclick: async () => { await navigator.clipboard?.writeText(code); toast('계정 코드를 복사했어요.'); } }, '복사') : null)),
    h('label', { class: 'field' }, '다른 계정 코드로 들어가기', h('div', { class: 'row' }, codeIn, h('button', { class: 'btn', onclick: async () => {
      if (!codeIn.value.trim()) return;
      try { const u = await useAccountCode(codeIn.value); toast(`${u.nick} 계정으로 들어왔어요.`); m.close(); location.reload(); } catch (e) { toast(e.message, 'bad'); }
    } }, '들어가기'))),
    h('p', { class: 'muted small' }, '내 로봇 초안은 이 브라우저에 저장돼요. 갤러리에 올린 로봇은 계정에 남아요.'),
    h('a', { class: 'dev-link', href: '#/admin', onclick: () => m.close() }, '개발자 콘솔')));
  ensureSession().catch(() => {});
}
