/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState } from 'react';
import { ThemeStyle } from '../../types/article';
import { ArticleDetail, CorrectAndPublishInput, ResourceKey } from '../../types/workbench';
import { teacherArticlesService } from '../../services/teacherArticlesService';
import { formatEatApiError } from '../../services/apiClient';
import { themeMap } from '../../utils/themeConfig';
import { CheckCircle2, Loader2, ShieldAlert, X } from 'lucide-react';

interface CorrectAndPublishModalProps {
  theme: ThemeStyle;
  isOpen: boolean;
  detail: ArticleDetail;
  onClose: () => void;
  onPublished: () => Promise<void> | void;
}

const RESOURCE_OPTIONS: { key: ResourceKey; label: string }[] = [
  { key: 'articleAst', label: 'articleAst (文章正文 AST)' },
  { key: 'structureMindmap', label: 'structureMindmap (文章导图)' },
  { key: 'vocabDictionary', label: 'vocabDictionary (生词词典)' },
  { key: 'difficultSentences', label: 'difficultSentences (难句精解)' },
  { key: 'patterns', label: 'patterns (重点句型)' },
  { key: 'clozeExercises', label: 'clozeExercises (听力完形)' },
  { key: 'readingQuiz', label: 'readingQuiz (阅读测验)' },
  { key: 'audioTimeline', label: 'audioTimeline (音频时间轴)' },
  { key: 'sentenceTranslations', label: 'sentenceTranslations (逐句中文译文)' },
];

export const CorrectAndPublishModal: React.FC<CorrectAndPublishModalProps> = ({
  theme,
  isOpen,
  detail,
  onClose,
  onPublished,
}) => {
  const currentTheme = themeMap[theme];
  const [selectedKey, setSelectedKey] = useState<ResourceKey>('articleAst');
  const [jsonText, setJsonText] = useState(() =>
    JSON.stringify(detail.articleAst || {}, null, 2)
  );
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

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    let parsed: unknown;
    try {
      parsed = JSON.parse(jsonText);
    } catch (parseErr) {
      setError(`JSON 语法校验失败：${parseErr instanceof Error ? parseErr.message : String(parseErr)}`);
      return;
    }

    setSubmitting(true);
    try {
      const payload: CorrectAndPublishInput = {
        expectedRevision: detail.revision,
        [selectedKey]: parsed,
      };
      await teacherArticlesService.correctAndPublish(detail.articleId, payload);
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
              对 Published 教案（当前 rev.{detail.revision} · v{detail.publishVersion ?? '—'}）提交修订补丁并自动生成新发布包。请勿随意改动稳定节点 ID。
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
          {error && (
            <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 text-xs text-rose-700 dark:text-rose-300 shrink-0">
              {error}
            </div>
          )}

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
                disabled={submitting}
                className={`px-4 py-2 rounded-xl text-xs font-semibold flex items-center gap-1.5 cursor-pointer disabled:opacity-50 ${currentTheme.accentBtn}`}
              >
                {submitting ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <CheckCircle2 className="w-3.5 h-3.5" />}
                <span>确认勘误并发布新版本</span>
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
};
