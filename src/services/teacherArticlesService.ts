/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import {
  ArticleCourseRef,
  ArticleDetail,
  ArticleLifecycleStatus,
  ArticleListItem,
  ArticleListQuery,
  ArticleListResponse,
  ArticleMetadataInput,
  CorrectAndPublishInput,
  ImportEightResourcesInput,
  PublishedPackageResponse,
} from '../types/workbench';
import { defaultApiClient, EatApiClient } from './apiClient';

import type { TeacherArticleTranslationFields } from '../contracts/backend/apiContracts';
import { validateArticleAST, validateSentenceTranslations } from '../contracts/backend/contentSchema';

function toNullableNumber(val: unknown): number | null {
  if (val === null || val === undefined || val === '') return null;
  const n = Number(val);
  return Number.isFinite(n) ? n : null;
}

function toStringArray(val: unknown): string[] {
  if (Array.isArray(val)) {
    return val.map((item) => String(item).trim()).filter(Boolean);
  }
  return [];
}

function normalizeStatus(val: unknown): ArticleLifecycleStatus {
  const s = String(val || 'draft').toLowerCase();
  if (s === 'reviewed') return 'reviewed';
  if (s === 'published') return 'published';
  return 'draft';
}

function isNonEmptyObject(val: unknown): val is Record<string, unknown> {
  return Boolean(val && typeof val === 'object' && !Array.isArray(val) && Object.keys(val).length > 0);
}

function normalizeArrayPayload<T = unknown>(val: unknown, nestedKey?: string): T[] {
  if (Array.isArray(val)) return val as T[];
  if (val && typeof val === 'object' && nestedKey && Array.isArray((val as Record<string, unknown>)[nestedKey])) {
    return (val as Record<string, unknown>)[nestedKey] as T[];
  }
  return [];
}

function normalizeVocabArrayPayload(val: unknown): ArticleDetail['vocabDictionary'] {
  if (Array.isArray(val)) return val as ArticleDetail['vocabDictionary'];
  if (val && typeof val === 'object') {
    const obj = val as Record<string, unknown>;
    if (Array.isArray(obj.items)) return obj.items as ArticleDetail['vocabDictionary'];
    return Object.entries(obj)
      .filter(([, entry]) => Boolean(entry && typeof entry === 'object'))
      .map(([key, entry]) => ({ id: key, ...(entry as Record<string, unknown>) })) as ArticleDetail['vocabDictionary'];
  }
  return [];
}

function toVocabRecordForImport(val: unknown): unknown {
  if (Array.isArray(val)) {
    const record: Record<string, unknown> = {};
    for (const item of val) {
      if (!item || typeof item !== 'object') continue;
      const obj = item as Record<string, unknown>;
      const rawId = typeof obj.id === 'string' && obj.id.trim() ? obj.id.trim() : '';
      const rawWord = typeof obj.word === 'string' && obj.word.trim() ? obj.word.trim() : '';
      const key =
        rawId ||
        (rawWord
          ? `voc_${rawWord.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '')}`
          : '');
      if (key) {
        record[key] = rawId ? obj : { id: key, ...obj };
      }
    }
    return record;
  }
  if (val && typeof val === 'object') {
    const obj = val as Record<string, unknown>;
    if (Array.isArray(obj.items)) {
      return toVocabRecordForImport(obj.items);
    }
  }
  return val;
}

function unwrapArrayForCorrectAndPublish(val: unknown, nestedKey: string): unknown {
  if (Array.isArray(val)) return val;
  if (val && typeof val === 'object') {
    const nested = (val as Record<string, unknown>)[nestedKey];
    if (Array.isArray(nested)) return nested;
  }
  return val;
}

export function normalizeArticleListItem(raw: Record<string, unknown>): ArticleListItem {
  const articleId = String(raw.articleId ?? raw.article_id ?? raw.id ?? '');
  return {
    articleId,
    title: String(raw.title ?? articleId),
    status: normalizeStatus(raw.status ?? raw.article_status),
    difficulty: (raw.difficulty ?? raw.difficulty_code ?? null) as string | null,
    category: raw.category !== undefined && raw.category !== null ? String(raw.category) : null,
    tags: toStringArray(raw.tags),
    description: raw.description !== undefined && raw.description !== null ? String(raw.description) : null,
    revision: Number(raw.revision ?? 1),
    hasAudio: Boolean(raw.hasAudio ?? raw.has_audio),
    courseCount: Number(raw.courseCount ?? raw.course_count ?? 0),
    updatedAt: raw.updatedAt ? String(raw.updatedAt) : raw.updated_at ? String(raw.updated_at) : null,
  };
}

export function normalizeArticleDetail(raw: Record<string, unknown>): ArticleDetail {
  const articleId = String(raw.article_id ?? raw.articleId ?? raw.id ?? '');
  const astRaw = isNonEmptyObject(raw.article_ast ?? raw.articleAst)
    ? ((raw.article_ast ?? raw.articleAst) as Record<string, unknown>)
    : null;
  const ast = validateArticleAST(astRaw);
  const rawTranslations = raw.sentenceTranslations ?? raw.sentence_translations;
  const translations = ast.success ? validateSentenceTranslations(rawTranslations, ast.data) : undefined;
  const timelineRaw = isNonEmptyObject(raw.audio_timeline ?? raw.audioTimeline)
    ? ((raw.audio_timeline ?? raw.audioTimeline) as Record<string, unknown>)
    : null;
  const structureRaw = isNonEmptyObject(raw.structure_mindmap ?? raw.structureMindmap ?? raw.structure)
    ? ((raw.structure_mindmap ?? raw.structureMindmap ?? raw.structure) as Record<string, unknown>)
    : null;

  const audioObjectKey =
    typeof raw.audio_object_key === 'string'
      ? raw.audio_object_key
      : typeof raw.audioObjectKey === 'string'
      ? raw.audioObjectKey
      : typeof timelineRaw?.audioObjectKey === 'string'
      ? (timelineRaw.audioObjectKey as string)
      : null;

  const packageObjectKey =
    typeof raw.package_object_key === 'string'
      ? raw.package_object_key
      : typeof raw.packageObjectKey === 'string'
      ? raw.packageObjectKey
      : null;

  const coursesRaw = Array.isArray(raw.courses) ? (raw.courses as Record<string, unknown>[]) : [];
  const courses: ArticleCourseRef[] = coursesRaw.map((c) => ({
    courseId: String(c.courseId ?? c.course_id ?? c.id ?? ''),
    courseTitle: String(c.courseTitle ?? c.course_title ?? c.title ?? c.courseId ?? ''),
    orderIndex: Number(c.orderIndex ?? c.order_index ?? 0),
    stage: c.stage !== undefined && c.stage !== null ? String(c.stage) : null,
    isRequired: c.isRequired !== undefined ? Boolean(c.isRequired) : c.is_required !== undefined ? Boolean(c.is_required) : true,
  }));

  const resolvedTitle =
    typeof raw.title === 'string' && raw.title.trim()
      ? raw.title
      : typeof astRaw?.title === 'string' && astRaw.title.trim()
      ? (astRaw.title as string)
      : articleId;

  return {
    articleId,
    title: resolvedTitle,
    status: normalizeStatus(raw.article_status ?? raw.status),
    difficulty: (raw.difficulty_code ?? raw.difficulty ?? null) as string | null,
    category: raw.category !== undefined && raw.category !== null ? String(raw.category) : null,
    tags: toStringArray(raw.tags),
    description: raw.description !== undefined && raw.description !== null ? String(raw.description) : null,
    revision: Number(raw.revision ?? 1),
    publishVersion: toNullableNumber(raw.publish_version ?? raw.publishVersion),
    schemaVersion: raw.schema_version ? String(raw.schema_version) : raw.schemaVersion ? String(raw.schemaVersion) : null,
    audioObjectKey,
    packageObjectKey,
    hasAudio: Boolean(audioObjectKey || raw.hasAudio),
    updatedAt: raw.updated_at ? String(raw.updated_at) : raw.updatedAt ? String(raw.updatedAt) : null,
    publishedAt: raw.published_at ? String(raw.published_at) : raw.publishedAt ? String(raw.publishedAt) : null,
    courses,
    articleAst: astRaw as unknown as ArticleDetail['articleAst'],
    sentenceTranslations: translations?.success ? translations.data : null,
    structureMindmap: structureRaw as unknown as ArticleDetail['structureMindmap'],
    vocabDictionary: normalizeVocabArrayPayload(raw.vocab_dictionary ?? raw.vocabDictionary),
    difficultSentences: normalizeArrayPayload(raw.difficult_sentences ?? raw.difficultSentences, 'items'),
    patterns: normalizeArrayPayload(raw.patterns, 'patterns'),
    clozeExercises: normalizeArrayPayload(raw.cloze_exercises ?? raw.clozeExercises, 'items'),
    readingQuiz: normalizeArrayPayload(raw.reading_quiz ?? raw.readingQuiz, 'items'),
    audioTimeline: timelineRaw as unknown as ArticleDetail['audioTimeline'],
    rawServerPayload: raw,
  };
}

export function createTeacherArticlesService(api: EatApiClient = defaultApiClient) {
  const list = async (query: ArticleListQuery = {}): Promise<ArticleListResponse> => {
    const data = await api.request<{
      items?: Record<string, unknown>[];
      total?: number | string;
      page?: number | string;
      pageSize?: number | string;
    }>('/api/teacher/catalog/articles', {
      method: 'GET',
      query: {
        search: query.search?.trim() || undefined,
        difficulty: query.difficulty?.trim() || undefined,
        category: query.category?.trim() || undefined,
        tag: query.tag?.trim() || undefined,
        status: query.status || undefined,
        page: query.page ?? 1,
        pageSize: query.pageSize ?? 20,
      },
    });
    const rawItems = Array.isArray(data?.items) ? data.items : [];
    return {
      items: rawItems.map(normalizeArticleListItem),
      total: Number(data?.total ?? rawItems.length),
      page: Number(data?.page ?? query.page ?? 1),
      pageSize: Number(data?.pageSize ?? query.pageSize ?? 20),
    };
  };

  const get = async (articleId: string): Promise<ArticleDetail> => {
    const raw = await api.request<Record<string, unknown>>(
      `/api/teacher/catalog/articles/${encodeURIComponent(articleId)}`,
      { method: 'GET' }
    );
    return normalizeArticleDetail(raw);
  };

  const create = async (payload: { id: string; title: string }): Promise<{ articleId: string }> => {
    const res = await api.request<{ articleId?: string; article_id?: string; id?: string }>(
      '/api/teacher/catalog/articles',
      {
        method: 'POST',
        body: { id: payload.id.trim(), title: payload.title.trim() },
      }
    );
    return { articleId: String(res?.articleId ?? res?.article_id ?? res?.id ?? payload.id) };
  };

  const saveMetadata = async (
    articleId: string,
    payload: ArticleMetadataInput
  ): Promise<{ revision: number }> => {
    const res = await api.request<{ revision: number | string }>(
      `/api/teacher/catalog/articles/${encodeURIComponent(articleId)}/metadata`,
      {
        method: 'PATCH',
        body: payload,
      }
    );
    return { revision: Number(res.revision) };
  };

  /**
   * Because POST /api/teacher/catalog/articles currently only accepts {id, title},
   * this helper chains create -> get(revision) -> saveMetadata when extra metadata is provided.
   */
  const createWithMetadata = async (payload: {
    id: string;
    title: string;
    description?: string;
    difficulty?: string;
    category?: string;
    tags?: string[];
  }): Promise<{ articleId: string; metadataSynced: boolean; metadataWarning?: string }> => {
    const created = await create({ id: payload.id, title: payload.title });
    const hasMeta =
      Boolean(payload.description?.trim()) ||
      Boolean(payload.difficulty?.trim()) ||
      Boolean(payload.category?.trim()) ||
      Boolean(payload.tags && payload.tags.length > 0);
    if (!hasMeta) {
      return { articleId: created.articleId, metadataSynced: true };
    }
    try {
      const fresh = await get(created.articleId);
      await saveMetadata(created.articleId, {
        expectedRevision: fresh.revision,
        description: payload.description?.trim() || null,
        difficulty: payload.difficulty?.trim() || null,
        category: payload.category?.trim() || null,
        tags: payload.tags || [],
      });
      return { articleId: created.articleId, metadataSynced: true };
    } catch (err) {
      return {
        articleId: created.articleId,
        metadataSynced: false,
        metadataWarning: err instanceof Error ? err.message : String(err),
      };
    }
  };

  const importDraft = async (payload: ImportEightResourcesInput): Promise<{ articleId: string; revision: number }> => {
    const normalizedPayload: ImportEightResourcesInput = {
      ...payload,
      vocabDictionary: toVocabRecordForImport(payload.vocabDictionary),
    };
    const res = await api.request<{ articleId?: string; article_id?: string; revision?: number | string }>(
      '/api/teacher/articles/import',
      {
        method: 'POST',
        body: normalizedPayload,
      }
    );
    return {
      articleId: String(res.articleId ?? res.article_id ?? ''),
      revision: Number(res.revision ?? 1),
    };
  };

  const saveDraft = async (
    articleId: string,
    payload: TeacherArticleTranslationFields & { expectedRevision: number; articleAst?: Record<string, unknown> }
  ): Promise<{ revision: number }> => {
    const res = await api.request<{ revision: number | string }>(
      `/api/teacher/articles/${encodeURIComponent(articleId)}/draft`,
      {
        method: 'PATCH',
        body: payload,
      }
    );
    return { revision: Number(res.revision) };
  };

  const saveTimeline = async (
    articleId: string,
    payload: { expectedRevision: number; timeline: Record<string, unknown> }
  ): Promise<{ revision: number }> => {
    const res = await api.request<{ revision: number | string }>(
      `/api/teacher/articles/${encodeURIComponent(articleId)}/audio-timeline/import`,
      {
        method: 'POST',
        body: payload,
      }
    );
    return { revision: Number(res.revision) };
  };

  const uploadAudio = async (
    articleId: string,
    payload: { expectedRevision: number; filename: string; base64: string }
  ): Promise<{ revision: number; audioObjectKey: string }> => {
    const res = await api.request<{ revision: number | string; audioObjectKey?: string; audio_object_key?: string }>(
      `/api/teacher/articles/${encodeURIComponent(articleId)}/audio/upload`,
      {
        method: 'POST',
        body: payload,
      }
    );
    return {
      revision: Number(res.revision),
      audioObjectKey: String(res.audioObjectKey ?? res.audio_object_key ?? ''),
    };
  };

  const review = async (
    articleId: string,
    expectedRevision: number
  ): Promise<{ revision: number }> => {
    const res = await api.request<{ revision: number | string }>(
      `/api/teacher/articles/${encodeURIComponent(articleId)}/submit-review`,
      {
        method: 'POST',
        body: { expectedRevision },
      }
    );
    return { revision: Number(res.revision) };
  };

  const returnDraft = async (
    articleId: string,
    expectedRevision: number
  ): Promise<{ revision: number }> => {
    const res = await api.request<{ revision: number | string }>(
      `/api/teacher/articles/${encodeURIComponent(articleId)}/return-draft`,
      {
        method: 'POST',
        body: { expectedRevision },
      }
    );
    return { revision: Number(res.revision) };
  };

  const publish = async (
    articleId: string,
    expectedRevision: number
  ): Promise<{ revision: number; publishVersion: number | null; raw: Record<string, unknown> }> => {
    const res = await api.request<Record<string, unknown>>(
      `/api/teacher/articles/${encodeURIComponent(articleId)}/publish`,
      {
        method: 'POST',
        body: { expectedRevision },
      }
    );
    return {
      revision: Number(res.revision),
      publishVersion: toNullableNumber(res.publishVersion ?? res.publish_version),
      raw: res,
    };
  };

  const correctAndPublish = async (
    articleId: string,
    payload: CorrectAndPublishInput
  ): Promise<{ revision: number; publishVersion: number | null; raw: Record<string, unknown> }> => {
    const normalizedPayload: Record<string, unknown> = { ...payload };
    if (payload.vocabDictionary !== undefined) {
      normalizedPayload.vocabDictionary = toVocabRecordForImport(payload.vocabDictionary);
    }
    if (payload.patterns !== undefined) {
      normalizedPayload.patterns = unwrapArrayForCorrectAndPublish(payload.patterns, 'patterns');
    }
    if (payload.difficultSentences !== undefined) {
      normalizedPayload.difficultSentences = unwrapArrayForCorrectAndPublish(payload.difficultSentences, 'items');
    }
    if (payload.clozeExercises !== undefined) {
      normalizedPayload.clozeExercises = unwrapArrayForCorrectAndPublish(payload.clozeExercises, 'items');
    }
    if (payload.readingQuiz !== undefined) {
      normalizedPayload.readingQuiz = unwrapArrayForCorrectAndPublish(payload.readingQuiz, 'items');
    }

    const res = await api.request<Record<string, unknown>>(
      `/api/teacher/articles/${encodeURIComponent(articleId)}/correct-and-publish`,
      {
        method: 'POST',
        body: normalizedPayload,
      }
    );
    return {
      revision: Number(res.revision),
      publishVersion: toNullableNumber(res.publishVersion ?? res.publish_version),
      raw: res,
    };
  };

  const getPublishedPackage = async (articleId: string): Promise<PublishedPackageResponse> => {
    return api.request<PublishedPackageResponse>(
      `/api/articles/${encodeURIComponent(articleId)}/package`,
      { method: 'GET' }
    );
  };

  return {
    list,
    get,
    create,
    createWithMetadata,
    saveMetadata,
    importDraft,
    saveDraft,
    saveTimeline,
    uploadAudio,
    review,
    returnDraft,
    publish,
    correctAndPublish,
    getPublishedPackage,
  };
}

export const teacherArticlesService = createTeacherArticlesService(defaultApiClient);
