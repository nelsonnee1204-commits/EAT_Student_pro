/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { ClozePassage, SingleChoiceItem } from '../src/contracts/backend/clozeSchema';
import { createTrainingStore, TrainingStoreError } from '../server/trainingStore';

function loadSeeds() {
  const passages = JSON.parse(
    fs.readFileSync(
      path.resolve(process.cwd(), 'src/data/training/cloze_passages_mock.json'),
      'utf-8'
    )
  ) as ClozePassage[];
  const singleChoice = JSON.parse(
    fs.readFileSync(
      path.resolve(process.cwd(), 'src/data/training/single_choice_mock.json'),
      'utf-8'
    )
  ) as SingleChoiceItem[];
  return { passages, singleChoice };
}

function withTempStore() {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'eat-training-store-'));
  const dbFilePath = path.join(tmpDir, 'training-db.json');
  const { passages, singleChoice } = loadSeeds();
  const store = createTrainingStore({
    dbFilePath,
    seedPassages: passages,
    seedSingleChoice: singleChoice,
  });
  return {
    dbFilePath,
    store,
    cleanup: () => fs.rmSync(tmpDir, { recursive: true, force: true }),
  };
}

test('trainingStore seeds dual-genre passages and persists attempts idempotently', () => {
  const { dbFilePath, store, cleanup } = withTempStore();
  try {
    assert.equal(store.getPassages().length, 2);
    assert.equal(store.getSingleChoiceItems().length, 10);
    assert.ok(fs.existsSync(dbFilePath));

    const first = store.recordAttempt('stu.alice', {
      clientEventId: 'evt-1',
      itemType: 'cloze_blank',
      grade: 'J9',
      passageId: 'ZK-NAR-0001',
      blankNo: 3,
      itemId: 'ZK-NAR-0001#3',
      attemptSeq: 1,
      chosenIndex: 1,
      isCorrect: false,
      firstTryCorrect: false,
      unsureFlag: false,
      durationMs: 3200,
      branch: 'near_miss',
      hintLevelMax: 'L1',
      clueType: 'C3',
      knowledgeCodes: ['K1.3'],
      distractorCode: 'D1',
    });

    assert.equal(first.recorded, true);
    assert.equal(first.deduplicated, false);
    assert.equal(first.srsEnqueued, true);
    assert.equal(first.srsCard?.cardKey, 'cloze:ZK-NAR-0001#3');
    assert.equal(first.srsCard?.intervalDays, 1);

    // Duplicate clientEventId is idempotent
    const replay = store.recordAttempt('stu.alice', {
      clientEventId: 'evt-1',
      itemType: 'cloze_blank',
      grade: 'J9',
      passageId: 'ZK-NAR-0001',
      blankNo: 3,
      itemId: 'ZK-NAR-0001#3',
      attemptSeq: 1,
      chosenIndex: 1,
      isCorrect: false,
      firstTryCorrect: false,
      unsureFlag: false,
      durationMs: 3200,
      branch: 'near_miss',
      hintLevelMax: 'L1',
      clueType: 'C3',
      knowledgeCodes: ['K1.3'],
      distractorCode: 'D1',
    });
    assert.equal(replay.deduplicated, true);
    assert.equal(replay.attemptId, first.attemptId);

    // Lucky guess silently enters SRS without error status
    const lucky = store.recordAttempt('stu.alice', {
      clientEventId: 'evt-2',
      itemType: 'cloze_blank',
      grade: 'J9',
      passageId: 'ZK-NAR-0001',
      blankNo: 5,
      itemId: 'ZK-NAR-0001#5',
      attemptSeq: 1,
      chosenIndex: 1,
      isCorrect: true,
      firstTryCorrect: true,
      unsureFlag: true,
      durationMs: 1200,
      branch: 'lucky_guess',
      hintLevelMax: 'none',
      clueType: 'C1',
      knowledgeCodes: ['K1.2'],
      distractorCode: null,
    });
    assert.equal(lucky.srsEnqueued, true);
    assert.equal(lucky.srsCard?.triggerReason, 'lucky_guess');
  } finally {
    cleanup();
  }
});

test('trainingStore diagnosis enforces sample>=5 threshold and <60% weak cutoff', () => {
  const { store, cleanup } = withTempStore();
  try {
    // Record 4 C3 failures (<5 threshold -> insufficient_data)
    for (let i = 1; i <= 4; i++) {
      store.recordAttempt('stu.bob', {
        clientEventId: `bob-c3-${i}`,
        itemType: 'cloze_blank',
        grade: 'J9',
        passageId: 'ZK-NAR-0001',
        blankNo: 3,
        itemId: `ZK-NAR-0001#3`,
        attemptSeq: 1,
        chosenIndex: 1,
        isCorrect: false,
        firstTryCorrect: false,
        unsureFlag: false,
        durationMs: 3000,
        branch: 'near_miss',
        hintLevelMax: 'L1',
        clueType: 'C3',
        knowledgeCodes: ['K1.3'],
        distractorCode: 'D1',
      });
    }

    const underThreshold = store.getDiagnosis('stu.bob');
    assert.equal(underThreshold.weakestTop3.length, 0);
    const c3BucketBefore = underThreshold.dimensions.clue.find((b) => b.code === 'C3')!;
    assert.equal(c3BucketBefore.status, 'insufficient_data');

    // 5th C3 sample (wrong -> 0/5 accuracy = 0 < 0.6 -> WEAK!)
    store.recordAttempt('stu.bob', {
      clientEventId: 'bob-c3-5',
      itemType: 'cloze_blank',
      grade: 'J9',
      passageId: 'ZK-NAR-0001',
      blankNo: 8,
      itemId: 'ZK-NAR-0001#8',
      attemptSeq: 1,
      chosenIndex: 1,
      isCorrect: false,
      firstTryCorrect: false,
      unsureFlag: false,
      durationMs: 3000,
      branch: 'near_miss',
      hintLevelMax: 'L1',
      clueType: 'C3',
      knowledgeCodes: ['K1.1'],
      distractorCode: 'D3',
    });

    const diag = store.getDiagnosis('stu.bob');
    const c3Weak = diag.weakestTop3.find((w) => w.dimension === 'clue' && w.code === 'C3');
    assert.ok(c3Weak);
    assert.equal(c3Weak.sampleCount, 5);
    assert.equal(c3Weak.status, 'weak');
  } finally {
    cleanup();
  }
});

test('trainingStore SRS transitions obey 1/3/7/15/30d, 2-correct graduation, 2-wrong reset, and max 3 defers', () => {
  const { store, cleanup } = withTempStore();
  const baseMs = Date.UTC(2026, 11, 1, 8, 0, 0);
  try {
    store.recordAttempt(
      'stu.chen',
      {
        clientEventId: 'chen-1',
        itemType: 'cloze_blank',
        grade: 'J9',
        passageId: 'ZK-NAR-0001',
        blankNo: 3,
        itemId: 'ZK-NAR-0001#3',
        attemptSeq: 1,
        chosenIndex: 1,
        isCorrect: false,
        firstTryCorrect: false,
        unsureFlag: false,
        durationMs: 4000,
        branch: 'near_miss',
        hintLevelMax: 'L0',
        clueType: 'C3',
        knowledgeCodes: ['K1.3'],
        distractorCode: 'D1',
      },
      baseMs
    );

    const cardKey = 'cloze:ZK-NAR-0001#3';
    // Day 0 -> not due yet
    assert.equal(store.getDueSrsCards('stu.chen', true, baseMs).dueCount, 0);
    assert.equal(store.getDueSrsCards('stu.chen', true, baseMs).upcomingCards.length, 1);

    // Defer 3 times OK, 4th defer throws 409
    store.deferSrsCard('stu.chen', cardKey, baseMs);
    store.deferSrsCard('stu.chen', cardKey, baseMs);
    const d3 = store.deferSrsCard('stu.chen', cardKey, baseMs);
    assert.equal(d3.deferCount, 3);
    assert.throws(() => store.deferSrsCard('stu.chen', cardKey, baseMs), (err: unknown) => {
      return err instanceof TrainingStoreError && err.status === 409;
    });

    // Review correct #1 -> advances to stage 1 (3 days), consecutiveCorrect = 1
    const r1 = store.reviewSrsCard('stu.chen', cardKey, 'correct', baseMs + 4 * 86400_000);
    assert.equal(r1.status, 'active');
    assert.equal(r1.intervalDays, 3);
    assert.equal(r1.consecutiveCorrect, 1);
    assert.equal(r1.deferCount, 0);

    // Wrong #1 resets consecutiveCorrect, wrong #2 resets stage back to day 1
    const w1 = store.reviewSrsCard('stu.chen', cardKey, 'wrong', baseMs + 7 * 86400_000);
    assert.equal(w1.consecutiveWrong, 1);
    const w2 = store.reviewSrsCard('stu.chen', cardKey, 'wrong', baseMs + 10 * 86400_000);
    assert.equal(w2.stageIndex, 0);
    assert.equal(w2.intervalDays, 1);

    // 2 consecutive correct due reviews graduate card to mastered
    store.reviewSrsCard('stu.chen', cardKey, 'correct', baseMs + 11 * 86400_000);
    const grad = store.reviewSrsCard('stu.chen', cardKey, 'correct', baseMs + 14 * 86400_000);
    assert.equal(grad.status, 'mastered');
    assert.equal(store.getDueSrsCards('stu.chen', true, baseMs + 20 * 86400_000).masteredCount, 1);
  } finally {
    cleanup();
  }
});
