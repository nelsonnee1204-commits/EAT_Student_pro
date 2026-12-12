/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useCallback, useEffect, useState } from 'react';
import { ThemeStyle } from '../../../types/article';
import {
  AzureTtsStatus,
  CEFR_LEVEL_OPTIONS,
  CefrLevel,
  KNOWN_EAT_LEVELS,
  LexiconDataSourceMode,
  LexiconReviewStatus,
  LexiconWorkbenchItem,
} from '../../../types/lexicon';
import { teacherLexiconService } from '../../../services/teacherLexiconService';
import { themeMap } from '../../../utils/themeConfig';
import {
  ArrowRight,
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Edit3,
  Loader2,
  Mic,
  RefreshCw,
  Search,
  Volume2,
  X,
} from 'lucide-react';
import type { LexiconReviewDrilldownScope } from './LexiconVolumeMatrixView';

interface LexiconReviewTabProps {
  theme: ThemeStyle;
  dataSource: LexiconDataSourceMode;
  initialPreset?: PresetKey;
  drilldownScope?: LexiconReviewDrilldownScope | null;
  onClearScope?: () => void;
  onBackToMatrix?: () => void;
  onDataChanged: () => void;
  onGoToPipeline: () => void;
  onToast: (type: 'ok' | 'err', text: string) => void;
}

type PresetKey = 'all' | 'cet6' | 'aliases' | 'polyphone' | 'draft' | 'approved' | 'missing_audio' | 'unsynced_oss';

interface EditorFormState {
  pos: string;
  phonetic: string;
  chinese: string;
  englishDef: string;
  collocation: string;
  exampleSentence: string;
  cefrLevel: CefrLevel | '';
  isPolyphone: boolean;
  isCoreDict: boolean;
  aliasesText: string;
  audioFile: string;
  reviewStatus: LexiconReviewStatus;
  // Structured 2-group helper fields when isPolyphone is true
  pos1: string;
  pos2: string;
  phonetic1: string;
  phonetic2: string;
  chinese1: string;
  chinese2: string;
  englishDef1: string;
  englishDef2: string;
  collocation1: string;
  collocation2: string;
}

function splitTwo(val: string): [string, string] {
  const parts = val.split('|').map((s) => s.trim());
  return [parts[0] || '', parts[1] || ''];
}

function buildEditorForm(item: LexiconWorkbenchItem): EditorFormState {
  const [pos1, pos2] = splitTwo(item.pos);
  const [phonetic1, phonetic2] = splitTwo(item.phonetic);
  const [chinese1, chinese2] = splitTwo(item.chinese);
  const [englishDef1, englishDef2] = splitTwo(item.englishDef);
  const [collocation1, collocation2] = splitTwo(item.collocation);

  return {
    pos: item.pos,
    phonetic: item.phonetic,
    chinese: item.chinese,
    englishDef: item.englishDef,
    collocation: item.collocation,
    exampleSentence: item.exampleSentence,
    cefrLevel: item.cefrLevel || '',
    isPolyphone: item.isPolyphone,
    isCoreDict: item.isCoreDict,
    aliasesText: item.aliases.join(', '),
    audioFile: item.audioFile,
    reviewStatus: item.reviewStatus,
    pos1,
    pos2,
    phonetic1,
    phonetic2,
    chinese1,
    chinese2,
    englishDef1,
    englishDef2,
    collocation1,
    collocation2,
  };
}

export const LexiconReviewTab: React.FC<LexiconReviewTabProps> = ({
  theme,
  dataSource,
  initialPreset = 'all',
  drilldownScope = null,
  onClearScope,
  onBackToMatrix,
  onDataChanged,
  onGoToPipeline,
  onToast,
}) => {
  const currentTheme = themeMap[theme];
  const isDark = currentTheme.isDarkTheme;
  const borderCls = isDark ? 'border-slate-800' : 'border-slate-200';
  const subtleBg = isDark ? 'bg-slate-900/60' : 'bg-slate-50/80';

  const [preset, setPreset] = useState<PresetKey>(initialPreset);
  const [search, setSearch] = useState('');
  const [levelFilter, setLevelFilter] = useState('');
  const [page, setPage] = useState(1);
  const pageSize = 25;

  const [items, setItems] = useState<LexiconWorkbenchItem[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(false);

  const [selectedVocabIds, setSelectedVocabIds] = useState<string[]>([]);
  const [batchProcessing, setBatchProcessing] = useState(false);

  const [editingItem, setEditingItem] = useState<LexiconWorkbenchItem | null>(null);
  const [form, setForm] = useState<EditorFormState | null>(null);
  const [savingEdit, setSavingEdit] = useState(false);
  const [playingKey, setPlayingKey] = useState<string | null>(null);
  const [regeneratingPron, setRegeneratingPron] = useState<1 | 2 | null>(null);
  const [azureStatus, setAzureStatus] = useState<AzureTtsStatus | null>(null);

  useEffect(() => {
    void teacherLexiconService.getAzureTtsStatus().then(setAzureStatus);
  }, []);

  useEffect(() => {
    setPreset(drilldownScope?.preset || initialPreset);
    setPage(1);
    setSelectedVocabIds([]);
  }, [initialPreset, drilldownScope]);

  const fetchItems = useCallback(async () => {
    setLoading(true);
    try {
      const res = await teacherLexiconService.listLexicon({
        search,
        level: levelFilter,
        preset,
        vocabIds: drilldownScope?.vocabIds,
        sourceFilter: drilldownScope?.sourceFilter,
        page,
        pageSize,
      });
      setItems(res.items);
      setTotal(res.total);
    } catch (err) {
      onToast('err', err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  }, [search, levelFilter, preset, page, dataSource, drilldownScope]);

  useEffect(() => {
    void fetchItems();
  }, [fetchItems]);

  const openEditor = async (item: LexiconWorkbenchItem) => {
    try {
      const detail = await teacherLexiconService.getLexiconDetail(item.vocabId);
      setEditingItem(detail);
      setForm(buildEditorForm(detail));
    } catch {
      setEditingItem(item);
      setForm(buildEditorForm(item));
    }
  };

  const handlePlayAudio = async (item: LexiconWorkbenchItem, pron: 1 | 2) => {
    const key = `${item.vocabId}:${pron}`;
    setPlayingKey(key);
    try {
      const res = await teacherLexiconService.playDraftAudio(item.vocabId, pron, item.lemma);
      onToast('ok', res.detail);
    } catch (err) {
      onToast('err', err instanceof Error ? err.message : String(err));
    } finally {
      setPlayingKey(null);
    }
  };

  const handleSaveEditor = async (targetReviewStatus: LexiconReviewStatus) => {
    if (!editingItem || !form) return;
    setSavingEdit(true);
    try {
      const pos = form.isPolyphone ? `${form.pos1.trim()}|${form.pos2.trim()}` : form.pos.trim();
      const phonetic = form.isPolyphone
        ? `${form.phonetic1.trim()}|${form.phonetic2.trim()}`
        : form.phonetic.trim();
      const chinese = form.isPolyphone
        ? `${form.chinese1.trim()}|${form.chinese2.trim()}`
        : form.chinese.trim();
      const englishDef = form.isPolyphone
        ? `${form.englishDef1.trim()}|${form.englishDef2.trim()}`
        : form.englishDef.trim();
      const collocation = form.isPolyphone
        ? `${form.collocation1.trim()}|${form.collocation2.trim()}`
        : form.collocation.trim();
      const audioFile = form.isPolyphone
        ? `${editingItem.vocabId}.mp3|${editingItem.vocabId}-2.mp3`
        : `${editingItem.vocabId}.mp3`;

      const aliases = form.aliasesText
        .split(/[,，]/)
        .map((s) => s.trim())
        .filter(Boolean);

      const updated = await teacherLexiconService.updateLexiconItem(editingItem.vocabId, {
        expectedRowVersion: editingItem.rowVersion,
        pos,
        phonetic,
        chinese,
        englishDef,
        collocation,
        exampleSentence: form.exampleSentence.trim(),
        cefrLevel: form.cefrLevel ? (form.cefrLevel as CefrLevel) : null,
        isPolyphone: form.isPolyphone,
        isCoreDict: form.isCoreDict,
        aliases,
        reviewStatus: targetReviewStatus,
        audioFile,
      });

      setEditingItem(updated);
      setForm(buildEditorForm(updated));
      onDataChanged();
      await fetchItems();
      onToast(
        'ok',
        `${updated.lemma} 已${targetReviewStatus === 'approved' ? '审核通过' : '保存草稿'}（rowVersion=${updated.rowVersion}）`
      );
    } catch (err) {
      onToast('err', err instanceof Error ? err.message : String(err));
    } finally {
      setSavingEdit(false);
    }
  };

  const handleRegenerateAudio = async (pron: 1 | 2) => {
    if (!editingItem) return;
    setRegeneratingPron(pron);
    try {
      const updated = await teacherLexiconService.regenerateItemAudio(editingItem.vocabId, {
        expectedRowVersion: editingItem.rowVersion,
        pron,
        syncImmediately: false,
      });
      setEditingItem(updated);
      setForm(buildEditorForm(updated));
      onDataChanged();
      await fetchItems();
      onToast('ok', `已重新合成 ${editingItem.lemma} 第 ${pron} 音草稿音频（audioVersion=${updated.audioVersion}）`);
    } catch (err) {
      onToast('err', err instanceof Error ? err.message : String(err));
    } finally {
      setRegeneratingPron(null);
    }
  };

  const handleAzureProxyUpload = async (pron: 1 | 2) => {
    if (!editingItem || !form) return;
    setRegeneratingPron(pron);
    try {
      const currentPhonetic = form.isPolyphone
        ? `${form.phonetic1.trim()}|${form.phonetic2.trim()}`
        : form.phonetic.trim();
      const updated = await teacherLexiconService.synthesizeAndUploadToBackend(editingItem.vocabId, {
        pron,
        syncImmediately: false,
        overridePhonetic: currentPhonetic,
        overrideLemma: editingItem.lemma,
      });
      setEditingItem(updated);
      setForm(buildEditorForm(updated));
      onDataChanged();
      await fetchItems();
      onToast(
        'ok',
        `已通过本地代理 Azure TTS 合成并上传 ${editingItem.lemma} 第 ${pron} 音 MP3（audioVersion=${updated.audioVersion}）`
      );
    } catch (err) {
      onToast('err', err instanceof Error ? err.message : String(err));
    } finally {
      setRegeneratingPron(null);
    }
  };

  const handleUploadAudioFile = async (e: React.ChangeEvent<HTMLInputElement>, pron: 1 | 2) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !editingItem) return;
    setRegeneratingPron(pron);
    try {
      const buf = await file.arrayBuffer();
      const bytes = new Uint8Array(buf);
      let binary = '';
      for (let i = 0; i < bytes.length; i += 8192) {
        binary += String.fromCharCode(...bytes.subarray(i, i + 8192));
      }
      const base64 = btoa(binary);
      const updated = await teacherLexiconService.regenerateItemAudio(editingItem.vocabId, {
        expectedRowVersion: editingItem.rowVersion,
        pron,
        audioBase64: base64,
      });
      setEditingItem(updated);
      setForm(buildEditorForm(updated));
      onDataChanged();
      await fetchItems();
      onToast('ok', `已上传 ${file.name} 至 ${editingItem.lemma} 第 ${pron} 音草稿`);
    } catch (err) {
      onToast('err', err instanceof Error ? err.message : String(err));
    } finally {
      setRegeneratingPron(null);
    }
  };

  const handleBatchApprove = async () => {
    const targets = items.filter((i) => selectedVocabIds.includes(i.vocabId));
    if (targets.length === 0) return;
    setBatchProcessing(true);
    try {
      const res = await teacherLexiconService.batchApproveItems(
        targets.map((t) => ({ vocabId: t.vocabId, expectedRowVersion: t.rowVersion }))
      );
      setSelectedVocabIds([]);
      onDataChanged();
      await fetchItems();
      if (res.conflicts.length > 0) {
        onToast(
          'err',
          `批量审核成功 ${res.approved.length} 条，存在 ${res.conflicts.length} 条冲突/拦截（首项：${res.conflicts[0].reason}）`
        );
      } else {
        onToast('ok', `已批量审核通过 ${res.approved.length} 条词条（reviewStatus = approved）`);
      }
    } catch (err) {
      onToast('err', err instanceof Error ? err.message : String(err));
    } finally {
      setBatchProcessing(false);
    }
  };

  const handleBatchSynthesizeSelected = async () => {
    if (selectedVocabIds.length === 0) return;
    setBatchProcessing(true);
    try {
      const res = await teacherLexiconService.batchSynthesizeAudio({
        vocabIds: selectedVocabIds,
      });
      onDataChanged();
      await fetchItems();
      onToast('ok', `已完成勾选词条配音：就绪 ${res.ready} / ${res.processed}`);
    } catch (err) {
      onToast('err', err instanceof Error ? err.message : String(err));
    } finally {
      setBatchProcessing(false);
    }
  };

  const allOnPageSelected = items.length > 0 && items.every((i) => selectedVocabIds.includes(i.vocabId));
  const totalPages = Math.max(1, Math.ceil(total / pageSize));

  return (
    <div className="space-y-4">
      {drilldownScope && (
        <div
          className={`flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5 rounded-xl border border-indigo-200 dark:border-indigo-900/70 bg-indigo-50/70 dark:bg-indigo-950/30 text-xs`}
        >
          <div className="flex flex-wrap items-center gap-2">
            {onBackToMatrix && (
              <button
                type="button"
                onClick={onBackToMatrix}
                className="px-2.5 py-1 rounded-md font-semibold border border-indigo-300 dark:border-indigo-700 text-indigo-700 dark:text-indigo-200 hover:bg-indigo-100/70 dark:hover:bg-indigo-900/40 cursor-pointer"
              >
                ← 返回分卷矩阵
              </button>
            )}
            <span className="font-semibold text-indigo-800 dark:text-indigo-200">
              当前预览范围：{drilldownScope.label}
            </span>
          </div>
          {onClearScope && (
            <button
              type="button"
              onClick={onClearScope}
              className="text-indigo-700 dark:text-indigo-300 underline cursor-pointer"
            >
              切换为查看全量词库
            </button>
          )}
        </div>
      )}

      {/* Filter & Search Toolbar */}
      <section className={`${currentTheme.cardBg} border ${currentTheme.cardBorder} rounded-xl p-4 space-y-3`}>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2 flex-1 min-w-[260px]">
            <label className={`flex items-center gap-1.5 border ${borderCls} rounded-lg px-2.5 py-1.5 w-64 text-xs`}>
              <Search className="w-3.5 h-3.5 text-slate-400 shrink-0" />
              <input
                type="text"
                value={search}
                onChange={(e) => {
                  setSearch(e.target.value);
                  setPage(1);
                }}
                placeholder="搜词形 lemma / 中文 / 别名 / vocabId"
                className={`w-full bg-transparent outline-none ${currentTheme.textHeading}`}
              />
            </label>

            <select
              value={levelFilter}
              onChange={(e) => {
                setLevelFilter(e.target.value);
                setPage(1);
              }}
              className={`px-2.5 py-1.5 rounded-lg text-xs border ${borderCls} ${currentTheme.cardBg} ${currentTheme.textHeading}`}
            >
              <option value="">全部学段</option>
              {KNOWN_EAT_LEVELS.map((lvl) => (
                <option key={lvl} value={lvl}>
                  {lvl} {lvl === '扩展' ? '(仅在线)' : '(核心快照)'}
                </option>
              ))}
            </select>

            <button
              type="button"
              onClick={() => void fetchItems()}
              className={`px-2.5 py-1.5 rounded-lg text-xs font-medium border ${borderCls} flex items-center gap-1 cursor-pointer ${
                isDark ? 'hover:bg-white/5 text-slate-300' : 'hover:bg-slate-100 text-slate-700'
              }`}
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
              <span>刷新</span>
            </button>
          </div>

          <div className={`text-xs tabular-nums ${currentTheme.textMuted}`}>
            当前匹配 <strong className={currentTheme.textHeading}>{total}</strong> 词
          </div>
        </div>

        {/* Preset Segmented Tabs */}
        <div className="flex flex-wrap items-center gap-1.5 text-xs">
          {(
            [
              { id: 'all', label: '全部词条' },
              { id: 'cet6', label: '六级在线词' },
              { id: 'aliases', label: '带别名词 (aliases)' },
              { id: 'polyphone', label: '真多音词 (2音 |)' },
              { id: 'draft', label: '待审核 (draft)' },
              { id: 'approved', label: '已审核 (approved)' },
              { id: 'missing_audio', label: '待配音 / 失败' },
              { id: 'unsynced_oss', label: '待同步 OSS' },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => {
                setPreset(tab.id);
                setPage(1);
                setSelectedVocabIds([]);
              }}
              className={`px-2.5 py-1 rounded-md text-xs font-medium whitespace-nowrap cursor-pointer transition-colors ${
                preset === tab.id
                  ? isDark
                    ? 'bg-indigo-600 text-white'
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
      </section>

      {/* Batch Action Bar when checkboxes checked */}
      {selectedVocabIds.length > 0 && (
        <div
          className={`${currentTheme.cardBg} border border-indigo-400/60 dark:border-indigo-700 rounded-xl px-4 py-2.5 flex flex-wrap items-center justify-between gap-3`}
        >
          <div className="text-xs font-medium tabular-nums">
            已勾选 <strong className={currentTheme.textHeading}>{selectedVocabIds.length}</strong> 条词条
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={batchProcessing}
              onClick={handleBatchSynthesizeSelected}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold border ${borderCls} flex items-center gap-1.5 whitespace-nowrap cursor-pointer ${
                isDark ? 'hover:bg-white/5 text-slate-200' : 'hover:bg-slate-100 text-slate-700'
              }`}
            >
              <Mic className="w-3.5 h-3.5" />
              <span>批量补音 / 重录</span>
            </button>
            <button
              type="button"
              disabled={batchProcessing}
              onClick={handleBatchApprove}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap cursor-pointer ${currentTheme.accentBtn}`}
            >
              {batchProcessing ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Check className="w-3.5 h-3.5" />}
              <span>批量审核通过 (approved)</span>
            </button>
            <button
              type="button"
              onClick={() => setSelectedVocabIds([])}
              className={`px-2 py-1.5 text-xs ${currentTheme.textMuted} hover:underline cursor-pointer`}
            >
              取消选择
            </button>
          </div>
        </div>
      )}

      {/* Review Data Grid */}
      {items.length === 0 && !loading ? (
        <div className={`${currentTheme.cardBg} border ${currentTheme.cardBorder} rounded-xl p-8 text-center space-y-3`}>
          <div className={`text-sm font-semibold ${currentTheme.textHeading}`}>
            当前筛选条件下暂无可审校词条
          </div>
          <p className={`text-xs ${currentTheme.textMuted} max-w-lg mx-auto`}>
            如果尚未导入 A01（150 词）样本，请先在「批量建词与导入预检」页签点击提交入库，随后即可在这里进行原表对照、音标释义精修、试听配音与批审放行。
          </p>
          <button
            type="button"
            onClick={onGoToPipeline}
            className={`px-4 py-2 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer ${currentTheme.accentBtn}`}
          >
            <span>前往「批量建词与导入预检」导入 A01</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>
      ) : (
        <section className={`${currentTheme.cardBg} border ${currentTheme.cardBorder} rounded-xl overflow-hidden`}>
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead
                className={`border-b ${borderCls} ${
                  isDark ? 'bg-slate-900/90 text-slate-400' : 'bg-slate-50 text-slate-500'
                }`}
              >
                <tr>
                  <th className="py-2.5 px-3 w-8">
                    <input
                      type="checkbox"
                      checked={allOnPageSelected}
                      onChange={(e) => {
                        if (e.target.checked) {
                          setSelectedVocabIds(items.map((i) => i.vocabId));
                        } else {
                          setSelectedVocabIds([]);
                        }
                      }}
                    />
                  </th>
                  <th className="py-2.5 px-3 font-semibold">词条 / 追溯 ID</th>
                  <th className="py-2.5 px-3 font-semibold">学段与快照资格</th>
                  <th className="py-2.5 px-3 font-semibold">词性与美式音标</th>
                  <th className="py-2.5 px-3 font-semibold">中文释义与别名</th>
                  <th className="py-2.5 px-3 font-semibold">草稿试听</th>
                  <th className="py-2.5 px-3 font-semibold">审校 · 同步</th>
                  <th className="py-2.5 px-3 font-semibold text-right">操作</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200/70 dark:divide-slate-800">
                {items.map((item) => {
                  const checked = selectedVocabIds.includes(item.vocabId);
                  return (
                    <tr
                      key={item.vocabId}
                      className={`transition-colors ${
                        editingItem?.vocabId === item.vocabId
                          ? isDark
                            ? 'bg-indigo-950/40'
                            : 'bg-indigo-50/60'
                          : 'hover:bg-black/[0.02] dark:hover:bg-white/[0.02]'
                      }`}
                    >
                      <td className="py-2 px-3 align-top">
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={(e) => {
                            setSelectedVocabIds((prev) =>
                              e.target.checked
                                ? [...prev, item.vocabId]
                                : prev.filter((id) => id !== item.vocabId)
                            );
                          }}
                        />
                      </td>
                      <td className="py-2 px-3 align-top">
                        <div className={`font-bold text-[13px] ${currentTheme.textHeading}`}>{item.lemma}</div>
                        <div className={`text-[11px] font-mono ${currentTheme.textMuted}`}>
                          {item.vocabId}
                          {item.clientItemId ? ` · ${item.clientItemId}` : ''}
                        </div>
                      </td>
                      <td className="py-2 px-3 align-top whitespace-nowrap">
                        <div className="font-medium">
                          <span>{item.level}</span>
                          {item.cefrLevel && (
                            <span className="ml-1.5 font-mono text-[11px] text-indigo-600 dark:text-indigo-300">
                              {item.cefrLevel}
                            </span>
                          )}
                        </div>
                        <div className={`text-[11px] ${item.isCoreDict ? 'text-emerald-700 dark:text-emerald-400' : 'text-amber-700 dark:text-amber-300'}`}>
                          {item.isCoreDict ? '核心快照 (dict_core)' : '仅在线 RDS/OSS'}
                        </div>
                      </td>
                      <td className="py-2 px-3 align-top">
                        <div className="font-mono text-[11px] font-semibold">
                          {item.pos}
                          {item.isPolyphone && (
                            <span className="ml-1.5 text-amber-700 dark:text-amber-300 font-sans">· 真多音</span>
                          )}
                        </div>
                        <div className={`font-mono text-[11px] ${currentTheme.textMuted} mt-0.5`}>{item.phonetic}</div>
                      </td>
                      <td className="py-2 px-3 align-top max-w-xs">
                        <div className={`line-clamp-2 ${currentTheme.textBody}`}>{item.chinese}</div>
                        {item.aliases.length > 0 && (
                          <div className="text-[11px] text-indigo-600 dark:text-indigo-300 font-mono mt-0.5">
                            aliases: {item.aliases.join(', ')}
                          </div>
                        )}
                      </td>
                      <td className="py-2 px-3 align-top whitespace-nowrap">
                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => void handlePlayAudio(item, 1)}
                            disabled={playingKey === `${item.vocabId}:1`}
                            className={`px-2 py-1 rounded-md border ${borderCls} text-[11px] font-mono flex items-center gap-1 cursor-pointer ${
                              isDark ? 'hover:bg-white/10' : 'hover:bg-slate-100'
                            }`}
                            title="试听第 1 音草稿"
                          >
                            <Volume2 className="w-3 h-3" />
                            <span>{item.isPolyphone ? '1' : '试听'}</span>
                          </button>
                          {item.isPolyphone && (
                            <button
                              type="button"
                              onClick={() => void handlePlayAudio(item, 2)}
                              disabled={playingKey === `${item.vocabId}:2`}
                              className={`px-2 py-1 rounded-md border ${borderCls} text-[11px] font-mono flex items-center gap-1 cursor-pointer ${
                                isDark ? 'hover:bg-white/10' : 'hover:bg-slate-100'
                              }`}
                              title="试听第 2 音草稿"
                            >
                              <Volume2 className="w-3 h-3" />
                              <span>2</span>
                            </button>
                          )}
                        </div>
                        <div
                          className={`text-[10px] font-mono mt-1 ${
                            item.audioStatus === 'ready'
                              ? 'text-emerald-600 dark:text-emerald-400'
                              : item.audioStatus === 'failed'
                              ? 'text-rose-600 dark:text-rose-400'
                              : currentTheme.textMuted
                          }`}
                        >
                          audio: {item.audioStatus}
                        </div>
                      </td>
                      <td className="py-2 px-3 align-top whitespace-nowrap">
                        <div
                          className={`font-semibold ${
                            item.reviewStatus === 'approved'
                              ? 'text-emerald-700 dark:text-emerald-400'
                              : 'text-amber-700 dark:text-amber-300'
                          }`}
                        >
                          {item.reviewStatus === 'approved' ? '已审核 approved' : '草稿 draft'}
                        </div>
                        <div className={`text-[11px] font-mono tabular-nums ${currentTheme.textMuted}`}>
                          v{item.rowVersion} ·{' '}
                          {item.unsyncedOss ? '待同步 OSS' : item.ossSyncedVersion > 0 ? '已发布' : '未发布'}
                        </div>
                      </td>
                      <td className="py-2 px-3 align-top text-right">
                        <button
                          type="button"
                          onClick={() => void openEditor(item)}
                          className={`px-2.5 py-1 rounded-md border ${borderCls} text-xs font-medium inline-flex items-center gap-1 whitespace-nowrap cursor-pointer ${
                            isDark ? 'hover:bg-white/10 text-slate-200' : 'hover:bg-slate-100 text-slate-700'
                          }`}
                        >
                          <Edit3 className="w-3 h-3" />
                          <span>对照审校</span>
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {/* Pagination Footer */}
          <div className={`px-4 py-2.5 border-t ${borderCls} flex items-center justify-between text-xs tabular-nums`}>
            <span className={currentTheme.textMuted}>
              第 {page} / {totalPages} 页 · 共 {total} 条
            </span>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                disabled={page <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                className={`p-1 rounded border ${borderCls} disabled:opacity-40 cursor-pointer`}
              >
                <ChevronLeft className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                disabled={page >= totalPages}
                onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                className={`p-1 rounded border ${borderCls} disabled:opacity-40 cursor-pointer`}
              >
                <ChevronRight className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        </section>
      )}

      {/* Seed-vs-Candidate Diff & Multi-pronunciation Editor Drawer */}
      {editingItem && form && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-3 md:p-6"
          onClick={() => {
            setEditingItem(null);
            setForm(null);
          }}
        >
          <div
            className={`w-full max-w-5xl max-h-[90vh] flex flex-col ${currentTheme.cardBg} border ${currentTheme.cardBorder} rounded-xl shadow-2xl overflow-hidden`}
            onClick={(e) => e.stopPropagation()}
          >
            {/* Header */}
            <div className={`px-5 py-3.5 border-b ${borderCls} flex items-center justify-between gap-3`}>
              <div>
                <div className="flex items-center gap-2.5">
                  <h3 className={`text-base font-bold ${currentTheme.textHeading}`}>{editingItem.lemma}</h3>
                  <span className={`font-mono text-xs ${currentTheme.textMuted}`}>
                    {editingItem.vocabId}
                    {editingItem.clientItemId ? ` · ${editingItem.clientItemId}` : ''}
                    {` · rowVersion=${editingItem.rowVersion}`}
                  </span>
                </div>
                <div className={`text-xs ${currentTheme.textMuted} mt-0.5`}>
                  学段：{editingItem.level} ·{' '}
                  {editingItem.isCoreDict
                    ? 'isCoreDict=true（纳入离线快照）'
                    : 'isCoreDict=false（扩展词仅在线，不进入离线 dict_core.json.gz）'}{' '}
                  · 来源：{editingItem.source}
                </div>
              </div>

              <button
                type="button"
                onClick={() => {
                  setEditingItem(null);
                  setForm(null);
                }}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Side-by-side Seed Provenance vs Candidate Editor */}
            <div className="flex-1 overflow-y-auto p-5 grid grid-cols-1 lg:grid-cols-12 gap-5">
              {/* Left 4 cols: Original Seed Provenance */}
              <div className={`lg:col-span-4 border ${borderCls} ${subtleBg} rounded-lg p-3.5 space-y-3 self-start`}>
                <div className={`text-xs font-bold uppercase tracking-wider ${currentTheme.textMuted}`}>
                  原表种子对照 (Readonly Seed)
                </div>
                {editingItem.seedProvenance ? (
                  <dl className="space-y-2 text-xs">
                    <div>
                      <dt className={`text-[11px] ${currentTheme.textMuted}`}>原始词形 / 展示词形</dt>
                      <dd className={`font-mono ${currentTheme.textHeading}`}>
                        {editingItem.seedProvenance.rawWord} → {editingItem.seedProvenance.displayWord}
                      </dd>
                    </div>
                    <div>
                      <dt className={`text-[11px] ${currentTheme.textMuted}`}>来源标签 · 原表行号</dt>
                      <dd className={currentTheme.textBody}>
                        {editingItem.seedProvenance.sourceTag || '—'} · 第{' '}
                        {editingItem.seedProvenance.sourceRowNumbers.join(', ') || '—'} 行
                      </dd>
                    </div>
                    <div>
                      <dt className={`text-[11px] ${currentTheme.textMuted}`}>原表词性 (seedPos)</dt>
                      <dd className="font-mono">{editingItem.seedProvenance.seedPos || '（原表空）'}</dd>
                    </div>
                    <div>
                      <dt className={`text-[11px] ${currentTheme.textMuted}`}>原表旧音标 (seedPhonetic)</dt>
                      <dd className="font-mono break-all">
                        {editingItem.seedProvenance.seedPhonetic || '（原表空）'}
                      </dd>
                    </div>
                    <div>
                      <dt className={`text-[11px] ${currentTheme.textMuted}`}>原表中文 (seedChinese)</dt>
                      <dd className="leading-relaxed">
                        {editingItem.seedProvenance.seedChinese || '（原表空，由 Gemini 补全）'}
                      </dd>
                    </div>
                    <div>
                      <dt className={`text-[11px] ${currentTheme.textMuted}`}>种子抽取别名 (aliases)</dt>
                      <dd className="font-mono">
                        {editingItem.seedProvenance.aliases.length > 0
                          ? editingItem.seedProvenance.aliases.join(', ')
                          : '无'}
                      </dd>
                    </div>
                  </dl>
                ) : (
                  <p className={`text-xs ${currentTheme.textMuted}`}>
                    当前词条暂无本地种子对照记录（来自 Backend 或自定义导入）。
                  </p>
                )}

                {/* Draft Audio Synthesis & Upload Controls */}
                <div className={`pt-3 border-t ${borderCls} space-y-2`}>
                  <div className={`text-xs font-bold ${currentTheme.textHeading}`}>草稿配音试听与重录</div>
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() => void handlePlayAudio(editingItem, 1)}
                      className={`px-2.5 py-1.5 rounded-md border ${borderCls} text-xs flex items-center gap-1 cursor-pointer ${
                        isDark ? 'hover:bg-white/10' : 'hover:bg-white'
                      }`}
                    >
                      <Volume2 className="w-3.5 h-3.5" />
                      <span>试听第 1 音</span>
                    </button>
                    {form.isPolyphone && (
                      <button
                        type="button"
                        onClick={() => void handlePlayAudio(editingItem, 2)}
                        className={`px-2.5 py-1.5 rounded-md border ${borderCls} text-xs flex items-center gap-1 cursor-pointer ${
                          isDark ? 'hover:bg-white/10' : 'hover:bg-white'
                        }`}
                      >
                        <Volume2 className="w-3.5 h-3.5" />
                        <span>试听第 2 音</span>
                      </button>
                    )}
                  </div>

                  <div className="flex flex-wrap gap-2 pt-1">
                    {dataSource === 'backend' && azureStatus?.configured && (
                      <>
                        <button
                          type="button"
                          disabled={regeneratingPron !== null}
                          onClick={() => void handleAzureProxyUpload(1)}
                          className={`px-2.5 py-1 rounded-md text-xs font-semibold flex items-center gap-1 cursor-pointer disabled:opacity-50 ${currentTheme.accentBtn}`}
                        >
                          {regeneratingPron === 1 ? <Loader2 className="w-3 h-3 animate-spin" /> : <Mic className="w-3 h-3" />}
                          <span>Azure 代理上传 #1</span>
                        </button>
                        {form.isPolyphone && (
                          <button
                            type="button"
                            disabled={regeneratingPron !== null}
                            onClick={() => void handleAzureProxyUpload(2)}
                            className={`px-2.5 py-1 rounded-md text-xs font-semibold flex items-center gap-1 cursor-pointer disabled:opacity-50 ${currentTheme.accentBtn}`}
                          >
                            {regeneratingPron === 2 ? <Loader2 className="w-3 h-3 animate-spin" /> : <Mic className="w-3 h-3" />}
                            <span>Azure 代理上传 #2</span>
                          </button>
                        )}
                      </>
                    )}

                    <button
                      type="button"
                      disabled={regeneratingPron !== null}
                      onClick={() => void handleRegenerateAudio(1)}
                      className={`px-2.5 py-1 rounded-md border ${borderCls} text-xs flex items-center gap-1 cursor-pointer ${
                        isDark ? 'hover:bg-white/10' : 'hover:bg-white'
                      }`}
                    >
                      {regeneratingPron === 1 ? <Loader2 className="w-3 h-3 animate-spin" /> : <Mic className="w-3 h-3" />}
                      <span>重调 TTS #1</span>
                    </button>

                    {form.isPolyphone && (
                      <button
                        type="button"
                        disabled={regeneratingPron !== null}
                        onClick={() => void handleRegenerateAudio(2)}
                        className={`px-2.5 py-1 rounded-md border ${borderCls} text-xs flex items-center gap-1 cursor-pointer ${
                          isDark ? 'hover:bg-white/10' : 'hover:bg-white'
                        }`}
                      >
                        {regeneratingPron === 2 ? <Loader2 className="w-3 h-3 animate-spin" /> : <Mic className="w-3 h-3" />}
                        <span>重调 TTS #2</span>
                      </button>
                    )}

                    <label
                      className={`px-2.5 py-1 rounded-md border ${borderCls} text-xs cursor-pointer ${
                        isDark ? 'hover:bg-white/10' : 'hover:bg-white'
                      }`}
                    >
                      <span>上传 MP3 #1</span>
                      <input
                        type="file"
                        accept="audio/mpeg,.mp3"
                        onChange={(e) => void handleUploadAudioFile(e, 1)}
                        className="hidden"
                      />
                    </label>
                  </div>
                </div>
              </div>

              {/* Right 8 cols: Candidate Editor Form */}
              <div className="lg:col-span-8 space-y-3.5 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex flex-wrap items-center gap-4">
                    <label className="flex items-center gap-1.5 cursor-pointer font-semibold">
                      <input
                        type="checkbox"
                        checked={form.isPolyphone}
                        onChange={(e) => {
                          const checked = e.target.checked;
                          setForm((prev) => (prev ? { ...prev, isPolyphone: checked } : prev));
                        }}
                      />
                      <span>真多音词（严格 2 音 &lsquo;|&rsquo; 分隔）</span>
                    </label>

                    <label className="flex items-center gap-1.5 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={form.isCoreDict}
                        onChange={(e) =>
                          setForm((prev) => (prev ? { ...prev, isCoreDict: e.target.checked } : prev))
                        }
                      />
                      <span>核心快照资格 (isCoreDict)</span>
                    </label>
                  </div>

                  <label className="flex items-center gap-1.5">
                    <span className={currentTheme.textMuted}>可选 CEFR：</span>
                    <select
                      value={form.cefrLevel}
                      onChange={(e) =>
                        setForm((prev) =>
                          prev ? { ...prev, cefrLevel: e.target.value as CefrLevel | '' } : prev
                        )
                      }
                      className={`px-2 py-1 rounded border ${borderCls} ${currentTheme.cardBg} ${currentTheme.textHeading} font-mono`}
                    >
                      <option value="">未设置 (null)</option>
                      {CEFR_LEVEL_OPTIONS.map((lvl) => (
                        <option key={lvl} value={lvl}>
                          {lvl}
                        </option>
                      ))}
                    </select>
                  </label>
                </div>

                {form.isPolyphone ? (
                  <div className={`border ${borderCls} rounded-lg p-3 space-y-2.5`}>
                    <div className="text-[11px] font-semibold text-amber-700 dark:text-amber-300">
                      多音词双音结构化编辑器（保存时自动以 &lsquo;|&rsquo; 拼接并校验长度一致）
                    </div>
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                      <div className={`p-2.5 rounded border ${borderCls} space-y-2`}>
                        <div className="font-mono font-bold text-[11px]">
                          读音 1 · {editingItem.vocabId}.mp3
                        </div>
                        <input
                          value={form.pos1}
                          onChange={(e) => setForm({ ...form, pos1: e.target.value })}
                          placeholder="词性 1（如 v.）"
                          className={`w-full px-2 py-1 rounded border ${borderCls} bg-transparent font-mono`}
                        />
                        <input
                          value={form.phonetic1}
                          onChange={(e) => setForm({ ...form, phonetic1: e.target.value })}
                          placeholder="音标 1（如 /əˈbjuːz/）"
                          className={`w-full px-2 py-1 rounded border ${borderCls} bg-transparent font-mono`}
                        />
                        <input
                          value={form.chinese1}
                          onChange={(e) => setForm({ ...form, chinese1: e.target.value })}
                          placeholder="中文 1"
                          className={`w-full px-2 py-1 rounded border ${borderCls} bg-transparent`}
                        />
                        <input
                          value={form.englishDef1}
                          onChange={(e) => setForm({ ...form, englishDef1: e.target.value })}
                          placeholder="英文释义 1"
                          className={`w-full px-2 py-1 rounded border ${borderCls} bg-transparent`}
                        />
                        <input
                          value={form.collocation1}
                          onChange={(e) => setForm({ ...form, collocation1: e.target.value })}
                          placeholder="搭配 1"
                          className={`w-full px-2 py-1 rounded border ${borderCls} bg-transparent`}
                        />
                      </div>

                      <div className={`p-2.5 rounded border ${borderCls} space-y-2`}>
                        <div className="font-mono font-bold text-[11px]">
                          读音 2 · {editingItem.vocabId}-2.mp3
                        </div>
                        <input
                          value={form.pos2}
                          onChange={(e) => setForm({ ...form, pos2: e.target.value })}
                          placeholder="词性 2（如 n.）"
                          className={`w-full px-2 py-1 rounded border ${borderCls} bg-transparent font-mono`}
                        />
                        <input
                          value={form.phonetic2}
                          onChange={(e) => setForm({ ...form, phonetic2: e.target.value })}
                          placeholder="音标 2（如 /əˈbjuːs/）"
                          className={`w-full px-2 py-1 rounded border ${borderCls} bg-transparent font-mono`}
                        />
                        <input
                          value={form.chinese2}
                          onChange={(e) => setForm({ ...form, chinese2: e.target.value })}
                          placeholder="中文 2"
                          className={`w-full px-2 py-1 rounded border ${borderCls} bg-transparent`}
                        />
                        <input
                          value={form.englishDef2}
                          onChange={(e) => setForm({ ...form, englishDef2: e.target.value })}
                          placeholder="英文释义 2"
                          className={`w-full px-2 py-1 rounded border ${borderCls} bg-transparent`}
                        />
                        <input
                          value={form.collocation2}
                          onChange={(e) => setForm({ ...form, collocation2: e.target.value })}
                          placeholder="搭配 2"
                          className={`w-full px-2 py-1 rounded border ${borderCls} bg-transparent`}
                        />
                      </div>
                    </div>
                  </div>
                ) : (
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                    <label className="space-y-1">
                      <span className={`block text-[11px] font-semibold ${currentTheme.textMuted}`}>词性 pos</span>
                      <input
                        value={form.pos}
                        onChange={(e) => setForm({ ...form, pos: e.target.value })}
                        className={`w-full px-2.5 py-1.5 rounded-lg border ${borderCls} bg-transparent font-mono`}
                      />
                    </label>
                    <label className="space-y-1">
                      <span className={`block text-[11px] font-semibold ${currentTheme.textMuted}`}>美式音标 phonetic</span>
                      <input
                        value={form.phonetic}
                        onChange={(e) => setForm({ ...form, phonetic: e.target.value })}
                        className={`w-full px-2.5 py-1.5 rounded-lg border ${borderCls} bg-transparent font-mono`}
                      />
                    </label>
                    <label className="md:col-span-2 space-y-1">
                      <span className={`block text-[11px] font-semibold ${currentTheme.textMuted}`}>中文释义 chinese</span>
                      <input
                        value={form.chinese}
                        onChange={(e) => setForm({ ...form, chinese: e.target.value })}
                        className={`w-full px-2.5 py-1.5 rounded-lg border ${borderCls} bg-transparent`}
                      />
                    </label>
                    <label className="md:col-span-2 space-y-1">
                      <span className={`block text-[11px] font-semibold ${currentTheme.textMuted}`}>
                        英文释义 englishDef
                      </span>
                      <input
                        value={form.englishDef}
                        onChange={(e) => setForm({ ...form, englishDef: e.target.value })}
                        className={`w-full px-2.5 py-1.5 rounded-lg border ${borderCls} bg-transparent`}
                      />
                    </label>
                    <label className="md:col-span-2 space-y-1">
                      <span className={`block text-[11px] font-semibold ${currentTheme.textMuted}`}>
                        高频搭配 collocation
                      </span>
                      <input
                        value={form.collocation}
                        onChange={(e) => setForm({ ...form, collocation: e.target.value })}
                        className={`w-full px-2.5 py-1.5 rounded-lg border ${borderCls} bg-transparent`}
                      />
                    </label>
                  </div>
                )}

                <label className="block space-y-1">
                  <div className="flex items-center justify-between">
                    <span className={`text-[11px] font-semibold ${currentTheme.textMuted}`}>
                      适龄例句 exampleSentence
                    </span>
                    <span className={`text-[11px] font-mono tabular-nums ${currentTheme.textMuted}`}>
                      {form.exampleSentence.split(/\s+/).filter(Boolean).length} 词
                    </span>
                  </div>
                  <textarea
                    rows={2}
                    value={form.exampleSentence}
                    onChange={(e) => setForm({ ...form, exampleSentence: e.target.value })}
                    className={`w-full px-2.5 py-1.5 rounded-lg border ${borderCls} bg-transparent resize-none`}
                  />
                </label>

                <label className="block space-y-1">
                  <span className={`block text-[11px] font-semibold ${currentTheme.textMuted}`}>
                    检索别名 aliases（逗号分隔，写入 vocab_irregular_forms）
                  </span>
                  <input
                    value={form.aliasesText}
                    onChange={(e) => setForm({ ...form, aliasesText: e.target.value })}
                    placeholder="如 a.m 或 artificial intelligence"
                    className={`w-full px-2.5 py-1.5 rounded-lg border ${borderCls} bg-transparent font-mono`}
                  />
                </label>
              </div>
            </div>

            {/* Footer */}
            <div className={`px-5 py-3 border-t ${borderCls} flex flex-wrap items-center justify-between gap-2`}>
              <span className={`text-xs font-mono ${currentTheme.textMuted}`}>
                音频文件：{form.isPolyphone ? `${editingItem.vocabId}.mp3 | ${editingItem.vocabId}-2.mp3` : `${editingItem.vocabId}.mp3`}
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={savingEdit}
                  onClick={() => void handleSaveEditor('draft')}
                  className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold border ${borderCls} cursor-pointer ${
                    isDark ? 'hover:bg-white/5 text-slate-200' : 'hover:bg-slate-100 text-slate-700'
                  }`}
                >
                  保存草稿 (draft)
                </button>
                <button
                  type="button"
                  disabled={savingEdit}
                  onClick={() => void handleSaveEditor('approved')}
                  className={`px-4 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 cursor-pointer ${currentTheme.accentBtn}`}
                >
                  {savingEdit ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <CheckCircle2 className="w-3.5 h-3.5" />}
                  <span>审核通过并保存 (approved)</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
