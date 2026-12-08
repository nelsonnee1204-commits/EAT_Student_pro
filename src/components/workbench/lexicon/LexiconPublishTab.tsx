/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useCallback, useEffect, useState } from 'react';
import { ThemeStyle } from '../../../types/article';
import {
  AZURE_TTS_VOICE_OPTIONS,
  AzureTtsStatus,
  IrregularFormEntry,
  LEXICON_BACKEND_ENDPOINT_MATRIX,
  LexiconDashboardSummary,
  LexiconDataSourceMode,
} from '../../../types/lexicon';
import { teacherLexiconService } from '../../../services/teacherLexiconService';
import { themeMap } from '../../../utils/themeConfig';
import {
  CloudUpload,
  Database,
  Loader2,
  Mic,
  Plus,
  RefreshCw,
  RotateCcw,
  Search,
  Trash2,
  Volume2,
} from 'lucide-react';

interface LexiconPublishTabProps {
  theme: ThemeStyle;
  dataSource: LexiconDataSourceMode;
  summary: LexiconDashboardSummary;
  onDataChanged: () => void;
  onToast: (type: 'ok' | 'err', text: string) => void;
}

export const LexiconPublishTab: React.FC<LexiconPublishTabProps> = ({
  theme,
  dataSource,
  summary,
  onDataChanged,
  onToast,
}) => {
  const currentTheme = themeMap[theme];
  const isDark = currentTheme.isDarkTheme;
  const borderCls = isDark ? 'border-slate-800' : 'border-slate-200';
  const subtleBg = isDark ? 'bg-slate-900/60' : 'bg-slate-50/80';

  const [synthesizingBatch, setSynthesizingBatch] = useState(false);
  const [synthProgress, setSynthProgress] = useState<{
    completed: number;
    total: number;
    ready: number;
    failed: number;
    currentLemma?: string;
    lastError?: string;
  } | null>(null);
  const [azureStatus, setAzureStatus] = useState<AzureTtsStatus | null>(null);
  const [azureVoice, setAzureVoice] = useState(() => teacherLexiconService.getAzureTtsPrefs().voiceName);
  const [azureProxyUrl, setAzureProxyUrl] = useState(() => teacherLexiconService.getAzureTtsPrefs().proxyUrl);
  const [testingAzure, setTestingAzure] = useState(false);
  const [simulateAudioFail, setSimulateAudioFail] = useState(false);
  const [syncingOss, setSyncingOss] = useState(false);
  const [rebuildingSnapshot, setRebuildingSnapshot] = useState(false);

  const [formsSearch, setFormsSearch] = useState('');
  const [forms, setForms] = useState<IrregularFormEntry[]>([]);
  const [loadingForms, setLoadingForms] = useState(false);
  const [newSurface, setNewSurface] = useState('');
  const [newLemma, setNewLemma] = useState('');
  const [newFormType, setNewFormType] = useState<IrregularFormEntry['formType']>('alias');
  const [addingForm, setAddingForm] = useState(false);

  const fetchForms = useCallback(async () => {
    setLoadingForms(true);
    try {
      const list = await teacherLexiconService.listIrregularForms(formsSearch);
      setForms(list);
    } catch {
      setForms([]);
    } finally {
      setLoadingForms(false);
    }
  }, [formsSearch, dataSource, summary.importedCount]);

  useEffect(() => {
    void fetchForms();
  }, [fetchForms]);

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

  const handleTestLocalAzureTts = async () => {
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
        `本地 Azure TTS 试听成功（${tts.voiceName} · ${tts.byteLength} 字节${tts.viaProxy ? ' · 已走代理' : ' · 直连'}）`
      );
    } catch (err) {
      onToast('err', err instanceof Error ? err.message : String(err));
    } finally {
      setTestingAzure(false);
    }
  };

  const handleBatchSynthesize = async (
    retryFailedOnly = false,
    mode: 'local_azure_proxy' | 'backend_tts' = 'local_azure_proxy'
  ) => {
    setSynthesizingBatch(true);
    setSynthProgress(null);
    try {
      let simulateFailIds: string[] = [];
      if (simulateAudioFail && !retryFailedOnly && dataSource === 'mock') {
        const list = await teacherLexiconService.listLexicon({ page: 1, pageSize: 20 });
        simulateFailIds = list.items.slice(0, 2).map((i) => i.vocabId);
      }

      const res = await teacherLexiconService.batchSynthesizeAudio({
        onlyMissingOrFailed: true,
        simulateFailVocabIds: simulateFailIds,
        mode,
        voiceName: azureVoice,
        proxyUrl: azureProxyUrl.trim(),
        onProgress: (p) => setSynthProgress(p),
      });
      onDataChanged();
      if (res.failed > 0) {
        const firstErr = res.errors?.[0] ? `（首条错误 ${res.errors[0].vocabId}: ${res.errors[0].message}）` : '';
        onToast('err', `批量配音完成：成功 ${res.ready} 词，失败 ${res.failed} 词${firstErr}`);
      } else if (res.processed === 0) {
        onToast('ok', '当前没有待补全或失败的缺失音频词条');
      } else {
        onToast('ok', `批量配音完成：${res.ready} / ${res.processed} 词音频已就绪并上传至 RDS`);
      }
    } catch (err) {
      onToast('err', err instanceof Error ? err.message : String(err));
    } finally {
      setSynthesizingBatch(false);
    }
  };

  const handleSyncOss = async (mode: 'incremental' | 'full') => {
    setSyncingOss(true);
    try {
      const res = await teacherLexiconService.syncOss(mode);
      onDataChanged();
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
      onToast('ok', res.message);
    } catch (err) {
      onToast('err', err instanceof Error ? err.message : String(err));
    } finally {
      setRebuildingSnapshot(false);
    }
  };

  const handleAddForm = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newSurface.trim() || !newLemma.trim()) return;
    setAddingForm(true);
    try {
      await teacherLexiconService.addIrregularForm({
        surfaceForm: newSurface.trim(),
        lemma: newLemma.trim(),
        formType: newFormType,
      });
      setNewSurface('');
      setNewLemma('');
      onDataChanged();
      await fetchForms();
      onToast('ok', `已写入词形映射 ${newSurface.trim()} → ${newLemma.trim()}`);
    } catch (err) {
      onToast('err', err instanceof Error ? err.message : String(err));
    } finally {
      setAddingForm(false);
    }
  };

  const handleDeleteForm = async (surfaceForm: string) => {
    try {
      await teacherLexiconService.deleteIrregularForm(surfaceForm);
      onDataChanged();
      await fetchForms();
      onToast('ok', `已删除映射 ${surfaceForm}`);
    } catch (err) {
      onToast('err', err instanceof Error ? err.message : String(err));
    }
  };

  return (
    <div className="space-y-4">
      {/* Row 1: TTS Audio Batch Progress & OSS Snapshot Publish */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {/* Card A: TTS Progress & Retry */}
        <section className={`${currentTheme.cardBg} border ${currentTheme.cardBorder} rounded-xl p-4 space-y-3`}>
          <div className="flex items-start justify-between gap-2">
            <div>
              <h3 className={`text-sm font-bold ${currentTheme.textHeading}`}>
                1. TTS 配音进度与缺失重试
              </h3>
              <p className={`text-xs ${currentTheme.textMuted} mt-0.5`}>
                单声道 24 kHz 48 kbps MP3 写入 <span className="font-mono">vocab_audio</span>，多音词同步生成{' '}
                <span className="font-mono">-2.mp3</span>。
              </p>
            </div>
            <span className={`font-mono text-xs tabular-nums font-bold ${currentTheme.textHeading}`}>
              {summary.audioReadyCount} / {summary.importedCount}
            </span>
          </div>

          <div className={`border ${borderCls} ${subtleBg} rounded-lg p-3 space-y-2 text-xs tabular-nums`}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-emerald-700 dark:text-emerald-400 font-medium">
                已就绪 (ready)：<strong>{summary.audioReadyCount}</strong>
              </span>
              <span className={currentTheme.textMuted}>
                待合成 (pending)：<strong>{summary.audioPendingCount}</strong>
              </span>
              <span className={summary.audioFailedCount > 0 ? 'text-rose-600 dark:text-rose-400 font-semibold' : currentTheme.textMuted}>
                失败 (failed)：<strong>{summary.audioFailedCount}</strong>
              </span>
            </div>
            <div className="w-full h-1.5 bg-slate-200 dark:bg-slate-800 rounded-sm overflow-hidden flex">
              <div
                className="bg-emerald-500 transition-all"
                style={{
                  width: `${(summary.audioReadyCount / Math.max(1, summary.importedCount)) * 100}%`,
                }}
              />
              <div
                className="bg-rose-500 transition-all"
                style={{
                  width: `${(summary.audioFailedCount / Math.max(1, summary.importedCount)) * 100}%`,
                }}
              />
            </div>
          </div>

          {/* Local Proxy Azure TTS Config & Direct audioBase64 Upload */}
          <div className={`border ${borderCls} rounded-lg p-2.5 space-y-2 text-xs`}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className={`font-semibold ${currentTheme.textHeading}`}>
                本地代理 Azure TTS → audioBase64 上传 RDS
              </span>
              <span
                className={`font-mono text-[11px] font-semibold ${
                  azureStatus?.configured
                    ? 'text-emerald-700 dark:text-emerald-400'
                    : 'text-amber-700 dark:text-amber-300'
                }`}
              >
                {azureStatus?.available
                  ? azureStatus.configured
                    ? `AZURE_SPEECH_KEY 已配置 (${azureStatus.region})`
                    : '请在项目根目录 .env 配置 AZURE_SPEECH_KEY'
                  : '未连接到本地 Node 服务端'}
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <label className="space-y-1">
                <span className={`block text-[11px] ${currentTheme.textMuted}`}>发音人 (24kHz · 48kbps 单声道 MP3)</span>
                <select
                  value={azureVoice}
                  onChange={(e) => setAzureVoice(e.target.value)}
                  className={`w-full px-2 py-1 rounded-md border ${borderCls} ${currentTheme.cardBg} ${currentTheme.textHeading} font-mono text-[11px]`}
                >
                  {AZURE_TTS_VOICE_OPTIONS.map((v) => (
                    <option key={v.value} value={v.value}>
                      {v.label}
                    </option>
                  ))}
                </select>
              </label>

              <label className="space-y-1">
                <span className={`block text-[11px] ${currentTheme.textMuted}`}>本地代理地址 (留空则直连)</span>
                <input
                  value={azureProxyUrl}
                  onChange={(e) => setAzureProxyUrl(e.target.value)}
                  placeholder="http://127.0.0.1:7890"
                  className={`w-full px-2 py-1 rounded-md border ${borderCls} bg-transparent font-mono text-[11px]`}
                />
              </label>
            </div>

            {synthProgress && (
              <div className={`text-[11px] font-mono ${currentTheme.textMuted}`}>
                正在处理 {synthProgress.completed}/{synthProgress.total} ({synthProgress.currentLemma || ''}) · 成功{' '}
                {synthProgress.ready} · 失败 {synthProgress.failed}
                {synthProgress.lastError ? ` · 最近错误: ${synthProgress.lastError}` : ''}
              </div>
            )}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
            {dataSource === 'mock' ? (
              <label className="flex items-center gap-1.5 text-xs cursor-pointer">
                <input
                  type="checkbox"
                  checked={simulateAudioFail}
                  onChange={(e) => setSimulateAudioFail(e.target.checked)}
                />
                <span className="text-amber-700 dark:text-amber-300">模拟 2 条失败以便验证重试</span>
              </label>
            ) : (
              <button
                type="button"
                disabled={testingAzure || !azureStatus?.configured}
                onClick={() => void handleTestLocalAzureTts()}
                className={`px-2.5 py-1.5 rounded-lg text-xs font-medium border ${borderCls} flex items-center gap-1 cursor-pointer disabled:opacity-40 ${
                  isDark ? 'hover:bg-white/5 text-slate-200' : 'hover:bg-slate-100 text-slate-700'
                }`}
              >
                {testingAzure ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Volume2 className="w-3.5 h-3.5" />}
                <span>试听测试 (Azure 代理)</span>
              </button>
            )}

            <div className="flex flex-wrap items-center gap-2">
              {summary.audioFailedCount > 0 && (
                <button
                  type="button"
                  disabled={synthesizingBatch}
                  onClick={() => void handleBatchSynthesize(true, 'local_azure_proxy')}
                  className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-rose-600 hover:bg-rose-700 text-white flex items-center gap-1.5 cursor-pointer"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>重试失败配音 ({summary.audioFailedCount})</span>
                </button>
              )}

              {dataSource === 'backend' ? (
                <>
                  <button
                    type="button"
                    disabled={synthesizingBatch || summary.importedCount === 0 || !azureStatus?.configured}
                    onClick={() => void handleBatchSynthesize(false, 'local_azure_proxy')}
                    className={`px-3 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 cursor-pointer disabled:opacity-40 ${currentTheme.accentBtn}`}
                  >
                    {synthesizingBatch ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Mic className="w-3.5 h-3.5" />}
                    <span>本地代理 Azure 批量配音并上传 RDS</span>
                  </button>
                  <button
                    type="button"
                    disabled={synthesizingBatch || summary.importedCount === 0}
                    onClick={() => void handleBatchSynthesize(false, 'backend_tts')}
                    className={`px-2.5 py-1.5 rounded-lg text-xs font-medium border ${borderCls} flex items-center gap-1 cursor-pointer disabled:opacity-40 ${
                      isDark ? 'hover:bg-white/5 text-slate-300' : 'hover:bg-slate-100 text-slate-700'
                    }`}
                  >
                    <span>Backend 服务端补音</span>
                  </button>
                </>
              ) : (
                <button
                  type="button"
                  disabled={synthesizingBatch || summary.importedCount === 0}
                  onClick={() => void handleBatchSynthesize(false, 'local_azure_proxy')}
                  className={`px-3 py-1.5 rounded-lg text-xs font-semibold border ${borderCls} flex items-center gap-1.5 cursor-pointer disabled:opacity-40 ${
                    isDark ? 'hover:bg-white/5 text-slate-200' : 'hover:bg-slate-100 text-slate-700'
                  }`}
                >
                  {synthesizingBatch ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Mic className="w-3.5 h-3.5" />}
                  <span>补全全部缺失/失败音频</span>
                </button>
              )}
            </div>
          </div>
        </section>

        {/* Card B: OSS Sync & Offline Core Snapshot */}
        <section className={`${currentTheme.cardBg} border ${currentTheme.cardBorder} rounded-xl p-4 space-y-3`}>
          <div className="flex items-start justify-between gap-2">
            <div>
              <h3 className={`text-sm font-bold ${currentTheme.textHeading}`}>
                2. OSS 增量发布与离线核心快照构建
              </h3>
              <p className={`text-xs ${currentTheme.textMuted} mt-0.5`}>
                离线快照 <span className="font-mono">dict_core.json.gz</span> 仅导出{' '}
                <span className="font-mono">is_core_dict = true</span>（小高/初中/高中/四级/六级），扩展词保持仅在线查词。
              </p>
            </div>
            <span className="font-mono text-xs font-bold text-indigo-600 dark:text-indigo-300 tabular-nums">
              {summary.latestSnapshotVersion}
            </span>
          </div>

          <div className={`border ${borderCls} ${subtleBg} rounded-lg p-3 grid grid-cols-3 gap-2 text-xs tabular-nums`}>
            <div>
              <div className={`text-[11px] ${currentTheme.textMuted}`}>待同步 OSS (已审核)</div>
              <div className={`text-sm font-bold mt-0.5 ${currentTheme.textHeading}`}>
                {summary.unsyncedOssCount} 词
              </div>
            </div>
            <div>
              <div className={`text-[11px] ${currentTheme.textMuted}`}>已发布线上词数</div>
              <div className="text-sm font-bold mt-0.5 text-emerald-700 dark:text-emerald-400">
                {summary.publishedCount} 词
              </div>
            </div>
            <div>
              <div className={`text-[11px] ${currentTheme.textMuted}`}>离线核心快照词数</div>
              <div className={`text-sm font-bold mt-0.5 ${currentTheme.textHeading}`}>
                {summary.latestSnapshotWordCount} 词
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
            <span className={`text-[11px] font-mono ${currentTheme.textMuted}`}>
              {summary.lastPublishedAt
                ? `最近发布：${new Date(summary.lastPublishedAt).toLocaleString()}`
                : '尚未执行 OSS 同步或快照重建'}
            </span>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={syncingOss || summary.approvedCount === 0}
                onClick={() => void handleSyncOss('incremental')}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 cursor-pointer disabled:opacity-40 ${currentTheme.accentBtn}`}
              >
                {syncingOss ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <CloudUpload className="w-3.5 h-3.5" />}
                <span>增量同步 OSS (sync-oss)</span>
              </button>
              <button
                type="button"
                disabled={rebuildingSnapshot || summary.publishedCount === 0}
                onClick={() => void handleRebuildSnapshot()}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold border ${borderCls} flex items-center gap-1.5 cursor-pointer disabled:opacity-40 ${
                  isDark ? 'hover:bg-white/5 text-slate-200' : 'hover:bg-slate-100 text-slate-700'
                }`}
              >
                {rebuildingSnapshot ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Database className="w-3.5 h-3.5" />}
                <span>重建核心快照</span>
              </button>
            </div>
          </div>
        </section>
      </div>

      {/* Section 3: vocab_irregular_forms Alias Table */}
      <section className={`${currentTheme.cardBg} border ${currentTheme.cardBorder} rounded-xl p-4 space-y-3`}>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className={`text-sm font-bold ${currentTheme.textHeading}`}>
              3. 不规则屈折与别名映射表 (vocab_irregular_forms)
            </h3>
            <p className={`text-xs ${currentTheme.textMuted} mt-0.5`}>
              <span className="font-mono">aliases[]</span> 入库时自动写入此表（如 <span className="font-mono">a.m → a.m.</span>、
              <span className="font-mono">according → according to</span>、<span className="font-mono">artificial intelligence → ai</span>）。
            </p>
          </div>

          <div className="flex items-center gap-2">
            <label className={`flex items-center gap-1.5 border ${borderCls} rounded-lg px-2.5 py-1 text-xs`}>
              <Search className="w-3.5 h-3.5 text-slate-400" />
              <input
                value={formsSearch}
                onChange={(e) => setFormsSearch(e.target.value)}
                placeholder="检索表层词或原形"
                className={`bg-transparent outline-none w-40 ${currentTheme.textHeading}`}
              />
            </label>
            <button
              type="button"
              onClick={() => void fetchForms()}
              className={`p-1.5 rounded-lg border ${borderCls} cursor-pointer`}
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loadingForms ? 'animate-spin' : ''}`} />
            </button>
          </div>
        </div>

        <form onSubmit={handleAddForm} className="flex flex-wrap items-center gap-2 text-xs">
          <input
            value={newSurface}
            onChange={(e) => setNewSurface(e.target.value)}
            placeholder="表层词 surfaceForm（如 sank / a.m）"
            className={`px-2.5 py-1.5 rounded-lg border ${borderCls} bg-transparent font-mono w-56`}
          />
          <span className={currentTheme.textMuted}>→</span>
          <input
            value={newLemma}
            onChange={(e) => setNewLemma(e.target.value)}
            placeholder="规范原形 lemma（如 sink / a.m.）"
            className={`px-2.5 py-1.5 rounded-lg border ${borderCls} bg-transparent font-mono w-52`}
          />
          <select
            value={newFormType}
            onChange={(e) => setNewFormType(e.target.value as IrregularFormEntry['formType'])}
            className={`px-2.5 py-1.5 rounded-lg border ${borderCls} ${currentTheme.cardBg} ${currentTheme.textHeading}`}
          >
            <option value="alias">alias（别名）</option>
            <option value="irregular_verb">irregular_verb（不规则动词）</option>
            <option value="plural">plural（复数变形）</option>
            <option value="comparative">comparative（比较级）</option>
            <option value="other">other</option>
          </select>
          <button
            type="submit"
            disabled={addingForm || !newSurface.trim() || !newLemma.trim()}
            className={`px-3 py-1.5 rounded-lg font-semibold flex items-center gap-1 cursor-pointer disabled:opacity-40 ${currentTheme.accentBtn}`}
          >
            <Plus className="w-3.5 h-3.5" />
            <span>新增映射</span>
          </button>
        </form>

        <div className={`border ${borderCls} rounded-lg overflow-hidden`}>
          <div className="max-h-48 overflow-y-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead
                className={`border-b ${borderCls} ${
                  isDark ? 'bg-slate-900 text-slate-400' : 'bg-slate-50 text-slate-500'
                }`}
              >
                <tr>
                  <th className="py-2 px-3 font-semibold">surfaceForm (表层检索词)</th>
                  <th className="py-2 px-3 font-semibold">lemma (指向词条)</th>
                  <th className="py-2 px-3 font-semibold">formType</th>
                  <th className="py-2 px-3 font-semibold">来源</th>
                  <th className="py-2 px-3 font-semibold text-right">操作</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200/70 dark:divide-slate-800">
                {forms.length === 0 ? (
                  <tr>
                    <td colSpan={5} className={`py-4 px-3 text-center ${currentTheme.textMuted}`}>
                      暂无匹配映射记录（导入 A01 后会自动写入 a.m → a.m.、according → according to）
                    </td>
                  </tr>
                ) : (
                  forms.map((f) => (
                    <tr key={f.surfaceForm} className="hover:bg-black/[0.02] dark:hover:bg-white/[0.02]">
                      <td className={`py-1.5 px-3 font-mono font-semibold ${currentTheme.textHeading}`}>
                        {f.surfaceForm}
                      </td>
                      <td className="py-1.5 px-3 font-mono">{f.lemma}</td>
                      <td className="py-1.5 px-3 font-mono text-[11px]">{f.formType}</td>
                      <td className={`py-1.5 px-3 text-[11px] ${currentTheme.textMuted}`}>{f.source}</td>
                      <td className="py-1.5 px-3 text-right">
                        <button
                          type="button"
                          onClick={() => void handleDeleteForm(f.surfaceForm)}
                          className="text-rose-600 dark:text-rose-400 hover:underline inline-flex items-center gap-1 cursor-pointer"
                        >
                          <Trash2 className="w-3 h-3" />
                          <span>删除</span>
                        </button>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      </section>

      {/* Section 4: Honest Backend Endpoint Readiness Matrix */}
      <section className={`${currentTheme.cardBg} border ${currentTheme.cardBorder} rounded-xl p-4 space-y-2.5`}>
        <div>
          <h3 className={`text-sm font-bold ${currentTheme.textHeading}`}>
            4. Backend 云字典接口实测状态清单（https://ihotelcloud.cn/eat）
          </h3>
          <p className={`text-xs ${currentTheme.textMuted} mt-0.5`}>
            V1.1 与 v2.1 批量接口（batch-upsert / batch-jobs / batch-approve）已上线；仅 GET irregular-forms 与少量筛选/冲突更新待修正。
          </p>
        </div>

        <div className={`border ${borderCls} rounded-lg overflow-x-auto`}>
          <table className="w-full text-left border-collapse text-xs">
            <thead
              className={`border-b ${borderCls} ${
                isDark ? 'bg-slate-900 text-slate-400' : 'bg-slate-50 text-slate-500'
              }`}
            >
              <tr>
                <th className="py-2 px-3 font-semibold">接口</th>
                <th className="py-2 px-3 font-semibold">用途</th>
                <th className="py-2 px-3 font-semibold whitespace-nowrap">线上实测状态</th>
                <th className="py-2 px-3 font-semibold">v2.1 联调与补全说明</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200/70 dark:divide-slate-800">
              {LEXICON_BACKEND_ENDPOINT_MATRIX.map((ep) => (
                <tr key={`${ep.method}-${ep.path}`}>
                  <td className="py-2 px-3 font-mono text-[11px] font-semibold">
                    {ep.method} {ep.path}
                  </td>
                  <td className={`py-2 px-3 ${currentTheme.textBody}`}>{ep.purpose}</td>
                  <td className="py-2 px-3 whitespace-nowrap">
                    {ep.status === 'backend_v1_1_live' ? (
                      <span className="text-emerald-700 dark:text-emerald-400 font-semibold">
                        已上线
                      </span>
                    ) : ep.status === 'backend_route_gap' ? (
                      <span className="text-amber-700 dark:text-amber-300 font-semibold">
                        缺 GET / 路由顺序冲突
                      </span>
                    ) : (
                      <span className="text-rose-600 dark:text-rose-400 font-semibold">404 待实现</span>
                    )}
                  </td>
                  <td className={`py-2 px-3 ${currentTheme.textMuted}`}>{ep.notes}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
};
