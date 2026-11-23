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

async function fetchOssBytes(url: URL): Promise<ArrayBuffer> {
  try {
    const response = await fetch(url, { redirect: 'error' });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    return await response.arrayBuffer();
  } catch (error) {
    const details = error instanceof Error ? error.message : String(error);
    throw new Error(`无法下载 OSS 资源 (${url.origin}${url.pathname})：${details}。请检查签名和当前预览来源的 OSS CORS。`);
  }
}

async function fetchAndUnpackOssPackage(
  rawUrl: string,
  apiBaseUrl: string,
  expectedSha256?: string | null
): Promise<Record<string, unknown>> {
  const resolvedUrl = resolveResourceUrl(rawUrl, apiBaseUrl);
  const arrayBuf = await fetchOssBytes(resolvedUrl);
  const bytes = new Uint8Array(arrayBuf);
  const isGzip = bytes.length >= 2 && bytes[0] === 0x1f && bytes[1] === 0x8b;

  let jsonText: string;
  if (isGzip && typeof DecompressionStream !== 'undefined') {
    const ds = new DecompressionStream('gzip');
    const decompressedStream = new Blob([bytes]).stream().pipeThrough(ds);
    const outBuf = await new Response(decompressedStream).arrayBuffer();
    if (expectedSha256) {
      const actualSha = await computeSha256Hex(outBuf);
      if (actualSha.toLowerCase() !== expectedSha256.toLowerCase()) {
        throw new Error(`教学包解压 SHA-256 校验不一致 (${actualSha.slice(0, 12)} ≠ ${expectedSha256.slice(0, 12)})`);
      }
    }
    jsonText = new TextDecoder('utf-8').decode(outBuf);
  } else {
    if (expectedSha256) {
      const actualSha = await computeSha256Hex(arrayBuf);
      if (actualSha.toLowerCase() !== expectedSha256.toLowerCase()) {
        throw new Error(`教学包 SHA-256 校验不一致 (${actualSha.slice(0, 12)} ≠ ${expectedSha256.slice(0, 12)})`);
      }
    }
    jsonText = new TextDecoder('utf-8').decode(bytes);
  }

  return JSON.parse(jsonText) as Record<string, unknown>;
}

const packageMemoryCache = new Map<string, { bundle: ActiveArticleBundle; expiresAt: number }>();

export function createStudentCatalogService(api: EatApiClient = defaultApiClient) {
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

  /**
   * Two-phase article loading (V3.3 §5.3):
   * Phase A: GET /api/articles/:id/ast for fast primary text render
   * Phase B: GET /api/articles/:id/package -> download & verify gzipped OSS JSON + extract signed audio URL
   */
  const loadArticleForLearning = async (params: {
    articleId: string;
    courseId: string | null;
    courseTitle: string | null;
    fallbackTitle?: string;
    publishVersion?: number | null;
    onAstReady?: (ast: ArticleAST) => void;
  }): Promise<ActiveArticleBundle> => {
    const apiBaseUrl = api.getBaseUrl();
    const cachePrefix = `${apiBaseUrl}|${api.getAuthUid()}|${params.articleId}@v`;
    const cacheKey = `${cachePrefix}${params.publishVersion ?? 'latest'}`;
    const cached = packageMemoryCache.get(cacheKey);
    if (cached && cached.expiresAt > Date.now()) {
      return {
        ...cached.bundle,
        courseId: params.courseId,
        courseTitle: params.courseTitle,
      };
    }

    // Phase A: Fast AST load
    const astResp = await api.request<Record<string, unknown>>(
      `/api/articles/${encodeURIComponent(params.articleId)}/ast`,
      { method: 'GET' }
    );
    const astCandidate = (astResp?.ast ?? astResp?.articleAst ?? astResp?.article_ast ?? astResp) as ArticleAST;
    if (astCandidate && Array.isArray(astCandidate.content)) {
      params.onAstReady?.(astCandidate);
    }

    // Phase B: Signed package + audio URL
    const pkgResp = await api.request<{
      articleId?: string;
      publishVersion?: number;
      manifest?: Record<string, unknown>;
      audioTimeline?: AudioTimeline;
      packageUrl?: string;
      package?: { url?: string; sha256?: string | null };
      audio?: { url?: string; sha256?: string | null; durationMs?: number | null; expiresAt?: string };
    }>(`/api/articles/${encodeURIComponent(params.articleId)}/package`, { method: 'GET' });

    const version = Number(pkgResp.publishVersion ?? pkgResp.manifest?.publishVersion);
    if (!Number.isSafeInteger(version) || version < 1 || Number(astResp.publishVersion) !== version
      || (params.publishVersion != null && params.publishVersion !== version)
      || pkgResp.articleId !== params.articleId) {
      throw new Error('教案发布版本已变化，请刷新课程后重新打开文章。');
    }
    const signedPackageUrl = pkgResp.package?.url || pkgResp.packageUrl;
    if (!signedPackageUrl || !pkgResp.package?.sha256 || !pkgResp.audio?.url || !pkgResp.audio.sha256) {
      throw new Error('Backend 返回的教案包或音轨签名信息不完整。');
    }
    const unpacked = await fetchAndUnpackOssPackage(signedPackageUrl, apiBaseUrl, pkgResp.package.sha256);
    if (Number(unpacked.publishVersion) !== version || unpacked.articleId !== params.articleId) {
      throw new Error('OSS 教案包与当前文章发布版本不一致。');
    }
    const audioUrl = resolveResourceUrl(pkgResp.audio.url, apiBaseUrl).href;

    const articleAST = (unpacked.articleAst ??
      unpacked.article_ast ??
      astCandidate ?? {
        schemaVersion: '1.0',
        type: 'article_ast',
        articleId: params.articleId,
        articleVersionId: 'v1',
        title: params.fallbackTitle || params.articleId,
        transcriptReviewStatus: 'APPROVED',
        content: [],
      }) as ArticleAST;

    const structureData = (unpacked.structureMindmap ??
      unpacked.structure_mindmap ??
      unpacked.structure ?? {
        schemaVersion: '1.0',
        resourceId: `struct_${params.articleId}`,
        articleVersionId: articleAST.articleVersionId || 'v1',
        type: 'structure_mindmap',
        label: articleAST.title,
        root: { id: 'root', role: 'thesis', label: articleAST.title, children: [] },
      }) as StructureData;

    const audioTimeline = (pkgResp?.audioTimeline ??
      unpacked.audioTimeline ??
      unpacked.audio_timeline ?? {
        schemaVersion: '2.0',
        articleId: params.articleId,
        articleVersionId: articleAST.articleVersionId || 'v1',
        audioAssetId: '',
        audioSha256: '',
        sourceFile: '',
        durationMs: pkgResp?.audio?.durationMs || 0,
        status: 'NOT_ALIGNED',
        method: null,
        cues: [],
      }) as AudioTimeline;

    if (audioTimeline.audioSha256 !== pkgResp.audio.sha256) {
      throw new Error('音轨版本与审核后的时间轴不一致。');
    }

    const bundle: ActiveArticleBundle = {
      articleId: params.articleId,
      title: articleAST.title || params.fallbackTitle || params.articleId,
      courseId: params.courseId,
      courseTitle: params.courseTitle,
      publishVersion: version,
      source: 'backend',
      audioUrl,
      articleAST,
      structureData,
      patterns: normalizeArray<PatternItem>(unpacked.patterns, 'patterns'),
      difficultSentences: normalizeArray<DifficultSentence>(
        unpacked.difficultSentences ?? unpacked.difficult_sentences,
        'items'
      ),
      vocabDictionary: normalizeVocabRecord(unpacked.vocabDictionary ?? unpacked.vocab_dictionary),
      audioTimeline,
      clozeExercises: normalizeArray<ClozeItem>(unpacked.clozeExercises ?? unpacked.cloze_exercises, 'items'),
      readingQuiz: normalizeArray<ReadingQuizItem>(unpacked.readingQuiz ?? unpacked.reading_quiz, 'items'),
    };

    const expiresAt = Date.parse(pkgResp.audio.expiresAt ?? '');
    if (expiresAt > Date.now()) packageMemoryCache.set(`${cachePrefix}${version}`, { bundle, expiresAt });
    return bundle;
  };

  return {
    listCourses,
    listCourseArticles,
    loadArticleForLearning,
  };
}

export const studentCatalogService = createStudentCatalogService(defaultApiClient);
