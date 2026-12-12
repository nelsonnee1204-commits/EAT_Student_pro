/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useCallback, useEffect, useState } from 'react';
import { ThemeStyle } from '../../../types/article';
import {
  LexiconDashboardSummary,
  LexiconDataSourceMode,
  LexiconPreflightReport,
  LexiconWorkbenchTab,
} from '../../../types/lexicon';
import {
  getBundledA01Sample,
  runLexiconPreflight,
  teacherLexiconService,
} from '../../../services/teacherLexiconService';
import { themeMap } from '../../../utils/themeConfig';
import { LexiconPipelineTab } from './LexiconPipelineTab';
import { LexiconReviewTab } from './LexiconReviewTab';
import { LexiconPublishTab } from './LexiconPublishTab';
import { LexiconVolumeMatrixView, type LexiconReviewDrilldownScope } from './LexiconVolumeMatrixView';
import {
  BookMarked,
  CheckCircle2,
  Database,
  FileCheck2,
  LayoutGrid,
  Loader2,
  RefreshCw,
  RotateCcw,
  X,
  XCircle,
} from 'lucide-react';

interface LexiconWorkbenchViewProps {
  theme: ThemeStyle;
}

export const LexiconWorkbenchView: React.FC<LexiconWorkbenchViewProps> = ({ theme }) => {
  const currentTheme = themeMap[theme];
  const isDark = currentTheme.isDarkTheme;
  const borderCls = isDark ? 'border-slate-800' : 'border-slate-200';

  const STORAGE_KEY_ACTIVE_TAB = 'eat_workbench_lexicon_active_tab_v1';

  const [activeTab, setActiveTabState] = useState<LexiconWorkbenchTab>(() => {
    try {
      const saved = sessionStorage.getItem(STORAGE_KEY_ACTIVE_TAB);
      if (saved === 'matrix' || saved === 'pipeline' || saved === 'review' || saved === 'publish') return saved;
    } catch {
      // ignore storage errors
    }
    return 'matrix';
  });
  const setActiveTab = useCallback((next: LexiconWorkbenchTab) => {
    setActiveTabState(next);
    try {
      sessionStorage.setItem(STORAGE_KEY_ACTIVE_TAB, next);
    } catch {
      // ignore storage errors
    }
  }, []);
  const [reviewPreset, setReviewPreset] = useState<
    'all' | 'cet6' | 'aliases' | 'polyphone' | 'draft' | 'approved' | 'missing_audio' | 'unsynced_oss'
  >('all');
  const [reviewScope, setReviewScope] = useState<LexiconReviewDrilldownScope | null>(null);
  const [dataSource, setDataSource] = useState<LexiconDataSourceMode>(() => teacherLexiconService.getDataSource());
  const [backendStatusNote, setBackendStatusNote] = useState<string>('');
  const [probingBackend, setProbingBackend] = useState(false);

  const [preflightReport, setPreflightReport] = useState<LexiconPreflightReport | null>(() => {
    const bundle = getBundledA01Sample();
    return runLexiconPreflight(
      bundle.syllabusItems,
      'eat_lexicon_core_7071.syllabus.json (A01 150词 · 默认验证样本)',
      bundle.seedProvenance
    );
  });

  const [summary, setSummary] = useState<LexiconDashboardSummary>(() => ({
    dataSource: teacherLexiconService.getDataSource(),
    datasetLabel: teacherLexiconService.getDataSource() === 'backend' ? 'Backend RDS 联调' : 'A01 分卷 (150 词)',
    promptVersion: 'v2.1',
    generatedCount: 150,
    totalTargetCount: 7071,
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
    latestSnapshotVersion: '未构建',
    latestSnapshotWordCount: 0,
    lastPublishedAt: null,
    aliasCount: 0,
  }));

  const [toast, setToast] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const refreshSummary = useCallback(async () => {
    const next = await teacherLexiconService.getDashboardSummary();
    setSummary(next);
  }, []);

  useEffect(() => {
    void refreshSummary();
  }, [refreshSummary, dataSource]);

  const showToast = useCallback((type: 'ok' | 'err', text: string) => {
    setToast({ type, text });
  }, []);

  const handleSwitchDataSource = async (nextMode: LexiconDataSourceMode) => {
    if (nextMode === 'backend') {
      setProbingBackend(true);
      const probe = await teacherLexiconService.probeBackendLexiconSupport();
      setProbingBackend(false);
      setBackendStatusNote(probe.message);
      if (!probe.lexiconListReady) {
        showToast('err', probe.message);
        return;
      }
      teacherLexiconService.setDataSource('backend');
      setDataSource('backend');
      showToast('ok', probe.message);
      await refreshSummary();
      return;
    }

    teacherLexiconService.setDataSource('mock');
    setDataSource('mock');
    setBackendStatusNote('已切换至本地 Mock 契约演练模式（默认加载 A01 150 词真实样本）');
    await refreshSummary();
  };

  const handleResetMock = async () => {
    teacherLexiconService.resetMockWorkspace();
    const bundle = getBundledA01Sample();
    setPreflightReport(
      runLexiconPreflight(
        bundle.syllabusItems,
        'eat_lexicon_core_7071.syllabus.json (A01 150词 · 默认验证样本)',
        bundle.seedProvenance
      )
    );
    await refreshSummary();
    showToast('ok', '已重置本地 A01 契约演练状态');
  };

  return (
    <div className="max-w-7xl mx-auto px-4 md:px-6 py-5 space-y-4">
      {/* Header Row: Title, Explicit Data Source Indicator & Switcher */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="flex flex-wrap items-center gap-2.5">
            <BookMarked className={`w-5 h-5 ${currentTheme.textHeading}`} />
            <h1 className={`text-lg font-bold tracking-tight ${currentTheme.textHeading}`}>
              云字典工作台
            </h1>
            <span
              className={`px-2 py-0.5 rounded-md text-[11px] font-mono font-semibold border ${
                dataSource === 'backend'
                  ? 'border-emerald-300 dark:border-emerald-700 bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300'
                  : 'border-amber-300 dark:border-amber-700 bg-amber-50 dark:bg-amber-950/50 text-amber-800 dark:text-amber-300'
              }`}
            >
              数据来源：{dataSource === 'backend' ? 'Backend RDS 实时' : 'Mock 契约模式 (A01 150词)'}
            </span>
          </div>
          <p className={`text-xs ${currentTheme.textMuted} mt-1`}>
            契约 v2.1 · 小高/初中/高中/四级/六级（7,071 词）纳入离线核心快照，扩展词仅在线 RDS/OSS 查词；保留原表追溯、2 音对齐审校与批审发布。
          </p>
          {backendStatusNote && (
            <p className={`text-[11px] font-mono mt-1 ${currentTheme.textMuted}`}>{backendStatusNote}</p>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <div className={`flex items-center border ${borderCls} rounded-lg p-0.5 text-xs`}>
            <button
              type="button"
              onClick={() => void handleSwitchDataSource('mock')}
              className={`px-2.5 py-1 rounded-md font-medium whitespace-nowrap cursor-pointer ${
                dataSource === 'mock'
                  ? isDark
                    ? 'bg-slate-700 text-white'
                    : 'bg-slate-900 text-white'
                  : currentTheme.textMuted
              }`}
            >
              Mock (A01 150词)
            </button>
            <button
              type="button"
              disabled={probingBackend}
              onClick={() => void handleSwitchDataSource('backend')}
              className={`px-2.5 py-1 rounded-md font-medium whitespace-nowrap cursor-pointer flex items-center gap-1 ${
                dataSource === 'backend'
                  ? 'bg-emerald-600 text-white'
                  : currentTheme.textMuted
              }`}
            >
              {probingBackend && <Loader2 className="w-3 h-3 animate-spin" />}
              <span>Backend RDS 联调</span>
            </button>
          </div>

          {dataSource === 'mock' && (
            <button
              type="button"
              onClick={() => void handleResetMock()}
              className={`px-2.5 py-1.5 rounded-lg text-xs font-medium border ${borderCls} flex items-center gap-1 whitespace-nowrap cursor-pointer ${
                isDark ? 'hover:bg-white/5 text-slate-300' : 'hover:bg-slate-100 text-slate-700'
              }`}
              title="清空 Mock 入库记录，重新演练 A01 150 词导入、配音、审核与发布"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>重置演练</span>
            </button>
          )}

          <button
            type="button"
            onClick={() => void refreshSummary()}
            className={`px-2.5 py-1.5 rounded-lg text-xs font-medium border ${borderCls} flex items-center gap-1 whitespace-nowrap cursor-pointer ${
              isDark ? 'hover:bg-white/5 text-slate-300' : 'hover:bg-slate-100 text-slate-700'
            }`}
          >
            <RefreshCw className="w-3.5 h-3.5" />
            <span>刷新计数</span>
          </button>
        </div>
      </div>

      {/* Toast Feedback */}
      {toast && (
        <div
          className={`rounded-lg border px-3.5 py-2 text-xs flex items-center justify-between gap-3 ${
            toast.type === 'ok'
              ? 'border-emerald-300 dark:border-emerald-800 bg-emerald-50/80 dark:bg-emerald-950/40 text-emerald-800 dark:text-emerald-200'
              : 'border-rose-300 dark:border-rose-800 bg-rose-50/80 dark:bg-rose-950/40 text-rose-800 dark:text-rose-200'
          }`}
        >
          <div className="flex items-center gap-2">
            {toast.type === 'ok' ? (
              <CheckCircle2 className="w-4 h-4 shrink-0" />
            ) : (
              <XCircle className="w-4 h-4 shrink-0" />
            )}
            <span>{toast.text}</span>
          </div>
          <button type="button" onClick={() => setToast(null)} className="p-0.5 opacity-70 hover:opacity-100 cursor-pointer">
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* 4 Separate Pipeline Counters: 生成 / 入库 / 配音 / 发布 */}
      <div className={`grid grid-cols-2 lg:grid-cols-4 border ${currentTheme.cardBorder} ${currentTheme.cardBg} rounded-xl divide-y lg:divide-y-0 lg:divide-x divide-slate-200/80 dark:divide-slate-800`}>
        <div className="p-3.5">
          <div className={`text-[11px] font-semibold ${currentTheme.textMuted}`}>1. 已生成 (候选包)</div>
          <div className={`text-xl font-bold tabular-nums font-mono mt-1 ${currentTheme.textHeading}`}>
            {summary.generatedCount}
            <span className={`text-xs font-normal ml-1 ${currentTheme.textMuted}`}>
              / {summary.totalTargetCount}
            </span>
          </div>
          <div className={`text-[11px] mt-1 ${currentTheme.textMuted}`}>
            {summary.datasetLabel} · Prompt {summary.promptVersion}
          </div>
        </div>

        <div className="p-3.5">
          <div className={`text-[11px] font-semibold ${currentTheme.textMuted}`}>2. 已入库 (RDS 词表)</div>
          <div className={`text-xl font-bold tabular-nums font-mono mt-1 ${currentTheme.textHeading}`}>
            {summary.importedCount}
            <span className={`text-xs font-normal ml-1.5 ${currentTheme.textMuted}`}>
              (已审核 {summary.approvedCount})
            </span>
          </div>
          <div className={`text-[11px] tabular-nums mt-1 ${currentTheme.textMuted}`}>
            核心快照 {summary.coreSnapshotEligibleCount} · 扩展仅在线 {summary.onlineOnlyCount}
          </div>
        </div>

        <div className="p-3.5">
          <div className={`text-[11px] font-semibold ${currentTheme.textMuted}`}>3. 已配音 (TTS 音频)</div>
          <div className={`text-xl font-bold tabular-nums font-mono mt-1 ${currentTheme.textHeading}`}>
            {summary.audioReadyCount}
            <span className={`text-xs font-normal ml-1 ${currentTheme.textMuted}`}>
              / {summary.importedCount}
            </span>
          </div>
          <div className={`text-[11px] tabular-nums mt-1 ${summary.audioFailedCount > 0 ? 'text-rose-600 dark:text-rose-400 font-semibold' : currentTheme.textMuted}`}>
            待配音 {summary.audioPendingCount} · 失败 {summary.audioFailedCount}
          </div>
        </div>

        <div className="p-3.5">
          <div className={`text-[11px] font-semibold ${currentTheme.textMuted}`}>4. 已发布 (OSS & 快照)</div>
          <div className={`text-xl font-bold tabular-nums font-mono mt-1 text-emerald-700 dark:text-emerald-400`}>
            {summary.publishedCount}
            <span className={`text-xs font-normal ml-1.5 ${currentTheme.textMuted}`}>
              (快照 {summary.latestSnapshotWordCount})
            </span>
          </div>
          <div className={`text-[11px] tabular-nums mt-1 ${currentTheme.textMuted}`}>
            待同步 OSS {summary.unsyncedOssCount} · 别名 {summary.aliasCount}
          </div>
        </div>
      </div>

      {/* Sub-Tabs Navigation */}
      <div className={`flex flex-wrap items-center gap-2 border-b ${borderCls} pb-2.5 text-xs`}>
        {(
          [
            {
              id: 'matrix',
              label: '按字母分卷进度矩阵',
              icon: LayoutGrid,
              meta: `${summary.importedCount} 词`,
            },
            {
              id: 'review',
              label: '云字典预览与词条审校',
              icon: Database,
              meta: `${summary.draftCount} 待审 / ${summary.approvedCount} 通过`,
            },
            {
              id: 'pipeline',
              label: '批量建词与导入预检',
              icon: FileCheck2,
              meta: preflightReport ? `${preflightReport.validCount}/${preflightReport.totalCount}` : '',
            },
            {
              id: 'publish',
              label: '配音进度与发布同步',
              icon: CheckCircle2,
              meta: `待同步 ${summary.unsyncedOssCount}`,
            },
          ] as const
        ).map((tab) => {
          const Icon = tab.icon;
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              className={`px-3.5 py-2 rounded-lg font-semibold flex items-center gap-2 whitespace-nowrap shrink-0 cursor-pointer transition-colors border ${
                active
                  ? currentTheme.accentBtn + ' border-transparent'
                  : `${borderCls} ${isDark ? 'text-slate-300 hover:bg-white/5' : 'text-slate-700 hover:bg-slate-100'}`
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              <span>{tab.label}</span>
              {tab.meta && (
                <span className={`font-mono text-[11px] tabular-nums ${active ? 'opacity-90' : currentTheme.textMuted}`}>
                  · {tab.meta}
                </span>
              )}
            </button>
          );
        })}
      </div>

      {/* Tab Body */}
      {activeTab === 'matrix' ? (
        <LexiconVolumeMatrixView
          theme={theme}
          dataSource={dataSource}
          summary={summary}
          onDataChanged={() => void refreshSummary()}
          onOpenPreview={(scope) => {
            setReviewScope(scope);
            setReviewPreset(scope.preset || 'all');
            setActiveTab('review');
          }}
          onToast={showToast}
        />
      ) : activeTab === 'pipeline' ? (
        <LexiconPipelineTab
          theme={theme}
          dataSource={dataSource}
          preflightReport={preflightReport}
          onPreflightLoaded={setPreflightReport}
          onDataChanged={() => void refreshSummary()}
          onJumpToReview={(preset) => {
            setReviewScope(null);
            setReviewPreset(preset || 'all');
            setActiveTab('review');
          }}
          onToast={showToast}
        />
      ) : activeTab === 'review' ? (
        <LexiconReviewTab
          theme={theme}
          dataSource={dataSource}
          initialPreset={reviewPreset}
          drilldownScope={reviewScope}
          onClearScope={() => setReviewScope(null)}
          onBackToMatrix={() => setActiveTab('matrix')}
          onDataChanged={() => void refreshSummary()}
          onGoToPipeline={() => setActiveTab('pipeline')}
          onToast={showToast}
        />
      ) : (
        <LexiconPublishTab
          theme={theme}
          dataSource={dataSource}
          summary={summary}
          onDataChanged={() => void refreshSummary()}
          onToast={showToast}
        />
      )}
    </div>
  );
};
