/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useRef, useState } from 'react';
import { ThemeStyle } from '../../types/article';
import { ArticleDetail, CorrectAndPublishInput, ResourceKey } from '../../types/workbench';
import { teacherArticlesService } from '../../services/teacherArticlesService';
import { formatEatApiError } from '../../services/apiClient';
import { themeMap } from '../../utils/themeConfig';
import { CheckCircle2, FileJson, FolderUp, Loader2, ShieldAlert, Trash2, X } from 'lucide-react';

interface CorrectAndPublishModalProps {
  theme: ThemeStyle;
  isOpen: boolean;
  detail: ArticleDetail;
  onClose: () => void;
  onPublished: () => Promise<void> | void;
}

const RESOURCE_OPTIONS: { key: ResourceKey; label: string; shortLabel: string }[] = [
  { key: 'articleAst', label: 'articleAst (文章正文 AST)', shortLabel: '文章正文 AST' },
  { key: 'structureMindmap', label: 'structureMindmap (文章导图)', shortLabel: '文章导图' },
  { key: 'vocabDictionary', label: 'vocabDictionary (生词词典)', shortLabel: '生词词典' },
  { key: 'difficultSentences', label: 'difficultSentences (难句精解)', shortLabel: '难句精解' },
  { key: 'patterns', label: 'patterns (重点句型)', shortLabel: '重点句型' },
  { key: 'clozeExercises', label: 'clozeExercises (听力完形)', shortLabel: '听力完形' },
  { key: 'readingQuiz', label: 'readingQuiz (阅读测验)', shortLabel: '阅读测验' },
  { key: 'audioTimeline', label: 'audioTimeline (音频时间轴)', shortLabel: '音频时间轴' },
  { key: 'sentenceTranslations', label: 'sentenceTranslations (逐句中文译文)', shortLabel: '逐句中文译文' },
];

interface StagedBatchItem {
  key: ResourceKey;
  filename: string;
  value: unknown;
  summary: string;
}

function detectResourceKeyFromFilename(filename: string): ResourceKey | null {
  const lower = filename.toLowerCase();
  if (!lower.endsWith('.json')) return null;
  if (lower.includes('candidate_') || lower.includes('report') || lower.includes('unaligned')) return null;
  if (lower.includes('article_ast') || lower === 'ast.json' || lower.endsWith('_ast.json')) return 'articleAst';
  if (lower.includes('structure_mindmap') || lower.includes('mindmap') || lower.includes('structure')) return 'structureMindmap';
  if (lower.includes('vocab_dictionary') || lower.includes('vocab') || lower.includes('dictionary')) return 'vocabDictionary';
  if (lower.includes('difficult_sentences') || lower.includes('difficult')) return 'difficultSentences';
  if (lower.includes('patterns') || lower.includes('pattern')) return 'patterns';
  if (lower.includes('cloze_exercises') || lower.includes('cloze')) return 'clozeExercises';
  if (lower.includes('reading_quiz') || lower.includes('quiz')) return 'readingQuiz';
  if (lower.includes('audio_timeline') || lower.includes('timeline')) return 'audioTimeline';
  if (lower.includes('sentence_translations') || lower.includes('translation')) return 'sentenceTranslations';
  return null;
}

function summarizeParsedResource(key: ResourceKey, value: unknown): string {
  if (Array.isArray(value)) return `${value.length} 项`;
  if (value && typeof value === 'object') {
    const rec = value as Record<string, unknown>;
    if (key === 'articleAst') {
      const paras = Array.isArray(rec.content) ? rec.content.length : 0;
      return `articleId=${String(rec.articleId || '—')} · ${paras} 段`;
    }
    if (key === 'vocabDictionary') {
      if (Array.isArray(rec.entries)) return `${rec.entries.length} 词`;
      if (Array.isArray(rec.items)) return `${rec.items.length} 词`;
      return `${Object.keys(rec).length} 词`;
    }
    if (key === 'patterns' && Array.isArray(rec.patterns)) return `${rec.patterns.length} 个句型`;
    if (key === 'readingQuiz' && Array.isArray(rec.questions)) return `${rec.questions.length} 题`;
    if (key === 'sentenceTranslations' && Array.isArray(rec.items)) return `${rec.items.length} 句译文`;
    return `${Object.keys(rec).length} 个字段`;
  }
  return '已加载';
}

export const CorrectAndPublishModal: React.FC<CorrectAndPublishModalProps> = ({
  theme,
  isOpen,
  detail,
  onClose,
  onPublished,
}) => {
  const currentTheme = themeMap[theme];
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [mode, setMode] = useState<'batch' | 'single'>('batch');
  const [selectedKey, setSelectedKey] = useState<ResourceKey>('articleAst');
  const [jsonText, setJsonText] = useState(() =>
    JSON.stringify(detail.articleAst || {}, null, 2)
  );
  const [stagedBatch, setStagedBatch] = useState<Partial<Record<ResourceKey, StagedBatchItem>>>({});
  const [ignoredFiles, setIgnoredFiles] = useState<string[]>([]);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!isOpen) return null;

  const getResourceValue = (key: ResourceKey): unknown => {
    switch (key) {
      case 'articleAst':
        return detail.articleAst || {};
      case 'structureMindmap':
        return detail.structureMindmap || {};
      case 'vocabDictionary':
        return detail.vocabDictionary || [];
      case 'difficultSentences':
        return detail.difficultSentences || [];
      case 'patterns':
        return detail.patterns || [];
      case 'clozeExercises':
        return detail.clozeExercises || [];
      case 'readingQuiz':
        return detail.readingQuiz || [];
      case 'audioTimeline':
        return detail.audioTimeline || {};
      case 'sentenceTranslations':
        return detail.sentenceTranslations ?? null;
    }
  };

  const handleSelectKey = (nextKey: ResourceKey) => {
    setSelectedKey(nextKey);
    setJsonText(JSON.stringify(getResourceValue(nextKey), null, 2));
    setError(null);
  };

  const handleBatchFilesSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    e.target.value = '';
    if (files.length === 0) return;

    setError(null);
    const nextBatch: Partial<Record<ResourceKey, StagedBatchItem>> = { ...stagedBatch };
    const nextIgnored: string[] = [];
    const parseErrors: string[] = [];

    for (const file of files) {
      const detectedKey = detectResourceKeyFromFilename(file.name);
      if (!detectedKey) {
        nextIgnored.push(file.name);
        continue;
      }
      try {
        const text = await file.text();
        const parsed = JSON.parse(text);
        if (detectedKey === 'articleAst' && parsed && typeof parsed === 'object') {
          const astId = (parsed as Record<string, unknown>).articleId;
          if (typeof astId === 'string' && astId !== detail.articleId) {
            parseErrors.push(
              `${file.name} 的 articleId 为 "${astId}"，与当前文章 "${detail.articleId}" 不一致，已拦截以防误覆盖！`
            );
            continue;
          }
        }
        nextBatch[detectedKey] = {
          key: detectedKey,
          filename: file.name,
          value: parsed,
          summary: summarizeParsedResource(detectedKey, parsed),
        };
      } catch (err) {
        parseErrors.push(`${file.name} 解析失败：${err instanceof Error ? err.message : String(err)}`);
      }
    }

    setStagedBatch(nextBatch);
    setIgnoredFiles(nextIgnored);
    if (parseErrors.length > 0) {
      setError(parseErrors.join('；'));
    }
  };

  const handleRemoveBatchItem = (key: ResourceKey) => {
    setStagedBatch((prev) => {
      const next = { ...prev };
      delete next[key];
      return next;
    });
  };

  const stagedList = RESOURCE_OPTIONS.map((opt) => ({
    opt,
    item: stagedBatch[opt.key],
  })).filter((entry): entry is { opt: (typeof RESOURCE_OPTIONS)[number]; item: StagedBatchItem } => Boolean(entry.item));

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    let payload: CorrectAndPublishInput;
    if (mode === 'batch') {
      if (stagedList.length === 0) {
        setError('请先选择至少 1 个教案 JSON 文件（支持多选，如 cross_validated/ 下全部 6 个 JSON）。');
        return;
      }
      payload = { expectedRevision: detail.revision };
      for (const { item } of stagedList) {
        (payload as unknown as Record<string, unknown>)[item.key] = item.value;
      }
    } else {
      let parsed: unknown;
      try {
        parsed = JSON.parse(jsonText);
      } catch (parseErr) {
        setError(`JSON 语法校验失败：${parseErr instanceof Error ? parseErr.message : String(parseErr)}`);
        return;
      }
      payload = {
        expectedRevision: detail.revision,
        [selectedKey]: parsed,
      };
    }

    setSubmitting(true);
    try {
      await teacherArticlesService.correctAndPublish(detail.articleId, payload);
      setStagedBatch({});
      setIgnoredFiles([]);
      await onPublished();
      onClose();
    } catch (err) {
      setError(formatEatApiError(err));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-950/65 backdrop-blur-xs flex items-center justify-center p-4"
      onClick={onClose}
    >
      <div
        className={`w-full max-w-3xl max-h-[88vh] flex flex-col ${currentTheme.cardBg} border ${currentTheme.cardBorder} rounded-2xl shadow-2xl overflow-hidden`}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
          <div>
            <h3 className={`text-base font-bold ${currentTheme.textHeading} flex items-center gap-2`}>
              <ShieldAlert className="w-4 h-4 text-amber-500" />
              <span>已发布教案受控勘误 (correct-and-publish)</span>
            </h3>
            <p className={`text-xs ${currentTheme.textMuted} mt-0.5`}>
              对 Published 教案（当前 rev.{detail.revision} · v{detail.publishVersion ?? '—'}）原子提交修订补丁并自动生成新发布包。
            </p>
          </div>
          <button
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="flex-1 flex flex-col overflow-hidden p-5 space-y-3">
          {/* Mode Switcher */}
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => {
                setMode('batch');
                setError(null);
              }}
              className={`px-3 py-1.5 rounded-xl text-xs font-semibold flex items-center gap-1.5 cursor-pointer transition-all ${
                mode === 'batch'
                  ? `${currentTheme.accentBtn} shadow-xs`
                  : 'border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-black/5 dark:hover:bg-white/5'
              }`}
            >
              <FolderUp className="w-3.5 h-3.5" />
              <span>批量多选 JSON（原子更新多项）</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setMode('single');
                setError(null);
              }}
              className={`px-3 py-1.5 rounded-xl text-xs font-semibold flex items-center gap-1.5 cursor-pointer transition-all ${
                mode === 'single'
                  ? `${currentTheme.accentBtn} shadow-xs`
                  : 'border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-black/5 dark:hover:bg-white/5'
              }`}
            >
              <FileJson className="w-3.5 h-3.5" />
              <span>单项 JSON 编辑</span>
            </button>
          </div>

          {error && (
            <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 text-xs text-rose-700 dark:text-rose-300 shrink-0">
              {error}
            </div>
          )}

          {mode === 'batch' ? (
            <div className="flex-1 flex flex-col overflow-y-auto space-y-3 min-h-[280px]">
              <input
                ref={fileInputRef}
                type="file"
                multiple
                accept=".json,application/json"
                onChange={(e) => void handleBatchFilesSelected(e)}
                className="hidden"
              />
              <div className="p-4 rounded-xl border border-dashed border-slate-300 dark:border-slate-700 bg-black/[0.02] dark:bg-white/[0.02] flex flex-wrap items-center justify-between gap-3">
                <div className="space-y-0.5">
                  <div className={`text-xs font-semibold ${currentTheme.textHeading}`}>
                    一次性多选 <span className="font-mono">cross_validated/</span> 下的教案 JSON（支持 1~9 项）
                  </div>
                  <div className={`text-[11px] ${currentTheme.textMuted}`}>
                    自动识别 article_ast / vocab_dictionary / structure_mindmap / difficult_sentences / patterns / reading_quiz 等；未选中的资源（如音频时间轴与逐句译文）将自动保留原值。
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  {stagedList.length > 0 && (
                    <button
                      type="button"
                      onClick={() => {
                        setStagedBatch({});
                        setIgnoredFiles([]);
                        setError(null);
                      }}
                      className="px-3 py-1.5 rounded-xl text-xs font-semibold border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-black/5 cursor-pointer"
                    >
                      清空已选
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="px-3.5 py-2 rounded-xl text-xs font-semibold bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 hover:opacity-90 flex items-center gap-1.5 cursor-pointer"
                  >
                    <FolderUp className="w-3.5 h-3.5" />
                    <span>选择 JSON 文件（可多选）</span>
                  </button>
                </div>
              </div>

              {ignoredFiles.length > 0 && (
                <div className="px-3 py-2 rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 text-[11px] text-amber-800 dark:text-amber-300">
                  已自动忽略非教案目标文件：{ignoredFiles.join('、')}
                </div>
              )}

              {stagedList.length === 0 ? (
                <div className="flex-1 flex items-center justify-center text-xs text-slate-400 border border-slate-200/70 dark:border-slate-800 rounded-xl p-6">
                  尚未选择文件。点击右上角「选择 JSON 文件（可多选）」，全选 <span className="font-mono mx-1">cross_validated/</span> 中的 JSON 即可一键原子发布。
                </div>
              ) : (
                <div className="space-y-1.5">
                  <div className={`text-xs font-semibold ${currentTheme.textHeading}`}>
                    已就绪待原子提交（共 {stagedList.length} 项）：
                  </div>
                  <div className="divide-y divide-slate-200/80 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
                    {stagedList.map(({ opt, item }) => (
                      <div
                        key={opt.key}
                        className="px-3.5 py-2.5 flex items-center justify-between gap-3 bg-white/60 dark:bg-slate-900/40 text-xs"
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          <CheckCircle2 className="w-4 h-4 text-emerald-500 shrink-0" />
                          <div className="min-w-0">
                            <div className={`font-semibold ${currentTheme.textHeading} truncate`}>
                              {opt.shortLabel}
                              <span className="ml-2 font-mono text-[11px] text-slate-500">{item.filename}</span>
                            </div>
                            <div className="text-[11px] text-slate-500 font-mono">
                              {opt.key} · {item.summary}
                            </div>
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => handleRemoveBatchItem(opt.key)}
                          className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/30 cursor-pointer"
                          title="移除此项"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          ) : (
            <>
              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <label className={`text-xs font-semibold ${currentTheme.textHeading}`}>勘误目标资源：</label>
                <select
                  value={selectedKey}
                  onChange={(e) => handleSelectKey(e.target.value as ResourceKey)}
                  className="px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-mono outline-none"
                >
                  {RESOURCE_OPTIONS.map((opt) => (
                    <option key={opt.key} value={opt.key}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </div>

              <textarea
                value={jsonText}
                onChange={(e) => setJsonText(e.target.value)}
                spellCheck={false}
                className="flex-1 min-h-[280px] w-full p-3.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-950 text-slate-100 font-mono text-xs leading-relaxed outline-none resize-none"
              />
            </>
          )}

          <div className="pt-2 flex items-center justify-between gap-3 shrink-0">
            <span className="text-[11px] font-mono text-slate-500">
              POST /api/teacher/articles/{detail.articleId}/correct-and-publish (expectedRevision={detail.revision})
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-2 rounded-xl text-xs font-semibold border border-slate-200 dark:border-slate-700 cursor-pointer"
              >
                取消
              </button>
              <button
                type="submit"
                disabled={submitting || (mode === 'batch' && stagedList.length === 0)}
                className={`px-4 py-2 rounded-xl text-xs font-semibold flex items-center gap-1.5 cursor-pointer disabled:opacity-50 ${currentTheme.accentBtn}`}
              >
                {submitting ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <CheckCircle2 className="w-3.5 h-3.5" />}
                <span>
                  {mode === 'batch'
                    ? `确认批量勘误并发布新版本${stagedList.length > 0 ? ` (${stagedList.length} 项)` : ''}`
                    : '确认勘误并发布新版本'}
                </span>
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
};
