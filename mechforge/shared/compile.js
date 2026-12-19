// Blockly JSON serialization -> bytecode for the battle VM.
// Runs on the server too (no Blockly needed): the canonical program format is
// the workspace JSON that the editor saves.
import { features } from './parts.js';

export const SENSORS = {
  // number sensors
  enemy_dist:   { label: '적 거리', cost: 1, kind: 'num' },
  enemy_dir:    { label: '적 방향', cost: 1, kind: 'num' },
  turret_dir:   { label: '포탑 방향', cost: 1, kind: 'num' },
  my_hp:        { label: '내 HP', cost: 1, kind: 'num' },
  enemy_hp:     { label: '적 HP', cost: 1, kind: 'num' },
  wall_dist:    { label: '앞쪽 벽까지 거리', cost: 1, kind: 'num' },
  energy:       { label: '내 에너지', cost: 1, kind: 'num' },
  heat:         { label: '내 열', cost: 1, kind: 'num' },
  bullet_dir:   { label: '탄환이 오는 방향', cost: 2, kind: 'num' },
  hit_dir:      { label: '마지막으로 맞은 방향', cost: 1, kind: 'num' },
  time:         { label: '경과 시간(초)', cost: 1, kind: 'num' },
  // boolean sensors
  enemy_visible: { label: '적이 보이는가?', cost: 1, kind: 'bool' },
  bullet_coming: { label: '탄환이 다가오는가?', cost: 2, kind: 'bool' },
  can_fire:      { label: '쏠 수 있는가?', cost: 1, kind: 'bool' },
  aimed:         { label: '조준이 맞았는가?', cost: 1, kind: 'bool' },
  overheated:    { label: '과열되었는가?', cost: 1, kind: 'bool' },
  module_ready:  { label: '모듈을 쓸 수 있는가?', cost: 1, kind: 'bool', need: 'module' },
  // part sensors: only on builds with that part
  cpu_left:      { label: '남은 계산량', cost: 1, kind: 'num', need: 'neural' },
  enemy_speed:   { label: '적의 속도', cost: 1, kind: 'num', need: 'neural' },
  enemy_x:       { label: '적의 X 좌표', cost: 1, kind: 'num', need: 'radar' },
  enemy_y:       { label: '적의 Y 좌표', cost: 1, kind: 'num', need: 'radar' },
  my_x:          { label: '내 X 좌표', cost: 1, kind: 'num', need: 'radar' },
  my_y:          { label: '내 Y 좌표', cost: 1, kind: 'num', need: 'radar' },
  enemy_heat:    { label: '적의 열', cost: 1, kind: 'num', need: 'thermal' },
  laser_charge:  { label: '레이저 충전량(%)', cost: 1, kind: 'num', need: 'laser' },
  my_missiles:   { label: '날아가는 내 미사일 수', cost: 1, kind: 'num', need: 'missile' },
  my_mines:      { label: '깔아 둔 지뢰 수', cost: 1, kind: 'num', need: 'mod:mine' },
  enemy_burning: { label: '적이 불타는가?', cost: 1, kind: 'bool', need: 'flame' },
  dash_ready:    { label: '대시를 쓸 수 있는가?', cost: 1, kind: 'bool', need: 'dash' },
  cloaked:       { label: '은신 중인가?', cost: 1, kind: 'bool', need: 'mod:cloak' },
  jammed:        { label: 'EMP에 마비되었는가?', cost: 1, kind: 'bool' },
};

// blocks that only work (and only appear in the toolbox) with a part
export const MODULE_BLOCKS = {
  shield: ['mf_mod_shield', '방어막 켜기'], boost: ['mf_mod_boost', '부스터 켜기'], repair: ['mf_mod_repair', '수리 드론 출동'],
  overclock: ['mf_mod_overclock', '오버클럭 켜기'], mine: ['mf_mod_mine', '지뢰 설치'], cloak: ['mf_mod_cloak', '은신하기'], emp: ['mf_mod_emp', 'EMP 터뜨리기'],
};
export const BLOCK_NEEDS = {
  mf_strafe: 'strafe', mf_dash: 'dash', mf_laser_charge: 'laser', mf_mortar_range: 'mortar', mf_teleport: 'mod:teleport', mf_module: 'module',
  ...Object.fromEntries(Object.entries(MODULE_BLOCKS).map(([k, [t]]) => [t, 'mod:' + k])),
  ...Object.fromEntries(Object.entries(SENSORS).filter(([, s]) => s.need).map(([k, s]) => [(s.kind === 'bool' ? 'mf_b_' : 'mf_s_') + k, s.need])),
};
export const NEED_LABEL = {
  strafe: '옆걸음이 되는 이동부(다리, 호버)', dash: '추진기', neural: '신경망 칩', radar: '레이더', thermal: '열화상 센서',
  laser: '레이저', mortar: '박격포', missile: '유도 미사일', flame: '화염방사기', module: '모듈',
  'mod:teleport': '텔레포터', 'mod:shield': '방어막', 'mod:boost': '부스터', 'mod:repair': '수리 드론', 'mod:overclock': '오버클럭',
  'mod:mine': '지뢰 투하기', 'mod:cloak': '은신 장치', 'mod:emp': 'EMP',
};

const ACT_COST = { predict: 6, probe: 8 };

const CMP = { EQ: '==', NEQ: '!=', LT: '<', LTE: '<=', GT: '>', GTE: '>=' };
const ARITH = { ADD: '+', MINUS: '-', MULTIPLY: '*', DIVIDE: '/', POWER: '^' };

export function emptyProgram() {
  return { blocks: { languageVersion: 0, blocks: [] }, variables: [] };
}

function inputBlock(b, name) {
  const inp = b.inputs && b.inputs[name];
  if (!inp) return null;
  return inp.block || inp.shadow || null;
}

export function countBlocks(ws) {
  let n = 0;
  const walk = (b) => {
    if (!b) return;
    if (!b.shadow) n++;
    for (const k in b.inputs || {}) walk(b.inputs[k].block);
    if (b.next) walk(b.next.block);
  };
  for (const b of ws?.blocks?.blocks || []) walk(b);
  return n;
}

export function compileProgram(ws, parts = null) {
  const code = [];
  const warnings = [];
  const varSlots = new Map(); // var id -> slot
  const varNames = [];
  const idList = [];
  const idIndex = new Map();
  const states = [];
  const handlers = { start: [], tick: [], hit: [], wall: [], seen: [], timers: [] };
  const procs = new Map(); // name -> {addr, params, hasReturn}
  const pendingCalls = []; // {at, name}
  let tmpCount = 0;

  for (const v of ws?.variables || []) { varSlots.set(v.id, varNames.length); varNames.push(v.name); }
  const varNameById = new Map((ws?.variables || []).map((v) => [v.id, v.name]));

  const bid = (b) => {
    if (!b || !b.id) return -1;
    if (!idIndex.has(b.id)) { idIndex.set(b.id, idList.length); idList.push(b.id); }
    return idIndex.get(b.id);
  };
  const emit = (o, a, b, id, cost = 1) => { code.push({ o, a, b, id, c: cost }); return code.length - 1; };
  const stateIdx = (name) => {
    name = String(name || '').trim();
    let i = states.indexOf(name);
    if (i < 0) { states.push(name); i = states.length - 1; }
    return i;
  };
  const tmpSlot = () => { const s = varNames.length; varNames.push('#t' + tmpCount++); return s; };

  let locals = null; // param name -> index when compiling a procedure

  function expr(b) {
    if (!b) { emit('PUSH', 0, 0, -1, 0); return; }
    const id = bid(b);
    const t = b.type;
    if (t.startsWith('mf_s_') || t.startsWith('mf_b_')) {
      const s = t.slice(5);
      if (!SENSORS[s]) { warnings.push('알 수 없는 센서: ' + s); emit('PUSH', 0, 0, id, 0); return; }
      emit('SENS', s, 0, id, SENSORS[s].cost);
      return;
    }
    switch (t) {
      case 'math_number': emit('PUSH', Number(b.fields?.NUM) || 0, 0, id, 0); return;
      case 'logic_boolean': emit('PUSH', b.fields?.BOOL === 'TRUE' ? 1 : 0, 0, id, 0); return;
      case 'math_arithmetic':
        expr(inputBlock(b, 'A')); expr(inputBlock(b, 'B'));
        emit('BIN', ARITH[b.fields?.OP] || '+', 0, id); return;
      case 'logic_compare':
        expr(inputBlock(b, 'A')); expr(inputBlock(b, 'B'));
        emit('BIN', CMP[b.fields?.OP] || '==', 0, id); return;
      case 'logic_operation':
        expr(inputBlock(b, 'A')); expr(inputBlock(b, 'B'));
        emit('BIN', b.fields?.OP === 'OR' ? '||' : '&&', 0, id); return;
      case 'logic_negate': expr(inputBlock(b, 'BOOL')); emit('NOT', 0, 0, id); return;
      case 'math_single': expr(inputBlock(b, 'NUM')); emit('MATH', b.fields?.OP || 'ABS', 1, id); return;
      case 'math_round': expr(inputBlock(b, 'NUM')); emit('MATH', b.fields?.OP || 'ROUND', 1, id); return;
      case 'math_random_int': expr(inputBlock(b, 'FROM')); expr(inputBlock(b, 'TO')); emit('MATH', 'RANDINT', 2, id); return;
      case 'mf_minmax': expr(inputBlock(b, 'A')); expr(inputBlock(b, 'B')); emit('MATH', b.fields?.OP === 'MAX' ? 'MAX' : 'MIN', 2, id); return;
      case 'mf_angle_diff': expr(inputBlock(b, 'A')); expr(inputBlock(b, 'B')); emit('MATH', 'ANGDIFF', 2, id); return;
      case 'mf_state_is': emit('STIS', stateIdx(b.fields?.NAME), 0, id); return;
      case 'mf_memory_get': emit('MEMG', String(b.fields?.KEY || ''), 0, id); return;
      case 'mf_tune': {
        const v = Number(b.fields?.NUM) || 0;
        emit('PUSH', v, 0, id, 0); return;
      }
      case 'variables_get': {
        const vid = b.fields?.VAR?.id;
        const name = varNameById.get(vid);
        if (locals && locals.has(name)) { emit('LDL', locals.get(name), 0, id, 0); return; }
        if (!varSlots.has(vid)) { warnings.push('없는 변수'); emit('PUSH', 0, 0, id, 0); return; }
        emit('LDV', varSlots.get(vid), 0, id, 0); return;
      }
      case 'procedures_callreturn': {
        const name = b.extraState?.name;
        const n = (b.extraState?.params || []).length;
        for (let i = 0; i < n; i++) expr(inputBlock(b, 'ARG' + i));
        const at = emit('CALL', -1, n, id);
        pendingCalls.push({ at, name, wantValue: true });
        return;
      }
      default:
        warnings.push('값 자리에 쓸 수 없는 블록: ' + t);
        emit('PUSH', 0, 0, id, 0);
    }
  }

  function stmts(b) {
    while (b) { stmt(b); b = b.next?.block || null; }
  }

  function stmt(b) {
    const id = bid(b);
    const t = b.type;
    const f = b.fields || {};
    switch (t) {
      case 'mf_move': expr(inputBlock(b, 'SPEED')); emit('ACT', f.DIR === 'back' ? 'back' : 'fwd', 1, id); return;
      case 'mf_turn': expr(inputBlock(b, 'DEG')); emit('ACT', f.DIR === 'left' ? 'left' : 'right', 1, id); return;
      case 'mf_stop': emit('ACT', 'stop', 0, id); return;
      case 'mf_face_enemy': emit('ACT', 'face', 0, id, 2); return;
      case 'mf_strafe': emit('ACT', f.DIR === 'left' ? 'strafeL' : 'strafeR', 0, id); return;
      case 'mf_fire': emit('ACT', 'fire', 0, id); return;
      case 'mf_aim_enemy': emit('ACT', 'aim', 0, id, 2); return;
      case 'mf_turret_turn': expr(inputBlock(b, 'DEG')); emit('ACT', f.DIR === 'left' ? 'tleft' : 'tright', 1, id); return;
      case 'mf_turret_center': emit('ACT', 'tcenter', 0, id); return;
      case 'mf_aim_predict': expr(inputBlock(b, 'SEC')); emit('ACT', 'predict', 1, id, ACT_COST.predict); return;
      case 'mf_module': emit('ACT', 'module', 0, id); return;
      case 'mf_mod_shield': case 'mf_mod_boost': case 'mf_mod_repair': case 'mf_mod_overclock': case 'mf_mod_mine': case 'mf_mod_cloak': case 'mf_mod_emp':
        emit('ACT', 'module', 0, id); return;
      case 'mf_teleport': expr(inputBlock(b, 'DIST')); emit('ACT', 'tele_' + (f.DIR || 'f'), 1, id, 2); return;
      case 'mf_dash': emit('ACT', 'dash_' + (f.DIR || 'f'), 0, id); return;
      case 'mf_laser_charge': emit('ACT', 'charge', 0, id); return;
      case 'mf_mortar_range': expr(inputBlock(b, 'RANGE')); emit('ACT', 'mrange', 1, id); return;
      case 'mf_say': emit('SAY', String(f.TEXT || '').slice(0, 24), 0, id); return;
      case 'mf_memory_set': expr(inputBlock(b, 'VALUE')); emit('MEMS', String(f.KEY || ''), 0, id); return;
      case 'mf_goto': emit('SETST', stateIdx(f.NAME), 0, id); return;
      case 'mf_state': {
        emit('STIS', stateIdx(f.NAME), 0, id, 0);
        const jz = emit('JZ', -1, 0, id, 0);
        stmts(inputBlock(b, 'DO'));
        code[jz].a = code.length;
        return;
      }
      case 'mf_wait': expr(inputBlock(b, 'SEC')); emit('WAIT', 0, 0, id); return;
      case 'mf_guard': {
        expr(inputBlock(b, 'COND'));
        const jz = emit('JZ', -1, 0, id);
        stmts(inputBlock(b, 'DO'));
        emit('HALT', 0, 0, id, 0);
        code[jz].a = code.length;
        return;
      }
      case 'controls_if': {
        const n = (b.extraState?.elseIfCount || 0) + 1;
        const ends = [];
        for (let i = 0; i < n; i++) {
          expr(inputBlock(b, 'IF' + i));
          const jz = emit('JZ', -1, 0, id);
          stmts(inputBlock(b, 'DO' + i));
          ends.push(emit('JMP', -1, 0, id, 0));
          code[jz].a = code.length;
        }
        if (b.extraState?.hasElse) stmts(inputBlock(b, 'ELSE'));
        for (const e of ends) code[e].a = code.length;
        return;
      }
      case 'controls_repeat_ext': case 'controls_repeat': {
        const slot = tmpSlot();
        if (t === 'controls_repeat') emit('PUSH', Number(f.TIMES) || 0, 0, id, 0); else expr(inputBlock(b, 'TIMES'));
        emit('STV', slot, 0, id, 0);
        const top = code.length;
        emit('LDV', slot, 0, id, 0); emit('PUSH', 0, 0, id, 0); emit('BIN', '>', 0, id);
        const jz = emit('JZ', -1, 0, id, 0);
        stmts(inputBlock(b, 'DO'));
        emit('LDV', slot, 0, id, 0); emit('PUSH', 1, 0, id, 0); emit('BIN', '-', 0, id, 0); emit('STV', slot, 0, id, 0);
        emit('JMP', top, 0, id, 0);
        code[jz].a = code.length;
        return;
      }
      case 'variables_set': case 'math_change': {
        const vid = f.VAR?.id;
        const name = varNameById.get(vid);
        expr(inputBlock(b, t === 'math_change' ? 'DELTA' : 'VALUE'));
        if (locals && locals.has(name)) {
          if (t === 'math_change') { emit('LDL', locals.get(name), 0, id, 0); emit('BIN', '+', 0, id, 0); }
          emit('STL', locals.get(name), 0, id); return;
        }
        if (!varSlots.has(vid)) { warnings.push('없는 변수'); emit('POP', 0, 0, id, 0); return; }
        if (t === 'math_change') { emit('LDV', varSlots.get(vid), 0, id, 0); emit('BIN', '+', 0, id, 0); }
        emit('STV', varSlots.get(vid), 0, id);
        return;
      }
      case 'procedures_callnoreturn': {
        const name = b.extraState?.name;
        const n = (b.extraState?.params || []).length;
        for (let i = 0; i < n; i++) expr(inputBlock(b, 'ARG' + i));
        const at = emit('CALL', -1, n, id);
        pendingCalls.push({ at, name, wantValue: false });
        return;
      }
      case 'procedures_ifreturn': {
        expr(inputBlock(b, 'CONDITION'));
        const jz = emit('JZ', -1, 0, id);
        if (inputBlock(b, 'VALUE') || b.extraState?.hasReturnValue) { expr(inputBlock(b, 'VALUE')); emit('RETV', 0, 0, id, 0); }
        else emit('RET', 0, 0, id, 0);
        code[jz].a = code.length;
        return;
      }
      default:
        if (t.startsWith('mf_on_') || t.startsWith('procedures_def')) return;
        warnings.push('명령 자리에 쓸 수 없는 블록: ' + t);
    }
  }

  const tops = ws?.blocks?.blocks || [];
  let loose = 0;
  // procedures first so calls can resolve
  for (const b of tops) {
    if (b.type !== 'procedures_defnoreturn' && b.type !== 'procedures_defreturn') continue;
    const name = b.fields?.NAME;
    const params = (b.extraState?.params || []).map((p) => p.name);
    const addr = code.length;
    procs.set(name, { addr, params, hasReturn: b.type === 'procedures_defreturn' });
    locals = new Map(params.map((p, i) => [p, i]));
    bid(b);
    stmts(inputBlock(b, 'STACK'));
    if (b.type === 'procedures_defreturn') { expr(inputBlock(b, 'RETURN')); emit('RETV', 0, 0, bid(b), 0); }
    else emit('RET', 0, 0, bid(b), 0);
    locals = null;
  }
  for (const b of tops) {
    const t = b.type;
    if (!t.startsWith('mf_on_')) { if (!t.startsWith('procedures_def')) loose++; continue; }
    const addr = code.length;
    bid(b);
    stmts(b.next?.block || null);
    emit('END', 0, 0, -1, 0);
    const ev = t.slice(6);
    if (ev === 'timer') handlers.timers.push({ every: Math.max(1, Math.round((Number(b.fields?.SEC) || 1) * 20)), addr });
    else if (handlers[ev]) handlers[ev].push(addr);
  }
  for (const c of pendingCalls) {
    const p = procs.get(c.name);
    if (!p) { warnings.push('없는 함수: ' + c.name); code[c.at] = { o: 'PUSH', a: 0, b: 0, id: code[c.at].id, c: 0 }; continue; }
    code[c.at].a = p.addr;
    code[c.at].v = c.wantValue ? 1 : 0;
    code[c.at].nl = p.params.length;
  }
  if (parts) {
    // blocks for parts this build doesn't have do nothing: say which part they need
    const have = features(parts), missing = new Map();
    const walk = (b) => {
      if (!b) return;
      const need = BLOCK_NEEDS[b.type];
      if (need && !have.has(need)) missing.set(need, (missing.get(need) || 0) + 1);
      for (const k in b.inputs || {}) walk(b.inputs[k].block);
      if (b.next) walk(b.next.block);
    };
    for (const b of tops) walk(b);
    for (const [need, n] of missing) warnings.push(`${NEED_LABEL[need] || need}이(가) 있어야 하는 블록 ${n}개는 지금 부품으로는 동작하지 않아요.`);
  }
  if (loose) warnings.push(`이벤트에 연결되지 않은 블록 묶음 ${loose}개는 실행되지 않아요.`);
  if (!handlers.tick.length && !handlers.start.length && !handlers.timers.length) warnings.push('"계속 반복하기" 같은 이벤트 블록이 없어서 로봇이 아무것도 하지 않아요.');

  return { code, handlers, varNames, nVars: varNames.length, states, idList, warnings, blockCount: countBlocks(ws) };
}
