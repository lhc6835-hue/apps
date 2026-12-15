// ALCHEMIA — game data: elements, 112 items, workstations, recipes, gathering grounds, customers, story.

export const ELEMENTS = {
  fire: { name: "화", full: "불", c: "#d8643a" },
  water: { name: "수", full: "물", c: "#4a8ac0" },
  earth: { name: "토", full: "흙", c: "#8a6a3a" },
  air: { name: "풍", full: "바람", c: "#9ab8b0" },
  light: { name: "광", full: "빛", c: "#e8d080" },
  shadow: { name: "음", full: "그림자", c: "#6a4a8a" },
  life: { name: "생", full: "생명", c: "#6aa04a" },
  metal: { name: "금", full: "금속", c: "#a8acb8" },
};

// kind: raw (gathered), powder (mortar), essence (alembic), compound, potion
// look: how the icon is drawn. raw items name their own sprite; the rest pick a vessel and a colour.
const I = {};
function add(id, kind, name, el, c, desc, extra = {}) { I[id] = { id, kind, name, el, c, desc, ...extra }; }

// ---- raw: 31 (30 gathered + well water)
add("water", "raw", "우물물", ["water"], "#5a8ab0", "공방 뒤 우물에서 길어 온 물. 얼마든지 쓸 수 있다.", { free: true });
add("herb", "raw", "약쑥", ["life"], "#6a9a3a", "언덕 어디서나 자라는 쓴 풀. 상처에 좋다.");
add("moonflower", "raw", "월하초", ["light"], "#d8d0f0", "밤에만 피는 흰 꽃. 꽃잎이 희미하게 빛난다.");
add("feather", "raw", "잿빛 깃털", ["air"], "#a8a8a0", "언덕 바람에 실려 온 깃털. 놀랄 만큼 가볍다.");
add("mud", "raw", "검은 진흙", ["earth"], "#4a3a2a", "물기를 머금은 기름진 흙.");
add("honey", "raw", "야생 꿀", ["life"], "#e0a030", "벌집에서 떼어 낸 꿀. 벌들이 가만있지 않는다.");
add("redcap", "raw", "홍갓버섯", ["fire"], "#b8402a", "갓이 붉은 버섯. 씹으면 혀가 얼얼하다.");
add("bluecap", "raw", "청갓버섯", ["water"], "#3a6aa0", "서늘한 그늘에서 자라는 푸른 버섯.");
add("glowmoss", "raw", "인광 이끼", ["light"], "#8ad070", "어둠 속에서 초록빛을 내는 이끼.");
add("mandrake", "raw", "만드라고라", ["earth"], "#a07a50", "사람 모양 뿌리. 깊이 박혀 있어 여러 번 당겨야 한다.", { taps: 3 });
add("web", "raw", "거미줄", ["air", "shadow"], "#d0d0d0", "이슬 맺힌 거미줄. 질기고 끈적하다.");
add("dew", "raw", "새벽 이슬", ["water"], "#a8d8f0", "해 뜨기 전 호숫가 풀잎에 맺힌 이슬.");
add("frogspawn", "raw", "개구리 알", ["water", "life"], "#7aa088", "미끈한 알 덩어리. 손에서 자꾸 미끄러진다.");
add("salt", "raw", "호숫가 소금", ["earth"], "#e8e4d8", "마른 물가에 하얗게 앉은 소금 결정.");
add("mermaidscale", "raw", "인어 비늘", ["water"], "#6ad0c8", "물안개 속에서만 잠깐 보이는 무지갯빛 비늘.", { rare: true });
add("charcoal", "raw", "숯", ["fire"], "#2e2a2a", "옛 광부들이 남긴 숯더미.");
add("iron", "raw", "철광석", ["metal"], "#7a5a4a", "붉은 녹이 슨 광석. 곡괭이질이 필요하다.", { taps: 2 });
add("sulfur", "raw", "유황", ["fire"], "#d8c040", "노란 결정. 썩은 달걀 냄새가 난다.");
add("crystal", "raw", "수정", ["light"], "#c8e0f0", "갱도 벽에 박힌 맑은 수정.", { taps: 2 });
add("silver", "raw", "은광석", ["metal"], "#c0c4d0", "푸른 기가 도는 은 광맥.", { taps: 2 });
add("gold", "raw", "사금", ["metal", "light"], "#e8b830", "갱도 물길에서 반짝이는 금 알갱이.", { rare: true });
add("mercury", "raw", "수은 방울", ["metal", "water"], "#b8bcc8", "바위틈에 고인 은빛 액체. 맨손으로 만지지 말 것.", { rare: true });
add("nightshade", "raw", "벨라돈나", ["shadow"], "#5a2a5a", "검보랏빛 열매. 한 알로도 사람을 해친다.");
add("batwing", "raw", "박쥐 날개", ["shadow", "air"], "#3a2a2a", "늪 고목에 매달린 박쥐가 떨군 날개막.");
add("ghostmist", "raw", "망령 안개", ["shadow"], "#9a9ab8", "늪 위에 떠도는 차가운 안개. 병에 가두어야 한다.", { rare: true });
add("cloud", "raw", "구름솜", ["air"], "#e8ecf0", "봉우리에 걸린 구름을 뜯어 낸 솜.");
add("ice", "raw", "만년빙", ["water"], "#a0d0e8", "녹지 않는 얼음 조각.", { taps: 2 });
add("stardust", "raw", "별가루", ["light"], "#f0e8b0", "별똥별이 지나간 자리에 남은 가루.", { rare: true });
add("lava", "raw", "용암석", ["fire", "earth"], "#5a2a20", "아직 온기가 남은 검붉은 돌.", { taps: 2 });
add("salamander", "raw", "도롱뇽 꼬리", ["fire", "life"], "#d86a2a", "불도롱뇽이 떼어 놓고 간 꼬리. 다시 자란다.");
add("dragonscale", "raw", "용의 비늘", ["fire", "metal"], "#8a2a2a", "화구 근처에서 드물게 발견되는 비늘.", { rare: true, taps: 3 });

// ---- powders: 15 (mortar)
add("p_herb", "powder", "약쑥 가루", ["life"], "#7aa048", "말려 빻은 약쑥.");
add("p_redspore", "powder", "적포자", ["fire"], "#c85a3a", "홍갓버섯을 빻으면 나오는 붉은 포자.");
add("p_bluespore", "powder", "청포자", ["water"], "#4a7ab0", "청갓버섯의 서늘한 포자.");
add("p_pollen", "powder", "월하 화분", ["light"], "#e0d8a8", "월하초 꽃술의 고운 가루.");
add("p_down", "powder", "솜털", ["air"], "#d8d4cc", "깃털을 빻아 얻은 솜털.");
add("p_glow", "powder", "인광 가루", ["light"], "#a0e080", "인광 이끼를 말려 빻은 가루.");
add("p_root", "powder", "뿌리 가루", ["earth"], "#b08a5a", "만드라고라 뿌리를 빻은 가루.");
add("p_ash", "powder", "재", ["fire", "earth"], "#5a5650", "숯을 곱게 빻은 재.");
add("p_shadow", "powder", "그림자 가루", ["shadow"], "#4a3a5a", "빛을 먹는 검은 가루.");
add("p_frost", "powder", "서리 가루", ["water", "air"], "#d0ecf8", "만년빙을 빻은 가루. 손에 닿으면 하얗게 언다.");
add("p_crystal", "powder", "수정 가루", ["light"], "#d8e8f4", "수정을 빻은 반짝이는 가루.");
add("p_volcanic", "powder", "화산재", ["fire", "earth"], "#6a3a30", "용암석을 빻은 뜨거운 재.");
add("p_silver", "powder", "은가루", ["metal"], "#c8ccd8", "은광석에서 골라 빻은 은.");
add("p_gold", "powder", "금가루", ["metal", "light"], "#f0c040", "사금을 빻은 가루. 아주 비싸다.");
add("p_dragon", "powder", "용린 가루", ["fire", "metal"], "#a03028", "용의 비늘을 빻은 가루. 빻는 데만 반나절이 걸린다.");

// ---- essences: 10 (alembic)
add("e_distilled", "essence", "증류수", ["water"], "#c8e4f0", "불순물을 걸러 낸 맑은 물.");
add("e_water", "essence", "물의 정수", ["water"], "#3a8ad0", "물의 성질만 남긴 정수.");
add("e_earth", "essence", "흙의 정수", ["earth"], "#9a7040", "흙의 성질만 남긴 정수.");
add("e_air", "essence", "바람의 정수", ["air"], "#b0d8d0", "뚜껑을 열면 날아가 버리는 정수.");
add("e_light", "essence", "빛의 정수", ["light"], "#f0e090", "어두운 방에서도 빛나는 정수.");
add("e_shadow", "essence", "그림자 정수", ["shadow"], "#5a3a7a", "빛을 빨아들이는 정수.");
add("e_life", "essence", "생명의 정수", ["life"], "#70c050", "따뜻하고 맥박이 느껴지는 정수.");
add("e_fire", "essence", "불의 정수", ["fire"], "#e86a2a", "병이 뜨겁다. 천으로 감싸 쥘 것.");
add("e_metal", "essence", "금속 정수", ["metal"], "#a0a8b8", "무겁고 차가운 은빛 정수.");
add("e_star", "essence", "별빛 정수", ["light"], "#f8f0c8", "스승님도 몇 방울밖에 만들지 못했다는 정수.");

// ---- compounds: 5
add("c_syrup", "compound", "정제 꿀", ["life"], "#e8a828", "증류기로 졸여 맑게 한 꿀.");
add("c_slime", "compound", "점액", ["water", "life"], "#80b890", "개구리 알을 증류해 얻은 끈적한 점액.");
add("c_brine", "compound", "염수", ["water", "earth"], "#b8c8c8", "소금을 녹인 짠물.");
add("c_powder", "compound", "흑색 화약", ["fire"], "#3a3434", "숯과 유황을 섞은 가루. 불을 멀리할 것.");
add("c_sludge", "compound", "검은 찌꺼기", ["shadow", "earth"], "#2a2a22", "실패한 조합이 남긴 찌꺼기. 쓸모가 있을지도.");

// ---- potions: 51
// p(id, name, color, vessel, value, ingredients, desc, requests)
function p(id, name, c, vessel, value, ins, desc, req) {
  add(id, "potion", name, null, c, desc, { vessel, value, ins, req });
}
// vessel: flask, vial, bottle, round, phial, jar, ampoule, gourd, bomb, tin
p("heal", "상처 팅크", "#c04a3a", "vial", 14, ["herb", "water"], "베인 상처와 멍에 바르는 팅크.",
  ["부두에서 밧줄에 손을 쓸렸소. 덧나기 전에 바를 것을 주시오.", "아이가 넘어져 무릎이 깊이 까졌어요."]);
p("glow", "인광수", "#d8d0f8", "round", 12, ["moonflower", "water"], "흔들면 한동안 은은하게 빛나는 물.",
  ["밤 순찰에 쓸 불빛이 필요하네. 기름 등은 바람에 꺼져서.", "지하 창고에 불을 켤 수가 없어서요. 불 없는 빛이 있다면."]);
p("featherfall", "경신수", "#c8d0d8", "phial", 14, ["p_down", "water"], "몸이 한결 가벼워지는 물. 낙상 방지용.",
  ["지붕 수리를 하는데 발을 헛디딜까 겁이 납니다.", "높은 돛대에 올라야 하오. 떨어져도 다치지 않을 무언가를."]);
p("cough", "진해 시럽", "#c88a30", "bottle", 15, ["honey", "p_herb"], "기침을 가라앉히는 달고 쓴 시럽.",
  ["열병이 지나간 뒤로 기침이 멎질 않소.", "어머니가 밤새 기침을 하세요. 잠이라도 주무시게."]);
p("fertilizer", "비옥토", "#6a5a2a", "jar", 12, ["mud", "p_herb"], "밭에 뿌리면 시든 싹이 고개를 든다.",
  ["올해는 재가 내려 밭이 죽었소. 뭐라도 해 봐야지.", "정원의 장미가 말라 가요. 돌아가신 남편이 심은 거라."]);

p("warm", "온열 탕약", "#c8582a", "round", 18, ["redcap", "water"], "몸속부터 데워 주는 탕약.",
  ["새벽 조업 나가면 손이 곱아서 그물을 못 당기오.", "오한이 들어 이가 딱딱 부딪히오."]);
p("fever", "해열 탕약", "#4a7ab8", "round", 20, ["bluecap", "water"], "열을 내리는 서늘한 탕약. 잿빛 열병에 찾는 이가 많다.",
  ["아들이 사흘째 열이 내리지 않습니다. 제발.", "잿빛 열병 초기라고들 하오. 열부터 잡아야겠소."]);
p("burnsalve", "화상 연고", "#6aa0a0", "tin", 20, ["p_herb", "p_bluespore"], "덴 자리를 식히고 아물게 하는 연고.",
  ["대장간에서 쇳물이 튀었소. 팔뚝이 엉망이오.", "빵 굽다가 화덕에 손을 데었어요."]);
p("vigor", "각성제", "#d86a2a", "vial", 20, ["p_redspore", "honey"], "밤을 새워도 눈이 감기지 않게 해 준다.",
  ["장부 마감이 내일이오. 오늘 밤은 잘 수가 없소.", "야간 경비 교대가 비었네. 이틀 연속이야."]);
p("lampoil", "영구등 기름", "#a8d878", "bottle", 22, ["glowmoss", "c_syrup"], "연기도 냄새도 없이 오래 타는 등잔 기름.",
  ["예배당 등잔이 그을음 때문에 성화가 다 검어졌습니다.", "등대 기름이 바닥났소. 오늘 밤 배가 들어오는데."]);
p("courage", "용기의 영약", "#d84a3a", "flask", 24, ["e_fire", "e_life"], "떨리는 손을 멈추게 하는 붉은 영약.",
  ["내일 결투 재판에 나서야 하오. 손이 떨려서 검을 못 쥐겠소.", "처음으로 배를 몰고 먼 바다로 나갑니다."]);

p("voice", "목청 정화수", "#e0c070", "phial", 22, ["honey", "dew"], "쉰 목을 맑게 틔워 주는 물.",
  ["성가대 독창이 모레인데 목이 갔습니다.", "광장에서 포고문을 읽어야 하는데 목소리가 안 나오오."]);
p("raincloud", "비구름 병", "#8aa0b8", "round", 24, ["dew", "p_down"], "마개를 열면 작은 비구름이 피어오른다.",
  ["가뭄으로 묘목이 다 말라 가오. 비 한 줄기라도.", "온실에 비를 내릴 방법을 찾고 있소."]);
p("digest", "소화 탕약", "#a8b070", "bottle", 22, ["c_brine", "herb"], "체기를 내려 주는 짭짤한 탕약.",
  ["잔칫상에서 과식을 했더니 속이 뒤집혔소.", "상한 생선을 먹은 것 같소."]);
p("cleanser", "정화 세정액", "#8ab8c8", "jar", 22, ["c_brine", "p_bluespore"], "곰팡이와 얼룩을 지워 내는 세정액.",
  ["창고 벽에 검은 곰팡이가 번집니다.", "피 얼룩이 빠지지 않소. 묻지는 마시오."]);
p("antidote", "해독제", "#5ab070", "vial", 28, ["e_life", "c_brine"], "웬만한 독은 이것으로 씻어 낸다.",
  ["늪 뱀에게 물렸소. 다리가 점점 저려 오오.", "가게 고양이가 쥐약을 먹었어요."]);
p("calm", "진정제", "#8ab0d8", "round", 26, ["e_water", "p_pollen"], "들뜬 마음을 가라앉히는 푸른 물약.",
  ["남편을 바다에 잃은 뒤로 밤마다 가슴이 뜁니다.", "환자가 발작을 해서요. 진정시킬 것이 필요합니다."]);
p("sleep", "수면 묘약", "#7a70b8", "gourd", 30, ["honey", "p_pollen", "dew"], "한 모금이면 아침까지 꿈 없이 잔다.",
  ["열병으로 앓는 아이가 통 잠을 못 잡니다.", "전쟁에서 돌아온 뒤로 눈만 감으면 그때가 보이오."]);
p("love", "연모의 묘약", "#d86a8a", "gourd", 34, ["honey", "p_pollen", "p_redspore"], "마음을 조금 더 솔직하게 만드는 약. 마음을 만들지는 못한다.",
  ["청혼을 하려는데 말이 목에 걸려 나오질 않소.", "결혼한 지 이십 년이오. 그 사람이 나를 다시 봐 주었으면."]);

p("repel", "해충 기피제", "#7a7a5a", "tin", 30, ["p_ash", "p_herb"], "벌레가 꼬이지 않게 바르는 고약.",
  ["곡물 창고에 바구미가 들끓소.", "늪 근처로 측량을 나가오. 모기에 뜯겨 죽을 것 같소."]);
p("strength", "괴력의 영약", "#b8582a", "flask", 36, ["p_root", "e_fire"], "잠시 황소의 힘을 빌린다.",
  ["무너진 갱도에 동료가 갇혔소. 돌을 치워야 해.", "부두 하역꾼이 셋이나 열병으로 누웠소."]);
p("ironskin", "강철 피부", "#8a8e98", "bottle", 38, ["e_metal", "e_earth"], "살갗이 한동안 쇠처럼 단단해진다.",
  ["내일 산적 소굴로 토벌을 나가네.", "투기장 시합이오. 죽지만 않으면 되오."]);
p("nightsight", "야안 점안액", "#9ad078", "phial", 34, ["p_glow", "e_water"], "눈에 떨어뜨리면 어둠이 걷힌다.",
  ["갱도 등불이 자꾸 꺼지오.", "밤에만 우는 새를 찾고 있소. 학회에 보고해야 해서."]);
p("focus", "명석의 영약", "#a0c8e8", "vial", 38, ["p_crystal", "e_water"], "머릿속 안개가 걷히고 생각이 또렷해진다.",
  ["길드 시험이 사흘 남았습니다.", "늙으니 장부 숫자가 자꾸 헷갈리오."]);
p("silvertongue", "은설의 시럽", "#c8ccd8", "bottle", 40, ["p_silver", "honey"], "말이 매끄럽게 흘러나오게 하는 시럽.",
  ["의회에서 세금 감면을 청원해야 하오.", "빚쟁이를 설득해야 하는데 말재주가 없소."]);
p("purify", "성은 정화수", "#e0e4f0", "round", 42, ["p_silver", "e_distilled"], "은을 녹여 만든 물. 저주받은 물건을 씻는다.",
  ["죽은 남편의 반지를 낀 뒤로 악몽을 꿉니다.", "우물에서 썩은 냄새가 납니다. 마을 전체가 쓰는 우물이오."]);
p("blast", "폭약병", "#3a3434", "bomb", 44, ["c_powder", "e_fire"], "던지면 터진다. 함부로 흔들지 말 것.",
  ["갱도 입구를 막은 바위를 치워야 하오.", "옛 성벽 철거 공사요. 허가증은 여기 있소."]);

p("ink", "그림자 잉크", "#2a2236", "bottle", 46, ["p_shadow", "water"], "주인이 아닌 눈에는 보이지 않는 잉크.",
  ["누구도 읽어선 안 될 편지를 써야 합니다.", "장부를 두 벌 쓰는 데 필요하오. 그 이상은 묻지 마시오."]);
p("invisible", "은신의 영약", "#8a7aa8", "flask", 56, ["e_shadow", "e_air"], "마신 자의 모습이 한동안 흐려진다.",
  ["밀수꾼 소굴에 잠입해야 하네. 경비대 일이야.", "아버지 몰래 집을 나가야 해요. 보내 주세요."]);
p("resin", "끈끈이 수지", "#c8a858", "tin", 44, ["web", "c_syrup"], "무엇이든 붙여 버리는 수지.",
  ["배 밑창에 금이 갔소. 출항이 내일이오.", "깨진 성배를 붙여야 합니다. 주교님 모르게."]);
p("truth", "자백제", "#c8c0e0", "phial", 52, ["p_crystal", "nightshade"], "마신 자는 묻는 말에 거짓을 말하지 못한다.",
  ["창고 도둑이 잡혔는데 공범을 불지 않소.", "약혼자가 무언가 숨기고 있어요."]);
p("shrink", "축소의 영약", "#a090c0", "vial", 50, ["p_down", "e_shadow"], "몸이 한동안 고양이만큼 작아진다.",
  ["굴뚝 속에 반지를 빠뜨렸소. 사람이 들어갈 수가 없어.", "쥐구멍 너머 벽 안쪽을 봐야 하오."]);
p("gills", "수중 호흡약", "#5aa8a8", "round", 52, ["c_slime", "e_air"], "물속에서도 숨을 쉴 수 있게 된다.",
  ["항구 바닥에 가라앉은 화물을 건져야 하오.", "호수 밑에 옛 수도원이 잠겨 있다더군."]);
p("smoke", "연막탄", "#4a4a40", "bomb", 46, ["c_sludge", "e_fire"], "깨뜨리면 짙은 연기가 방을 채운다.",
  ["극단 공연에 쓸 연기가 필요하오. 마녀가 사라지는 장면이오.", "빚쟁이들이 문 앞을 지키고 있소."]);

p("flight", "비행의 영약", "#c8e0f0", "flask", 66, ["cloud", "e_air"], "마시면 깃털처럼 떠오른다. 잠깐만.",
  ["절벽 둥지의 알을 가져와야 합니다. 연구용이오.", "종탑 꼭대기 종이 녹슬어 멈췄소."]);
p("haste", "신속의 영약", "#e8a050", "vial", 60, ["e_air", "p_redspore"], "발이 바람처럼 빨라진다.",
  ["의사를 모셔 와야 해요. 옆 마을까지 반나절 길이에요.", "전령이오. 이 편지가 해 지기 전에 수도에 닿아야 하오."]);
p("fireward", "화염 저항약", "#a0d0e0", "bottle", 62, ["p_frost", "e_life"], "불길 속에서도 살갗이 타지 않는다.",
  ["불난 집에 아이가 남아 있소!", "용광로 수리를 해야 하오. 불을 끌 수는 없고."]);
p("frostbomb", "냉기 폭약", "#c8ecf8", "bomb", 60, ["p_frost", "e_air"], "깨지는 순간 주변을 얼려 버린다.",
  ["생선이 썩기 전에 수도까지 실어 날라야 하오.", "늪 괴물이 마을 어귀까지 나왔소."]);
p("coldward", "방한 탕약", "#d86a3a", "round", 58, ["e_fire", "p_down"], "한겨울 바다에서도 몸이 식지 않는다.",
  ["북쪽 항로로 고래잡이를 나갑니다.", "산 너머 수도원까지 눈길을 걸어야 하오."]);
p("giant", "거인화 영약", "#8a6a3a", "flask", 80, ["strength", "e_earth"], "몸이 집채만큼 커진다. 반 시진 동안.",
  ["다리가 무너졌소. 수레가 강을 건너야 하오.", "수확철인데 일손이 없소. 혼자서 밭 전체를 갈아야 하오."]);
p("luck", "행운의 영약", "#e8c848", "phial", 76, ["p_gold", "e_light"], "운명의 저울이 조금 기운다.",
  ["오늘 밤 큰 판이 있소.", "가게를 새로 엽니다. 시작이 좋았으면 해서요."]);
p("mirror", "예지의 거울액", "#b8bcd0", "round", 78, ["mercury", "p_silver"], "그릇에 부으면 수면에 먼 곳이 비친다.",
  ["남편이 탄 배가 석 달째 소식이 없어요.", "잃어버린 딸이 어디 있는지 알고 싶소."]);
p("catalyst", "변성 촉매", "#c8a040", "ampoule", 90, ["mercury", "sulfur", "salt"], "수은, 유황, 소금. 세 원질을 묶은 촉매.",
  ["학회에서 시연할 변성 촉매가 필요하오. 진짜여야 하오.", "길드 감사관이오. 공방의 실력을 확인하러 왔소."]);
p("youth", "회춘의 영약", "#a8e0a0", "gourd", 96, ["e_life", "p_gold", "dew"], "주름 몇 줄을 걷어 간다. 세월까지는 아니다.",
  ["거울을 보기가 두려워졌소.", "늙은 아내에게 젊은 날을 하루만 돌려주고 싶소."]);

p("lavaloam", "화산 비료", "#8a3a2a", "jar", 88, ["p_volcanic", "e_fire"], "죽은 땅도 다시 살린다는 검붉은 흙.",
  ["재 내린 땅에 아무것도 자라지 않소. 열병보다 굶주림이 무섭소.", "수도원 포도밭을 되살려야 합니다."]);
p("dragonbreath", "용의 숨결", "#e8582a", "flask", 110, ["p_dragon", "e_fire"], "한 모금이면 입에서 불길이 쏟아진다.",
  ["늪 괴물 토벌대요. 칼이 듣지 않소.", "얼어붙은 항구를 녹여야 하오."]);
p("siren", "인어의 노래", "#5ad0c0", "gourd", 120, ["mermaidscale", "e_water", "honey"], "듣는 이를 홀리는 목소리를 빌려준다.",
  ["폭풍 속에서 선원들을 진정시킬 목소리가 필요하오.", "왕궁 연회에서 노래해야 합니다. 마지막 기회예요."]);
p("ghostform", "망령화 영약", "#a8a8c8", "phial", 118, ["ghostmist", "e_shadow"], "몸이 반쯤 안개가 되어 벽을 지난다.",
  ["봉인된 지하 묘소에 들어가야 하오. 교회의 의뢰요.", "감옥에 갇힌 형을 만나야 하오. 마지막으로."]);
p("starlight", "성광수", "#f0e8c0", "round", 124, ["e_star", "e_light"], "별빛을 그대로 담은 물. 어둠을 쫓는다.",
  ["밤마다 무언가 창문을 긁습니다.", "천문대의 렌즈를 닦을 별빛이 필요하오."]);
p("elixir", "엘릭서", "#f0d0a0", "ampoule", 180, ["e_life", "e_star", "p_gold"], "만병을 다스린다는 영약. 잿빛 열병마저.",
  ["의사들이 손을 놓았소. 딸아이에게 남은 날이 없소.", "열병으로 쓰러진 시장님이오. 도시가 그를 필요로 하오."]);
p("stone", "현자의 돌", "#c82a3a", "stone", 400, ["catalyst", "p_gold", "e_star"], "대업(大業)의 끝. 스승님이 평생을 바친 붉은 돌.",
  ["…스승께서 끝내 완성하지 못한 것을, 정말 자네가?"]);

export const ITEMS = I;
export const ITEM_LIST = Object.values(I);

// ---- workstations
export const MORTAR = {
  herb: "p_herb", redcap: "p_redspore", bluecap: "p_bluespore", moonflower: "p_pollen", feather: "p_down",
  glowmoss: "p_glow", mandrake: "p_root", charcoal: "p_ash", nightshade: "p_shadow", batwing: "p_shadow",
  ice: "p_frost", crystal: "p_crystal", lava: "p_volcanic", silver: "p_silver", gold: "p_gold", dragonscale: "p_dragon",
};
export const ALEMBIC = {
  water: "e_distilled", dew: "e_water", ice: "e_water", mud: "e_earth", mandrake: "e_earth", feather: "e_air", cloud: "e_air",
  moonflower: "e_light", glowmoss: "e_light", nightshade: "e_shadow", batwing: "e_shadow", ghostmist: "e_shadow",
  herb: "e_life", redcap: "e_fire", salamander: "e_fire", sulfur: "e_fire", iron: "e_metal", mercury: "e_metal",
  stardust: "e_star", honey: "c_syrup", frogspawn: "c_slime",
};
// cauldron: order doesn't matter
export const RECIPES = [
  { ins: ["salt", "water"], out: "c_brine" },
  { ins: ["charcoal", "sulfur"], out: "c_powder" },
  ...ITEM_LIST.filter((x) => x.kind === "potion").map((x) => ({ ins: x.ins, out: x.id })),
];
const key = (ins) => [...ins].sort().join("+");
export const RECIPE_BY_KEY = Object.fromEntries(RECIPES.map((r) => [key(r.ins), r.out]));
export const recipeFor = (ins) => RECIPE_BY_KEY[key(ins)] ?? null;

// ---- gathering grounds
// spots: [x, y] in the 480x270 scene where things can appear. hazard: what bites back.
export const PLACES = [
  { id: "hill", name: "바람 언덕", day: 1, dark: false, sky: ["#8a8a8a", "#b0aa98"], desc: "도시 북쪽의 낮은 언덕. 잿빛 하늘 아래 약초가 자란다.",
    items: [["herb", 5], ["moonflower", 3], ["feather", 3], ["mud", 2], ["honey", 2]],
    hazard: { id: "wasp", name: "말벌", status: "쏘임", text: "말벌에 쏘였다", sfx: "sting" } },
  { id: "forest", name: "이끼 숲", day: 2, dark: false, sky: ["#3a4a3a", "#5a6a4a"], desc: "해가 들지 않는 오래된 숲. 버섯과 이끼가 무성하다.",
    items: [["redcap", 3], ["bluecap", 3], ["glowmoss", 3], ["mandrake", 2], ["web", 2], ["herb", 2]],
    hazard: { id: "spider", name: "독거미", status: "독기", text: "거미에 물렸다", sfx: "sting" } },
  { id: "lake", name: "안개 호수", day: 3, dark: false, sky: ["#8a9aa8", "#c0c8cc"], desc: "물안개가 걷히지 않는 호수. 물가에 소금이 앉는다.",
    items: [["dew", 4], ["frogspawn", 3], ["salt", 3], ["bluecap", 1], ["mermaidscale", 1]],
    hazard: { id: "leech", name: "거머리", status: "독기", text: "거머리가 달라붙었다", sfx: "sting" } },
  { id: "mine", name: "버려진 광산", day: 4, dark: true, sky: ["#1a1614", "#2a2420"], desc: "열병 이후 버려진 광산. 낙석을 조심할 것.",
    items: [["charcoal", 3], ["iron", 3], ["sulfur", 3], ["crystal", 2], ["silver", 2], ["gold", 1], ["mercury", 1]],
    hazard: { id: "rock", name: "낙석", status: "타박", text: "돌에 맞았다", sfx: "earth" } },
  { id: "marsh", name: "잿빛 늪", day: 5, dark: true, sky: ["#3a3a34", "#55554a"], desc: "열병이 처음 시작되었다는 늪. 독기가 피어오른다.",
    items: [["nightshade", 3], ["batwing", 3], ["mud", 2], ["frogspawn", 2], ["ghostmist", 1]],
    hazard: { id: "miasma", name: "독기", status: "독기", text: "독기를 들이마셨다", sfx: "shadow" } },
  { id: "peak", name: "운무봉", day: 6, dark: false, sky: ["#a8b8c8", "#e0e8ec"], desc: "구름 위로 솟은 봉우리. 바람이 사람을 밀어낸다.",
    items: [["cloud", 4], ["ice", 3], ["feather", 2], ["crystal", 2], ["stardust", 1]],
    hazard: { id: "gust", name: "돌풍", status: "휘청", text: "돌풍에 휘청였다", sfx: "air" } },
  { id: "volcano", name: "재의 화산", day: 8, dark: true, sky: ["#2a1410", "#5a2418"], desc: "도시에 재를 뿌리는 화산. 열병과 관계가 있을지도.",
    items: [["lava", 3], ["salamander", 3], ["sulfur", 2], ["charcoal", 2], ["dragonscale", 1]],
    hazard: { id: "ember", name: "불똥", status: "화상", text: "불똥에 데었다", sfx: "fire" } },
];

// ---- upgrades (tool shop)
export const UPGRADES = [
  { id: "basket1", name: "큰 바구니", desc: "채집 바구니가 18칸으로 늘어난다.", price: 40 },
  { id: "basket2", name: "짐수레", desc: "채집 바구니가 24칸으로 늘어난다.", price: 120, needs: "basket1" },
  { id: "gloves", name: "가죽 장갑", desc: "쏘임, 독기, 화상 같은 상처가 절반만 아프다.", price: 60 },
  { id: "pick", name: "곡괭이", desc: "광석과 뿌리를 캘 때 한 번 덜 내리쳐도 된다.", price: 80 },
  { id: "hourglass", name: "모래시계", desc: "채집 시간이 6초 늘어난다.", price: 70 },
  { id: "slot3", name: "세 번째 투입구", desc: "가마솥에 재료를 세 가지까지 넣을 수 있다.", price: 90 },
  { id: "bellows", name: "풀무", desc: "절구, 증류기, 가마솥 작업 시간이 절반이 된다.", price: 100 },
  { id: "bell", name: "문간 종", desc: "손님들이 20% 더 오래 기다려 준다.", price: 80 },
  { id: "expedition", name: "새벽 원정", desc: "하루에 채집터 두 곳을 다녀올 수 있다.", price: 150 },
];

// ---- the guild's debt: paid every 4 days
export const DEBT = [
  { day: 4, amount: 80 },
  { day: 8, amount: 180 },
  { day: 12, amount: 300 },
  { day: 16, amount: 450 },
  { day: 20, amount: 600 },
];
export const DEBT_STRIKES = 3;

export const RANKS = [
  { n: 0, name: "무명" },
  { n: 10, name: "견습" },
  { n: 30, name: "숙련" },
  { n: 60, name: "명인" },
  { n: 110, name: "대가" },
];

// ---- customers: who comes to the counter. look: parts the portrait is built from
export const PEOPLE = [
  { id: "sailor", name: "선원", look: { skin: 1, hair: "cap", hc: "#3a4a6a", cloth: "#4a5a7a", beard: 1 } },
  { id: "guard", name: "경비병", look: { skin: 0, hair: "helm", hc: "#8a8e98", cloth: "#6a2a2a", beard: 0 } },
  { id: "smith", name: "대장장이", look: { skin: 2, hair: "bald", hc: "#2a201a", cloth: "#5a3a2a", beard: 2 } },
  { id: "widow", name: "상복 입은 여인", look: { skin: 0, hair: "veil", hc: "#1e1a20", cloth: "#2a262e", beard: 0 } },
  { id: "fisher", name: "늙은 어부", look: { skin: 1, hair: "short", hc: "#c8c4b8", cloth: "#6a6a4a", beard: 2 } },
  { id: "monk", name: "수도사", look: { skin: 0, hair: "hood", hc: "#5a4a3a", cloth: "#5a4a3a", beard: 0 } },
  { id: "merchant", name: "상인", look: { skin: 0, hair: "hat", hc: "#3a2a4a", cloth: "#6a3a5a", beard: 1 } },
  { id: "miner", name: "광부", look: { skin: 2, hair: "cap", hc: "#4a3a2a", cloth: "#4a4038", beard: 1 } },
  { id: "scholar", name: "학자", look: { skin: 0, hair: "long", hc: "#5a5a5a", cloth: "#2a3a4a", beard: 2, glasses: 1 } },
  { id: "hunter", name: "사냥꾼", look: { skin: 1, hair: "hood", hc: "#3a4a2a", cloth: "#4a5a3a", beard: 1 } },
  { id: "noble", name: "귀부인", look: { skin: 0, hair: "bun", hc: "#8a5a2a", cloth: "#4a2a5a", beard: 0, jewel: 1 } },
  { id: "farmer", name: "농부", look: { skin: 1, hair: "straw", hc: "#c8a860", cloth: "#6a5a3a", beard: 0 } },
  { id: "clerk", name: "서기", look: { skin: 0, hair: "short", hc: "#2a1e18", cloth: "#3a3a4a", beard: 0, glasses: 1 } },
  { id: "pilgrim", name: "순례자", look: { skin: 1, hair: "hood", hc: "#8a8070", cloth: "#7a7060", beard: 2 } },
  { id: "mercenary", name: "용병", look: { skin: 2, hair: "short", hc: "#5a2a1a", cloth: "#3a3430", beard: 1, scar: 1 } },
  { id: "baker", name: "빵집 여주인", look: { skin: 1, hair: "kerchief", hc: "#c8c0a8", cloth: "#8a6a4a", beard: 0 } },
  { id: "inspector", name: "길드 감사관", look: { skin: 0, hair: "hat", hc: "#1a1a1e", cloth: "#1e1e26", beard: 1, glasses: 1 } },
];

// ---- the master's journal: found in the workshop and on the gathering grounds
export const JOURNAL = [
  { id: 0, title: "첫 장", text: "이 수기를 읽는 이가 내 제자라면, 나는 이미 이 도시에 없을 것이다.\n공방과 빚, 그리고 끝내지 못한 일을 너에게 남긴다. 미안하구나.\n\n재료는 직접 구해라. 남이 캔 뿌리는 믿을 수 없다." },
  { id: 1, title: "절구와 증류기", text: "절구는 형태를 부수고, 증류기는 성질만 남긴다.\n같은 약쑥이라도 빻으면 가루가, 끓여 올리면 생명의 정수가 된다.\n가마솥은 둘이나 셋을 하나로 묶는다. 순서는 상관없다." },
  { id: 2, title: "잿빛 열병", text: "화산이 재를 뿜은 그해 가을부터 열병이 돌았다.\n열은 해열 탕약으로 잡을 수 있으나 뿌리는 뽑히지 않는다.\n늪에서 시작되었다는 소문을 확인해야 한다." },
  { id: 3, title: "세 원질", text: "수은은 정신, 유황은 영혼, 소금은 육체.\n셋을 한 솥에 묶으면 변성의 촉매가 된다.\n광산과 호수를 오가야 할 것이다." },
  { id: 4, title: "별의 정수", text: "운무봉 꼭대기, 별똥별이 지나간 밤에만 별가루가 남는다.\n그것을 증류기에 올려라. 단 몇 방울이 평생의 값어치를 한다." },
  { id: 5, title: "길드", text: "길드는 나에게 돈을 빌려주었고, 나는 그 돈으로 대업을 쫓았다.\n그들은 기다려 주지 않는다. 나흘마다 사람을 보낼 것이다.\n세 번 어기면 공방을 빼앗긴다. 조심해라." },
  { id: 6, title: "화산", text: "열병의 재는 화산에서 온다. 그러나 화산의 흙은 죽은 땅을 살리기도 한다.\n독과 약은 한 뿌리에서 나온다는 말을 잊지 마라." },
  { id: 7, title: "대업", text: "변성 촉매, 금가루, 별빛 정수.\n이 셋을 한 솥에 넣고 불을 지켜라.\n나는 거기까지 알아냈고, 거기서 멈췄다.\n붉은 돌이 떠오르는 것을 본다면, 그것은 너의 것이다." },
];

export const STORY = {
  intro: [
    "항구 도시 오르벤. 화산이 재를 뿜은 뒤로 하늘은 늘 잿빛이고,\n'잿빛 열병'이 골목마다 번지고 있다.",
    "연금술사였던 스승님이 자취를 감춘 지 한 달.\n남은 것은 낡은 공방, 길드에 진 빚, 그리고 수기 한 권.",
    "오늘부터 이 공방의 주인은 당신이다.",
  ],
  seized: "길드의 집행관이 공방 문에 붉은 봉인을 붙였다.\n스승님의 가마솥은 경매에 넘어갈 것이다.",
  ending: [
    "가마솥 바닥에서 붉은 돌이 떠올랐다.",
    "돌을 녹여 만든 약은 잿빛 열병을 앓는 이들의 열을 하루 만에 내렸다.",
    "길드는 빚을 탕감하고, 공방의 문패에 당신의 이름을 새겼다.",
    "스승님의 수기 마지막 장, 빈칸에 당신은 이렇게 적는다.\n'대업은 끝나지 않았다. 다음 장은 내가 쓴다.'",
  ],
};
