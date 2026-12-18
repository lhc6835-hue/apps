// Tournament rules: limits on hardware and program size. Returns the reasons a robot breaks them.
import { countBlocks } from './compile.js';
import { PARTS } from './parts.js';

export function checkRules(rules = {}, parts = {}, program = null) {
  const why = [];
  if (rules.maxBlocks && countBlocks(program) > rules.maxBlocks) why.push(`블록 ${rules.maxBlocks}개 이하`);
  for (const k of ['weapon', 'cpu', 'chassis', 'mobility']) if (rules[k]?.length && !rules[k].includes(parts[k])) why.push(`${LABEL[k]}: ${rules[k].map((x) => PARTS[k][x]?.name || x).join('/')}만`);
  if (rules.noModule && parts.module && parts.module !== 'none') why.push('모듈 금지');
  return why;
}
const LABEL = { weapon: '무기', cpu: '프로세서', chassis: '섀시', mobility: '이동부' };

export function describeRules(rules = {}) {
  const out = [];
  if (rules.maxBlocks) out.push(`블록 ${rules.maxBlocks}개 이하`);
  for (const k of ['weapon', 'cpu', 'chassis', 'mobility']) if (rules[k]?.length) out.push(`${LABEL[k]} ${rules[k].map((x) => PARTS[k][x]?.name || x).join(' / ')}`);
  if (rules.noModule) out.push('모듈 없음');
  return out.length ? out : ['제한 없음'];
}
