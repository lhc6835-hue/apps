import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as E from '../web/engine.js';

const P = JSON.parse(fs.readFileSync(new URL('../web/prompt.json', import.meta.url)));
const AI_KO = '현대 사회에서 인공지능 기술은 다양한 분야에서 중요한 역할을 하고 있습니다. 또한 교사의 업무 부담을 경감시키고 있습니다. 따라서 윤리적 측면을 종합적으로 고려하는 것이 중요합니다. 결론적으로, 지속적인 노력이 필요합니다.';
const HU_KO = '솔직히 AI가 교실에 들어온다고 했을 때 반신반의했다. 근데 써 보니 숙제 채점이 확 줄더라. 문제는 개인정보다. 학생들 답안이 어디로 가는지 아무도 제대로 설명을 못 했으니까. 그래서 우리 학교는 일단 반만 쓰기로 했다.';
const AI_EN = "In today's fast-paced world, remote work has become pivotal. Furthermore, companies can leverage it to reduce costs. Moreover, it fosters flexibility. Ultimately, it is a testament to the evolving landscape.";
const HU_EN = "I didn't think I'd like working from home. Turns out the commute was the worst part of my day, and I hadn't noticed. Still, some weeks I go three days without talking to anyone. That part's rough.";

test('언어 감지', () => {
  assert.equal(E.detectLang(AI_KO), 'ko');
  assert.equal(E.detectLang(AI_EN), 'en');
  assert.equal(E.detectLang('GPT 모델을 써서 리포트를 썼다.'), 'ko');
});

test('문장 분리', () => {
  assert.equal(E.splitSentences(AI_KO).length, 4);
  assert.equal(E.splitSentences('He said "Hi." Then left!\nNew line here').length, 3);
});

test('조각 나누기는 내용과 문단을 잃지 않는다', () => {
  const text = [AI_KO, HU_KO, AI_KO + ' ' + HU_KO + ' ' + AI_KO].join('\n\n');
  const ch = E.chunkText(text, 200);
  assert.ok(ch.length >= 3);
  assert.ok(ch.every((c) => c.text.length <= 260));
  const back = E.joinChunks(ch, ch.map((c) => c.text));
  assert.equal(back.replace(/\s+/g, ''), text.replace(/\s+/g, ''));
  assert.ok(back.includes('\n\n'));
});

test('간이 검사기는 AI 말투에 더 높은 확률을 준다', () => {
  for (const [ai, hu, lang] of [[AI_KO, HU_KO, 'ko'], [AI_EN, HU_EN, 'en']]) {
    const pa = E.aiProbability(E.heuristics(ai, lang));
    const ph = E.aiProbability(E.heuristics(hu, lang));
    assert.ok(pa > 0.8, `${lang} AI ${pa}`);
    assert.ok(ph < 0.4, `${lang} human ${ph}`);
  }
});

test('NLL이 있으면 전체 검사기를 쓴다', () => {
  const h = E.heuristics(AI_KO, 'ko');
  const s = E.nllSummary([[2.0, 2.1, 1.9], [2.2, 2.0], [1.8, 2.1], [2.0]]);
  const p = E.aiProbability({ ...h, ...s });
  const hs = E.nllSummary([[3.5, 1.0, 5.2], [2.0, 4.4], [6.1, 0.4], [3.0]]);
  const ph = E.aiProbability({ ...E.heuristics(HU_KO, 'ko'), ...hs });
  assert.ok(p > ph);
});

test('검사기별 전략', () => {
  const s = E.strategyFor(['originality', 'zerogpt'], 'light', 'deep');
  assert.equal(s.strength, 'strong');
  assert.equal(s.candidates, 4);
  assert.equal(s.pass, 0.25);
  const f = E.strategyFor([], 'medium', 'fast');
  assert.equal(f.candidates, 1);
  assert.equal(f.rounds, 0);
});

test('후보 검증: 숫자·고정 표현·길이·언어', () => {
  const src = '2023년 매출은 3.2% 늘었고 김철수 교수가 발표했다.';
  assert.equal(E.candidatePenalty(src, '김철수 교수 발표에 따르면 2023년 매출이 3.2% 늘었다.', ['김철수 교수']), 0);
  assert.ok(E.candidatePenalty(src, '김철수 교수 발표로는 작년 매출이 조금 늘었다고 한다.', ['김철수 교수']) >= 2);
  assert.ok(E.candidatePenalty(src, 'Sales grew 3.2% in 2023, said Professor Kim.') >= 5);
  assert.ok(E.candidatePenalty(src, '늘었다.') > 1);
});

test('출력 정리', () => {
  assert.equal(E.cleanOutput('<think>\n\n</think>\n\n본문입니다.'), '본문입니다.');
  assert.equal(E.cleanOutput("Here's the rewritten text:\n\nBody."), 'Body.');
});

test('프롬프트 조립', () => {
  const m = E.buildMessages(P, { lang: 'ko', tone: 'custom', customTone: '친한 선배처럼', persona: 'student', purpose: 'report', strength: 'medium', length: 'same', keep: ['GDP'] }, '원문 {tone}');
  assert.equal(m[0].content, P.system);
  assert.match(m[1].content, /어투: 친한 선배처럼/);
  assert.match(m[1].content, /그대로 둘 표현: GDP/);
  assert.ok(m[1].content.endsWith('원문 {tone}'));
});
