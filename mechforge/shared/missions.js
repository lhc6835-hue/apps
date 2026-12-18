// Learning course: each mission is a fixed opponent, a fixed map and a few
// seeds. Win every seed to clear it. Two extra stars reward short programs
// and fast wins, so experts have something to chase too.
import { program } from './build.js';
import { OFFICIAL_ROBOTS } from './bots.js';

const off = (id) => OFFICIAL_ROBOTS.find((r) => r.id === id);
const COURSE = 'MECHFORGE 훈련소';

// blocks a mission's toolbox may show, from small to large
const BASIC = ['mf_on_tick', 'mf_fire', 'mf_aim_enemy'];
const SEE = [...BASIC, 'controls_if', 'mf_b_enemy_visible', 'mf_turret_turn'];
const MOVE = [...SEE, 'mf_move', 'mf_turn', 'mf_face_enemy', 'mf_stop', 'mf_s_enemy_dist', 'mf_s_wall_dist', 'logic_compare', 'math_number'];
const REACT = [...MOVE, 'mf_guard', 'mf_strafe', 'mf_b_bullet_coming', 'mf_s_bullet_dir', 'mf_b_overheated', 'mf_s_heat', 'mf_b_can_fire', 'logic_operation', 'logic_negate', 'mf_on_start', 'mf_say'];
const ALL = null; // everything

export const CHAPTERS = [
  { id: 'c1', title: '첫 기동', desc: '이벤트, 발사, 조건. 로봇이 스스로 움직이게 만드는 가장 작은 단위부터 시작해요.' },
  { id: 'c2', title: '판단과 반응', desc: '거리, 탄환, 열. 센서 값을 비교해 상황마다 다르게 행동하게 해요.' },
  { id: 'c3', title: '전략 설계', desc: '상태 머신, 예측, 기억. 공식 로봇을 이기는 진짜 전략을 짜요.' },
];

const T = (id, name, parts, colors, prog, desc) => ({ id, name, maker: COURSE, parts, colors, program: prog, desc });

export const MISSIONS = [
  {
    id: 'm1', chapter: 'c1', title: '첫 발사',
    brief: '허수아비는 정면에서 제자리를 돌기만 해요. "계속 반복하기" 아래에 블록을 끼우면 1초에 20번씩 실행돼요. 쏘는 블록 하나로 시작해 보세요.',
    goals: ['"계속 반복하기" 아래에 "발사"를 끼워요.'],
    hints: ['"무기" 칸 맨 위 블록이 "발사"예요.', '포탑이 적을 향하지 않을 때는 "포탑을 적에게 조준"을 "발사" 위에 넣어요.'],
    learn: '이벤트 블록 아래 블록은 위에서부터 순서대로 실행돼요. "계속 반복하기"는 1초에 20번 되풀이돼요.',
    parts: { chassis: 'std', mobility: 'wheels', cpu: 'basic', sensor: 'camera', weapon: 'gun', module: 'none' },
    target: off('off-dummy'), map: 'plain', seeds: [11, 12],
    allow: BASIC, par: { blocks: 2, sec: 12 },
    start: program(({ ev }) => [ev('tick')]),
  },
  {
    id: 'm2', chapter: 'c1', title: '움직이는 과녁',
    brief: '떠돌이는 경기장을 돌아다녀요. 시야에서 사라지면 조준이 먹히지 않아요. 보일 때만 쏘고, 안 보이면 포탑을 돌려 찾아보세요.',
    goals: ['"만약 ~ 아니면" 블록으로 보일 때와 안 보일 때를 나눠요.'],
    hints: ['"적이 보이는가?"는 센서 칸에 있어요.', '안 보일 때는 "포탑을 오른쪽으로 10° 돌리기"로 주변을 훑어요.'],
    learn: '조건 블록은 육각형이에요. 참이면 위쪽, 거짓이면 "아니면" 쪽을 실행해요.',
    parts: { chassis: 'std', mobility: 'wheels', cpu: 'basic', sensor: 'camera', weapon: 'gun', module: 'none' },
    target: T('mt-wander', '떠돌이', { chassis: 'light', mobility: 'wheels', cpu: 'basic', sensor: 'camera', weapon: 'gun', module: 'none' }, { main: '#9aa7b8', sub: '#3a4250', glow: '#e3ecff' },
      program(({ ev, iff, s, cmp, fwd, turn }) => [ev('tick', fwd(90), iff(cmp('<', s('wall_dist'), 80), turn('right', 70)))]), '쏘지 않고 벽을 피해 돌아다녀요.'),
    map: 'plain', seeds: [21, 22, 23],
    allow: SEE, par: { blocks: 7, sec: 25 },
    start: program(({ ev, fire }) => [ev('tick', fire())]),
    require: [{ type: 'controls_if', label: '"만약" 블록 사용' }],
  },
  {
    id: 'm3', chapter: 'c1', title: '다가가기',
    brief: '이번 로봇은 광각 카메라라 멀리 못 봐요. 과녁은 시야 밖에 있어요. 앞으로 움직여서 거리를 좁혀 보세요.',
    goals: ['보이지 않을 때 앞으로 이동해요.', '벽에 가까워지면 몸체를 돌려요.'],
    hints: ['"앞쪽 벽까지 거리"가 80보다 작으면 돌게 하세요.', '보일 때는 "적 쪽으로 몸 돌리기"도 함께 쓰면 놓치지 않아요.'],
    learn: '비교 블록으로 숫자 센서를 조건으로 바꿀 수 있어요. 센서 값은 오른쪽 관찰 탭에서 실시간으로 보여요.',
    parts: { chassis: 'std', mobility: 'wheels', cpu: 'basic', sensor: 'wide', weapon: 'gun', module: 'none' },
    target: T('mt-post', '기둥 표적', { chassis: 'heavy', mobility: 'treads', cpu: 'basic', sensor: 'camera', weapon: 'gun', module: 'none' }, { main: '#b0895a', sub: '#4a3720', glow: '#ffd9a0' },
      program(({ ev, stop }) => [ev('tick', stop())]), '움직이지도 쏘지도 않지만 튼튼해요.'),
    map: 'pillars', seeds: [31, 32],
    allow: MOVE, par: { blocks: 12, sec: 40 },
    start: program(({ ev, iff, b, aim, fire }) => [ev('tick', iff(b('enemy_visible'), [aim(), fire()]))]),
  },
  {
    id: 'm4', chapter: 'c2', title: '거리 재기',
    brief: '직진이는 보이면 곧장 달려들어 코앞에서 쏴요. 가만히 서서 맞붙으면 비기거나 져요. 적이 너무 가까워지면 물러나면서 쏘세요.',
    goals: ['"적 거리"를 비교해서 가까우면 뒤로 물러나요.', '직진이를 이겨요.'],
    hints: ['"적 거리"가 160보다 작으면 "뒤로 100% 속도로 이동"을 해 보세요.', '보일 때 "적 쪽으로 몸 돌리기"를 하면 뒤로 물러나도 계속 적을 보고 있어요.'],
    learn: '같은 상황이라도 숫자 하나(거리 기준)를 바꾸면 전혀 다른 로봇이 돼요. 기준을 바꿔 가며 미리보기를 확인해 보세요.',
    parts: { chassis: 'std', mobility: 'wheels', cpu: 'basic', sensor: 'camera', weapon: 'gun', module: 'none' },
    target: off('off-rusher'), map: 'plain', seeds: [41, 42, 43],
    allow: MOVE, par: { blocks: 12, sec: 12 },
    start: program(({ ev, iff, b, aim, fire, tturn }) => [ev('tick', iff(b('enemy_visible'), [aim(), fire()], tturn('right', 10)))]),
  },
  {
    id: 'm5', chapter: 'c2', title: '탄 피하기',
    brief: '포탑지기는 움직이지 않고 정확하게 쏴요. 다리가 달린 로봇은 옆걸음을 할 수 있어요. 탄환이 다가오면 먼저 피하세요.',
    goals: ['"우선 처리" 블록으로 탄환이 오면 옆걸음해요.', '포탑지기를 이겨요.'],
    hints: ['"우선 처리: 탄환이 다가오는가?"는 이번 차례의 나머지 블록을 건너뛰어요. 피하면서도 쏘려면 안쪽에 조준과 발사를 같이 넣어요.', '"탄환이 오는 방향"이 0보다 크면 왼쪽, 아니면 오른쪽으로 피해 보세요.'],
    learn: '우선 처리 블록은 위급한 일을 먼저 처리하는 패턴이에요. 프로그램 맨 위에 두면 다른 블록보다 먼저 검사해요.',
    parts: { chassis: 'light', mobility: 'legs', cpu: 'basic', sensor: 'camera', weapon: 'gun', module: 'none' },
    target: off('off-turret'), map: 'plain', seeds: [51, 52, 53],
    allow: REACT, par: { blocks: 16, sec: 60 },
    start: program(({ ev, iff, b, aim, fire, tturn }) => [ev('tick', iff(b('enemy_visible'), [aim(), fire()], tturn('right', 10)))]),
    require: [{ type: 'mf_guard', label: '"우선 처리" 블록 사용' }],
  },
  {
    id: 'm6', chapter: 'c2', title: '열 관리',
    brief: '느림보 전차는 아주 튼튼해서 오래 쏴야 해요. 기관포는 계속 쏘면 과열돼서 한동안 못 써요. 과열 없이 이겨 보세요.',
    goals: ['과열 0회로 이겨요.'],
    hints: ['"내 열"이 70보다 크면 발사하지 않게 해 보세요.', '"그리고" 블록으로 "적이 보이는가?"와 열 조건을 합칠 수 있어요.'],
    learn: '센서 두 개를 "그리고/또는"으로 묶으면 더 정확한 조건을 만들 수 있어요.',
    parts: { chassis: 'std', mobility: 'wheels', cpu: 'basic', sensor: 'camera', weapon: 'gun', module: 'none' },
    target: T('mt-tank', '느림보 전차', { chassis: 'heavy', mobility: 'treads', cpu: 'basic', sensor: 'camera', weapon: 'shot', module: 'none' }, { main: '#6f8a5a', sub: '#2e3a24', glow: '#d8ffb0' },
      program(({ ev, iff, b, aim, fire, tturn }) => [ev('tick', iff(b('enemy_visible'), [aim(), fire()], tturn('left', 8)))]),
      '아주 튼튼해요. 산탄포라 멀리는 못 쏘지만 오래 버텨요.'),
    map: 'plain', seeds: [61, 62],
    allow: REACT, par: { blocks: 9, sec: 16 },
    start: program(({ ev, iff, b, aim, fire, tturn }) => [ev('tick', iff(b('enemy_visible'), [aim(), fire()], tturn('right', 10)))]),
    check: (r) => ({ ok: r.robots[0].stats.overheats === 0, label: '과열 0회' }),
  },
  {
    id: 'm7', chapter: 'c3', title: '상태 머신',
    brief: '로봇의 행동을 "탐색"과 "공격" 같은 상태로 나누면 복잡한 전략도 읽기 쉬워요. 상태 블록으로 견습 사냥꾼을 이겨 보세요.',
    goals: ['상태를 두 개 이상 만들어요.', '"상태를 ~로 바꾸기"로 상태를 오가요.'],
    hints: ['"상태가 탐색일 때"에서 적이 보이면 "공격"으로 바꿔요.', '"공격" 상태에서 HP가 낮아지면 잠깐 "후퇴"하는 상태를 넣어 봐도 좋아요.'],
    learn: '상태 머신은 게임 AI에서 가장 많이 쓰는 구조예요. 관찰 탭과 로봇 머리 위 태그에 지금 상태가 보여요.',
    parts: { chassis: 'std', mobility: 'legs', cpu: 'fast', sensor: 'camera', weapon: 'gun', module: 'none' },
    target: T('mt-cadet', '견습 사냥꾼', { chassis: 'std', mobility: 'wheels', cpu: 'basic', sensor: 'camera', weapon: 'gun', module: 'none' }, { main: '#c9b44a', sub: '#4a3f14', glow: '#fff2a0' },
      program(({ ev, iff, b, s, cmp, face, aim, fire, fwd, turn, tturn, strafe }) => [ev('tick', iff(b('enemy_visible'), [face(), aim(), fire(), iff(cmp('>', s('enemy_dist'), 260), fwd(80))], [fwd(70), tturn('right', 10), iff(cmp('<', s('wall_dist'), 70), turn('left', 60))]))]),
      '보이면 다가가 쏘고, 안 보이면 돌아다녀요.'),
    map: 'pillars', seeds: [71, 72, 73],
    allow: ALL, par: { blocks: 16, sec: 30 },
    start: program(({ ev, state, go, iff, b, tturn }) => [ev('tick', state('탐색', tturn('right', 10), iff(b('enemy_visible'), go('공격'))), state('공격'))]),
    require: [{ type: 'mf_state', count: 2, label: '상태 블록 2개 이상' }, { type: 'mf_goto', label: '상태 바꾸기 블록 사용' }],
  },
  {
    id: 'm8', chapter: 'c3', title: '예측 사격',
    brief: '레일건 탄은 빠르지만 멀리 가는 동안 회피왕은 이미 옆으로 움직여요. 지금 위치가 아니라 잠시 뒤의 위치를 겨냥해 보세요.',
    goals: ['"예측 조준" 블록을 써요.', '회피왕을 이겨요.'],
    hints: ['예측 시간은 거리에 비례해요. "적 거리 ÷ 760"초 정도가 출발점이에요.', '레일건은 재장전이 느려요. "쏠 수 있는가?"가 참일 때만 조준이 맞는지 확인하고 쏘세요.'],
    learn: '계산 블록으로 센서 값을 다른 블록의 입력으로 바꿀 수 있어요. 숫자 칸 어디에나 계산식을 끼울 수 있어요.',
    parts: { chassis: 'std', mobility: 'hover', cpu: 'fast', sensor: 'scope', weapon: 'rail', module: 'none' },
    target: off('off-dodger'), map: 'plain', seeds: [81, 82, 83],
    allow: ALL, par: { blocks: 10, sec: 30 },
    start: program(({ ev, iff, b, aim, fire, tturn }) => [ev('tick', iff(b('enemy_visible'), [aim(), fire()], tturn('right', 6)))]),
    require: [{ type: 'mf_aim_predict', label: '"예측 조준" 블록 사용' }],
  },
  {
    id: 'm9', chapter: 'c3', title: '최종 시험',
    brief: '공식 로봇 중 가장 강한 사냥꾼 MK-II예요. 하드웨어도 마음대로 바꿀 수 있어요. 지금까지 배운 걸 모두 써 보세요.',
    goals: ['사냥꾼 MK-II를 세 경기장에서 모두 이겨요.'],
    hints: ['사냥꾼은 HP가 45 아래로 떨어지면 한 번 후퇴해요. 그 틈을 노려 보세요.', '회피와 거리 유지를 함께 쓰면 유리해요.'],
    learn: '여기까지 왔다면 갤러리에 로봇을 올리고 랭크전에 도전할 준비가 됐어요.',
    parts: { chassis: 'std', mobility: 'legs', cpu: 'fast', sensor: 'camera', weapon: 'gun', module: 'shield' }, hardware: true,
    target: off('off-hunter'), maps: ['plain', 'pillars', 'corridor'], seeds: [91, 92, 93],
    allow: ALL, par: { blocks: 40, sec: 50 },
    start: program(({ ev, iff, b, aim, fire, tturn }) => [ev('tick', iff(b('enemy_visible'), [aim(), fire()], tturn('right', 10)))]),
  },
];

export const findMission = (id) => MISSIONS.find((m) => m.id === id);

// the battles a mission is judged on: one per seed (maps cycle when listed)
export function missionRuns(m) {
  return m.seeds.map((seed, i) => ({ seed, map: m.maps ? m.maps[i % m.maps.length] : m.map }));
}

function countType(ws, type) {
  let n = 0;
  const walk = (b) => { if (!b) return; if (b.type === type) n++; for (const k in b.inputs || {}) walk(b.inputs[k].block); if (b.next) walk(b.next.block); };
  for (const b of ws?.blocks?.blocks || []) walk(b);
  return n;
}

// judge a mission: results are the battles from missionRuns, in order
export function judge(m, prog, results, blockCount) {
  if (!results.length) return { clear: false, checks: [], stars: 0 };
  const wins = results.filter((r) => r.winner === 0).length;
  const checks = [{ label: `${results.length}판 모두 승리 (${wins}/${results.length})`, ok: wins === results.length }];
  for (const q of m.require || []) checks.push({ label: q.label, ok: countType(prog, q.type) >= (q.count || 1) });
  if (m.check) checks.push({ label: m.check(results[0]).label, ok: results.every((r) => m.check(r).ok) });
  const clear = checks.every((c) => c.ok);
  const sec = Math.max(...results.map((r) => r.ticks / 20));
  const stars = clear ? 1 + (blockCount <= m.par.blocks ? 1 : 0) + (sec <= m.par.sec ? 1 : 0) : 0;
  return { clear, checks, stars, sec, blocks: blockCount, wins };
}

export { ALL };
