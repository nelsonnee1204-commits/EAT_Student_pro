/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import type {
  ClozeGenre,
  ClozePassage,
  KnowledgeCode,
  SingleChoiceItem,
  TrainingGrade,
} from '../contracts/backend/clozeSchema';
import type {
  TrainingAttemptInput,
  TrainingAttemptResponse,
  TrainingDiagnosisResponse,
  TrainingSrsCard,
  TrainingSrsDueResponse,
} from '../contracts/backend/trainingApiSchema';
import { trainingRepository } from '../data/training/trainingRepository';
import { defaultApiClient, getStoredApiConfig } from './apiClient';

function useMainBackend(): boolean {
  try {
    const metaEnv = (import.meta as unknown as { env?: Record<string, string | undefined> }).env;
    return metaEnv?.VITE_EAT_TRAINING_USE_MAIN_BACKEND === 'true';
  } catch {
    return false;
  }
}

async function trainingRequest<T>(
  path: string,
  options: {
    method?: 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE';
    body?: unknown;
    query?: Record<string, string | number | boolean | undefined | null>;
    authUid?: string;
  } = {}
): Promise<T> {
  if (useMainBackend()) {
    return defaultApiClient.request<T>(`/api/training${path}`, options);
  }

  const params = new URLSearchParams();
  if (options.query) {
    Object.entries(options.query).forEach(([k, v]) => {
      if (v !== undefined && v !== null && String(v) !== '') {
        params.set(k, String(v));
      }
    });
  }
  const qs = params.toString();
  const url = `/api/training${path}${qs ? `?${qs}` : ''}`;

  const authUid = options.authUid?.trim() || getStoredApiConfig().authUid || 'student.local';
  const res = await fetch(url, {
    method: options.method || 'GET',
    headers: {
      'Content-Type': 'application/json',
      'x-eat-auth-uid': authUid,
    },
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
  });

  const text = await res.text();
  if (!res.ok) {
    let msg = text;
    try {
      const parsed = JSON.parse(text) as { message?: string; error?: string };
      msg = parsed.message || parsed.error || text;
    } catch {
      // keep raw text
    }
    throw new Error(msg || `HTTP ${res.status}`);
  }

  return (text ? JSON.parse(text) : undefined) as T;
}

export function createTrainingClientEventId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `evt-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

export const TRAINING_CEFR_LEVELS = ['A1', 'A2', 'B1', 'B2', 'C1', 'C2'] as const;
export type TrainingCefrLevel = (typeof TRAINING_CEFR_LEVELS)[number];
export type TrainingProgressStatus = 'not_started' | 'in_progress' | 'completed';
export type TrainingProgressTargetType = 'single_choice_set' | 'cloze_passage';

export interface TrainingSessionProgress {
  targetType: TrainingProgressTargetType;
  targetId: string;
  status: TrainingProgressStatus;
  answeredCount: number;
  totalCount: number;
  correctCount: number;
  bestAccuracy: number | null;
  lastAccuracy: number | null;
  currentIndex: number;
  answers: Record<string, { selectedIndex: number; isCorrect: boolean }>;
  completedTimes: number;
  lastPracticedAt: string | null;
}

export interface UserTrainingProfile {
  userUid: string;
  singleChoiceLevel: TrainingCefrLevel;
  clozeLevel: TrainingCefrLevel;
  lastScSetId: string | null;
  lastClozePassageId: string | null;
  autoAdvanceEnabled: boolean;
  updatedAt: string;
}

export interface SingleChoiceSetSummary {
  setId: string;
  title: string;
  description: string | null;
  cefrLevel: TrainingCefrLevel;
  grade: string | null;
  exam: string | null;
  targetCount: number;
  itemCount: number;
  sortOrder: number;
  status: string;
  knowledgePoints: string[];
  progress: TrainingSessionProgress;
}

export interface SingleChoiceSetDetail extends SingleChoiceSetSummary {
  items: SingleChoiceItem[];
}

export interface ClozePassageWithProgress extends ClozePassage {
  cefrLevel: TrainingCefrLevel;
  setCode: string | null;
  progress: TrainingSessionProgress;
}

function emptyTrainingProgress(
  targetType: TrainingProgressTargetType,
  targetId: string,
  totalCount: number
): TrainingSessionProgress {
  return {
    targetType,
    targetId,
    status: 'not_started',
    answeredCount: 0,
    totalCount,
    correctCount: 0,
    bestAccuracy: null,
    lastAccuracy: null,
    currentIndex: 0,
    answers: {},
    completedTimes: 0,
    lastPracticedAt: null,
  };
}

function buildFallbackSingleChoiceSets(): SingleChoiceSetDetail[] {
  const all = trainingRepository.getSingleChoiceItems();
  const j9 = all.filter((i) => i.grade === 'J9');
  const h3 = all.filter((i) => i.grade === 'H3');
  const sets: SingleChoiceSetDetail[] = [];
  if (j9.length > 0) {
    sets.push({
      setId: 'B1-01',
      title: '北京中考单项填空 · 第 1 组',
      description: '覆盖熟词僻义、固定搭配、时态与非谓语核心考点',
      cefrLevel: 'B1',
      grade: 'J9',
      exam: 'zhongkao',
      targetCount: 12,
      itemCount: j9.length,
      sortOrder: 10,
      status: 'published',
      knowledgePoints: Array.from(new Set(j9.map((i) => i.knowledgePoint))).slice(0, 4),
      progress: emptyTrainingProgress('single_choice_set', 'B1-01', j9.length),
      items: j9,
    });
  }
  if (h3.length > 0) {
    sets.push({
      setId: 'B2-01',
      title: '高中拔高单项填空 · 第 1 组',
      description: '覆盖从句与高阶句式语法考点',
      cefrLevel: 'B2',
      grade: 'H3',
      exam: 'gaokao',
      targetCount: 12,
      itemCount: h3.length,
      sortOrder: 20,
      status: 'published',
      knowledgePoints: Array.from(new Set(h3.map((i) => i.knowledgePoint))).slice(0, 4),
      progress: emptyTrainingProgress('single_choice_set', 'B2-01', h3.length),
      items: h3,
    });
  }
  return sets;
}

export const trainingService = {
  async getProfile(authUid?: string): Promise<UserTrainingProfile> {
    try {
      return await trainingRequest<UserTrainingProfile>('/profile', { authUid });
    } catch {
      return {
        userUid: authUid || 'student.local',
        singleChoiceLevel: 'B1',
        clozeLevel: 'B1',
        lastScSetId: null,
        lastClozePassageId: null,
        autoAdvanceEnabled: true,
        updatedAt: new Date().toISOString(),
      };
    }
  },

  async updateProfile(
    patch: {
      singleChoiceLevel?: TrainingCefrLevel;
      clozeLevel?: TrainingCefrLevel;
      autoAdvanceEnabled?: boolean;
    },
    authUid?: string
  ): Promise<UserTrainingProfile> {
    return trainingRequest<UserTrainingProfile>('/profile', {
      method: 'PUT',
      body: patch,
      authUid,
    });
  },

  async listSingleChoiceSets(
    filter?: {
      cefrLevel?: TrainingCefrLevel;
      progressStatus?: TrainingProgressStatus;
    },
    authUid?: string
  ): Promise<SingleChoiceSetSummary[]> {
    try {
      const data = await trainingRequest<{ items: SingleChoiceSetSummary[] }>(
        '/single-choice/sets',
        {
          query: {
            cefrLevel: filter?.cefrLevel,
            progressStatus: filter?.progressStatus,
          },
          authUid,
        }
      );
      return Array.isArray(data?.items) ? data.items : [];
    } catch {
      return buildFallbackSingleChoiceSets()
        .filter((s) => !filter?.cefrLevel || s.cefrLevel === filter.cefrLevel)
        .filter((s) => !filter?.progressStatus || s.progress.status === filter.progressStatus);
    }
  },

  async getSingleChoiceSet(setId: string, authUid?: string): Promise<SingleChoiceSetDetail | null> {
    try {
      return await trainingRequest<SingleChoiceSetDetail>(
        `/single-choice/sets/${encodeURIComponent(setId)}`,
        { authUid }
      );
    } catch {
      return buildFallbackSingleChoiceSets().find((s) => s.setId === setId) ?? null;
    }
  },

  async resetSessionProgress(
    targetType: TrainingProgressTargetType,
    targetId: string,
    authUid?: string
  ): Promise<TrainingSessionProgress> {
    return trainingRequest<TrainingSessionProgress>(
      `/progress/${encodeURIComponent(targetType)}/${encodeURIComponent(targetId)}/reset`,
      { method: 'POST', body: {}, authUid }
    );
  },

  async listClozePassages(filter?: {
    grade?: TrainingGrade;
    genre?: ClozeGenre;
    cefrLevel?: TrainingCefrLevel;
    progressStatus?: TrainingProgressStatus;
  }, authUid?: string): Promise<ClozePassageWithProgress[]> {
    try {
      const data = await trainingRequest<{ items: ClozePassageWithProgress[] }>('/passages', {
        query: {
          grade: filter?.grade,
          genre: filter?.genre,
          cefrLevel: filter?.cefrLevel,
          progressStatus: filter?.progressStatus,
        },
        authUid,
      });
      return Array.isArray(data?.items)
        ? data.items.map((p) => ({
            ...p,
            cefrLevel: p.cefrLevel || (p.grade === 'H3' ? 'B2' : 'B1'),
            setCode: p.setCode ?? null,
            progress: p.progress || emptyTrainingProgress('cloze_passage', p.id, p.blanks.length),
          }))
        : [];
    } catch {
      return trainingRepository
        .getClozePassages(filter)
        .map((p, idx) => ({
          ...p,
          cefrLevel: (p.grade === 'H3' ? 'B2' : 'B1') as TrainingCefrLevel,
          setCode: `CLZ-${p.grade === 'H3' ? 'B2' : 'B1'}-0${idx + 1}`,
          progress: emptyTrainingProgress('cloze_passage', p.id, p.blanks.length),
        }))
        .filter((p) => !filter?.cefrLevel || p.cefrLevel === filter.cefrLevel)
        .filter((p) => !filter?.progressStatus || p.progress.status === filter.progressStatus);
    }
  },

  async getClozePassage(id: string): Promise<ClozePassage | null> {
    try {
      return await trainingRequest<ClozePassage>(`/passages/${encodeURIComponent(id)}`);
    } catch {
      return trainingRepository.getClozePassageById(id);
    }
  },

  async saveClozePassage(
    passage: ClozePassage,
    authUid?: string
  ): Promise<{ passage: ClozePassage; created: boolean }> {
    return trainingRequest<{ passage: ClozePassage; created: boolean }>('/passages', {
      method: 'POST',
      body: passage,
      authUid,
    });
  },

  async listSingleChoiceItems(filter?: {
    grade?: TrainingGrade;
    knowledge?: KnowledgeCode;
  }): Promise<SingleChoiceItem[]> {
    try {
      const data = await trainingRequest<{ items: SingleChoiceItem[] }>('/single-choice', {
        query: {
          grade: filter?.grade,
          knowledge: filter?.knowledge,
        },
      });
      return Array.isArray(data?.items) ? data.items : [];
    } catch {
      return trainingRepository.getSingleChoiceItems(
        filter?.grade ? { grade: filter.grade } : undefined
      );
    }
  },

  async recordAttempt(
    input: TrainingAttemptInput,
    authUid?: string
  ): Promise<TrainingAttemptResponse> {
    return trainingRequest<TrainingAttemptResponse>('/attempts', {
      method: 'POST',
      body: input,
      authUid,
    });
  },

  async getDiagnosis(
    filter?: { grade?: TrainingGrade },
    authUid?: string
  ): Promise<TrainingDiagnosisResponse> {
    return trainingRequest<TrainingDiagnosisResponse>('/diagnosis', {
      query: { grade: filter?.grade },
      authUid,
    });
  },

  async getDueSrsCards(
    includeUpcoming = true,
    authUid?: string
  ): Promise<TrainingSrsDueResponse> {
    return trainingRequest<TrainingSrsDueResponse>('/srs/due', {
      query: { includeUpcoming: includeUpcoming ? 'true' : 'false' },
      authUid,
    });
  },

  async reviewSrsCard(
    cardKey: string,
    result: 'correct' | 'wrong',
    authUid?: string
  ): Promise<TrainingSrsCard> {
    return trainingRequest<TrainingSrsCard>(`/srs/${encodeURIComponent(cardKey)}/review`, {
      method: 'POST',
      body: { result },
      authUid,
    });
  },

  async deferSrsCard(cardKey: string, authUid?: string): Promise<TrainingSrsCard> {
    return trainingRequest<TrainingSrsCard>(`/srs/${encodeURIComponent(cardKey)}/defer`, {
      method: 'POST',
      body: {},
      authUid,
    });
  },
};
