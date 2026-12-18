// Learning course (missions come in a later update).
import { h } from '../ui.js';
import { topbar } from '../components.js';

export function renderLearn(root) {
  const course = [
    ['첫 발사', '"매 틱마다"와 "발사"로 허수아비를 맞혀요.'],
    ['조건 붙이기', '"만약"과 "적이 보이는가?"로 보일 때만 쏘아요.'],
    ['거리 재기', '"적 거리"와 비교 블록으로 거리를 유지해요.'],
    ['피하기', '"우선 처리"와 "탄환이 다가오는가?"로 탄을 피해요.'],
    ['상태 머신', '탐색, 추격, 후퇴 세 상태를 오가는 로봇을 만들어요.'],
    ['예측 사격', '움직이는 적의 앞날 위치를 계산해 레일건을 맞혀요.'],
  ];
  root.replaceChildren(topbar(), h('main', { class: 'learn' },
    h('h1', {}, '학습 코스'),
    h('p', { class: 'muted' }, '미션마다 목표 로봇을 이기면 다음 단계가 열려요.'),
    h('ol', { class: 'course' }, ...course.map(([t, d], i) => h('li', {}, h('span', { class: 'step' }, String(i + 1)), h('div', {}, h('b', {}, t), h('p', {}, d)), h('span', { class: 'soon' }, '준비 중'))))));
}
