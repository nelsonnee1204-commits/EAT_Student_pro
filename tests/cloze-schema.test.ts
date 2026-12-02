import assert from 'node:assert/strict';
import test from 'node:test';
import {
  validateClozePassage,
  validateClozePassageList,
  validateSingleChoiceList,
} from '../src/contracts/backend/clozeSchema';
import clozePassagesRaw from '../src/data/training/cloze_passages_mock.json';
import singleChoiceRaw from '../src/data/training/single_choice_mock.json';
import { trainingRepository } from '../src/data/training/trainingRepository';

test('mock dual-genre cloze passages (ZK-NAR-0001 & ZK-EXP-0001) pass strict ClozePassage validation', () => {
  const result = validateClozePassageList(clozePassagesRaw);
  assert.equal(
    result.success,
    true,
    result.success ? '' : JSON.stringify(result.issues, null, 2)
  );
  if (!result.success) return;

  assert.equal(result.data.length, 2);
  assert.equal(result.data[0].id, 'ZK-NAR-0001');
  assert.equal(result.data[0].genre, 'narrative');
  assert.equal(result.data[0].blanks.length, 10);

  assert.equal(result.data[1].id, 'ZK-EXP-0001');
  assert.equal(result.data[1].genre, 'expository');
  assert.equal(result.data[1].blanks.length, 10);

  // Verify coverage across clue types & scopes
  const allBlanks = result.data.flatMap((p) => p.blanks);
  const clueTypes = new Set(allBlanks.map((b) => b.clueType));
  const scopes = new Set(allBlanks.map((b) => b.evidenceScope).filter(Boolean));
  for (const expectedClue of ['C1', 'C2', 'C3', 'C4', 'C5', 'C7', 'L']) {
    assert.equal(clueTypes.has(expectedClue as any), true, `Missing clueType ${expectedClue}`);
  }
  for (const expectedScope of ['same', 'prev', 'next', 'far']) {
    assert.equal(scopes.has(expectedScope as any), true, `Missing scope ${expectedScope}`);
  }
});

test('mock single-choice items pass strict SingleChoice validation', () => {
  const result = validateSingleChoiceList(singleChoiceRaw);
  assert.equal(
    result.success,
    true,
    result.success ? '' : JSON.stringify(result.issues, null, 2)
  );
  if (!result.success) return;
  assert.equal(result.data.length, 10);
  const stats = trainingRepository.getStats();
  assert.equal(stats.clozePassageCount, 2);
  assert.equal(stats.clozeBlankCount, 20);
  assert.equal(stats.singleChoiceCount, 10);
});

test('validateClozePassage rejects unaligned distractors, missing evidenceSentence, scope mismatch, and L-type rule violations', () => {
  const base = structuredClone((clozePassagesRaw as any[])[0]);

  // 1. Legacy Doc 2 bug: distractors length = 3 missing null at correctIndex
  const badDistractors = structuredClone(base);
  badDistractors.blanks[2].distractors = ['D1', 'D1', 'D1'];
  const res1 = validateClozePassage(badDistractors);
  assert.equal(res1.success, false);
  if (!res1.success) {
    assert.ok(res1.issues.some((i) => i.path === 'blanks[2].distractors'));
  }

  // 2. Context clue with wrong evidenceScope (sentenceNo=8, evidenceSentence=9 is next, not prev)
  const badScope = structuredClone(base);
  badScope.blanks[2].evidenceScope = 'prev';
  const res2 = validateClozePassage(badScope);
  assert.equal(res2.success, false);
  if (!res2.success) {
    assert.ok(res2.issues.some((i) => i.path === 'blanks[2].evidenceScope'));
  }

  // 3. L-type blank with non-null evidenceSentence or missing knowledgePoint
  const badLType = structuredClone(base);
  badLType.blanks[6].evidenceSentence = 14;
  badLType.blanks[6].knowledgePoint = '';
  const res3 = validateClozePassage(badLType);
  assert.equal(res3.success, false);
  if (!res3.success) {
    assert.ok(res3.issues.some((i) => i.path === 'blanks[6].evidenceSentence'));
    assert.ok(res3.issues.some((i) => i.path === 'blanks[6].knowledgePoint'));
  }

  // 4. Orphan {{n}} placeholder without blank entry
  const orphanPlaceholder = structuredClone(base);
  orphanPlaceholder.sentences[0].text += ' {{99}}';
  const res4 = validateClozePassage(orphanPlaceholder);
  assert.equal(res4.success, false);
  if (!res4.success) {
    assert.ok(res4.issues.some((i) => i.message.includes('{{99}}')));
  }
});
