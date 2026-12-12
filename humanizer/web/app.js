import { pipeline, TextStreamer, InterruptableStoppingCriteria, Tensor } from 'https://cdn.jsdelivr.net/npm/@huggingface/transformers@4.3.2';
import {
  detectLang, splitSentences, chunkText, joinChunks, heuristics, aiProbability, sentenceScore, nllSummary,
  strategyFor, candidatePenalty, cleanOutput, buildMessages, DETECTORS, DEFAULT_DETECTOR, SCORER_WINDOW,
} from './engine.js';

// 파인튜닝한 모델을 올리면 여기 기본값을 그 저장소로 바꾸거나, 화면에서 입력하면 된다.
const DEFAULT_GEN = 'onnx-community/Qwen3-1.7B-ONNX';
const DEFAULT_SCORER = 'onnx-community/Qwen3-0.6B-ONNX';

const $ = (id) => document.getElementById(id);
const store = {
  get(k, d) { try { const v = localStorage.getItem('hz.' + k); return v == null ? d : JSON.parse(v); } catch { return d; } },
  set(k, v) { try { localStorage.setItem('hz.' + k, JSON.stringify(v)); } catch {} },
};

const Q = [
  { id: 'tone', q: '어떤 어투를 원하세요?', opts: [['keep', '원문 어투 유지'], ['casual', '편한 구어체'], ['blog', '블로그·에세이'], ['academic', '학술·리포트'], ['business', '비즈니스'], ['cover', '자기소개서'], ['news', '기사체'], ['custom', '직접 입력']], def: 'keep' },
  { id: 'det', q: '어떤 사이트에서 검사하나요?', hint: '여러 개 골라도 돼요', multi: true, opts: Object.entries(DETECTORS).map(([k, d]) => [k, d.label]), def: ['unknown'] },
  { id: 'purpose', q: '글은 어디에 쓰이나요?', opts: [['report', '과제·리포트'], ['paper', '논문·학술'], ['resume', '자소서·지원서'], ['blog', '블로그·SNS'], ['work', '업무 문서·메일'], ['story', '이야기·수필'], ['etc', '기타']], def: 'report' },
  { id: 'persona', q: '누가 쓴 글처럼 보이면 좋을까요?', opts: [['student', '대학생'], ['worker', '직장인'], ['expert', '해당 분야 실무자'], ['native', '평범한 원어민'], ['nonnative', '비원어민 (살짝 서툰 느낌)']], def: 'student' },
  { id: 'strength', q: '얼마나 많이 바꿀까요?', opts: [['light', '가볍게'], ['medium', '적당히'], ['strong', '완전히 새로']], def: 'medium' },
  { id: 'length', q: '길이는요?', opts: [['same', '비슷하게'], ['short', '조금 짧게'], ['long', '조금 길게']], def: 'same' },
  { id: 'rigor', q: '검수는 어떻게 할까요?', opts: [['deep', '꼼꼼하게 (후보 여러 개 + 재검수)'], ['fast', '빠르게 (한 번만)']], def: 'deep' },
];

const EXAMPLES = {
  ko: '현대 사회에서 인공지능 기술은 다양한 분야에서 중요한 역할을 하고 있습니다. 특히 교육 분야에서는 개인 맞춤형 학습을 가능하게 함으로써 학습 효율성을 극대화하는 데 기여하고 있습니다. 또한 교사의 업무 부담을 경감시키고, 학생들의 참여도를 증진시키는 효과도 기대할 수 있습니다.\n\n그러나 이러한 기술의 도입에는 개인정보 보호와 디지털 격차 등의 문제도 수반됩니다. 따라서 인공지능을 교육에 효과적으로 활용하기 위해서는 기술적 측면뿐만 아니라 윤리적, 사회적 측면을 종합적으로 고려하는 것이 중요합니다. 결론적으로, 인공지능은 교육의 미래를 혁신할 수 있는 잠재력을 가지고 있으며, 이를 올바르게 활용하기 위한 지속적인 노력이 필요합니다.',
  en: "In today's fast-paced world, remote work has become a pivotal part of the modern workplace. It offers employees unparalleled flexibility, allowing them to strike a balance between their professional and personal lives. Furthermore, companies can leverage remote work to tap into a diverse talent pool and reduce overhead costs.\n\nHowever, it is worth noting that remote work also presents unique challenges, such as communication barriers and feelings of isolation. To navigate these challenges, organizations must foster a culture of trust and invest in robust digital tools. Ultimately, remote work is not just a trend — it is a testament to the evolving landscape of work.",
};

let P = null; // prompt.json
let DET = DEFAULT_DETECTOR;
let gen = null, scorer = null, loading = null;
let answers = Object.assign(Object.fromEntries(Q.map((q) => [q.id, q.def])), store.get('answers', {}));
let stopper = null, cancelled = false, lastRun = null;

// ---------- 공통 UI ----------

function showErr(msg) { const e = $('err'); e.textContent = msg; e.hidden = !msg; }

function goStep(n) {
  for (const i of [1, 2, 3]) $('s' + i).hidden = i !== n;
  for (const li of $('steps').children) {
    const s = +li.dataset.s;
    li.className = s === n ? 'on' : s < n ? 'done' : '';
  }
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

const pct = (p) => (p == null ? '–' : Math.round(p * 100) + '%');

// ---------- 1단계 ----------

const src = $('src');
src.value = store.get('draft', '');
function onSrc() {
  const t = src.value;
  $('count').textContent = t.length.toLocaleString() + '자';
  $('lang').textContent = t.trim() ? (detectLang(t) === 'ko' ? '한국어' : '영어') : '언어 감지 전';
  $('next1').disabled = t.trim().length < 20;
  store.set('draft', t);
}
src.addEventListener('input', onSrc);
$('exKo').onclick = () => { src.value = EXAMPLES.ko; onSrc(); };
$('exEn').onclick = () => { src.value = EXAMPLES.en; onSrc(); };
$('next1').onclick = () => { renderQs(); goStep(2); };

$('genId').value = store.get('genId', DEFAULT_GEN);
$('scorerId').value = store.get('scorerId', DEFAULT_SCORER);
$('useScorer').checked = store.get('useScorer', true);
const urlModel = new URLSearchParams(location.search).get('model');
if (urlModel) $('genId').value = urlModel;
for (const id of ['genId', 'scorerId']) $(id).addEventListener('change', () => { store.set(id, $(id).value.trim()); gen = id === 'genId' ? null : gen; scorer = id === 'scorerId' ? null : scorer; });
$('useScorer').addEventListener('change', () => store.set('useScorer', $('useScorer').checked));
$('loadBtn').onclick = () => ensureModels().catch(onError);

// ---------- 모델 ----------

const device = navigator.gpu ? 'webgpu' : 'wasm';
if (device === 'wasm') {
  $('modelInfo').innerHTML = '';
  $('modelInfo').append('이 브라우저에는 WebGPU가 없어서 CPU로 돌아가요. 많이 느리니 최신 크롬이나 엣지를 권해요.');
  $('modelInfo').className = 'warn';
}

async function loadPipe(id, label, share) {
  const dtypes = device === 'webgpu' ? ['q4f16', 'q4', 'fp16'] : ['q4', 'q8'];
  let last;
  for (const dtype of dtypes) {
    try {
      return await pipeline('text-generation', id, {
        device, dtype,
        progress_callback: (p) => {
          if (p.status !== 'progress_total' || !p.total) return;
          const [a, b] = share;
          $('mbar').style.width = (a + (b - a) * p.loaded / p.total).toFixed(1) + '%';
          $('mstat').textContent = `${label} 받는 중 ${(p.loaded / 1048576).toFixed(0)} / ${(p.total / 1048576).toFixed(0)} MB`;
        },
      });
    } catch (e) { last = e; }
  }
  throw new Error(`${label}(${id})을 불러오지 못했어요: ${last?.message || last}`);
}

function ensureModels() {
  if (loading) return loading;
  const useScorer = $('useScorer').checked;
  if (gen && (scorer || !useScorer)) return Promise.resolve();
  $('loadBtn').disabled = true;
  loading = (async () => {
    const gid = $('genId').value.trim() || DEFAULT_GEN;
    if (!gen) gen = await loadPipe(gid, '재작성 모델', useScorer ? [0, 75] : [0, 100]);
    if (useScorer && !scorer) scorer = await loadPipe($('scorerId').value.trim() || DEFAULT_SCORER, '검사 모델', [75, 100]);
    if (!useScorer) scorer = null;
    $('mbar').style.width = '100%';
    $('mstat').textContent = `준비 완료 (${device === 'webgpu' ? 'GPU' : 'CPU'})`;
    $('loadBtn').textContent = '모델 준비됨';
  })().finally(() => { loading = null; $('loadBtn').disabled = !!gen; });
  return loading;
}

async function generate(messages, { temperature, onText }) {
  const inLen = gen.tokenizer.encode(messages.at(-1).content).length;
  let text = '';
  stopper = new InterruptableStoppingCriteria();
  const streamer = new TextStreamer(gen.tokenizer, {
    skip_prompt: true, skip_special_tokens: true,
    callback_function: (t) => { text += t; onText?.(cleanOutput(text)); },
  });
  const out = await gen(messages, {
    max_new_tokens: Math.min(1400, Math.ceil(inLen * 1.5) + 64),
    do_sample: true, temperature, top_p: 0.92, top_k: 50, repetition_penalty: 1.05,
    streamer, stopping_criteria: stopper,
    tokenizer_encode_kwargs: { enable_thinking: false },
  });
  const g = out[0].generated_text;
  return cleanOutput(typeof g === 'string' ? g : g.at(-1).content);
}

// float16 로짓을 Uint16Array로 받는 브라우저를 위한 변환표
const HALF = (() => {
  const t = new Float32Array(65536);
  for (let h = 0; h < 65536; h++) {
    const s = h >> 15, e = (h >> 10) & 31, f = h & 1023;
    const v = e === 0 ? f * 2 ** -24 : e === 31 ? (f ? NaN : Infinity) : (1 + f / 1024) * 2 ** (e - 15);
    t[h] = s ? -v : v;
  }
  return t;
})();

// 문장마다 토큰을 따로 잘라 이어 붙인 뒤, 검사 모델로 토큰별 NLL(놀라움 정도)을 구한다.
// 05_calibrate_detector.py가 똑같이 계산하니 바꾸면 거기도 바꿔야 한다.
async function sentenceNLL(sentences) {
  const tok = scorer.tokenizer;
  const ids = [], owner = [];
  sentences.forEach((s, i) => {
    for (const x of tok.encode((i ? ' ' : '') + s, { add_special_tokens: false })) { ids.push(x); owner.push(i); }
  });
  const per = sentences.map(() => []);
  for (let w = 0; w < ids.length; w += SCORER_WINDOW) {
    const win = ids.slice(w, w + SCORER_WINDOW);
    if (win.length < 2) break;
    const input_ids = new Tensor('int64', BigInt64Array.from(win.map(BigInt)), [1, win.length]);
    const attention_mask = new Tensor('int64', new BigInt64Array(win.length).fill(1n), [1, win.length]);
    const { logits } = await scorer.model({ input_ids, attention_mask });
    const V = logits.dims[2], d = logits.data, half = d instanceof Uint16Array;
    const at = half ? (i) => HALF[d[i]] : (i) => d[i];
    for (let t = 1; t < win.length; t++) {
      const off = (t - 1) * V;
      let mx = -Infinity;
      for (let v = 0; v < V; v++) { const x = at(off + v); if (x > mx) mx = x; }
      let sum = 0;
      for (let v = 0; v < V; v++) sum += Math.exp(at(off + v) - mx);
      per[owner[w + t]].push(mx + Math.log(sum) - at(off + win[t]));
    }
    logits.dispose?.();
  }
  return per;
}

async function analyze(text) {
  const lang = detectLang(text);
  const sentences = splitSentences(text);
  const feat = heuristics(text, lang, sentences);
  let sentMeans = null;
  if (scorer && sentences.length) {
    const s = nllSummary(await sentenceNLL(sentences));
    Object.assign(feat, { meanNLL: s.meanNLL, tokSD: s.tokSD, sentSD: s.sentSD });
    sentMeans = s.sentMeans;
  }
  return {
    p: aiProbability(feat, DET), feat, lang, sentences,
    sentScores: sentences.map((s, i) => sentenceScore(s, lang, sentMeans?.[i] ?? null, DET)),
  };
}

// ---------- 2단계: 질문 ----------

function renderQs() {
  const lang = detectLang(src.value);
  $('s2sub').textContent = `${lang === 'ko' ? '한국어' : '영어'} 글, ${src.value.length.toLocaleString()}자예요. 고른 답에 맞춰 어투와 재작성 전략이 바뀌어요.`;
  $('qs').innerHTML = Q.map((q) => `<div class="q"><h3>${q.q}${q.hint ? `<small>${q.hint}</small>` : ''}</h3><div class="chips" data-q="${q.id}">${
    q.opts.map(([v, l]) => `<button type="button" class="chip" data-v="${v}" aria-pressed="false">${l}</button>`).join('')}</div></div>`).join('');
  $('customTone').value = store.get('customTone', '');
  syncQs();
}

function syncQs() {
  for (const box of $('qs').querySelectorAll('.chips')) {
    const a = answers[box.dataset.q];
    for (const b of box.children) b.setAttribute('aria-pressed', String(Array.isArray(a) ? a.includes(b.dataset.v) : a === b.dataset.v));
  }
  $('customWrap').hidden = answers.tone !== 'custom';
  const st = strategyFor(answers.det, answers.strength, answers.rigor);
  const strengthLabel = { light: '가볍게', medium: '적당히', strong: '완전히 새로' }[st.strength];
  $('plan').innerHTML = '';
  const lines = [
    `문단을 나눠 조각마다 후보를 ${st.candidates}개씩 만들어요.`,
    `자체 검사기로 후보를 채점해서 AI 확률이 가장 낮고 뜻이 그대로인 걸 골라요.`,
    st.rounds ? `AI 확률이 ${Math.round(st.pass * 100)}%를 넘는 조각은 최대 ${st.rounds}번 더 고쳐요.` : '빠르게 모드라 재검수는 건너뛰어요.',
    `변경 강도는 ${strengthLabel}${st.strength !== answers.strength ? ' (고른 검사기 기준에 맞춰 올렸어요)' : ''}.`,
  ];
  for (const l of lines) { const p = document.createElement('p'); p.textContent = l; p.style.margin = '0 0 8px'; $('plan').append(p); }
  $('stratNote').innerHTML = '';
  for (const k of answers.det) {
    const d = DETECTORS[k];
    const p = document.createElement('p'); p.style.margin = '0 0 6px';
    const b = document.createElement('b'); b.textContent = d.label + ': ';
    p.append(b, d.note); $('stratNote').append(p);
  }
}

$('qs').addEventListener('click', (e) => {
  const b = e.target.closest('.chip');
  if (!b) return;
  const q = Q.find((x) => x.id === b.parentElement.dataset.q);
  const v = b.dataset.v;
  if (q.multi) {
    let a = answers[q.id].filter((x) => x !== 'unknown');
    a = a.includes(v) ? a.filter((x) => x !== v) : [...a, v];
    if (v === 'unknown' || !a.length) a = ['unknown'];
    answers[q.id] = a;
  } else answers[q.id] = v;
  store.set('answers', answers);
  syncQs();
});
$('customTone').addEventListener('input', () => store.set('customTone', $('customTone').value));
$('back2').onclick = () => goStep(1);
$('go').onclick = () => run(src.value).catch(onError);

// ---------- 3단계: 실행 ----------

function progress(items) {
  $('prog').innerHTML = '';
  for (const [label, state] of items) {
    const li = document.createElement('li');
    li.textContent = label; li.className = state || '';
    $('prog').append(li);
  }
}

function settings(text) {
  return {
    lang: detectLang(text), tone: answers.tone, customTone: $('customTone').value.trim(),
    persona: answers.persona, purpose: answers.purpose, strength: answers.strength, length: answers.length,
    keep: $('keep').value.split(',').map((s) => s.trim()).filter(Boolean),
  };
}

async function bestOf(chunk, s, temps, onText) {
  let best = null;
  for (const temperature of temps) {
    if (cancelled) break;
    const out = await generate(buildMessages(P, s, chunk), { temperature, onText });
    if (cancelled && !out) break;
    const a = await analyze(out);
    const score = a.p + candidatePenalty(chunk, out, s.keep, s.length) * 0.15;
    if (!best || score < best.score) best = { text: out, p: a.p, score };
  }
  return best;
}

async function run(text) {
  showErr('');
  cancelled = false;
  goStep(3);
  $('s3title').textContent = '다듬는 중이에요';
  $('actions').hidden = true; $('legend').hidden = true; $('stop').hidden = false;
  $('out').textContent = ''; $('out').contentEditable = 'false';
  $('pBefore').textContent = '–'; $('pAfter').textContent = '–'; $('metrics').innerHTML = '';

  const steps = [['모델 준비', 'run'], ['원문 검사', ''], ['다시 쓰기', ''], ['재검수', ''], ['최종 검사', '']];
  const mark = (i, state, label) => { steps[i][1] = state; if (label) steps[i][0] = label; progress(steps); };
  progress(steps);

  if (!P) throw new Error('prompt.json을 읽지 못했어요. 이 페이지를 웹 서버로 열었는지 확인해 주세요.');
  await ensureModels();
  mark(0, 'ok'); mark(1, 'run');

  const s = settings(text);
  const st = strategyFor(answers.det, answers.strength, answers.rigor);
  s.strength = st.strength;
  const before = await analyze(text);
  $('pBefore').textContent = pct(before.p);
  mark(1, 'ok');

  const chunks = chunkText(text, 700);
  const done = [];
  const live = (i) => (t) => {
    $('out').textContent = joinChunks(chunks.slice(0, i), done) + (i ? '\n\n' : '') + t;
  };
  for (let i = 0; i < chunks.length && !cancelled; i++) {
    mark(2, 'run', `다시 쓰기 (${i + 1}/${chunks.length}조각, 후보 ${st.candidates}개)`);
    const b = await bestOf(chunks[i].text, s, st.temps, live(i));
    done[i] = b?.text || chunks[i].text;
    chunks[i].p = b?.p ?? 1;
  }
  mark(2, 'ok', '다시 쓰기');

  if (st.rounds && !cancelled) {
    mark(3, 'run');
    const strong = { ...s, strength: s.strength === 'light' ? 'medium' : 'strong' };
    for (let r = 0; r < st.rounds && !cancelled; r++) {
      const bad = chunks.map((c, i) => i).filter((i) => chunks[i].p > st.pass);
      if (!bad.length) break;
      for (const i of bad) {
        if (cancelled) break;
        mark(3, 'run', `재검수 ${r + 1}회차: ${bad.length}조각 다시 고치는 중`);
        const b = await bestOf(chunks[i].text, strong, st.temps.slice(-2).map((t) => t + 0.1 * (r + 1)), live(i));
        if (b && b.p < chunks[i].p && candidatePenalty(chunks[i].text, b.text, s.keep, s.length) < 1) { done[i] = b.text; chunks[i].p = b.p; }
      }
    }
    mark(3, 'ok', '재검수');
  } else mark(3, 'ok', st.rounds ? '재검수 (멈춤)' : '재검수 (빠르게 모드라 건너뜀)');

  for (let i = 0; i < chunks.length; i++) done[i] ??= chunks[i].text;
  const final = joinChunks(chunks, done);
  mark(4, 'run');
  const after = await analyze(final);
  mark(4, 'ok');
  lastRun = { text, before, after };
  showResult(final, after);
  $('s3title').textContent = cancelled ? '멈췄어요. 여기까지 결과예요' : '다 됐어요';
}

function showResult(text, after) {
  $('stop').hidden = true;
  $('pAfter').textContent = pct(after.p);
  const out = $('out');
  out.textContent = '';
  // 원문 줄바꿈을 살리면서 문장마다 색을 입힌다
  let rest = text;
  after.sentences.forEach((s, i) => {
    const at = rest.indexOf(s);
    if (at > 0) out.append(rest.slice(0, at));
    const span = document.createElement('span');
    span.className = 's';
    span.textContent = s;
    const sc = after.sentScores[i];
    if (sc > 0.66) span.style.background = 'rgba(255,92,138,.45)';
    else if (sc > 0.45) span.style.background = 'rgba(255,211,110,.3)';
    out.append(span);
    rest = at >= 0 ? rest.slice(at + s.length) : rest;
  });
  if (rest) out.append(rest);
  out.contentEditable = 'true';
  $('legend').hidden = false; $('actions').hidden = false;
  renderMetrics(lastRun.before, after);
}

function renderMetrics(b, a) {
  const rows = [
    ['AI 확률', pct(b.p), pct(a.p)],
    ['문장 길이 변화폭', b.feat.sentLenCV.toFixed(2), a.feat.sentLenCV.toFixed(2)],
    ['AI 상투어 (문장당)', b.feat.tellDensity.toFixed(2), a.feat.tellDensity.toFixed(2)],
    ['접속사로 시작한 문장', pct(b.feat.startRatio), pct(a.feat.startRatio)],
  ];
  if (b.lang === 'ko') rows.push(['가장 흔한 종결어미 비율', pct(b.feat.endTop), pct(a.feat.endTop)]);
  if (b.feat.meanNLL != null) {
    rows.push(['단어 예측 난이도', b.feat.meanNLL.toFixed(2), a.feat.meanNLL.toFixed(2)]);
    rows.push(['문장별 난이도 들쭉날쭉함', b.feat.sentSD.toFixed(2), a.feat.sentSD.toFixed(2)]);
  }
  $('metrics').innerHTML = '';
  for (const r of rows) {
    const tr = document.createElement('tr');
    for (const c of r) { const td = document.createElement('td'); td.textContent = c; tr.append(td); }
    $('metrics').append(tr);
  }
  $('scoreNote').textContent = (DET.calibrated ? '검사기는 학습 데이터로 보정된 값이에요. ' : '검사기는 아직 보정 전 기본값이에요 (train/05 단계로 보정할 수 있어요). ')
    + (scorer ? '' : '검사 모델을 끄면 간이 지표만으로 계산해서 덜 정확해요. ')
    + '사람 글은 보통 변화폭과 난이도가 높고, 상투어와 접속사 시작이 적어요.';
}

$('stop').onclick = () => { cancelled = true; stopper?.interrupt(); $('stop').hidden = true; };
$('copy').onclick = async () => {
  const t = $('out').innerText.trim();
  try { await navigator.clipboard.writeText(t); $('copy').textContent = '복사했어요'; }
  catch { const r = document.createRange(); r.selectNodeContents($('out')); getSelection().removeAllRanges(); getSelection().addRange(r); $('copy').textContent = 'Ctrl+C로 복사하세요'; }
  setTimeout(() => ($('copy').textContent = '복사하기'), 2000);
};
$('rescore').onclick = async () => {
  try { $('rescore').disabled = true; const t = $('out').innerText.trim(); const a = await analyze(t); showResult(t, a); }
  catch (e) { onError(e); } finally { $('rescore').disabled = false; }
};
$('again').onclick = () => run($('out').innerText.trim()).catch(onError);
$('restart').onclick = () => { src.value = ''; onSrc(); goStep(1); };

function onError(e) {
  console.error(e);
  $('stop').hidden = true;
  showErr(e?.message || String(e));
  if (!$('s3').hidden && lastRun == null) $('s3title').textContent = '문제가 생겼어요';
}

// ---------- 시작 ----------

onSrc();
$('detInfo').textContent = '검사기: 보정 전 기본값';
fetch('prompt.json').then((r) => r.json()).then((j) => { P = j; }).catch(() => showErr('prompt.json을 읽지 못했어요. 파일을 더블클릭해서 연 경우엔 README의 방법대로 로컬 서버로 열어 주세요.'));
fetch('detector.json').then((r) => (r.ok ? r.json() : null)).then((j) => {
  if (j?.full && j?.heur) { DET = { ...DEFAULT_DETECTOR, ...j }; $('detInfo').textContent = '검사기: 학습 데이터로 보정됨'; }
}).catch(() => {});
