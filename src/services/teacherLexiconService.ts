/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import a01BundleRaw from '../data/a01SampleBundle.json';
import {
  A01SampleBundle,
  AzureTtsStatus,
  CEFR_LEVEL_OPTIONS,
  CefrLevel,
  CORE_SNAPSHOT_EAT_LEVELS,
  IrregularFormEntry,
  KNOWN_EAT_LEVELS,
  LexiconAudioStatus,
  LexiconBatchItemStatus,
  LexiconBatchJob,
  LexiconBatchJobItem,
  LexiconDashboardSummary,
  LexiconDataSourceMode,
  LexiconListQuery,
  LexiconListResponse,
  LexiconPreflightCandidate,
  LexiconPreflightIssue,
  LexiconPreflightReport,
  LexiconReviewStatus,
  LexiconSeedProvenance,
  LexiconVolumeIndexResponse,
  LexiconWorkbenchItem,
} from '../types/lexicon';
import { defaultApiClient, EatApiClient } from './apiClient';

const A01_SAMPLE_BUNDLE = a01BundleRaw as unknown as A01SampleBundle;
const STORAGE_KEY_MOCK_STATE = 'eat_workbench_lexicon_mock_v2_1';
const KNOWN_LEVEL_SET = new Set<string>(KNOWN_EAT_LEVELS);
const CEFR_SET = new Set<string>(CEFR_LEVEL_OPTIONS);
const FORBIDDEN_OMITTED_KEYS = ['definitionChinese', 'displayWord', 'examLevel', 'dictTier', 'isCoreDict'] as const;

interface MockLexiconStoreState {
  items: LexiconWorkbenchItem[];
  batchJobs: LexiconBatchJob[];
  irregularForms: IrregularFormEntry[];
  snapshotVersion: string;
  snapshotWordCount: number;
  lastPublishedAt: string | null;
  generatedCount: number;
  totalTargetCount: number;
  datasetLabel: string;
  promptVersion: string;
}

function deriveIsCoreDictByLevel(level: string): boolean {
  return CORE_SNAPSHOT_EAT_LEVELS.has(level.trim());
}

function nowIso(): string {
  return new Date().toISOString();
}

function buildSeedMaps(seedList: LexiconSeedProvenance[] = A01_SAMPLE_BUNDLE.seedProvenance) {
  const byClientId = new Map<string, LexiconSeedProvenance>();
  const byVocabId = new Map<string, LexiconSeedProvenance>();
  const byLemma = new Map<string, LexiconSeedProvenance>();
  for (const s of seedList) {
    if (s.clientItemId) byClientId.set(s.clientItemId, s);
    if (s.vocabId) byVocabId.set(s.vocabId, s);
    if (s.lemma) byLemma.set(s.lemma.toLowerCase(), s);
  }
  return { byClientId, byVocabId, byLemma };
}

export function getBundledA01Sample(): A01SampleBundle {
  return A01_SAMPLE_BUNDLE;
}

export async function fetchLocalDiskManifest(): Promise<{
  totalSeeds?: number;
  totalVolumes?: number;
  completedVolumes?: number;
  completedWords?: number;
  promptVersion?: string;
  volumes?: Array<{ volumeId: string; filename: string; status: string; wordCount: number; completedCount: number }>;
} | null> {
  try {
    const res = await fetch('/api/local-lexicon/manifest');
    if (!res.ok) return null;
    const ct = res.headers.get('content-type') || '';
    if (!ct.includes('application/json')) return null;
    return await res.json();
  } catch {
    return null;
  }
}

export async function fetchLocalVolumeIndex(): Promise<LexiconVolumeIndexResponse | null> {
  try {
    const res = await fetch('/api/local-lexicon/volume-index');
    if (!res.ok) return null;
    const ct = res.headers.get('content-type') || '';
    if (!ct.includes('application/json')) return null;
    return (await res.json()) as LexiconVolumeIndexResponse;
  } catch {
    return null;
  }
}

export async function fetchLocalDiskVolume(volumeId: string): Promise<{
  volumeId: string;
  filename: string;
  chunkItems: Record<string, unknown>[];
  syllabusItems: Record<string, unknown>[];
  seedProvenance: LexiconSeedProvenance[];
} | null> {
  try {
    const res = await fetch(`/api/local-lexicon/volume/${encodeURIComponent(volumeId)}`);
    if (!res.ok) return null;
    const ct = res.headers.get('content-type') || '';
    if (!ct.includes('application/json')) return null;
    return await res.json();
  } catch {
    return null;
  }
}

/**
 * 执行 v2.1 上传/加载预检（对齐 docs/EAT-云字典批量建词任务契约与工作台规划.md 与清洗规范）
 */
export function runLexiconPreflight(
  rawInput: unknown[],
  sourceLabel: string,
  extraSeeds: LexiconSeedProvenance[] = A01_SAMPLE_BUNDLE.seedProvenance
): LexiconPreflightReport {
  const { byClientId, byVocabId, byLemma } = buildSeedMaps(extraSeeds);
  const issues: LexiconPreflightIssue[] = [];
  const candidates: LexiconPreflightCandidate[] = [];
  const levelBreakdown: Record<string, number> = {};

  const seenLemmas = new Map<string, number>();
  const seenVocabIds = new Map<string, number>();
  const seenAliases = new Map<string, string>(); // alias lower -> lemma

  let detectedFormat: LexiconPreflightReport['detectedFormat'] = 'custom-json';
  let hasAnyClientItemId = false;
  let hasAnyAliases = false;
  let omittedFieldsPresentCount = 0;

  let coreSnapshotEligibleCount = 0;
  let onlineOnlyCount = 0;
  let cet6Count = 0;
  let aliasEntryCount = 0;
  let aliasSurfaceCount = 0;
  let polyphoneCount = 0;
  let cefrSpecifiedCount = 0;

  rawInput.forEach((rawRow, idx) => {
    const rowObj = (rawRow && typeof rawRow === 'object' ? rawRow : {}) as Record<string, unknown>;
    const rowIndex = idx + 1;

    const clientItemId = typeof rowObj.clientItemId === 'string' ? rowObj.clientItemId.trim() : undefined;
    if (clientItemId) hasAnyClientItemId = true;
    if (Array.isArray(rowObj.aliases)) hasAnyAliases = true;

    const vocabId = String(rowObj.vocabId || '').trim();
    const lemma = String(rowObj.lemma || '').trim();
    const level = String(rowObj.level || '').trim();
    const isPolyphone = Boolean(rowObj.isPolyphone);
    const pos = String(rowObj.pos || '').trim();
    const phonetic = String(rowObj.phonetic || '').trim();
    const chinese = String(rowObj.chinese || '').trim();
    const englishDef = String(rowObj.englishDef || '').trim();
    const collocation = String(rowObj.collocation || '').trim();
    const exampleSentence = String(rowObj.exampleSentence || '').trim();
    const audioFile = String(rowObj.audioFile || (vocabId ? `${vocabId}.mp3` : '')).trim();

    const matchedSeed =
      (clientItemId ? byClientId.get(clientItemId) : undefined) ||
      (vocabId ? byVocabId.get(vocabId) : undefined) ||
      (lemma ? byLemma.get(lemma.toLowerCase()) : undefined) ||
      null;

    // Resolve aliases: explicit array in syllabus, otherwise补回 from matchedSeed
    const rawAliases = Array.isArray(rowObj.aliases)
      ? rowObj.aliases.map((a) => String(a).trim()).filter(Boolean)
      : matchedSeed?.aliases || [];
    const aliases = Array.from(new Set(rawAliases));

    let rowHasError = false;
    const pushIssue = (
      severity: LexiconPreflightIssue['severity'],
      code: LexiconPreflightIssue['code'],
      message: string
    ) => {
      if (severity === 'error') rowHasError = true;
      issues.push({
        rowIndex,
        clientItemId,
        vocabId: vocabId || `(row ${rowIndex})`,
        lemma: lemma || `(row ${rowIndex})`,
        severity,
        code,
        message,
      });
    };

    // 1. Check omitted legacy fields per v2.1 contract
    const presentOmitted = FORBIDDEN_OMITTED_KEYS.filter((k) => rowObj[k] !== undefined);
    if (presentOmitted.length > 0) {
      omittedFieldsPresentCount += 1;
      pushIssue(
        'warning',
        'FORBIDDEN_OMITTED_FIELD',
        `包含 v2.1 应省略字段 (${presentOmitted.join(', ')})；导入时应由后端按 level 初始化 isCoreDict。`
      );
    }

    // 2. Check required fields
    const missingFields: string[] = [];
    if (!vocabId) missingFields.push('vocabId');
    if (!lemma) missingFields.push('lemma');
    if (!level) missingFields.push('level');
    if (!pos) missingFields.push('pos');
    if (!phonetic) missingFields.push('phonetic');
    if (!chinese) missingFields.push('chinese');
    if (!englishDef) missingFields.push('englishDef');
    if (!collocation) missingFields.push('collocation');
    if (!exampleSentence) missingFields.push('exampleSentence');
    if (!audioFile) missingFields.push('audioFile');
    if (missingFields.length > 0) {
      pushIssue('error', 'MISSING_REQUIRED_FIELD', `缺少必填字段：${missingFields.join(', ')}`);
    }

    // 3. Validate known EAT level (unknown level MUST block preflight per v2.1!)
    if (level && !KNOWN_LEVEL_SET.has(level)) {
      pushIssue(
        'error',
        'UNKNOWN_LEVEL',
        `未知学段 level="${level}"（仅允许 小高/初中/高中/四级/六级/扩展），禁止猜测核心资格。`
      );
    }

    // 4. Optional CEFR validation
    let cefrLevel: CefrLevel | undefined;
    if (rowObj.cefrLevel !== undefined && rowObj.cefrLevel !== null && rowObj.cefrLevel !== '') {
      const rawCefr = String(rowObj.cefrLevel).trim().toUpperCase();
      if (!CEFR_SET.has(rawCefr)) {
        pushIssue('error', 'INVALID_CEFR_LEVEL', `非法 cefrLevel="${rawCefr}"（允许 PRE_A1~C2）`);
      } else {
        cefrLevel = rawCefr as CefrLevel;
        cefrSpecifiedCount += 1;
      }
    }

    // 5. Duplicate lemma / vocabId
    const lowerLemma = lemma.toLowerCase();
    if (lowerLemma) {
      const prevRow = seenLemmas.get(lowerLemma);
      if (prevRow !== undefined) {
        pushIssue('error', 'DUPLICATE_LEMMA', `词形 lemma="${lemma}" 与第 ${prevRow} 行重复`);
      } else {
        seenLemmas.set(lowerLemma, rowIndex);
      }
    }
    if (vocabId) {
      const prevRow = seenVocabIds.get(vocabId);
      if (prevRow !== undefined) {
        pushIssue('error', 'DUPLICATE_VOCAB_ID', `vocabId="${vocabId}" 与第 ${prevRow} 行重复`);
      } else {
        seenVocabIds.set(vocabId, rowIndex);
      }
    }

    // 6. Polyphone 2-pronunciation '|' check
    if (isPolyphone) {
      polyphoneCount += 1;
      const alignedFields = [
        { name: 'pos', val: pos },
        { name: 'phonetic', val: phonetic },
        { name: 'chinese', val: chinese },
        { name: 'englishDef', val: englishDef },
        { name: 'collocation', val: collocation },
        { name: 'audioFile', val: audioFile },
      ];
      const bad = alignedFields.filter(
        (f) => f.val.split('|').length !== 2 || f.val.split('|').some((seg) => !seg.trim())
      );
      if (bad.length > 0) {
        pushIssue(
          'error',
          'POLYPHONE_PIPE_MISMATCH',
          `多音词必须严格 2 音并以 '|' 对齐，异常字段：${bad.map((b) => b.name).join(', ')}`
        );
      }
    } else {
      const pipeFields = [pos, phonetic, chinese, englishDef, collocation, audioFile].filter((v) =>
        v.includes('|')
      );
      if (pipeFields.length > 0) {
        pushIssue('error', 'UNEXPECTED_PIPE', `非多音词 (isPolyphone=false) 禁止包含 '|' 分隔符`);
      }
    }

    // 7. Alias collision check
    if (aliases.length > 0) {
      aliasEntryCount += 1;
      aliasSurfaceCount += aliases.length;
      for (const alias of aliases) {
        const lowerAlias = alias.toLowerCase();
        const existingOwner = seenAliases.get(lowerAlias);
        if (existingOwner && existingOwner.toLowerCase() !== lowerLemma) {
          pushIssue(
            'error',
            'ALIAS_COLLISION',
            `别名 "${alias}" 同时指向 "${existingOwner}" 与 "${lemma}"`
          );
        } else {
          seenAliases.set(lowerAlias, lemma);
        }
      }
    }

    const derivedIsCoreDict = deriveIsCoreDictByLevel(level);
    if (level) {
      levelBreakdown[level] = (levelBreakdown[level] || 0) + 1;
    }
    if (derivedIsCoreDict) {
      coreSnapshotEligibleCount += 1;
    } else if (KNOWN_LEVEL_SET.has(level)) {
      onlineOnlyCount += 1;
      if (level === '六级') cet6Count += 1;
    }

    candidates.push({
      clientItemId: clientItemId || matchedSeed?.clientItemId,
      vocabId,
      lemma,
      level,
      derivedIsCoreDict,
      ...(cefrLevel ? { cefrLevel } : {}),
      isPolyphone,
      pos,
      phonetic,
      chinese,
      englishDef,
      collocation,
      exampleSentence,
      audioFile,
      aliases,
      seedProvenance: matchedSeed,
      hasErrors: rowHasError,
    });
  });

  if (hasAnyClientItemId && !hasAnyAliases) {
    detectedFormat = 'by-letter-chunk';
  } else if (!hasAnyClientItemId && hasAnyAliases) {
    detectedFormat = 'syllabus-merged';
  }

  const errorCount = issues.filter((i) => i.severity === 'error').length;
  const warningCount = issues.filter((i) => i.severity === 'warning').length;

  return {
    sourceLabel,
    detectedFormat,
    totalCount: rawInput.length,
    validCount: candidates.filter((c) => !c.hasErrors).length,
    errorCount,
    warningCount,
    levelBreakdown,
    coreSnapshotEligibleCount,
    onlineOnlyCount,
    cet6Count,
    aliasEntryCount,
    aliasSurfaceCount,
    polyphoneCount,
    cefrSpecifiedCount,
    omittedFieldsPresentCount,
    issues,
    candidates,
  };
}

function createInitialMockState(): MockLexiconStoreState {
  return {
    items: [],
    batchJobs: [],
    irregularForms: [],
    snapshotVersion: '未构建',
    snapshotWordCount: 0,
    lastPublishedAt: null,
    generatedCount: A01_SAMPLE_BUNDLE.chunkItems.length,
    totalTargetCount: A01_SAMPLE_BUNDLE.totalSeedsInProject,
    datasetLabel: `A01 分卷 (${A01_SAMPLE_BUNDLE.chunkItems.length} 词)`,
    promptVersion: A01_SAMPLE_BUNDLE.promptVersion || 'v2.1',
  };
}

function loadMockState(): MockLexiconStoreState {
  try {
    const raw = localStorage.getItem(STORAGE_KEY_MOCK_STATE);
    if (!raw) return createInitialMockState();
    const parsed = JSON.parse(raw) as MockLexiconStoreState;
    if (parsed && Array.isArray(parsed.items)) {
      return parsed;
    }
    return createInitialMockState();
  } catch {
    return createInitialMockState();
  }
}

function saveMockState(state: MockLexiconStoreState) {
  try {
    localStorage.setItem(STORAGE_KEY_MOCK_STATE, JSON.stringify(state));
  } catch {
    // Ignore quota limits
  }
}

function normalizeBackendItem(raw: Record<string, unknown>): LexiconWorkbenchItem {
  const level = String(raw.level || '');
  const reviewStatus: LexiconReviewStatus =
    String(raw.reviewStatus ?? raw.review_status ?? 'draft') === 'approved' ? 'approved' : 'draft';
  const rawAudioStatus = String(raw.audioStatus ?? raw.audio_status ?? 'pending');
  const audioStatus: LexiconAudioStatus =
    rawAudioStatus === 'ready' || rawAudioStatus === 'failed' ? rawAudioStatus : 'pending';
  const audioVersion = Number(raw.audioVersion ?? raw.audio_version ?? 0);
  const ossSyncedVersion = Number(raw.ossSyncedVersion ?? raw.oss_synced_version ?? 0);
  const isCoreDict =
    raw.isCoreDict !== undefined
      ? Boolean(raw.isCoreDict)
      : raw.is_core_dict !== undefined
      ? Boolean(raw.is_core_dict)
      : deriveIsCoreDictByLevel(level);
  const cefrRaw = raw.cefrLevel ?? raw.cefr_level;
  const cefrLevel =
    typeof cefrRaw === 'string' && CEFR_SET.has(cefrRaw) ? (cefrRaw as CefrLevel) : null;

  const vocabId = String(raw.vocabId ?? raw.vocab_id ?? '');
  const lemma = String(raw.lemma ?? '');
  const seeds = buildSeedMaps();
  const matchedSeed =
    seeds.byVocabId.get(vocabId) || seeds.byLemma.get(lemma.toLowerCase()) || null;

  const aliasesRaw = Array.isArray(raw.aliases)
    ? raw.aliases.map((a) => String(a).trim()).filter(Boolean)
    : matchedSeed?.aliases || [];

  return {
    vocabId,
    lemma,
    level,
    cefrLevel,
    isCoreDict,
    dictTier: String(raw.dictTier ?? raw.dict_tier ?? (isCoreDict ? 'core' : 'extended')) === 'extended' ? 'extended' : 'core',
    isPolyphone: Boolean(raw.isPolyphone ?? raw.is_polyphone),
    pos: String(raw.pos ?? ''),
    phonetic: String(raw.phonetic ?? ''),
    chinese: String(raw.chinese ?? ''),
    englishDef: String(raw.englishDef ?? raw.english_def ?? ''),
    collocation: String(raw.collocation ?? ''),
    exampleSentence: String(raw.exampleSentence ?? raw.example_sentence ?? ''),
    audioFile: String(raw.audioFile ?? raw.audio_file ?? (vocabId ? `${vocabId}.mp3` : '')),
    aliases: aliasesRaw,
    source: String(raw.source ?? 'syllabus_init'),
    clientItemId: raw.clientItemId ? String(raw.clientItemId) : matchedSeed?.clientItemId,
    reviewStatus,
    audioStatus,
    rowVersion: Number(raw.rowVersion ?? raw.row_version ?? 1),
    audioVersion,
    ossSyncedVersion,
    unsyncedOss:
      raw.unsyncedOss !== undefined
        ? Boolean(raw.unsyncedOss)
        : reviewStatus === 'approved' && audioVersion > ossSyncedVersion,
    batchJobId: raw.batchJobId ? String(raw.batchJobId) : undefined,
    updatedAt: String(raw.updatedAt ?? raw.updated_at ?? nowIso()),
    lastError: raw.lastError ? String(raw.lastError) : null,
    seedProvenance: matchedSeed,
  };
}

function applyListFilters(items: LexiconWorkbenchItem[], query: LexiconListQuery): LexiconWorkbenchItem[] {
  let out = items;
  const search = (query.search || '').trim().toLowerCase();
  if (search) {
    out = out.filter(
      (it) =>
        it.lemma.toLowerCase().includes(search) ||
        it.vocabId.toLowerCase().includes(search) ||
        it.chinese.toLowerCase().includes(search) ||
        it.aliases.some((a) => a.toLowerCase().includes(search)) ||
        (it.clientItemId || '').toLowerCase().includes(search)
    );
  }
  if (query.level) {
    out = out.filter((it) => it.level === query.level);
  }
  if (query.preset === 'cet6') {
    out = out.filter((it) => it.level === '六级');
  } else if (query.preset === 'aliases') {
    out = out.filter((it) => it.aliases.length > 0);
  } else if (query.preset === 'polyphone') {
    out = out.filter((it) => it.isPolyphone);
  } else if (query.preset === 'draft') {
    out = out.filter((it) => it.reviewStatus === 'draft');
  } else if (query.preset === 'approved') {
    out = out.filter((it) => it.reviewStatus === 'approved');
  } else if (query.preset === 'missing_audio') {
    out = out.filter((it) => it.audioStatus !== 'ready');
  } else if (query.preset === 'unsynced_oss') {
    out = out.filter((it) => it.unsyncedOss || (it.reviewStatus === 'approved' && it.audioVersion > it.ossSyncedVersion));
  }

  if (query.isCoreDict !== '' && query.isCoreDict !== undefined) {
    out = out.filter((it) => it.isCoreDict === query.isCoreDict);
  }
  if (query.reviewStatus) {
    out = out.filter((it) => it.reviewStatus === query.reviewStatus);
  }
  if (query.audioStatus) {
    out = out.filter((it) => it.audioStatus === query.audioStatus);
  }
  if (query.isPolyphone !== '' && query.isPolyphone !== undefined) {
    out = out.filter((it) => it.isPolyphone === query.isPolyphone);
  }
  if (query.unsyncedOss) {
    out = out.filter((it) => it.unsyncedOss);
  }
  if (query.batchJobId) {
    out = out.filter((it) => it.batchJobId === query.batchJobId);
  }
  if (query.vocabIds && query.vocabIds.length > 0) {
    const idSet = new Set(query.vocabIds);
    out = out.filter((it) => idSet.has(it.vocabId));
  }
  if (query.sourceFilter === 'curated') {
    out = out.filter((it) => it.source.toLowerCase() === 'curated');
  }
  return out;
}

function speakWordInBrowser(text: string, pron: 1 | 2): Promise<{ method: 'speechSynthesis' | 'tone' }> {
  return new Promise((resolve) => {
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      try {
        window.speechSynthesis.cancel();
        const utter = new SpeechSynthesisUtterance(text);
        utter.lang = 'en-US';
        utter.rate = pron === 2 ? 0.88 : 0.96;
        utter.pitch = pron === 2 ? 1.08 : 1.0;
        utter.onend = () => resolve({ method: 'speechSynthesis' });
        utter.onerror = () => resolve({ method: 'speechSynthesis' });
        window.speechSynthesis.speak(utter);
        // Safety resolve if speechSynthesis hangs silently in headless environment
        setTimeout(() => resolve({ method: 'speechSynthesis' }), 1500);
        return;
      } catch {
        // fallback below
      }
    }
    resolve({ method: 'tone' });
  });
}

const STORAGE_KEY_DATASOURCE = 'eat_workbench_lexicon_datasource_v1';

function loadStoredDataSource(): LexiconDataSourceMode {
  try {
    if (typeof sessionStorage !== 'undefined') {
      const raw = sessionStorage.getItem(STORAGE_KEY_DATASOURCE);
      if (raw === 'backend' || raw === 'mock') return raw;
    }
  } catch {
    // ignore storage errors
  }
  return 'mock';
}

export function createTeacherLexiconService(api: EatApiClient = defaultApiClient) {
  let mockState: MockLexiconStoreState = loadMockState();
  let dataSource: LexiconDataSourceMode = loadStoredDataSource();
  let lastBackendSummary: LexiconDashboardSummary | null = null;

  const persistMock = () => saveMockState(mockState);

  const getDataSource = (): LexiconDataSourceMode => dataSource;
  const setDataSource = (mode: LexiconDataSourceMode) => {
    dataSource = mode;
    try {
      if (typeof sessionStorage !== 'undefined') {
        sessionStorage.setItem(STORAGE_KEY_DATASOURCE, mode);
      }
    } catch {
      // ignore storage errors
    }
  };

  const resetMockWorkspace = () => {
    mockState = createInitialMockState();
    persistMock();
  };

  const updateGeneratedMeta = (generatedCount: number, totalTargetCount: number, datasetLabel: string) => {
    mockState.generatedCount = generatedCount;
    mockState.totalTargetCount = totalTargetCount;
    mockState.datasetLabel = datasetLabel;
    persistMock();
  };

  const probeBackendLexiconSupport = async (): Promise<{
    lexiconListReady: boolean;
    batchEndpointsReady: boolean;
    backendTotalCount?: number;
    message: string;
  }> => {
    try {
      const listResp = await api.request<{ items?: unknown[]; total?: number }>('/api/workbench/lexicon', {
        method: 'GET',
        query: { page: 1, pageSize: 5 },
      });
      const total = Number(listResp?.total ?? (Array.isArray(listResp?.items) ? listResp.items.length : 0));
      // Check if v2.1 batch endpoint exists cleanly (avoid false positive from @Get(':vocabId') 400 regex error)
      let batchReady = false;
      try {
        await api.request('/api/workbench/lexicon/batch-jobs', { method: 'GET' });
        batchReady = true;
      } catch {
        batchReady = false;
      }
      return {
        lexiconListReady: true,
        batchEndpointsReady: batchReady,
        backendTotalCount: total,
        message: batchReady
          ? `Backend V2.1 云字典已连通（RDS 当前 ${total} 词；batch-upsert / batch-jobs / batch-approve 已就绪）`
          : `Backend V1.1 云字典已连通（RDS 当前 ${total} 词）；批量接口待就绪`,
      };
    } catch (err) {
      return {
        lexiconListReady: false,
        batchEndpointsReady: false,
        message:
          err instanceof Error
            ? `未检测到线上云字典接口，继续使用 Mock 契约演练（${err.message.slice(0, 120)}）`
            : 'Backend 云字典接口未就绪',
      };
    }
  };

  const fetchBackendPages = async (
    query: Record<string, string | number | boolean | undefined> = {},
    maxPages = 100
  ): Promise<{ items: LexiconWorkbenchItem[]; total: number }> => {
    const firstRes = await api.request<{ items?: Record<string, unknown>[]; total?: number }>(
      '/api/workbench/lexicon',
      { method: 'GET', query: { ...query, page: 1, pageSize: 100 } }
    );
    const firstBatch = (firstRes.items || []).map(normalizeBackendItem);
    const reportedTotal = Number(firstRes.total ?? firstBatch.length);
    const collected: LexiconWorkbenchItem[] = [...firstBatch];

    if (collected.length >= reportedTotal || firstBatch.length < 100 || maxPages <= 1) {
      return { items: collected, total: reportedTotal || collected.length };
    }

    const totalPages = Math.min(maxPages, Math.ceil(reportedTotal / 100));
    const CONCURRENCY = 4;
    for (let startPage = 2; startPage <= totalPages; startPage += CONCURRENCY) {
      const pageNums: number[] = [];
      for (let p = startPage; p < startPage + CONCURRENCY && p <= totalPages; p++) {
        pageNums.push(p);
      }
      const batches = await Promise.all(
        pageNums.map(async (p) => {
          const res = await api.request<{ items?: Record<string, unknown>[]; total?: number }>(
            '/api/workbench/lexicon',
            { method: 'GET', query: { ...query, page: p, pageSize: 100 } }
          );
          return (res.items || []).map(normalizeBackendItem);
        })
      );
      for (const batch of batches) {
        collected.push(...batch);
      }
    }

    return { items: collected, total: reportedTotal || collected.length };
  };

  const fetchAllWorkbenchItems = async (): Promise<{ items: LexiconWorkbenchItem[]; total: number }> => {
    if (dataSource === 'backend') {
      return fetchBackendPages({}, 100);
    }
    return {
      items: mockState.items.map((it) => ({ ...it, aliases: [...it.aliases] })),
      total: mockState.items.length,
    };
  };

  const getDashboardSummary = async (): Promise<LexiconDashboardSummary> => {
    const localIdx = await fetchLocalVolumeIndex().catch(() => null);
    const realGeneratedCount = localIdx ? localIdx.completedWords : mockState.generatedCount;
    const realTotalTarget = localIdx ? localIdx.totalSeeds : mockState.totalTargetCount;

    if (dataSource === 'backend') {
      try {
        const [{ items, total: totalInRds }, manifest] = await Promise.all([
          fetchBackendPages({}, 100),
          api
            .request<Record<string, unknown>>('/api/lexicon/manifest', {
              method: 'GET',
              skipAuthHeader: true,
            })
            .catch(() => null),
        ]);
        const draftCount = items.filter((i) => i.reviewStatus === 'draft').length;
        const approvedCount = items.filter((i) => i.reviewStatus === 'approved').length;
        const audioReadyCount = items.filter((i) => i.audioStatus === 'ready').length;
        const audioPendingCount = items.filter((i) => i.audioStatus === 'pending').length;
        const audioFailedCount = items.filter((i) => i.audioStatus === 'failed').length;
        const publishedCount = items.filter(
          (i) => i.reviewStatus === 'approved' && i.audioStatus === 'ready' && !i.unsyncedOss
        ).length;
        const unsyncedOssCount = items.filter((i) => i.unsyncedOss).length;
        const manifestSnap =
          manifest?.snapshot && typeof manifest.snapshot === 'object'
            ? (manifest.snapshot as Record<string, unknown>)
            : null;
        const latestSnapshotWordCount = Number(
          manifest?.entryCount ??
            manifest?.wordCount ??
            manifest?.totalWords ??
            manifest?.coreWordCount ??
            manifest?.count ??
            manifestSnap?.entryCount ??
            manifestSnap?.wordCount ??
            manifestSnap?.totalWords ??
            0
        );
        const backendAliasSum = items.reduce((s, i) => s + i.aliases.length, 0);
        const resolvedAliasCount = Number(
          manifest?.formsCount ??
            manifest?.aliasCount ??
            (backendAliasSum > 2 ? backendAliasSum : localIdx?.totalAliases ?? backendAliasSum)
        );
        const backendSummary: LexiconDashboardSummary = {
          dataSource: 'backend',
          datasetLabel: `Backend RDS (${api.getBaseUrl()})`,
          promptVersion: localIdx?.promptVersion || mockState.promptVersion,
          generatedCount: realGeneratedCount,
          totalTargetCount: realTotalTarget,
          importedCount: totalInRds,
          draftCount,
          approvedCount,
          coreSnapshotEligibleCount: items.filter((i) => i.isCoreDict).length,
          onlineOnlyCount: items.filter((i) => !i.isCoreDict).length,
          audioReadyCount,
          audioPendingCount,
          audioFailedCount,
          publishedCount,
          unsyncedOssCount,
          latestSnapshotVersion: String(manifest?.version ?? manifest?.snapshotVersion ?? 'online'),
          latestSnapshotWordCount,
          lastPublishedAt: manifest?.updatedAt ? String(manifest.updatedAt) : null,
          aliasCount: resolvedAliasCount,
        };
        lastBackendSummary = backendSummary;
        return backendSummary;
      } catch (err) {
        console.warn('[teacherLexiconService] getDashboardSummary backend fetch failed, keeping backend state:', err);
        if (lastBackendSummary) {
          return { ...lastBackendSummary, generatedCount: realGeneratedCount, totalTargetCount: realTotalTarget };
        }
        return {
          dataSource: 'backend',
          datasetLabel: `Backend RDS (${api.getBaseUrl()})`,
          promptVersion: localIdx?.promptVersion || mockState.promptVersion,
          generatedCount: realGeneratedCount,
          totalTargetCount: realTotalTarget,
          importedCount: 0,
          draftCount: 0,
          approvedCount: 0,
          coreSnapshotEligibleCount: 0,
          onlineOnlyCount: 0,
          audioReadyCount: 0,
          audioPendingCount: 0,
          audioFailedCount: 0,
          publishedCount: 0,
          unsyncedOssCount: 0,
          latestSnapshotVersion: '加载中',
          latestSnapshotWordCount: 0,
          lastPublishedAt: null,
          aliasCount: 0,
        };
      }
    }

    const items = mockState.items;
    return {
      dataSource: 'mock',
      datasetLabel: mockState.datasetLabel,
      promptVersion: localIdx?.promptVersion || mockState.promptVersion,
      generatedCount: realGeneratedCount,
      totalTargetCount: realTotalTarget,
      importedCount: items.length,
      draftCount: items.filter((i) => i.reviewStatus === 'draft').length,
      approvedCount: items.filter((i) => i.reviewStatus === 'approved').length,
      coreSnapshotEligibleCount: items.filter((i) => i.isCoreDict).length,
      onlineOnlyCount: items.filter((i) => !i.isCoreDict).length,
      audioReadyCount: items.filter((i) => i.audioStatus === 'ready').length,
      audioPendingCount: items.filter((i) => i.audioStatus === 'pending').length,
      audioFailedCount: items.filter((i) => i.audioStatus === 'failed').length,
      publishedCount: items.filter(
        (i) => i.reviewStatus === 'approved' && i.audioStatus === 'ready' && !i.unsyncedOss && i.ossSyncedVersion > 0
      ).length,
      unsyncedOssCount: items.filter(
        (i) => i.reviewStatus === 'approved' && (i.unsyncedOss || i.audioVersion > i.ossSyncedVersion || i.ossSyncedVersion === 0)
      ).length,
      latestSnapshotVersion: mockState.snapshotVersion,
      latestSnapshotWordCount: mockState.snapshotWordCount,
      lastPublishedAt: mockState.lastPublishedAt,
      aliasCount: mockState.irregularForms.length,
    };
  };

  const listLexicon = async (query: LexiconListQuery = {}): Promise<LexiconListResponse> => {
    const page = query.page ?? 1;
    const pageSize = Math.min(100, query.pageSize ?? 25);

    if (dataSource === 'backend') {
      const needsClientFallbackFilter =
        query.preset === 'aliases' ||
        query.preset === 'missing_audio' ||
        query.preset === 'unsynced_oss' ||
        Boolean(query.unsyncedOss) ||
        Boolean(query.batchJobId) ||
        Boolean(query.vocabIds && query.vocabIds.length > 0) ||
        Boolean(query.sourceFilter);

      const resolvedLevel = query.level || (query.preset === 'cet6' ? '六级' : undefined);

      const backendQuery = {
        q: query.search?.trim() || undefined,
        level: resolvedLevel,
        isCoreDict: query.isCoreDict === '' ? undefined : query.isCoreDict,
        reviewStatus:
          query.reviewStatus ||
          (query.preset === 'draft' ? 'draft' : query.preset === 'approved' ? 'approved' : undefined),
        audioStatus: query.audioStatus || undefined,
        isPolyphone:
          query.isPolyphone !== '' && query.isPolyphone !== undefined
            ? query.isPolyphone
            : query.preset === 'polyphone'
            ? true
            : undefined,
      };

      if (needsClientFallbackFilter) {
        const { items: allItems } = await fetchBackendPages(backendQuery, 100);
        const filtered = applyListFilters(allItems, query);
        const start = (page - 1) * pageSize;
        return {
          items: filtered.slice(start, start + pageSize),
          total: filtered.length,
          page,
          pageSize,
        };
      }

      const resp = await api.request<{
        items?: Record<string, unknown>[];
        total?: number;
        page?: number;
        pageSize?: number;
      }>('/api/workbench/lexicon', {
        method: 'GET',
        query: {
          ...backendQuery,
          page,
          pageSize,
        },
      });
      const normalized = (resp.items || []).map(normalizeBackendItem);
      return {
        items: normalized,
        total: Number(resp.total ?? normalized.length),
        page: Number(resp.page ?? page),
        pageSize: Number(resp.pageSize ?? pageSize),
      };
    }

    const filtered = applyListFilters(mockState.items, query);
    const start = (page - 1) * pageSize;
    return {
      items: filtered.slice(start, start + pageSize),
      total: filtered.length,
      page,
      pageSize,
    };
  };

  const getLexiconDetail = async (vocabId: string): Promise<LexiconWorkbenchItem> => {
    if (dataSource === 'backend') {
      const raw = await api.request<Record<string, unknown>>(
        `/api/workbench/lexicon/${encodeURIComponent(vocabId)}`,
        { method: 'GET' }
      );
      return normalizeBackendItem(raw);
    }
    const found = mockState.items.find((i) => i.vocabId === vocabId);
    if (!found) throw new Error(`Mock RDS 中未找到词条 ${vocabId}`);
    return { ...found };
  };

  const updateLexiconItem = async (
    vocabId: string,
    payload: {
      expectedRowVersion: number;
      pos: string;
      phonetic: string;
      chinese: string;
      englishDef: string;
      collocation: string;
      exampleSentence: string;
      cefrLevel: CefrLevel | null;
      isPolyphone: boolean;
      isCoreDict: boolean;
      aliases: string[];
      reviewStatus: LexiconReviewStatus;
      audioFile: string;
    }
  ): Promise<LexiconWorkbenchItem> => {
    if (payload.isPolyphone) {
      const aligned = [
        payload.pos,
        payload.phonetic,
        payload.chinese,
        payload.englishDef,
        payload.collocation,
        payload.audioFile,
      ];
      const bad = aligned.some((v) => v.split('|').length !== 2 || v.split('|').some((s) => !s.trim()));
      if (bad) {
        throw new Error('多音词的词性、音标、中文、英文释义、搭配和音频文件必须严格按 "|" 分成 2 组且每组非空。');
      }
    }

    if (dataSource === 'backend') {
      const updatedRaw = await api.request<Record<string, unknown>>(
        `/api/workbench/lexicon/${encodeURIComponent(vocabId)}`,
        {
          method: 'PUT',
          body: {
            expectedRowVersion: payload.expectedRowVersion,
            pos: payload.pos,
            phonetic: payload.phonetic,
            chinese: payload.chinese,
            englishDef: payload.englishDef,
            collocation: payload.collocation,
            exampleSentence: payload.exampleSentence,
            isPolyphone: payload.isPolyphone,
            isCoreDict: payload.isCoreDict,
            dictTier: payload.isCoreDict ? 'core' : 'extended',
            reviewStatus: payload.reviewStatus,
          },
        }
      );
      return normalizeBackendItem(updatedRaw);
    }

    const idx = mockState.items.findIndex((i) => i.vocabId === vocabId);
    if (idx < 0) throw new Error(`未找到词条 ${vocabId}`);
    const current = mockState.items[idx];
    if (current.rowVersion !== payload.expectedRowVersion) {
      throw new Error(
        `乐观锁版本冲突 (HTTP 409)：期望 rowVersion=${payload.expectedRowVersion}，当前最新为 ${current.rowVersion}。请刷新后合并。`
      );
    }

    const updated: LexiconWorkbenchItem = {
      ...current,
      pos: payload.pos.trim(),
      phonetic: payload.phonetic.trim(),
      chinese: payload.chinese.trim(),
      englishDef: payload.englishDef.trim(),
      collocation: payload.collocation.trim(),
      exampleSentence: payload.exampleSentence.trim(),
      cefrLevel: payload.cefrLevel,
      isPolyphone: payload.isPolyphone,
      isCoreDict: payload.isCoreDict,
      dictTier: payload.isCoreDict ? 'core' : 'extended',
      aliases: Array.from(new Set(payload.aliases.map((a) => a.trim()).filter(Boolean))),
      reviewStatus: payload.reviewStatus,
      audioFile: payload.audioFile.trim(),
      rowVersion: current.rowVersion + 1,
      unsyncedOss: payload.reviewStatus === 'approved' ? true : current.unsyncedOss,
      stagedConflict: null,
      updatedAt: nowIso(),
    };

    mockState.items[idx] = updated;
    // Sync irregular_forms aliases for this lemma
    mockState.irregularForms = mockState.irregularForms.filter(
      (f) => !(f.lemma === updated.lemma && f.formType === 'alias')
    );
    for (const alias of updated.aliases) {
      if (!mockState.irregularForms.some((f) => f.surfaceForm.toLowerCase() === alias.toLowerCase())) {
        mockState.irregularForms.push({
          surfaceForm: alias,
          lemma: updated.lemma,
          formType: 'alias',
          source: 'workbench_edit',
        });
      }
    }
    persistMock();
    return { ...updated };
  };

  const regenerateItemAudio = async (
    vocabId: string,
    payload: {
      expectedRowVersion: number;
      pron: 1 | 2;
      syncImmediately?: boolean;
      audioBase64?: string;
      simulateFailure?: boolean;
    }
  ): Promise<LexiconWorkbenchItem> => {
    if (dataSource === 'backend') {
      const res = await api.request<Record<string, unknown>>(
        `/api/workbench/lexicon/${encodeURIComponent(vocabId)}/regenerate-audio`,
        {
          method: 'POST',
          body: {
            expectedRowVersion: payload.expectedRowVersion,
            pron: payload.pron,
            syncImmediately: Boolean(payload.syncImmediately),
            ...(payload.audioBase64 ? { audioBase64: payload.audioBase64 } : {}),
          },
        }
      );
      if (res && (res.vocabId || res.vocab_id)) {
        return normalizeBackendItem(res);
      }
      return getLexiconDetail(vocabId);
    }

    const idx = mockState.items.findIndex((i) => i.vocabId === vocabId);
    if (idx < 0) throw new Error(`未找到词条 ${vocabId}`);
    const current = mockState.items[idx];
    if (current.rowVersion !== payload.expectedRowVersion) {
      throw new Error(`乐观锁冲突 (HTTP 409)：当前 rowVersion=${current.rowVersion}`);
    }

    if (payload.simulateFailure) {
      const failedItem: LexiconWorkbenchItem = {
        ...current,
        audioStatus: 'failed',
        lastError: `TTS 第 ${payload.pron} 音合成超时 (演练模拟失败)`,
        rowVersion: current.rowVersion + 1,
        updatedAt: nowIso(),
      };
      mockState.items[idx] = failedItem;
      persistMock();
      return { ...failedItem };
    }

    const nextAudioVer = Math.max(1, current.audioVersion + 1);
    const updated: LexiconWorkbenchItem = {
      ...current,
      audioStatus: 'ready',
      audioVersion: nextAudioVer,
      ossSyncedVersion: payload.syncImmediately ? nextAudioVer : current.ossSyncedVersion,
      unsyncedOss: payload.syncImmediately ? false : current.reviewStatus === 'approved' || current.unsyncedOss,
      rowVersion: current.rowVersion + 1,
      lastError: null,
      updatedAt: nowIso(),
    };
    mockState.items[idx] = updated;
    persistMock();
    return { ...updated };
  };

  const playDraftAudio = async (
    vocabId: string,
    pron: 1 | 2,
    fallbackText: string
  ): Promise<{ source: 'backend-rds' | 'mock-tts'; detail: string }> => {
    if (dataSource === 'backend') {
      const cleanBase = api.getBaseUrl().replace(/\/+$/, '');
      const query = pron === 2 ? `?pron=2&_t=${Date.now()}` : `?_t=${Date.now()}`;
      const url = `${cleanBase}/api/workbench/lexicon/${encodeURIComponent(vocabId)}/audio${query}`;
      const resp = await fetch(url, {
        headers: {
          'x-eat-auth-uid': api.getAuthUid().trim(),
        },
      });
      if (!resp.ok) {
        throw new Error(`拉取草稿音频失败 (HTTP ${resp.status})`);
      }
      const blob = await resp.blob();
      const objUrl = URL.createObjectURL(blob);
      const audio = new Audio(objUrl);
      audio.onended = () => URL.revokeObjectURL(objUrl);
      audio.onerror = () => URL.revokeObjectURL(objUrl);
      await audio.play();
      return {
        source: 'backend-rds',
        detail: `已从 Backend RDS 试听草稿音频 ${vocabId}${pron === 2 ? ' (第 2 音)' : ''}`,
      };
    }

    const spoken = await speakWordInBrowser(fallbackText, pron);
    return {
      source: 'mock-tts',
      detail:
        spoken.method === 'speechSynthesis'
          ? `Mock 草稿试听 (${pron === 2 ? '第 2 音' : '第 1 音'})：已通过浏览器 en-US TTS 朗读 “${fallbackText}”`
          : `Mock 草稿试听完成（当前环境不支持 speechSynthesis）：“${fallbackText}”`,
    };
  };

  const STORAGE_KEY_AZURE_PREFS = 'eat_workbench_azure_tts_prefs_v1';

  const getAzureTtsPrefs = (): { voiceName: string; proxyUrl: string } => {
    try {
      const raw = localStorage.getItem(STORAGE_KEY_AZURE_PREFS);
      if (raw) {
        const parsed = JSON.parse(raw) as { voiceName?: string; proxyUrl?: string };
        return {
          voiceName: parsed.voiceName || 'en-US-JennyNeural',
          proxyUrl: parsed.proxyUrl ?? '',
        };
      }
    } catch {
      // ignore storage errors
    }
    return { voiceName: 'en-US-JennyNeural', proxyUrl: '' };
  };

  const saveAzureTtsPrefs = (prefs: { voiceName: string; proxyUrl: string }) => {
    let sanitizedProxy = (prefs.proxyUrl || '').trim();
    if (sanitizedProxy) {
      try {
        const u = new URL(sanitizedProxy);
        sanitizedProxy = `${u.protocol}//${u.hostname}${u.port ? `:${u.port}` : ''}`;
      } catch {
        // keep as typed if incomplete
      }
    }
    try {
      localStorage.setItem(
        STORAGE_KEY_AZURE_PREFS,
        JSON.stringify({ voiceName: prefs.voiceName, proxyUrl: sanitizedProxy })
      );
    } catch {
      // ignore storage errors
    }
  };

  const getAzureTtsStatus = async (): Promise<AzureTtsStatus> => {
    try {
      const res = await fetch('/api/local-lexicon/azure-tts/status');
      const ct = res.headers.get('content-type') || '';
      if (!res.ok || !ct.includes('application/json')) {
        throw new Error('本地 Node 服务端不可用');
      }
      return (await res.json()) as AzureTtsStatus;
    } catch {
      return {
        available: false,
        configured: false,
        region: 'eastus',
        defaultVoice: 'en-US-JennyNeural',
        envProxyConfigured: false,
        envProxyDisplay: '',
        outputFormat: 'audio-24khz-48kbitrate-mono-mp3',
      };
    }
  };

  const synthesizeViaLocalAzureTts = async (params: {
    text: string;
    ipa?: string;
    voiceName?: string;
    region?: string;
    proxyUrl?: string;
    usePhoneme?: boolean;
  }): Promise<{
    audioBase64: string;
    byteLength: number;
    contentType: string;
    outputFormat: string;
    voiceName: string;
    region: string;
    viaProxy: boolean;
  }> => {
    const prefs = getAzureTtsPrefs();
    const requestBody = JSON.stringify({
      ...params,
      voiceName: params.voiceName || prefs.voiceName,
      proxyUrl: params.proxyUrl !== undefined ? params.proxyUrl : prefs.proxyUrl,
    });

    let res: Response | null = null;
    let lastNetworkErr: unknown = null;
    for (let attempt = 1; attempt <= 2; attempt++) {
      try {
        res = await fetch('/api/local-lexicon/azure-tts/synthesize', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: requestBody,
        });
        break;
      } catch (err) {
        lastNetworkErr = err;
        if (attempt < 2) {
          await new Promise((r) => setTimeout(r, 400));
        }
      }
    }
    if (!res) {
      const detail = lastNetworkErr instanceof Error ? lastNetworkErr.message : String(lastNetworkErr);
      throw new Error(
        `连接本地代理 TTS 服务失败 (${detail})：请确认本地 npm run dev 仍在运行且网络代理可用。`
      );
    }
    const ct = res.headers.get('content-type') || '';
    if (!ct.includes('application/json')) {
      throw new Error('当前运行环境未挂载本地 Node 服务端，请在本地运行 npm run dev 使用代理 TTS。');
    }
    const payload = (await res.json()) as Record<string, unknown>;
    if (!res.ok) {
      throw new Error(String(payload.error || `Azure TTS 合成失败 (HTTP ${res.status})`));
    }
    return payload as {
      audioBase64: string;
      byteLength: number;
      contentType: string;
      outputFormat: string;
      voiceName: string;
      region: string;
      viaProxy: boolean;
    };
  };

  const synthesizeAndUploadToBackend = async (
    vocabId: string,
    options: {
      pron?: 1 | 2;
      syncImmediately?: boolean;
      voiceName?: string;
      proxyUrl?: string;
      overridePhonetic?: string;
      overrideLemma?: string;
    } = {}
  ): Promise<LexiconWorkbenchItem> => {
    const detail = await getLexiconDetail(vocabId);
    const pron = options.pron ?? 1;
    const lemmaText = (options.overrideLemma || detail.lemma).trim();
    const phoneticStr = (options.overridePhonetic ?? detail.phonetic).trim();
    const ipaSegments = phoneticStr.split('|').map((s) => s.trim());
    const ipa = ipaSegments[pron - 1] || ipaSegments[0] || '';
    const usePhoneme = Boolean(detail.isPolyphone || pron === 2);

    const tts = await synthesizeViaLocalAzureTts({
      text: lemmaText,
      ipa,
      voiceName: options.voiceName,
      proxyUrl: options.proxyUrl,
      usePhoneme,
    });

    return regenerateItemAudio(vocabId, {
      expectedRowVersion: detail.rowVersion,
      pron,
      syncImmediately: Boolean(options.syncImmediately),
      audioBase64: tts.audioBase64,
    });
  };

  const submitBatchImport = async (
    report: LexiconPreflightReport,
    options: {
      conflictPolicy: 'skip_approved' | 'stage_conflict';
      synthesizeAudio: boolean;
      simulateFailuresForTest: boolean;
    },
    onProgress?: (job: LexiconBatchJob) => void
  ): Promise<LexiconBatchJob> => {
    const validCandidates = report.candidates.filter((c) => !c.hasErrors);
    if (validCandidates.length === 0) {
      throw new Error('预检清单中没有可通过的合法词条，请先修复阻塞项。');
    }

    if (dataSource === 'backend') {
      const jobId = `backend_upsert_${Date.now().toString(36)}`;
      const startedAt = nowIso();
      const jobItems: LexiconBatchJobItem[] = validCandidates.map((c) => ({
        clientItemId: c.clientItemId,
        vocabId: c.vocabId,
        lemma: c.lemma,
        level: c.level,
        isPolyphone: c.isPolyphone,
        aliasesCount: c.aliases.length,
        status: 'queued',
        audioStatus: 'pending',
        updatedAt: startedAt,
      }));
      const job: LexiconBatchJob = {
        jobId,
        sourceLabel: report.sourceLabel,
        status: 'running',
        conflictPolicy: options.conflictPolicy,
        synthesizeAudio: options.synthesizeAudio,
        simulateFailuresForTest: false,
        createdAt: startedAt,
        updatedAt: startedAt,
        counts: {
          total: validCandidates.length,
          succeeded: 0,
          skippedApproved: 0,
          conflicts: 0,
          failed: 0,
          audioReady: 0,
          audioFailed: 0,
        },
        items: jobItems,
      };
      onProgress?.({ ...job, items: [...job.items], counts: { ...job.counts } });

      const CHUNK_SIZE = 50;
      const savedVocabIds: string[] = [];

      // Preload existing backend items so draft rows carry expectedRowVersion and approved rows can be protected
      const existingMap = new Map<string, LexiconWorkbenchItem>();
      try {
        if (validCandidates.length <= 5) {
          await Promise.all(
            validCandidates.map(async (c) => {
              try {
                const detail = await getLexiconDetail(c.vocabId);
                existingMap.set(detail.vocabId, detail);
              } catch {
                // New item (404 expected)
              }
            })
          );
        } else {
          const { items: existingItems } = await fetchBackendPages({}, 100);
          for (const it of existingItems) {
            existingMap.set(it.vocabId, it);
          }
        }
      } catch {
        // Proceed without preload if unreachable
      }

      for (let start = 0; start < validCandidates.length; start += CHUNK_SIZE) {
        const slice = validCandidates.slice(start, start + CHUNK_SIZE);
        const upsertIndices: number[] = [];
        const upsertItems: Array<Record<string, unknown>> = [];

        for (let j = 0; j < slice.length; j++) {
          const c = slice[j];
          const existing = existingMap.get(c.vocabId);
          if (existing && existing.reviewStatus === 'approved' && options.conflictPolicy === 'skip_approved') {
            const jobItem = job.items[start + j];
            jobItem.status = 'skipped_approved';
            jobItem.audioStatus = existing.audioStatus;
            jobItem.updatedAt = nowIso();
            job.counts.skippedApproved += 1;
            continue;
          }
          upsertIndices.push(j);
          upsertItems.push({
            vocabId: c.vocabId,
            lemma: c.lemma,
            pos: c.pos,
            phonetic: c.phonetic,
            chinese: c.chinese,
            englishDef: c.englishDef,
            collocation: c.collocation,
            exampleSentence: c.exampleSentence,
            level: c.level,
            ...(c.cefrLevel ? { cefrLevel: c.cefrLevel } : {}),
            isPolyphone: c.isPolyphone,
            audioFile: c.audioFile,
            aliases: c.aliases,
            ...(existing ? { expectedRowVersion: existing.rowVersion } : {}),
          });
        }

        if (upsertItems.length > 0) {
          const res = await api.request<{
            dryRun?: boolean;
            items?: Array<{
              index?: number;
              vocabId?: string | null;
              status?: string;
              rowVersion?: number;
              statusCode?: number;
              message?: string;
            }>;
          }>('/api/workbench/lexicon/batch-upsert', {
            method: 'POST',
            body: {
              dryRun: false,
              items: upsertItems,
            },
          });

          const returned = res.items || [];
          for (let k = 0; k < upsertIndices.length; k++) {
            const j = upsertIndices[k];
            const cand = slice[j];
            const itemResp = returned[k] || {};
            const jobItem = job.items[start + j];
            const st = String(itemResp.status || '');
            if (st === 'saved_draft' || st === 'unchanged' || st === 'created' || st === 'updated') {
              jobItem.status = 'saved_draft';
              job.counts.succeeded += 1;
              savedVocabIds.push(jobItem.vocabId);

              // Ensure 六级 (and any CORE_SNAPSHOT_EAT_LEVELS) has isCoreDict=true in RDS
              const desiredCore = deriveIsCoreDictByLevel(cand.level);
              const existing = existingMap.get(cand.vocabId);
              if (desiredCore && (!existing || !existing.isCoreDict)) {
                try {
                  const detail = await getLexiconDetail(cand.vocabId);
                  if (!detail.isCoreDict || detail.dictTier !== 'core') {
                    await updateLexiconItem(cand.vocabId, {
                      expectedRowVersion: detail.rowVersion,
                      pos: detail.pos,
                      phonetic: detail.phonetic,
                      chinese: detail.chinese,
                      englishDef: detail.englishDef,
                      collocation: detail.collocation,
                      exampleSentence: detail.exampleSentence,
                      cefrLevel: detail.cefrLevel,
                      isPolyphone: detail.isPolyphone,
                      isCoreDict: true,
                      aliases: detail.aliases,
                      reviewStatus: detail.reviewStatus,
                      audioFile: detail.audioFile,
                    });
                  }
                } catch {
                  // Ignore non-fatal promotion failure; user can also adjust in review tab
                }
              }
            } else if (st === 'skipped_approved') {
              jobItem.status = 'skipped_approved';
              job.counts.skippedApproved += 1;
            } else if (st === 'conflict' || st === 'staged_conflict' || itemResp.statusCode === 409) {
              jobItem.status = 'staged_conflict';
              jobItem.errorCode = 'HTTP_409';
              jobItem.errorMessage = itemResp.message || '与库内已有词条版本或词形冲突';
              job.counts.conflicts += 1;
            } else {
              jobItem.status = 'failed';
              jobItem.errorCode = itemResp.statusCode ? `HTTP_${itemResp.statusCode}` : 'UPSERT_FAILED';
              jobItem.errorMessage = itemResp.message || '批量写库校验失败';
              job.counts.failed += 1;
            }
            jobItem.updatedAt = nowIso();
          }
        }
        job.updatedAt = nowIso();
        onProgress?.({ ...job, items: [...job.items], counts: { ...job.counts } });
      }

      if (options.synthesizeAudio && savedVocabIds.length > 0) {
        try {
          await api.request('/api/workbench/lexicon/batch-jobs', {
            method: 'POST',
            body: {
              idempotencyKey: `${jobId}_${savedVocabIds.length}`,
              jobName: report.sourceLabel.slice(0, 80),
              vocabIds: savedVocabIds,
            },
          });
        } catch {
          // Audio synthesis can also be run via client-side Azure TTS proxy + upload
        }
      }

      job.status = job.counts.failed > 0 || job.counts.conflicts > 0 ? 'partial_failed' : 'completed';
      job.updatedAt = nowIso();
      return job;
    }

    // Contract-faithful Mock chunked import (25 words per chunk)
    const jobId = `job_a01_${Date.now().toString(36)}`;
    const startedAt = nowIso();
    const jobItems: LexiconBatchJobItem[] = validCandidates.map((c) => ({
      clientItemId: c.clientItemId,
      vocabId: c.vocabId,
      lemma: c.lemma,
      level: c.level,
      isPolyphone: c.isPolyphone,
      aliasesCount: c.aliases.length,
      status: 'queued',
      audioStatus: 'pending',
      updatedAt: startedAt,
    }));

    const job: LexiconBatchJob = {
      jobId,
      sourceLabel: report.sourceLabel,
      status: 'running',
      conflictPolicy: options.conflictPolicy,
      synthesizeAudio: options.synthesizeAudio,
      simulateFailuresForTest: options.simulateFailuresForTest,
      createdAt: startedAt,
      updatedAt: startedAt,
      counts: {
        total: validCandidates.length,
        succeeded: 0,
        skippedApproved: 0,
        conflicts: 0,
        failed: 0,
        audioReady: 0,
        audioFailed: 0,
      },
      items: jobItems,
    };

    mockState.batchJobs = [job, ...mockState.batchJobs.slice(0, 14)];
    onProgress?.({ ...job, items: [...job.items], counts: { ...job.counts } });

    const existingByVocab = new Map(mockState.items.map((it, idx) => [it.vocabId, idx]));
    const CHUNK_SIZE = 25;
    // Choose 2 deterministic test lemmas (first CET-6 & first polyphone) when simulateFailuresForTest is ON
    const simulatedFailSet = options.simulateFailuresForTest
      ? new Set([
          validCandidates.find((c) => c.level === '六级')?.vocabId || validCandidates[3]?.vocabId,
          validCandidates.find((c) => c.isPolyphone)?.vocabId || validCandidates[10]?.vocabId,
        ])
      : new Set<string>();

    for (let start = 0; start < validCandidates.length; start += CHUNK_SIZE) {
      await new Promise((r) => setTimeout(r, 90));
      const slice = validCandidates.slice(start, start + CHUNK_SIZE);

      for (let j = 0; j < slice.length; j++) {
        const cand = slice[j];
        const globalIdx = start + j;
        const jobItem = job.items[globalIdx];

        if (simulatedFailSet.has(cand.vocabId)) {
          jobItem.status = 'failed';
          jobItem.audioStatus = 'failed';
          jobItem.errorCode = 'MOCK_TRANSIENT_FAILURE';
          jobItem.errorMessage = '演练模拟：分片入库/配音瞬时失败，可在失败列表勾选后重试。';
          jobItem.updatedAt = nowIso();
          job.counts.failed += 1;
          job.counts.audioFailed += 1;
          continue;
        }

        const existingIdx = existingByVocab.get(cand.vocabId);
        const derivedCore = deriveIsCoreDictByLevel(cand.level);
        const targetAudioStatus: LexiconAudioStatus = options.synthesizeAudio ? 'ready' : 'pending';

        if (existingIdx !== undefined) {
          const existing = mockState.items[existingIdx];
          if (existing.reviewStatus === 'approved') {
            if (options.conflictPolicy === 'stage_conflict') {
              existing.stagedConflict = {
                vocabId: cand.vocabId,
                lemma: cand.lemma,
                level: cand.level,
                pos: cand.pos,
                phonetic: cand.phonetic,
                chinese: cand.chinese,
                englishDef: cand.englishDef,
                collocation: cand.collocation,
                exampleSentence: cand.exampleSentence,
              };
              jobItem.status = 'staged_conflict';
              job.counts.conflicts += 1;
            } else {
              jobItem.status = 'skipped_approved';
              job.counts.skippedApproved += 1;
            }
            // Append non-conflicting aliases idempotently
            for (const alias of cand.aliases) {
              if (!existing.aliases.includes(alias)) existing.aliases.push(alias);
              if (!mockState.irregularForms.some((f) => f.surfaceForm.toLowerCase() === alias.toLowerCase())) {
                mockState.irregularForms.push({
                  surfaceForm: alias,
                  lemma: existing.lemma,
                  formType: 'alias',
                  source: 'syllabus_init',
                });
              }
            }
            jobItem.audioStatus = existing.audioStatus;
            jobItem.updatedAt = nowIso();
            continue;
          }

          // Update draft item in place
          const nextAudioVer = options.synthesizeAudio
            ? Math.max(1, existing.audioVersion + 1)
            : existing.audioVersion;
          mockState.items[existingIdx] = {
            ...existing,
            level: cand.level,
            cefrLevel: cand.cefrLevel ?? existing.cefrLevel,
            isPolyphone: cand.isPolyphone,
            pos: cand.pos,
            phonetic: cand.phonetic,
            chinese: cand.chinese,
            englishDef: cand.englishDef,
            collocation: cand.collocation,
            exampleSentence: cand.exampleSentence,
            audioFile: cand.audioFile,
            aliases: cand.aliases,
            clientItemId: cand.clientItemId ?? existing.clientItemId,
            seedProvenance: cand.seedProvenance ?? existing.seedProvenance,
            audioStatus: targetAudioStatus,
            audioVersion: nextAudioVer,
            rowVersion: existing.rowVersion + 1,
            batchJobId: jobId,
            lastError: null,
            updatedAt: nowIso(),
          };
        } else {
          const newItem: LexiconWorkbenchItem = {
            vocabId: cand.vocabId,
            lemma: cand.lemma,
            level: cand.level,
            cefrLevel: cand.cefrLevel ?? null,
            isCoreDict: derivedCore,
            dictTier: derivedCore ? 'core' : 'extended',
            isPolyphone: cand.isPolyphone,
            pos: cand.pos,
            phonetic: cand.phonetic,
            chinese: cand.chinese,
            englishDef: cand.englishDef,
            collocation: cand.collocation,
            exampleSentence: cand.exampleSentence,
            audioFile: cand.audioFile,
            aliases: [...cand.aliases],
            source: 'syllabus_init',
            clientItemId: cand.clientItemId,
            reviewStatus: 'draft',
            audioStatus: targetAudioStatus,
            rowVersion: 1,
            audioVersion: options.synthesizeAudio ? 1 : 0,
            ossSyncedVersion: 0,
            unsyncedOss: false,
            batchJobId: jobId,
            updatedAt: nowIso(),
            lastError: null,
            seedProvenance: cand.seedProvenance || null,
          };
          mockState.items.push(newItem);
          existingByVocab.set(cand.vocabId, mockState.items.length - 1);
        }

        // Insert aliases into vocab_irregular_forms idempotently
        for (const alias of cand.aliases) {
          if (!mockState.irregularForms.some((f) => f.surfaceForm.toLowerCase() === alias.toLowerCase())) {
            mockState.irregularForms.push({
              surfaceForm: alias,
              lemma: cand.lemma,
              formType: 'alias',
              source: 'syllabus_init',
            });
          }
        }

        jobItem.status = 'saved_draft';
        jobItem.audioStatus = targetAudioStatus;
        jobItem.updatedAt = nowIso();
        job.counts.succeeded += 1;
        if (targetAudioStatus === 'ready') job.counts.audioReady += 1;
      }

      job.updatedAt = nowIso();
      onProgress?.({ ...job, items: [...job.items], counts: { ...job.counts } });
    }

    job.status = job.counts.failed > 0 ? 'partial_failed' : 'completed';
    job.updatedAt = nowIso();
    mockState.batchJobs = [job, ...mockState.batchJobs.filter((j) => j.jobId !== jobId)];
    persistMock();
    return { ...job, items: [...job.items], counts: { ...job.counts } };
  };

  const retryBatchJobItems = async (
    jobId: string,
    report: LexiconPreflightReport,
    selectedVocabIds?: string[]
  ): Promise<LexiconBatchJob> => {
    if (dataSource === 'backend') {
      return api.request<LexiconBatchJob>(
        `/api/workbench/lexicon/batch-jobs/${encodeURIComponent(jobId)}/retry`,
        {
          method: 'POST',
          body: {
            retryMode: selectedVocabIds?.length ? 'selected_items' : 'failed_only',
            ...(selectedVocabIds?.length ? { itemIds: selectedVocabIds } : {}),
          },
        }
      );
    }

    const job = mockState.batchJobs.find((j) => j.jobId === jobId);
    if (!job) throw new Error(`任务 ${jobId} 不存在`);

    const candByVocab = new Map(report.candidates.map((c) => [c.vocabId, c]));
    const targets = job.items.filter(
      (it) =>
        it.status === 'failed' &&
        (!selectedVocabIds || selectedVocabIds.length === 0 || selectedVocabIds.includes(it.vocabId))
    );

    if (targets.length === 0) {
      throw new Error('没有需要重试的失败词条。');
    }

    for (const jobItem of targets) {
      const cand = candByVocab.get(jobItem.vocabId);
      if (!cand) continue;
      const existingIdx = mockState.items.findIndex((x) => x.vocabId === cand.vocabId);
      const derivedCore = deriveIsCoreDictByLevel(cand.level);
      const targetAudioStatus: LexiconAudioStatus = job.synthesizeAudio ? 'ready' : 'pending';

      if (existingIdx < 0) {
        mockState.items.push({
          vocabId: cand.vocabId,
          lemma: cand.lemma,
          level: cand.level,
          cefrLevel: cand.cefrLevel ?? null,
          isCoreDict: derivedCore,
          dictTier: derivedCore ? 'core' : 'extended',
          isPolyphone: cand.isPolyphone,
          pos: cand.pos,
          phonetic: cand.phonetic,
          chinese: cand.chinese,
          englishDef: cand.englishDef,
          collocation: cand.collocation,
          exampleSentence: cand.exampleSentence,
          audioFile: cand.audioFile,
          aliases: [...cand.aliases],
          source: 'syllabus_init',
          clientItemId: cand.clientItemId,
          reviewStatus: 'draft',
          audioStatus: targetAudioStatus,
          rowVersion: 1,
          audioVersion: job.synthesizeAudio ? 1 : 0,
          ossSyncedVersion: 0,
          unsyncedOss: false,
          batchJobId: jobId,
          updatedAt: nowIso(),
          lastError: null,
          seedProvenance: cand.seedProvenance || null,
        });
      }

      for (const alias of cand.aliases) {
        if (!mockState.irregularForms.some((f) => f.surfaceForm.toLowerCase() === alias.toLowerCase())) {
          mockState.irregularForms.push({
            surfaceForm: alias,
            lemma: cand.lemma,
            formType: 'alias',
            source: 'syllabus_init',
          });
        }
      }

      jobItem.status = 'saved_draft';
      jobItem.audioStatus = targetAudioStatus;
      jobItem.errorCode = undefined;
      jobItem.errorMessage = undefined;
      jobItem.updatedAt = nowIso();
    }

    job.counts.failed = job.items.filter((i) => i.status === 'failed').length;
    job.counts.succeeded = job.items.filter((i) => i.status === 'saved_draft').length;
    job.counts.audioReady = job.items.filter((i) => i.audioStatus === 'ready').length;
    job.counts.audioFailed = job.items.filter((i) => i.audioStatus === 'failed').length;
    job.status = job.counts.failed > 0 ? 'partial_failed' : 'completed';
    job.updatedAt = nowIso();
    persistMock();
    return { ...job, items: [...job.items], counts: { ...job.counts } };
  };

  const normalizeBackendBatchJob = (raw: Record<string, unknown>): LexiconBatchJob => {
    const rawItems = Array.isArray(raw.items) ? (raw.items as Record<string, unknown>[]) : [];
    const items: LexiconBatchJobItem[] = rawItems.map((it, idx) => ({
      clientItemId: String(it.clientItemId ?? it.itemId ?? it.client_item_id ?? `row_${idx + 1}`),
      vocabId: String(it.vocabId ?? it.vocab_id ?? ''),
      lemma: String(it.lemma ?? ''),
      level: String(it.level ?? ''),
      isPolyphone: Boolean(it.isPolyphone ?? it.is_polyphone ?? false),
      aliasesCount: Number(it.aliasesCount ?? it.aliases_count ?? 0),
      status: (it.status === 'ready' ? 'saved_draft' : String(it.status ?? 'queued')) as LexiconBatchJobItem['status'],
      audioStatus: (String(it.audioStatus ?? it.dbAudioStatus ?? it.audio_status ?? 'pending') as LexiconAudioStatus),
      errorCode: typeof it.errorCode === 'string' ? it.errorCode : undefined,
      errorMessage: typeof (it.errorMessage ?? it.error_message) === 'string'
        ? String(it.errorMessage ?? it.error_message)
        : undefined,
      updatedAt: String(it.updatedAt ?? it.updated_at ?? nowIso()),
    }));

    const rawCounts =
      raw.counts && typeof raw.counts === 'object'
        ? (raw.counts as Record<string, unknown>)
        : {};
    const total = Number(rawCounts.total ?? raw.totalCount ?? raw.total_count ?? raw.total ?? items.length);
    const succeeded = Number(
      rawCounts.succeeded ?? raw.succeededCount ?? raw.completedCount ?? raw.completed_count ?? raw.readyCount ?? 0
    );
    const skippedApproved = Number(rawCounts.skippedApproved ?? raw.skippedApprovedCount ?? 0);
    const conflicts = Number(rawCounts.conflicts ?? raw.conflictCount ?? 0);
    const failed = Number(rawCounts.failed ?? raw.failedCount ?? raw.failed_count ?? 0);
    const audioReady = Number(rawCounts.audioReady ?? raw.audioReadyCount ?? raw.readyCount ?? succeeded);
    const audioFailed = Number(rawCounts.audioFailed ?? raw.audioFailedCount ?? failed);

    const rawStatus = String(raw.status ?? 'completed');
    const status: LexiconBatchJob['status'] =
      rawStatus === 'queued' ||
      rawStatus === 'running' ||
      rawStatus === 'completed' ||
      rawStatus === 'partial_failed' ||
      rawStatus === 'failed'
        ? rawStatus
        : failed > 0
        ? 'partial_failed'
        : 'completed';

    return {
      jobId: String(raw.jobId ?? raw.job_id ?? raw.id ?? `job_${Date.now().toString(36)}`),
      sourceLabel: String(raw.sourceLabel ?? raw.jobName ?? raw.job_name ?? raw.source_label ?? 'Backend Batch Job'),
      status,
      conflictPolicy: raw.conflictPolicy === 'stage_conflict' ? 'stage_conflict' : 'skip_approved',
      synthesizeAudio: Boolean(raw.synthesizeAudio ?? raw.synthesize_audio ?? true),
      simulateFailuresForTest: false,
      createdAt: String(raw.createdAt ?? raw.created_at ?? nowIso()),
      updatedAt: String(raw.updatedAt ?? raw.updated_at ?? nowIso()),
      counts: {
        total,
        succeeded,
        skippedApproved,
        conflicts,
        failed,
        audioReady,
        audioFailed,
      },
      items,
    };
  };

  const getBatchJob = async (jobId: string): Promise<LexiconBatchJob> => {
    const detail = await api.request<Record<string, unknown>>(
      `/api/workbench/lexicon/batch-jobs/${encodeURIComponent(jobId)}?pageSize=150`,
      { method: 'GET' }
    );
    return normalizeBackendBatchJob(detail);
  };

  const listBatchJobs = async (): Promise<LexiconBatchJob[]> => {
    if (dataSource === 'backend') {
      try {
        const res = await api.request<{ items?: Record<string, unknown>[] } | Record<string, unknown>[]>(
          '/api/workbench/lexicon/batch-jobs',
          { method: 'GET' }
        );
        const rawList = Array.isArray(res) ? res : Array.isArray(res?.items) ? res.items : [];
        return rawList.map((row) => normalizeBackendBatchJob(row || {}));
      } catch {
        return [];
      }
    }
    return mockState.batchJobs.map((j) => ({
      ...j,
      items: Array.isArray(j.items) ? [...j.items] : [],
      counts: { ...j.counts },
    }));
  };

  const batchSynthesizeAudio = async (options: {
    vocabIds?: string[];
    onlyMissingOrFailed?: boolean;
    simulateFailVocabIds?: string[];
    mode?: 'backend_tts' | 'local_azure_proxy';
    voiceName?: string;
    proxyUrl?: string;
    onProgress?: (progress: {
      completed: number;
      total: number;
      ready: number;
      failed: number;
      currentLemma?: string;
      lastError?: string;
    }) => void;
  } = {}): Promise<{ processed: number; ready: number; failed: number; errors?: Array<{ vocabId: string; message: string }> }> => {
    if (dataSource === 'backend') {
      let targetItems: LexiconWorkbenchItem[] = [];
      const { items: allBackend } = await fetchBackendPages({}, 100);
      if (options.vocabIds && options.vocabIds.length > 0) {
        const idSet = new Set(options.vocabIds);
        const scoped = allBackend.filter((i) => idSet.has(i.vocabId));
        targetItems = options.onlyMissingOrFailed
          ? scoped.filter((i) => i.audioStatus !== 'ready')
          : scoped;
      } else {
        targetItems = options.onlyMissingOrFailed
          ? allBackend.filter((i) => i.audioStatus !== 'ready')
          : allBackend;
      }

      const mode = options.mode || 'local_azure_proxy';
      let ready = 0;
      let failed = 0;
      let consecutiveLocalConnFailures = 0;
      const MAX_CONSECUTIVE_LOCAL_CONN_FAILURES = 5;
      const errors: Array<{ vocabId: string; message: string }> = [];

      for (let idx = 0; idx < targetItems.length; idx++) {
        const item = targetItems[idx];
        let stepError = '';
        try {
          if (mode === 'local_azure_proxy') {
            await synthesizeAndUploadToBackend(item.vocabId, {
              pron: 1,
              syncImmediately: false,
              voiceName: options.voiceName,
              proxyUrl: options.proxyUrl,
            });
            if (item.isPolyphone) {
              await synthesizeAndUploadToBackend(item.vocabId, {
                pron: 2,
                syncImmediately: false,
                voiceName: options.voiceName,
                proxyUrl: options.proxyUrl,
              });
            }
          } else {
            const detail = await getLexiconDetail(item.vocabId);
            await regenerateItemAudio(item.vocabId, { expectedRowVersion: detail.rowVersion, pron: 1 });
            if (detail.isPolyphone) {
              const refreshed = await getLexiconDetail(item.vocabId);
              await regenerateItemAudio(item.vocabId, { expectedRowVersion: refreshed.rowVersion, pron: 2 });
            }
          }
          ready += 1;
          consecutiveLocalConnFailures = 0;
        } catch (err) {
          failed += 1;
          stepError = err instanceof Error ? err.message : String(err);
          errors.push({ vocabId: item.vocabId, message: stepError });
          if (
            mode === 'local_azure_proxy' &&
            /连接本地代理 TTS 服务失败|Load failed|Failed to fetch/i.test(stepError)
          ) {
            consecutiveLocalConnFailures += 1;
          } else {
            consecutiveLocalConnFailures = 0;
          }
        }

        options.onProgress?.({
          completed: idx + 1,
          total: targetItems.length,
          ready,
          failed,
          currentLemma: item.lemma,
          ...(stepError ? { lastError: stepError } : {}),
        });

        if (consecutiveLocalConnFailures >= MAX_CONSECUTIVE_LOCAL_CONN_FAILURES) {
          const remaining = targetItems.length - (idx + 1);
          if (remaining > 0) {
            errors.push({
              vocabId: 'circuit_breaker',
              message: `连续 ${MAX_CONSECUTIVE_LOCAL_CONN_FAILURES} 次连接本地代理服务失败，已提前中止剩余 ${remaining} 词，请检查 npm run dev 与代理后重试。`,
            });
          }
          break;
        }

        if (mode === 'local_azure_proxy' && idx + 1 < targetItems.length) {
          await new Promise((r) => setTimeout(r, 150));
        }
      }
      return { processed: ready + failed, ready, failed, errors };
    }

    const targets = mockState.items.filter((it) => {
      if (options.vocabIds && options.vocabIds.length > 0) return options.vocabIds.includes(it.vocabId);
      if (options.onlyMissingOrFailed) return it.audioStatus !== 'ready';
      return true;
    });

    const simFailSet = new Set(options.simulateFailVocabIds || []);
    let ready = 0;
    let failed = 0;

    for (const item of targets) {
      if (simFailSet.has(item.vocabId)) {
        item.audioStatus = 'failed';
        item.lastError = 'TTS 并发配额演练模拟失败（点击重试失败配音可恢复）';
        item.rowVersion += 1;
        item.updatedAt = nowIso();
        failed += 1;
      } else {
        item.audioStatus = 'ready';
        item.audioVersion = Math.max(1, item.audioVersion + 1);
        if (item.reviewStatus === 'approved') item.unsyncedOss = true;
        item.lastError = null;
        item.rowVersion += 1;
        item.updatedAt = nowIso();
        ready += 1;
      }
    }
    persistMock();
    return { processed: targets.length, ready, failed };
  };

  const batchApproveItems = async (
    itemsToApprove: Array<{ vocabId: string; expectedRowVersion: number }>
  ): Promise<{ approved: string[]; conflicts: Array<{ vocabId: string; reason: string }> }> => {
    if (dataSource === 'backend') {
      try {
        const res = await api.request<{
          approved?: string[];
          conflicts?: Array<{ vocabId: string; reason: string }>;
          items?: Array<{ vocabId: string; status: string; statusCode?: number; message?: string }>;
        }>('/api/workbench/lexicon/batch-approve', {
          method: 'POST',
          body: { items: itemsToApprove },
        });
        if (Array.isArray(res.items)) {
          const approved: string[] = [];
          const conflicts: Array<{ vocabId: string; reason: string }> = [];
          for (const it of res.items) {
            if (it.status === 'approved') {
              approved.push(it.vocabId);
            } else {
              conflicts.push({
                vocabId: it.vocabId,
                reason: it.message || `${it.status}${it.statusCode ? ` (${it.statusCode})` : ''}`,
              });
            }
          }
          return { approved, conflicts };
        }
        return {
          approved: res.approved || [],
          conflicts: res.conflicts || [],
        };
      } catch {
        // Graceful fallback to sequential PUT if batch-approve is not deployed yet
        const approved: string[] = [];
        const conflicts: Array<{ vocabId: string; reason: string }> = [];
        for (const req of itemsToApprove) {
          try {
            const detail = await getLexiconDetail(req.vocabId);
            await updateLexiconItem(req.vocabId, {
              expectedRowVersion: req.expectedRowVersion,
              pos: detail.pos,
              phonetic: detail.phonetic,
              chinese: detail.chinese,
              englishDef: detail.englishDef,
              collocation: detail.collocation,
              exampleSentence: detail.exampleSentence,
              cefrLevel: detail.cefrLevel,
              isPolyphone: detail.isPolyphone,
              isCoreDict: detail.isCoreDict,
              aliases: detail.aliases,
              reviewStatus: 'approved',
              audioFile: detail.audioFile,
            });
            approved.push(req.vocabId);
          } catch (err) {
            conflicts.push({
              vocabId: req.vocabId,
              reason: err instanceof Error ? err.message : String(err),
            });
          }
        }
        return { approved, conflicts };
      }
    }

    const approved: string[] = [];
    const conflicts: Array<{ vocabId: string; reason: string }> = [];
    for (const req of itemsToApprove) {
      const found = mockState.items.find((i) => i.vocabId === req.vocabId);
      if (!found) {
        conflicts.push({ vocabId: req.vocabId, reason: '词条不存在' });
        continue;
      }
      if (found.rowVersion !== req.expectedRowVersion) {
        conflicts.push({
          vocabId: req.vocabId,
          reason: `版本冲突：期望 ${req.expectedRowVersion}，当前 ${found.rowVersion}`,
        });
        continue;
      }
      if (!found.phonetic.trim() || !found.chinese.trim()) {
        conflicts.push({ vocabId: req.vocabId, reason: '音标或中文释义为空，不能审核通过' });
        continue;
      }
      found.reviewStatus = 'approved';
      found.unsyncedOss = true;
      found.rowVersion += 1;
      found.updatedAt = nowIso();
      approved.push(found.vocabId);
    }
    persistMock();
    return { approved, conflicts };
  };

  const syncOss = async (mode: 'incremental' | 'full'): Promise<{ syncedCount: number; message: string }> => {
    if (dataSource === 'backend') {
      const res = await api.request<Record<string, unknown>>('/api/workbench/lexicon/sync-oss', {
        method: 'POST',
        body: { mode },
      });
      return {
        syncedCount: Number(res?.syncedCount ?? res?.count ?? 0),
        message: String(res?.message || `OSS ${mode} 同步完成`),
      };
    }

    let synced = 0;
    for (const item of mockState.items) {
      if (item.reviewStatus === 'approved' && item.audioStatus === 'ready') {
        if (mode === 'full' || item.unsyncedOss || item.audioVersion > item.ossSyncedVersion || item.ossSyncedVersion === 0) {
          item.ossSyncedVersion = Math.max(1, item.audioVersion);
          item.unsyncedOss = false;
          synced += 1;
        }
      }
    }
    mockState.lastPublishedAt = nowIso();
    persistMock();
    return {
      syncedCount: synced,
      message: `Mock OSS ${mode === 'full' ? '全量恢复' : '增量'} 同步完成：已同步 ${synced} 条已审核且配音就绪词条`,
    };
  };

  const rebuildSnapshot = async (): Promise<{
    snapshotVersion: string;
    wordCount: number;
    excludedOnlineOnlyCount: number;
    message: string;
  }> => {
    if (dataSource === 'backend') {
      const res = await api.request<Record<string, unknown>>('/api/workbench/lexicon/rebuild-snapshot', {
        method: 'POST',
      });
      return {
        snapshotVersion: String(res?.version ?? res?.snapshotVersion ?? 'online'),
        wordCount: Number(res?.wordCount ?? res?.count ?? 0),
        excludedOnlineOnlyCount: Number(res?.excludedCount ?? 0),
        message: String(res?.message || '已重建核心离线快照 dict_core.json.gz'),
      };
    }

    const corePublished = mockState.items.filter(
      (i) => i.isCoreDict && i.reviewStatus === 'approved' && !i.unsyncedOss && i.ossSyncedVersion > 0
    );
    const cet6Published = mockState.items.filter(
      (i) => !i.isCoreDict && i.reviewStatus === 'approved'
    );
    const prevNum = Number(mockState.snapshotVersion.replace(/\D/g, '')) || 0;
    const nextVersion = `v${prevNum + 1}`;
    mockState.snapshotVersion = nextVersion;
    mockState.snapshotWordCount = corePublished.length;
    mockState.lastPublishedAt = nowIso();
    persistMock();
    return {
      snapshotVersion: nextVersion,
      wordCount: corePublished.length,
      excludedOnlineOnlyCount: cet6Published.length,
      message: `Mock 已重建离线快照 dict_core_${nextVersion}.json.gz：纳入 ${corePublished.length} 词（小高/初中/高中/四级），严格排除 ${cet6Published.length} 条六级/扩展在线词`,
    };
  };

  const listIrregularForms = async (search = ''): Promise<IrregularFormEntry[]> => {
    const q = search.trim().toLowerCase();
    if (dataSource === 'backend') {
      try {
        const res = await api.request<{ items?: IrregularFormEntry[] } | IrregularFormEntry[]>(
          '/api/workbench/lexicon/irregular-forms',
          { method: 'GET', query: q ? { search: q } : undefined }
        );
        const list = Array.isArray(res) ? res : res.items || [];
        return q
          ? list.filter((x) => x.surfaceForm.toLowerCase().includes(q) || x.lemma.toLowerCase().includes(q))
          : list;
      } catch {
        // Fallback: aggregate aliases from loaded lexicon items if Backend hasn't added GET /irregular-forms yet
        const list = await listLexicon({ page: 1, pageSize: 100 });
        const derived: IrregularFormEntry[] = [];
        for (const it of list.items) {
          for (const alias of it.aliases) {
            derived.push({
              surfaceForm: alias,
              lemma: it.lemma,
              formType: 'alias',
              source: 'lexicon_aliases',
            });
          }
        }
        return q
          ? derived.filter((x) => x.surfaceForm.toLowerCase().includes(q) || x.lemma.toLowerCase().includes(q))
          : derived;
      }
    }

    return q
      ? mockState.irregularForms.filter(
          (x) => x.surfaceForm.toLowerCase().includes(q) || x.lemma.toLowerCase().includes(q)
        )
      : [...mockState.irregularForms];
  };

  const addIrregularForm = async (entry: Omit<IrregularFormEntry, 'source'>): Promise<void> => {
    const cleanSurface = entry.surfaceForm.trim();
    const cleanLemma = entry.lemma.trim();
    if (!cleanSurface || !cleanLemma) throw new Error('surfaceForm 与 lemma 不能为空');

    if (dataSource === 'backend') {
      await api.request('/api/workbench/lexicon/irregular-forms', {
        method: 'POST',
        body: {
          surfaceForm: cleanSurface,
          lemma: cleanLemma,
          formType: entry.formType,
        },
      });
      return;
    }

    if (mockState.irregularForms.some((f) => f.surfaceForm.toLowerCase() === cleanSurface.toLowerCase())) {
      throw new Error(`表层词形 "${cleanSurface}" 已存在（受表面词形唯一约束保护）`);
    }
    mockState.irregularForms.push({
      surfaceForm: cleanSurface,
      lemma: cleanLemma,
      formType: entry.formType,
      source: 'workbench_manual',
    });
    const matched = mockState.items.find((i) => i.lemma.toLowerCase() === cleanLemma.toLowerCase());
    if (matched && entry.formType === 'alias' && !matched.aliases.includes(cleanSurface)) {
      matched.aliases.push(cleanSurface);
    }
    persistMock();
  };

  const deleteIrregularForm = async (surfaceForm: string): Promise<void> => {
    if (dataSource === 'backend') {
      await api.request('/api/workbench/lexicon/irregular-forms', {
        method: 'DELETE',
        query: { surfaceForm },
      });
      return;
    }
    mockState.irregularForms = mockState.irregularForms.filter(
      (f) => f.surfaceForm.toLowerCase() !== surfaceForm.toLowerCase()
    );
    for (const it of mockState.items) {
      it.aliases = it.aliases.filter((a) => a.toLowerCase() !== surfaceForm.toLowerCase());
    }
    persistMock();
  };

  const syncAliasesPatchToBackend = async (
    onProgress?: (p: { completed: number; total: number; ready: number; failed: number; currentLemma?: string }) => void
  ): Promise<{ total: number; added: number; skipped: number; failed: number; firstError?: string }> => {
    const resp = await fetch('/api/local-lexicon/aliases-patch', { cache: 'no-store' });
    if (!resp.ok) {
      throw new Error(`无法读取本地别名补齐表 (HTTP ${resp.status})，请确认本地 npm run dev 已重启`);
    }
    const patch = (await resp.json()) as {
      forms?: Array<{ surfaceForm: string; vocabId: string; lemma: string; category: string }>;
      byVocab?: Array<{ vocabId: string; lemma: string; addAliases: string[]; categories: string[] }>;
    };
    const forms = Array.isArray(patch.forms) ? patch.forms : [];
    const byVocab = Array.isArray(patch.byVocab) ? patch.byVocab : [];
    if (forms.length === 0) {
      return { total: 0, added: 0, skipped: 0, failed: 0 };
    }

    // Check existing irregular forms to skip duplicates
    const existingList = await listIrregularForms().catch(() => [] as IrregularFormEntry[]);
    const existingSet = new Set(existingList.map((f) => f.surfaceForm.toLowerCase()));

    let added = 0;
    let skipped = 0;
    let failed = 0;
    let firstError: string | undefined;
    let endpointUnsupported = false;

    for (let i = 0; i < forms.length; i++) {
      const f = forms[i];
      if (existingSet.has(f.surfaceForm.toLowerCase())) {
        skipped += 1;
        onProgress?.({ completed: i + 1, total: forms.length, ready: added + skipped, failed, currentLemma: f.surfaceForm });
        continue;
      }
      try {
        await addIrregularForm({
          surfaceForm: f.surfaceForm,
          lemma: f.lemma,
          formType: f.category === 'rare_irregular_plural' ? 'plural' : 'alias',
        });
        added += 1;
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        if (/409|duplicate|已存在|already exists|unique/i.test(msg)) {
          skipped += 1;
        } else if (/404|405|Cannot POST|Not Found/i.test(msg) && i === 0) {
          endpointUnsupported = true;
          break;
        } else {
          failed += 1;
          if (!firstError) firstError = `${f.surfaceForm}→${f.lemma}: ${msg}`;
        }
      }
      onProgress?.({ completed: i + 1, total: forms.length, ready: added + skipped, failed, currentLemma: f.surfaceForm });
    }

    // Fallback: if Backend does not expose POST /irregular-forms, use batch-upsert + batch-approve
    if (endpointUnsupported && dataSource === 'backend') {
      added = 0;
      skipped = 0;
      failed = 0;
      firstError = undefined;
      const upsertItems: Array<Record<string, unknown>> = [];
      const approvedIdSet = new Set<string>();
      const approvedToRestore: Array<{ vocabId: string; expectedRowVersion: number }> = [];

      for (let i = 0; i < byVocab.length; i++) {
        const v = byVocab[i];
        try {
          const detail = await api.request<Record<string, unknown>>(
            `/api/workbench/lexicon/${encodeURIComponent(v.vocabId)}`,
            { method: 'GET' }
          );
          const curAliases = Array.isArray(detail.aliases)
            ? detail.aliases.map((a) => String(a).trim()).filter(Boolean)
            : [];
          const merged = Array.from(new Set([...curAliases, ...v.addAliases]));
          if (merged.length === curAliases.length) {
            skipped += v.addAliases.length;
          } else {
            if (String(detail.reviewStatus || detail.review_status || '') === 'approved') {
              approvedIdSet.add(v.vocabId);
            }
            upsertItems.push({
              vocabId: v.vocabId,
              lemma: String(detail.lemma || v.lemma),
              pos: String(detail.pos || ''),
              phonetic: String(detail.phonetic || ''),
              chinese: String(detail.chinese || ''),
              englishDef: String(detail.englishDef || detail.english_def || ''),
              collocation: String(detail.collocation || ''),
              exampleSentence: String(detail.exampleSentence || detail.example_sentence || ''),
              level: String(detail.level || ''),
              ...(detail.cefrLevel || detail.cefr_level
                ? { cefrLevel: String(detail.cefrLevel || detail.cefr_level) }
                : {}),
              isPolyphone: Boolean(detail.isPolyphone ?? detail.is_polyphone),
              audioFile: String(detail.audioFile || detail.audio_file || `${v.vocabId}.mp3`),
              aliases: merged,
              expectedRowVersion: Number(detail.rowVersion ?? detail.row_version ?? 1),
            });
          }
        } catch (err) {
          failed += v.addAliases.length;
          if (!firstError) firstError = `${v.vocabId}: ${err instanceof Error ? err.message : String(err)}`;
        }
        onProgress?.({ completed: i + 1, total: byVocab.length, ready: upsertItems.length + skipped, failed, currentLemma: v.lemma });
      }

      for (let i = 0; i < upsertItems.length; i += 50) {
        const chunk = upsertItems.slice(i, i + 50);
        const res = await api.request<{
          items?: Array<{ vocabId?: string; status?: string; rowVersion?: number; message?: string }>;
        }>(
          '/api/workbench/lexicon/batch-upsert',
          { method: 'POST', body: { dryRun: false, items: chunk } }
        );
        for (const r of res.items || []) {
          if (r.status === 'error' || r.status === 'failed' || r.status === 'conflict') {
            failed += 1;
            if (!firstError) firstError = `${r.vocabId}: ${r.message || r.status}`;
          } else {
            added += 1;
            if (r.vocabId && approvedIdSet.has(r.vocabId) && typeof r.rowVersion === 'number') {
              approvedToRestore.push({ vocabId: r.vocabId, expectedRowVersion: r.rowVersion });
            }
          }
        }
      }

      if (approvedToRestore.length > 0 && failed === 0) {
        await batchApproveItems(approvedToRestore);
      }
      return { total: byVocab.length, added, skipped, failed, firstError };
    }

    return { total: forms.length, added, skipped, failed, firstError };
  };

  return {
    getDataSource,
    setDataSource,
    resetMockWorkspace,
    updateGeneratedMeta,
    probeBackendLexiconSupport,
    getDashboardSummary,
    fetchAllWorkbenchItems,
    listLexicon,
    getLexiconDetail,
    updateLexiconItem,
    regenerateItemAudio,
    playDraftAudio,
    getAzureTtsPrefs,
    saveAzureTtsPrefs,
    getAzureTtsStatus,
    synthesizeViaLocalAzureTts,
    synthesizeAndUploadToBackend,
    submitBatchImport,
    retryBatchJobItems,
    listBatchJobs,
    getBatchJob,
    batchSynthesizeAudio,
    batchApproveItems,
    syncOss,
    rebuildSnapshot,
    listIrregularForms,
    addIrregularForm,
    deleteIrregularForm,
    syncAliasesPatchToBackend,
  };
}

export const teacherLexiconService = createTeacherLexiconService(defaultApiClient);
