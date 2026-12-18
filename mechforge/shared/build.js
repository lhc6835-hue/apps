// Tiny builder that writes Blockly workspace JSON from code. Used for the
// official robots, templates and tutorial missions, so they open in the editor
// exactly like a player's robot.

export function program(fn) {
  let n = 0;
  const vars = new Map();
  const id = () => 'k' + (++n).toString(36);
  const val = (v) => (typeof v === 'number' ? { shadow: { type: 'math_number', id: id(), fields: { NUM: v } } } : { block: v });
  const bool = (v) => ({ block: v });
  const link = (list) => {
    const arr = list.flat().filter(Boolean);
    for (let i = 0; i < arr.length - 1; i++) arr[i].next = { block: arr[i + 1] };
    return arr[0] || null;
  };
  const stack = (list) => { const b = link(list); return b ? { block: b } : undefined; };
  const varId = (name) => { if (!vars.has(name)) vars.set(name, 'v_' + (vars.size + 1)); return vars.get(name); };
  const blk = (type, extra = {}) => ({ type, id: id(), ...extra });

  const api = {
    ev: (name, ...body) => { const b = blk('mf_on_' + name); const s = link(body); if (s) b.next = { block: s }; return b; },
    timer: (sec, ...body) => { const b = blk('mf_on_timer', { fields: { SEC: sec } }); const s = link(body); if (s) b.next = { block: s }; return b; },
    s: (name) => blk('mf_s_' + name),
    b: (name) => blk('mf_b_' + name),
    num: (v) => blk('math_number', { fields: { NUM: v } }),
    cmp: (op, a, c) => blk('logic_compare', { fields: { OP: { '<': 'LT', '>': 'GT', '<=': 'LTE', '>=': 'GTE', '=': 'EQ', '!=': 'NEQ' }[op] }, inputs: { A: val(a), B: val(c) } }),
    and: (a, c) => blk('logic_operation', { fields: { OP: 'AND' }, inputs: { A: bool(a), B: bool(c) } }),
    or: (a, c) => blk('logic_operation', { fields: { OP: 'OR' }, inputs: { A: bool(a), B: bool(c) } }),
    not: (a) => blk('logic_negate', { inputs: { BOOL: bool(a) } }),
    math: (op, a, c) => blk('math_arithmetic', { fields: { OP: { '+': 'ADD', '-': 'MINUS', '*': 'MULTIPLY', '/': 'DIVIDE' }[op] }, inputs: { A: val(a), B: val(c) } }),
    abs: (a) => blk('math_single', { fields: { OP: 'ABS' }, inputs: { NUM: val(a) } }),
    rand: (a, c) => blk('math_random_int', { inputs: { FROM: val(a), TO: val(c) } }),
    tune: (v, lo, hi) => blk('mf_tune', { fields: { NUM: v, LO: lo, HI: hi } }),
    iff: (cond, then, otherwise) => {
      const b = blk('controls_if', { inputs: { IF0: bool(cond) } });
      const t = stack([then]); if (t) b.inputs.DO0 = t;
      if (otherwise) { b.extraState = { hasElse: true }; const e = stack([otherwise]); if (e) b.inputs.ELSE = e; }
      return b;
    },
    repeat: (times, ...body) => { const b = blk('controls_repeat_ext', { inputs: { TIMES: val(times) } }); const s = stack(body); if (s) b.inputs.DO = s; return b; },
    fwd: (speed = 100) => blk('mf_move', { fields: { DIR: 'fwd' }, inputs: { SPEED: val(speed) } }),
    back: (speed = 100) => blk('mf_move', { fields: { DIR: 'back' }, inputs: { SPEED: val(speed) } }),
    turn: (dir, deg) => blk('mf_turn', { fields: { DIR: dir }, inputs: { DEG: val(deg) } }),
    stop: () => blk('mf_stop'),
    face: () => blk('mf_face_enemy'),
    strafe: (dir) => blk('mf_strafe', { fields: { DIR: dir } }),
    fire: () => blk('mf_fire'),
    aim: () => blk('mf_aim_enemy'),
    tturn: (dir, deg) => blk('mf_turret_turn', { fields: { DIR: dir }, inputs: { DEG: val(deg) } }),
    tcenter: () => blk('mf_turret_center'),
    predict: (sec) => blk('mf_aim_predict', { inputs: { SEC: val(sec) } }),
    module: () => blk('mf_module'),
    mod: (kind) => blk('mf_mod_' + kind),
    dash: (dir = 'f') => blk('mf_dash', { fields: { DIR: dir } }),
    tele: (dir, dist) => blk('mf_teleport', { fields: { DIR: dir }, inputs: { DIST: val(dist) } }),
    charge: () => blk('mf_laser_charge'),
    mrange: (v) => blk('mf_mortar_range', { inputs: { RANGE: val(v) } }),
    wait: (sec) => blk('mf_wait', { inputs: { SEC: val(sec) } }),
    say: (text) => blk('mf_say', { fields: { TEXT: text } }),
    state: (name, ...body) => { const b = blk('mf_state', { fields: { NAME: name } }); const s = stack(body); if (s) b.inputs = { DO: s }; return b; },
    go: (name) => blk('mf_goto', { fields: { NAME: name } }),
    isState: (name) => blk('mf_state_is', { fields: { NAME: name } }),
    guard: (cond, ...body) => { const b = blk('mf_guard', { inputs: { COND: bool(cond) } }); const s = stack(body); if (s) b.inputs.DO = s; return b; },
    set: (name, v) => blk('variables_set', { fields: { VAR: { id: varId(name) } }, inputs: { VALUE: val(v) } }),
    change: (name, v) => blk('math_change', { fields: { VAR: { id: varId(name) } }, inputs: { DELTA: val(v) } }),
    get: (name) => blk('variables_get', { fields: { VAR: { id: varId(name) } } }),
    def: (name, ...body) => { const b = blk('procedures_defnoreturn', { fields: { NAME: name } }); const s = stack(body); if (s) b.inputs = { STACK: s }; return b; },
    call: (name) => blk('procedures_callnoreturn', { extraState: { name } }),
    remember: (key, v) => blk('mf_memory_set', { fields: { KEY: key }, inputs: { VALUE: val(v) } }),
    recall: (key) => blk('mf_memory_get', { fields: { KEY: key } }),
  };
  const tops = fn(api).filter(Boolean);
  let y = 20;
  for (const t of tops) { t.x = 20; t.y = y; y += 40 + 34 * depth(t); }
  return { blocks: { languageVersion: 0, blocks: tops }, variables: [...vars].map(([name, vid]) => ({ name, id: vid })) };
}

function depth(b) {
  let n = 0;
  const walk = (x) => { if (!x) return; n++; for (const k in x.inputs || {}) if (x.inputs[k].block && /^(DO|ELSE|STACK)/.test(k)) walk(x.inputs[k].block); if (x.next) walk(x.next.block); };
  walk(b);
  return n;
}
