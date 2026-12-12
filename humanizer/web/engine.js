// 휴머나이저 엔진: 모델과 상관없는 순수 함수 모음.
// 브라우저(app.js)와 Node(학습 파이프라인의 검사기 보정, 테스트) 양쪽에서 같은 코드를 쓴다.

export const SCORER_WINDOW = 384; // 검사 모델이 한 번에 읽는 토큰 수. calibrate_detector.py와 같아야 한다.

// ---------- 언어·문장 ----------

export function detectLang(text) {
  const ko = (text.match(/[가-힣]/g) || []).length;
  const en = (text.match(/[A-Za-z]/g) || []).length;
  return ko >= en * 0.3 && ko > 0 ? 'ko' : 'en';
}

const SENT_END = /(?<=[.!?…。？！])["'”’)\]]*\s+/u;

export function splitSentences(text) {
  const out = [];
  for (const para of text.split(/\n+/)) {
    for (const s of para.split(SENT_END)) {
      const t = s.trim();
      if (t) out.push(t);
    }
  }
  return out;
}

// 긴 글은 작은 모델이 한 번에 다루기 어려우니 문단 단위로 묶어서 자른다.
// 결과를 다시 이어 붙일 때 문단 구분을 지키려고 각 조각 뒤의 구분자(sep)를 같이 돌려준다.
export function chunkText(text, maxChars = 700) {
  const paras = text.replace(/\r/g, '').split(/(\n\s*\n|\n)/);
  const chunks = [];
  let cur = '';
  let curSep = '';
  const flush = (sep) => {
    if (cur.trim()) chunks.push({ text: cur.trim(), sep });
    cur = '';
  };
  for (let i = 0; i < paras.length; i += 2) {
    const p = paras[i];
    const sep = paras[i + 1] ?? '';
    if (!p.trim()) continue;
    if (p.length > maxChars) {
      if (cur) flush(curSep);
      let buf = '';
      for (const s of splitSentences(p)) {
        if (buf && buf.length + s.length + 1 > maxChars) {
          chunks.push({ text: buf, sep: ' ' });
          buf = s;
        } else buf = buf ? buf + ' ' + s : s;
      }
      if (buf) chunks.push({ text: buf, sep: sep || '\n\n' });
      continue;
    }
    if (cur && cur.length + p.length + curSep.length > maxChars) flush(curSep);
    cur = cur ? cur + curSep + p : p;
    curSep = sep || '\n\n';
  }
  flush('');
  if (chunks.length) chunks[chunks.length - 1].sep = '';
  return chunks;
}

export function joinChunks(chunks, texts) {
  return chunks.map((c, i) => (texts[i] ?? c.text) + c.sep).join('').trim();
}

// ---------- 간이 지표 (AI 티) ----------

export const TELLS = {
  ko: ['또한', '더불어', '나아가', '이를 통해', '에 있어서', '다양한', '중요한 역할', '핵심적인', '효과적으로',
    '결론적으로', '요약하자면', '종합하면', '뿐만 아니라', '것이 중요합니다', '것이 중요하다', '기여합니다', '기여한다',
    '도모', '증진', '극대화', '필수적', '시사점', '측면에서', '바탕으로', '지속 가능한', '혁신적인', '새로운 지평',
    '현대 사회', '오늘날', '를 가지고 있', '을 가지고 있', '에 의해', '할 수 있습니다', '라고 할 수 있', '잠재력'],
  en: ['delve', 'tapestry', 'testament', 'crucial', 'pivotal', 'landscape', 'realm', 'foster', 'leverage', 'robust',
    'seamless', 'multifaceted', 'navigate', 'underscore', 'intricate', 'furthermore', 'moreover', 'additionally',
    'in conclusion', 'it is worth noting', "it's worth noting", 'fast-paced', 'vital role', 'myriad', 'embark',
    'unlock', 'elevate', 'showcase', 'ever-evolving', 'comprehensive', 'notably', 'ultimately', "in today's",
    'game-changer', 'harness', 'paramount', 'nuanced', 'meticulous', 'vibrant', 'resonate', 'not only', 'unparalleled',
    'strike a balance', 'plays a key role', 'a wide range of'],
};

const STARTS = {
  ko: ['또한', '그리고', '더불어', '나아가', '따라서', '그러므로', '결론적으로', '이처럼', '이를 통해', '한편', '특히', '즉,', '요약하자면', '종합하면'],
  en: ['additionally', 'furthermore', 'moreover', 'however', 'therefore', 'in addition', 'overall', 'ultimately',
    'in conclusion', 'thus', 'consequently', 'first,', 'second,', 'finally', 'in summary', 'notably'],
};

const count = (hay, needle) => {
  let n = 0, i = 0;
  while ((i = hay.indexOf(needle, i)) !== -1) { n++; i += needle.length; }
  return n;
};

const mean = (a) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : 0);
const sd = (a) => {
  if (a.length < 2) return 0;
  const m = mean(a);
  return Math.sqrt(a.reduce((x, y) => x + (y - m) ** 2, 0) / a.length);
};

export function heuristics(text, lang = detectLang(text), sentences = splitSentences(text)) {
  const lower = text.toLowerCase();
  const chars = Math.max(text.replace(/\s/g, '').length, 1);
  const lens = sentences.map((s) => (lang === 'ko' ? s.replace(/\s/g, '').length : s.split(/\s+/).length));
  const m = mean(lens);
  const tellHits = TELLS[lang].reduce((n, t) => n + count(lower, t), 0);
  const starts = sentences.filter((s) => STARTS[lang].some((w) => s.toLowerCase().startsWith(w))).length;
  let endTop = 0;
  if (lang === 'ko' && sentences.length) {
    const ends = {};
    for (const s of sentences) {
      const e = s.replace(/[^가-힣]+$/u, '').slice(-2);
      if (e) ends[e] = (ends[e] || 0) + 1;
    }
    endTop = Math.max(0, ...Object.values(ends)) / sentences.length;
  }
  return {
    n: sentences.length,
    sentLenCV: m ? sd(lens) / m : 0,
    tellDensity: sentences.length ? tellHits / sentences.length : 0, // 문장당 상투어 수 (한·영 눈금을 맞추려고 문장 기준)
    startRatio: sentences.length ? starts / sentences.length : 0,
    endTop,
    dash: lang === 'en' ? (count(text, '—') + count(text, ' – ')) * 1000 / chars : 0,
  };
}

// ---------- 검사기 (로지스틱 회귀) ----------
// nll: 검사 모델이 계산한 {meanNLL, tokSD, sentSD} (없으면 간이 지표만 쓴다)

export const FEATURES_FULL = ['meanNLL', 'tokSD', 'sentSD', 'sentLenCV', 'tellDensity', 'startRatio', 'endTop', 'dash'];
export const FEATURES_HEUR = ['sentLenCV', 'tellDensity', 'startRatio', 'endTop', 'dash'];

// 보정 전 기본값. train/05_calibrate_detector.py가 detector.json을 만들면 그 값으로 바뀐다.
export const DEFAULT_DETECTOR = {
  calibrated: false,
  full: { bias: 4.0, weights: { meanNLL: -1.3, tokSD: -0.3, sentSD: -2.0, sentLenCV: -2.5, tellDensity: 1.2, startRatio: 2.0, endTop: 2.0, dash: 0.5 } },
  heur: { bias: -1.5, weights: { sentLenCV: -3.0, tellDensity: 1.5, startRatio: 2.5, endTop: 2.5, dash: 0.5 } },
  sentence: { pivotNLL: 2.6, slope: 2.2 },
};

const sigmoid = (z) => 1 / (1 + Math.exp(-z));

export function aiProbability(feat, det = DEFAULT_DETECTOR) {
  const m = feat.meanNLL != null ? det.full : det.heur;
  let z = m.bias;
  for (const [k, w] of Object.entries(m.weights)) z += w * (feat[k] ?? 0);
  return sigmoid(z);
}

// 문장 하나의 AI 티 (0~1). 결과 화면에서 문장별로 색칠할 때 쓴다.
export function sentenceScore(sentence, lang, nll, det = DEFAULT_DETECTOR) {
  const h = heuristics(sentence, lang, [sentence]);
  let z = -1 + h.tellDensity * 0.8 + h.startRatio * 1.5;
  if (nll != null) z += det.sentence.slope * (det.sentence.pivotNLL - nll);
  return sigmoid(z);
}

// 문장별 토큰 NLL에서 문서 단위 특징을 뽑는다. app.js와 05_calibrate_detector.py가 같은 공식을 쓴다.
export function nllSummary(perSentence) {
  const all = perSentence.flat();
  const sentMeans = perSentence.filter((a) => a.length).map(mean);
  return { meanNLL: mean(all), tokSD: sd(all), sentSD: sd(sentMeans), sentMeans: perSentence.map((a) => (a.length ? mean(a) : null)) };
}

// ---------- 검사기별 전략 ----------
// 같은 모델을 쓰되, 검사기 성향에 맞춰 후보 수·온도·최소 변경 강도·통과 기준을 바꾼다.

export const DETECTORS = {
  turnitin: { label: 'Turnitin', minStrength: 'medium', candidates: 3, temps: [0.75, 0.9, 1.0], pass: 0.3, note: '단어 바꾸기(패러프레이저) 탐지가 있어서 문장 구조부터 새로 짜요.' },
  gptzero: { label: 'GPTZero', minStrength: 'medium', candidates: 3, temps: [0.85, 1.0, 1.1], pass: 0.3, note: '문장 길이와 리듬의 들쭉날쭉함을 크게 봐서 온도를 높여요.' },
  copykiller: { label: 'GPT킬러(카피킬러)', minStrength: 'medium', candidates: 3, temps: [0.8, 0.95, 1.05], pass: 0.3, note: '한국어 문장 단위로 보니 종결어미와 번역투를 집중적으로 걸러요.' },
  zerogpt: { label: 'ZeroGPT', minStrength: 'light', candidates: 2, temps: [0.8, 1.0], pass: 0.35, note: '백과사전식 일반론에 민감해서 개인적인 목소리를 살려요.' },
  copyleaks: { label: 'Copyleaks', minStrength: 'medium', candidates: 3, temps: [0.8, 0.95, 1.05], pass: 0.3, note: '상투 표현과 패러프레이저 흔적을 같이 봐요.' },
  originality: { label: 'Originality.ai', minStrength: 'strong', candidates: 4, temps: [0.8, 0.9, 1.0, 1.1], pass: 0.25, note: '가장 까다로운 편이라 후보를 많이 만들고 기준을 높여요.' },
  winston: { label: 'Winston AI', minStrength: 'medium', candidates: 3, temps: [0.8, 0.95, 1.05], pass: 0.3, note: '매끈하고 균일한 문장을 잡아내서 리듬을 흐트러뜨려요.' },
  unknown: { label: '잘 모르겠어요', minStrength: 'medium', candidates: 3, temps: [0.8, 0.95, 1.05], pass: 0.3, note: '모든 전략을 고르게 적용해요.' },
};

const STRENGTH_ORDER = ['light', 'medium', 'strong'];

export function strategyFor(detKeys, strength, rigor) {
  const ds = (detKeys.length ? detKeys : ['unknown']).map((k) => DETECTORS[k] || DETECTORS.unknown);
  const minS = Math.max(...ds.map((d) => STRENGTH_ORDER.indexOf(d.minStrength)));
  const best = ds.reduce((a, d) => (d.candidates > a.candidates ? d : a), ds[0]);
  const fast = rigor === 'fast';
  return {
    strength: STRENGTH_ORDER[Math.max(minS, STRENGTH_ORDER.indexOf(strength))],
    candidates: fast ? 1 : best.candidates,
    temps: fast ? [best.temps[1] ?? best.temps[0]] : best.temps,
    pass: Math.min(...ds.map((d) => d.pass)),
    rounds: fast ? 0 : 2, // 정밀 모드: 기준을 못 넘은 조각을 최대 2번 더 고친다
  };
}

// ---------- 후보 검증 ----------

export function numbersOf(text) {
  return (text.match(/\d[\d,.]*/g) || []).map((n) => n.replace(/[,.]$/, ''));
}

// 뜻이 망가진 후보를 걸러낸다. 0이면 문제 없음, 클수록 나쁨.
export function candidatePenalty(src, cand, keepTerms = [], length = 'same') {
  if (!cand.trim()) return 10;
  let p = 0;
  const cn = numbersOf(cand);
  for (const n of numbersOf(src)) if (!cn.includes(n)) p += 1;
  for (const k of keepTerms) if (k && src.includes(k) && !cand.includes(k)) p += 1;
  const ratio = cand.length / Math.max(src.length, 1);
  const [lo, hi] = { same: [0.75, 1.3], short: [0.6, 1.1], long: [0.95, 1.6] }[length] || [0.75, 1.3];
  if (ratio < lo) p += (lo - ratio) * 6;
  if (ratio > hi) p += (ratio - hi) * 6;
  if (detectLang(cand) !== detectLang(src)) p += 5;
  return p;
}

export function cleanOutput(text) {
  let t = text.replace(/<think>[\s\S]*?<\/think>/g, '').replace(/^\s*<think>[\s\S]*$/g, '');
  t = t.replace(/^```[a-z]*\n?|\n?```$/g, '');
  t = t.replace(/^(here('|’)s|here is|sure[,!]|다음은|아래는)[^\n]*\n+/i, '');
  t = t.replace(/^\[?(수정본|결과|rewritten text)\]?\s*:?\s*\n/i, '');
  return t.trim();
}

// ---------- 프롬프트 (train/common.py의 build_messages와 똑같아야 한다) ----------

export function buildMessages(P, s, text) {
  const keep = (s.keep || []).filter(Boolean).join(', ') || '없음';
  const tone = s.tone === 'custom' ? (s.customTone || P.maps.tone.keep) : P.maps.tone[s.tone];
  let user = P.user;
  const fields = {
    lang: P.maps.lang[s.lang],
    tone,
    persona: P.maps.persona[s.persona],
    purpose: P.maps.purpose[s.purpose],
    strength: P.maps.strength[s.strength],
    length: P.maps.length[s.length],
    keep,
  };
  for (const [k, v] of Object.entries(fields)) user = user.split('{' + k + '}').join(v);
  user = user.split('{text}').join(text);
  return [
    { role: 'system', content: P.system },
    { role: 'user', content: user },
  ];
}

// ---------- Node CLI: 학습 파이프라인이 문장 분리·간이 지표를 이 파일 그대로 쓰게 한다 ----------
// node engine.js features < in.jsonl   (각 줄 {"text": ...})
// node engine.js messages prompt.json < in.jsonl   (각 줄 {"settings": {...}, "text": ...})

if (typeof process !== 'undefined' && process.argv?.[1] && import.meta.url === new URL('file://' + process.argv[1]).href) {
  const fs = await import('node:fs');
  const mode = process.argv[2];
  const lines = fs.readFileSync(0, 'utf8').split('\n').filter(Boolean);
  const P = mode === 'messages' ? JSON.parse(fs.readFileSync(process.argv[3], 'utf8')) : null;
  for (const line of lines) {
    const row = JSON.parse(line);
    if (mode === 'features') {
      const lang = row.lang || detectLang(row.text);
      const sentences = splitSentences(row.text);
      process.stdout.write(JSON.stringify({ lang, sentences, heur: heuristics(row.text, lang, sentences) }) + '\n');
    } else if (mode === 'messages') {
      process.stdout.write(JSON.stringify(buildMessages(P, row.settings, row.text)) + '\n');
    }
  }
}
