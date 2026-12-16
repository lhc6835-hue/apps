// 이야기 문장. 대화창 없이 화면에 조용히 떠오른다.
export const INTRO = [
  '처음에, 모든 것은 제 모양을 지켰다.',
  '삼각형은 삼각형으로. 원은 원으로.',
  '세계의 중심, ORIGIN이 그 질서를 붙들고 있었다.',
  '그리고 — 금이 갔다.',
];

export const AWAKEN = ['…빛 하나가 깨어났다.', '이름도, 모양도 정해지지 않은 채로.'];

export const MEMORIES = [
  { title: '기록 01 · 반복', lines: ['질서는 반복으로 유지된다.', '같은 모양, 같은 자리, 같은 내일.', '그것이 ORIGIN이 세계에 준 평화였다.'] },
  { title: '기록 02 · 오차', lines: ['어떤 것도 다른 무엇이 되려 해서는 안 된다.', '변하려는 모양은 오차로 기록되었고,', 'ORIGIN은 오차를 조용히 지웠다.'] },
  { title: '기록 03 · 중심의 금', lines: ['지워지지 않는 오차가 하나 있었다.', '중심 가장 깊은 곳에서 시작된, 아주 작은 금.', '그 금 안에서 무언가가 빛나고 있었다.'] },
];

export const SHRINE = ['틈이 너를 알아본다.', '갈라진 곳은 이제 벽이 아니다.'];
export const SHRINE_HINT = '위상 — 대시로 빛나는 장막을 통과할 수 있다';

export const BOSS_INTRO = { name: 'THE COLLAPSED', ko: '붕괴한 것', line: '무너진 것은 아직도 제 모양을 기억한다.' };
export const BOSS_DEFEAT = ['붕괴한 것이 마지막 모양을 놓았다.', '그 안에 갇혀 있던 빛이 흩어진다.'];

export const RIFT_END = [
  '균열은 더 깊은 곳으로 이어진다.',
  '붉게 갈라진 땅, THE SHATTERED.',
  'ORIGIN은 아직 멀리 있다.',
];

// 조작 안내: 기기마다 다른 문장
export const PROMPTS = {
  move: { kb: 'A D / ← → 로 움직인다', pad: '왼쪽 스틱으로 움직인다', touch: '왼쪽 화면을 끌어 움직인다' },
  jump: { kb: '스페이스로 점프 · 길게 누르면 더 높이', pad: 'A 버튼으로 점프 · 길게 누르면 더 높이', touch: '점프 버튼 · 길게 누르면 더 높이' },
  attack: { kb: '클릭 또는 J 로 공격 · 이어 누르면 3단 공격', pad: 'X 버튼으로 공격 · 이어 누르면 3단 공격', touch: '공격 버튼 · 이어 누르면 3단 공격' },
  attackMouse: { kb: '마우스로 겨누고 클릭해 공격 · 이어 누르면 3단 공격' },
  dash: { kb: 'Shift 또는 L 로 대시 · 공중에서도 한 번', pad: 'B 버튼으로 대시 · 공중에서도 한 번', touch: '대시 버튼 · 공중에서도 한 번' },
  crack: { kb: '금 간 바닥은 아래로 공격해 부술 수 있다 (S + 공격)', pad: '금 간 바닥은 아래로 공격해 부술 수 있다', touch: '금 간 바닥은 스틱을 아래로 두고 공격' },
  growth: { kb: '파편이 가득 찼다 · E 로 형태를 바꾼다', pad: '파편이 가득 찼다 · Y 버튼으로 형태를 바꾼다', touch: '파편이 가득 찼다 · 왼쪽 위 코어를 눌러 형태를 바꾼다' },
};

export const ZONE_TITLE = { en: 'THE REMNANTS', ko: '잔해지대' };
