/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect } from 'react';
import { ThemeStyle } from '../../types/article';
import { ArticleDetail, DIFFICULTY_OPTIONS } from '../../types/workbench';
import { teacherArticlesService } from '../../services/teacherArticlesService';
import { formatEatApiError } from '../../services/apiClient';
import { themeMap } from '../../utils/themeConfig';
import { AlertCircle, FileText, Loader2, Lock, X } from 'lucide-react';

interface ArticleMetadataModalProps {
  theme: ThemeStyle;
  isOpen: boolean;
  detail: ArticleDetail;
  onClose: () => void;
  onSaved: () => Promise<void> | void;
}

/**
 * Blocking modal per simplified prototype PDF (Page 5 & user feedback #7):
 * Backdrop click intentionally does NOT dismiss this modal; user must click "保存并关闭" or "关闭".
 */
export const ArticleMetadataModal: React.FC<ArticleMetadataModalProps> = ({
  theme,
  isOpen,
  detail,
  onClose,
  onSaved,
}) => {
  const currentTheme = themeMap[theme];
  const [description, setDescription] = useState(detail.description || '');
  const [difficulty, setDifficulty] = useState(detail.difficulty || '');
  const [category, setCategory] = useState(detail.category || '');
  const [tagsText, setTagsText] = useState(detail.tags.join(', '));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [backdropHint, setBackdropHint] = useState(false);

  useEffect(() => {
    if (isOpen) {
      setDescription(detail.description || '');
      setDifficulty(detail.difficulty || '');
      setCategory(detail.category || '');
      setTagsText(detail.tags.join(', '));
      setError(null);
      setBackdropHint(false);
    }
  }, [isOpen, detail]);

  if (!isOpen) return null;

  const isPublished = detail.status === 'published';

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isPublished || saving) return;
    setSaving(true);
    setError(null);
    try {
      const tags = tagsText
        .split(/[,，]/)
        .map((s) => s.trim())
        .filter(Boolean);
      await teacherArticlesService.saveMetadata(detail.articleId, {
        expectedRevision: detail.revision,
        description: description.trim() || null,
        difficulty: difficulty.trim() || null,
        category: category.trim() || null,
        tags,
      });
      await onSaved();
      onClose();
    } catch (err) {
      setError(formatEatApiError(err));
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-950/70 backdrop-blur-xs flex items-center justify-center p-4"
      onClick={() => setBackdropHint(true)}
    >
      <div
        className={`w-full max-w-2xl ${currentTheme.cardBg} border ${currentTheme.cardBorder} rounded-2xl shadow-2xl overflow-hidden ${
          backdropHint ? 'ring-2 ring-amber-400' : ''
        }`}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3">
          <div>
            <h3 className={`text-base font-bold ${currentTheme.textHeading} flex items-center gap-2`}>
              <FileText className="w-4 h-4 text-indigo-500" />
              <span>教案基本信息 (阻塞弹窗)</span>
            </h3>
            <p className={`text-xs ${currentTheme.textMuted} mt-0.5`}>
              为避免并发 revision 错位，请保存或显式关闭本窗口后再继续操作主界面。
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 hover:bg-black/5 dark:hover:bg-white/5 cursor-pointer"
            title="关闭基本信息窗口"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSave} className="p-5 space-y-4">
          {backdropHint && (
            <div className="p-2.5 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-300 dark:border-amber-800 text-xs text-amber-800 dark:text-amber-200 flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>当前为独占编辑弹窗，点击空白遮罩不会关闭；请点击下方「保存并关闭」或「关闭」。</span>
            </div>
          )}

          {isPublished && (
            <div className="p-3 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 text-xs text-amber-800 dark:text-amber-200 flex items-start gap-2">
              <Lock className="w-4 h-4 shrink-0 mt-0.5" />
              <span>
                当前教案处于 <strong>Published 已发布</strong> 状态：后端禁止直接调用 <span className="font-mono">PATCH /metadata</span>。元数据编辑已锁定为只读展示。
              </span>
            </div>
          )}

          {error && (
            <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 text-xs text-rose-700 dark:text-rose-300">
              {error}
            </div>
          )}

          {/* Read-only System Metadata Strip */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 p-3 rounded-xl bg-slate-50 dark:bg-slate-900/60 border border-slate-200 dark:border-slate-800 text-xs">
            <div>
              <div className="text-[11px] text-slate-500">Article ID</div>
              <div className="font-mono font-semibold truncate">{detail.articleId}</div>
            </div>
            <div>
              <div className="text-[11px] text-slate-500">当前状态</div>
              <div className="font-semibold uppercase">{detail.status}</div>
            </div>
            <div>
              <div className="text-[11px] text-slate-500">并发版本 (revision)</div>
              <div className="font-mono font-bold tabular-nums">rev.{detail.revision}</div>
            </div>
            <div>
              <div className="text-[11px] text-slate-500">发布版本 (publishVersion)</div>
              <div className="font-mono font-bold tabular-nums">
                {detail.publishVersion !== null ? `v${detail.publishVersion}` : '未发布'}
              </div>
            </div>
          </div>

          <div className="space-y-1">
            <div className="flex items-center justify-between">
              <label className={`text-xs font-semibold ${currentTheme.textHeading}`}>教案标题 (只读展示)</label>
              <span className="text-[11px] text-slate-500">
                后端 /metadata 暂不收 title；若在 Draft 态改标题，请前往「2. 正文与教学资源」修改 articleAst.title
              </span>
            </div>
            <input
              type="text"
              readOnly
              value={detail.title}
              className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-100/80 dark:bg-slate-900/80 text-xs opacity-80 cursor-not-allowed"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <div className="space-y-1">
              <label className={`block text-xs font-semibold ${currentTheme.textHeading}`}>CEFR 难度等级</label>
              <select
                disabled={isPublished}
                value={difficulty}
                onChange={(e) => setDifficulty(e.target.value)}
                className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs outline-none disabled:opacity-60"
              >
                <option value="">不限 / 未分级</option>
                {DIFFICULTY_OPTIONS.map((d) => (
                  <option key={d} value={d}>
                    {d}
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-1">
              <label className={`block text-xs font-semibold ${currentTheme.textHeading}`}>分类 (Category)</label>
              <input
                type="text"
                disabled={isPublished}
                value={category}
                onChange={(e) => setCategory(e.target.value)}
                placeholder="如：学习策略 / 科普阅读"
                className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-black/[0.02] dark:bg-white/[0.03] text-xs outline-none disabled:opacity-60"
              />
            </div>
          </div>

          <div className="space-y-1">
            <label className={`block text-xs font-semibold ${currentTheme.textHeading}`}>标签列表 (英文或中文逗号分隔)</label>
            <input
              type="text"
              disabled={isPublished}
              value={tagsText}
              onChange={(e) => setTagsText(e.target.value)}
              placeholder="例如 学习方法, 议论文, B1"
              className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-black/[0.02] dark:bg-white/[0.03] text-xs outline-none disabled:opacity-60"
            />
          </div>

          <div className="space-y-1">
            <label className={`block text-xs font-semibold ${currentTheme.textHeading}`}>教案说明 (Description)</label>
            <textarea
              rows={3}
              disabled={isPublished}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="教案摘要、语言难点与教学适用范围..."
              className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-black/[0.02] dark:bg-white/[0.03] text-xs outline-none resize-none disabled:opacity-60"
            />
          </div>

          <div className="pt-2 border-t border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3">
            <span className="text-[11px] font-mono text-slate-500">
              最近更新：{detail.updatedAt ? new Date(detail.updatedAt).toLocaleString() : '—'}
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-2 rounded-xl text-xs font-semibold border border-slate-200 dark:border-slate-700 hover:bg-black/5 dark:hover:bg-white/5 cursor-pointer"
              >
                关闭
              </button>
              {!isPublished && (
                <button
                  type="submit"
                  disabled={saving}
                  className={`px-4 py-2 rounded-xl text-xs font-semibold flex items-center gap-1.5 cursor-pointer disabled:opacity-50 ${currentTheme.accentBtn}`}
                >
                  {saving && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                  <span>保存并关闭</span>
                </button>
              )}
            </div>
          </div>
        </form>
      </div>
    </div>
  );
};
