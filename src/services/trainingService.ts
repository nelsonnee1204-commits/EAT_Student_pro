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

export const trainingService = {
  async listClozePassages(filter?: {
    grade?: TrainingGrade;
    genre?: ClozeGenre;
  }): Promise<ClozePassage[]> {
    try {
      const data = await trainingRequest<{ items: ClozePassage[] }>('/passages', {
        query: {
          grade: filter?.grade,
          genre: filter?.genre,
        },
      });
      return Array.isArray(data?.items) ? data.items : [];
    } catch {
      return trainingRepository.getClozePassages(filter);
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
