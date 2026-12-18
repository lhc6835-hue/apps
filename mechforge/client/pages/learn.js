// Learning course: chapters of missions. A mission opens when the one before it is cleared.
import { h, icon, toast } from '../ui.js';
import { topbar } from '../components.js';
import { lessons, pullLessons } from '../store.js';
import { MISSIONS, CHAPTERS, findMission, borrowedParts } from '../../shared/missions.js';
import { robotThumbnail } from '../robot3d.js';
import { renderEditor } from './editor.js';

const unlocked = (i, done) => i === 0 || !!done[MISSIONS[i - 1].id]?.cleared;

export function renderLearn(root, id, query, cleanup) {
  const done = lessons();
  if (id) {
    const m = findMission(id);
    const i = MISSIONS.indexOf(m);
    if (!m) { location.hash = '#/learn'; return; }
    if (!unlocked(i, done)) { toast('앞 미션을 먼저 끝내 주세요.'); location.hash = '#/learn'; return; }
    return renderEditor(root, null, query, cleanup, { mission: m });
  }
  pullLessons().then((changed) => { if (changed && !cleanup.dead && location.hash.replace(/^#/, '') === '/learn') renderLearn(root, null, query, cleanup); }).catch(() => {});
  const cleared = MISSIONS.filter((m) => done[m.id]?.cleared).length;
  const stars = MISSIONS.reduce((a, m) => a + (done[m.id]?.stars || 0), 0);
  const nextIdx = MISSIONS.findIndex((m, i) => unlocked(i, done) && !done[m.id]?.cleared);
  const next = MISSIONS[nextIdx];

  root.replaceChildren(topbar(), h('main', { class: 'learn' },
    h('div', { class: 'learn-head' },
      h('div', {},
        h('h1', {}, '학습 코스'),
        h('p', { class: 'muted' }, '미션마다 정해진 상대가 있어요. 블록을 고치면 오른쪽 미리보기가 바로 다시 싸우고, 모든 판을 이기면 다음 미션이 열려요. 블록을 적게 쓰거나 빨리 이기면 별을 더 받아요.')),
      h('div', { class: 'learn-progress' },
        h('div', { class: 'lp-num' }, h('b', {}, `${cleared}`), h('span', {}, ` / ${MISSIONS.length} 완료`)),
        h('div', { class: 'bar' }, h('i', { style: { width: (cleared / MISSIONS.length) * 100 + '%' } })),
        h('div', { class: 'lp-stars' }, `★ ${stars} / ${MISSIONS.length * 3}`),
        next ? h('a', { class: 'btn primary', href: '#/learn/' + next.id }, icon('play', 14), cleared ? `이어서: ${next.title}` : '첫 미션 시작') : h('span', { class: 'muted small' }, '모든 미션을 끝냈어요!'))),
    ...CHAPTERS.map((c) => h('section', { class: 'chapter' },
      h('div', { class: 'ch-head' }, h('h2', {}, c.title), h('p', { class: 'muted' }, c.desc)),
      h('div', { class: 'mission-grid' }, ...MISSIONS.filter((m) => m.chapter === c.id).map((m) => {
        const i = MISSIONS.indexOf(m), st = done[m.id] || {}, open = unlocked(i, done);
        const cls = 'mission-card' + (st.cleared ? ' done' : '') + (open ? '' : ' locked') + (i === nextIdx ? ' next' : '');
        return h(open ? 'a' : 'div', { class: cls, href: open ? '#/learn/' + m.id : undefined },
          h('div', { class: 'mc-top' },
            h('span', { class: 'mc-no' }, String(i + 1).padStart(2, '0')),
            borrowedParts(m).length ? h('span', { class: 'mc-trial', title: borrowedParts(m).map((p) => p.name).join(', ') + ' 체험' }, '상점 부품 체험') : null,
            h('span', { class: 'mc-stars' }, ...[0, 1, 2].map((k) => h('i', { class: k < (st.stars || 0) ? 'on' : '' }, '★')))),
          h('div', { class: 'mc-body' },
            h('div', {}, h('b', {}, m.title), h('p', {}, m.brief)),
            h('img', { src: robotThumbnail(m.target.parts, m.target.colors, 120), alt: '', title: '상대: ' + m.target.name })),
          h('div', { class: 'mc-foot' },
            h('span', {}, '상대 ', h('b', {}, m.target.name)),
            open ? h('span', { class: 'mc-go' }, st.cleared ? '다시 하기' : '도전', icon('play', 12)) : h('span', { class: 'mc-lock' }, '잠김')));
      })))),
    h('p', { class: 'muted small learn-foot' }, '진행 상황은 내 계정에 저장돼서 다른 기기에서도 이어 할 수 있어요.')));
}
