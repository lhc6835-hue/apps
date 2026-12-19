// Learning course: each mission is a fixed opponent, a fixed map and a few
// seeds. Win every seed to clear it. Two extra stars reward short programs
// and fast wins, so experts have something to chase too.
import { program } from './build.js';
import { OFFICIAL_ROBOTS } from './bots.js';
import { PARTS } from './parts.js';

const off = (id) => OFFICIAL_ROBOTS.find((r) => r.id === id);
const COURSE = 'MECHFORGE 훈련소';

// blocks a mission's toolbox may show, from small to large
const BASIC = ['mf_on_tick', 'mf_fire', 'mf_aim_enemy'];
const SEE = [...BASIC, 'controls_if', 'mf_b_enemy_visible', 'mf_turret_turn'];
const MOVE = [...SEE, 'mf_move', 'mf_turn', 'mf_face_enemy', 'mf_stop', 'mf_s_enemy_dist', 'mf_s_wall_dist', 'logic_compare', 'math_number'];
const REACT = [...MOVE, 'mf_guard', 'mf_strafe', 'mf_b_bullet_coming', 'mf_s_bullet_dir', 'mf_b_overheated', 'mf_s_heat', 'mf_b_can_fire', 'mf_b_aimed', 'logic_operation', 'logic_negate', 'mf_on_start', 'mf_say'];
const ALL = null; // everything
const VARS = [...REACT, 'variables_set', 'variables_get', 'math_change', 'math_arithmetic', 'math_single', 'mf_on_hit', 'mf_on_seen', 'mf_on_wall', 'mf_on_timer', 'mf_aim_predict', 'mf_turret_center', 'mf_wait', 'mf_s_hit_dir', 'mf_s_enemy_dir', 'mf_s_turret_dir', 'mf_s_my_hp', 'mf_s_enemy_hp', 'mf_s_time', 'mf_s_energy']; // + 변수 칸

export const CHAPTERS = [
  { id: 'c1', title: '첫 기동', desc: '이벤트, 발사, 조건. 로봇이 스스로 움직이게 만드는 가장 작은 단위부터 시작해요.' },
  { id: 'c2', title: '판단과 반응', desc: '거리, 탄환, 열. 센서 값을 비교해 상황마다 다르게 행동하게 해요.' },
  { id: 'c3', title: '전략 설계', desc: '상태 머신, 예측, 기억. 공식 로봇을 이기는 진짜 전략을 짜요.' },
  { id: 'c4', title: '기억과 함수', desc: '이벤트, 변수, 함수. 한 틱보다 긴 흐름을 다루고, 긴 프로그램을 읽기 쉽게 정리해요.' },
  { id: 'c5', title: '특수 장비', desc: '상점 부품을 사기 전에 미리 써 봐요. 장비마다 생기는 전용 블록으로 새로운 전술을 짜요.' },
];

const T = (id, name, parts, colors, prog, desc) => ({ id, name, maker: COURSE, parts, colors, program: prog, desc });

export const MISSIONS = [
  {
    id: 'm1', chapter: 'c1', title: '첫 발사',
    brief: '표적 드론은 정면에서 제자리를 돌기만 해요. "계속 반복하기" 아래에 블록을 끼우면 1초에 20번씩 실행돼요. 쏘는 블록 하나로 시작해 보세요.',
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
    brief: '정찰 드론은 경기장을 돌아다녀요. 시야에서 사라지면 조준이 먹히지 않아요. 보일 때만 쏘고, 안 보이면 포탑을 돌려 찾아보세요.',
    goals: ['"만약 ~ 아니면" 블록으로 보일 때와 안 보일 때를 나눠요.'],
    hints: ['"적이 보이는가?"는 센서 칸에 있어요.', '안 보일 때는 "포탑을 오른쪽으로 10° 돌리기"로 주변을 훑어요.'],
    learn: '조건 블록은 육각형이에요. 참이면 위쪽, 거짓이면 "아니면" 쪽을 실행해요.',
    parts: { chassis: 'std', mobility: 'wheels', cpu: 'basic', sensor: 'camera', weapon: 'gun', module: 'none' },
    target: T('mt-wander', '정찰 드론', { chassis: 'light', mobility: 'wheels', cpu: 'basic', sensor: 'camera', weapon: 'gun', module: 'none' }, { main: '#9aa7b8', sub: '#3a4250', glow: '#e3ecff' },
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
    target: T('mt-post', '고정 표적', { chassis: 'heavy', mobility: 'treads', cpu: 'basic', sensor: 'camera', weapon: 'gun', module: 'none' }, { main: '#b0895a', sub: '#4a3720', glow: '#ffd9a0' },
      program(({ ev, stop }) => [ev('tick', stop())]), '움직이지도 쏘지도 않지만 튼튼해요.'),
    map: 'pillars', seeds: [31, 32],
    allow: MOVE, par: { blocks: 12, sec: 40 },
    start: program(({ ev, iff, b, aim, fire }) => [ev('tick', iff(b('enemy_visible'), [aim(), fire()]))]),
  },
  {
    id: 'm4', chapter: 'c2', title: '거리 재기',
    brief: '스트라이커는 보이면 곧장 달려들어 코앞에서 쏴요. 가만히 서서 맞붙으면 비기거나 져요. 적이 너무 가까워지면 물러나면서 쏘세요.',
    goals: ['"적 거리"를 비교해서 가까우면 뒤로 물러나요.', '스트라이커를 이겨요.'],
    hints: ['"적 거리"가 160보다 작으면 "뒤로 100% 속도로 이동"을 해 보세요.', '보일 때 "적 쪽으로 몸 돌리기"를 하면 뒤로 물러나도 계속 적을 보고 있어요.'],
    learn: '같은 상황이라도 숫자 하나(거리 기준)를 바꾸면 전혀 다른 로봇이 돼요. 기준을 바꿔 가며 미리보기를 확인해 보세요.',
    parts: { chassis: 'std', mobility: 'wheels', cpu: 'basic', sensor: 'camera', weapon: 'gun', module: 'none' },
    target: off('off-rusher'), map: 'plain', seeds: [41, 42, 43],
    allow: MOVE, par: { blocks: 12, sec: 12 },
    start: program(({ ev, iff, b, aim, fire, tturn }) => [ev('tick', iff(b('enemy_visible'), [aim(), fire()], tturn('right', 10)))]),
  },
  {
    id: 'm5', chapter: 'c2', title: '탄 피하기',
    brief: '센티널은 움직이지 않고 정확하게 쏴요. 다리가 달린 로봇은 옆걸음을 할 수 있어요. 탄환이 다가오면 먼저 피하세요.',
    goals: ['"우선 처리" 블록으로 탄환이 오면 옆걸음해요.', '센티널을 이겨요.'],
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
    brief: '그리즐리는 아주 튼튼해서 오래 쏴야 해요. 기관포는 계속 쏘면 과열돼서 한동안 못 써요. 과열 없이 이겨 보세요.',
    goals: ['과열 0회로 이겨요.'],
    hints: ['"내 열"이 70보다 크면 발사하지 않게 해 보세요.', '"그리고" 블록으로 "적이 보이는가?"와 열 조건을 합칠 수 있어요.'],
    learn: '센서 두 개를 "그리고/또는"으로 묶으면 더 정확한 조건을 만들 수 있어요.',
    parts: { chassis: 'std', mobility: 'wheels', cpu: 'basic', sensor: 'camera', weapon: 'gun', module: 'none' },
    target: T('mt-tank', '그리즐리', { chassis: 'heavy', mobility: 'treads', cpu: 'basic', sensor: 'camera', weapon: 'shot', module: 'none' }, { main: '#6f8a5a', sub: '#2e3a24', glow: '#d8ffb0' },
      program(({ ev, iff, b, aim, fire, tturn }) => [ev('tick', iff(b('enemy_visible'), [aim(), fire()], tturn('left', 8)))]),
      '아주 튼튼해요. 산탄포라 멀리는 못 쏘지만 오래 버텨요.'),
    map: 'plain', seeds: [61, 62],
    allow: REACT, par: { blocks: 9, sec: 16 },
    start: program(({ ev, iff, b, aim, fire, tturn }) => [ev('tick', iff(b('enemy_visible'), [aim(), fire()], tturn('right', 10)))]),
    check: (r) => ({ ok: r.robots[0].stats.overheats === 0, label: '과열 0회' }),
  },
  {
    id: 'm7', chapter: 'c3', title: '상태 머신',
    brief: '로봇의 행동을 "탐색"과 "공격" 같은 상태로 나누면 복잡한 전략도 읽기 쉬워요. 상태 블록으로 헌터 프로토를 이겨 보세요.',
    goals: ['상태를 두 개 이상 만들어요.', '"상태를 ~로 바꾸기"로 상태를 오가요.'],
    hints: ['"상태가 탐색일 때"에서 적이 보이면 "공격"으로 바꿔요.', '"공격" 상태에서 HP가 낮아지면 잠깐 "후퇴"하는 상태를 넣어 봐도 좋아요.'],
    learn: '상태 머신은 게임 AI에서 가장 많이 쓰는 구조예요. 관찰 탭과 로봇 머리 위 태그에 지금 상태가 보여요.',
    parts: { chassis: 'std', mobility: 'legs', cpu: 'fast', sensor: 'camera', weapon: 'gun', module: 'none' },
    target: T('mt-cadet', '헌터 프로토', { chassis: 'std', mobility: 'wheels', cpu: 'basic', sensor: 'camera', weapon: 'gun', module: 'none' }, { main: '#c9b44a', sub: '#4a3f14', glow: '#fff2a0' },
      program(({ ev, iff, b, s, cmp, face, aim, fire, fwd, turn, tturn, strafe }) => [ev('tick', iff(b('enemy_visible'), [face(), aim(), fire(), iff(cmp('>', s('enemy_dist'), 260), fwd(80))], [fwd(70), tturn('right', 10), iff(cmp('<', s('wall_dist'), 70), turn('left', 60))]))]),
      '보이면 다가가 쏘고, 안 보이면 돌아다녀요.'),
    map: 'pillars', seeds: [71, 72, 73],
    allow: ALL, par: { blocks: 16, sec: 30 },
    start: program(({ ev, state, go, iff, b, tturn }) => [ev('tick', state('탐색', tturn('right', 10), iff(b('enemy_visible'), go('공격'))), state('공격'))]),
    require: [{ type: 'mf_state', count: 2, label: '상태 블록 2개 이상' }, { type: 'mf_goto', label: '상태 바꾸기 블록 사용' }],
  },
  {
    id: 'm8', chapter: 'c3', title: '예측 사격',
    brief: '레일건 탄은 빠르지만 멀리 가는 동안 미라지는 이미 옆으로 움직여요. 지금 위치가 아니라 잠시 뒤의 위치를 겨냥해 보세요.',
    goals: ['"예측 조준" 블록을 써요.', '미라지를 이겨요.'],
    hints: ['예측 시간은 거리에 비례해요. "적 거리 ÷ 760"초 정도가 출발점이에요.', '레일건은 재장전이 느려요. "쏠 수 있는가?"와 "조준이 맞았는가?"가 둘 다 참일 때 쏘세요. 예측 조준은 적보다 앞을 겨누니까 "적 방향"으로 확인하면 안 맞아요.'],
    learn: '계산 블록으로 센서 값을 다른 블록의 입력으로 바꿀 수 있어요. 숫자 칸 어디에나 계산식을 끼울 수 있어요.',
    parts: { chassis: 'std', mobility: 'hover', cpu: 'fast', sensor: 'scope', weapon: 'rail', module: 'none' },
    target: off('off-dodger'), map: 'plain', seeds: [81, 82, 83],
    allow: ALL, par: { blocks: 12, sec: 30 },
    start: program(({ ev, iff, b, aim, fire, tturn }) => [ev('tick', iff(b('enemy_visible'), [aim(), fire()], tturn('right', 6)))]),
    require: [{ type: 'mf_aim_predict', label: '"예측 조준" 블록 사용' }],
  },
  {
    id: 'm9', chapter: 'c3', title: '최종 시험',
    brief: '공식 로봇 중 가장 강한 헌터 MK-II예요. 하드웨어도 마음대로 바꿀 수 있어요. 지금까지 배운 걸 모두 써 보세요.',
    goals: ['헌터 MK-II를 세 경기장에서 모두 이겨요.'],
    hints: ['헌터는 HP가 45 아래로 떨어지면 한 번 후퇴해요. 그 틈을 노려 보세요.', '회피와 거리 유지를 함께 쓰면 유리해요.'],
    learn: '여기까지 왔다면 갤러리에 로봇을 올리고 랭크전에 도전할 준비가 됐어요.',
    parts: { chassis: 'std', mobility: 'legs', cpu: 'fast', sensor: 'camera', weapon: 'gun', module: 'shield' }, hardware: true,
    target: off('off-hunter'), maps: ['plain', 'pillars', 'corridor'], seeds: [91, 92, 93],
    allow: ALL, par: { blocks: 40, sec: 50 },
    start: program(({ ev, iff, b, aim, fire, tturn }) => [ev('tick', iff(b('enemy_visible'), [aim(), fire()], tturn('right', 10)))]),
  },
  // ---- c4: 기억과 함수 -------------------------------------------------
  {
    id: 'm10', chapter: 'c4', title: '반격',
    brief: '잠복 롱보우는 기둥 숲 끝에 숨어서 움직이지 않아요. 망원 카메라라 내 시야보다 멀리서 쏴요. 상대는 안 보여도 맞은 방향은 알 수 있어요. "공격을 받으면" 이벤트로 맞은 쪽을 향해 달려가 보세요.',
    goals: ['"공격을 받으면" 이벤트를 써요.', '잠복 롱보우를 이겨요.'],
    hints: ['"마지막으로 맞은 방향"은 몸 정면 기준 각도예요. + 면 오른쪽, - 면 왼쪽이에요.', '"공격을 받으면" 아래에서 맞은 방향만큼 몸을 돌리고, "계속 반복하기"에서는 앞으로 달리세요.'],
    learn: '이벤트는 "그 일이 일어난 순간"에만 실행돼요. 매 틱 검사하지 않아도 되니 계산량도 아껴요.',
    parts: { chassis: 'std', mobility: 'wheels', cpu: 'basic', sensor: 'camera', weapon: 'gun', module: 'none' },
    target: T('mt-ambush', '잠복 롱보우', { chassis: 'light', mobility: 'treads', cpu: 'fast', sensor: 'scope', weapon: 'rail', module: 'none' }, { main: '#6a7bd0', sub: '#1d2452', glow: '#c9d3ff' },
      program(({ ev, iff, b, s, cmp, math, abs, predict, fire, stop, tturn }) => [ev('start', stop()), ev('tick', iff(b('enemy_visible'),
        [predict(math('/', s('enemy_dist'), 760)), iff(cmp('<', abs(math('-', s('enemy_dir'), s('turret_dir'))), 6), fire())], tturn('right', 6)))]),
      '움직이지 않고 망원 카메라로 멀리서 레일건을 쏴요. 대신 장갑이 얇아요.'),
    map: 'pillars', seeds: [101, 102, 103],
    allow: VARS, par: { blocks: 17, sec: 30 },
    start: program(({ ev, iff, b, aim, fire, tturn }) => [ev('tick', iff(b('enemy_visible'), [aim(), fire()], tturn('right', 10)))]),
    require: [{ type: 'mf_on_hit', label: '"공격을 받으면" 이벤트 사용' }],
  },
  {
    id: 'm11', chapter: 'c4', title: '사라진 적',
    brief: '팬텀은 은신 장치로 3초 동안 사라졌다가 다른 자리에서 나타나 쏴요. 사라지는 순간 포탑을 엉뚱한 데로 돌리면 놓쳐요. 마지막으로 본 방향을 변수에 담아 두고 그쪽을 계속 겨눠 보세요.',
    goals: ['변수에 값을 저장해요.', '팬텀을 이겨요.'],
    hints: ['보일 때마다 "적 방향"을 변수 "마지막 방향"에 저장해요.', '안 보일 때는 몸을 "마지막 방향"만큼 돌리고 앞으로 다가가요. 가까이(110 안쪽) 가면 은신도 안 통해요.'],
    learn: '변수는 이번 틱에서 다음 틱으로 값을 넘겨주는 상자예요. 센서는 "지금"만 알려 주지만, 변수로 "아까"를 기억할 수 있어요.',
    parts: { chassis: 'std', mobility: 'wheels', cpu: 'basic', sensor: 'camera', weapon: 'gun', module: 'none' },
    target: T('mt-shade', '팬텀', { chassis: 'light', mobility: 'legs', cpu: 'basic', sensor: 'wide', weapon: 'gun', module: 'cloak' }, { main: '#5a5f7a', sub: '#1c1e2c', glow: '#b8b0ff' },
      program(({ ev, iff, guard, b, s, cmp, and, face, aim, fire, strafe, back, fwd, turn, tturn, module }) => [ev('tick',
        guard(and(b('module_ready'), cmp('<', s('my_hp'), 95)), module(), strafe('left')),
        iff(b('cloaked'), [strafe('left'), iff(cmp('<', s('wall_dist'), 70), turn('right', 60))],
          iff(b('enemy_visible'), [face(), aim(), fire(), iff(cmp('<', s('enemy_dist'), 200), back(80))], [fwd(70), tturn('right', 10), iff(cmp('<', s('wall_dist'), 70), turn('left', 60))])))]),
      '맞으면 은신해서 옆으로 빠졌다가 다시 나타나 쏴요.'),
    map: 'plain', seeds: [111, 112, 113],
    allow: VARS, par: { blocks: 18, sec: 18 },
    start: program(({ ev, iff, b, aim, fire, tturn }) => [ev('tick', iff(b('enemy_visible'), [aim(), fire()], tturn('right', 10)))]),
    require: [{ type: 'variables_set', label: '변수에 값 저장' }],
  },
  {
    id: 'm12', chapter: 'c4', title: '함수로 정리',
    brief: '듀얼리스트는 거리에 따라 공격과 후퇴를 바꿔요. 여러 상황에서 똑같이 "피하면서 쏘기"를 해야 하는데, 같은 블록을 여러 번 복사하면 고칠 때 힘들어요. 함수 하나로 만들고 필요한 곳에서 불러 쓰세요.',
    goals: ['"함수 만들기"로 함수를 하나 만들어요.', '그 함수를 두 군데 이상에서 불러요.'],
    hints: ['"함수" 칸에서 "함수 만들기"를 꺼내 이름을 "피하며 쏘기"로 바꿔요. 안쪽에 조준, 발사, 옆걸음을 넣어요.', '"우선 처리"(탄환이 올 때)와 "적이 보일 때" 두 곳에서 그 함수를 불러요.'],
    learn: '함수는 블록 묶음에 이름을 붙이는 거예요. 한 곳만 고치면 부르는 모든 곳이 같이 바뀌어요.',
    parts: { chassis: 'light', mobility: 'legs', cpu: 'fast', sensor: 'camera', weapon: 'gun', module: 'none' },
    target: T('mt-duelist', '듀얼리스트', { chassis: 'std', mobility: 'wheels', cpu: 'basic', sensor: 'camera', weapon: 'gun', module: 'none' }, { main: '#c46a4a', sub: '#40180c', glow: '#ffc9a8' },
      program(({ ev, iff, b, s, cmp, face, aim, fire, fwd, back, turn, tturn }) => [ev('tick', iff(b('enemy_visible'),
        [face(), aim(), fire(), iff(cmp('>', s('enemy_dist'), 300), fwd(80), iff(cmp('<', s('enemy_dist'), 180), back(80)))],
        [fwd(70), tturn('right', 10), iff(cmp('<', s('wall_dist'), 70), turn('left', 60))]))]),
      '보이면 300 정도 거리를 지키며 쏴요.'),
    map: 'plain', seeds: [121, 122, 123],
    allow: [...VARS, 'procedures_defnoreturn', 'procedures_callnoreturn'], par: { blocks: 19, sec: 12 },
    start: program(({ ev, iff, b, aim, fire, tturn }) => [ev('tick', iff(b('enemy_visible'), [aim(), fire()], tturn('right', 10)))]),
    require: [{ type: 'procedures_defnoreturn', label: '함수 만들기' }, { type: 'procedures_callnoreturn', count: 2, label: '함수를 두 번 이상 부르기' }],
  },
  // ---- c5: 특수 장비 (상점 부품 체험) -----------------------------------
  {
    id: 'm13', chapter: 'c5', title: '순간이동',
    brief: '이그니스 개량형은 대시로 붙어서 용의 숨결을 뿜어요. 경량 프레임으로는 버티기 어려워요. 텔레포터와 쌍열 기관포를 빌려 드릴게요. 너무 가까워지면 순간이동으로 불길 밖으로 빠져나가세요.',
    goals: ['"순간이동" 블록을 써요.', '이그니스 개량형을 이겨요.'],
    hints: ['"적 거리"가 130보다 작고 "모듈을 쓸 수 있는가?"가 참이면 옆으로 200 순간이동해요. "그리고" 블록으로 두 조건을 묶어요.', '순간이동한 다음에도 "적 쪽으로 몸 돌리기"와 조준을 계속하면 등 뒤를 노릴 수 있어요.'],
    learn: '장비마다 전용 블록이 생겨요. 장비를 빼면 그 블록은 블록 목록에서 사라져요.',
    parts: { chassis: 'light', mobility: 'wheels', cpu: 'basic', sensor: 'camera', weapon: 'gun_twin', module: 'teleport' },
    target: { ...off('off-pyro'), id: 'mt-pyro', name: '이그니스 개량형', maker: COURSE, parts: { ...off('off-pyro').parts, weapon: 'flame_dragon' }, desc: '이그니스에 용의 숨결을 단 훈련용 개량형이에요.' },
    map: 'plain', seeds: [131, 132, 133],
    allow: [...VARS, 'mf_teleport', 'mf_b_module_ready'], par: { blocks: 13, sec: 14 },
    start: program(({ ev, iff, b, aim, fire, tturn }) => [ev('tick', iff(b('enemy_visible'), [aim(), fire()], tturn('right', 10)))]),
    require: [{ type: 'mf_teleport', label: '"순간이동" 블록 사용' }],
  },
  {
    id: 'm14', chapter: 'c5', title: '벽 너머 포격',
    brief: '포트리스는 기둥 뒤에 숨어서 나오지 않아요. 레이더는 벽 너머도 보고, 박격포는 장애물을 넘어가요. 포격 거리를 적 거리에 맞춰 떨어뜨려 보세요.',
    goals: ['"포격 거리" 블록을 써요.', '포트리스를 이겨요.'],
    hints: ['레이더는 520까지만 보여요. 안 보이면 앞으로 다가가고, 벽이 가까우면 몸을 돌려요.', '보이면 조준하고 "포격 거리"에 "적 거리"를 그대로 끼운 다음 발사해요.'],
    learn: '센서 값을 다른 블록의 입력 칸에 바로 끼우면, 상황에 따라 저절로 바뀌는 값이 돼요.',
    parts: { chassis: 'std', mobility: 'treads', cpu: 'basic', sensor: 'radar', weapon: 'mortar', module: 'none' },
    target: T('mt-bunker', '포트리스', { chassis: 'heavy', mobility: 'treads', cpu: 'basic', sensor: 'camera', weapon: 'gun', module: 'none' }, { main: '#7d7a5c', sub: '#2c2a1a', glow: '#fff1b0' },
      program(({ ev, iff, b, aim, fire, tturn, stop }) => [ev('start', stop()), ev('tick', iff(b('enemy_visible'), [aim(), fire()], tturn('right', 8)))]),
      '기둥 뒤에 자리를 잡고 보이는 적만 쏴요.'),
    map: 'corridor', seeds: [141, 142],
    allow: [...VARS, 'mf_mortar_range', 'mf_s_enemy_x', 'mf_s_enemy_y'], par: { blocks: 14, sec: 30 },
    start: program(({ ev, iff, b, aim, fire, tturn }) => [ev('tick', iff(b('enemy_visible'), [aim(), fire()], tturn('right', 10)))]),
    require: [{ type: 'mf_mortar_range', label: '"포격 거리" 블록 사용' }],
  },
  {
    id: 'm15', chapter: 'c5', title: '충전 한 방',
    brief: '이지스는 탄환이 다가오면 방어막을 켜서 피해를 70% 줄여요. 자잘한 탄은 거의 안 통해요. 레이저를 끝까지 충전해서, 방어막이 꺼져 있을 때 한 방에 쏘세요.',
    goals: ['"레이저 충전" 블록을 써요.', '이지스를 이겨요.'],
    hints: ['"레이저 충전량(%)"이 100이 될 때까지 "레이저 충전"만 하세요.', '충전 중에는 느려져요. 다 모은 다음 조준하고 발사하세요.'],
    learn: '바로 쏘는 것과 모았다 쏘는 것 중 어느 쪽이 나은지는 상대에 따라 달라요. 숫자를 비교해 보는 습관이 중요해요.',
    parts: { chassis: 'std', mobility: 'legs', cpu: 'basic', sensor: 'camera', weapon: 'laser', module: 'none' },
    target: T('mt-shield', '이지스', { chassis: 'std', mobility: 'treads', cpu: 'basic', sensor: 'camera', weapon: 'gun', module: 'shield' }, { main: '#4f86a8', sub: '#14283a', glow: '#aee3ff' },
      program(({ ev, iff, guard, b, aim, fire, tturn, module, face }) => [ev('tick',
        guard(b('bullet_coming'), module(), aim(), fire()),
        iff(b('enemy_visible'), [face(), aim(), fire()], tturn('right', 10)))]),
      '탄환이 오면 방어막부터 켜요.'),
    map: 'plain', seeds: [151, 152, 153],
    allow: [...VARS, 'mf_laser_charge', 'mf_s_laser_charge'], par: { blocks: 11, sec: 15 },
    start: program(({ ev, iff, b, aim, fire, tturn }) => [ev('tick', iff(b('enemy_visible'), [aim(), fire()], tturn('right', 10)))]),
    require: [{ type: 'mf_laser_charge', label: '"레이저 충전" 블록 사용' }],
  },
];

export const findMission = (id) => MISSIONS.find((m) => m.id === id);

// shop parts a mission lends you (anything above the free starter grade)
export function borrowedParts(m) {
  return Object.entries(m.parts).map(([slot, id]) => ({ slot, id, ...PARTS[slot][id] })).filter((p) => p.grade > 0);
}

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
