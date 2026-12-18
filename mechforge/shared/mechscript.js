// Read-only MechScript view of a block program: the same logic as text, for
// players who think in code. (Editing MechScript comes in a later phase.)

const EV = { start: 'on start', tick: 'on tick', hit: 'on hit', wall: 'on wall', seen: 'on seen' };
const CMP = { EQ: '==', NEQ: '!=', LT: '<', LTE: '<=', GT: '>', GTE: '>=' };
const ARITH = { ADD: '+', MINUS: '-', MULTIPLY: '*', DIVIDE: '/', POWER: '^' };
const ACT = {
  mf_stop: 'stop()', mf_face_enemy: 'face(enemy)', mf_fire: 'fire()', mf_aim_enemy: 'aim(enemy)',
  mf_turret_center: 'turret.center()', mf_module: 'module.use()',
};

export function toMechScript(ws) {
  const vars = new Map((ws?.variables || []).map((v) => [v.id, v.name]));
  const id = (s) => (/^[A-Za-z_가-힣][\w가-힣]*$/.test(s) ? s : JSON.stringify(s));
  const inp = (b, n) => b.inputs?.[n]?.block || b.inputs?.[n]?.shadow || null;

  function ex(b) {
    if (!b) return '0';
    const f = b.fields || {};
    const t = b.type;
    if (t.startsWith('mf_s_') || t.startsWith('mf_b_')) return t.slice(5);
    switch (t) {
      case 'math_number': return String(f.NUM ?? 0);
      case 'logic_boolean': return f.BOOL === 'TRUE' ? 'true' : 'false';
      case 'math_arithmetic': return `(${ex(inp(b, 'A'))} ${ARITH[f.OP] || '+'} ${ex(inp(b, 'B'))})`;
      case 'logic_compare': return `${ex(inp(b, 'A'))} ${CMP[f.OP] || '=='} ${ex(inp(b, 'B'))}`;
      case 'logic_operation': return `(${ex(inp(b, 'A'))} ${f.OP === 'OR' ? 'or' : 'and'} ${ex(inp(b, 'B'))})`;
      case 'logic_negate': return `not ${ex(inp(b, 'BOOL'))}`;
      case 'math_single': return `${(f.OP || 'ABS').toLowerCase()}(${ex(inp(b, 'NUM'))})`;
      case 'math_round': return `${(f.OP || 'ROUND').toLowerCase()}(${ex(inp(b, 'NUM'))})`;
      case 'math_random_int': return `random(${ex(inp(b, 'FROM'))}, ${ex(inp(b, 'TO'))})`;
      case 'mf_minmax': return `${f.OP === 'MAX' ? 'max' : 'min'}(${ex(inp(b, 'A'))}, ${ex(inp(b, 'B'))})`;
      case 'mf_angle_diff': return `angleDiff(${ex(inp(b, 'A'))}, ${ex(inp(b, 'B'))})`;
      case 'mf_tune': return `tune(${f.NUM ?? 0})`;
      case 'mf_state_is': return `state == ${id(f.NAME)}`;
      case 'mf_memory_get': return `memory[${JSON.stringify(f.KEY || '')}]`;
      case 'variables_get': return id(vars.get(f.VAR?.id) || 'var');
      case 'procedures_callreturn': return `${id(b.extraState?.name || 'fn')}(${(b.extraState?.params || []).map((_, i) => ex(inp(b, 'ARG' + i))).join(', ')})`;
    }
    return `/* ${t} */`;
  }

  function st(b, d) {
    const out = [];
    const pad = '  '.repeat(d);
    while (b) {
      const f = b.fields || {};
      const t = b.type;
      const body = (n) => st(inp(b, n), d + 1);
      if (ACT[t]) out.push(pad + ACT[t]);
      else switch (t) {
        case 'mf_move': out.push(`${pad}move(${f.DIR === 'back' ? 'back' : 'forward'}, ${ex(inp(b, 'SPEED'))})`); break;
        case 'mf_turn': out.push(`${pad}turn(${f.DIR}, ${ex(inp(b, 'DEG'))})`); break;
        case 'mf_strafe': out.push(`${pad}strafe(${f.DIR})`); break;
        case 'mf_turret_turn': out.push(`${pad}turret.turn(${f.DIR}, ${ex(inp(b, 'DEG'))})`); break;
        case 'mf_aim_predict': out.push(`${pad}aim(predict(enemy, ${ex(inp(b, 'SEC'))}))`); break;
        case 'mf_say': out.push(`${pad}say(${JSON.stringify(f.TEXT || '')})`); break;
        case 'mf_memory_set': out.push(`${pad}memory[${JSON.stringify(f.KEY || '')}] = ${ex(inp(b, 'VALUE'))}`); break;
        case 'mf_goto': out.push(`${pad}state = ${id(f.NAME)}`); break;
        case 'mf_state': out.push(`${pad}in state ${id(f.NAME)} {`, ...body('DO'), pad + '}'); break;
        case 'mf_wait': out.push(`${pad}wait(${ex(inp(b, 'SEC'))})`); break;
        case 'mf_guard': out.push(`${pad}first if ${ex(inp(b, 'COND'))} {`, ...body('DO'), `${pad}  return`, pad + '}'); break;
        case 'controls_if': {
          const n = (b.extraState?.elseIfCount || 0) + 1;
          for (let i = 0; i < n; i++) out.push(`${pad}${i ? '} else if' : 'if'} ${ex(inp(b, 'IF' + i))} {`, ...body('DO' + i));
          if (b.extraState?.hasElse) out.push(pad + '} else {', ...body('ELSE'));
          out.push(pad + '}');
          break;
        }
        case 'controls_repeat_ext': out.push(`${pad}repeat ${ex(inp(b, 'TIMES'))} {`, ...body('DO'), pad + '}'); break;
        case 'variables_set': out.push(`${pad}${id(vars.get(f.VAR?.id) || 'var')} = ${ex(inp(b, 'VALUE'))}`); break;
        case 'math_change': out.push(`${pad}${id(vars.get(f.VAR?.id) || 'var')} += ${ex(inp(b, 'DELTA'))}`); break;
        case 'procedures_callnoreturn': out.push(pad + ex({ ...b, type: 'procedures_callreturn' })); break;
        case 'procedures_ifreturn': out.push(`${pad}if ${ex(inp(b, 'CONDITION'))} return${inp(b, 'VALUE') ? ' ' + ex(inp(b, 'VALUE')) : ''}`); break;
        default: out.push(`${pad}/* ${t} */`);
      }
      b = b.next?.block || null;
    }
    return out;
  }

  const lines = [];
  for (const b of ws?.blocks?.blocks || []) {
    const t = b.type;
    if (t.startsWith('mf_on_')) {
      const ev = t.slice(6);
      lines.push(`${ev === 'timer' ? `every ${b.fields?.SEC ?? 1}s` : EV[ev]} {`, ...st(b.next?.block, 1), '}', '');
    } else if (t.startsWith('procedures_def')) {
      const params = (b.extraState?.params || []).map((p) => p.name).join(', ');
      lines.push(`fn ${id(b.fields?.NAME || 'fn')}(${params}) {`, ...st(b.inputs?.STACK?.block, 1));
      if (t === 'procedures_defreturn') lines.push(`  return ${ex(b.inputs?.RETURN?.block)}`);
      lines.push('}', '');
    }
  }
  return lines.join('\n').trim() || '// 이벤트 블록을 놓으면 여기에 코드가 보여요.';
}
