/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useCallback, useEffect, useState } from 'react';
import { ThemeStyle } from '../../types/article';
import { ArticleListItem, CourseArticleLink, CourseItem } from '../../types/workbench';
import { teacherCoursesService } from '../../services/teacherCoursesService';
import { teacherArticlesService } from '../../services/teacherArticlesService';
import { formatEatApiError } from '../../services/apiClient';
import { themeMap } from '../../utils/themeConfig';
import {
  ArrowDown,
  ArrowLeft,
  ArrowUp,
  Check,
  Edit3,
  ExternalLink,
  Loader2,
  Plus,
  RefreshCw,
  Search,
  Trash2,
  X,
} from 'lucide-react';

interface CourseDetailViewProps {
  theme: ThemeStyle;
  courseId: string;
  initialCourse?: CourseItem | null;
  onBack: () => void;
  onOpenArticle: (articleId: string, fromCourseId: string) => void;
}

export const CourseDetailView: React.FC<CourseDetailViewProps> = ({
  theme,
  courseId,
  initialCourse = null,
  onBack,
  onOpenArticle,
}) => {
  const currentTheme = themeMap[theme];
  const [course, setCourse] = useState<CourseItem | null>(initialCourse);
  const [articles, setArticles] = useState<CourseArticleLink[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [toast, setToast] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [busyArticleId, setBusyArticleId] = useState<string | null>(null);

  // Course Info Edit Modal
  const [showEditModal, setShowEditModal] = useState(false);
  const [editTitle, setEditTitle] = useState('');
  const [editDesc, setEditDesc] = useState('');
  const [savingCourse, setSavingCourse] = useState(false);
  const [editErr, setEditErr] = useState<string | null>(null);

  // Associate Articles Picker Modal
  const [showPicker, setShowPicker] = useState(false);
  const [pickerSearch, setPickerSearch] = useState('');
  const [pickerResults, setPickerResults] = useState<ArticleListItem[]>([]);
  const [pickerLoading, setPickerLoading] = useState(false);
  const [pickerStage, setPickerStage] = useState('');
  const [pickerRequired, setPickerRequired] = useState(true);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [allCourses, linkedArticles] = await Promise.all([
        teacherCoursesService.list(),
        teacherCoursesService.articles(courseId),
      ]);
      const matched = allCourses.find((c) => c.id === courseId) || null;
      setCourse(matched);
      setArticles(linkedArticles);
    } catch (err) {
      setError(formatEatApiError(err));
    } finally {
      setLoading(false);
    }
  }, [courseId]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const loadPickerArticles = useCallback(async () => {
    if (!showPicker) return;
    setPickerLoading(true);
    try {
      const res = await teacherArticlesService.list({
        search: pickerSearch,
        page: 1,
        pageSize: 30,
      });
      setPickerResults(res.items);
    } catch (err) {
      setToast({ type: 'err', text: formatEatApiError(err) });
    } finally {
      setPickerLoading(false);
    }
  }, [showPicker, pickerSearch]);

  useEffect(() => {
    void loadPickerArticles();
  }, [loadPickerArticles]);

  const openEditCourse = () => {
    setEditTitle(course?.title || '');
    setEditDesc(course?.description || '');
    setEditErr(null);
    setShowEditModal(true);
  };

  const handleSaveCourse = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!course || !course.updatedAt || !editTitle.trim() || savingCourse) return;
    setSavingCourse(true);
    setEditErr(null);
    try {
      await teacherCoursesService.save(course.id, {
        title: editTitle.trim(),
        description: editDesc.trim() ? editDesc.trim() : null,
        expectedUpdatedAt: course.updatedAt,
      });
      setShowEditModal(false);
      setToast({ type: 'ok', text: '课程信息已保存，已自动刷新最新 updatedAt。' });
      await loadData();
    } catch (err) {
      setEditErr(formatEatApiError(err));
    } finally {
      setSavingCourse(false);
    }
  };

  const handleAssociateNewArticle = async (articleId: string) => {
    setBusyArticleId(articleId);
    setToast(null);
    try {
      const nextOrder =
        articles.length > 0 ? Math.max(...articles.map((a) => a.orderIndex)) + 1 : 0;
      await teacherCoursesService.associate(courseId, {
        articleId,
        orderIndex: nextOrder,
        stage: pickerStage.trim() || null,
        isRequired: pickerRequired,
      });
      setToast({ type: 'ok', text: `已将教案 ${articleId} 关联到本课程。` });
      await loadData();
    } catch (err) {
      setToast({ type: 'err', text: formatEatApiError(err) });
    } finally {
      setBusyArticleId(null);
    }
  };

  const handleUpdateLink = async (
    link: CourseArticleLink,
    patch: Partial<{ orderIndex: number; stage: string | null; isRequired: boolean }>
  ) => {
    setBusyArticleId(link.articleId);
    setToast(null);
    try {
      await teacherCoursesService.associate(courseId, {
        articleId: link.articleId,
        orderIndex: patch.orderIndex ?? link.orderIndex,
        stage: patch.stage !== undefined ? patch.stage : link.stage,
        isRequired: patch.isRequired !== undefined ? patch.isRequired : link.isRequired,
      });
      await loadData();
    } catch (err) {
      setToast({ type: 'err', text: formatEatApiError(err) });
    } finally {
      setBusyArticleId(null);
    }
  };

  const handleMove = async (index: number, direction: -1 | 1) => {
    const targetIdx = index + direction;
    if (targetIdx < 0 || targetIdx >= articles.length) return;
    const first = articles[index];
    const second = articles[targetIdx];
    setBusyArticleId(first.articleId);
    setToast(null);
    try {
      await teacherCoursesService.swapOrder(courseId, first, second);
      await loadData();
    } catch (err) {
      setToast({ type: 'err', text: formatEatApiError(err) });
    } finally {
      setBusyArticleId(null);
    }
  };

  const handleRemoveLink = async (articleId: string) => {
    setBusyArticleId(articleId);
    setToast(null);
    try {
      await teacherCoursesService.remove(courseId, articleId);
      setToast({
        type: 'ok',
        text: `已从当前课程移除 ${articleId} 的关联关系（独立教案本体保留在 Articles 库中，未被删除）。`,
      });
      await loadData();
    } catch (err) {
      setToast({ type: 'err', text: formatEatApiError(err) });
    } finally {
      setBusyArticleId(null);
    }
  };

  const linkedIdSet = new Set(articles.map((a) => a.articleId));

  return (
    <div className="workbench-gutter w-full space-y-4 py-4 md:py-6">
      {/* Header Context Card */}
      <div className={`p-4 md:p-5 ${currentTheme.cardBg} border ${currentTheme.cardBorder} rounded-2xl ${currentTheme.cardShadow} space-y-3`}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <button
            type="button"
            onClick={onBack}
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-indigo-600 dark:text-indigo-400 hover:underline cursor-pointer"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>返回 Courses 课程列表</span>
          </button>

          <button
            type="button"
            disabled={loading}
            onClick={() => void loadData()}
            className="px-2.5 py-1 rounded-lg text-xs font-semibold border border-slate-200 dark:border-slate-700 hover:bg-black/5 dark:hover:bg-white/5 flex items-center gap-1 cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>刷新</span>
          </button>
        </div>

        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-1">
            <h2 className={`text-lg md:text-xl font-bold ${currentTheme.textHeading}`}>
              {course?.title || courseId}
            </h2>
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs font-mono text-slate-500 tabular-nums">
              <span>Course ID: {courseId}</span>
              <span>课内教案: {articles.length} 篇</span>
              <span>
                updatedAt: {course?.updatedAt ? new Date(course.updatedAt).toLocaleString() : '—'}
              </span>
            </div>
            {course?.description && (
              <p className={`text-xs ${currentTheme.textBody} pt-1`}>{course.description}</p>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              disabled={!course}
              onClick={openEditCourse}
              className="px-3 py-2 rounded-xl text-xs font-semibold border border-slate-200 dark:border-slate-700 hover:bg-black/5 dark:hover:bg-white/5 flex items-center gap-1.5 cursor-pointer disabled:opacity-45"
            >
              <Edit3 className="w-3.5 h-3.5" />
              <span>编辑课程信息</span>
            </button>
            <button
              type="button"
              onClick={() => setShowPicker(true)}
              className={`px-3.5 py-2 rounded-xl text-xs font-semibold flex items-center gap-1.5 cursor-pointer shadow-xs ${currentTheme.accentBtn}`}
            >
              <Plus className="w-3.5 h-3.5" />
              <span>从教案库选入教案</span>
            </button>
          </div>
        </div>
      </div>

      {toast && (
        <div
          className={`p-3 rounded-xl text-xs border ${
            toast.type === 'ok'
              ? 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-800 text-emerald-700 dark:text-emerald-300'
              : 'bg-rose-50 dark:bg-rose-950/40 border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-300'
          }`}
        >
          {toast.text}
        </div>
      )}

      {error && (
        <div className="p-4 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 text-xs text-rose-700 dark:text-rose-300">
          {error}
        </div>
      )}

      {/* Course Curriculum Articles Table */}
      <div className={`${currentTheme.cardBg} border ${currentTheme.cardBorder} rounded-2xl ${currentTheme.cardShadow} overflow-hidden`}>
        <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2 text-xs">
          <span className={`font-bold ${currentTheme.textHeading}`}>
            课程排课清单（含 Draft / Reviewed / Published 全状态教案）
          </span>
          <span className="text-[11px] text-slate-500">
            排序/阶段/必修改动直接调用 associate；移除仅解除课程关联，不删除教案。
          </span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="bg-slate-50/90 dark:bg-slate-900/70 border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400">
                <th className="py-2.5 px-4 font-semibold whitespace-nowrap">orderIndex</th>
                <th className="py-2.5 px-3 font-semibold">教案标题 & ID</th>
                <th className="py-2.5 px-3 font-semibold whitespace-nowrap">状态</th>
                <th className="py-2.5 px-3 font-semibold whitespace-nowrap">教学阶段 (Stage)</th>
                <th className="py-2.5 px-3 font-semibold whitespace-nowrap">必修</th>
                <th className="py-2.5 px-4 font-semibold text-right whitespace-nowrap">排课 & 跳转</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
              {loading && articles.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-10 text-center text-slate-500">
                    <Loader2 className="w-4 h-4 animate-spin inline mr-2 text-indigo-500" />
                    正在加载课内教案...
                  </td>
                </tr>
              ) : articles.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-12 text-center text-slate-500">
                    当前课程尚未排入教案。点击右上角「从教案库选入教案」开始关联。
                  </td>
                </tr>
              ) : (
                articles.map((link, idx) => {
                  const isBusy = busyArticleId === link.articleId;
                  return (
                    <tr key={link.articleId} className="hover:bg-black/[0.015] dark:hover:bg-white/[0.02]">
                      <td className="py-2.5 px-4 whitespace-nowrap font-mono tabular-nums">
                        <div className="inline-flex items-center gap-1">
                          <span className="w-7 text-center font-bold">{link.orderIndex}</span>
                          <button
                            type="button"
                            disabled={idx === 0 || isBusy}
                            onClick={() => void handleMove(idx, -1)}
                            title="上移（逐条 associate 换序）"
                            className="p-1 rounded border border-slate-200 dark:border-slate-700 disabled:opacity-35 hover:bg-black/5 cursor-pointer"
                          >
                            <ArrowUp className="w-3 h-3" />
                          </button>
                          <button
                            type="button"
                            disabled={idx === articles.length - 1 || isBusy}
                            onClick={() => void handleMove(idx, 1)}
                            title="下移（逐条 associate 换序）"
                            className="p-1 rounded border border-slate-200 dark:border-slate-700 disabled:opacity-35 hover:bg-black/5 cursor-pointer"
                          >
                            <ArrowDown className="w-3 h-3" />
                          </button>
                        </div>
                      </td>

                      <td className="py-2.5 px-3">
                        <button
                          type="button"
                          onClick={() => onOpenArticle(link.articleId, courseId)}
                          className={`text-left font-bold hover:text-indigo-600 dark:hover:text-indigo-400 hover:underline cursor-pointer flex items-center gap-1 ${currentTheme.textHeading}`}
                        >
                          <span>{link.title}</span>
                          <ExternalLink className="w-3 h-3 opacity-60 shrink-0" />
                        </button>
                        <div className="font-mono text-[11px] text-slate-500">{link.articleId}</div>
                      </td>

                      <td className="py-2.5 px-3 whitespace-nowrap">
                        <span
                          className={`px-2 py-0.5 rounded-md text-[11px] font-semibold border ${
                            link.status === 'published'
                              ? 'bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800'
                              : link.status === 'reviewed'
                              ? 'bg-amber-50 dark:bg-amber-950/50 text-amber-700 dark:text-amber-300 border-amber-200 dark:border-amber-800'
                              : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700'
                          }`}
                        >
                          {link.status}
                        </span>
                      </td>

                      <td className="py-2.5 px-3">
                        <input
                          type="text"
                          defaultValue={link.stage || ''}
                          placeholder="如 Unit 1"
                          onBlur={(e) => {
                            const nextVal = e.target.value.trim() || null;
                            if (nextVal !== (link.stage || null)) {
                              void handleUpdateLink(link, { stage: nextVal });
                            }
                          }}
                          className="w-28 px-2 py-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-transparent text-xs outline-none focus:border-indigo-400"
                        />
                      </td>

                      <td className="py-2.5 px-3 whitespace-nowrap">
                        <label className="inline-flex items-center gap-1.5 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={link.isRequired}
                            disabled={isBusy}
                            onChange={(e) =>
                              void handleUpdateLink(link, { isRequired: e.target.checked })
                            }
                            className="rounded accent-indigo-600"
                          />
                          <span>{link.isRequired ? '必修' : '选修'}</span>
                        </label>
                      </td>

                      <td className="py-2.5 px-4 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => onOpenArticle(link.articleId, courseId)}
                            className="px-2.5 py-1 rounded-lg text-xs font-semibold border border-slate-200 dark:border-slate-700 hover:bg-black/5 dark:hover:bg-white/5 cursor-pointer"
                          >
                            编辑教案主页
                          </button>
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => void handleRemoveLink(link.articleId)}
                            className="px-2 py-1 rounded-lg text-xs font-semibold text-rose-600 dark:text-rose-400 border border-rose-200 dark:border-rose-800/70 hover:bg-rose-50 dark:hover:bg-rose-950/40 inline-flex items-center gap-1 cursor-pointer disabled:opacity-45"
                            title="仅解除课程引用关系，不删除教案"
                          >
                            {isBusy ? <Loader2 className="w-3 h-3 animate-spin" /> : <Trash2 className="w-3 h-3" />}
                            <span>移除关联</span>
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Edit Course Info Modal (with expectedUpdatedAt) */}
      {showEditModal && course && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => setShowEditModal(false)}
        >
          <div
            className={`w-full max-w-lg ${currentTheme.cardBg} border ${currentTheme.cardBorder} rounded-2xl shadow-2xl overflow-hidden`}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
              <h3 className={`text-base font-bold ${currentTheme.textHeading}`}>编辑课程基本信息</h3>
              <button
                type="button"
                onClick={() => setShowEditModal(false)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-600 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSaveCourse} className="p-5 space-y-4">
              {editErr && (
                <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 text-xs text-rose-700 dark:text-rose-300">
                  {editErr}
                </div>
              )}

              <div className="text-[11px] font-mono text-slate-500">
                expectedUpdatedAt: {course.updatedAt || '缺失'}
              </div>

              <div className="space-y-1">
                <label className={`block text-xs font-semibold ${currentTheme.textHeading}`}>课程名称 *</label>
                <input
                  type="text"
                  value={editTitle}
                  onChange={(e) => setEditTitle(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-black/[0.02] dark:bg-white/[0.03] text-xs outline-none"
                />
              </div>

              <div className="space-y-1">
                <label className={`block text-xs font-semibold ${currentTheme.textHeading}`}>课程简介</label>
                <textarea
                  rows={3}
                  value={editDesc}
                  onChange={(e) => setEditDesc(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-black/[0.02] dark:bg-white/[0.03] text-xs outline-none resize-none"
                />
              </div>

              <div className="pt-2 flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setShowEditModal(false)}
                  className="px-4 py-2 rounded-xl text-xs font-semibold border border-slate-200 dark:border-slate-700 cursor-pointer"
                >
                  取消
                </button>
                <button
                  type="submit"
                  disabled={!editTitle.trim() || !course.updatedAt || savingCourse}
                  className={`px-4 py-2 rounded-xl text-xs font-semibold flex items-center gap-1.5 cursor-pointer disabled:opacity-45 ${currentTheme.accentBtn}`}
                >
                  {savingCourse && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                  <span>保存课程</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Select Articles Drawer / Modal */}
      {showPicker && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => setShowPicker(false)}
        >
          <div
            className={`w-full max-w-3xl max-h-[85vh] flex flex-col ${currentTheme.cardBg} border ${currentTheme.cardBorder} rounded-2xl shadow-2xl overflow-hidden`}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
              <div>
                <h3 className={`text-base font-bold ${currentTheme.textHeading}`}>
                  从 Articles 教案库选入本课程
                </h3>
                <p className={`text-xs ${currentTheme.textMuted} mt-0.5`}>
                  支持选入 Draft / Reviewed / Published 任意状态教案，同一篇教案可复用于多门课程。
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowPicker(false)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-600 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="px-5 py-3 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center gap-2.5 text-xs">
              <label className="flex-1 min-w-[200px] flex items-center gap-2 px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-black/[0.02] dark:bg-white/[0.03]">
                <Search className="w-3.5 h-3.5 text-slate-400" />
                <input
                  type="text"
                  value={pickerSearch}
                  onChange={(e) => setPickerSearch(e.target.value)}
                  placeholder="搜索教案标题或 ID..."
                  className="w-full bg-transparent outline-none"
                />
              </label>

              <input
                type="text"
                value={pickerStage}
                onChange={(e) => setPickerStage(e.target.value)}
                placeholder="默认 Stage (如 Unit 1)"
                className="w-36 px-2.5 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-transparent outline-none"
              />

              <label className="inline-flex items-center gap-1.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={pickerRequired}
                  onChange={(e) => setPickerRequired(e.target.checked)}
                  className="rounded accent-indigo-600"
                />
                <span>设为必修</span>
              </label>
            </div>

            <div className="flex-1 overflow-y-auto p-5 space-y-2">
              {pickerLoading ? (
                <div className="py-10 text-center text-xs text-slate-500">
                  <Loader2 className="w-4 h-4 animate-spin inline mr-2 text-indigo-500" />
                  检索教案库中...
                </div>
              ) : pickerResults.length === 0 ? (
                <div className="py-10 text-center text-xs text-slate-500">暂无匹配教案。</div>
              ) : (
                pickerResults.map((art) => {
                  const alreadyLinked = linkedIdSet.has(art.articleId);
                  const isBusy = busyArticleId === art.articleId;
                  return (
                    <div
                      key={art.articleId}
                      className="p-3 rounded-xl border border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3 text-xs"
                    >
                      <div className="min-w-0">
                        <div className={`font-bold truncate ${currentTheme.textHeading}`}>{art.title}</div>
                        <div className="font-mono text-[11px] text-slate-500 mt-0.5">
                          {art.articleId} · {art.status} · {art.difficulty || '—'} · 已关联 {art.courseCount} 门课
                        </div>
                      </div>

                      {alreadyLinked ? (
                        <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 text-[11px] font-semibold shrink-0">
                          <Check className="w-3 h-3" />
                          <span>已在课内</span>
                        </span>
                      ) : (
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => void handleAssociateNewArticle(art.articleId)}
                          className={`px-3 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1 cursor-pointer shrink-0 disabled:opacity-50 ${currentTheme.accentBtn}`}
                        >
                          {isBusy ? <Loader2 className="w-3 h-3 animate-spin" /> : <Plus className="w-3 h-3" />}
                          <span>选入本课</span>
                        </button>
                      )}
                    </div>
                  );
                })
              )}
            </div>

            <div className="px-5 py-3 border-t border-slate-200 dark:border-slate-800 flex justify-end">
              <button
                type="button"
                onClick={() => setShowPicker(false)}
                className="px-4 py-1.5 rounded-xl text-xs font-semibold border border-slate-200 dark:border-slate-700 cursor-pointer"
              >
                完成
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
