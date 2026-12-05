import test from 'node:test';
import assert from 'node:assert/strict';
import { applyQuestionOperations, emptyQuestionBank, emptyResponse, parseQuestionImport, readQuestionBank, recordQuestionAttempt } from '../src/lib/learning/question-bank.ts';
import { applyQuestionAiFeedback, parseQuestionAiFeedback, questionEvidenceKey, questionResultAnalysisPrompt, questionResultBatch } from '../src/lib/learning/question-results.ts';
const at = '2026-12-04T10:00:00Z';
const question = { subjectId:'p', subjectName:'Physics', unit:'U1', subsection:'', type:'single' as const, prompt:'Which?', choices:['A','B'], correctChoices:[1], answer:'B', explanation:'Because', markingPoints:[], linkedCueIds:[] };
function populated() { const bank = applyQuestionOperations(emptyQuestionBank(), [{action:'create', question}], at, () => 'q'); return recordQuestionAttempt(bank, 'q', 'batch', {...emptyResponse(), submitted:true, selectedChoices:[0]}, 'partial', at); }
test('objective JSON imports require a key but written answers can be assessed later', () => {
  assert.throws(() => parseQuestionImport({version:1, operations:[{action:'create',question:{...question,correctChoices:[]}}]}, emptyQuestionBank()), /必须提供正确答案/);
  assert.equal(parseQuestionImport({version:1, operations:[{action:'create',question:{...question,type:'written',choices:[],correctChoices:[],answer:''}}]}, emptyQuestionBank()).length, 1);
});
test('export includes snapshot and student response only for the chosen batch', () => {
  const bank = populated(); const batch = questionResultBatch(bank,'batch');
  assert.equal(batch.count, 1); assert.deepEqual(batch.attempts[0].correctChoices,[1]); assert.deepEqual(batch.attempts[0].response.selectedChoices,[0]);
  assert.match(questionResultAnalysisPrompt(bank,'batch'), /不要猜测/);
  assert.throws(() => questionResultBatch(bank,'other'), /没有/);
});
test('imported feedback is scoped, reviewable and persists without changing evaluation', () => {
  const bank=populated(); const id=bank.attempts[0].id;
  const payload={version:1,sessionId:'batch',feedback:[{attemptId:id,evidenceKey:questionEvidenceKey(bank.attempts[0]),verdict:'incorrect',explanation:'Selected A',nextStep:'Review'}]};
  const preview=parseQuestionAiFeedback(payload,bank,'batch'); const updated=applyQuestionAiFeedback(bank,preview,at);
  assert.equal(updated.attempts[0].aiFeedback?.verdict,'incorrect');
  assert.deepEqual(updated.reviews,bank.reviews); assert.equal(updated.attempts[0].text,bank.attempts[0].text);
  assert.equal(readQuestionBank(JSON.parse(JSON.stringify(updated))).attempts[0].aiFeedback?.explanation,'Selected A');
  assert.throws(() => parseQuestionAiFeedback({...payload,sessionId:'other'},bank,'batch'), /批次/);
  assert.throws(() => parseQuestionAiFeedback({...payload,feedback:[payload.feedback[0],payload.feedback[0]]},bank,'batch'), /重复/);
  const changed=recordQuestionAttempt(updated,'q','batch',{...emptyResponse(),submitted:true,selectedChoices:[1]},'stable',at);
  assert.equal(changed.attempts[0].aiFeedback,undefined);
  assert.throws(() => parseQuestionAiFeedback(payload, changed, 'batch'), /已变化/);
  assert.throws(() => applyQuestionAiFeedback(changed, preview, at), /已变化/);
});
