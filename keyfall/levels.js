/* KEYFALL — 스테이지 데이터. 좌표는 1280×720 컴포지션 기준, 도형은 중심 좌표 */
(function (root) {
  'use strict';
  const C = {
    blue: '#2F6BFF', yellow: '#FFC22E', pink: '#FF5FA2', purple: '#8B5CF6',
    orange: '#FF8A1F', sky: '#1FB6F0'
  };
  const floor = (x1, x2, y, h) => ({ shape: 'rect', x: (x1 + x2) / 2, y: y + (h || 40) / 2, w: x2 - x1, h: h || 40 });
  const wall = (x, y1, y2, w) => ({ shape: 'rect', x, y: (y1 + y2) / 2, w: w || 30, h: y2 - y1 });

  const LEVELS = [
    {
      id: 'L01', name: '첫 키프레임', en: 'First Keyframe', dur: 6,
      brief: '파란 판을 공이 떨어지는 길목으로 옮겨서 목표까지 굴려 보내세요.',
      hint: '타임라인에서 1초쯤으로 이동한 뒤, 파란 판을 공 아래로 끌어다 놓으면 위치 키프레임이 생겨요.',
      ball: { x: 240, y: 70, t: 0.5 },
      goal: { x: 1150, y: 612, w: 150, h: 76 },
      walls: [floor(560, 1280, 650), wall(1265, 470, 650)],
      mats: [
        { id: 'blue', name: '파란 판', color: C.blue, shape: 'rect', w: 320, h: 26, x: 860, y: 250, rot: 14, props: ['pos'], max: 1 }
      ],
      par: 1,
      sol: { blue: { pos: [{ f: 27, v: [330, 380], e: 'linear' }] } }
    },
    {
      id: 'L02', name: '타이밍', en: 'Timing', dur: 6,
      brief: '분홍 블록으로 떨어지는 공을 옆에서 쳐서 바구니에 넣으세요. 너무 일찍 출발하면 헛스윙이에요.',
      hint: '첫 키로 제자리에서 기다리게 하고, 두 번째 키로 짧고 빠르게 쳐 보세요. 기다리는 데에도 키가 들어가요.',
      ball: { x: 400, y: 60, t: 0.5 },
      goal: { x: 860, y: 640, w: 170, h: 60 },
      walls: [
        { shape: 'cup', x: 860, y: 630, w: 230, h: 130, t: 20 }
      ],
      mats: [
        { id: 'pink', name: '분홍 블록', color: C.pink, shape: 'rect', w: 60, h: 200, x: 90, y: 360, props: ['pos'], max: 2 }
      ],
      par: 2,
      sol: { pink: { pos: [{ f: 28, v: [90, 360], e: 'linear' }, { f: 36, v: [550, 360], e: 'linear' }] } }
    },
    {
      id: 'L03', name: '회전', en: 'Rotation', dur: 6,
      brief: '노란 막대는 돌리는 것만 할 수 있어요. 기울기를 바꿔서 공을 반대쪽으로 보내세요.',
      hint: '회전 도구(W)로 막대를 돌리거나, 속성 패널의 회전 값을 드래그해 보세요.',
      ball: { x: 560, y: 60, t: 0.5 },
      goal: { x: 1120, y: 622, w: 180, h: 56 },
      hazards: [{ x: 140, y: 680, w: 280, h: 80 }],
      walls: [floor(760, 1280, 650), wall(1265, 500, 650), wall(15, 400, 720)],
      mats: [
        { id: 'yellow', name: '노란 막대', color: C.yellow, shape: 'rect', w: 460, h: 28, x: 600, y: 380, rot: -16, props: ['rot'], max: 1 }
      ],
      par: 1,
      sol: { yellow: { rot: [{ f: 20, v: 16, e: 'ease' }] } }
    },
    {
      id: 'L04', name: '가속', en: 'Ease In', dur: 6,
      brief: '이번엔 키가 하나뿐이에요. 기다릴 수 없다면, 이징으로 끝에서 세게 치는 수밖에 없어요.',
      hint: '키프레임을 고르고 이징을 "가속(Ease In)"으로 바꾸면, 천천히 출발해서 마지막에 가장 빨라져요.',
      ball: { x: 560, y: 60, t: 0.4 },
      goal: { x: 1080, y: 640, w: 170, h: 60 },
      hazards: [{ x: 640, y: 690, w: 760, h: 60 }],
      walls: [{ shape: 'cup', x: 1080, y: 630, w: 230, h: 130, t: 20 }, wall(820, 470, 720, 26)],
      mats: [
        { id: 'blue', name: '파란 망치', color: C.blue, shape: 'rect', w: 70, h: 180, x: 60, y: 330, props: ['pos'], max: 1 }
      ],
      par: 1,
      sol: { blue: { pos: [{ f: 30, v: [700, 330], e: 'in' }] } }
    },
    {
      id: 'L05', name: '부풀리기', en: 'Scale Up', dur: 6,
      brief: '보라 공은 크기만 바꿀 수 있어요. 탱탱하게 부풀려서 공을 튕겨 내세요.',
      hint: '크기 도구(S)로 보라 공을 키워 보세요. 공이 어느 면에 맞느냐에 따라 튀는 방향이 달라져요.',
      ball: { x: 420, y: 60, t: 0.5 },
      goal: { x: 1000, y: 640, w: 170, h: 60 },
      walls: [{ shape: 'cup', x: 1000, y: 630, w: 230, h: 130, t: 20 }],
      mats: [
        { id: 'purple', name: '보라 공', color: C.purple, shape: 'circle', r: 80, x: 330, y: 470, scl: 30, props: ['scl'], max: 1, bounce: 0.75 }
      ],
      par: 1,
      sol: { purple: { scl: [{ f: 24, v: 200, e: 'linear' }] } }
    },
    {
      id: 'L06', name: '릴레이', en: 'Relay', dur: 7,
      brief: '파란 판이 받고, 노란 막대가 넘겨요. 두 재료가 공을 주고받게 만드세요.',
      hint: '먼저 파란 판으로 공을 오른쪽으로 굴린 다음, 공이 도착할 즈음 노란 막대를 기울여요.',
      ball: { x: 200, y: 60, t: 0.5 },
      goal: { x: 1120, y: 640, w: 170, h: 60 },
      hazards: [{ x: 495, y: 695, w: 990, h: 50 }],
      walls: [{ shape: 'cup', x: 1120, y: 630, w: 230, h: 130, t: 20 }],
      mats: [
        { id: 'blue', name: '파란 판', color: C.blue, shape: 'rect', w: 340, h: 26, x: 760, y: 140, rot: 12, props: ['pos'], max: 1 },
        { id: 'yellow', name: '노란 막대', color: C.yellow, shape: 'rect', w: 360, h: 26, x: 790, y: 470, rot: -14, props: ['rot'], max: 1 }
      ],
      par: 2,
      sol: {
        blue: { pos: [{ f: 20, v: [330, 300], e: 'linear' }] },
        yellow: { rot: [{ f: 45, v: 8, e: 'ease' }] }
      }
    },
    {
      id: 'L07', name: '왕복', en: 'Round Trip', dur: 7,
      brief: '하늘색 발판 하나로 공을 받아서 다시 데려오세요. 갔다가 돌아오려면 키가 몇 개 필요할까요?',
      hint: '공이 떨어지기 전에 발판을 왼쪽으로 보내고, 공을 실은 채 오른쪽으로 데려와 "감속"으로 멈추면 공이 관성으로 굴러가요.',
      ball: { x: 220, y: 60, t: 0.6 },
      goal: { x: 1160, y: 412, w: 150, h: 60 },
      hazards: [{ x: 560, y: 700, w: 1120, h: 40 }],
      walls: [floor(1060, 1280, 450), wall(1265, 300, 450)],
      mats: [
        { id: 'sky', name: '하늘색 발판', color: C.sky, shape: 'rect', w: 200, h: 26, x: 900, y: 470, props: ['pos'], max: 2, grip: 0.9, bounce: 0.05 }
      ],
      par: 2,
      sol: { sky: { pos: [{ f: 24, v: [230, 470], e: 'ease' }, { f: 75, v: [930, 470], e: 'in' }] } }
    },
    {
      id: 'L08', name: '대기', en: 'Hold', dur: 7,
      brief: '공이 선반에 내려앉을 때까지 주황 블록은 기다려야 해요. 그리고 한 번에 세게 밀어요.',
      hint: '정지 키를 하나 찍어 블록을 붙잡아 두면, 그다음 키에서 짧은 시간에 큰 거리를 움직여 세게 밀 수 있어요.',
      ball: { x: 360, y: 60, t: 0.6 },
      goal: { x: 1020, y: 532, w: 200, h: 56 },
      hazards: [{ x: 650, y: 690, w: 300, h: 60 }],
      walls: [floor(120, 520, 400, 30), floor(800, 1280, 560), wall(1265, 400, 560), wall(105, 300, 430)],
      mats: [
        { id: 'orange', name: '주황 블록', color: C.orange, shape: 'rect', w: 70, h: 70, x: 175, y: 365, props: ['pos'], max: 2 }
      ],
      par: 2,
      sol: { orange: { pos: [{ f: 54, v: [175, 365], e: 'linear' }, { f: 60, v: [420, 365], e: 'linear' }] } }
    },
    {
      id: 'L09', name: '금지 구역', en: 'No-Go Zone', dur: 6,
      brief: '빨간 구역에 닿으면 실패예요. 노란 지렛대로 공을 높이 날려서 건너편으로 보내세요.',
      hint: '공이 왼쪽 끝에 자리 잡을 때까지 정지 키로 붙잡아 두고, 다음 키에서 가속(Ease In)으로 휘두르면 공이 끝까지 실려서 날아가요.',
      ball: { x: 210, y: 60, t: 0.4 },
      goal: { x: 1105, y: 442, w: 270, h: 56 },
      hazards: [{ x: 680, y: 650, w: 620, h: 140 }],
      walls: [floor(950, 1280, 480), wall(1265, 330, 480), wall(140, 380, 560, 24), { shape: 'rect', x: 330, y: 560, w: 40, h: 160 }],
      mats: [
        { id: 'yellow', name: '노란 지렛대', color: C.yellow, shape: 'rect', w: 360, h: 26, x: 330, y: 470, rot: -14, props: ['rot'], max: 2 }
      ],
      par: 2,
      sol: { yellow: { rot: [{ f: 54, v: -14, e: 'linear' }, { f: 60, v: 70, e: 'in' }] } }
    },
    {
      id: 'L10', name: '엘리베이터', en: 'Elevator', dur: 8,
      brief: '목표가 높은 곳에 있어요. 세로로만 움직이는 보라 발판으로 공을 끌어올리고, 노란 막대로 밀어 넣으세요.',
      hint: '발판이 공을 선반 높이까지 올린 다음에 막대를 휘둘러야 해요. 막대는 정지 키로 기다렸다가 짧고 빠르게!',
      ball: { x: 360, y: 60, t: 0.5 },
      goal: { x: 1100, y: 272, w: 260, h: 56 },
      hazards: [{ x: 640, y: 705, w: 1280, h: 30 }],
      walls: [floor(620, 1280, 300), wall(1265, 150, 300), wall(215, 330, 720, 24)],
      mats: [
        { id: 'purple', name: '보라 발판', color: C.purple, shape: 'rect', w: 240, h: 26, x: 360, y: 640, props: ['pos'], lock: 'x', max: 1, grip: 0.9, bounce: 0.05 },
        { id: 'yellow', name: '노란 막대', color: C.yellow, shape: 'rect', w: 26, h: 300, x: 290, y: 130, props: ['rot'], max: 2 }
      ],
      par: 3,
      sol: {
        purple: { pos: [{ f: 75, v: [360, 300], e: 'out' }] },
        yellow: { rot: [{ f: 85, v: 0, e: 'linear' }, { f: 91, v: -80, e: 'in' }] }
      }
    },
    {
      id: 'L11', name: '좁은 틈', en: 'Narrow Gap', dur: 7,
      brief: '벽 사이의 좁은 틈을 지나야 목표에 닿아요. 분홍 판의 위치와 각도를 함께 맞춰 보세요.',
      hint: '이 판은 위치와 회전을 모두 쓸 수 있어요. 공을 받는 높이와 틈으로 흘려보내는 각도, 둘 다 맞아야 해요.',
      ball: { x: 420, y: 60, t: 0.5 },
      goal: { x: 1150, y: 592, w: 180, h: 56 },
      hazards: [{ x: 460, y: 700, w: 920, h: 40 }],
      walls: [floor(920, 1280, 620), wall(1265, 470, 620), wall(900, 0, 430, 40), wall(900, 510, 720, 40)],
      mats: [
        { id: 'pink', name: '분홍 판', color: C.pink, shape: 'rect', w: 520, h: 26, x: 560, y: 620, rot: -12, props: ['pos', 'rot'], max: 2 }
      ],
      par: 2,
      sol: { pink: { pos: [{ f: 20, v: [620, 450], e: 'linear' }], rot: [{ f: 20, v: 12, e: 'linear' }] } }
    },
    {
      id: 'L12', name: '피날레', en: 'Finale', dur: 9,
      brief: '지금까지 배운 위치·회전·크기·이징을 전부 써야 해요. 키는 아껴 쓰세요.',
      hint: '순서대로 생각해요: 받고(파란 판) → 넘기고(노란 막대) → 튕겨서(보라 공) → 골인.',
      ball: { x: 180, y: 60, t: 0.5 },
      goal: { x: 1140, y: 640, w: 160, h: 60 },
      hazards: [{ x: 640, y: 705, w: 760, h: 30 }],
      walls: [{ shape: 'cup', x: 1140, y: 630, w: 220, h: 130, t: 20 }, wall(15, 300, 720)],
      mats: [
        { id: 'blue', name: '파란 판', color: C.blue, shape: 'rect', w: 300, h: 26, x: 620, y: 120, rot: 12, props: ['pos'], max: 1 },
        { id: 'yellow', name: '노란 막대', color: C.yellow, shape: 'rect', w: 320, h: 26, x: 620, y: 420, rot: -14, props: ['rot'], max: 1 },
        { id: 'purple', name: '보라 공', color: C.purple, shape: 'circle', r: 70, x: 880, y: 600, scl: 30, props: ['scl'], max: 1, bounce: 0.75 }
      ],
      par: 3,
      sol: {
        blue: { pos: [{ f: 24, v: [280, 300], e: 'linear' }] },
        yellow: { rot: [{ f: 40, v: 14, e: 'ease' }] },
        purple: { scl: [{ f: 30, v: 160, e: 'linear' }] }
      }
    }
  ];

  if (typeof module !== 'undefined' && module.exports) module.exports = LEVELS; else root.LEVELS = LEVELS;
})(typeof window !== 'undefined' ? window : globalThis);
