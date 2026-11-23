/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import {
  ArticleLifecycleStatus,
  CourseArticleLink,
  CourseCreateInput,
  CourseItem,
  CourseSaveInput,
} from '../types/workbench';
import { defaultApiClient, EatApiClient, EatApiError } from './apiClient';

function normalizeCourse(raw: Record<string, unknown>): CourseItem {
  return {
    id: String(raw.id ?? raw.courseId ?? raw.course_id ?? ''),
    title: String(raw.title ?? ''),
    subtitle: raw.subtitle !== undefined && raw.subtitle !== null ? String(raw.subtitle) : null,
    description: raw.description !== undefined && raw.description !== null ? String(raw.description) : null,
    gradeLevel: raw.gradeLevel ? String(raw.gradeLevel) : raw.grade_level ? String(raw.grade_level) : null,
    level: raw.level ? String(raw.level) : null,
    updatedAt: raw.updatedAt ? String(raw.updatedAt) : raw.updated_at ? String(raw.updated_at) : null,
    articleCount: Number(raw.articleCount ?? raw.article_count ?? 0),
  };
}

function normalizeCourseArticle(raw: Record<string, unknown>): CourseArticleLink {
  const rawStatus = String(raw.status ?? raw.article_status ?? 'draft').toLowerCase();
  const status: ArticleLifecycleStatus | string =
    rawStatus === 'published' || rawStatus === 'reviewed' || rawStatus === 'draft' ? rawStatus : rawStatus;
  return {
    articleId: String(raw.articleId ?? raw.article_id ?? raw.id ?? ''),
    title: String(raw.title ?? raw.articleId ?? ''),
    status,
    orderIndex: Number(raw.orderIndex ?? raw.order_index ?? 0),
    stage: raw.stage !== undefined && raw.stage !== null ? String(raw.stage) : null,
    isRequired:
      raw.isRequired !== undefined
        ? Boolean(raw.isRequired)
        : raw.is_required !== undefined
        ? Boolean(raw.is_required)
        : true,
    difficulty: (raw.difficulty ?? raw.difficulty_code ?? null) as string | null,
    category: raw.category !== undefined && raw.category !== null ? String(raw.category) : null,
    hasAudio: raw.hasAudio !== undefined ? Boolean(raw.hasAudio) : raw.has_audio !== undefined ? Boolean(raw.has_audio) : undefined,
  };
}

export function createTeacherCoursesService(api: EatApiClient = defaultApiClient) {
  const list = async (): Promise<CourseItem[]> => {
    const raw = await api.request<Record<string, unknown>[] | { items?: Record<string, unknown>[] }>(
      '/api/teacher/courses',
      { method: 'GET' }
    );
    const arr = Array.isArray(raw) ? raw : Array.isArray(raw?.items) ? raw.items : [];
    return arr.map(normalizeCourse);
  };

  const create = async (payload: CourseCreateInput): Promise<{ id: string; title: string }> => {
    const body: Record<string, unknown> = {
      id: payload.id.trim(),
      title: payload.title.trim(),
    };
    if (payload.subtitle?.trim()) body.subtitle = payload.subtitle.trim();
    if (payload.description?.trim()) body.description = payload.description.trim();
    if (payload.gradeLevel?.trim()) body.gradeLevel = payload.gradeLevel.trim();
    if (payload.level?.trim()) body.level = payload.level.trim();

    const res = await api.request<{ id?: string; title?: string }>('/api/teacher/courses', {
      method: 'POST',
      body,
    });
    return {
      id: String(res?.id ?? payload.id),
      title: String(res?.title ?? payload.title),
    };
  };

  const save = async (courseId: string, payload: CourseSaveInput): Promise<{ id: string }> => {
    const res = await api.request<{ id?: string }>(
      `/api/teacher/catalog/courses/${encodeURIComponent(courseId)}`,
      {
        method: 'PATCH',
        body: {
          title: payload.title.trim(),
          description: payload.description !== null && payload.description !== undefined ? payload.description : null,
          expectedUpdatedAt: payload.expectedUpdatedAt,
        },
      }
    );
    return { id: String(res?.id ?? courseId) };
  };

  const articles = async (courseId: string): Promise<CourseArticleLink[]> => {
    const raw = await api.request<Record<string, unknown>[] | { items?: Record<string, unknown>[] }>(
      `/api/teacher/catalog/courses/${encodeURIComponent(courseId)}/articles`,
      { method: 'GET' }
    );
    const arr = Array.isArray(raw) ? raw : Array.isArray(raw?.items) ? raw.items : [];
    return arr.map(normalizeCourseArticle).sort((a, b) => a.orderIndex - b.orderIndex);
  };

  /**
   * Doc 1 §5: associate upsert defaults orderIndex=0, stage=null, isRequired=true.
   * Caller must pass full {articleId, orderIndex, stage, isRequired} to avoid overwriting current attributes.
   */
  const associate = async (
    courseId: string,
    payload: {
      articleId: string;
      orderIndex: number;
      stage: string | null;
      isRequired: boolean;
    }
  ): Promise<unknown> => {
    return api.request(`/api/teacher/courses/${encodeURIComponent(courseId)}/articles`, {
      method: 'POST',
      body: {
        articleId: payload.articleId,
        orderIndex: payload.orderIndex,
        stage: payload.stage && payload.stage.trim() ? payload.stage.trim() : null,
        isRequired: payload.isRequired,
      },
    });
  };

  const remove = async (courseId: string, articleId: string): Promise<{ ok: boolean }> => {
    const link = `/courses/${encodeURIComponent(courseId)}/articles/${encodeURIComponent(articleId)}`;
    let res: { ok?: boolean };
    try {
      res = await api.request('/api/teacher/catalog' + link, { method: 'DELETE' });
    } catch (error) {
      if (!(error instanceof EatApiError) || error.status !== 404 || !error.rawBody.includes('Cannot DELETE')) throw error;
      // Some deployed Backend revisions expose this endpoint without /catalog.
      res = await api.request('/api/teacher' + link, { method: 'DELETE' });
    }
    return { ok: Boolean(res?.ok ?? true) };
  };

  /**
   * Because Doc 1 §5 notes there is no batch reorder transaction endpoint yet,
   * we sequentially update affected items passing all fields intact.
   */
  const swapOrder = async (
    courseId: string,
    first: CourseArticleLink,
    second: CourseArticleLink
  ): Promise<void> => {
    const firstOrder = second.orderIndex;
    const secondOrder = first.orderIndex === second.orderIndex ? first.orderIndex + 1 : first.orderIndex;
    await associate(courseId, {
      articleId: first.articleId,
      orderIndex: firstOrder,
      stage: first.stage,
      isRequired: first.isRequired,
    });
    await associate(courseId, {
      articleId: second.articleId,
      orderIndex: secondOrder,
      stage: second.stage,
      isRequired: second.isRequired,
    });
  };

  return {
    list,
    create,
    save,
    articles,
    associate,
    remove,
    swapOrder,
  };
}

export const teacherCoursesService = createTeacherCoursesService(defaultApiClient);
