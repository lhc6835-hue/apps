// MECHFORGE block language for Blockly: definitions, toolbox, theme, renderer.
// The JSON that Blockly saves is exactly what shared/compile.js reads.
import * as Blockly from 'blockly/core';
import 'blockly/blocks';
import * as Ko from 'blockly/msg/ko';
import { SENSORS, BLOCK_NEEDS, NEED_LABEL, MODULE_BLOCKS } from '../shared/compile.js';
import { features } from '../shared/parts.js';
import { useInGameDialogs } from './widgets.js';

Blockly.setLocale(Ko);
// Blockly's own Korean wording uses math notation ("랜덤정수(1<= n <=100)") and stiff
// phrasing. Keep the real terms (랜덤 정수, 매개변수, 반환값) but say them as sentences.
Object.assign(Blockly.Msg, {
  MATH_RANDOM_INT_TITLE: '%1 부터 %2 사이의 랜덤 정수',
  MATH_RANDOM_INT_TOOLTIP: '두 수 사이(양 끝 포함)에서 랜덤 정수 하나를 골라요. 예: 1 부터 6 이면 1~6 중 하나.',
  MATH_ROUND_TOOLTIP: '반올림, 올림, 버림으로 정수로 만들어요. 예: 3.5 → 4 / 4 / 3',
  MATH_NUMBER_TOOLTIP: '숫자 값이에요.',
  MATH_ARITHMETIC_TOOLTIP_ADD: '두 수의 합이에요.',
  MATH_ARITHMETIC_TOOLTIP_MINUS: '앞의 수에서 뒤의 수를 뺀 값이에요.',
  MATH_ARITHMETIC_TOOLTIP_MULTIPLY: '두 수의 곱이에요.',
  MATH_ARITHMETIC_TOOLTIP_DIVIDE: '앞의 수를 뒤의 수로 나눈 값이에요.',
  MATH_ARITHMETIC_TOOLTIP_POWER: '거듭제곱이에요. 예: 2 ^ 3 = 8',
  MATH_SINGLE_TOOLTIP_ABS: '절댓값이에요. 예: -30 → 30',
  MATH_SINGLE_TOOLTIP_NEG: '부호를 바꿔요. 예: 30 → -30',
  MATH_SINGLE_TOOLTIP_ROOT: '제곱근이에요. 예: 9 → 3',
  MATH_CHANGE_TITLE: '%1 에 %2 더하기',
  MATH_CHANGE_TOOLTIP: '변수 "%1" 에 이 값을 더해요. 음수를 넣으면 빼져요.',
  LOGIC_BOOLEAN_TOOLTIP: '참 또는 거짓 중 하나를 골라요.',
  LOGIC_COMPARE_TOOLTIP_EQ: '두 값이 같으면 참이에요.',
  LOGIC_COMPARE_TOOLTIP_NEQ: '두 값이 다르면 참이에요.',
  LOGIC_COMPARE_TOOLTIP_LT: '왼쪽 값이 오른쪽보다 작으면 참이에요.',
  LOGIC_COMPARE_TOOLTIP_LTE: '왼쪽 값이 오른쪽보다 작거나 같으면 참이에요.',
  LOGIC_COMPARE_TOOLTIP_GT: '왼쪽 값이 오른쪽보다 크면 참이에요.',
  LOGIC_COMPARE_TOOLTIP_GTE: '왼쪽 값이 오른쪽보다 크거나 같으면 참이에요.',
  LOGIC_OPERATION_TOOLTIP_AND: '양쪽 조건이 모두 맞아야 참이에요.',
  LOGIC_OPERATION_TOOLTIP_OR: '둘 중 하나만 맞아도 참이에요.',
  LOGIC_NEGATE_TITLE: '%1 (이)가 아니다',
  LOGIC_NEGATE_TOOLTIP: '참은 거짓으로, 거짓은 참으로 뒤집어요.',
  CONTROLS_IF_MSG_ELSEIF: '아니고 만약',
  CONTROLS_IF_ELSEIF_TITLE_ELSEIF: '아니고 만약',
  CONTROLS_IF_TOOLTIP_1: '조건이 맞으면 안쪽 블록을 실행해요.',
  CONTROLS_IF_TOOLTIP_2: '조건이 맞으면 위쪽 블록을, 아니면 아래쪽 블록을 실행해요.',
  CONTROLS_IF_TOOLTIP_3: '위에서부터 조건을 하나씩 확인해서, 처음 맞는 칸의 블록만 실행해요.',
  CONTROLS_IF_TOOLTIP_4: '위에서부터 조건을 하나씩 확인해서, 처음 맞는 칸의 블록만 실행해요. 하나도 안 맞으면 "아니라면" 칸을 실행해요.',
  CONTROLS_IF_IF_TOOLTIP: '"아니고 만약"이나 "아니라면" 칸을 끌어다 넣거나 빼서 블록 모양을 바꿔요.',
  CONTROLS_IF_ELSEIF_TOOLTIP: '조건을 하나 더 확인하는 칸을 더해요.',
  CONTROLS_IF_ELSE_TOOLTIP: '어떤 조건도 맞지 않을 때 실행할 칸을 더해요.',
  CONTROLS_REPEAT_TITLE: '%1 번 반복하기',
  CONTROLS_REPEAT_TOOLTIP: '안쪽 블록을 정한 횟수만큼 되풀이해요.',
  VARIABLES_SET: '%1 을(를) %2 (으)로 정하기',
  VARIABLES_SET_TOOLTIP: '변수에 값을 저장해요. 전에 있던 값은 덮어써요.',
  VARIABLES_GET_TOOLTIP: '변수에 저장된 값이에요.',
  VARIABLES_SET_CREATE_GET: '"%1" 값 블록 만들기',
  VARIABLES_GET_CREATE_SET: '"%1" 정하기 블록 만들기',
  PROCEDURES_DEFNORETURN_TITLE: '함수 만들기',
  PROCEDURES_DEFRETURN_TITLE: '함수 만들기',
  PROCEDURES_DEFRETURN_RETURN: '반환할 값',
  PROCEDURES_DEFNORETURN_TOOLTIP: '블록 묶음에 이름을 붙여 함수로 만들어요. 같은 동작을 여러 곳에서 쓸 때 편해요.',
  PROCEDURES_DEFRETURN_TOOLTIP: '계산 결과를 반환하는 함수를 만들어요.',
  PROCEDURES_CALLNORETURN_TOOLTIP: '"%1" 함수를 실행해요.',
  PROCEDURES_CALLRETURN_TOOLTIP: '"%1" 함수를 실행하고 반환값을 써요.',
  PROCEDURES_BEFORE_PARAMS: '매개변수:',
  PROCEDURES_CALL_BEFORE_PARAMS: '매개변수:',
  PROCEDURES_MUTATORCONTAINER_TITLE: '매개변수',
  PROCEDURES_MUTATORCONTAINER_TOOLTIP: '이 함수의 매개변수를 더하거나 빼요.',
  PROCEDURES_MUTATORARG_TITLE: '매개변수 이름:',
  PROCEDURES_MUTATORARG_TOOLTIP: '함수가 받을 매개변수 하나예요.',
  PROCEDURES_IFRETURN_TOOLTIP: '조건이 참이면 여기서 함수를 끝내고 값을 반환해요.',
  PROCEDURES_IFRETURN_WARNING: '이 블록은 "함수 만들기" 블록 안에서만 쓸 수 있어요.',
  PROCEDURES_DEF_DUPLICATE_WARNING: '매개변수 이름이 서로 겹쳐요.',
  PROCEDURES_DEFNORETURN_COMMENT: '이 함수가 하는 일을 적어 주세요',
  PROCEDURES_DEFRETURN_COMMENT: '이 함수가 하는 일을 적어 주세요',
  PROCEDURES_CALL_DISABLED_DEF_WARNING: '"%1" 함수 만들기 블록이 꺼져 있어서 실행할 수 없어요.',
});

// what each sensor value means, in plain words (shown when hovering the block)
const SENSOR_HELP = {
  enemy_dist: '적까지의 거리예요. 경기장 가로 길이가 960 이에요. 적이 안 보이면 9999 가 나와요.',
  enemy_dir: '적이 내 몸 정면에서 몇 도 옆에 있는지예요. 0 이면 정면, + 면 오른쪽, - 면 왼쪽이에요. 적이 안 보이면 0.',
  turret_dir: '포탑이 몸 정면에서 몇 도 돌아가 있는지예요. + 면 오른쪽, - 면 왼쪽이에요.',
  my_hp: '내 체력이에요. 0 이 되면 져요.',
  enemy_hp: '적의 체력이에요.',
  wall_dist: '몸이 향한 쪽으로 벽이나 장애물까지의 거리예요.',
  energy: '모듈(방어막, 부스터)을 쓰는 데 드는 에너지예요. 0~100 이고 시간이 지나면 다시 차요.',
  heat: '쏠 때마다 올라가는 열이에요. 100 이 되면 과열돼서 35 까지 식을 때까지 못 쏴요.',
  bullet_dir: '가장 위험한 적 탄환이 어느 쪽에서 오는지예요. + 면 오른쪽, - 면 왼쪽이에요.',
  hit_dir: '마지막으로 맞은 탄환이 날아온 쪽이에요. + 면 오른쪽, - 면 왼쪽이에요.',
  time: '전투가 시작되고 몇 초 지났는지예요. 전투는 90초예요.',
  enemy_visible: '적이 센서 시야 안에 있으면 참이에요.',
  bullet_coming: '적 탄환이 곧 나에게 맞을 것 같으면 참이에요.',
  can_fire: '재장전이 끝났고 과열도 아니어서 지금 쏠 수 있으면 참이에요.',
  aimed: '"적을 조준"이나 "예측 조준"으로 정한 방향까지 포탑이 이번 차례 안에 돌아가면 참이에요. 예측 조준은 일부러 적보다 앞을 겨누니까, 적 방향 대신 이걸로 쏠지 정하세요.',
  overheated: '열이 너무 올라서 잠깐 쏠 수 없는 상태면 참이에요.',
  module_ready: '모듈이 준비됐고 에너지도 넉넉하면 참이에요.',
  cpu_left: '이번 차례에 쓸 수 있는 계산량이 얼마나 남았는지예요. 무거운 계산을 할지 말지 정할 때 써요.',
  enemy_speed: '적이 1초에 몇 만큼 움직이고 있는지예요. 0 이면 멈춰 있어요.',
  enemy_x: '적의 가로 위치예요. 왼쪽 끝이 0, 오른쪽 끝이 960 이에요. 레이더 범위 밖이면 -1.',
  enemy_y: '적의 세로 위치예요. 위쪽 끝이 0, 아래쪽 끝이 540 이에요. 레이더 범위 밖이면 -1.',
  my_x: '내 가로 위치예요. 왼쪽 끝이 0, 오른쪽 끝이 960 이에요.',
  my_y: '내 세로 위치예요. 위쪽 끝이 0, 아래쪽 끝이 540 이에요.',
  enemy_heat: '적의 열이에요(0~100). 100 에 가까우면 곧 과열돼서 못 쏴요. 그때가 공격할 기회예요.',
  laser_charge: '레이저가 얼마나 충전됐는지예요. 0~100(%)이고 100 이면 가장 세게 나가요.',
  my_missiles: '지금 날아가고 있는 내 미사일 수예요.',
  my_mines: '깔아 둔 지뢰 중 아직 터지지 않은 수예요.',
  enemy_burning: '적이 불타는 중이면 참이에요. 타는 동안 계속 피해를 입어요.',
  dash_ready: '대시를 다시 쓸 수 있으면 참이에요.',
  cloaked: '내가 은신 중이면 참이에요. 쏘면 은신이 풀려요.',
  jammed: '적의 EMP에 맞아 잠깐 센서와 모듈이 멈춘 상태면 참이에요.',
};

export const CAT = {
  event: '#d29a3a', move: '#3f8fd9', weapon: '#d9573f', sensor: '#2aa591', logic: '#7a6be0',
  math: '#4f9e58', state: '#b65fb9', memory: '#d77c33', func: '#c95b7d', misc: '#6f7d93', part: '#c79a2e',
};

const DIR_LR = [['오른쪽', 'right'], ['왼쪽', 'left']];
const MODULE_TIPS = {
  shield: '방어막을 켜서 잠깐 동안 받는 피해를 줄여요. 에너지가 들어요.',
  boost: '잠깐 동안 이동 속도를 크게 올려요. 에너지가 들어요.',
  repair: '수리 드론이 잠깐 동안 체력을 조금씩 채워 줘요. 에너지가 들어요.',
  overclock: '잠깐 동안 계산량 한도가 2배가 돼요. 대신 열이 계속 올라요.',
  mine: '지금 자리에 지뢰를 깔아요. 잠시 뒤부터 적이 밟으면 터져요. 한 번에 깔아 둘 수 있는 수가 정해져 있어요.',
  cloak: '잠깐 동안 먼 거리에서 적 카메라에 안 보여요. 가까이 가거나 쏘면 풀려요. 열화상 센서에는 보여요.',
  emp: '주변에 EMP를 터뜨려요. 범위 안의 적은 잠깐 센서와 모듈을 못 써요.',
};
const num = (name) => ({ type: 'input_value', name, check: 'Number' });
const bool = (name) => ({ type: 'input_value', name, check: 'Boolean' });

const defs = [
  // ---- events (hats) ----
  { type: 'mf_on_start', message0: '▶  전투가 시작되면', nextStatement: null, style: 'event_blocks', tooltip: '전투가 시작될 때 한 번 실행해요.' },
  { type: 'mf_on_tick', message0: '↻  계속 반복하기', nextStatement: null, style: 'event_blocks', tooltip: '전투 내내 1초에 20번씩, 아래 블록을 위에서부터 차례로 실행해요. 로봇 두뇌의 중심이에요.' },
  { type: 'mf_on_hit', message0: '✦  공격을 받으면', nextStatement: null, style: 'event_blocks', tooltip: '탄환에 맞으면 바로 실행해요.' },
  { type: 'mf_on_wall', message0: '▣  벽에 부딪히면', nextStatement: null, style: 'event_blocks', tooltip: '벽이나 장애물에 막혔을 때 실행해요.' },
  { type: 'mf_on_seen', message0: '◉  적을 발견하면', nextStatement: null, style: 'event_blocks', tooltip: '적이 시야에 새로 들어왔을 때 실행해요.' },
  { type: 'mf_on_timer', message0: '⏱  %1 초마다', args0: [{ type: 'field_number', name: 'SEC', value: 2, min: 0.05, max: 90, precision: 0.05 }], nextStatement: null, style: 'event_blocks', tooltip: '정해 둔 간격마다 실행해요.' },

  // ---- movement ----
  { type: 'mf_move', message0: '%1 %2 % 속도로 이동', args0: [{ type: 'field_dropdown', name: 'DIR', options: [['앞으로', 'fwd'], ['뒤로', 'back']] }, num('SPEED')], previousStatement: null, nextStatement: null, style: 'move_blocks', tooltip: '속도는 0~100. 뒤로 갈 때는 70%까지만 나와요.' },
  { type: 'mf_turn', message0: '몸체를 %1 으로 %2 ° 돌리기', args0: [{ type: 'field_dropdown', name: 'DIR', options: DIR_LR }, num('DEG')], previousStatement: null, nextStatement: null, style: 'move_blocks', tooltip: '이동부의 회전 속도에 맞춰 여러 차례에 걸쳐 돌아요.' },
  { type: 'mf_stop', message0: '멈추기', previousStatement: null, nextStatement: null, style: 'move_blocks' },
  { type: 'mf_face_enemy', message0: '적 쪽으로 몸 돌리기', previousStatement: null, nextStatement: null, style: 'move_blocks', tooltip: '적이 안 보이면 마지막으로 본 위치를 향해요(2초까지).' },
  { type: 'mf_strafe', message0: '%1 으로 옆걸음', args0: [{ type: 'field_dropdown', name: 'DIR', options: DIR_LR }], previousStatement: null, nextStatement: null, style: 'move_blocks', tooltip: '다리나 호버 이동부에서만 동작해요.' },

  // ---- weapons ----
  { type: 'mf_fire', message0: '발사', previousStatement: null, nextStatement: null, style: 'weapon_blocks', tooltip: '재장전이 끝났고 과열이 아니면 포탑 방향으로 쏴요.' },
  { type: 'mf_aim_enemy', message0: '포탑을 적에게 조준', previousStatement: null, nextStatement: null, style: 'weapon_blocks' },
  { type: 'mf_turret_turn', message0: '포탑을 %1 으로 %2 ° 돌리기', args0: [{ type: 'field_dropdown', name: 'DIR', options: DIR_LR }, num('DEG')], previousStatement: null, nextStatement: null, style: 'weapon_blocks' },
  { type: 'mf_turret_center', message0: '포탑을 정면으로', previousStatement: null, nextStatement: null, style: 'weapon_blocks' },
  { type: 'mf_aim_predict', message0: '적의 %1 초 뒤 위치를 예측 조준', args0: [num('SEC')], previousStatement: null, nextStatement: null, style: 'weapon_blocks', tooltip: '적이 지금처럼 움직인다고 치고, 몇 초 뒤에 있을 자리를 겨눠요. 계산량 6.' },
  { type: 'mf_module', message0: '모듈 작동', previousStatement: null, nextStatement: null, style: 'weapon_blocks', tooltip: '장착한 모듈을 켜요. 에너지가 필요해요.' },

  // ---- part blocks: only in the toolbox when the part is equipped ----
  { type: 'mf_dash', message0: '⇢ %1 으로 대시', args0: [{ type: 'field_dropdown', name: 'DIR', options: [['앞', 'f'], ['뒤', 'b'], ['왼쪽', 'l'], ['오른쪽', 'r']] }], previousStatement: null, nextStatement: null, style: 'part_blocks', tooltip: '추진기로 순간적으로 빠르게 미끄러져요. 쓰고 나면 잠깐 다시 못 써요. 에너지가 들어요.' },
  { type: 'mf_teleport', message0: '⌖ %1 으로 %2 만큼 순간이동', args0: [{ type: 'field_dropdown', name: 'DIR', options: [['앞', 'f'], ['뒤', 'b'], ['왼쪽', 'l'], ['오른쪽', 'r']] }, num('DIST')], previousStatement: null, nextStatement: null, style: 'part_blocks', tooltip: '몸이 향한 방향을 기준으로 순간이동해요. 벽 안으로는 못 들어가서, 막히면 가능한 만큼만 가요. 최대 거리는 텔레포터마다 달라요.' },
  { type: 'mf_laser_charge', message0: '레이저 충전하기', previousStatement: null, nextStatement: null, style: 'part_blocks', tooltip: '이번 차례 동안 레이저를 충전해요. 충전할수록 다음 한 발이 세지만, 열이 오르고 이동 속도가 절반이 돼요. 쏘면 충전이 0 이 돼요.' },
  { type: 'mf_mortar_range', message0: '포격 거리를 %1 로 정하기', args0: [num('RANGE')], previousStatement: null, nextStatement: null, style: 'part_blocks', tooltip: '박격포탄이 떨어질 거리예요. 장애물은 넘어가요. 너무 가까이(120 미만)는 못 쏴요. "적 거리" 센서를 넣으면 적 위치에 떨어져요.' },
  ...Object.entries(MODULE_BLOCKS).map(([k, [type, label]]) => ({ type, message0: '✚ ' + label, previousStatement: null, nextStatement: null, style: 'part_blocks', tooltip: MODULE_TIPS[k] })),

  // ---- logic extras ----
  { type: 'mf_wait', message0: '%1 초 기다리기', args0: [num('SEC')], previousStatement: null, nextStatement: null, style: 'logic_blocks', tooltip: '여기서 정한 시간만큼 멈췄다가 다음 블록부터 이어서 실행해요. 기다리는 동안에도 이동은 계속되고, 다른 이벤트는 따로 실행돼요. 1초는 20틱이에요.' },
  { type: 'mf_guard', message0: '우선 처리: %1 이면', args0: [bool('COND')], message1: '%1', args1: [{ type: 'input_statement', name: 'DO' }], message2: '이번 차례는 여기서 끝', previousStatement: null, nextStatement: null, style: 'logic_blocks', tooltip: '조건이 맞으면 안쪽 블록만 실행하고, 이번 차례의 나머지 블록은 건너뛰어요. 피하기처럼 급한 일에 써요.' },

  // ---- math ----
  { type: 'math_single', message0: '%1 %2', args0: [{ type: 'field_dropdown', name: 'OP', options: [['절댓값', 'ABS'], ['부호 바꾸기', 'NEG'], ['제곱근', 'ROOT']] }, num('NUM')], output: 'Number', style: 'math_blocks' },
  { type: 'mf_minmax', message0: '%1 ( %2 , %3 )', args0: [{ type: 'field_dropdown', name: 'OP', options: [['작은 값', 'MIN'], ['큰 값', 'MAX']] }, num('A'), num('B')], inputsInline: true, output: 'Number', style: 'math_blocks' },
  { type: 'mf_angle_diff', message0: '각도 차이 %1 - %2', args0: [num('A'), num('B')], inputsInline: true, output: 'Number', style: 'math_blocks', tooltip: '두 방향이 몇 도 차이 나는지 알려 줘요. 결과는 -180 부터 180 사이로 나와요.' },
  { type: 'mf_tune', message0: '실험할 숫자 %1', args0: [{ type: 'field_number', name: 'NUM', value: 50 }], output: 'Number', style: 'math_blocks', tooltip: '숫자 값이에요. 바꿔 가며 실험할 값을 이 블록에 두면 나중에 찾기 쉬워요.' },

  // ---- state ----
  { type: 'mf_state', message0: '상태가 %1 일 때', args0: [{ type: 'field_input', name: 'NAME', text: '탐색' }], message1: '%1', args1: [{ type: 'input_statement', name: 'DO' }], previousStatement: null, nextStatement: null, style: 'state_blocks', tooltip: '로봇이 이 상태일 때만 안쪽을 실행해요.' },
  { type: 'mf_goto', message0: '상태를 %1 (으)로 바꾸기', args0: [{ type: 'field_input', name: 'NAME', text: '추격' }], previousStatement: null, nextStatement: null, style: 'state_blocks' },
  { type: 'mf_state_is', message0: '상태가 %1 인가?', args0: [{ type: 'field_input', name: 'NAME', text: '탐색' }], output: 'Boolean', style: 'state_blocks' },

  // ---- memory ----
  { type: 'mf_memory_set', message0: '기억 %1 에 %2 저장', args0: [{ type: 'field_input', name: 'KEY', text: '적위치' }, num('VALUE')], previousStatement: null, nextStatement: null, style: 'variable_blocks', tooltip: '이름표를 붙여 숫자를 저장해요. 전투가 끝날 때까지 남아요.' },
  { type: 'mf_memory_get', message0: '기억 %1', args0: [{ type: 'field_input', name: 'KEY', text: '적위치' }], output: 'Number', style: 'variable_blocks' },

  // ---- misc ----
  { type: 'mf_say', message0: '말풍선 %1', args0: [{ type: 'field_input', name: 'TEXT', text: '발견!' }], previousStatement: null, nextStatement: null, style: 'misc_blocks', tooltip: '로봇 머리 위에 2초 동안 글을 띄워요. 디버깅에 좋아요.' },
];

for (const [k, s] of Object.entries(SENSORS)) {
  const isBool = s.kind === 'bool';
  defs.push({ type: (isBool ? 'mf_b_' : 'mf_s_') + k, message0: s.need ? '◆ ' + s.label : s.label, output: isBool ? 'Boolean' : 'Number', style: 'sensor_blocks', tooltip: '' });
}

// plain explanations for blocks that had none
const EXTRA_TIPS = {
  mf_stop: '움직임과 회전을 모두 멈춰요.',
  mf_aim_enemy: '포탑을 적 쪽으로 돌려요. 적이 안 보이면 마지막으로 본 자리를 겨눠요.',
  mf_turret_turn: '몸은 그대로 두고 포탑만 돌려요.',
  mf_turret_center: '포탑을 몸 정면 쪽으로 되돌려요.',
  mf_minmax: '두 수 중에서 작은 값(또는 큰 값)을 골라요. 값이 너무 커지거나 작아지지 않게 막을 때 써요.',
  mf_state: '로봇의 지금 상태가 이 이름일 때만 안쪽 블록을 실행해요.',
  mf_goto: '로봇의 상태를 바꿔요. 다음 차례부터 그 상태의 블록이 실행돼요.',
  mf_state_is: '로봇의 지금 상태가 이 이름이면 참이에요.',
  mf_memory_get: '기억해 둔 값을 꺼내요. 저장한 적이 없으면 0 이에요.',
};
for (const d of defs) if (!d.tooltip && EXTRA_TIPS[d.type]) d.tooltip = EXTRA_TIPS[d.type];
const MATH_SINGLE_TIPS = { ABS: 'MATH_SINGLE_TOOLTIP_ABS', NEG: 'MATH_SINGLE_TOOLTIP_NEG', ROOT: 'MATH_SINGLE_TOOLTIP_ROOT' };

Blockly.common.defineBlocksWithJsonArray(defs);
{
  const def = Blockly.Blocks.math_single, orig = def.init;
  def.init = function () { orig.call(this); this.setTooltip(() => Blockly.Msg[MATH_SINGLE_TIPS[this.getFieldValue('OP')]] || ''); };
}

// live values in tooltips: the editor sets this to look values up at the
// tick being viewed
export const live = { sensors: null, tick: -1 };
for (const k of Object.keys(SENSORS)) {
  for (const pre of ['mf_s_', 'mf_b_']) {
    const def = Blockly.Blocks[pre + k];
    if (!def) continue;
    const orig = def.init;
    def.init = function () {
      orig.call(this);
      this.setTooltip(() => {
        const s = SENSORS[k];
        const base = `${SENSOR_HELP[k] || s.label}\n(계산량 ${s.cost}${s.need ? ' · ' + NEED_LABEL[s.need] + ' 장착 시' : ''})`;
        if (!live.sensors) return base;
        let v = live.sensors[k];
        if (s.kind === 'bool') v = v ? '참' : '거짓';
        return `${base}\n지금 보고 있는 ${(live.tick / 20).toFixed(2)}초의 값: ${v}`;
      });
    };
  }
}

// ---------------------------------------------------------------------------
// toolbox
const shadowNum = (n) => ({ shadow: { type: 'math_number', fields: { NUM: n } } });
const B = (type, extra = {}) => ({ kind: 'block', type, ...extra });

export const toolbox = {
  kind: 'categoryToolbox',
  contents: [
    { kind: 'category', name: '이벤트', colour: CAT.event, contents: [B('mf_on_tick'), B('mf_on_start'), B('mf_on_seen'), B('mf_on_hit'), B('mf_on_wall'), B('mf_on_timer')] },
    { kind: 'category', name: '이동', colour: CAT.move, contents: [
      B('mf_move', { fields: { DIR: 'fwd' }, inputs: { SPEED: shadowNum(100) } }),
      B('mf_turn', { inputs: { DEG: shadowNum(30) } }),
      B('mf_face_enemy'), B('mf_strafe'), B('mf_stop'),
      B('mf_dash', { fields: { DIR: 'l' } }), B('mf_teleport', { fields: { DIR: 'l' }, inputs: { DIST: shadowNum(150) } })] },
    { kind: 'category', name: '무기', colour: CAT.weapon, contents: [
      B('mf_fire'), B('mf_aim_enemy'), B('mf_aim_predict', { inputs: { SEC: shadowNum(0.5) } }),
      B('mf_turret_turn', { inputs: { DEG: shadowNum(10) } }), B('mf_turret_center'),
      B('mf_laser_charge'), B('mf_mortar_range', { inputs: { RANGE: shadowNum(300) } })] },
    { kind: 'category', name: '모듈', colour: CAT.part, contents: Object.values(MODULE_BLOCKS).map(([t]) => B(t)) },
    { kind: 'category', name: '센서', colour: CAT.sensor, contents: [
      ...Object.entries(SENSORS).filter(([, s]) => s.kind === 'bool').map(([k]) => B('mf_b_' + k)),
      { kind: 'sep', gap: 16 },
      ...Object.entries(SENSORS).filter(([, s]) => s.kind === 'num').map(([k]) => B('mf_s_' + k))] },
    { kind: 'category', name: '판단', colour: CAT.logic, contents: [
      B('controls_if'), B('controls_if', { extraState: { hasElse: true } }), B('mf_guard'),
      B('logic_compare', { inputs: { A: shadowNum(0), B: shadowNum(100) } }), B('logic_operation'), B('logic_negate'), B('logic_boolean'),
      B('controls_repeat_ext', { inputs: { TIMES: shadowNum(3) } }),
      B('mf_wait', { inputs: { SEC: shadowNum(1) } })] },
    { kind: 'category', name: '계산', colour: CAT.math, contents: [
      B('math_number', { fields: { NUM: 0 } }),
      B('math_arithmetic', { inputs: { A: shadowNum(1), B: shadowNum(1) } }),
      B('math_single', { fields: { OP: 'ABS' }, inputs: { NUM: shadowNum(-30) } }),
      B('mf_minmax', { inputs: { A: shadowNum(0), B: shadowNum(100) } }),
      B('mf_angle_diff', { inputs: { A: shadowNum(0), B: shadowNum(0) } }),
      B('math_round', { inputs: { NUM: shadowNum(3.5) } }),
      B('math_random_int', { inputs: { FROM: shadowNum(1), TO: shadowNum(100) } }),
      B('mf_tune')] },
    { kind: 'category', name: '상태', colour: CAT.state, contents: [B('mf_state'), B('mf_goto'), B('mf_state_is')] },
    { kind: 'category', name: '변수·기억', colour: CAT.memory, custom: 'MF_VARIABLES' },
    { kind: 'category', name: '함수', colour: CAT.func, custom: 'PROCEDURE' },
    { kind: 'category', name: '기타', colour: CAT.misc, contents: [B('mf_say')] },
  ],
};

// The toolbox for one robot: blocks for parts it doesn't have are left out
// (BLOCK_NEEDS), and learning missions narrow it further to `allow`.
// Variable, function and state categories stay out of missions unless allowed.
const CUSTOM_CAT = { MF_VARIABLES: 'variables_set', PROCEDURE: 'procedures_defnoreturn' };
export function toolboxFor(allow, parts) {
  const ok = allow ? new Set(allow) : null;
  if (ok?.has('mf_module')) for (const [t] of Object.values(MODULE_BLOCKS)) ok.add(t);
  const feat = features(parts);
  const has = (type) => { const need = BLOCK_NEEDS[type]; return !need || feat.has(need); };
  const contents = [];
  for (const c of toolbox.contents) {
    if (c.custom) { if (!ok || ok.has(CUSTOM_CAT[c.custom])) contents.push(c); continue; }
    const items = c.contents.filter((b) => b.kind !== 'block' || ((!ok || ok.has(b.type)) && has(b.type)));
    while (items.length && items[items.length - 1].kind === 'sep') items.pop();
    while (items.length && items[0].kind === 'sep') items.shift();
    if (items.some((b) => b.kind === 'block')) contents.push({ ...c, contents: items });
  }
  return { ...toolbox, contents };
}

export function registerVariableCategory(ws) {
  ws.registerToolboxCategoryCallback('MF_VARIABLES', (w) => {
    const list = Blockly.Variables.flyoutCategoryBlocks(w);
    const xml = Blockly.utils.xml;
    const mk = (type, inner = '') => { const el = xml.textToDom(`<block type="${type}">${inner}</block>`); return el; };
    return [
      ...Blockly.Variables.flyoutCategory(w).slice(0, 1),
      ...list,
      xml.textToDom('<sep gap="24"></sep>'),
      mk('mf_memory_set', '<value name="VALUE"><shadow type="math_number"><field name="NUM">0</field></shadow></value>'),
      mk('mf_memory_get'),
    ];
  });
}

// ---------------------------------------------------------------------------
// theme + renderer
const style = (c) => ({ colourPrimary: c, colourSecondary: c, colourTertiary: shadeHex(c, 0.7) });
export const theme = Blockly.Theme.defineTheme('mechforge', {
  base: Blockly.Themes.Classic,
  blockStyles: {
    event_blocks: { ...style(CAT.event), hat: 'cap' },
    move_blocks: style(CAT.move), part_blocks: style(CAT.part), weapon_blocks: style(CAT.weapon), sensor_blocks: style(CAT.sensor),
    logic_blocks: style(CAT.logic), loop_blocks: style(CAT.logic), math_blocks: style(CAT.math),
    state_blocks: style(CAT.state), variable_blocks: style(CAT.memory), variable_dynamic_blocks: style(CAT.memory),
    procedure_blocks: style(CAT.func), misc_blocks: style(CAT.misc), text_blocks: style(CAT.misc), list_blocks: style(CAT.misc), colour_blocks: style(CAT.misc),
  },
  categoryStyles: {},
  componentStyles: {
    workspaceBackgroundColour: '#161c28', toolboxBackgroundColour: '#1b2231', toolboxForegroundColour: '#c9d3e3',
    flyoutBackgroundColour: '#202839', flyoutForegroundColour: '#c9d3e3', flyoutOpacity: 0.97,
    scrollbarColour: '#3a4559', scrollbarOpacity: 0.7, insertionMarkerColour: '#ffffff', insertionMarkerOpacity: 0.35,
    cursorColour: '#3fe0b5', selectedGlowColour: '#3fe0b5',
  },
  fontStyle: { family: 'Pretendard, "Apple SD Gothic Neo", "Malgun Gothic", sans-serif', weight: '600', size: 11.5 },
  startHats: true,
});

function shadeHex(hex, k) {
  const n = parseInt(hex.slice(1), 16);
  const r = Math.round(((n >> 16) & 255) * k), g = Math.round(((n >> 8) & 255) * k), b = Math.round((n & 255) * k);
  return '#' + ((1 << 24) | (r << 16) | (g << 8) | b).toString(16).slice(1);
}

class MFConstants extends Blockly.zelos.ConstantProvider {
  constructor() {
    super();
    this.CORNER_RADIUS = 3;
    this.FIELD_BORDER_RECT_RADIUS = 4;
    this.FIELD_TEXT_FONTSIZE = 11.5;
    this.FIELD_TEXT_FONTWEIGHT = '600';
    this.FIELD_TEXT_FONTFAMILY = 'Pretendard, "Apple SD Gothic Neo", "Malgun Gothic", sans-serif';
    this.MIN_BLOCK_HEIGHT = 10 * this.GRID_UNIT;
    this.STATEMENT_INPUT_NOTCH_OFFSET = this.NOTCH_OFFSET_LEFT;
  }
}
class MFRenderer extends Blockly.zelos.Renderer {
  makeConstants_() { return new MFConstants(); }
}
Blockly.blockRendering.register('mechforge', MFRenderer);

export { Blockly };

// the blocks a part adds, as their labels (for the shop and hardware screens)
const BASE_PARTS = { chassis: 'std', mobility: 'wheels', cpu: 'basic', sensor: 'camera', weapon: 'gun', module: 'none' };
const labelOf = (type) => {
  const d = defs.find((x) => x.type === type);
  if (!d) return type;
  return d.message0.replace(/%\d/g, '…').replace(/^[◆✚⇢⌖]\s*/, '').replace(/\s+/g, ' ').trim();
};
export function partBlockLabels(slot, id) {
  const base = features(BASE_PARTS);
  const f = features({ ...BASE_PARTS, [slot]: id });
  const added = [...f].filter((x) => !base.has(x) && x !== 'module');
  return Object.entries(BLOCK_NEEDS).filter(([t, need]) => added.includes(need) && t !== 'mf_module').map(([t]) => labelOf(t));
}

useInGameDialogs(Blockly);
