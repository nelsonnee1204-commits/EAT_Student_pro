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

function resolveResourceUrl(rawUrl: string, apiBaseUrl: string): string {
  const trimmed = rawUrl.trim();
  if (!trimmed) return '';
  if (/^https?:\/\//i.test(trimmed)) return trimmed;
  const cleanBase = apiBaseUrl.trim().replace(/\/+$/, '');
  if (!cleanBase) return trimmed;
  return trimmed.startsWith('/') ? `${cleanBase}${trimmed}` : `${cleanBase}/${trimmed}`;
}

function sanitizeUrlForDiagnostic(rawUrl: string): string {
  try {
    const parsed = new URL(rawUrl, typeof window !== 'undefined' ? window.location.origin : 'http://localhost');
    return `${parsed.origin}${parsed.pathname}`;
  } catch {
    return rawUrl.split('?')[0];
  }
}

async function fetchOssBytesWithProxyFallback(resolvedUrl: string): Promise<ArrayBuffer> {
  const safeDisplayUrl = sanitizeUrlForDiagnostic(resolvedUrl);

  // 1. Try direct browser fetch first (works when OSS CORS is configured or same-origin)
  let directErrMessage = '';
  try {
    const directResp = await fetch(resolvedUrl);
    if (!directResp.ok) {
      throw new Error(`HTTP ${directResp.status}`);
    }
    return await directResp.arrayBuffer();
  } catch (err) {
    directErrMessage = err instanceof Error ? err.message : String(err);
  }

  // 2. Retry through same-origin /api/oss-proxy to bypass OSS Bucket CORS or http:// Mixed Content
  const shouldTryProxy = typeof window !== 'undefined' && /^https?:\/\//i.test(resolvedUrl);
  if (shouldTryProxy) {
    try {
      const proxyResp = await fetch(`/api/oss-proxy?url=${encodeURIComponent(resolvedUrl)}`);
      const proxyContentType = proxyResp.headers.get('content-type') || '';
      if (!proxyContentType.includes('text/html')) {
        if (proxyResp.ok) {
          return await proxyResp.arrayBuffer();
        }
        const errText = await proxyResp.text().catch(() => '');
        let detail = `HTTP ${proxyResp.status}`;
        try {
          const parsed = JSON.parse(errText) as { message?: string };
          if (parsed?.message) detail = parsed.message;
        } catch {
          // keep HTTP status
        }
        throw new Error(detail);
      }
    } catch (proxyErr) {
      const proxyMsg = proxyErr instanceof Error ? proxyErr.message : String(proxyErr);
      throw new Error(
        `拉取 OSS 教学包失败 (${safeDisplayUrl})：浏览器直连异常 (${directErrMessage})；同源代理亦失败 (${proxyMsg})。`
      );
    }
  }

  throw new Error(
    `浏览器拉取 OSS 教学包被拦截或失败 (${safeDisplayUrl})：${directErrMessage}。常见原因为阿里云 OSS Bucket 未开启浏览器 CORS（Allow-Origin / GET）或签名链接为 http:// 被 HTTPS 页面拦截。`
  );
}

async function fetchAndUnpackOssPackage(
  rawUrl: string,
  apiBaseUrl: string,
  expectedSha256?: string | null
): Promise<Record<string, unknown>> {
  const resolvedUrl = resolveResourceUrl(rawUrl, apiBaseUrl);
  const arrayBuf = await fetchOssBytesWithProxyFallback(resolvedUrl);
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

const packageMemoryCache = new Map<string, ActiveArticleBundle>();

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
    const cacheKey = `${params.articleId}@v${params.publishVersion ?? 'latest'}`;
    const cached = packageMemoryCache.get(cacheKey);
    if (cached) {
      return {
        ...cached,
        courseId: params.courseId,
        courseTitle: params.courseTitle,
      };
    }

    // Phase A: Fast AST load
    const astResp = await api.request<Record<string, unknown>>(
      `/api/articles/${encodeURIComponent(params.articleId)}/ast`,
      { method: 'GET' }
    );
    const astCandidate = (astResp?.articleAst ?? astResp?.article_ast ?? astResp) as ArticleAST;
    if (astCandidate && Array.isArray(astCandidate.content)) {
      params.onAstReady?.(astCandidate);
    }

    // Phase B: Signed package + audio URL
    const pkgResp = await api.request<{
      manifest?: Record<string, unknown>;
      audioTimeline?: AudioTimeline;
      packageUrl?: string;
      package?: { url?: string; sha256?: string | null };
      audio?: { url?: string; sha256?: string | null; durationMs?: number | null };
    }>(`/api/articles/${encodeURIComponent(params.articleId)}/package`, { method: 'GET' });

    const signedPackageUrl = pkgResp?.package?.url || pkgResp?.packageUrl || '';
    let unpacked: Record<string, unknown> = {};
    if (signedPackageUrl) {
      unpacked = await fetchAndUnpackOssPackage(
        signedPackageUrl,
        api.getBaseUrl(),
        pkgResp?.package?.sha256
      );
    }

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

    const resolvedPubVerRaw =
      (pkgResp?.manifest?.publishVersion as number | string | undefined) ?? params.publishVersion ?? null;
    const resolvedPubVer =
      resolvedPubVerRaw !== null && resolvedPubVerRaw !== undefined ? Number(resolvedPubVerRaw) : null;

    const bundle: ActiveArticleBundle = {
      articleId: params.articleId,
      title: articleAST.title || params.fallbackTitle || params.articleId,
      courseId: params.courseId,
      courseTitle: params.courseTitle,
      publishVersion: Number.isFinite(resolvedPubVer) ? resolvedPubVer : null,
      source: 'backend',
      audioUrl: pkgResp?.audio?.url || '',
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

    if (bundle.publishVersion !== null) {
      packageMemoryCache.set(`${params.articleId}@v${bundle.publishVersion}`, bundle);
    }
    return bundle;
  };

  return {
    listCourses,
    listCourseArticles,
    loadArticleForLearning,
  };
}

export const studentCatalogService = createStudentCatalogService(defaultApiClient);
