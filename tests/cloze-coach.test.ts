/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import { trainingRepository } from '../src/data/training/trainingRepository';
import {
  buildFarMissRemediation,
  buildL1Hint,
  buildL2Hint,
  buildL3NeutralEvaluations,
  canUnlockHintLevel,
  checkCircledEvidence,
  classifyAnswerBranch,
  computeClozeSessionSummary,
  createInitialBlankState,
  getHintBudget,
  validateReasoningAttempt,
} from '../src/components/training/clozeCoachEngine';

test('classifyAnswerBranch distinguishes steady_correct, lucky_guess, near_miss, and far_miss', () => {
  const narrative = trainingRepository.getClozePassageById('ZK-NAR-0001');
  assert.ok(narrative);

  const blank2 = narrative.blanks.find((b) => b.no === 2)!; // difficulty 3, correctIndex 2 (embarrassed)
  assert.equal(classifyAnswerBranch(blank2, 2, 5000, false), 'steady_correct');
  assert.equal(classifyAnswerBranch(blank2, 2, 1200, false), 'lucky_guess');
  assert.equal(classifyAnswerBranch(blank2, 2, 6000, true), 'lucky_guess');

  // Blank 2 option 1 is 'bored' with distractor D6, evidenceScope = 'prev' (not far) -> near_miss
  assert.equal(classifyAnswerBranch(blank2, 1, 4000, false), 'near_miss');

  // Blank 6 option 3 is 'judged' with distractor D6; if evidenceScope were far -> far_miss; test explicit D6+far synthetic check
  const blank2Far = { ...blank2, evidenceScope: 'far' as const };
  assert.equal(classifyAnswerBranch(blank2Far, 1, 4000, false), 'far_miss');

  // D5 vocabulary gap always classifies as far_miss
  const blankD5 = {
    ...blank2,
    distractors: ['D5', 'D1', null, 'D3'] as typeof blank2.distractors,
  };
  assert.equal(classifyAnswerBranch(blankD5, 0, 4000, false), 'far_miss');
});

test('hint progression enforces no-skipping, no duplicate charging, and L2->L3 reasoning gate', () => {
  const narrative = trainingRepository.getClozePassageById('ZK-NAR-0001')!;
  const blank3 = narrative.blanks.find((b) => b.no === 3)!; // C3 next (S9)
  assert.equal(getHintBudget(narrative), 15);

  let state = createInitialBlankState(3);
  // After first wrong attempt -> L0
  state = {
    ...state,
    selectedIndices: [1],
    latestSelectedIndex: 1,
    hintLevel: 'L0',
    unlockedLevels: ['L0'],
  };

  // Rule 1: Cannot skip from L0 straight to L2 or explain without retry
  assert.equal(
    canUnlockHintLevel({ state, targetLevel: 'L2', hintsRemaining: 15 }).allowed,
    false
  );
  assert.equal(
    canUnlockHintLevel({ state, targetLevel: 'explain', hintsRemaining: 15 }).allowed,
    false
  );

  // Unlock L1 (charges budget)
  const l1Res = canUnlockHintLevel({ state, targetLevel: 'L1', hintsRemaining: 15 });
  assert.equal(l1Res.allowed, true);
  assert.equal(l1Res.chargesBudget, true);
  state = { ...state, hintLevel: 'L1', unlockedLevels: ['L0', 'L1'] };

  // Rule 2: Already unlocked L1 does not double-charge budget
  const l1Repeat = canUnlockHintLevel({ state, targetLevel: 'L1', hintsRemaining: 14 });
  assert.equal(l1Repeat.allowed, true);
  assert.equal(l1Repeat.chargesBudget, false);

  // Unlock L2
  const l2Res = canUnlockHintLevel({ state, targetLevel: 'L2', hintsRemaining: 14 });
  assert.equal(l2Res.allowed, true);
  assert.equal(l2Res.chargesBudget, true);
  state = { ...state, hintLevel: 'L2', unlockedLevels: ['L0', 'L1', 'L2'] };

  // Rule 3 ("不给白食"): L3 blocked until accepted reasoning
  assert.equal(
    canUnlockHintLevel({ state, targetLevel: 'L3', hintsRemaining: 13 }).allowed,
    false
  );

  assert.equal(validateReasoningAttempt(blank3, '不知道').accepted, false);
  assert.equal(validateReasoningAttempt(blank3, 'aaa').accepted, false);
  assert.equal(
    validateReasoningAttempt(blank3, '后一句说害怕会因逃避变大，这里应该填反义积极品质词').accepted,
    true
  );

  state = { ...state, reasoningAccepted: true };
  assert.equal(
    canUnlockHintLevel({ state, targetLevel: 'L3', hintsRemaining: 13 }).allowed,
    true
  );
});

test('L1, L2, L3 hints and Far-miss remediation provide targeted scaffolds without leaking answer key', () => {
  const expository = trainingRepository.getClozePassageById('ZK-EXP-0001')!;
  const blank3 = expository.blanks.find((b) => b.no === 3)!; // C1 store, evidenceSentence = 6
  const blank6 = expository.blanks.find((b) => b.no === 6)!; // L focus on

  assert.match(buildL1Hint(blank3), /S6/);
  assert.match(buildL1Hint(blank6), /固定搭配|语法形式/);

  const l2 = buildL2Hint(blank3);
  assert.equal(l2.clueType, 'C1');
  assert.equal(l2.clueName, '原词复现');

  const l3 = buildL3NeutralEvaluations(blank3);
  assert.equal(l3.length, 4);
  for (const item of l3) {
    assert.ok(!item.neutralPrompt.includes('正解'));
    assert.ok(!item.neutralPrompt.includes('错误'));
  }

  const remediation = buildFarMissRemediation(expository, blank6, 0);
  assert.ok(remediation.title.length > 0);
  assert.ok(remediation.targetWordCard);
});

test('checkCircledEvidence and computeClozeSessionSummary verify Replay challenge and clue breakdown', () => {
  const narrative = trainingRepository.getClozePassageById('ZK-NAR-0001')!;
  const blank3 = narrative.blanks.find((b) => b.no === 3)!; // evidenceSentence 9
  const blank7 = narrative.blanks.find((b) => b.no === 7)!; // L-type sentence 14

  assert.equal(checkCircledEvidence(blank3, 9).correct, true);
  assert.equal(checkCircledEvidence(blank3, 8).correct, false);
  assert.equal(checkCircledEvidence(blank7, 14).correct, true);

  const summary = computeClozeSessionSummary(
    narrative,
    {
      1: {
        ...createInitialBlankState(1),
        selectedIndices: [1],
        firstAttemptCorrect: true,
        finalCorrect: true,
      },
      3: {
        ...createInitialBlankState(3),
        selectedIndices: [0],
        firstAttemptCorrect: true,
        finalCorrect: true,
        silentReviewFlag: true,
      },
    },
    2
  );

  assert.equal(summary.totalBlanks, 10);
  assert.equal(summary.answeredCount, 2);
  assert.equal(summary.firstTryCorrectCount, 2);
  assert.equal(summary.silentReviewCount, 1);
  assert.equal(summary.hintsUsed, 2);
  assert.ok(summary.clueBreakdown.length >= 4);
});
