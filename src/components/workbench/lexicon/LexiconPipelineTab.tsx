/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useEffect, useState } from 'react';
import { ThemeStyle } from '../../../types/article';
import {
  LexiconBatchItemStatus,
  LexiconBatchJob,
  LexiconDataSourceMode,
  LexiconPreflightReport,
} from '../../../types/lexicon';
import {
  fetchLocalDiskManifest,
  fetchLocalDiskVolume,
  getBundledA01Sample,
  runLexiconPreflight,
  teacherLexiconService,
} from '../../../services/teacherLexiconService';
import { themeMap } from '../../../utils/themeConfig';
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  FileJson,
  HardDrive,
  Loader2,
  Play,
  RotateCcw,
  ShieldCheck,
  Upload,
  XCircle,
} from 'lucide-react';

interface LexiconPipelineTabProps {
  theme: ThemeStyle;
  dataSource: LexiconDataSourceMode;
  preflightReport: LexiconPreflightReport | null;
  onPreflightLoaded: (report: LexiconPreflightReport) => void;
  onDataChanged: () => void;
  onJumpToReview: (preset?: 'all' | 'cet6' | 'aliases' | 'polyphone' | 'draft') => void;
  onToast: (type: 'ok' | 'err', text: string) => void;
}

const JOB_STATUS_LABELS: Record<LexiconBatchItemStatus, string> = {
  queued: '排队中',
  enriching: '补全中',
  saving_rds: '写库中',
  synthesizing: '配音中',
  saved_draft: '已入草稿',
  skipped_approved: '跳过已审核',
  staged_conflict: '冲突暂存',
  failed: '失败待重试',
};

export const LexiconPipelineTab: React.FC<LexiconPipelineTabProps> = ({
  theme,
  dataSource,
  preflightReport,
  onPreflightLoaded,
  onDataChanged,
  onJumpToReview,
  onToast,
}) => {
  const currentTheme = themeMap[theme];
  const isDark = currentTheme.isDarkTheme;

  const [conflictPolicy, setConflictPolicy] = useState<'skip_approved' | 'stage_conflict'>('skip_approved');
  const [synthesizeAudio, setSynthesizeAudio] = useState(true);
  const [simulateFailuresForTest, setSimulateFailuresForTest] = useState(false);

  const [jobs, setJobs] = useState<LexiconBatchJob[]>([]);
  const [activeJobId, setActiveJobId] = useState<string | null>(null);
  const [jobItemFilter, setJobItemFilter] = useState<'all' | 'failed' | 'issues' | 'succeeded'>('all');
  const [selectedFailedIds, setSelectedFailedIds] = useState<string[]>([]);

  const [runningImport, setRunningImport] = useState(false);
  const [retrying, setRetrying] = useState(false);

  const [diskVolumes, setDiskVolumes] = useState<
    Array<{ volumeId: string; filename: string; status: string; completedCount: number; wordCount: number }>
  >([]);
  const [selectedDiskVolume, setSelectedDiskVolume] = useState('A01');

  const loadJobs = async () => {
    const list = await teacherLexiconService.listBatchJobs();
    setJobs(list);
    setActiveJobId((prev) => {
      if (prev && list.some((j) => j.jobId === prev)) return prev;
      return list.length > 0 ? list[0].jobId : null;
    });
  };

  useEffect(() => {
    void loadJobs();
    void fetchLocalDiskManifest().then((m) => {
      if (m && Array.isArray(m.volumes)) {
        const available = m.volumes.filter((v) => v.completedCount > 0);
        setDiskVolumes(available);
        if (available.length > 0) setSelectedDiskVolume(available[0].volumeId);
      }
    });
  }, [dataSource]);

  const handleLoadA01Syllabus = () => {
    const bundle = getBundledA01Sample();
    const report = runLexiconPreflight(
      bundle.syllabusItems,
      'eat_lexicon_core_7071.syllabus.json (A01 150词 · 含 aliases)',
      bundle.seedProvenance
    );
    teacherLexiconService.updateGeneratedMeta(
      bundle.syllabusItems.length,
      bundle.totalSeedsInProject,
      `A01 入库包 (${bundle.syllabusItems.length} 词)`
    );
    onPreflightLoaded(report);
    onDataChanged();
    onToast('ok', `已加载并完成 A01 入库包预检（${report.validCount}/${report.totalCount} 条通过 v2.1 校验）`);
  };

  const handleLoadA01Chunk = () => {
    const bundle = getBundledA01Sample();
    const report = runLexiconPreflight(
      bundle.chunkItems,
      'by-letter/A01_0001-0150.json (A01 分卷 150词 · 含 clientItemId)',
      bundle.seedProvenance
    );
    teacherLexiconService.updateGeneratedMeta(
      bundle.chunkItems.length,
      bundle.totalSeedsInProject,
      `A01 分卷 (${bundle.chunkItems.length} 词)`
    );
    onPreflightLoaded(report);
    onDataChanged();
    onToast('ok', `已加载 A01 分卷并自动从种子补回 ${report.aliasSurfaceCount} 条别名`);
  };

  const handleLoadDiskVolume = async () => {
    const vol = await fetchLocalDiskVolume(selectedDiskVolume);
    if (!vol) {
      onToast('err', `当前环境无法读取本地磁盘分卷 ${selectedDiskVolume}（仅本地 Server 模式可用）`);
      return;
    }
    const items = vol.syllabusItems.length > 0 ? vol.syllabusItems : vol.chunkItems;
    const report = runLexiconPreflight(
      items,
      `磁盘实时读取: ${vol.filename || vol.volumeId} (${items.length} 词)`,
      vol.seedProvenance
    );
    teacherLexiconService.updateGeneratedMeta(
      items.length,
      7071,
      `本地分卷 ${vol.volumeId} (${items.length} 词)`
    );
    onPreflightLoaded(report);
    onDataChanged();
    onToast('ok', `已从本地工作区加载 ${vol.volumeId}（${items.length} 词）并完成预检`);
  };

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const text = await file.text();
      const parsed = JSON.parse(text);
      const list = Array.isArray(parsed)
        ? parsed
        : parsed && typeof parsed === 'object' && Array.isArray((parsed as { items?: unknown[] }).items)
        ? (parsed as { items: unknown[] }).items
        : null;
      if (!list) {
        throw new Error('JSON 文件须为词条数组，或包含 items 数组字段。');
      }
      const bundle = getBundledA01Sample();
      const report = runLexiconPreflight(list, `上传文件: ${file.name}`, bundle.seedProvenance);
      teacherLexiconService.updateGeneratedMeta(list.length, Math.max(list.length, 7071), file.name);
      onPreflightLoaded(report);
      onDataChanged();
      if (report.errorCount > 0) {
        onToast('err', `文件预检发现 ${report.errorCount} 处阻塞错误，请在下方错误明细中核对`);
      } else {
        onToast('ok', `文件预检通过：${report.validCount}/${report.totalCount} 条合法词条`);
      }
    } catch (err) {
      onToast('err', `解析上传文件失败：${err instanceof Error ? err.message : String(err)}`);
    }
  };

  const handleSubmitImport = async () => {
    if (!preflightReport) return;
    if (preflightReport.errorCount > 0) {
      onToast('err', `存在 ${preflightReport.errorCount} 处预检阻塞项（未知学段或字段异常），禁止直接入库`);
      return;
    }

    setRunningImport(true);
    try {
      const finishedJob = await teacherLexiconService.submitBatchImport(
        preflightReport,
        {
          conflictPolicy,
          synthesizeAudio,
          simulateFailuresForTest,
        },
        (progressJob) => {
          setJobs((prev) => {
            const exists = prev.some((j) => j.jobId === progressJob.jobId);
            return exists
              ? prev.map((j) => (j.jobId === progressJob.jobId ? progressJob : j))
              : [progressJob, ...prev];
          });
          setActiveJobId(progressJob.jobId);
        }
      );

      setJobs((prev) => [finishedJob, ...prev.filter((j) => j.jobId !== finishedJob.jobId)]);
      setActiveJobId(finishedJob.jobId);
      onDataChanged();
      if (finishedJob.counts.failed > 0) {
        onToast(
          'err',
          `批量入库完成但有 ${finishedJob.counts.failed} 条失败待重试（已入草稿 ${finishedJob.counts.succeeded} 条）`
        );
      } else {
        onToast(
          'ok',
          `批量入库完成：已写草稿 ${finishedJob.counts.succeeded} 条 · 跳过已审 ${finishedJob.counts.skippedApproved} 条 · 音频就绪 ${finishedJob.counts.audioReady} 条`
        );
      }
    } catch (err) {
      onToast('err', err instanceof Error ? err.message : String(err));
    } finally {
      setRunningImport(false);
    }
  };

  const activeJob = jobs.find((j) => j.jobId === activeJobId) || jobs[0] || null;

  useEffect(() => {
    if (dataSource !== 'backend' || !activeJobId) return;
    let cancelled = false;
    void teacherLexiconService.getBatchJob(activeJobId).then((detail) => {
      if (!cancelled) setJobs((previous) => previous.map((job) => job.jobId === detail.jobId ? detail : job));
    }).catch((error: unknown) => {
      if (!cancelled) onToast('err', error instanceof Error ? error.message : String(error));
    });
    return () => { cancelled = true; };
  }, [dataSource, activeJobId]);

  const handleRetryFailed = async (selectedOnly: boolean) => {
    if (!activeJob || !preflightReport) return;
    setRetrying(true);
    try {
      const updated = await teacherLexiconService.retryBatchJobItems(
        activeJob.jobId,
        preflightReport,
        selectedOnly ? selectedFailedIds : undefined
      );
      setJobs((prev) => prev.map((j) => (j.jobId === updated.jobId ? updated : j)));
      setSelectedFailedIds([]);
      onDataChanged();
      onToast('ok', `失败项重试完成，当前成功 ${updated.counts.succeeded}/${updated.counts.total}`);
    } catch (err) {
      onToast('err', err instanceof Error ? err.message : String(err));
    } finally {
      setRetrying(false);
    }
  };

  const filteredJobItems = activeJob
    ? (Array.isArray(activeJob.items) ? activeJob.items : []).filter((item) => {
        if (jobItemFilter === 'failed') return item.status === 'failed';
        if (jobItemFilter === 'issues') return item.status === 'staged_conflict' || item.status === 'skipped_approved';
        if (jobItemFilter === 'succeeded') return item.status === 'saved_draft';
        return true;
      })
    : [];

  const borderCls = isDark ? 'border-slate-800' : 'border-slate-200';
  const subtleBg = isDark ? 'bg-slate-900/60' : 'bg-slate-50/80';

  return (
    <div className="space-y-4">
      {/* Section 1: File Load & v2.1 Preflight Controls */}
      <section className={`${currentTheme.cardBg} border ${currentTheme.cardBorder} rounded-xl p-4 space-y-4`}>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className={`text-sm font-bold ${currentTheme.textHeading}`}>
              1. 词库包上传与 v2.1 契约预检
            </h2>
            <p className={`text-xs ${currentTheme.textMuted} mt-0.5`}>
              支持分卷文件（保留 <span className="font-mono">clientItemId</span> 续跑追溯）与全量入库包（补回{' '}
              <span className="font-mono">aliases[]</span>），预检省略字段、多音词 2 音对齐及核心快照资格。
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleLoadA01Syllabus}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer border ${
                isDark
                  ? 'border-indigo-500/40 bg-indigo-950/50 text-indigo-200 hover:bg-indigo-900/50'
                  : 'border-indigo-200 bg-indigo-50 text-indigo-700 hover:bg-indigo-100'
              }`}
            >
              <FileJson className="w-3.5 h-3.5" />
              <span>加载 A01 入库包 (syllabus 150词)</span>
            </button>

            <button
              type="button"
              onClick={handleLoadA01Chunk}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer border ${borderCls} ${
                isDark ? 'hover:bg-white/5 text-slate-200' : 'hover:bg-slate-100 text-slate-700'
              }`}
            >
              <FileJson className="w-3.5 h-3.5" />
              <span>加载 A01 分卷 (clientItemId)</span>
            </button>

            {diskVolumes.length > 0 && (
              <div className="flex items-center gap-1">
                <select
                  value={selectedDiskVolume}
                  onChange={(e) => setSelectedDiskVolume(e.target.value)}
                  className={`px-2 py-1.5 rounded-lg text-xs font-mono border ${borderCls} ${currentTheme.cardBg} ${currentTheme.textHeading}`}
                >
                  {diskVolumes.map((v) => (
                    <option key={v.volumeId} value={v.volumeId}>
                      {v.volumeId} ({v.completedCount}/{v.wordCount})
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  onClick={handleLoadDiskVolume}
                  className={`px-2.5 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer border ${borderCls} ${
                    isDark ? 'hover:bg-white/5 text-slate-200' : 'hover:bg-slate-100 text-slate-700'
                  }`}
                >
                  <HardDrive className="w-3.5 h-3.5" />
                  <span>读取磁盘</span>
                </button>
              </div>
            )}

            <label
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer border ${borderCls} ${
                isDark ? 'hover:bg-white/5 text-slate-200' : 'hover:bg-slate-100 text-slate-700'
              }`}
            >
              <Upload className="w-3.5 h-3.5" />
              <span>上传本地 JSON</span>
              <input type="file" accept=".json,application/json" onChange={handleFileUpload} className="hidden" />
            </label>
          </div>
        </div>

        {/* Preflight Summary Bar */}
        {preflightReport ? (
          <div className="space-y-3">
            <div className={`border ${borderCls} ${subtleBg} rounded-lg p-3`}>
              <div className="flex flex-wrap items-center justify-between gap-2 pb-2.5 border-b border-slate-200/70 dark:border-slate-800">
                <div className="flex flex-wrap items-center gap-2 text-xs">
                  {preflightReport.errorCount === 0 ? (
                    <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                  ) : (
                    <XCircle className="w-4 h-4 text-rose-600 dark:text-rose-400 shrink-0" />
                  )}
                  <span className={`font-semibold ${currentTheme.textHeading}`}>{preflightReport.sourceLabel}</span>
                  <span className={currentTheme.textMuted}>
                    · 格式：<span className="font-mono">{preflightReport.detectedFormat}</span>
                  </span>
                </div>

                <div className="flex flex-wrap items-center gap-2 text-xs tabular-nums">
                  <span
                    className={`font-semibold ${
                      preflightReport.errorCount === 0
                        ? 'text-emerald-700 dark:text-emerald-400'
                        : 'text-rose-600 dark:text-rose-400'
                    }`}
                  >
                    校验通过 {preflightReport.validCount} / {preflightReport.totalCount}
                  </span>
                  {preflightReport.errorCount > 0 && (
                    <span className="text-rose-600 dark:text-rose-400 font-semibold">
                      · 阻塞错误 {preflightReport.errorCount}
                    </span>
                  )}
                  {preflightReport.warningCount > 0 && (
                    <span className="text-amber-600 dark:text-amber-400">
                      · 提示 {preflightReport.warningCount}
                    </span>
                  )}
                </div>
              </div>

              {/* Clean 1-row breakdown without pill clutter */}
              <div className="grid grid-cols-2 md:grid-cols-4 gap-3 pt-2.5 text-xs">
                <div>
                  <div className={`text-[11px] ${currentTheme.textMuted}`}>核心快照候选 (isCoreDict=true)</div>
                  <div className={`text-sm font-bold tabular-nums mt-0.5 ${currentTheme.textHeading}`}>
                    {preflightReport.coreSnapshotEligibleCount} 词
                  </div>
                  <div className={`text-[11px] tabular-nums ${currentTheme.textMuted}`}>
                    小高 {preflightReport.levelBreakdown['小高'] || 0} · 初中{' '}
                    {preflightReport.levelBreakdown['初中'] || 0} · 高中{' '}
                    {preflightReport.levelBreakdown['高中'] || 0} · 四级{' '}
                    {preflightReport.levelBreakdown['四级'] || 0} · 六级{' '}
                    {preflightReport.cet6Count}
                  </div>
                </div>

                <div>
                  <div className={`text-[11px] ${currentTheme.textMuted}`}>仅在线词库 (isCoreDict=false)</div>
                  <div className={`text-sm font-bold tabular-nums mt-0.5 ${currentTheme.textHeading}`}>
                    {preflightReport.onlineOnlyCount} 词
                  </div>
                  <div className={`text-[11px] tabular-nums ${currentTheme.textMuted}`}>
                    扩展（超纲/长尾） {preflightReport.levelBreakdown['扩展'] || 0}
                  </div>
                </div>

                <div>
                  <div className={`text-[11px] ${currentTheme.textMuted}`}>别名与真多音词</div>
                  <div className={`text-sm font-bold tabular-nums mt-0.5 ${currentTheme.textHeading}`}>
                    别名 {preflightReport.aliasEntryCount} 词 ({preflightReport.aliasSurfaceCount} 形) · 多音{' '}
                    {preflightReport.polyphoneCount} 词
                  </div>
                  <div className={`text-[11px] ${currentTheme.textMuted}`}>
                    已验证 2 音 &lsquo;|&rsquo; 六字段对齐
                  </div>
                </div>

                <div>
                  <div className={`text-[11px] ${currentTheme.textMuted}`}>v2.1 省略字段与 CEFR</div>
                  <div className={`text-sm font-bold tabular-nums mt-0.5 ${currentTheme.textHeading}`}>
                    冗余省略字段 {preflightReport.omittedFieldsPresentCount} · 已填 CEFR{' '}
                    {preflightReport.cefrSpecifiedCount}
                  </div>
                  <div className={`text-[11px] ${currentTheme.textMuted}`}>
                    definitionChinese / displayWord 等已规范省略
                  </div>
                </div>
              </div>
            </div>

            {/* Issues Table if any */}
            {preflightReport.issues.length > 0 && (
              <div className={`border ${borderCls} rounded-lg overflow-hidden`}>
                <div className="px-3 py-2 bg-amber-50/70 dark:bg-amber-950/30 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between text-xs">
                  <span className="font-semibold text-amber-800 dark:text-amber-200 flex items-center gap-1.5">
                    <AlertTriangle className="w-3.5 h-3.5" />
                    预检发现 {preflightReport.issues.length} 条告警或阻塞问题（仅展示前 20 条）
                  </span>
                </div>
                <div className="max-h-44 overflow-y-auto divide-y divide-slate-200/70 dark:divide-slate-800 text-xs">
                  {preflightReport.issues.slice(0, 20).map((issue, idx) => (
                    <div key={`${issue.vocabId}-${issue.code}-${idx}`} className="px-3 py-1.5 flex items-center gap-3">
                      <span
                        className={`font-mono text-[11px] font-semibold shrink-0 ${
                          issue.severity === 'error' ? 'text-rose-600 dark:text-rose-400' : 'text-amber-600'
                        }`}
                      >
                        [{issue.severity === 'error' ? '阻塞' : '提醒'}] #{issue.rowIndex}
                      </span>
                      <span className="font-mono font-semibold shrink-0">{issue.lemma}</span>
                      <span className={`text-[11px] font-mono ${currentTheme.textMuted} shrink-0`}>{issue.code}</span>
                      <span className={currentTheme.textBody}>{issue.message}</span>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Import Configuration & Submit Action */}
            <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
              <div className="flex flex-wrap items-center gap-4 text-xs">
                <label className="flex items-center gap-2">
                  <span className={currentTheme.textMuted}>已有审核词冲突策略：</span>
                  <select
                    value={conflictPolicy}
                    onChange={(e) => setConflictPolicy(e.target.value as 'skip_approved' | 'stage_conflict')}
                    className={`px-2.5 py-1 rounded-lg border ${borderCls} ${currentTheme.cardBg} ${currentTheme.textHeading}`}
                  >
                    <option value="skip_approved">跳过已审核 (仅幂等补齐 aliases)</option>
                    <option value="stage_conflict">暂存冲突快照待人工比对</option>
                  </select>
                </label>

                <label className="flex items-center gap-1.5 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={synthesizeAudio}
                    onChange={(e) => setSynthesizeAudio(e.target.checked)}
                    className="rounded border-slate-300"
                  />
                  <span className={currentTheme.textBody}>
                    {dataSource === 'backend'
                      ? '入库后触发服务端 TTS（若走本地代理 Azure TTS，请取消后到「配音进度」批量上传）'
                      : '入库后自动合成草稿 TTS 音频'}
                  </span>
                </label>

                {dataSource === 'mock' && (
                  <label className="flex items-center gap-1.5 cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={simulateFailuresForTest}
                      onChange={(e) => setSimulateFailuresForTest(e.target.checked)}
                      className="rounded border-slate-300"
                    />
                    <span className="text-amber-700 dark:text-amber-300">演练注入 2 条失败项以便验证重试</span>
                  </label>
                )}
              </div>

              <button
                type="button"
                disabled={runningImport || preflightReport.errorCount > 0 || preflightReport.validCount === 0}
                onClick={handleSubmitImport}
                className={`px-4 py-2 rounded-lg text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed ${currentTheme.accentBtn}`}
              >
                {runningImport ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Play className="w-3.5 h-3.5" />
                )}
                <span>
                  {runningImport
                    ? '分片写入与配音中...'
                    : `提交入库至 ${dataSource === 'backend' ? 'Backend RDS' : 'Mock RDS'} (${preflightReport.validCount} 词)`}
                </span>
              </button>
            </div>
          </div>
        ) : (
          <div className={`border border-dashed ${borderCls} rounded-lg p-6 text-center text-xs ${currentTheme.textMuted}`}>
            点击上方按钮加载 A01（150 词）或上传自定义 JSON 进行 v2.1 预检。
          </div>
        )}
      </section>

      {/* Section 2: Active Batch Job Progress & Failed Retry Queue */}
      {activeJob && (
        <section className={`${currentTheme.cardBg} border ${currentTheme.cardBorder} rounded-xl p-4 space-y-3`}>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className={`text-sm font-bold ${currentTheme.textHeading}`}>
                2. 批量建词 / 入库进度与失败重试台
              </h3>
              <p className={`text-xs ${currentTheme.textMuted} font-mono mt-0.5`}>
                jobId: {activeJob.jobId} · 状态: {activeJob.status} · 来源: {activeJob.sourceLabel}
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {jobs.length > 1 && (
                <select
                  value={activeJob.jobId}
                  onChange={(e) => setActiveJobId(e.target.value)}
                  className={`px-2.5 py-1 rounded-lg text-xs font-mono border ${borderCls} ${currentTheme.cardBg} ${currentTheme.textHeading}`}
                >
                  {jobs.map((j) => (
                    <option key={j.jobId} value={j.jobId}>
                      {j.jobId} ({j.counts.succeeded}/{j.counts.total})
                    </option>
                  ))}
                </select>
              )}

              {activeJob.counts.failed > 0 && (
                <>
                  {selectedFailedIds.length > 0 && (
                    <button
                      type="button"
                      disabled={retrying}
                      onClick={() => handleRetryFailed(true)}
                      className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-amber-600 hover:bg-amber-700 text-white flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
                    >
                      <RotateCcw className="w-3.5 h-3.5" />
                      <span>重试勾选失败项 ({selectedFailedIds.length})</span>
                    </button>
                  )}
                  <button
                    type="button"
                    disabled={retrying}
                    onClick={() => handleRetryFailed(false)}
                    className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-rose-600 hover:bg-rose-700 text-white flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
                  >
                    {retrying ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <RotateCcw className="w-3.5 h-3.5" />}
                    <span>一键重试全部失败项 ({activeJob.counts.failed})</span>
                  </button>
                </>
              )}

              <button
                type="button"
                onClick={() => onJumpToReview('all')}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold border ${borderCls} flex items-center gap-1.5 whitespace-nowrap cursor-pointer ${
                  isDark ? 'hover:bg-white/5 text-slate-200' : 'hover:bg-slate-100 text-slate-700'
                }`}
              >
                <span>前往词条审校台</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          {/* Progress Bar + Tabular Metrics */}
          <div className={`border ${borderCls} ${subtleBg} rounded-lg p-3 space-y-2.5`}>
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs tabular-nums">
              <div className="flex flex-wrap items-center gap-4">
                <span>
                  总计 <strong className={currentTheme.textHeading}>{activeJob.counts.total}</strong>
                </span>
                <span className="text-emerald-700 dark:text-emerald-400">
                  已入草稿 <strong>{activeJob.counts.succeeded}</strong>
                </span>
                <span className={currentTheme.textMuted}>
                  跳过已审 <strong>{activeJob.counts.skippedApproved}</strong>
                </span>
                <span className="text-amber-700 dark:text-amber-300">
                  冲突暂存 <strong>{activeJob.counts.conflicts}</strong>
                </span>
                <span className={activeJob.counts.failed > 0 ? 'text-rose-600 dark:text-rose-400 font-semibold' : currentTheme.textMuted}>
                  失败待重试 <strong>{activeJob.counts.failed}</strong>
                </span>
                <span className="text-indigo-700 dark:text-indigo-300">
                  配音就绪 <strong>{activeJob.counts.audioReady}</strong>
                </span>
              </div>
              <span className="font-mono">
                {Math.round(
                  ((activeJob.counts.succeeded +
                    activeJob.counts.skippedApproved +
                    activeJob.counts.conflicts +
                    activeJob.counts.failed) /
                    Math.max(1, activeJob.counts.total)) *
                    100
                )}
                %
              </span>
            </div>

            <div className="w-full h-1.5 bg-slate-200 dark:bg-slate-800 rounded-sm overflow-hidden flex">
              <div
                className="bg-emerald-500 transition-all duration-200"
                style={{ width: `${(activeJob.counts.succeeded / Math.max(1, activeJob.counts.total)) * 100}%` }}
              />
              <div
                className="bg-amber-500 transition-all duration-200"
                style={{
                  width: `${((activeJob.counts.skippedApproved + activeJob.counts.conflicts) / Math.max(1, activeJob.counts.total)) * 100}%`,
                }}
              />
              <div
                className="bg-rose-500 transition-all duration-200"
                style={{ width: `${(activeJob.counts.failed / Math.max(1, activeJob.counts.total)) * 100}%` }}
              />
            </div>
          </div>

          {/* Item Filter Strip */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 text-xs">
              {(
                [
                  { id: 'all', label: `全部 (${activeJob.items.length})` },
                  { id: 'failed', label: `仅看失败 (${activeJob.counts.failed})` },
                  {
                    id: 'issues',
                    label: `跳过/冲突 (${activeJob.counts.skippedApproved + activeJob.counts.conflicts})`,
                  },
                  { id: 'succeeded', label: `已入草稿 (${activeJob.counts.succeeded})` },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setJobItemFilter(tab.id)}
                  className={`px-2.5 py-1 rounded-md text-xs font-medium whitespace-nowrap cursor-pointer transition-colors ${
                    jobItemFilter === tab.id
                      ? isDark
                        ? 'bg-slate-700 text-white'
                        : 'bg-slate-900 text-white'
                      : isDark
                      ? 'text-slate-400 hover:bg-white/5'
                      : 'text-slate-600 hover:bg-slate-100'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            <div className="flex items-center gap-2 text-xs">
              <button
                type="button"
                onClick={() => onJumpToReview('cet6')}
                className="text-indigo-600 dark:text-indigo-400 hover:underline cursor-pointer whitespace-nowrap"
              >
                抽检六级词 →
              </button>
              <button
                type="button"
                onClick={() => onJumpToReview('aliases')}
                className="text-indigo-600 dark:text-indigo-400 hover:underline cursor-pointer whitespace-nowrap"
              >
                抽检带别名词 →
              </button>
              <button
                type="button"
                onClick={() => onJumpToReview('polyphone')}
                className="text-indigo-600 dark:text-indigo-400 hover:underline cursor-pointer whitespace-nowrap"
              >
                抽检真多音词 →
              </button>
            </div>
          </div>

          {/* Compact Job Items Table */}
          <div className={`border ${borderCls} rounded-lg overflow-hidden`}>
            <div className="max-h-72 overflow-y-auto overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead
                  className={`sticky top-0 z-10 border-b ${borderCls} ${
                    isDark ? 'bg-slate-900 text-slate-400' : 'bg-slate-50 text-slate-500'
                  }`}
                >
                  <tr>
                    <th className="py-2 px-2.5 w-8">
                      <ShieldCheck className="w-3.5 h-3.5 opacity-60" />
                    </th>
                    <th className="py-2 px-2.5 font-semibold">词条 (lemma)</th>
                    <th className="py-2 px-2.5 font-semibold font-mono">clientItemId</th>
                    <th className="py-2 px-2.5 font-semibold">学段</th>
                    <th className="py-2 px-2.5 font-semibold">状态</th>
                    <th className="py-2 px-2.5 font-semibold">音频</th>
                    <th className="py-2 px-2.5 font-semibold">备注/诊断</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200/70 dark:divide-slate-800">
                  {filteredJobItems.slice(0, 150).map((it) => {
                    const checked = selectedFailedIds.includes(it.vocabId);
                    return (
                      <tr key={it.vocabId} className="hover:bg-black/[0.02] dark:hover:bg-white/[0.02]">
                        <td className="py-1.5 px-2.5">
                          {it.status === 'failed' ? (
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={(e) => {
                                setSelectedFailedIds((prev) =>
                                  e.target.checked
                                    ? [...prev, it.vocabId]
                                    : prev.filter((id) => id !== it.vocabId)
                                );
                              }}
                            />
                          ) : (
                            <span className="text-[10px] opacity-40">·</span>
                          )}
                        </td>
                        <td className={`py-1.5 px-2.5 font-semibold ${currentTheme.textHeading}`}>
                          {it.lemma}
                          <span className={`ml-1.5 text-[11px] font-mono font-normal ${currentTheme.textMuted}`}>
                            {it.vocabId}
                          </span>
                        </td>
                        <td className={`py-1.5 px-2.5 font-mono text-[11px] ${currentTheme.textMuted}`}>
                          {it.clientItemId || '—'}
                        </td>
                        <td className="py-1.5 px-2.5">
                          <span>{it.level}</span>
                          {it.isPolyphone && (
                            <span className="ml-1.5 text-[11px] text-amber-700 dark:text-amber-300">· 多音</span>
                          )}
                          {it.aliasesCount > 0 && (
                            <span className="ml-1.5 text-[11px] text-indigo-600 dark:text-indigo-300 tabular-nums">
                              · 别名×{it.aliasesCount}
                            </span>
                          )}
                        </td>
                        <td className="py-1.5 px-2.5 font-medium">
                          <span
                            className={
                              it.status === 'saved_draft'
                                ? 'text-emerald-700 dark:text-emerald-400'
                                : it.status === 'failed'
                                ? 'text-rose-600 dark:text-rose-400 font-semibold'
                                : 'text-amber-700 dark:text-amber-300'
                            }
                          >
                            {JOB_STATUS_LABELS[it.status]}
                          </span>
                        </td>
                        <td className="py-1.5 px-2.5 font-mono text-[11px]">
                          <span
                            className={
                              it.audioStatus === 'ready'
                                ? 'text-emerald-600 dark:text-emerald-400'
                                : it.audioStatus === 'failed'
                                ? 'text-rose-600 dark:text-rose-400'
                                : currentTheme.textMuted
                            }
                          >
                            {it.audioStatus}
                          </span>
                        </td>
                        <td className={`py-1.5 px-2.5 ${it.errorMessage ? 'text-rose-600 dark:text-rose-400' : currentTheme.textMuted}`}>
                          {it.errorMessage || (it.level === '扩展' ? '仅在线查询 (isCoreDict=false)' : '正常')}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </section>
      )}
    </div>
  );
};
