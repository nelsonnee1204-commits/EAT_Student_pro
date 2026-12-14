/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { ThemeStyle } from '../../../types/article';
import {
  AZURE_TTS_VOICE_OPTIONS,
  AzureTtsStatus,
  LexiconDashboardSummary,
  LexiconDataSourceMode,
  LexiconListQuery,
  LexiconVolumeIndexEntry,
  LexiconVolumeIndexResponse,
  LexiconWorkbenchItem,
} from '../../../types/lexicon';
import {
  fetchLocalDiskVolume,
  fetchLocalVolumeIndex,
  runLexiconPreflight,
  teacherLexiconService,
} from '../../../services/teacherLexiconService';
import { themeMap } from '../../../utils/themeConfig';
import {
  CheckCircle2,
  CloudUpload,
  Database,
  Download,
  Eye,
  HardDriveUpload,
  Loader2,
  Mic,
  Plus,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  Volume2,
  Wand2,
} from 'lucide-react';

export interface LexiconReviewDrilldownScope {
  label: string;
  volumeId?: string;
  vocabIds?: string[];
  sourceFilter?: 'curated';
  preset?: LexiconListQuery['preset'];
}

interface LexiconVolumeMatrixViewProps {
  theme: ThemeStyle;
  dataSource: LexiconDataSourceMode;
  summary: LexiconDashboardSummary;
  onDataChanged: () => void;
  onOpenPreview: (scope: LexiconReviewDrilldownScope) => void;
  onToast: (type: 'ok' | 'err', text: string) => void;
}

interface VolumeRowMetrics {
  vol: LexiconVolumeIndexEntry;
  inRdsItems: LexiconWorkbenchItem[];
  missingLemmas: string[];
  audioReadyCount: number;
  missingAudioIds: string[];
  approvedCount: number;
  draftItems: LexiconWorkbenchItem[];
  syncedOssCount: number;
  unsyncedOssCount: number;
  stateTag: 'closed' | 'need_oss' | 'need_approve' | 'need_audio' | 'need_import' | 'not_generated';
}

type MatrixStatusFilter =
  | 'all'
  | 'has_gap'
  | 'need_import'
  | 'need_audio'
  | 'need_approve'
  | 'need_oss'
  | 'closed';

export const LexiconVolumeMatrixView: React.FC<LexiconVolumeMatrixViewProps> = ({
  theme,
  dataSource,
  summary,
  onDataChanged,
  onOpenPreview,
  onToast,
}) => {
  const currentTheme = themeMap[theme];
  const isDark = currentTheme.isDarkTheme;
  const borderCls = isDark ? 'border-slate-800' : 'border-slate-200';
  const subtleBg = isDark ? 'bg-slate-900/60' : 'bg-slate-50/80';

  const [loading, setLoading] = useState(true);
  const [volumeIndex, setVolumeIndex] = useState<LexiconVolumeIndexResponse | null>(null);
  const [allItems, setAllItems] = useState<LexiconWorkbenchItem[]>([]);
  const [letterFilter, setLetterFilter] = useState<string>('ACTIVE');
  const [statusFilter, setStatusFilter] = useState<MatrixStatusFilter>('all');

  const [azureStatus, setAzureStatus] = useState<AzureTtsStatus | null>(null);
  const [azureVoice, setAzureVoice] = useState(() => teacherLexiconService.getAzureTtsPrefs().voiceName);
  const [azureProxyUrl, setAzureProxyUrl] = useState(() => teacherLexiconService.getAzureTtsPrefs().proxyUrl);
  const [testingAzure, setTestingAzure] = useState(false);

  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [progressBanner, setProgressBanner] = useState<{
    title: string;
    completed: number;
    total: number;
    ready: number;
    failed: number;
    currentLemma?: string;
    lastError?: string;
  } | null>(null);
  const [syncingOss, setSyncingOss] = useState(false);
  const [rebuildingSnapshot, setRebuildingSnapshot] = useState(false);

  // Quick Extended-Word Fast-Track State (LLM Enrich -> RDS Upsert -> Azure TTS -> Approve)
  const [quickOpen, setQuickOpen] = useState(false);
  const [quickWord, setQuickWord] = useState('');
  const [quickHintChinese, setQuickHintChinese] = useState('');
  const [quickLevel, setQuickLevel] = useState<'扩展' | '高中' | '四级' | '六级'>('扩展');
  const [quickProvider, setQuickProvider] = useState<'deepseek' | 'gemini' | 'openai'>('deepseek');
  const [quickEnriching, setQuickEnriching] = useState(false);
  const [quickSaving, setQuickSaving] = useState(false);
  const [quickStatus, setQuickStatus] = useState<{ type: 'info' | 'ok' | 'err'; text: string } | null>(null);
  const [quickDraft, setQuickDraft] = useState<{
    vocabId: string;
    lemma: string;
    level: string;
    cefrLevel?: string;
    isPolyphone: boolean;
    pos: string;
    phonetic: string;
    chinese: string;
    englishDef: string;
    collocation: string;
    exampleSentence: string;
    audioFile: string;
  } | null>(null);

  const loadMatrixData = useCallback(async () => {
    setLoading(true);
    try {
      const [idx, allRes] = await Promise.all([
        fetchLocalVolumeIndex(),
        teacherLexiconService.fetchAllWorkbenchItems(),
      ]);
      setVolumeIndex(idx);
      setAllItems(allRes.items);
    } catch (err) {
      onToast('err', err instanceof Error ? err.message : '加载分卷矩阵数据失败');
    } finally {
      setLoading(false);
    }
  }, [dataSource, onToast]);

  useEffect(() => {
    void loadMatrixData();
  }, [loadMatrixData]);

  useEffect(() => {
    void teacherLexiconService.getAzureTtsStatus().then((st) => {
      setAzureStatus(st);
      if (st.envProxyDisplay && !azureProxyUrl) {
        setAzureProxyUrl(st.envProxyDisplay);
      }
    });
  }, []);

  useEffect(() => {
    teacherLexiconService.saveAzureTtsPrefs({ voiceName: azureVoice, proxyUrl: azureProxyUrl });
  }, [azureVoice, azureProxyUrl]);

  const { volumeRows, curatedItems, curatedInSeedCount, extraNonCuratedItems, letters } = useMemo(() => {
    const byVocabId = new Map<string, LexiconWorkbenchItem>();
    for (const it of allItems) {
      byVocabId.set(it.vocabId, it);
    }

    const seedVocabSet = new Set<string>();
    const letterSet = new Set<string>();
    const rows: VolumeRowMetrics[] = (volumeIndex?.volumes || []).map((vol) => {
      letterSet.add(vol.letter);
      const inRdsItems: LexiconWorkbenchItem[] = [];
      const missingLemmas: string[] = [];

      for (const entry of vol.seedEntries) {
        seedVocabSet.add(entry.vocabId);
        const found = byVocabId.get(entry.vocabId);
        if (found) {
          inRdsItems.push(found);
        } else {
          missingLemmas.push(entry.lemma);
        }
      }

      const audioReadyCount = inRdsItems.filter((i) => i.audioStatus === 'ready').length;
      const missingAudioIds = inRdsItems.filter((i) => i.audioStatus !== 'ready').map((i) => i.vocabId);
      const approvedCount = inRdsItems.filter((i) => i.reviewStatus === 'approved').length;
      const draftItems = inRdsItems.filter((i) => i.reviewStatus === 'draft');
      const syncedOssCount = inRdsItems.filter(
        (i) => i.reviewStatus === 'approved' && i.audioStatus === 'ready' && !i.unsyncedOss && i.ossSyncedVersion > 0
      ).length;
      const unsyncedOssCount = inRdsItems.filter(
        (i) => i.reviewStatus === 'approved' && i.audioStatus === 'ready' && (i.unsyncedOss || i.ossSyncedVersion === 0)
      ).length;

      let stateTag: VolumeRowMetrics['stateTag'] = 'not_generated';
      if (vol.completedCount === 0 && inRdsItems.length === 0) {
        stateTag = 'not_generated';
      } else if (vol.completedCount > inRdsItems.length) {
        stateTag = 'need_import';
      } else if (missingAudioIds.length > 0) {
        stateTag = 'need_audio';
      } else if (draftItems.length > 0) {
        stateTag = 'need_approve';
      } else if (unsyncedOssCount > 0) {
        stateTag = 'need_oss';
      } else if (
        inRdsItems.length >= vol.wordCount &&
        audioReadyCount >= vol.wordCount &&
        approvedCount >= vol.wordCount
      ) {
        stateTag = 'closed';
      } else {
        stateTag = 'need_import';
      }

      return {
        vol,
        inRdsItems,
        missingLemmas,
        audioReadyCount,
        missingAudioIds,
        approvedCount,
        draftItems,
        syncedOssCount,
        unsyncedOssCount,
        stateTag,
      };
    });

    const curated = allItems.filter((it) => it.source.toLowerCase() === 'curated');
    const curatedInSeed = curated.filter((it) => seedVocabSet.has(it.vocabId)).length;
    const extraNonCurated = allItems.filter(
      (it) => it.source.toLowerCase() !== 'curated' && !seedVocabSet.has(it.vocabId)
    );

    return {
      volumeRows: rows,
      curatedItems: curated,
      curatedInSeedCount: curatedInSeed,
      extraNonCuratedItems: extraNonCurated,
      letters: Array.from(letterSet).sort((a, b) => {
        const specialOrder: Record<string, number> = { PH: 1, IR: 2 };
        const oa = specialOrder[a] ?? 0;
        const ob = specialOrder[b] ?? 0;
        if (oa !== ob) return oa - ob;
        return a.localeCompare(b);
      }),
    };
  }, [volumeIndex, allItems]);

  const visibleRows = useMemo(() => {
    return volumeRows.filter((row) => {
      if (letterFilter === 'CURATED_ONLY') return false;
      if (letterFilter === 'ACTIVE') {
        if (row.vol.completedCount === 0 && row.inRdsItems.length === 0) return false;
      } else if (letterFilter !== 'ALL') {
        if (row.vol.letter !== letterFilter) return false;
      }

      if (statusFilter === 'has_gap') {
        return row.stateTag !== 'closed' && (row.vol.completedCount > 0 || row.inRdsItems.length > 0);
      }
      if (statusFilter !== 'all') {
        return row.stateTag === statusFilter;
      }
      return true;
    });
  }, [volumeRows, letterFilter, statusFilter]);

  const curatedStats = useMemo(() => {
    const audioReady = curatedItems.filter((i) => i.audioStatus === 'ready').length;
    const approved = curatedItems.filter((i) => i.reviewStatus === 'approved').length;
    const syncedOss = curatedItems.filter(
      (i) => i.reviewStatus === 'approved' && i.audioStatus === 'ready' && !i.unsyncedOss && i.ossSyncedVersion > 0
    ).length;
    const polyphoneCount = curatedItems.filter((i) => i.isPolyphone).length;
    return {
      total: curatedItems.length,
      audioReady,
      approved,
      syncedOss,
      polyphoneCount,
      nonSeedCount: Math.max(0, curatedItems.length - curatedInSeedCount),
    };
  }, [curatedItems, curatedInSeedCount]);

  const handleTestAzure = async () => {
    setTestingAzure(true);
    try {
      const tts = await teacherLexiconService.synthesizeViaLocalAzureTts({
        text: 'accessible',
        voiceName: azureVoice,
        proxyUrl: azureProxyUrl.trim(),
      });
      const bytes = Uint8Array.from(atob(tts.audioBase64), (c) => c.charCodeAt(0));
      const blob = new Blob([bytes], { type: 'audio/mpeg' });
      const url = URL.createObjectURL(blob);
      const audio = new Audio(url);
      audio.onended = () => URL.revokeObjectURL(url);
      audio.onerror = () => URL.revokeObjectURL(url);
      await audio.play();
      onToast(
        'ok',
        `Azure 代理试听成功（${tts.voiceName} · ${tts.byteLength} 字节${tts.viaProxy ? ' · 已走代理' : ' · 直连'}）`
      );
    } catch (err) {
      onToast('err', err instanceof Error ? err.message : String(err));
    } finally {
      setTestingAzure(false);
    }
  };

  const handleImportVolumeToRds = async (row: VolumeRowMetrics) => {
    const key = `import:${row.vol.volumeId}`;
    setBusyKey(key);
    try {
      const vol = await fetchLocalDiskVolume(row.vol.volumeId);
      if (!vol) {
        onToast('err', `无法读取本地磁盘分卷 ${row.vol.volumeId}（请确认本地 npm run dev 运行中）`);
        return;
      }
      const items = vol.chunkItems.length > 0 ? vol.chunkItems : vol.syllabusItems;
      const report = runLexiconPreflight(
        items,
        `磁盘实时读取: ${vol.filename || vol.volumeId} (${items.length} 词)`,
        vol.seedProvenance
      );
      if (report.errorCount > 0) {
        onToast(
          'err',
          `分卷 ${row.vol.volumeId} 预检发现 ${report.errorCount} 条阻塞错误，请切至「批量建词与导入预检」查看明细。`
        );
        return;
      }
      const job = await teacherLexiconService.submitBatchImport(report, {
        conflictPolicy: 'skip_approved',
        synthesizeAudio: false,
        simulateFailuresForTest: false,
      });
      onDataChanged();
      await loadMatrixData();
      onToast(
        'ok',
        `分卷 ${row.vol.volumeId} 已入库 RDS：写入 ${job.counts.succeeded} 词，跳过已审 ${job.counts.skippedApproved} 词，失败 ${job.counts.failed} 词`
      );
    } catch (err) {
      onToast('err', err instanceof Error ? err.message : String(err));
    } finally {
      setBusyKey(null);
    }
  };

  const handleSynthesizeVolumeAudio = async (row: VolumeRowMetrics) => {
    if (row.missingAudioIds.length === 0) {
      onToast('ok', `分卷 ${row.vol.volumeId} 没有缺失音频词条`);
      return;
    }
    const key = `audio:${row.vol.volumeId}`;
    setBusyKey(key);
    setProgressBanner({
      title: `分卷 ${row.vol.volumeId} Azure 代理配音`,
      completed: 0,
      total: row.missingAudioIds.length,
      ready: 0,
      failed: 0,
    });
    try {
      const res = await teacherLexiconService.batchSynthesizeAudio({
        vocabIds: row.missingAudioIds,
        onlyMissingOrFailed: true,
        mode: 'local_azure_proxy',
        voiceName: azureVoice,
        proxyUrl: azureProxyUrl.trim(),
        onProgress: (p) =>
          setProgressBanner({
            title: `分卷 ${row.vol.volumeId} Azure 代理配音`,
            ...p,
          }),
      });
      onDataChanged();
      await loadMatrixData();
      if (res.failed > 0) {
        const firstErr = res.errors?.[0] ? `（首条：${res.errors[0].vocabId}: ${res.errors[0].message}）` : '';
        onToast('err', `分卷 ${row.vol.volumeId} 配音完成：成功 ${res.ready}，失败 ${res.failed}${firstErr}`);
      } else {
        onToast('ok', `分卷 ${row.vol.volumeId} 配音完成：${res.ready} 词已上传 RDS`);
      }
    } catch (err) {
      onToast('err', err instanceof Error ? err.message : String(err));
    } finally {
      setBusyKey(null);
    }
  };

  const handleApproveVolumeDrafts = async (row: VolumeRowMetrics) => {
    const approvable = row.draftItems.filter((it) => it.audioStatus === 'ready');
    if (approvable.length === 0) {
      onToast('err', `分卷 ${row.vol.volumeId} 暂无音频已就绪的待审词条`);
      return;
    }
    if (
      !window.confirm(
        `确认将分卷 ${row.vol.volumeId} 中 ${approvable.length} 条已配音草稿词条一键审核通过 (approved)？`
      )
    ) {
      return;
    }
    const key = `approve:${row.vol.volumeId}`;
    setBusyKey(key);
    try {
      const res = await teacherLexiconService.batchApproveItems(
        approvable.map((t) => ({ vocabId: t.vocabId, expectedRowVersion: t.rowVersion }))
      );
      onDataChanged();
      await loadMatrixData();
      if (res.conflicts.length > 0) {
        onToast(
          'err',
          `分卷 ${row.vol.volumeId} 审核通过 ${res.approved.length} 词，冲突/拦截 ${res.conflicts.length} 词`
        );
      } else {
        onToast('ok', `分卷 ${row.vol.volumeId} 已全部审核通过 ${res.approved.length} 词`);
      }
    } catch (err) {
      onToast('err', err instanceof Error ? err.message : String(err));
    } finally {
      setBusyKey(null);
    }
  };

  const handleExportCuratedBackup = () => {
    if (curatedItems.length === 0) {
      onToast('err', '当前 RDS 中未检索到 source = curated 的词条');
      return;
    }
    const payload = {
      exportedAt: new Date().toISOString(),
      dataSource,
      totalCount: curatedItems.length,
      in7071SeedCount: curatedInSeedCount,
      non7071ExtensionCount: curatedStats.nonSeedCount,
      items: curatedItems.map((it) => ({
        vocabId: it.vocabId,
        lemma: it.lemma,
        level: it.level,
        cefrLevel: it.cefrLevel,
        isCoreDict: it.isCoreDict,
        dictTier: it.dictTier,
        isPolyphone: it.isPolyphone,
        pos: it.pos,
        phonetic: it.phonetic,
        chinese: it.chinese,
        englishDef: it.englishDef,
        collocation: it.collocation,
        exampleSentence: it.exampleSentence,
        audioFile: it.audioFile,
        aliases: it.aliases,
        source: it.source,
        reviewStatus: it.reviewStatus,
        audioStatus: it.audioStatus,
        audioVersion: it.audioVersion,
        ossSyncedVersion: it.ossSyncedVersion,
        rowVersion: it.rowVersion,
        updatedAt: it.updatedAt,
      })),
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    const stamp = new Date().toISOString().slice(0, 10).replace(/-/g, '');
    a.href = url;
    a.download = `eat_curated_lexicon_backup_${stamp}_${curatedItems.length}words.json`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    onToast('ok', `已导出 ${curatedItems.length} 条 curated 词条备份 JSON`);
  };

  const handleResynthesizeAllCurated = async () => {
    if (curatedItems.length === 0) {
      onToast('err', '当前 RDS 中没有 curated 词条');
      return;
    }
    if (dataSource === 'backend' && !azureStatus?.configured) {
      onToast('err', '请先在项目根目录 .env 配置 AZURE_SPEECH_KEY 并重启 npm run dev');
      return;
    }
    if (
      !window.confirm(
        `确认使用本地代理 Azure TTS（${azureVoice}，24kHz/48kbps 单声道 MP3）对全部 ${curatedItems.length} 条 curated 词条统一重配并覆盖 RDS 音频吗？\n（仅覆盖音频，不修改任何词条释义与 vocabId；建议先点左侧「导出备份」留档）`
      )
    ) {
      return;
    }

    setBusyKey('curated:audio');
    setProgressBanner({
      title: `Curated (${curatedItems.length} 词) 统一 Azure 重配音频`,
      completed: 0,
      total: curatedItems.length,
      ready: 0,
      failed: 0,
    });
    try {
      const res = await teacherLexiconService.batchSynthesizeAudio({
        vocabIds: curatedItems.map((i) => i.vocabId),
        onlyMissingOrFailed: false,
        mode: 'local_azure_proxy',
        voiceName: azureVoice,
        proxyUrl: azureProxyUrl.trim(),
        onProgress: (p) =>
          setProgressBanner({
            title: `Curated (${curatedItems.length} 词) 统一 Azure 重配音频`,
            ...p,
          }),
      });
      onDataChanged();
      await loadMatrixData();
      if (res.failed > 0) {
        const firstErr = res.errors?.[0] ? `（首条：${res.errors[0].vocabId}: ${res.errors[0].message}）` : '';
        onToast('err', `Curated 重配完成：成功 ${res.ready} 词，失败 ${res.failed} 词${firstErr}`);
      } else {
        onToast(
          'ok',
          `全部 ${res.ready} 条 curated 词条已用 ${azureVoice} 统一覆盖音频（请记得执行「增量同步 OSS」推送到线上）`
        );
      }
    } catch (err) {
      onToast('err', err instanceof Error ? err.message : String(err));
    } finally {
      setBusyKey(null);
    }
  };

  const handleQuickEnrichExtended = async () => {
    const cleanWord = quickWord.trim();
    if (!cleanWord) {
      onToast('err', '请输入要建词的英文单词或词组（如 iterative）');
      return;
    }
    setQuickEnriching(true);
    setQuickStatus({ type: 'info', text: `正在调用 ${quickProvider} 生成「${cleanWord}」释义…` });
    try {
      const res = await fetch('/api/local-lexicon/quick-enrich-extended', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          word: cleanWord,
          level: quickLevel,
          hintChinese: quickHintChinese.trim() || undefined,
          provider: quickProvider,
        }),
      });
      const payload = (await res.json()) as Record<string, unknown>;
      if (!res.ok) {
        throw new Error(String(payload.error || `LLM 建词失败 (HTTP ${res.status})`));
      }
      const item = payload.item as NonNullable<typeof quickDraft>;
      setQuickDraft(item);
      const okMsg = `已通过 ${String(payload.provider || quickProvider)} 生成「${item.lemma}」释义，请核对后点击右侧按钮入库配音`;
      setQuickStatus({ type: 'ok', text: okMsg });
      onToast('ok', okMsg);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      setQuickStatus({ type: 'err', text: msg });
      onToast('err', msg);
    } finally {
      setQuickEnriching(false);
    }
  };

  const handleQuickCommitAndSynthesize = async () => {
    if (!quickDraft) return;
    if (dataSource === 'backend' && !azureStatus?.configured) {
      const msg = '请先配置 AZURE_SPEECH_KEY 并确保本地代理可用';
      setQuickStatus({ type: 'err', text: msg });
      onToast('err', msg);
      return;
    }
    setQuickSaving(true);
    setQuickStatus({ type: 'info', text: `步骤 1/3：正在将 ${quickDraft.lemma} (${quickDraft.vocabId}) 写入 RDS…` });
    try {
      const report = runLexiconPreflight(
        [quickDraft as unknown as Record<string, unknown>],
        `扩展词快速建词: ${quickDraft.lemma}`
      );
      if (report.errorCount > 0) {
        const firstMsg = report.issues.find((i) => i.severity === 'error')?.message || '字段格式未通过校验';
        throw new Error(`预检未通过：${firstMsg}`);
      }

      // 1. Upsert into RDS (isCoreDict=false for '扩展')
      const importJob = await teacherLexiconService.submitBatchImport(report, {
        conflictPolicy: 'skip_approved',
        synthesizeAudio: false,
        simulateFailuresForTest: false,
      });
      if (importJob.counts.failed > 0 || importJob.counts.conflicts > 0) {
        const detailErr =
          importJob.items[0]?.errorMessage ||
          `入库状态异常 (${importJob.items[0]?.status || 'failed'})`;
        throw new Error(`步骤 1/3 写入 RDS 失败：${detailErr}`);
      }

      // 2. Azure TTS synthesize & upload audioBase64 to RDS
      setQuickStatus({ type: 'info', text: `步骤 2/3：正在通过本地代理 Azure TTS 合成并上传 ${quickDraft.lemma} 音频…` });
      const updated1 = await teacherLexiconService.synthesizeAndUploadToBackend(quickDraft.vocabId, {
        pron: 1,
        syncImmediately: false,
        voiceName: azureVoice,
        proxyUrl: azureProxyUrl.trim(),
        overridePhonetic: quickDraft.phonetic,
        overrideLemma: quickDraft.lemma,
      });

      let latestItem = updated1;
      if (quickDraft.isPolyphone) {
        latestItem = await teacherLexiconService.synthesizeAndUploadToBackend(quickDraft.vocabId, {
          pron: 2,
          syncImmediately: false,
          voiceName: azureVoice,
          proxyUrl: azureProxyUrl.trim(),
          overridePhonetic: quickDraft.phonetic,
          overrideLemma: quickDraft.lemma,
        });
      }

      // 3. Approve in RDS (ready for incremental OSS sync; no dict_core rebuild needed for '扩展')
      setQuickStatus({ type: 'info', text: `步骤 3/3：正在审核通过 ${quickDraft.lemma}…` });
      const approveRes = await teacherLexiconService.batchApproveItems([
        { vocabId: latestItem.vocabId, expectedRowVersion: latestItem.rowVersion },
      ]);
      if (approveRes.conflicts.length > 0) {
        throw new Error(`步骤 3/3 审核失败：${approveRes.conflicts[0].reason}`);
      }

      onDataChanged();
      await loadMatrixData();
      const doneMsg = `扩展词「${quickDraft.lemma}」(${quickDraft.vocabId}) 已入库 RDS + Azure 配音 + 审核通过！点「增量同步 OSS」即可生效（扩展词无需重建核心快照）。`;
      setQuickStatus({ type: 'ok', text: doneMsg });
      onToast('ok', doneMsg);
      setQuickDraft(null);
      setQuickWord('');
      setQuickHintChinese('');
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      setQuickStatus({ type: 'err', text: msg });
      onToast('err', msg);
    } finally {
      setQuickSaving(false);
    }
  };

  const handleSyncOss = async () => {
    setSyncingOss(true);
    try {
      const res = await teacherLexiconService.syncOss('incremental');
      onDataChanged();
      await loadMatrixData();
      onToast('ok', res.message);
    } catch (err) {
      onToast('err', err instanceof Error ? err.message : String(err));
    } finally {
      setSyncingOss(false);
    }
  };

  const handleRebuildSnapshot = async () => {
    setRebuildingSnapshot(true);
    try {
      const res = await teacherLexiconService.rebuildSnapshot();
      onDataChanged();
      await loadMatrixData();
      onToast('ok', res.message);
    } catch (err) {
      onToast('err', err instanceof Error ? err.message : String(err));
    } finally {
      setRebuildingSnapshot(false);
    }
  };

  return (
    <div className="space-y-4">
      {/* Top Action & Azure Proxy Strip */}
      <section className={`${currentTheme.cardBg} border ${currentTheme.cardBorder} rounded-xl p-3.5 space-y-3`}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <span className={`font-bold ${currentTheme.textHeading}`}>
              按字母分卷总控台
            </span>
            <span
              className={`font-mono text-[11px] px-2 py-0.5 rounded-full border ${
                azureStatus?.configured
                  ? 'border-emerald-300 bg-emerald-50 text-emerald-700 dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-300'
                  : 'border-amber-300 bg-amber-50 text-amber-700 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-300'
              }`}
            >
              {azureStatus?.available
                ? azureStatus.configured
                  ? `Azure 代理就绪 (${azureStatus.region})`
                  : '未配置 AZURE_SPEECH_KEY'
                : '本地 Node 未连接'}
            </span>
            <select
              value={azureVoice}
              onChange={(e) => setAzureVoice(e.target.value)}
              className={`px-2 py-1 rounded-md border ${borderCls} ${currentTheme.cardBg} ${currentTheme.textHeading} font-mono text-[11px]`}
            >
              {AZURE_TTS_VOICE_OPTIONS.map((v) => (
                <option key={v.value} value={v.value}>
                  {v.label}
                </option>
              ))}
            </select>
            <input
              value={azureProxyUrl}
              onChange={(e) => setAzureProxyUrl(e.target.value)}
              placeholder="http://127.0.0.1:7890"
              className={`w-44 px-2 py-1 rounded-md border ${borderCls} bg-transparent font-mono text-[11px]`}
            />
            <button
              type="button"
              disabled={testingAzure || (dataSource === 'backend' && !azureStatus?.configured)}
              onClick={() => void handleTestAzure()}
              className={`px-2 py-1 rounded-md border ${borderCls} text-[11px] font-medium flex items-center gap-1 cursor-pointer disabled:opacity-40 ${
                isDark ? 'hover:bg-white/5 text-slate-200' : 'hover:bg-slate-100 text-slate-700'
              }`}
            >
              {testingAzure ? <Loader2 className="w-3 h-3 animate-spin" /> : <Volume2 className="w-3 h-3" />}
              <span>试听</span>
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2 text-xs">
            <button
              type="button"
              onClick={() => setQuickOpen((v) => !v)}
              className={`px-2.5 py-1.5 rounded-lg font-semibold border flex items-center gap-1 cursor-pointer ${
                quickOpen
                  ? 'border-indigo-500 bg-indigo-50 text-indigo-700 dark:bg-indigo-950/60 dark:text-indigo-200'
                  : `${borderCls} ${isDark ? 'hover:bg-white/5 text-slate-200' : 'hover:bg-slate-100 text-slate-800'}`
              }`}
            >
              <Plus className="w-3.5 h-3.5" />
              <span>扩展词快建</span>
            </button>

            <button
              type="button"
              onClick={() =>
                onOpenPreview({
                  label: `全量 RDS 云字典 (${allItems.length} 词)`,
                  preset: 'all',
                })
              }
              className={`px-2.5 py-1.5 rounded-lg font-semibold border ${borderCls} flex items-center gap-1 cursor-pointer ${
                isDark ? 'hover:bg-white/5 text-slate-200' : 'hover:bg-slate-100 text-slate-800'
              }`}
            >
              <Eye className="w-3.5 h-3.5" />
              <span>打开云字典预览</span>
            </button>

            <button
              type="button"
              disabled={syncingOss || summary.approvedCount === 0}
              onClick={() => void handleSyncOss()}
              className={`px-2.5 py-1.5 rounded-lg font-semibold flex items-center gap-1 cursor-pointer disabled:opacity-40 ${currentTheme.accentBtn}`}
            >
              {syncingOss ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <CloudUpload className="w-3.5 h-3.5" />}
              <span>增量同步 OSS ({summary.unsyncedOssCount})</span>
            </button>

            <button
              type="button"
              disabled={rebuildingSnapshot || summary.publishedCount === 0}
              onClick={() => void handleRebuildSnapshot()}
              className={`px-2.5 py-1.5 rounded-lg font-semibold border ${borderCls} flex items-center gap-1 cursor-pointer disabled:opacity-40 ${
                isDark ? 'hover:bg-white/5 text-slate-200' : 'hover:bg-slate-100 text-slate-700'
              }`}
            >
              {rebuildingSnapshot ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Database className="w-3.5 h-3.5" />}
              <span>重建核心快照</span>
            </button>

            <button
              type="button"
              disabled={loading}
              onClick={() => {
                onDataChanged();
                void loadMatrixData();
              }}
              className={`p-1.5 rounded-lg border ${borderCls} cursor-pointer ${
                isDark ? 'hover:bg-white/5 text-slate-300' : 'hover:bg-slate-100 text-slate-600'
              }`}
              title="刷新全量分卷矩阵"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            </button>
          </div>
        </div>

        {progressBanner && (
          <div className={`border ${borderCls} ${subtleBg} rounded-lg px-3 py-2 text-xs font-mono flex flex-wrap items-center justify-between gap-2`}>
            <span>
              <strong>{progressBanner.title}</strong>：{progressBanner.completed}/{progressBanner.total}
              {progressBanner.currentLemma ? ` (${progressBanner.currentLemma})` : ''} · 成功 {progressBanner.ready} · 失败{' '}
              {progressBanner.failed}
              {progressBanner.lastError ? ` · 最近错误: ${progressBanner.lastError}` : ''}
            </span>
            {busyKey === null && (
              <button
                type="button"
                onClick={() => setProgressBanner(null)}
                className="underline opacity-70 hover:opacity-100 cursor-pointer"
              >
                关闭
              </button>
            )}
          </div>
        )}

        {quickOpen && (
          <div className={`border ${borderCls} ${subtleBg} rounded-lg p-3 space-y-3 text-xs`}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-1.5">
                <Wand2 className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400" />
                <span className={`font-bold ${currentTheme.textHeading}`}>
                  单条扩展词快速建词通道（LLM 生成释义 → Azure 配音 → 入库 RDS 并审核，无需重建核心快照）
                </span>
              </div>
              <button
                type="button"
                onClick={() => setQuickOpen(false)}
                className={`${currentTheme.textMuted} hover:underline cursor-pointer`}
              >
                收起
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <input
                value={quickWord}
                onChange={(e) => setQuickWord(e.target.value)}
                placeholder="输入英文词或短语（如 iterative）"
                className={`px-2.5 py-1.5 rounded-md border ${borderCls} ${currentTheme.cardBg} ${currentTheme.textHeading} font-mono w-56`}
              />
              <input
                value={quickHintChinese}
                onChange={(e) => setQuickHintChinese(e.target.value)}
                placeholder="可选：中文语境提示（如 迭代的）"
                className={`px-2.5 py-1.5 rounded-md border ${borderCls} ${currentTheme.cardBg} ${currentTheme.textHeading} w-52`}
              />
              <select
                value={quickLevel}
                onChange={(e) => setQuickLevel(e.target.value as '扩展' | '高中' | '四级' | '六级')}
                className={`px-2 py-1.5 rounded-md border ${borderCls} ${currentTheme.cardBg} ${currentTheme.textHeading}`}
              >
                <option value="扩展">扩展（仅在线 · 不进核心快照）</option>
                <option value="高中">高中（核心快照）</option>
                <option value="四级">四级（核心快照）</option>
                <option value="六级">六级（核心快照）</option>
              </select>
              <select
                value={quickProvider}
                onChange={(e) => setQuickProvider(e.target.value as 'deepseek' | 'gemini' | 'openai')}
                className={`px-2 py-1.5 rounded-md border ${borderCls} ${currentTheme.cardBg} ${currentTheme.textHeading} font-mono`}
              >
                <option value="deepseek">deepseek（直连推荐）</option>
                <option value="gemini">gemini</option>
                <option value="openai">openai</option>
              </select>
              <button
                type="button"
                disabled={quickEnriching || !quickWord.trim()}
                onClick={() => void handleQuickEnrichExtended()}
                className={`px-3 py-1.5 rounded-md font-semibold flex items-center gap-1.5 cursor-pointer disabled:opacity-40 ${currentTheme.accentBtn}`}
              >
                {quickEnriching ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Wand2 className="w-3.5 h-3.5" />}
                <span>LLM 生成释义</span>
              </button>
            </div>

            {quickStatus && (
              <div
                className={`px-2.5 py-1.5 rounded-md border text-xs ${
                  quickStatus.type === 'err'
                    ? 'border-rose-300 bg-rose-50 text-rose-700 dark:border-rose-800 dark:bg-rose-950/40 dark:text-rose-300'
                    : quickStatus.type === 'ok'
                    ? 'border-emerald-300 bg-emerald-50 text-emerald-700 dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-300'
                    : `${borderCls} ${currentTheme.textMuted}`
                }`}
              >
                {quickStatus.text}
              </div>
            )}

            {quickDraft && (
              <div className={`border ${borderCls} ${currentTheme.cardBg} rounded-lg p-3 space-y-2.5`}>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="font-mono text-xs">
                    <strong className={currentTheme.textHeading}>{quickDraft.lemma}</strong>{' '}
                    <span className={currentTheme.textMuted}>({quickDraft.vocabId} · {quickDraft.level})</span>
                  </div>
                  <button
                    type="button"
                    disabled={quickSaving}
                    onClick={() => void handleQuickCommitAndSynthesize()}
                    className={`px-3 py-1.5 rounded-md font-semibold flex items-center gap-1.5 cursor-pointer disabled:opacity-40 bg-emerald-600 hover:bg-emerald-700 text-white`}
                  >
                    {quickSaving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Mic className="w-3.5 h-3.5" />}
                    <span>一键入库 RDS + Azure 配音 + 审核</span>
                  </button>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  <label className="space-y-0.5">
                    <span className={`block text-[11px] ${currentTheme.textMuted}`}>词性 (pos)</span>
                    <input
                      value={quickDraft.pos}
                      onChange={(e) => setQuickDraft({ ...quickDraft, pos: e.target.value })}
                      className={`w-full px-2 py-1 rounded border ${borderCls} bg-transparent font-mono`}
                    />
                  </label>
                  <label className="space-y-0.5">
                    <span className={`block text-[11px] ${currentTheme.textMuted}`}>音标 (phonetic)</span>
                    <input
                      value={quickDraft.phonetic}
                      onChange={(e) => setQuickDraft({ ...quickDraft, phonetic: e.target.value })}
                      className={`w-full px-2 py-1 rounded border ${borderCls} bg-transparent font-mono`}
                    />
                  </label>
                  <label className="space-y-0.5">
                    <span className={`block text-[11px] ${currentTheme.textMuted}`}>中文释义 (chinese)</span>
                    <input
                      value={quickDraft.chinese}
                      onChange={(e) => setQuickDraft({ ...quickDraft, chinese: e.target.value })}
                      className={`w-full px-2 py-1 rounded border ${borderCls} bg-transparent`}
                    />
                  </label>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <label className="space-y-0.5">
                    <span className={`block text-[11px] ${currentTheme.textMuted}`}>英文释义 (englishDef)</span>
                    <input
                      value={quickDraft.englishDef}
                      onChange={(e) => setQuickDraft({ ...quickDraft, englishDef: e.target.value })}
                      className={`w-full px-2 py-1 rounded border ${borderCls} bg-transparent`}
                    />
                  </label>
                  <label className="space-y-0.5">
                    <span className={`block text-[11px] ${currentTheme.textMuted}`}>常用搭配 (collocation)</span>
                    <input
                      value={quickDraft.collocation}
                      onChange={(e) => setQuickDraft({ ...quickDraft, collocation: e.target.value })}
                      className={`w-full px-2 py-1 rounded border ${borderCls} bg-transparent`}
                    />
                  </label>
                </div>

                <label className="block space-y-0.5">
                  <span className={`block text-[11px] ${currentTheme.textMuted}`}>例句 (exampleSentence)</span>
                  <input
                    value={quickDraft.exampleSentence}
                    onChange={(e) => setQuickDraft({ ...quickDraft, exampleSentence: e.target.value })}
                    className={`w-full px-2 py-1 rounded border ${borderCls} bg-transparent`}
                  />
                </label>
              </div>
            )}
          </div>
        )}
      </section>

      {/* Filter Bar: Letter Tabs + Status Filter */}
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
        <div className="flex flex-wrap items-center gap-1">
          {[
            { id: 'ACTIVE', label: '有进度分卷' },
            { id: 'ALL', label: `全部 (${volumeRows.length})` },
            { id: 'CURATED_ONLY', label: `仅 curated (${curatedStats.total})` },
            ...letters.map((l) => ({
              id: l,
              label: l === 'PH' ? '词组 PH' : l === 'IR' ? '不规则 IR' : l,
            })),
          ].map((btn) => {
            const active = letterFilter === btn.id;
            return (
              <button
                key={btn.id}
                type="button"
                onClick={() => setLetterFilter(btn.id)}
                className={`px-2 py-1 rounded-md font-mono font-semibold border cursor-pointer transition-colors ${
                  active
                    ? `${currentTheme.accentBtn} border-transparent`
                    : `${borderCls} ${isDark ? 'text-slate-300 hover:bg-white/5' : 'text-slate-700 hover:bg-slate-100'}`
                }`}
              >
                {btn.label}
              </button>
            );
          })}
        </div>

        <div className="flex flex-wrap items-center gap-1">
          {(
            [
              { id: 'all', label: '全部状态' },
              { id: 'has_gap', label: '有缺口' },
              { id: 'need_import', label: '待入库' },
              { id: 'need_audio', label: '待配音' },
              { id: 'need_approve', label: '待审核' },
              { id: 'need_oss', label: '待同步OSS' },
              { id: 'closed', label: '已闭环' },
            ] as const
          ).map((f) => (
            <button
              key={f.id}
              type="button"
              onClick={() => setStatusFilter(f.id)}
              className={`px-2 py-1 rounded-md border cursor-pointer ${
                statusFilter === f.id
                  ? 'border-indigo-500 bg-indigo-50 text-indigo-700 dark:bg-indigo-950/60 dark:text-indigo-200 font-semibold'
                  : `${borderCls} ${currentTheme.textMuted}`
              }`}
            >
              {f.label}
            </button>
          ))}
        </div>
      </div>

      {/* Dedicated Curated Independent Row Card */}
      <section className={`${currentTheme.cardBg} border-2 border-indigo-200 dark:border-indigo-900/70 rounded-xl p-3.5`}>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <Sparkles className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
              <span className={`text-sm font-bold ${currentTheme.textHeading}`}>
                课程原有词条独立账目（source = curated）
              </span>
              <span className="font-mono text-xs font-bold px-2 py-0.5 rounded-full bg-indigo-50 text-indigo-700 dark:bg-indigo-950/60 dark:text-indigo-300">
                {curatedStats.total} 词
              </span>
              <span className={`text-[11px] font-mono ${currentTheme.textMuted}`}>
                7071 交集 {curatedInSeedCount} 词 · 课文独有扩展 {curatedStats.nonSeedCount} 词 · 多音词{' '}
                {curatedStats.polyphoneCount} 词
              </span>
            </div>
            <div className={`flex flex-wrap items-center gap-4 text-xs tabular-nums ${currentTheme.textMuted}`}>
              <span>
                已配音 <strong className="text-emerald-700 dark:text-emerald-400">{curatedStats.audioReady}</strong> /{' '}
                {curatedStats.total}
              </span>
              <span>
                已审核 <strong className={currentTheme.textHeading}>{curatedStats.approved}</strong> / {curatedStats.total}
              </span>
              <span>
                已同步 OSS <strong className="text-indigo-600 dark:text-indigo-300">{curatedStats.syncedOss}</strong> /{' '}
                {curatedStats.total}
              </span>
              {extraNonCuratedItems.length > 0 && (
                <span>另有非 7071 普通词条 {extraNonCuratedItems.length} 词</span>
              )}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 text-xs">
            <button
              type="button"
              disabled={curatedStats.total === 0}
              onClick={handleExportCuratedBackup}
              className={`px-3 py-1.5 rounded-lg font-semibold border ${borderCls} flex items-center gap-1.5 cursor-pointer disabled:opacity-40 ${
                isDark ? 'hover:bg-white/5 text-slate-200' : 'hover:bg-slate-100 text-slate-800'
              }`}
            >
              <Download className="w-3.5 h-3.5" />
              <span>导出备份 (JSON)</span>
            </button>

            <button
              type="button"
              disabled={
                busyKey !== null ||
                curatedStats.total === 0 ||
                (dataSource === 'backend' && !azureStatus?.configured)
              }
              onClick={() => void handleResynthesizeAllCurated()}
              className={`px-3 py-1.5 rounded-lg font-semibold flex items-center gap-1.5 cursor-pointer disabled:opacity-40 ${currentTheme.accentBtn}`}
            >
              {busyKey === 'curated:audio' ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Mic className="w-3.5 h-3.5" />
              )}
              <span>统一 Azure 重配音频 ({curatedStats.total})</span>
            </button>

            <button
              type="button"
              disabled={curatedStats.total === 0}
              onClick={() =>
                onOpenPreview({
                  label: `课程 curated 词条 (${curatedStats.total} 词)`,
                  sourceFilter: 'curated',
                  preset: 'all',
                })
              }
              className={`px-3 py-1.5 rounded-lg font-semibold border ${borderCls} flex items-center gap-1.5 cursor-pointer disabled:opacity-40 ${
                isDark ? 'hover:bg-white/5 text-slate-200' : 'hover:bg-slate-100 text-slate-800'
              }`}
            >
              <Eye className="w-3.5 h-3.5" />
              <span>预览审校</span>
            </button>
          </div>
        </div>
      </section>

      {/* Main Alphabetical Volume Matrix Table */}
      {letterFilter !== 'CURATED_ONLY' && (
        <section className={`${currentTheme.cardBg} border ${currentTheme.cardBorder} rounded-xl overflow-hidden`}>
          {loading ? (
            <div className={`p-8 text-center text-xs ${currentTheme.textMuted} flex items-center justify-center gap-2`}>
              <Loader2 className="w-4 h-4 animate-spin" />
              <span>正在拉取全量 RDS 词条与本地 62 分卷索引并计算进度矩阵…</span>
            </div>
          ) : !volumeIndex ? (
            <div className={`p-6 text-center text-xs ${currentTheme.textMuted}`}>
              未读取到本地 `/api/local-lexicon/volume-index`（请确保通过本地 `npm run dev` 启动服务）。
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead className={`${subtleBg} border-b ${borderCls} text-[11px] ${currentTheme.textMuted}`}>
                  <tr>
                    <th className="py-2.5 px-3 font-semibold">分卷</th>
                    <th className="py-2.5 px-3 font-semibold">词段范围</th>
                    <th className="py-2.5 px-3 font-semibold text-right">磁盘建词</th>
                    <th className="py-2.5 px-3 font-semibold text-right">RDS 入库</th>
                    <th className="py-2.5 px-3 font-semibold text-right">已配音</th>
                    <th className="py-2.5 px-3 font-semibold text-right">已审核</th>
                    <th className="py-2.5 px-3 font-semibold text-right">已同步 OSS</th>
                    <th className="py-2.5 px-3 font-semibold">缺口 / 状态</th>
                    <th className="py-2.5 px-3 font-semibold text-right">工作流引导</th>
                  </tr>
                </thead>
                <tbody className={`divide-y ${borderCls} tabular-nums`}>
                  {visibleRows.length === 0 ? (
                    <tr>
                      <td colSpan={9} className={`py-8 text-center ${currentTheme.textMuted}`}>
                        当前筛选条件下无匹配分卷。
                      </td>
                    </tr>
                  ) : (
                    visibleRows.map((row) => {
                      const { vol } = row;
                      const volVocabIds = vol.seedEntries.map((e) => e.vocabId);
                      const isRowBusy = busyKey !== null && busyKey.endsWith(`:${vol.volumeId}`);
                      const canImport = vol.completedCount > 0 && row.inRdsItems.length < vol.completedCount;
                      const canAudio = row.missingAudioIds.length > 0;
                      const canApprove = row.draftItems.some((d) => d.audioStatus === 'ready');

                      return (
                        <tr
                          key={vol.volumeId}
                          className={`${isDark ? 'hover:bg-white/[0.02]' : 'hover:bg-slate-50/70'} transition-colors`}
                        >
                          <td className="py-2.5 px-3 font-mono font-bold whitespace-nowrap">
                            <span className={currentTheme.textHeading}>{vol.volumeId}</span>
                            <span className={`ml-1.5 text-[10px] font-normal ${currentTheme.textMuted}`}>
                              D{vol.dayIndex}
                            </span>
                          </td>
                          <td className={`py-2.5 px-3 font-mono text-[11px] ${currentTheme.textMuted} whitespace-nowrap`}>
                            {vol.firstLemma} .. {vol.lastLemma}
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono whitespace-nowrap">
                            <span
                              className={
                                vol.completedCount >= vol.wordCount
                                  ? 'text-emerald-700 dark:text-emerald-400 font-semibold'
                                  : vol.completedCount > 0
                                  ? 'text-amber-600 dark:text-amber-400 font-semibold'
                                  : currentTheme.textMuted
                              }
                            >
                              {vol.completedCount}/{vol.wordCount}
                            </span>
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono whitespace-nowrap">
                            <span
                              className={
                                row.inRdsItems.length >= vol.wordCount
                                  ? 'text-emerald-700 dark:text-emerald-400 font-semibold'
                                  : row.inRdsItems.length > 0
                                  ? currentTheme.textHeading
                                  : currentTheme.textMuted
                              }
                            >
                              {row.inRdsItems.length}/{vol.wordCount}
                            </span>
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono whitespace-nowrap">
                            <button
                              type="button"
                              disabled={row.inRdsItems.length === 0}
                              onClick={() =>
                                onOpenPreview({
                                  label: `分卷 ${vol.volumeId} (${row.missingAudioIds.length > 0 ? '缺音' : '全部'})`,
                                  volumeId: vol.volumeId,
                                  vocabIds: volVocabIds,
                                  preset: row.missingAudioIds.length > 0 ? 'missing_audio' : 'all',
                                })
                              }
                              className={`cursor-pointer disabled:cursor-default ${
                                row.missingAudioIds.length > 0
                                  ? 'text-amber-600 dark:text-amber-400 font-semibold underline'
                                  : row.audioReadyCount > 0
                                  ? 'text-emerald-700 dark:text-emerald-400 font-semibold'
                                  : currentTheme.textMuted
                              }`}
                            >
                              {row.audioReadyCount}
                            </button>
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono whitespace-nowrap">
                            <button
                              type="button"
                              disabled={row.inRdsItems.length === 0}
                              onClick={() =>
                                onOpenPreview({
                                  label: `分卷 ${vol.volumeId} (${row.draftItems.length > 0 ? '待审' : '全部'})`,
                                  volumeId: vol.volumeId,
                                  vocabIds: volVocabIds,
                                  preset: row.draftItems.length > 0 ? 'draft' : 'all',
                                })
                              }
                              className={`cursor-pointer disabled:cursor-default ${
                                row.draftItems.length > 0
                                  ? 'text-amber-600 dark:text-amber-400 font-semibold underline'
                                  : row.approvedCount > 0
                                  ? 'text-emerald-700 dark:text-emerald-400 font-semibold'
                                  : currentTheme.textMuted
                              }`}
                            >
                              {row.approvedCount}
                            </button>
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono whitespace-nowrap">
                            <span
                              className={
                                row.unsyncedOssCount > 0
                                  ? 'text-indigo-600 dark:text-indigo-300 font-semibold'
                                  : row.syncedOssCount > 0
                                  ? 'text-emerald-700 dark:text-emerald-400 font-semibold'
                                  : currentTheme.textMuted
                              }
                            >
                              {row.syncedOssCount}
                            </span>
                          </td>
                          <td className="py-2.5 px-3 max-w-[240px]">
                            {row.stateTag === 'closed' ? (
                              <span className="inline-flex items-center gap-1 text-emerald-700 dark:text-emerald-400 font-semibold">
                                <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                                <span>已闭环</span>
                              </span>
                            ) : row.stateTag === 'not_generated' ? (
                              <span className={currentTheme.textMuted}>未建词（终端跑 lexicon:enrich）</span>
                            ) : row.missingLemmas.length > 0 && row.missingLemmas.length <= 5 ? (
                              <span className="text-amber-700 dark:text-amber-300">
                                缺 {row.missingLemmas.join('、')}
                              </span>
                            ) : row.missingLemmas.length > 5 ? (
                              <span className="text-sky-700 dark:text-sky-300">
                                待入库 {row.missingLemmas.length} 词
                              </span>
                            ) : row.missingAudioIds.length > 0 ? (
                              <span className="text-amber-700 dark:text-amber-300">
                                待配音 {row.missingAudioIds.length} 词
                              </span>
                            ) : row.draftItems.length > 0 ? (
                              <span className="text-amber-700 dark:text-amber-300">
                                待审核 {row.draftItems.length} 词
                              </span>
                            ) : (
                              <span className="text-indigo-600 dark:text-indigo-300">
                                待同步 OSS {row.unsyncedOssCount} 词
                              </span>
                            )}
                          </td>
                          <td className="py-2.5 px-3 text-right whitespace-nowrap">
                            <div className="inline-flex items-center gap-1.5">
                              {canImport && (
                                <button
                                  type="button"
                                  disabled={busyKey !== null}
                                  onClick={() => void handleImportVolumeToRds(row)}
                                  className={`px-2 py-1 rounded-md text-[11px] font-semibold flex items-center gap-1 cursor-pointer disabled:opacity-40 ${
                                    row.stateTag === 'need_import'
                                      ? currentTheme.accentBtn
                                      : `border ${borderCls} ${isDark ? 'text-slate-200 hover:bg-white/5' : 'text-slate-700 hover:bg-slate-100'}`
                                  }`}
                                >
                                  {isRowBusy && busyKey?.startsWith('import:') ? (
                                    <Loader2 className="w-3 h-3 animate-spin" />
                                  ) : (
                                    <HardDriveUpload className="w-3 h-3" />
                                  )}
                                  <span>入库RDS</span>
                                </button>
                              )}

                              {canAudio && (
                                <button
                                  type="button"
                                  disabled={busyKey !== null || (dataSource === 'backend' && !azureStatus?.configured)}
                                  onClick={() => void handleSynthesizeVolumeAudio(row)}
                                  className={`px-2 py-1 rounded-md text-[11px] font-semibold flex items-center gap-1 cursor-pointer disabled:opacity-40 ${
                                    row.stateTag === 'need_audio'
                                      ? currentTheme.accentBtn
                                      : `border ${borderCls} ${isDark ? 'text-slate-200 hover:bg-white/5' : 'text-slate-700 hover:bg-slate-100'}`
                                  }`}
                                >
                                  {isRowBusy && busyKey?.startsWith('audio:') ? (
                                    <Loader2 className="w-3 h-3 animate-spin" />
                                  ) : (
                                    <Mic className="w-3 h-3" />
                                  )}
                                  <span>配音({row.missingAudioIds.length})</span>
                                </button>
                              )}

                              {canApprove && (
                                <button
                                  type="button"
                                  disabled={busyKey !== null}
                                  onClick={() => void handleApproveVolumeDrafts(row)}
                                  className={`px-2 py-1 rounded-md text-[11px] font-semibold flex items-center gap-1 cursor-pointer disabled:opacity-40 ${
                                    row.stateTag === 'need_approve'
                                      ? currentTheme.accentBtn
                                      : `border ${borderCls} ${isDark ? 'text-slate-200 hover:bg-white/5' : 'text-slate-700 hover:bg-slate-100'}`
                                  }`}
                                >
                                  {isRowBusy && busyKey?.startsWith('approve:') ? (
                                    <Loader2 className="w-3 h-3 animate-spin" />
                                  ) : (
                                    <ShieldCheck className="w-3 h-3" />
                                  )}
                                  <span>审核({row.draftItems.length})</span>
                                </button>
                              )}

                              {row.inRdsItems.length > 0 && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    onOpenPreview({
                                      label: `分卷 ${vol.volumeId} (${row.inRdsItems.length} 词)`,
                                      volumeId: vol.volumeId,
                                      vocabIds: volVocabIds,
                                      preset: 'all',
                                    })
                                  }
                                  className={`px-2 py-1 rounded-md text-[11px] font-semibold border ${borderCls} flex items-center gap-1 cursor-pointer ${
                                    isDark ? 'hover:bg-white/5 text-slate-200' : 'hover:bg-slate-100 text-slate-700'
                                  }`}
                                >
                                  <Eye className="w-3 h-3" />
                                  <span>预览审校</span>
                                </button>
                              )}
                            </div>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}
    </div>
  );
};
