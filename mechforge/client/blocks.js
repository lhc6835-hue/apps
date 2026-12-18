// MECHFORGE block language for Blockly: definitions, toolbox, theme, renderer.
// The JSON that Blockly saves is exactly what shared/compile.js reads.
import * as Blockly from 'blockly/core';
import 'blockly/blocks';
import * as Ko from 'blockly/msg/ko';
import { SENSORS } from '../shared/compile.js';

Blockly.setLocale(Ko);

export const CAT = {
  event: '#d29a3a', move: '#3f8fd9', weapon: '#d9573f', sensor: '#2aa591', logic: '#7a6be0',
  math: '#4f9e58', state: '#b65fb9', memory: '#d77c33', func: '#c95b7d', misc: '#6f7d93',
};

const DIR_LR = [['오른쪽', 'right'], ['왼쪽', 'left']];
const num = (name) => ({ type: 'input_value', name, check: 'Number' });
const bool = (name) => ({ type: 'input_value', name, check: 'Boolean' });

const defs = [
  // ---- events (hats) ----
  { type: 'mf_on_start', message0: '▶  전투가 시작되면', nextStatement: null, style: 'event_blocks', tooltip: '전투가 시작될 때 한 번 실행해요.' },
  { type: 'mf_on_tick', message0: '↻  매 틱마다', nextStatement: null, style: 'event_blocks', tooltip: '1초에 20번, 매 틱마다 실행해요. 로봇 두뇌의 중심이에요.' },
  { type: 'mf_on_hit', message0: '✦  공격을 받으면', nextStatement: null, style: 'event_blocks', tooltip: '탄환에 맞은 다음 틱에 실행해요.' },
  { type: 'mf_on_wall', message0: '▣  벽에 부딪히면', nextStatement: null, style: 'event_blocks', tooltip: '벽이나 장애물에 막혔을 때 실행해요.' },
  { type: 'mf_on_seen', message0: '◉  적을 발견하면', nextStatement: null, style: 'event_blocks', tooltip: '적이 시야에 새로 들어왔을 때 실행해요.' },
  { type: 'mf_on_timer', message0: '⏱  %1 초마다', args0: [{ type: 'field_number', name: 'SEC', value: 2, min: 0.05, max: 90, precision: 0.05 }], nextStatement: null, style: 'event_blocks', tooltip: '정해 둔 간격마다 실행해요.' },

  // ---- movement ----
  { type: 'mf_move', message0: '%1 %2 % 속도로 이동', args0: [{ type: 'field_dropdown', name: 'DIR', options: [['앞으로', 'fwd'], ['뒤로', 'back']] }, num('SPEED')], previousStatement: null, nextStatement: null, style: 'move_blocks', tooltip: '속도는 0~100. 뒤로 갈 때는 70%까지만 나와요.' },
  { type: 'mf_turn', message0: '몸체를 %1 으로 %2 ° 돌리기', args0: [{ type: 'field_dropdown', name: 'DIR', options: DIR_LR }, num('DEG')], previousStatement: null, nextStatement: null, style: 'move_blocks', tooltip: '이동부의 회전 속도만큼 여러 틱에 걸쳐 돌아요.' },
  { type: 'mf_stop', message0: '멈추기', previousStatement: null, nextStatement: null, style: 'move_blocks' },
  { type: 'mf_face_enemy', message0: '적 쪽으로 몸 돌리기', previousStatement: null, nextStatement: null, style: 'move_blocks', tooltip: '적이 안 보이면 마지막으로 본 위치를 향해요(2초까지).' },
  { type: 'mf_strafe', message0: '%1 으로 옆걸음', args0: [{ type: 'field_dropdown', name: 'DIR', options: DIR_LR }], previousStatement: null, nextStatement: null, style: 'move_blocks', tooltip: '다리나 호버 이동부에서만 동작해요.' },

  // ---- weapons ----
  { type: 'mf_fire', message0: '발사', previousStatement: null, nextStatement: null, style: 'weapon_blocks', tooltip: '재장전이 끝났고 과열이 아니면 포탑 방향으로 쏴요.' },
  { type: 'mf_aim_enemy', message0: '포탑을 적에게 조준', previousStatement: null, nextStatement: null, style: 'weapon_blocks' },
  { type: 'mf_turret_turn', message0: '포탑을 %1 으로 %2 ° 돌리기', args0: [{ type: 'field_dropdown', name: 'DIR', options: DIR_LR }, num('DEG')], previousStatement: null, nextStatement: null, style: 'weapon_blocks' },
  { type: 'mf_turret_center', message0: '포탑을 정면으로', previousStatement: null, nextStatement: null, style: 'weapon_blocks' },
  { type: 'mf_aim_predict', message0: '적의 %1 초 뒤 위치를 예측 조준', args0: [num('SEC')], previousStatement: null, nextStatement: null, style: 'weapon_blocks', tooltip: '적의 지금 속도로 앞날 위치를 계산해 조준해요. 6사이클.' },
  { type: 'mf_module', message0: '모듈 작동', previousStatement: null, nextStatement: null, style: 'weapon_blocks', tooltip: '장착한 모듈(방어막, 부스터)을 켜요. 에너지가 필요해요.' },

  // ---- logic extras ----
  { type: 'mf_guard', message0: '우선 처리: %1 이면', args0: [bool('COND')], message1: '%1', args1: [{ type: 'input_statement', name: 'DO' }], message2: '이번 틱은 여기서 끝', previousStatement: null, nextStatement: null, style: 'logic_blocks', tooltip: '조건이 참이면 안쪽만 실행하고 이번 틱 실행을 끝내요. 회피나 위급 상황에 써요.' },

  // ---- math ----
  { type: 'math_single', message0: '%1 %2', args0: [{ type: 'field_dropdown', name: 'OP', options: [['절댓값', 'ABS'], ['부호 바꾸기', 'NEG'], ['제곱근', 'ROOT']] }, num('NUM')], output: 'Number', style: 'math_blocks' },
  { type: 'mf_minmax', message0: '%1 ( %2 , %3 )', args0: [{ type: 'field_dropdown', name: 'OP', options: [['작은 값', 'MIN'], ['큰 값', 'MAX']] }, num('A'), num('B')], inputsInline: true, output: 'Number', style: 'math_blocks' },
  { type: 'mf_angle_diff', message0: '각도 차이 %1 - %2', args0: [num('A'), num('B')], inputsInline: true, output: 'Number', style: 'math_blocks', tooltip: '-180~180 사이로 정리한 두 각도의 차이.' },
  { type: 'mf_tune', message0: '조정값 %1', args0: [{ type: 'field_number', name: 'NUM', value: 50 }], output: 'Number', style: 'math_blocks', tooltip: '훈련장의 자동 조정이 이 숫자를 바꿔 가며 최적값을 찾아요.' },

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
  defs.push({ type: (isBool ? 'mf_b_' : 'mf_s_') + k, message0: s.label, output: isBool ? 'Boolean' : 'Number', style: 'sensor_blocks', tooltip: '' });
}

Blockly.common.defineBlocksWithJsonArray(defs);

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
        const base = `${s.label}  ·  ${s.cost}사이클`;
        if (!live.sensors) return base;
        let v = live.sensors[k];
        if (s.kind === 'bool') v = v ? '참' : '거짓';
        return `${base}\n${(live.tick / 20).toFixed(2)}초 시점 값: ${v}`;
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
      B('mf_face_enemy'), B('mf_strafe'), B('mf_stop')] },
    { kind: 'category', name: '무기', colour: CAT.weapon, contents: [
      B('mf_fire'), B('mf_aim_enemy'), B('mf_aim_predict', { inputs: { SEC: shadowNum(0.5) } }),
      B('mf_turret_turn', { inputs: { DEG: shadowNum(10) } }), B('mf_turret_center'), B('mf_module')] },
    { kind: 'category', name: '센서', colour: CAT.sensor, contents: [
      ...Object.entries(SENSORS).filter(([, s]) => s.kind === 'bool').map(([k]) => B('mf_b_' + k)),
      { kind: 'sep', gap: 16 },
      ...Object.entries(SENSORS).filter(([, s]) => s.kind === 'num').map(([k]) => B('mf_s_' + k))] },
    { kind: 'category', name: '판단', colour: CAT.logic, contents: [
      B('controls_if'), B('controls_if', { extraState: { hasElse: true } }), B('mf_guard'),
      B('logic_compare', { inputs: { A: shadowNum(0), B: shadowNum(100) } }), B('logic_operation'), B('logic_negate'), B('logic_boolean'),
      B('controls_repeat_ext', { inputs: { TIMES: shadowNum(3) } })] },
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

// a smaller toolbox for learning missions: allow is a list of block types
// (null = everything). Variable, function and state categories stay out unless allowed.
const CUSTOM_CAT = { MF_VARIABLES: 'variables_set', PROCEDURE: 'procedures_defnoreturn' };
export function toolboxFor(allow) {
  if (!allow) return toolbox;
  const ok = new Set(allow);
  const contents = [];
  for (const c of toolbox.contents) {
    if (c.custom) { if (ok.has(CUSTOM_CAT[c.custom])) contents.push(c); continue; }
    const items = c.contents.filter((b) => b.kind !== 'block' || ok.has(b.type));
    while (items.length && items[items.length - 1].kind === 'sep') items.pop();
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
    move_blocks: style(CAT.move), weapon_blocks: style(CAT.weapon), sensor_blocks: style(CAT.sensor),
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
