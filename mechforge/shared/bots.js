// Official robots: practice opponents, gallery showcase and new-robot templates.
import { program } from './build.js';

const OFFICIAL = 'MECHFORGE 공식';

export const OFFICIAL_ROBOTS = [
  {
    id: 'off-dummy', name: '허수아비', maker: OFFICIAL, level: 1, rating: 800,
    desc: '제자리에서 천천히 돈다. 쏘지 않는다. 첫 승리 상대.', tags: ['연습'],
    parts: { chassis: 'light', mobility: 'wheels', cpu: 'basic', sensor: 'camera', weapon: 'gun', module: 'none' },
    colors: { main: '#c9a36b', sub: '#6b4f2e', glow: '#ffd27a' },
    program: program(({ ev, turn }) => [ev('tick', turn('right', 3))]),
  },
  {
    id: 'off-rusher', name: '직진이', maker: OFFICIAL, level: 2, rating: 1000,
    desc: '보이면 달려들어 쏘고, 안 보이면 벽을 피해 돌아다닌다.', tags: ['돌격형'],
    parts: { chassis: 'std', mobility: 'wheels', cpu: 'basic', sensor: 'camera', weapon: 'gun', module: 'none' },
    colors: { main: '#e0643c', sub: '#5a2a1e', glow: '#ffb35c', head: 'spike', trail: 'dust' },
    program: program(({ ev, iff, b, s, cmp, face, aim, fwd, fire, turn, tturn }) => [
      ev('tick',
        iff(b('enemy_visible'),
          [face(), aim(), fwd(100), fire()],
          [fwd(80), tturn('right', 9), iff(cmp('<', s('wall_dist'), 60), turn('right', 50))])),
    ]),
  },
  {
    id: 'off-turret', name: '포탑지기', maker: OFFICIAL, level: 2, rating: 1250,
    desc: '움직이지 않고 포탑으로 주변을 훑다가 보이면 쏜다.', tags: ['방어형'],
    parts: { chassis: 'heavy', mobility: 'treads', cpu: 'basic', sensor: 'camera', weapon: 'gun', module: 'none' },
    colors: { main: '#7d8a96', sub: '#2f3940', glow: '#9fe8ff' },
    program: program(({ ev, iff, b, aim, fire, tturn, stop }) => [
      ev('start', stop()),
      ev('tick', iff(b('enemy_visible'), [aim(), fire()], [tturn('right', 10)])),
    ]),
  },
  {
    id: 'off-dodger', name: '회피왕', maker: OFFICIAL, level: 3, rating: 1410,
    desc: '탄환이 오면 옆으로 피하고, 적과 거리를 유지하며 맴돈다.', tags: ['회피형'],
    parts: { chassis: 'light', mobility: 'legs', cpu: 'basic', sensor: 'wide', weapon: 'gun', module: 'none' },
    colors: { main: '#3fc7a2', sub: '#17473c', glow: '#b6fff0' },
    program: program(({ ev, iff, guard, b, s, cmp, face, aim, fire, strafe, back, fwd, turn, tturn }) => [
      ev('tick',
        guard(b('bullet_coming'), iff(cmp('>', s('bullet_dir'), 0), strafe('left'), strafe('right')), aim(), fire()),
        iff(b('enemy_visible'),
          [face(), aim(), fire(),
            iff(cmp('<', s('enemy_dist'), 230), back(90),
              iff(cmp('>', s('enemy_dist'), 420), fwd(90), strafe('right')))],
          [fwd(70), tturn('right', 10), iff(cmp('<', s('wall_dist'), 60), turn('right', 70))])),
    ]),
  },
  {
    id: 'off-sniper', name: '외눈 저격수', maker: OFFICIAL, level: 3, rating: 1160,
    desc: '멀리서 움직임을 예측해 레일건을 쏜다. 가까이 오면 물러난다.', tags: ['저격형'],
    parts: { chassis: 'std', mobility: 'hover', cpu: 'fast', sensor: 'scope', weapon: 'rail', module: 'none' },
    colors: { main: '#5b6fd6', sub: '#1d2452', glow: '#c9d3ff', skin: 'carbon', back: 'fins' },
    program: program(({ ev, iff, b, s, cmp, math, abs, predict, fire, back, stop, tturn, turn, face, fwd }) => [
      ev('tick',
        iff(b('enemy_visible'),
          [predict(math('/', s('enemy_dist'), 760)),
            iff(cmp('<', abs(math('-', s('enemy_dir'), s('turret_dir'))), 6), fire()),
            iff(cmp('<', s('enemy_dist'), 420), [face(), back(100)], stop())],
          [fwd(60), tturn('right', 7), iff(cmp('<', s('wall_dist'), 60), turn('right', 70))])),
    ]),
  },
  {
    id: 'off-hunter', name: '사냥꾼 MK-II', maker: OFFICIAL, level: 4, rating: 1480,
    desc: '탐색, 추격, 후퇴 세 가지 상태를 오가며 방어막을 아껴 쓴다.', tags: ['상태 머신', '돌격형'],
    parts: { chassis: 'std', mobility: 'treads', cpu: 'fast', sensor: 'camera', weapon: 'gun', module: 'shield' },
    colors: { main: '#d6b13f', sub: '#3d3416', glow: '#fff1a8', skin: 'hex', head: 'crest', back: 'cape' },
    program: program(({ ev, iff, guard, state, go, b, s, cmp, and, not, face, aim, fire, fwd, back, turn, tturn, module, set, change, get, say }) => [
      ev('start', say('사냥 개시')),
      ev('tick',
        guard(and(b('bullet_coming'), b('module_ready')), module(), aim(), fire()),
        state('탐색', fwd(70), tturn('left', 9), iff(cmp('<', s('wall_dist'), 70), turn('right', 60)), iff(b('enemy_visible'), [say('발견!'), go('추격')])),
        state('추격', face(), aim(), fire(),
          iff(cmp('>', s('enemy_dist'), 180), fwd(100), back(40)),
          iff(not(b('enemy_visible')), go('탐색'),
            iff(and(cmp('<', s('my_hp'), 45), cmp('<', get('후퇴횟수'), 1)), [set('후퇴시간', 0), change('후퇴횟수', 1), say('후퇴!'), go('후퇴')]))),
        state('후퇴', back(100), aim(), fire(), change('후퇴시간', 1),
          iff(cmp('>', get('후퇴시간'), 50), go('추격')))),
    ]),
  },
  // showcase robots for shop parts: anyone can fight them before buying
  {
    id: 'off-pyro', name: '불꽃 돌격대', maker: OFFICIAL, level: 3, rating: 1300, shop: true,
    desc: '추진기로 순간 대시해 붙은 다음 화염방사기를 뿜는다. 탄환이 오면 옆으로 대시한다.', tags: ['돌격형'],
    parts: { chassis: 'std', mobility: 'thruster', cpu: 'basic', sensor: 'camera', weapon: 'flame', module: 'none' },
    colors: { main: '#e2553a', sub: '#3a1d17', glow: '#ffc26b', skin: 'lava', head: 'flame', trail: 'spark' },
    program: program(({ ev, iff, guard, b, s, cmp, face, aim, fire, fwd, turn, tturn, dash }) => [
      ev('tick',
        guard(and2(b('bullet_coming'), b('dash_ready')), iff(cmp('>', s('bullet_dir'), 0), dash('l'), dash('r'))),
        iff(b('enemy_visible'),
          [face(), aim(), iff(cmp('>', s('enemy_dist'), 110), [fwd(100), iff(cmp('>', s('enemy_dist'), 260), dash('f'))]), iff(cmp('<', s('enemy_dist'), 170), fire())],
          [fwd(70), tturn('right', 9), iff(cmp('<', s('wall_dist'), 60), turn('right', 60))])),
    ]),
  },
  {
    id: 'off-lancer', name: '충전 창기병', maker: OFFICIAL, level: 3, rating: 1350, shop: true,
    desc: '레이저를 끝까지 충전한 뒤 한 방에 쏜다. 충전 중에 탄이 오면 옆걸음으로 피한다.', tags: ['저격형'],
    parts: { chassis: 'std', mobility: 'legs', cpu: 'fast', sensor: 'camera', weapon: 'laser', module: 'none' },
    colors: { main: '#8a66cc', sub: '#271d3d', glow: '#ff9fb2', skin: 'circuit', back: 'ewings', trail: 'neon' },
    program: program(({ ev, iff, guard, b, s, cmp, face, aim, fire, back, fwd, turn, tturn, strafe, charge }) => [
      ev('tick',
        guard(b('bullet_coming'), iff(cmp('>', s('bullet_dir'), 0), strafe('left'), strafe('right')), aim(), charge()),
        iff(b('enemy_visible'),
          [face(), aim(), iff(cmp('>=', s('laser_charge'), 100), fire(), charge()),
            iff(cmp('<', s('enemy_dist'), 260), back(80), iff(cmp('>', s('enemy_dist'), 480), fwd(80)))],
          [fwd(60), tturn('right', 8), iff(cmp('<', s('wall_dist'), 60), turn('right', 70))])),
    ]),
  },
  {
    id: 'off-artillery', name: '벙커 포병', maker: OFFICIAL, level: 3, rating: 1250, shop: true,
    desc: '레이더로 벽 너머의 적을 찾아 박격포를 떨어뜨린다. 거리를 재서 포격 거리를 맞춘다.', tags: ['방어형'],
    parts: { chassis: 'heavy', mobility: 'treads', cpu: 'basic', sensor: 'radar', weapon: 'mortar', module: 'none' },
    colors: { main: '#6f8a5a', sub: '#25301e', glow: '#d8ffb0', skin: 'camo', back: 'banner' },
    program: program(({ ev, iff, b, s, cmp, face, aim, fire, back, fwd, turn, tturn, mrange }) => [
      ev('tick',
        iff(b('enemy_visible'),
          [aim(), mrange(s('enemy_dist')), fire(), iff(cmp('<', s('enemy_dist'), 200), [face(), back(90)])],
          [fwd(60), tturn('right', 12), iff(cmp('<', s('wall_dist'), 60), turn('right', 60))])),
    ]),
  },
];

function and2(a, c) { return { type: 'logic_operation', fields: { OP: 'AND' }, inputs: { A: { block: a }, B: { block: c } } }; }

export const TEMPLATES = [
  {
    id: 'blank', name: '빈 로봇', desc: '이벤트 블록만 놓여 있다.',
    parts: { chassis: 'std', mobility: 'wheels', cpu: 'basic', sensor: 'camera', weapon: 'gun', module: 'none' },
    program: program(({ ev, say }) => [ev('start', say('시스템 가동')), ev('tick')]),
  },
  {
    id: 'tpl-rush', name: '돌격형 뼈대', desc: '보이면 달려가 쏜다. 숫자와 조건을 바꿔 보자.',
    parts: { chassis: 'std', mobility: 'wheels', cpu: 'basic', sensor: 'camera', weapon: 'shot', module: 'none' },
    program: program(({ ev, iff, b, s, cmp, face, aim, fwd, fire, turn, tturn }) => [
      ev('tick', iff(b('enemy_visible'), [face(), aim(), fwd(100), fire()], [fwd(60), tturn('right', 9), iff(cmp('<', s('wall_dist'), 60), turn('right', 60))])),
    ]),
  },
  {
    id: 'tpl-dodge', name: '회피형 뼈대', desc: '탄환이 오면 옆으로 피한다.',
    parts: { chassis: 'light', mobility: 'legs', cpu: 'basic', sensor: 'wide', weapon: 'gun', module: 'none' },
    program: program(({ ev, iff, guard, b, s, cmp, face, aim, fire, strafe, turn, fwd, tturn }) => [
      ev('tick', guard(b('bullet_coming'), strafe('left'), aim(), fire()), iff(b('enemy_visible'), [face(), aim(), fire()], [fwd(70), tturn('right', 9), iff(cmp('<', s('wall_dist'), 60), turn('right', 50))])),
    ]),
  },
  {
    id: 'tpl-snipe', name: '저격형 뼈대', desc: '멀리서 조준해 쏜다.',
    parts: { chassis: 'std', mobility: 'hover', cpu: 'fast', sensor: 'scope', weapon: 'rail', module: 'none' },
    program: program(({ ev, iff, b, s, cmp, aim, fire, tturn, stop, fwd, turn }) => [
      ev('tick', iff(b('enemy_visible'), [stop(), aim(), fire()], [tturn('right', 6), fwd(40), iff(cmp('<', s('wall_dist'), 70), turn('right', 40))])),
    ]),
  },
];

export function findOfficial(id) { return OFFICIAL_ROBOTS.find((r) => r.id === id); }
