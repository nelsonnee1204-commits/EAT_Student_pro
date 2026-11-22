/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState } from 'react';
import { ThemeStyle } from '../../types/article';
import { ARTICLE_ID_REGEX, DIFFICULTY_OPTIONS } from '../../types/workbench';
import { teacherArticlesService } from '../../services/teacherArticlesService';
import { formatEatApiError } from '../../services/apiClient';
import { themeMap } from '../../utils/themeConfig';
import { FilePlus2, Loader2, X } from 'lucide-react';

interface CreateArticleModalProps {
  theme: ThemeStyle;
  isOpen: boolean;
  onClose: () => void;
  onCreated: (articleId: string, warning?: string) => void;
}

export const CreateArticleModal: React.FC<CreateArticleModalProps> = ({
  theme,
  isOpen,
  onClose,
  onCreated,
}) => {
  const currentTheme = themeMap[theme];
  const [id, setId] = useState('');
  const [title, setTitle] = useState('');
  const [difficulty, setDifficulty] = useState('B1');
  const [category, setCategory] = useState('');
  const [tagsRaw, setTagsRaw] = useState('');
  const [description, setDescription] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!isOpen) return null;

  const trimmedId = id.trim();
  const isIdValid = trimmedId.length > 0 && ARTICLE_ID_REGEX.test(trimmedId);
  const canSubmit = isIdValid && title.trim().length > 0 && !submitting;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canSubmit) return;
    setSubmitting(true);
    setError(null);
    try {
      const tags = tagsRaw
        .split(/[,，]/)
        .map((s) => s.trim())
        .filter(Boolean);
      const res = await teacherArticlesService.createWithMetadata({
        id: trimmedId,
        title: title.trim(),
        difficulty,
        category: category.trim(),
        tags,
        description: description.trim(),
      });
      setId('');
      setTitle('');
      setCategory('');
      setTagsRaw('');
      setDescription('');
      onCreated(res.articleId, res.metadataSynced ? undefined : res.metadataWarning);
    } catch (err) {
      setError(formatEatApiError(err));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4"
      onClick={onClose}
    >
      <div
        className={`w-full max-w-xl ${currentTheme.cardBg} border ${currentTheme.cardBorder} rounded-2xl shadow-2xl overflow-hidden`}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <FilePlus2 className="w-4 h-4 text-indigo-500" />
            <h3 className={`text-base font-bold ${currentTheme.textHeading}`}>新建空白教案 (Draft)</h3>
          </div>
          <button
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-5 space-y-4">
          {error && (
            <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 text-xs text-rose-700 dark:text-rose-300">
              {error}
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <div className="space-y-1">
              <label className={`block text-xs font-semibold ${currentTheme.textHeading}`}>
                教案 ID <span className="text-rose-500">*</span>
              </label>
              <input
                type="text"
                value={id}
                onChange={(e) => setId(e.target.value)}
                placeholder="例如 art-method-over-effort"
                className={`w-full px-3 py-2 rounded-xl border text-xs font-mono outline-none transition-colors ${
                  id && !isIdValid
                    ? 'border-rose-400 bg-rose-50/40 dark:bg-rose-950/20'
                    : 'border-slate-200 dark:border-slate-700 bg-black/[0.02] dark:bg-white/[0.03]'
                }`}
              />
              <p className="text-[11px] text-slate-500">
                支持字母、数字、下划线、连字符，1–64 字符（与 Course ID 规则不同）。
              </p>
            </div>

            <div className="space-y-1">
              <label className={`block text-xs font-semibold ${currentTheme.textHeading}`}>难度等级</label>
              <select
                value={difficulty}
                onChange={(e) => setDifficulty(e.target.value)}
                className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs outline-none"
              >
                <option value="">暂不指定</option>
                {DIFFICULTY_OPTIONS.map((lvl) => (
                  <option key={lvl} value={lvl}>
                    CEFR {lvl}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="space-y-1">
            <label className={`block text-xs font-semibold ${currentTheme.textHeading}`}>
              教案标题 <span className="text-rose-500">*</span>
            </label>
            <input
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="例如 Why Method Matters More Than Blind Effort"
              className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-black/[0.02] dark:bg-white/[0.03] text-xs outline-none"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <div className="space-y-1">
              <label className={`block text-xs font-semibold ${currentTheme.textHeading}`}>分类 (Category)</label>
              <input
                type="text"
                value={category}
                onChange={(e) => setCategory(e.target.value)}
                placeholder="例如 学习方法 / 议论文"
                className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-black/[0.02] dark:bg-white/[0.03] text-xs outline-none"
              />
            </div>
            <div className="space-y-1">
              <label className={`block text-xs font-semibold ${currentTheme.textHeading}`}>标签 (逗号分隔)</label>
              <input
                type="text"
                value={tagsRaw}
                onChange={(e) => setTagsRaw(e.target.value)}
                placeholder="例如 高中精读, 议论文, 重点句型"
                className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-black/[0.02] dark:bg-white/[0.03] text-xs outline-none"
              />
            </div>
          </div>

          <div className="space-y-1">
            <label className={`block text-xs font-semibold ${currentTheme.textHeading}`}>简介 (Description)</label>
            <textarea
              rows={2}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="教案核心话题与教学目标简述..."
              className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-black/[0.02] dark:bg-white/[0.03] text-xs outline-none resize-none"
            />
          </div>

          <div className="text-[11px] text-slate-500 bg-slate-100/80 dark:bg-slate-800/60 px-3 py-2 rounded-lg">
            说明：后端 <span className="font-mono">POST /api/teacher/catalog/articles</span> 仅收 id 与 title；若填写了难度/分类/标签/简介，前端将在创建后自动读取最新 revision 并串联调用 <span className="font-mono">PATCH /metadata</span> 落库，随后进入教案详情主页。
          </div>

          <div className="pt-2 flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-xl text-xs font-semibold border border-slate-200 dark:border-slate-700 hover:bg-black/5 dark:hover:bg-white/5 cursor-pointer"
            >
              取消
            </button>
            <button
              type="submit"
              disabled={!canSubmit}
              className={`px-4 py-2 rounded-xl text-xs font-semibold flex items-center gap-1.5 cursor-pointer disabled:opacity-45 ${currentTheme.accentBtn}`}
            >
              {submitting && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
              <span>创建并打开主页</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
