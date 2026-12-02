/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import type {
  ClueType,
  DistractorCode,
  KnowledgeCode,
  TrainingGrade,
} from './clozeSchema';

export type TrainingItemType = 'cloze_blank' | 'single_choice';
export type TrainingBranch = 'steady_correct' | 'lucky_guess' | 'near_miss' | 'far_miss';
export type TrainingHintLevel = 'none' | 'L0' | 'L1' | 'L2' | 'L3' | 'explain';
export type SrsIntervalDay = 1 | 3 | 7 | 15 | 30;
export type SrsCardStatus = 'active' | 'mastered';

export const SRS_INTERVAL_DAYS: readonly SrsIntervalDay[] = [1, 3, 7, 15, 30] as const;

export interface TrainingAttemptInput {
  clientEventId: string;
  itemType: TrainingItemType;
  grade: TrainingGrade;
  passageId: string | null;
  blankNo: number | null;
  itemId: string;
  attemptSeq: number;
  chosenIndex: 0 | 1 | 2 | 3;
  isCorrect: boolean;
  firstTryCorrect: boolean;
  unsureFlag: boolean;
  durationMs: number;
  branch: TrainingBranch;
  hintLevelMax: TrainingHintLevel;
  circledEvidenceOk?: boolean | null;
  clueType?: ClueType | null;
  knowledgeCodes: KnowledgeCode[];
  distractorCode?: DistractorCode | null;
}

export interface TrainingAttemptLog extends TrainingAttemptInput {
  id: number;
  userUid: string;
  createdAt: string;
}

export interface TrainingSrsCard {
  cardKey: string;
  userUid: string;
  itemType: TrainingItemType;
  grade: TrainingGrade;
  passageId: string | null;
  blankNo: number | null;
  itemId: string;
  triggerReason: 'wrong' | 'lucky_guess';
  stageIndex: 0 | 1 | 2 | 3 | 4;
  intervalDays: SrsIntervalDay;
  consecutiveCorrect: number;
  consecutiveWrong: number;
  deferCount: number;
  status: SrsCardStatus;
  lastClueType: ClueType | null;
  lastKnowledgeCodes: KnowledgeCode[];
  lastDistractorCode: DistractorCode | null;
  nextReviewAt: string;
  lastReviewedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface TrainingAttemptResponse {
  recorded: boolean;
  deduplicated: boolean;
  attemptId: number;
  srsEnqueued: boolean;
  srsCard: TrainingSrsCard | null;
}

export interface DiagnosisEvidenceRef {
  itemType: TrainingItemType;
  passageId: string | null;
  blankNo: number | null;
  itemId: string;
}

export interface DiagnosisBucketItem {
  dimension: 'knowledge' | 'clue' | 'distractor';
  code: string;
  label: string;
  sampleCount: number;
  correctCount: number;
  hitCount?: number;
  accuracy: number;
  status: 'weak' | 'ok' | 'insufficient_data';
  evidenceRefs: DiagnosisEvidenceRef[];
}

export interface TrainingDiagnosisResponse {
  userUid: string;
  minSampleThreshold: number;
  weakAccuracyThreshold: number;
  totalFirstAttempts: number;
  weakestTop3: DiagnosisBucketItem[];
  dimensions: {
    knowledge: DiagnosisBucketItem[];
    clue: DiagnosisBucketItem[];
    distractor: DiagnosisBucketItem[];
  };
}

export interface TrainingSrsDueResponse {
  dueCount: number;
  activeCount: number;
  masteredCount: number;
  dueCards: TrainingSrsCard[];
  upcomingCards: TrainingSrsCard[];
}
