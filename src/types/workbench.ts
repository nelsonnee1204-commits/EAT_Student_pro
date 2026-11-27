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
} from './article';

import type { TeacherArticleTranslationDetail, TeacherArticleTranslationFields } from '../contracts/backend/apiContracts';

export type ArticleLifecycleStatus = 'draft' | 'reviewed' | 'published';
export type DifficultyCode = 'A1' | 'A2' | 'B1' | 'B2' | 'C1' | 'C2';
export type ArticleDetailTab = 'overview' | 'resources' | 'audio' | 'courses';
export type ResourceKey =
  | 'articleAst'
  | 'structureMindmap'
  | 'vocabDictionary'
  | 'difficultSentences'
  | 'patterns'
  | 'clozeExercises'
  | 'readingQuiz'
  | 'audioTimeline'
  | 'sentenceTranslations';

export const ARTICLE_ID_REGEX = /^[A-Za-z0-9_-]{1,64}$/;
export const COURSE_ID_REGEX = /^[a-z][a-z0-9-]{2,63}$/;
export const DIFFICULTY_OPTIONS: DifficultyCode[] = ['A1', 'A2', 'B1', 'B2', 'C1', 'C2'];

export const ARTICLE_STATUS_LABELS: Record<ArticleLifecycleStatus, string> = {
  draft: 'Draft 草稿',
  reviewed: 'Reviewed 待发布',
  published: 'Published 已发布',
};

export interface ArticleCourseRef {
  courseId: string;
  courseTitle: string;
  orderIndex: number;
  stage: string | null;
  isRequired: boolean;
}

/**
 * Normalized summary item from GET /api/teacher/catalog/articles
 */
export interface ArticleListItem {
  articleId: string;
  title: string;
  status: ArticleLifecycleStatus;
  difficulty: DifficultyCode | string | null;
  category: string | null;
  tags: string[];
  description: string | null;
  revision: number;
  hasAudio: boolean;
  courseCount: number;
  updatedAt: string | null;
}

export interface ArticleListQuery {
  search?: string;
  difficulty?: string;
  category?: string;
  tag?: string;
  status?: ArticleLifecycleStatus | '';
  page?: number;
  pageSize?: number;
}

export interface ArticleListResponse {
  items: ArticleListItem[];
  total: number;
  page: number;
  pageSize: number;
}

/**
 * Normalized full Article detail from GET /api/teacher/catalog/articles/:id
 * Mapped explicitly from backend snake_case fields (`article_id`, `article_status`, `difficulty_code`, etc.)
 */
export interface ArticleDetail extends TeacherArticleTranslationDetail {
  articleId: string;
  title: string;
  status: ArticleLifecycleStatus;
  difficulty: DifficultyCode | string | null;
  category: string | null;
  tags: string[];
  description: string | null;
  revision: number;
  publishVersion: number | null;
  schemaVersion: string | null;
  audioObjectKey: string | null;
  packageObjectKey: string | null;
  hasAudio: boolean;
  updatedAt: string | null;
  publishedAt: string | null;
  courses: ArticleCourseRef[];
  articleAst: ArticleAST | Record<string, unknown> | null;
  structureMindmap: StructureData | Record<string, unknown> | null;
  vocabDictionary: VocabItem[];
  difficultSentences: DifficultSentence[];
  patterns: PatternItem[];
  clozeExercises: ClozeItem[];
  readingQuiz: ReadingQuizItem[];
  audioTimeline: AudioTimeline | Record<string, unknown> | null;
  rawServerPayload?: Record<string, unknown>;
}

export interface ArticleMetadataInput {
  expectedRevision: number;
  description: string | null;
  difficulty: string | null;
  category: string | null;
  tags: string[];
}

export interface ImportEightResourcesInput extends TeacherArticleTranslationFields {
  articleAst: Record<string, unknown>;
  audioTimeline: Record<string, unknown>;
  structure: Record<string, unknown>;
  vocabDictionary: unknown;
  patterns: unknown;
  difficultSentences: unknown;
  clozeExercises: unknown;
  readingQuiz: unknown;
}

export interface CorrectAndPublishInput extends TeacherArticleTranslationFields {
  expectedRevision: number;
  articleAst?: Record<string, unknown>;
  structureMindmap?: Record<string, unknown>;
  audioTimeline?: Record<string, unknown>;
  difficultSentences?: unknown[];
  patterns?: unknown[];
  vocabDictionary?: unknown[];
  clozeExercises?: unknown[];
  readingQuiz?: unknown[];
}

export interface SignedArtifactInfo {
  url: string;
  sha256: string | null;
  expiresAt: string | null;
  compression?: string | null;
  hashScope?: string | null;
  durationMs?: number | null;
  contentType?: string | null;
}

export interface PublishedPackageResponse {
  manifest?: Record<string, unknown> | null;
  audioTimeline?: AudioTimeline | Record<string, unknown> | null;
  packageUrl?: string | null;
  package?: SignedArtifactInfo | null;
  audio?: SignedArtifactInfo | null;
}

export interface CourseItem {
  id: string;
  title: string;
  subtitle?: string | null;
  description: string | null;
  gradeLevel?: string | null;
  level?: string | null;
  updatedAt: string | null;
  articleCount: number;
}

export interface CourseCreateInput {
  id: string;
  title: string;
  subtitle?: string;
  description?: string;
  gradeLevel?: string;
  level?: string;
}

export interface CourseSaveInput {
  title: string;
  description: string | null;
  expectedUpdatedAt: string;
}

export interface CourseArticleLink {
  articleId: string;
  title: string;
  status: ArticleLifecycleStatus | string;
  orderIndex: number;
  stage: string | null;
  isRequired: boolean;
  difficulty?: string | null;
  category?: string | null;
  hasAudio?: boolean;
}

export interface BackendHealthStatus {
  state: 'unknown' | 'checking' | 'connected' | 'unreachable' | 'html_trap' | 'auth_error';
  baseUrl: string;
  authUid: string;
  message: string;
  actor?: Record<string, unknown> | null;
  checkedAt?: string;
}

export interface MissingApiGapItem {
  id: string;
  area: 'Articles 列表' | 'Article 详情与编辑' | 'OSS 包与音频' | 'Courses 课程' | '认证与字典';
  prototypeFeature: string;
  missingEndpoint: string;
  currentBehavior: string;
}

/**
 * Explicit registry of prototype requirements that have no corresponding Backend API in Doc 1 V1.0.
 */
export const MISSING_API_GAPS: MissingApiGapItem[] = [
  {
    id: 'gap-taxonomy-dict',
    area: '认证与字典',
    prototypeFeature: '分类/标签候选项下拉字典与字典维护弹窗',
    missingEndpoint: 'GET /api/teacher/categories · GET /api/teacher/tags（及对应写接口）',
    currentBehavior: '筛选与基本信息表单暂使用自由文本/标签录入，未连接后台标准字典表。',
  },
  {
    id: 'gap-create-with-meta',
    area: 'Article 详情与编辑',
    prototypeFeature: '「新建空白教案」一步保存 description / difficulty / category / tags',
    missingEndpoint: 'POST /api/teacher/catalog/articles 扩展字段支持',
    currentBehavior: '创建接口仅收 {id, title}；前端创建后自动再调用 get + saveMetadata 完成两步写入。',
  },
  {
    id: 'gap-meta-title',
    area: 'Article 详情与编辑',
    prototypeFeature: '「基本信息」弹窗内直接修改教案标题（title）与副标题（subtitle）',
    missingEndpoint: 'PATCH /api/teacher/catalog/articles/:id/metadata 扩展 title / subtitle',
    currentBehavior: 'metadata 接口不接收 title；Draft 态标题改动需通过 saveDraft 更新 articleAst.title。',
  },
  {
    id: 'gap-draft-6-resources',
    area: 'Article 详情与编辑',
    prototypeFeature: 'Draft 态在 Tab 2 在线编辑并保存其余 6 类教学资源（导图/生词/难句/句型/完形/阅读）',
    missingEndpoint: 'PATCH /api/teacher/articles/:id/draft 支持 8 类资源（或分资源 PATCH 接口）',
    currentBehavior: 'Draft PATCH 仅持久化 articleAst；音频时间轴走 audio-timeline/import；Published 态可通过 correct-and-publish 统一勘误全量 8 项。',
  },
  {
    id: 'gap-light-course-refs',
    area: 'Articles 列表',
    prototypeFeature: '列表行点击 🔗 N 门课 时轻量查询关联课程列表',
    missingEndpoint: 'GET /api/teacher/articles/:id/courses',
    currentBehavior: '列表点击关联课程时前端调用全量 GET /api/teacher/catalog/articles/:id 提取 courses 数组。',
  },
  {
    id: 'gap-list-fields-sort',
    area: 'Articles 列表',
    prototypeFeature: '列表展示 publishVersion / audioStatus / package 状态，以及自定义排序与 archived 筛选',
    missingEndpoint: 'GET /api/teacher/catalog/articles 扩展排序 sortBy/sortDir 与 publishVersion 字段',
    currentBehavior: '列表固定按后端 updated_at 倒序，publishVersion 在进入详情主页后准确读取。',
  },
  {
    id: 'gap-oss-package-direct',
    area: 'OSS 包与音频',
    prototypeFeature: '独立上传/替换 OSS .json.gz 教学包与超过 16MB 音频的 STS/签名直传',
    missingEndpoint: 'POST /api/teacher/articles/:id/package/upload 及 STS/分片直传签名接口',
    currentBehavior: '.json.gz 由后端在 publish / correct-and-publish 时服务端构建上传；音频上传受 16MB JSON Base64 上限约束。',
  },
  {
    id: 'gap-archive-clone-export',
    area: 'Articles 列表',
    prototypeFeature: '教案「归档 / 复制为新教案」及服务端「单篇完整 .zip 打包下载」',
    missingEndpoint: 'POST /api/teacher/articles/:id/archive|clone · GET /api/teacher/articles/:id/export',
    currentBehavior: '归档/复制为待补充状态机接口；单篇导出暂由前端基于 GET 详情实时组装 JSON Bundle、.json.gz、audio_timeline.json 与 .vtt。',
  },
  {
    id: 'gap-course-extra',
    area: 'Courses 课程',
    prototypeFeature: '单门课程详情查询、批量排序事务、删除课程、课程分页检索',
    missingEndpoint: 'GET/DELETE /api/teacher/catalog/courses/:id · PATCH /api/teacher/courses/:id/articles/reorder',
    currentBehavior: '课程详情通过 courses.list 匹配；拖拽/上下移排序通过依次调用 associate 传全字段模拟并提示；暂不支持删除课程。',
  },
  {
    id: 'gap-formal-auth',
    area: '认证与字典',
    prototypeFeature: '正式教师登录鉴权（密码/OIDC/JWT）替代开发态 x-eat-auth-uid',
    missingEndpoint: '正式 Session / JWT Auth 体系',
    currentBehavior: '当前所有请求动态读取并 trim 顶部配置的 x-eat-auth-uid（默认 teacher.local）。',
  },
];
