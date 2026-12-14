/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

export const CEFR_LEVEL_OPTIONS = ['PRE_A1', 'A1', 'A2', 'B1', 'B2', 'C1', 'C2'] as const;
export type CefrLevel = (typeof CEFR_LEVEL_OPTIONS)[number];

export const KNOWN_EAT_LEVELS = ['小高', '初中', '高中', '四级', '六级', '扩展'] as const;
export type EatLevel = (typeof KNOWN_EAT_LEVELS)[number];

/**
 * 核心离线快照准入学段：小高 / 初中 / 高中 / 四级 / 六级（7,071 核心大纲词全量纳入 dict_core.json.gz）
 * 仅 扩展（超纲/教案长尾词）保留在线 RDS / OSS 查询（isCoreDict = false）
 */
export const CORE_SNAPSHOT_EAT_LEVELS = new Set<string>(['小高', '初中', '高中', '四级', '六级']);
export const ONLINE_ONLY_EAT_LEVELS = new Set<string>(['扩展']);

export type LexiconReviewStatus = 'draft' | 'approved';
export type LexiconAudioStatus = 'pending' | 'ready' | 'failed';
export type LexiconDataSourceMode = 'mock' | 'backend';
export type LexiconWorkbenchTab = 'matrix' | 'pipeline' | 'review' | 'publish';

export type LexiconBatchJobStatus = 'queued' | 'running' | 'completed' | 'partial_failed' | 'failed';
export type LexiconBatchItemStatus =
  | 'queued'
  | 'enriching'
  | 'saving_rds'
  | 'synthesizing'
  | 'saved_draft'
  | 'skipped_approved'
  | 'staged_conflict'
  | 'failed';

/**
 * 分卷输出契约 v2.1（dataset/lexicon-output/by-letter/A01_0001-0150.json）
 * 保留 clientItemId 供断点续跑与原表追溯；省略 definitionChinese / displayWord / examLevel / dictTier / isCoreDict / aliases
 */
export interface LexiconChunkItem {
  clientItemId: string;
  vocabId: string;
  lemma: string;
  level: string;
  cefrLevel?: CefrLevel;
  isPolyphone: boolean;
  pos: string;
  phonetic: string;
  chinese: string;
  englishDef: string;
  collocation: string;
  exampleSentence: string;
  audioFile: string;
}

/**
 * 全量入库包契约 v2.1（dataset/lexicon-output/eat_lexicon_core_7071.syllabus.json）
 * 移除 clientItemId，补回 aliases[]；仍省略 definitionChinese / displayWord / examLevel / dictTier / isCoreDict
 */
export interface LexiconSyllabusItem {
  vocabId: string;
  lemma: string;
  pos: string;
  phonetic: string;
  chinese: string;
  englishDef: string;
  collocation: string;
  exampleSentence: string;
  level: string;
  cefrLevel?: CefrLevel;
  isPolyphone: boolean;
  audioFile: string;
  aliases: string[];
}

export interface LexiconSeedProvenance {
  clientItemId: string;
  vocabId: string;
  lemma: string;
  rawWord: string;
  displayWord: string;
  seedPos: string;
  seedPhonetic: string;
  seedChinese: string;
  level: string;
  aliases: string[];
  sourceTag: string;
  sourceRowNumbers: number[];
  isPolyphoneHint: boolean;
}

export interface A01SampleBundle {
  generatedAt: string;
  promptVersion: string;
  totalSeedsInProject: number;
  totalVolumesInProject: number;
  completedVolumesInProject: number;
  completedWordsInProject: number;
  volumeId: string;
  volumeFilename: string;
  chunkItems: LexiconChunkItem[];
  syllabusItems: LexiconSyllabusItem[];
  seedProvenance: LexiconSeedProvenance[];
}

export interface LexiconWorkbenchItem {
  vocabId: string;
  lemma: string;
  level: string;
  cefrLevel: CefrLevel | null;
  isCoreDict: boolean;
  dictTier: 'core' | 'extended';
  isPolyphone: boolean;
  pos: string;
  phonetic: string;
  chinese: string;
  englishDef: string;
  collocation: string;
  exampleSentence: string;
  audioFile: string;
  aliases: string[];
  source: string;
  clientItemId?: string;
  reviewStatus: LexiconReviewStatus;
  audioStatus: LexiconAudioStatus;
  rowVersion: number;
  audioVersion: number;
  ossSyncedVersion: number;
  unsyncedOss: boolean;
  batchJobId?: string;
  updatedAt: string;
  lastError?: string | null;
  seedProvenance?: LexiconSeedProvenance | null;
  stagedConflict?: Partial<LexiconChunkItem> | null;
}

export interface LexiconListQuery {
  search?: string;
  level?: string;
  preset?: 'all' | 'cet6' | 'aliases' | 'polyphone' | 'draft' | 'approved' | 'missing_audio' | 'unsynced_oss';
  isCoreDict?: boolean | '';
  reviewStatus?: LexiconReviewStatus | '';
  audioStatus?: LexiconAudioStatus | '';
  isPolyphone?: boolean | '';
  unsyncedOss?: boolean | '';
  batchJobId?: string;
  vocabIds?: string[];
  sourceFilter?: 'curated';
  page?: number;
  pageSize?: number;
}

export interface LexiconListResponse {
  items: LexiconWorkbenchItem[];
  total: number;
  page: number;
  pageSize: number;
}

export interface LexiconDashboardSummary {
  dataSource: LexiconDataSourceMode;
  datasetLabel: string;
  promptVersion: string;
  generatedCount: number;
  totalTargetCount: number;
  importedCount: number;
  draftCount: number;
  approvedCount: number;
  coreSnapshotEligibleCount: number;
  onlineOnlyCount: number;
  audioReadyCount: number;
  audioPendingCount: number;
  audioFailedCount: number;
  publishedCount: number;
  unsyncedOssCount: number;
  latestSnapshotVersion: string;
  latestSnapshotWordCount: number;
  lastPublishedAt: string | null;
  aliasCount: number;
}

export interface LexiconPreflightIssue {
  rowIndex: number;
  clientItemId?: string;
  vocabId: string;
  lemma: string;
  severity: 'error' | 'warning';
  code:
    | 'UNKNOWN_LEVEL'
    | 'DUPLICATE_LEMMA'
    | 'DUPLICATE_VOCAB_ID'
    | 'POLYPHONE_PIPE_MISMATCH'
    | 'UNEXPECTED_PIPE'
    | 'FORBIDDEN_OMITTED_FIELD'
    | 'ALIAS_COLLISION'
    | 'MISSING_REQUIRED_FIELD'
    | 'INVALID_CEFR_LEVEL';
  message: string;
}

export interface LexiconPreflightCandidate {
  clientItemId?: string;
  vocabId: string;
  lemma: string;
  level: string;
  derivedIsCoreDict: boolean;
  cefrLevel?: CefrLevel;
  isPolyphone: boolean;
  pos: string;
  phonetic: string;
  chinese: string;
  englishDef: string;
  collocation: string;
  exampleSentence: string;
  audioFile: string;
  aliases: string[];
  seedProvenance?: LexiconSeedProvenance | null;
  hasErrors: boolean;
}

export interface LexiconPreflightReport {
  sourceLabel: string;
  detectedFormat: 'by-letter-chunk' | 'syllabus-merged' | 'custom-json';
  totalCount: number;
  validCount: number;
  errorCount: number;
  warningCount: number;
  levelBreakdown: Record<string, number>;
  coreSnapshotEligibleCount: number;
  onlineOnlyCount: number;
  cet6Count: number;
  aliasEntryCount: number;
  aliasSurfaceCount: number;
  polyphoneCount: number;
  cefrSpecifiedCount: number;
  omittedFieldsPresentCount: number;
  issues: LexiconPreflightIssue[];
  candidates: LexiconPreflightCandidate[];
}

export interface LexiconBatchJobItem {
  clientItemId?: string;
  vocabId: string;
  lemma: string;
  level: string;
  isPolyphone: boolean;
  aliasesCount: number;
  status: LexiconBatchItemStatus;
  audioStatus: LexiconAudioStatus;
  errorCode?: string;
  errorMessage?: string;
  updatedAt: string;
}

export interface LexiconBatchJob {
  jobId: string;
  sourceLabel: string;
  status: LexiconBatchJobStatus;
  conflictPolicy: 'skip_approved' | 'stage_conflict';
  synthesizeAudio: boolean;
  simulateFailuresForTest: boolean;
  createdAt: string;
  updatedAt: string;
  counts: {
    total: number;
    succeeded: number;
    skippedApproved: number;
    conflicts: number;
    failed: number;
    audioReady: number;
    audioFailed: number;
  };
  items: LexiconBatchJobItem[];
}

export interface IrregularFormEntry {
  surfaceForm: string;
  lemma: string;
  formType: 'alias' | 'irregular_verb' | 'plural' | 'comparative' | 'other';
  source: string;
}

export interface AzureTtsStatus {
  available: boolean;
  configured: boolean;
  region: string;
  defaultVoice: string;
  envProxyConfigured: boolean;
  envProxyDisplay: string;
  outputFormat: string;
}

export interface LexiconVolumeSeedRef {
  vocabId: string;
  lemma: string;
}

export interface LexiconVolumeIndexEntry {
  volumeId: string;
  letter: string;
  dayIndex: number;
  startWordIndex: number;
  endWordIndex: number;
  wordCount: number;
  firstLemma: string;
  lastLemma: string;
  filename: string;
  status: 'pending' | 'partial' | 'completed' | string;
  completedCount: number;
  failedCount: number;
  seedEntries: LexiconVolumeSeedRef[];
}

export interface LexiconVolumeIndexResponse {
  promptVersion: string;
  totalSeeds: number;
  totalVolumes: number;
  completedVolumes: number;
  completedWords: number;
  totalAliases?: number;
  volumes: LexiconVolumeIndexEntry[];
}

export const AZURE_TTS_VOICE_OPTIONS = [
  { value: 'en-US-JennyNeural', label: 'en-US-JennyNeural（美式女声 · 推荐）' },
  { value: 'en-US-AriaNeural', label: 'en-US-AriaNeural（美式女声）' },
  { value: 'en-US-GuyNeural', label: 'en-US-GuyNeural（美式男声）' },
  { value: 'en-US-DavisNeural', label: 'en-US-DavisNeural（美式男声）' },
  { value: 'en-GB-SoniaNeural', label: 'en-GB-SoniaNeural（英式女声）' },
] as const;

export interface LexiconEndpointContractItem {
  method: string;
  path: string;
  purpose: string;
  status: 'backend_v1_1_live' | 'backend_route_gap' | 'backend_pending_v2_1';
  notes: string;
}

export const LEXICON_BACKEND_ENDPOINT_MATRIX: LexiconEndpointContractItem[] = [
  {
    method: 'GET',
    path: '/api/workbench/lexicon',
    purpose: '词条筛选分页检索（实测已返回 152 条 lesson 词条；q=、level= 与 pageSize<=100 可用）',
    status: 'backend_v1_1_live',
    notes: '实测 200 OK，已支持 level= 筛选并返回 cefrLevel；unsyncedOss / cefrLevel 筛选及 aliases[] 返回字段待补。',
  },
  {
    method: 'GET',
    path: '/api/workbench/lexicon/:vocabId',
    purpose: '单条词条详情、乐观锁 rowVersion 与音频状态查询',
    status: 'backend_v1_1_live',
    notes: '实测 200 OK，已含 cefrLevel/aliases[]；voc_activate 历史词形已修复为 activate。',
  },
  {
    method: 'GET',
    path: '/api/workbench/lexicon/:vocabId/audio',
    purpose: '试听 RDS 最新草稿音频（支持 ?pron=2，禁止缓存）',
    status: 'backend_v1_1_live',
    notes: '路由已上线；等待本地代理 Azure TTS 或服务端补音写入草稿 MP3。',
  },
  {
    method: 'PUT',
    path: '/api/workbench/lexicon/:vocabId',
    purpose: '单条精审修改与审核置 approved（强校验 expectedRowVersion）',
    status: 'backend_v1_1_live',
    notes: '路由已上线（支持修改 isCoreDict/dictTier）；注意 PUT 严格禁止传 cefrLevel/aliases/audioFile，前端已自动剥离。',
  },
  {
    method: 'POST',
    path: '/api/workbench/lexicon/:vocabId/regenerate-audio',
    purpose: '单条重新调用 TTS 配音或接收前端 audioBase64 上传 MP3 写入草稿字节',
    status: 'backend_v1_1_live',
    notes: '路由已上线；已接入工作台本地代理 Azure TTS（24kHz/48kbps 单声道 MP3）通过 audioBase64 上传入库。',
  },
  {
    method: 'POST',
    path: '/api/workbench/lexicon/sync-oss · rebuild-snapshot',
    purpose: '增量发布已审核词条至 OSS，并重建离线核心快照 dict_core.json.gz',
    status: 'backend_v1_1_live',
    notes: '路由已上线（校验 incremental|full）；rebuild-snapshot 收录 is_core_dict=true（含小高~六级），扩展词仅在线。',
  },
  {
    method: 'GET / POST / DELETE',
    path: '/api/workbench/lexicon/irregular-forms',
    purpose: '检索与增删 vocab_irregular_forms 别名及不规则屈折映射',
    status: 'backend_v1_1_live',
    notes: 'GET / POST / DELETE 全部实测 200 OK（已返回 a.m / according 等映射）。',
  },
  {
    method: 'GET / POST',
    path: '/api/lexicon/manifest · /api/dictionary/lookup · /api/dictionary/audio/:vocabId · /api/lexicon/expansion/:vocabId',
    purpose: '学生端离线快照清单、在线查词、公开音频流与扩展词义查询',
    status: 'backend_v1_1_live',
    notes: '全部 4 个路由已上线；完成 A01 配音审核发布后即可直接服务学生端。',
  },
  {
    method: 'POST',
    path: '/api/workbench/lexicon/batch-upsert',
    purpose: '接收 *.syllabus.json 分块（含 dryRun），按 level 初始化 is_core_dict 并幂等写库',
    status: 'backend_v1_1_live',
    notes: '实测已上线（支持 expectedRowVersion 幂等更新返回 unchanged/saved_draft）；若后端暂将六级标为 false，工作台会自动 PUT 升为 core。',
  },
  {
    method: 'POST / GET',
    path: '/api/workbench/lexicon/batch-jobs · /:jobId · /:jobId/retry',
    purpose: '词音批量合成任务、状态查询与按 retryMode 失败项重试',
    status: 'backend_v1_1_live',
    notes: '实测已上线（GET /batch-jobs 返回 200）；POST 接收 idempotencyKey/jobName/vocabIds，retry 接收 retryMode/itemIds。',
  },
  {
    method: 'POST',
    path: '/api/workbench/lexicon/batch-approve',
    purpose: '批量审核通过（逐条校验 expectedRowVersion 并置 review_status = approved）',
    status: 'backend_v1_1_live',
    notes: '实测已上线（200 OK）；返回 { items: [{ vocabId, status, statusCode }] } 逐条结果。',
  },
];
