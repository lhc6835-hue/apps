// Cosmetics: skins, head and back decorations, and movement trails.
// They change how a robot looks, never how it fights. A robot keeps the ids in
// its colors object: { main, sub, glow, skin, head, back, trail }.

export const LOOK_CATS = { skin: '스킨', head: '머리 장식', back: '등 장식', trail: '이동 흔적' };

export const LOOKS = {
  skin: {
    camo: { name: '위장 무늬', grade: 0, desc: '주 색 위에 얼룩 위장을 칠해요.' },
    hazard: { name: '경고 줄무늬', grade: 0, desc: '노랑과 검정 사선. 공사장 감성.' },
    check: { name: '체커', grade: 0, desc: '주 색과 보조 색 바둑판.' },
    dots: { name: '물방울', grade: 0, desc: '보조 색 점무늬.' },
    carbon: { name: '카본 직조', grade: 1, desc: '짜인 탄소 섬유 결.' },
    pixel: { name: '디지털 위장', grade: 1, desc: '네모난 픽셀 위장.' },
    tiger: { name: '호랑이 줄무늬', grade: 1, desc: '주황 바탕에 검은 줄.' },
    hex: { name: '육각 장갑', grade: 1, desc: '벌집 모양 장갑판 선.' },
    chrome: { name: '크롬 도금', grade: 2, desc: '주변이 비치는 은빛 금속.' },
    circuit: { name: '회로 기판', grade: 2, desc: '어두운 판 위로 발광 회로가 흘러요.' },
    frost: { name: '서리', grade: 2, desc: '얼음 결정이 낀 차가운 표면.' },
    holo: { name: '홀로그램', grade: 3, desc: '보는 각도에 따라 색이 바뀌어요.' },
    lava: { name: '용암 균열', grade: 3, desc: '갈라진 틈으로 열이 새어 나와요.' },
    galaxy: { name: '은하', grade: 3, desc: '반짝이는 별과 성운.' },
    gold: { name: '순금 도금', grade: 4, desc: '번쩍이는 금빛 표면.' },
    prism: { name: '프리즘', grade: 4, desc: '무지개가 몸 위로 흘러가요.' },
  },
  head: {
    flag: { name: '작은 깃발', grade: 0, desc: '포탑 위 삼각 깃발.' },
    cone: { name: '고깔모자', grade: 0, desc: '줄무늬 고깔. 축하할 일이 있을 때.' },
    spike: { name: '외뿔', grade: 0, desc: '포탑 위 뾰족한 뿔 하나.' },
    spring: { name: '스프링 안테나', grade: 0, desc: '끝에 공이 달린 안테나.' },
    cat: { name: '고양이 귀', grade: 1, desc: '쫑긋한 귀 한 쌍.' },
    mohawk: { name: '모히칸', grade: 1, desc: '포탑을 가로지르는 볏.' },
    bull: { name: '황소 뿔', grade: 1, desc: '양옆으로 휜 뿔.' },
    crest: { name: '초승달 투구', grade: 2, desc: '금빛 초승달 장식.' },
    propeller: { name: '프로펠러', grade: 2, desc: '계속 도는 프로펠러.' },
    halo: { name: '헤일로', grade: 3, desc: '머리 위에 떠 있는 빛의 고리.' },
    flame: { name: '불꽃 머리', grade: 3, desc: '포탑 위로 불꽃이 일렁여요.' },
    crown: { name: '왕관', grade: 4, desc: '보석이 박힌 금 왕관.' },
    planet: { name: '작은 행성', grade: 4, desc: '고리 달린 행성이 머리 위를 돌아요.' },
  },
  back: {
    pipes: { name: '배기 파이프', grade: 0, desc: '등 뒤로 솟은 파이프 두 개.' },
    banner: { name: '등 깃발', grade: 0, desc: '등에 꽂은 긴 깃발.' },
    tank: { name: '연료통', grade: 0, desc: '끈으로 묶은 보조 연료통.' },
    fins: { name: '꼬리 날개', grade: 1, desc: '안정 날개 한 쌍.' },
    swords: { name: '등 검', grade: 1, desc: 'X자로 맨 검 두 자루.' },
    cape: { name: '망토', grade: 2, desc: '바람에 날리는 망토.' },
    sail: { name: '등지느러미', grade: 2, desc: '공룡처럼 솟은 돛.' },
    ewings: { name: '에너지 날개', grade: 3, desc: '빛으로 된 날개가 맥동해요.' },
    drones: { name: '위성 드론', grade: 3, desc: '작은 드론 둘이 주위를 돌아요.' },
    dragon: { name: '용 날개', grade: 4, desc: '천천히 퍼덕이는 큰 날개.' },
    seraph: { name: '빛의 날개', grade: 4, desc: '깃털 모양 빛 날개 여섯 장.' },
  },
  trail: {
    dust: { name: '흙먼지', grade: 0, desc: '움직이면 먼지가 일어요.' },
    spark: { name: '불티', grade: 1, desc: '바닥에 불티가 튀어요.' },
    bubble: { name: '거품', grade: 1, desc: '지나간 자리에 거품이 떠올라요.' },
    neon: { name: '네온 줄', grade: 2, desc: '발광 색으로 빛나는 궤적.' },
    petal: { name: '꽃잎', grade: 2, desc: '꽃잎이 흩날려요.' },
    rainbow: { name: '무지개', grade: 3, desc: '색이 계속 바뀌는 궤적.' },
    ice: { name: '얼음 결정', grade: 3, desc: '차가운 결정이 반짝이며 떨어져요.' },
    stardust: { name: '별가루', grade: 4, desc: '금빛 별가루가 반짝여요.' },
    void: { name: '공허', grade: 4, desc: '보랏빛 틈과 검은 연기.' },
  },
};

export const lookItemId = (cat, id) => `look:${cat}:${id}`;
export const lookOf = (cat, id) => LOOKS[cat]?.[id] || null;

// keep only the look ids that exist (and, when owned is given, that are owned)
export function cleanLooks(colors, owned) {
  const out = {};
  for (const cat of Object.keys(LOOKS)) {
    const id = colors?.[cat];
    if (typeof id === 'string' && LOOKS[cat][id] && (!owned || owned.has(lookItemId(cat, id)))) out[cat] = id;
  }
  return out;
}
