/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import fs from 'node:fs';
import path from 'node:path';
import {
  CLUE_LABELS,
  DISTRACTOR_LABELS,
  KNOWLEDGE_LABELS,
  validateClozePassage,
  validateClozePassageList,
  validateSingleChoiceItem,
  validateSingleChoiceList,
  type ClozeGenre,
  type ClozePassage,
  type ClueType,
  type DistractorCode,
  type KnowledgeCode,
  type SingleChoiceItem,
  type TrainingGrade,
} from '../src/contracts/backend/clozeSchema.ts';
import {
  SRS_INTERVAL_DAYS,
  type DiagnosisBucketItem,
  type DiagnosisEvidenceRef,
  type SrsIntervalDay,
  type TrainingAttemptInput,
  type TrainingAttemptLog,
  type TrainingAttemptResponse,
  type TrainingDiagnosisResponse,
  type TrainingSrsCard,
  type TrainingSrsDueResponse,
} from '../src/contracts/backend/trainingApiSchema.ts';

const DAY_MS = 24 * 60 * 60 * 1000;
const MIN_DIAGNOSIS_SAMPLES = 5;
const WEAK_ACCURACY_THRESHOLD = 0.6;
const MAX_DEFER_COUNT = 3;

export interface TrainingDbState {
  schemaVersion: number;
  nextAttemptId: number;
  clozePassages: ClozePassage[];
  singleChoiceItems: SingleChoiceItem[];
  attemptLogs: TrainingAttemptLog[];
  srsCards: TrainingSrsCard[];
}

export class TrainingStoreError extends Error {
  status: number;

  constructor(status: number, message: string) {
    super(message);
    this.name = 'TrainingStoreError';
    this.status = status;
  }
}

export function buildSrsCardKey(input: {
  itemType: 'cloze_blank' | 'single_choice';
  passageId: string | null;
  blankNo: number | null;
  itemId: string;
}): string {
  if (input.itemType === 'cloze_blank' && input.passageId && input.blankNo !== null) {
    return `cloze:${input.passageId}#${input.blankNo}`;
  }
  return `sc:${input.itemId}`;
}

function addDaysIso(baseMs: number, days: number): string {
  return new Date(baseMs + days * DAY_MS).toISOString();
}

export function createTrainingStore(options: {
  dbFilePath: string;
  seedPassages: ClozePassage[];
  seedSingleChoice: SingleChoiceItem[];
}) {
  const { dbFilePath, seedPassages, seedSingleChoice } = options;

  function loadOrInitDb(): TrainingDbState {
    if (fs.existsSync(dbFilePath)) {
      try {
        const raw = fs.readFileSync(dbFilePath, 'utf-8');
        const parsed = JSON.parse(raw) as Partial<TrainingDbState>;
        if (
          parsed &&
          Array.isArray(parsed.clozePassages) &&
          Array.isArray(parsed.singleChoiceItems) &&
          Array.isArray(parsed.attemptLogs) &&
          Array.isArray(parsed.srsCards)
        ) {
          const mergeById = <T extends { id: string }>(seeds: T[], stored: T[]): T[] => {
            const seedMap = new Map(seeds.map((item) => [item.id, item]));
            const result: T[] = seeds.map((s) => s);
            for (const item of stored) {
              if (!seedMap.has(item.id)) {
                result.push(item);
              }
            }
            return result;
          };
          return {
            schemaVersion: Number(parsed.schemaVersion || 1),
            nextAttemptId: Number(parsed.nextAttemptId || parsed.attemptLogs.length + 1),
            clozePassages: mergeById(seedPassages, parsed.clozePassages),
            singleChoiceItems: mergeById(seedSingleChoice, parsed.singleChoiceItems),
            attemptLogs: parsed.attemptLogs,
            srsCards: parsed.srsCards,
          };
        }
      } catch {
        // Re-seed if corrupted
      }
    }

    const validatedPassages = validateClozePassageList(seedPassages);
    const validatedSingleChoice = validateSingleChoiceList(seedSingleChoice);

    const initial: TrainingDbState = {
      schemaVersion: 1,
      nextAttemptId: 1,
      clozePassages: validatedPassages.success ? validatedPassages.data : seedPassages,
      singleChoiceItems: validatedSingleChoice.success
        ? validatedSingleChoice.data
        : seedSingleChoice,
      attemptLogs: [],
      srsCards: [],
    };
    saveDb(initial);
    return initial;
  }

  function saveDb(state: TrainingDbState) {
    const dir = path.dirname(dbFilePath);
    fs.mkdirSync(dir, { recursive: true });
    const tmpPath = `${dbFilePath}.tmp`;
    fs.writeFileSync(tmpPath, JSON.stringify(state, null, 2), 'utf-8');
    fs.renameSync(tmpPath, dbFilePath);
  }

  let db = loadOrInitDb();

  return {
    getPassages(filter?: { grade?: TrainingGrade; genre?: ClozeGenre }): ClozePassage[] {
      return db.clozePassages.filter((p) => {
        if (filter?.grade && p.grade !== filter.grade) return false;
        if (filter?.genre && p.genre !== filter.genre) return false;
        return true;
      });
    },

    getPassageById(id: string): ClozePassage | null {
      return db.clozePassages.find((p) => p.id === id) ?? null;
    },

    upsertPassage(rawPassage: unknown): { passage: ClozePassage; created: boolean } {
      const check = validateClozePassage(rawPassage);
      if (!check.success) {
        const msg = check.issues.map((i) => `${i.path}: ${i.message}`).join('; ');
        throw new TrainingStoreError(400, `完形篇章校验未通过: ${msg}`);
      }
      const existingIdx = db.clozePassages.findIndex((p) => p.id === check.data.id);
      const created = existingIdx === -1;
      if (created) {
        db.clozePassages.push(check.data);
      } else {
        db.clozePassages[existingIdx] = check.data;
      }
      saveDb(db);
      return { passage: check.data, created };
    },

    getSingleChoiceItems(filter?: {
      grade?: TrainingGrade;
      knowledge?: KnowledgeCode;
    }): SingleChoiceItem[] {
      return db.singleChoiceItems.filter((item) => {
        if (filter?.grade && item.grade !== filter.grade) return false;
        if (filter?.knowledge && !item.knowledge.includes(filter.knowledge)) return false;
        return true;
      });
    },

    upsertSingleChoiceItem(rawItem: unknown): { item: SingleChoiceItem; created: boolean } {
      const check = validateSingleChoiceItem(rawItem);
      if (!check.success) {
        const msg = check.issues.map((i) => `${i.path}: ${i.message}`).join('; ');
        throw new TrainingStoreError(400, `单项填空校验未通过: ${msg}`);
      }
      const existingIdx = db.singleChoiceItems.findIndex((i) => i.id === check.data.id);
      const created = existingIdx === -1;
      if (created) {
        db.singleChoiceItems.push(check.data);
      } else {
        db.singleChoiceItems[existingIdx] = check.data;
      }
      saveDb(db);
      return { item: check.data, created };
    },

    recordAttempt(
      userUid: string,
      input: TrainingAttemptInput,
      nowMs = Date.now()
    ): TrainingAttemptResponse {
      if (!input.clientEventId || !input.itemId) {
        throw new TrainingStoreError(400, 'clientEventId 与 itemId 不能为空。');
      }

      const existing = db.attemptLogs.find(
        (log) => log.userUid === userUid && log.clientEventId === input.clientEventId
      );
      if (existing) {
        const cardKey = buildSrsCardKey(existing);
        const existingCard =
          db.srsCards.find((c) => c.userUid === userUid && c.cardKey === cardKey) ?? null;
        return {
          recorded: true,
          deduplicated: true,
          attemptId: existing.id,
          srsEnqueued: false,
          srsCard: existingCard,
        };
      }

      const nowIso = new Date(nowMs).toISOString();
      const attemptLog: TrainingAttemptLog = {
        ...input,
        id: db.nextAttemptId++,
        userUid,
        createdAt: nowIso,
      };
      db.attemptLogs.push(attemptLog);

      const shouldEnrollSrs =
        !input.firstTryCorrect || !input.isCorrect || input.branch === 'lucky_guess';
      let srsCard: TrainingSrsCard | null = null;
      let srsEnqueued = false;

      if (shouldEnrollSrs) {
        const cardKey = buildSrsCardKey(input);
        const triggerReason = input.branch === 'lucky_guess' ? 'lucky_guess' : 'wrong';
        const existingCardIdx = db.srsCards.findIndex(
          (c) => c.userUid === userUid && c.cardKey === cardKey
        );

        if (existingCardIdx === -1) {
          srsCard = {
            cardKey,
            userUid,
            itemType: input.itemType,
            grade: input.grade,
            passageId: input.passageId,
            blankNo: input.blankNo,
            itemId: input.itemId,
            triggerReason,
            stageIndex: 0,
            intervalDays: 1,
            consecutiveCorrect: 0,
            consecutiveWrong: input.isCorrect ? 0 : 1,
            deferCount: 0,
            status: 'active',
            lastClueType: input.clueType ?? null,
            lastKnowledgeCodes: input.knowledgeCodes,
            lastDistractorCode: input.distractorCode ?? null,
            nextReviewAt: addDaysIso(nowMs, 1),
            lastReviewedAt: null,
            createdAt: nowIso,
            updatedAt: nowIso,
          };
          db.srsCards.push(srsCard);
          srsEnqueued = true;
        } else {
          const prev = db.srsCards[existingCardIdx];
          srsCard = {
            ...prev,
            triggerReason,
            stageIndex: 0,
            intervalDays: 1,
            consecutiveCorrect: 0,
            consecutiveWrong: input.isCorrect ? 0 : 1,
            deferCount: 0,
            status: 'active',
            lastClueType: input.clueType ?? prev.lastClueType,
            lastKnowledgeCodes: input.knowledgeCodes.length
              ? input.knowledgeCodes
              : prev.lastKnowledgeCodes,
            lastDistractorCode: input.distractorCode ?? prev.lastDistractorCode,
            nextReviewAt: addDaysIso(nowMs, 1),
            updatedAt: nowIso,
          };
          db.srsCards[existingCardIdx] = srsCard;
          srsEnqueued = true;
        }
      }

      saveDb(db);
      return {
        recorded: true,
        deduplicated: false,
        attemptId: attemptLog.id,
        srsEnqueued,
        srsCard,
      };
    },

    getDiagnosis(
      userUid: string,
      filter?: { grade?: TrainingGrade }
    ): TrainingDiagnosisResponse {
      const logs = db.attemptLogs.filter((log) => {
        if (log.userUid !== userUid) return false;
        if (log.attemptSeq !== 1) return false;
        if (filter?.grade && log.grade !== filter.grade) return false;
        return true;
      });

      const kStats = new Map<
        string,
        { sampleCount: number; correctCount: number; evidenceRefs: DiagnosisEvidenceRef[] }
      >();
      const cStats = new Map<
        string,
        { sampleCount: number; correctCount: number; evidenceRefs: DiagnosisEvidenceRef[] }
      >();
      const dStats = new Map<
        string,
        { sampleCount: number; correctCount: number; hitCount: number; evidenceRefs: DiagnosisEvidenceRef[] }
      >();

      const passageMap = new Map<string, ClozePassage>();
      db.clozePassages.forEach((p) => passageMap.set(p.id, p));
      const scMap = new Map<string, SingleChoiceItem>();
      db.singleChoiceItems.forEach((i) => scMap.set(i.id, i));

      for (const log of logs) {
        const ref: DiagnosisEvidenceRef = {
          itemType: log.itemType,
          passageId: log.passageId,
          blankNo: log.blankNo,
          itemId: log.itemId,
        };
        const isFirstRight = log.firstTryCorrect;

        // 1. Knowledge dimension
        for (const kCode of log.knowledgeCodes) {
          const entry = kStats.get(kCode) ?? { sampleCount: 0, correctCount: 0, evidenceRefs: [] };
          entry.sampleCount += 1;
          if (isFirstRight) {
            entry.correctCount += 1;
          } else {
            entry.evidenceRefs.push(ref);
          }
          kStats.set(kCode, entry);
        }

        // 2. Clue dimension (cloze blanks)
        if (log.clueType) {
          const entry = cStats.get(log.clueType) ?? {
            sampleCount: 0,
            correctCount: 0,
            evidenceRefs: [],
          };
          entry.sampleCount += 1;
          if (isFirstRight) {
            entry.correctCount += 1;
          } else {
            entry.evidenceRefs.push(ref);
          }
          cStats.set(log.clueType, entry);
        }

        // 3. Distractor trap dimension: look up which D-codes were present in the item
        let itemDistractors: (DistractorCode | null)[] = [];
        if (log.itemType === 'cloze_blank' && log.passageId && log.blankNo !== null) {
          const blank = passageMap
            .get(log.passageId)
            ?.blanks.find((b) => b.no === log.blankNo);
          if (blank) itemDistractors = blank.distractors;
        } else if (log.itemType === 'single_choice') {
          const sc = scMap.get(log.itemId);
          if (sc) itemDistractors = sc.distractors;
        }

        const distinctCodes = new Set(
          itemDistractors.filter((d): d is DistractorCode => d !== null)
        );
        if (log.distractorCode) {
          distinctCodes.add(log.distractorCode);
        }

        for (const dCode of distinctCodes) {
          const entry = dStats.get(dCode) ?? {
            sampleCount: 0,
            correctCount: 0,
            hitCount: 0,
            evidenceRefs: [],
          };
          entry.sampleCount += 1;
          if (!isFirstRight && log.distractorCode === dCode) {
            entry.hitCount += 1;
            entry.evidenceRefs.push(ref);
          } else {
            entry.correctCount += 1;
          }
          dStats.set(dCode, entry);
        }
      }

      const toBuckets = (
        dimension: 'knowledge' | 'clue' | 'distractor',
        map: Map<
          string,
          { sampleCount: number; correctCount: number; hitCount?: number; evidenceRefs: DiagnosisEvidenceRef[] }
        >,
        labelResolver: (code: string) => string
      ): DiagnosisBucketItem[] => {
        return Array.from(map.entries())
          .map(([code, raw]) => {
            const accuracy =
              raw.sampleCount > 0 ? Number((raw.correctCount / raw.sampleCount).toFixed(3)) : 0;
            const status: DiagnosisBucketItem['status'] =
              raw.sampleCount < MIN_DIAGNOSIS_SAMPLES
                ? 'insufficient_data'
                : accuracy < WEAK_ACCURACY_THRESHOLD
                ? 'weak'
                : 'ok';
            return {
              dimension,
              code,
              label: labelResolver(code),
              sampleCount: raw.sampleCount,
              correctCount: raw.correctCount,
              ...(raw.hitCount !== undefined ? { hitCount: raw.hitCount } : {}),
              accuracy,
              status,
              evidenceRefs: raw.evidenceRefs,
            };
          })
          .sort((a, b) => a.accuracy - b.accuracy || b.sampleCount - a.sampleCount);
      };

      const knowledge = toBuckets(
        'knowledge',
        kStats,
        (code) => KNOWLEDGE_LABELS[code as KnowledgeCode] ?? code
      );
      const clue = toBuckets(
        'clue',
        cStats,
        (code) => CLUE_LABELS[code as ClueType]?.name ?? code
      );
      const distractor = toBuckets(
        'distractor',
        dStats,
        (code) => DISTRACTOR_LABELS[code as DistractorCode] ?? code
      );

      const weakestTop3 = [...knowledge, ...clue, ...distractor]
        .filter((b) => b.status === 'weak')
        .sort((a, b) => a.accuracy - b.accuracy || b.sampleCount - a.sampleCount)
        .slice(0, 3);

      return {
        userUid,
        minSampleThreshold: MIN_DIAGNOSIS_SAMPLES,
        weakAccuracyThreshold: WEAK_ACCURACY_THRESHOLD,
        totalFirstAttempts: logs.length,
        weakestTop3,
        dimensions: {
          knowledge,
          clue,
          distractor,
        },
      };
    },

    getDueSrsCards(
      userUid: string,
      includeUpcoming = false,
      nowMs = Date.now()
    ): TrainingSrsDueResponse {
      const userCards = db.srsCards.filter((c) => c.userUid === userUid);
      const activeCards = userCards.filter((c) => c.status === 'active');
      const masteredCount = userCards.filter((c) => c.status === 'mastered').length;

      const dueCards = activeCards
        .filter((c) => Date.parse(c.nextReviewAt) <= nowMs)
        .sort((a, b) => Date.parse(a.nextReviewAt) - Date.parse(b.nextReviewAt));

      const upcomingCards = includeUpcoming
        ? activeCards
            .filter((c) => Date.parse(c.nextReviewAt) > nowMs)
            .sort((a, b) => Date.parse(a.nextReviewAt) - Date.parse(b.nextReviewAt))
        : [];

      return {
        dueCount: dueCards.length,
        activeCount: activeCards.length,
        masteredCount,
        dueCards,
        upcomingCards,
      };
    },

    reviewSrsCard(
      userUid: string,
      cardKey: string,
      result: 'correct' | 'wrong',
      nowMs = Date.now()
    ): TrainingSrsCard {
      const idx = db.srsCards.findIndex(
        (c) => c.userUid === userUid && c.cardKey === cardKey
      );
      if (idx === -1) {
        throw new TrainingStoreError(404, `复习卡片 ${cardKey} 不存在。`);
      }

      const prev = db.srsCards[idx];
      const nowIso = new Date(nowMs).toISOString();
      let updated: TrainingSrsCard;

      if (result === 'correct') {
        const nextConsecutiveCorrect = prev.consecutiveCorrect + 1;
        const shouldGraduate = nextConsecutiveCorrect >= 2;
        const nextStage = Math.min(4, prev.stageIndex + 1) as 0 | 1 | 2 | 3 | 4;
        const nextInterval = SRS_INTERVAL_DAYS[nextStage] as SrsIntervalDay;

        updated = {
          ...prev,
          stageIndex: shouldGraduate ? prev.stageIndex : nextStage,
          intervalDays: shouldGraduate ? prev.intervalDays : nextInterval,
          consecutiveCorrect: nextConsecutiveCorrect,
          consecutiveWrong: 0,
          deferCount: 0,
          status: shouldGraduate ? 'mastered' : 'active',
          nextReviewAt: shouldGraduate ? prev.nextReviewAt : addDaysIso(nowMs, nextInterval),
          lastReviewedAt: nowIso,
          updatedAt: nowIso,
        };
      } else {
        const nextConsecutiveWrong = prev.consecutiveWrong + 1;
        const resetToDayOne = nextConsecutiveWrong >= 2;
        const nextStage = (resetToDayOne ? 0 : prev.stageIndex) as 0 | 1 | 2 | 3 | 4;
        const nextInterval = SRS_INTERVAL_DAYS[nextStage] as SrsIntervalDay;

        updated = {
          ...prev,
          stageIndex: nextStage,
          intervalDays: nextInterval,
          consecutiveCorrect: 0,
          consecutiveWrong: nextConsecutiveWrong,
          deferCount: 0,
          status: 'active',
          nextReviewAt: addDaysIso(nowMs, nextInterval),
          lastReviewedAt: nowIso,
          updatedAt: nowIso,
        };
      }

      db.srsCards[idx] = updated;
      saveDb(db);
      return updated;
    },

    deferSrsCard(userUid: string, cardKey: string, nowMs = Date.now()): TrainingSrsCard {
      const idx = db.srsCards.findIndex(
        (c) => c.userUid === userUid && c.cardKey === cardKey
      );
      if (idx === -1) {
        throw new TrainingStoreError(404, `复习卡片 ${cardKey} 不存在。`);
      }

      const prev = db.srsCards[idx];
      if (prev.status !== 'active') {
        throw new TrainingStoreError(409, '该卡片已移出复习队列，无需顺延。');
      }
      if (prev.deferCount >= MAX_DEFER_COUNT) {
        throw new TrainingStoreError(
          409,
          `单轮最多允许顺延 ${MAX_DEFER_COUNT} 次，今天请完成本题复习。`
        );
      }

      const baseMs = Math.max(nowMs, Date.parse(prev.nextReviewAt) || nowMs);
      const nowIso = new Date(nowMs).toISOString();
      const updated: TrainingSrsCard = {
        ...prev,
        deferCount: prev.deferCount + 1,
        nextReviewAt: addDaysIso(baseMs, 1),
        updatedAt: nowIso,
      };
      db.srsCards[idx] = updated;
      saveDb(db);
      return updated;
    },
  };
}
