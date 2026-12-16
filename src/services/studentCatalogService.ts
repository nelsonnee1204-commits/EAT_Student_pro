/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import {
  ArticleAST,
  AudioTimeline,
  ClozeItem,
  DifficultSentence,
  PatternItem,
  ReadingQuizItem,
  StructureData,
  VocabItem,
} from '../types/article';
import {
  ActiveArticleBundle,
  StudentCourseArticleItem,
  StudentCourseItem,
} from '../types/console';
import { defaultApiClient, EatApiClient } from './apiClient';
import { computeSha256Hex } from '../utils/workbenchExport';
import { articleCacheKey, readArticleCache, writeArticleCache } from './articleCache';
import { cloudDictService } from './cloudDictService';
import type { ArticlePackageDocument } from '../contracts/backend/apiContracts';
import { validateSentenceTranslations } from '../contracts/backend/contentSchema';
import type { ArticleCacheEntry, ArticleCacheScope } from './articleCache';

function normalizeCourse(raw: Record<string, unknown>): StudentCourseItem {
  return {
    id: String(raw.id ?? raw.courseId ?? raw.course_id ?? ''),
    title: String(raw.title ?? ''),
    subtitle: raw.subtitle !== undefined && raw.subtitle !== null ? String(raw.subtitle) : null,
    description: raw.description !== undefined && raw.description !== null ? String(raw.description) : null,
    gradeLevel: raw.gradeLevel ? String(raw.gradeLevel) : raw.grade_level ? String(raw.grade_level) : null,
    level: raw.level ? String(raw.level) : null,
    articleCount: Number(raw.articleCount ?? raw.article_count ?? 0),
    updatedAt: raw.updatedAt ? String(raw.updatedAt) : raw.updated_at ? String(raw.updated_at) : null,
  };
}

function normalizeCourseArticle(raw: Record<string, unknown>): StudentCourseArticleItem {
  const pubVerRaw = raw.publishVersion ?? raw.publish_version;
  const pubVer = pubVerRaw !== null && pubVerRaw !== undefined && pubVerRaw !== '' ? Number(pubVerRaw) : null;
  return {
    articleId: String(raw.articleId ?? raw.article_id ?? raw.id ?? ''),
    title: String(raw.title ?? raw.articleId ?? ''),
    subtitle: raw.subtitle !== undefined && raw.subtitle !== null ? String(raw.subtitle) : null,
    description: raw.description !== undefined && raw.description !== null ? String(raw.description) : null,
    difficulty: (raw.difficulty ?? raw.difficulty_code ?? null) as string | null,
    category: raw.category !== undefined && raw.category !== null ? String(raw.category) : null,
    orderIndex: Number(raw.orderIndex ?? raw.order_index ?? 0),
    stage: raw.stage !== undefined && raw.stage !== null ? String(raw.stage) : null,
    isRequired:
      raw.isRequired !== undefined
        ? Boolean(raw.isRequired)
        : raw.is_required !== undefined
        ? Boolean(raw.is_required)
        : true,
    publishVersion: Number.isFinite(pubVer) ? pubVer : null,
    hasAudio: Boolean(raw.hasAudio ?? raw.has_audio ?? raw.audioUrl),
    packageEndpoint: raw.packageEndpoint ? String(raw.packageEndpoint) : null,
  };
}

function normalizeVocabRecord(raw: unknown): Record<string, VocabItem> {
  if (!raw) return {};
  if (Array.isArray(raw)) {
    const out: Record<string, VocabItem> = {};
    (raw as VocabItem[]).forEach((item) => {
      if (item && item.id) out[item.id] = item;
    });
    return out;
  }
  if (typeof raw === 'object') {
    const obj = raw as Record<string, unknown>;
    if (Array.isArray(obj.items)) {
      return normalizeVocabRecord(obj.items);
    }
    return obj as unknown as Record<string, VocabItem>;
  }
  return {};
}

function normalizeArray<T>(raw: unknown, nestedKey?: string): T[] {
  if (Array.isArray(raw)) return raw as T[];
  if (raw && typeof raw === 'object' && nestedKey && Array.isArray((raw as Record<string, unknown>)[nestedKey])) {
    return (raw as Record<string, unknown>)[nestedKey] as T[];
  }
  return [];
}

function resolveResourceUrl(rawUrl: string, apiBaseUrl: string): URL {
  const url = new URL(rawUrl, apiBaseUrl + '/');
  if (url.protocol !== 'https:' || url.username || url.password) {
    throw new Error('Backend 返回的教案或音轨地址必须使用 HTTPS。');
  }
  return url;
}

async function fetchOssBytes(url: URL, signal?: AbortSignal): Promise<ArrayBuffer> {
  try {
    const response = await fetch(url, { redirect: 'error', signal });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    return await response.arrayBuffer();
  } catch (error) {
    signal?.throwIfAborted();
    const details = error instanceof Error ? error.message : String(error);
    throw new Error(`无法下载 OSS 资源 (${url.origin}${url.pathname})：${details}。请检查签名和当前预览来源的 OSS CORS。`);
  }
}

async function downloadPackage(url: URL, sha256: string, signal?: AbortSignal): Promise<ArrayBuffer> {
  const downloaded = await fetchOssBytes(url, signal);
  const bytes = new Uint8Array(downloaded);
  let plain = downloaded;
  if (bytes[0] === 0x1f && bytes[1] === 0x8b) {
    if (typeof DecompressionStream === 'undefined') throw new Error('当前浏览器不支持 gzip 教案解压。');
    plain = await new Response(
      new Blob([downloaded]).stream().pipeThrough(new DecompressionStream('gzip'))
    ).arrayBuffer();
  }
  if (await computeSha256Hex(plain) !== sha256) throw new Error('教学包 SHA-256 校验失败，请重试。');
  return plain;
}

function readArticleAst(value: unknown, articleId: string): ArticleAST {
  const ast = value as ArticleAST | undefined;
  if (!ast || ast.articleId !== articleId || typeof ast.title !== 'string' || !Array.isArray(ast.content) ||
    !ast.content.every(paragraph => paragraph && typeof paragraph.id === 'string' && Array.isArray(paragraph.content) &&
      paragraph.content.every(sentence => sentence && typeof sentence.id === 'string' && Array.isArray(sentence.content) &&
        sentence.content.every(chunk => chunk && typeof chunk.text === 'string')))) {
    throw new Error('正文结构与当前文章不一致。');
  }
  return ast;
}

function toArticleBundle(
  packageBytes: ArrayBuffer,
  scope: ArticleCacheScope,
  audioSha256: string,
  course: { courseId: string | null; courseTitle: string | null }
): Omit<ActiveArticleBundle, 'audioUrl'> {
  const document = JSON.parse(new TextDecoder().decode(packageBytes)) as (Partial<ArticlePackageDocument> & Record<string, unknown>) | null;
  if (!document || document.articleId !== scope.articleId || Number(document.publishVersion) !== scope.publishVersion) {
    throw new Error('OSS 教案包与当前文章发布版本不一致。');
  }
  const articleAST = readArticleAst(document.articleAst ?? document.article_ast, scope.articleId);
  const audioTimeline = (document.audioTimeline ?? document.audio_timeline) as AudioTimeline | undefined;
  if (!audioTimeline || audioTimeline.articleId !== scope.articleId ||
    audioTimeline.audioSha256?.toLowerCase() !== audioSha256 || !Number.isInteger(audioTimeline.durationMs) ||
    audioTimeline.durationMs <= 0 || !Array.isArray(audioTimeline.cues) ||
    !audioTimeline.cues.every(cue => cue && typeof cue.sentenceId === 'string' &&
      typeof cue.startMs === 'number' && Number.isInteger(cue.startMs) && cue.startMs >= 0 &&
      typeof cue.endMs === 'number' && Number.isInteger(cue.endMs) &&
      cue.endMs > cue.startMs && cue.endMs <= audioTimeline.durationMs)) {
    throw new Error('音轨版本或审核时间轴与教案不一致。');
  }

  const translations = document.sentenceTranslations === undefined
    ? undefined
    : validateSentenceTranslations(document.sentenceTranslations, articleAST);
  if (translations && !translations.success) {
    throw new Error('逐句译文与当前教案正文不一致。');
  }

  const structureData = (document.structureMindmap ?? document.structure_mindmap ?? document.structure ?? {
    schemaVersion: '1.0',
    resourceId: `struct_${scope.articleId}`,
    articleVersionId: articleAST.articleVersionId || 'v1',
    type: 'structure_mindmap',
    label: articleAST.title,
    root: { id: 'root', role: 'thesis', label: articleAST.title, children: [] },
  }) as StructureData;

  return {
    articleId: scope.articleId,
    title: articleAST.title,
    ...course,
    publishVersion: scope.publishVersion,
    source: 'backend',
    articleAST,
    ...(translations?.success ? { sentenceTranslations: translations.data } : {}),
    structureData,
    patterns: normalizeArray<PatternItem>(document.patterns, 'patterns'),
    difficultSentences: normalizeArray<DifficultSentence>(document.difficultSentences ?? document.difficult_sentences, 'items'),
    vocabDictionary: normalizeVocabRecord(document.vocabDictionary ?? document.vocab_dictionary),
    audioTimeline,
    clozeExercises: normalizeArray<ClozeItem>(document.clozeExercises ?? document.cloze_exercises, 'items'),
    readingQuiz: normalizeArray<ReadingQuizItem>(document.readingQuiz ?? document.reading_quiz, 'items'),
  };
}

export function createStudentCatalogService(api: EatApiClient = defaultApiClient) {
  let temporaryCache: { key: string; entry: ArticleCacheEntry } | undefined;

  const listCourses = async (): Promise<StudentCourseItem[]> => {
    const raw = await api.request<Record<string, unknown>[] | { items?: Record<string, unknown>[] }>(
      '/api/courses',
      { method: 'GET' }
    );
    const arr = Array.isArray(raw) ? raw : Array.isArray(raw?.items) ? raw.items : [];
    return arr.map(normalizeCourse);
  };

  const listCourseArticles = async (courseId: string): Promise<StudentCourseArticleItem[]> => {
    const raw = await api.request<Record<string, unknown>[] | { items?: Record<string, unknown>[] }>(
      `/api/courses/${encodeURIComponent(courseId)}/articles`,
      { method: 'GET' }
    );
    const arr = Array.isArray(raw) ? raw : Array.isArray(raw?.items) ? raw.items : [];
    return arr.map(normalizeCourseArticle).sort((a, b) => a.orderIndex - b.orderIndex);
  };

  const loadArticleForLearning = async ({
    articleId, courseId, courseTitle, publishVersion, onPhaseChange, signal,
  }: {
    articleId: string;
    courseId: string | null;
    courseTitle: string | null;
    publishVersion: number | null;
    onPhaseChange?: (phase: 'checking_cache' | 'fetching_descriptor' | 'downloading_assets' | 'verifying') => void;
    signal?: AbortSignal;
  }): Promise<ActiveArticleBundle> => {
    if (publishVersion == null || !Number.isSafeInteger(publishVersion) || publishVersion < 1) {
      throw new Error('文章缺少有效发布版本，请刷新课程目录后重试。');
    }

    const scope = { baseUrl: api.getBaseUrl(), authUid: api.getAuthUid(), articleId, publishVersion };
    if (!scope.authUid) throw new Error('请先登录 Backend。');
    const key = articleCacheKey(scope);
    const course = { courseId, courseTitle };
    const verifyScope = () => {
      signal?.throwIfAborted();
      if (api.getBaseUrl() !== scope.baseUrl || api.getAuthUid() !== scope.authUid) {
        throw new Error('Backend 或登录身份已更改，请重新打开文章。');
      }
    };
    verifyScope();

    onPhaseChange?.('checking_cache');
    const cached = temporaryCache?.key === key ? temporaryCache.entry : await readArticleCache(key);
    verifyScope();
    if (cached) {
      let bundle: Omit<ActiveArticleBundle, 'audioUrl'> | undefined;
      try {
        bundle = toArticleBundle(cached.packageBytes, scope, cached.audioSha256, course);
      } catch {
        // A previously stored resource that no longer passes verification is treated as a miss.
      }
      if (bundle) {
        void cloudDictService.prewarmArticleVocabAudio(bundle.vocabDictionary);
        return { ...bundle, audioUrl: URL.createObjectURL(cached.audio) };
      }
    }

    // Cache miss: go straight to signed package descriptor -> parallel OSS download (no redundant /ast round-trip).
    onPhaseChange?.('fetching_descriptor');
    const path = `/api/articles/${encodeURIComponent(articleId)}`;
    const descriptor = await api.request<{
      articleId?: string;
      publishVersion?: number;
      manifest?: { publishVersion?: number };
      packageUrl?: string;
      package?: { url?: string; sha256?: string };
      audio?: { url?: string; sha256?: string };
    }>(`${path}/package`, { signal });
    verifyScope();
    if (descriptor.articleId !== articleId || Number(descriptor.publishVersion ?? descriptor.manifest?.publishVersion) !== publishVersion) {
      throw new Error('教案发布版本已变化，请刷新课程目录后重新打开文章。');
    }
    const packageUrl = descriptor.package?.url || descriptor.packageUrl;
    const packageSha256 = descriptor.package?.sha256?.toLowerCase();
    const audioUrl = descriptor.audio?.url;
    const audioSha256 = descriptor.audio?.sha256?.toLowerCase();
    if (!packageUrl || !packageSha256 || !audioUrl || !audioSha256) {
      throw new Error('Backend 返回的教案包或音轨签名信息不完整。');
    }

    onPhaseChange?.('downloading_assets');
    const [packageBytes, audioBytes] = await Promise.all([
      downloadPackage(resolveResourceUrl(packageUrl, scope.baseUrl), packageSha256, signal),
      fetchOssBytes(resolveResourceUrl(audioUrl, scope.baseUrl), signal),
    ]);
    verifyScope();
    onPhaseChange?.('verifying');
    const bundle = toArticleBundle(packageBytes, scope, audioSha256, course);
    if (await computeSha256Hex(audioBytes) !== audioSha256) {
      throw new Error('原声音轨 SHA-256 校验失败，请重试。');
    }
    verifyScope();

    const audio = new Blob([audioBytes], { type: 'audio/mp4' });
    const entry = { packageBytes, packageSha256, audio, audioSha256 };
    const persisted = await writeArticleCache(key, entry);
    verifyScope();
    temporaryCache = persisted ? undefined : { key, entry };
    void cloudDictService.prewarmArticleVocabAudio(bundle.vocabDictionary);
    return { ...bundle, audioUrl: URL.createObjectURL(audio) };
  };

  return {
    listCourses,
    listCourseArticles,
    loadArticleForLearning,
  };
}

export const studentCatalogService = createStudentCatalogService(defaultApiClient);
