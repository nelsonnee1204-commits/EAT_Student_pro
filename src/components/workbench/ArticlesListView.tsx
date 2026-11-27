/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { parseEightResourceFiles } from '../../utils/workbenchExport';
import type { ImportEightResourcesInput } from '../../types/workbench';
import React, { useCallback, useEffect, useState } from 'react';
import { ThemeStyle } from '../../types/article';
import {
  ArticleCourseRef,
  ArticleLifecycleStatus,
  ArticleListItem,
  DIFFICULTY_OPTIONS,
} from '../../types/workbench';
import { teacherArticlesService } from '../../services/teacherArticlesService';
import { formatEatApiError } from '../../services/apiClient';
import { themeMap } from '../../utils/themeConfig';
import {
  exportArticleBundleJson,
  exportArticlePackageJsonGz,
  exportArticleSentenceTranslationsJson,
  exportArticleTimelineJson,
  exportArticleVtt,
} from '../../utils/workbenchExport';
import { CreateArticleModal } from './CreateArticleModal';
import { GenerateLessonModal } from './GenerateLessonModal';
import { CourseReferencesPanel } from './CourseReferencesPanel';
import {
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Download,
  FileAudio,
  FilePlus2,
  Link2,
  Loader2,
  RefreshCw,
  RotateCcw,
  Search,
  Sparkles,
} from 'lucide-react';

interface ArticlesListViewProps {
  theme: ThemeStyle;
  onOpenArticle: (articleId: string) => void;
  onJumpToCourse: (courseId: string) => void;
}

/**
 * Page 2: Articles 教案库列表页（严格按照 V1.1 简化原型设计）：
 * - 保留 5 项筛选：关键词、难度、分类、标签、状态 + 重置
 * - 去掉音频状态筛选与仅看未分配课程筛选
 * - 去掉目录批量导入、批量导出、多选框、批量栏与行内“预览”按钮
 * - 每行提供「编辑主页 / 只读查看」、单个「导出 ▾」、以及可点击「🔗 N 门课」打开关联课程弹窗
 */
export const ArticlesListView: React.FC<ArticlesListViewProps> = ({
  theme,
  onOpenArticle,
  onJumpToCourse,
}) => {
  const currentTheme = themeMap[theme];

  // Filter states (no audio filter, no unassigned filter)
  const [search, setSearch] = useState('');
  const [difficulty, setDifficulty] = useState('');
  const [category, setCategory] = useState('');
  const [tag, setTag] = useState('');
  const [status, setStatus] = useState<ArticleLifecycleStatus | ''>('');
  const [page, setPage] = useState(1);
  const pageSize = 20;

  // List state
  const [items, setItems] = useState<ArticleListItem[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Create & Generate modals
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [showGenerateModal, setShowGenerateModal] = useState(false);
  const [importing, setImporting] = useState(false);
  const importResources = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(event.currentTarget.files ?? []);
    event.currentTarget.value = '';
    if (!files.length) return;
    setImporting(true);
    setToast(null);
    try {
      const result = await parseEightResourceFiles(files);
      if (result.missingLabels.length || result.warnings.length) {
        const missing = result.missingLabels.length ? `缺少 ${result.missingLabels.join('、')}` : '';
        throw new Error([missing, ...result.warnings].filter(Boolean).join('。'));
      }
      const draft = await teacherArticlesService.importDraft(result.payload as ImportEightResourcesInput);
      onOpenArticle(draft.articleId);
    } catch (error) {
      setToast({ type: 'err', text: formatEatApiError(error) });
    } finally {
      setImporting(false);
    }
  };
  const [toast, setToast] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  // Row single export dropdown
  const [openExportId, setOpenExportId] = useState<string | null>(null);
  const [exportingId, setExportingId] = useState<string | null>(null);

  // Course references modal (reuses CourseReferencesPanel)
  const [refModalArticle, setRefModalArticle] = useState<{
    articleId: string;
    title: string;
    loading: boolean;
    error: string | null;
    courses: ArticleCourseRef[];
  } | null>(null);

  const fetchList = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await teacherArticlesService.list({
        search,
        difficulty,
        category,
        tag,
        status,
        page,
        pageSize,
      });
      setItems(res.items);
      setTotal(res.total);
    } catch (err) {
      setError(formatEatApiError(err));
    } finally {
      setLoading(false);
    }
  }, [search, difficulty, category, tag, status, page]);

  useEffect(() => {
    void fetchList();
  }, [fetchList]);

  useEffect(() => {
    const closeDropdown = () => setOpenExportId(null);
    window.addEventListener('click', closeDropdown);
    return () => window.removeEventListener('click', closeDropdown);
  }, []);

  const handleResetFilters = () => {
    setSearch('');
    setDifficulty('');
    setCategory('');
    setTag('');
    setStatus('');
    setPage(1);
  };

  const handleOpenRefModal = async (item: ArticleListItem) => {
    setRefModalArticle({
      articleId: item.articleId,
      title: item.title,
      loading: true,
      error: null,
      courses: [],
    });
    try {
      const detail = await teacherArticlesService.get(item.articleId);
      setRefModalArticle({
        articleId: item.articleId,
        title: detail.title,
        loading: false,
        error: null,
        courses: detail.courses,
      });
    } catch (err) {
      setRefModalArticle({
        articleId: item.articleId,
        title: item.title,
        loading: false,
        error: formatEatApiError(err),
        courses: [],
      });
    }
  };

  const handleSingleExport = async (
    articleId: string,
    format: 'bundle' | 'gzip' | 'timeline' | 'vtt' | 'translations'
  ) => {
    setOpenExportId(null);
    setExportingId(articleId);
    setToast(null);
    try {
      const detail = await teacherArticlesService.get(articleId);
      if (format === 'bundle') exportArticleBundleJson(detail);
      else if (format === 'gzip') await exportArticlePackageJsonGz(detail);
      else if (format === 'timeline') exportArticleTimelineJson(detail);
      else if (format === 'vtt') exportArticleVtt(detail);
      else if (format === 'translations') {
        const ok = exportArticleSentenceTranslationsJson(detail);
        if (!ok) {
          throw new Error('该教案尚无合法正文 AST，无法生成或导出逐句中文译文 JSON。');
        }
      }
      setToast({ type: 'ok', text: `已导出教案 ${articleId} (${format})。` });
    } catch (err) {
      setToast({ type: 'err', text: formatEatApiError(err) });
    } finally {
      setExportingId(null);
    }
  };

  const totalPages = Math.max(1, Math.ceil(total / pageSize));

  return (
    <div className="workbench-gutter w-full space-y-4 py-4 md:py-6">
      {/* Header Row */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className={`text-lg font-bold tracking-tight ${currentTheme.textHeading}`}>
            Articles 教案库
          </h2>
          <p className={`text-xs ${currentTheme.textMuted}`}>
            独立管理教案生命周期（Draft → Reviewed → Published），支持按难度、分类、标签与状态检索，默认按更新时间倒序排列。
          </p>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            disabled={loading}
            onClick={() => void fetchList()}
            className="px-3 py-2 rounded-xl text-xs font-semibold border border-slate-200 dark:border-slate-700 hover:bg-black/5 dark:hover:bg-white/5 flex items-center gap-1.5 cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>刷新</span>
          </button>
          <button
            type="button"
            onClick={() => setShowCreateModal(true)}
            className={`px-3.5 py-2 rounded-xl text-xs font-semibold flex items-center gap-1.5 cursor-pointer shadow-xs ${currentTheme.accentBtn}`}
          >
            <FilePlus2 className="w-3.5 h-3.5" />
            <span>新建空白教案</span>
          </button>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2.5">
        <label className="inline-flex cursor-pointer items-center gap-2 rounded-lg border border-slate-200 px-3 py-2 text-xs font-semibold text-indigo-700 hover:bg-indigo-50/60 dark:border-slate-800 dark:text-indigo-300 dark:hover:bg-indigo-950/40 whitespace-nowrap">
          {importing ? '正在导入教案资源…' : '导入教案资源为新草稿（8+1）'}
          <input aria-label="导入八类教案资源" type="file" multiple accept=".json,application/json"
            className="sr-only" disabled={importing} onChange={importResources} />
        </label>

        <button
          type="button"
          onClick={() => setShowGenerateModal(true)}
          className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-indigo-200 bg-indigo-50/70 px-3 py-2 text-xs font-semibold text-indigo-700 hover:bg-indigo-100/80 dark:border-indigo-800/80 dark:bg-indigo-950/50 dark:text-indigo-300 dark:hover:bg-indigo-900/50 whitespace-nowrap"
        >
          <Sparkles className="w-3.5 h-3.5" aria-hidden="true" />
          <span>&lt;正文+音频&gt;形成教案资源</span>
        </button>
      </div>

      {/* 5-Filter Bar */}
      <div className={`p-3.5 ${currentTheme.cardBg} border ${currentTheme.cardBorder} rounded-2xl ${currentTheme.cardShadow} grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-6 gap-2.5 [&>*]:min-w-0`}>
        <label className="xl:col-span-2 flex items-center gap-2 px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-black/[0.02] dark:bg-white/[0.03] text-xs">
          <Search className="w-3.5 h-3.5 text-slate-400 shrink-0" />
          <input
            type="text"
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setPage(1);
            }}
            placeholder="搜索标题、ID 或关键词..."
            className="w-full bg-transparent outline-none"
          />
        </label>

        <select
          value={difficulty}
          onChange={(e) => {
            setDifficulty(e.target.value);
            setPage(1);
          }}
          className="px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs outline-none"
        >
          <option value="">全部难度 (A1–C2)</option>
          {DIFFICULTY_OPTIONS.map((d) => (
            <option key={d} value={d}>
              {d}
            </option>
          ))}
        </select>

        <input
          type="text"
          value={category}
          onChange={(e) => {
            setCategory(e.target.value);
            setPage(1);
          }}
          placeholder="分类 (如 议论文)"
          className="px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-black/[0.02] dark:bg-white/[0.03] text-xs outline-none"
        />

        <input
          type="text"
          value={tag}
          onChange={(e) => {
            setTag(e.target.value);
            setPage(1);
          }}
          placeholder="精确标签 tag"
          className="px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-black/[0.02] dark:bg-white/[0.03] text-xs outline-none"
        />

        <div className="flex items-center gap-2">
          <select
            value={status}
            onChange={(e) => {
              setStatus(e.target.value as ArticleLifecycleStatus | '');
              setPage(1);
            }}
            className="flex-1 px-2.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs outline-none"
          >
            <option value="">全部状态</option>
            <option value="draft">Draft 草稿</option>
            <option value="reviewed">Reviewed 待发布</option>
            <option value="published">Published 已发布</option>
          </select>

          <button
            type="button"
            onClick={handleResetFilters}
            title="重置全部筛选条件"
            className="p-2 rounded-xl border border-slate-200 dark:border-slate-700 hover:bg-black/5 dark:hover:bg-white/5 text-slate-500 cursor-pointer shrink-0"
          >
            <RotateCcw className="w-3.5 h-3.5" />
          </button>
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

      {/* Clean Data Table (NO checkboxes, NO bulk bar, NO inline preview) */}
      <div className={`${currentTheme.cardBg} border ${currentTheme.cardBorder} rounded-2xl ${currentTheme.cardShadow} overflow-visible`}>
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="bg-slate-50/90 dark:bg-slate-900/70 border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400">
                <th className="py-3 px-4 font-semibold">教案 ID & 标题</th>
                <th className="py-3 px-3 font-semibold whitespace-nowrap">难度 · 分类 · 标签</th>
                <th className="py-3 px-3 font-semibold whitespace-nowrap">状态 / rev</th>
                <th className="py-3 px-3 font-semibold whitespace-nowrap">音轨</th>
                <th className="py-3 px-3 font-semibold whitespace-nowrap">关联课程</th>
                <th className="py-3 px-3 font-semibold whitespace-nowrap">最近更新</th>
                <th className="py-3 px-4 font-semibold text-right whitespace-nowrap">操作</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
              {loading && items.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-12 text-center text-slate-500">
                    <Loader2 className="w-4 h-4 animate-spin inline mr-2 text-indigo-500" />
                    正在从 Backend 拉取教案列表...
                  </td>
                </tr>
              ) : items.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-12 text-center text-slate-500">
                    暂无符合条件的教案数据。请检查右上角 Backend 连通状态或调整筛选条件。
                  </td>
                </tr>
              ) : (
                items.map((item) => (
                  <tr key={item.articleId} className="hover:bg-black/[0.015] dark:hover:bg-white/[0.02]">
                    <td className="py-3 px-4 max-w-xs">
                      <button
                        type="button"
                        onClick={() => onOpenArticle(item.articleId)}
                        className={`text-left font-bold hover:text-indigo-600 dark:hover:text-indigo-400 hover:underline cursor-pointer ${currentTheme.textHeading}`}
                      >
                        {item.title}
                      </button>
                      <div className="font-mono text-[11px] text-slate-500 mt-0.5 truncate">
                        {item.articleId}
                      </div>
                    </td>

                    <td className="py-3 px-3">
                      <div className="text-[11px] font-medium space-y-0.5">
                        <div className="flex items-center gap-1.5">
                          <span className="font-mono font-bold text-indigo-600 dark:text-indigo-400">
                            {item.difficulty || '—'}
                          </span>
                          <span className="text-slate-300 dark:text-slate-700">|</span>
                          <span>{item.category || '未分类'}</span>
                        </div>
                        {item.tags.length > 0 && (
                          <div className="text-[10px] text-slate-500 truncate max-w-[180px]">
                            #{item.tags.join('  #')}
                          </div>
                        )}
                      </div>
                    </td>

                    <td className="py-3 px-3 whitespace-nowrap">
                      <div className="flex items-center gap-1.5">
                        <span
                          className={`px-2 py-0.5 rounded-md text-[11px] font-semibold border ${
                            item.status === 'published'
                              ? 'bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800'
                              : item.status === 'reviewed'
                              ? 'bg-amber-50 dark:bg-amber-950/50 text-amber-700 dark:text-amber-300 border-amber-200 dark:border-amber-800'
                              : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700'
                          }`}
                        >
                          {item.status}
                        </span>
                        <span className="font-mono text-[11px] text-slate-500 tabular-nums">
                          rev.{item.revision}
                        </span>
                      </div>
                    </td>

                    <td className="py-3 px-3 whitespace-nowrap">
                      {item.hasAudio ? (
                        <span className="inline-flex items-center gap-1 text-emerald-600 dark:text-emerald-400 font-medium">
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          <span>已绑音轨</span>
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 text-slate-400">
                          <FileAudio className="w-3.5 h-3.5" />
                          <span>无音轨</span>
                        </span>
                      )}
                    </td>

                    <td className="py-3 px-3 whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => void handleOpenRefModal(item)}
                        className="inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[11px] font-semibold bg-indigo-50/70 dark:bg-indigo-950/40 text-indigo-700 dark:text-indigo-300 border border-indigo-200/80 dark:border-indigo-800/70 hover:bg-indigo-100 dark:hover:bg-indigo-900/50 cursor-pointer tabular-nums"
                      >
                        <Link2 className="w-3 h-3" />
                        <span>{item.courseCount} 门课</span>
                      </button>
                    </td>

                    <td className="py-3 px-3 font-mono text-[11px] text-slate-500 whitespace-nowrap tabular-nums">
                      {item.updatedAt ? new Date(item.updatedAt).toLocaleString() : '—'}
                    </td>

                    <td className="py-3 px-4 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-1.5 relative">
                        <button
                          type="button"
                          onClick={() => onOpenArticle(item.articleId)}
                          className={`px-2.5 py-1.5 rounded-lg text-xs font-semibold cursor-pointer ${
                            item.status === 'published'
                              ? 'border border-slate-200 dark:border-slate-700 hover:bg-black/5 dark:hover:bg-white/5'
                              : currentTheme.accentBtn
                          }`}
                        >
                          {item.status === 'published' ? '详情/勘误' : '编辑主页'}
                        </button>

                        <div className="relative">
                          <button
                            type="button"
                            disabled={exportingId === item.articleId}
                            onClick={(e) => {
                              e.stopPropagation();
                              setOpenExportId(openExportId === item.articleId ? null : item.articleId);
                            }}
                            className="px-2 py-1.5 rounded-lg text-xs font-semibold border border-slate-200 dark:border-slate-700 hover:bg-black/5 dark:hover:bg-white/5 inline-flex items-center gap-1 cursor-pointer"
                          >
                            {exportingId === item.articleId ? (
                              <Loader2 className="w-3 h-3 animate-spin" />
                            ) : (
                              <Download className="w-3 h-3" />
                            )}
                            <span>导出</span>
                            <ChevronDown className="w-3 h-3" />
                          </button>

                          {openExportId === item.articleId && (
                            <div
                              onClick={(e) => e.stopPropagation()}
                              className="absolute right-0 top-9 z-40 w-44 p-1.5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl shadow-xl text-left text-xs space-y-0.5"
                            >
                              <button
                                type="button"
                                onClick={() => void handleSingleExport(item.articleId, 'bundle')}
                                className="w-full px-2.5 py-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer text-left"
                              >
                                8资源 Bundle (.json)
                              </button>
                              <button
                                type="button"
                                onClick={() => void handleSingleExport(item.articleId, 'gzip')}
                                className="w-full px-2.5 py-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer text-left"
                              >
                                教学包 (.json.gz)
                              </button>
                              <button
                                type="button"
                                onClick={() => void handleSingleExport(item.articleId, 'timeline')}
                                className="w-full px-2.5 py-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer text-left"
                              >
                                时间轴 (.json)
                              </button>
                              <button
                                type="button"
                                onClick={() => void handleSingleExport(item.articleId, 'vtt')}
                                className="w-full px-2.5 py-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer text-left"
                              >
                                字幕 (.vtt)
                              </button>
                              <button
                                type="button"
                                onClick={() => void handleSingleExport(item.articleId, 'translations')}
                                className="w-full px-2.5 py-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer text-left"
                              >
                                逐句译文 (.json)
                              </button>
                            </div>
                          )}
                        </div>
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        {/* Pagination Footer */}
        <div className="px-4 py-3 border-t border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500">
          <span className="font-mono tabular-nums">
            共 {total} 篇教案 · 第 {page} / {totalPages} 页
          </span>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              disabled={page <= 1}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              className="px-2.5 py-1 rounded-lg border border-slate-200 dark:border-slate-700 disabled:opacity-40 hover:bg-black/5 dark:hover:bg-white/5 flex items-center gap-1 cursor-pointer"
            >
              <ChevronLeft className="w-3.5 h-3.5" />
              <span>上一页</span>
            </button>
            <button
              type="button"
              disabled={page >= totalPages}
              onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
              className="px-2.5 py-1 rounded-lg border border-slate-200 dark:border-slate-700 disabled:opacity-40 hover:bg-black/5 dark:hover:bg-white/5 flex items-center gap-1 cursor-pointer"
            >
              <span>下一页</span>
              <ChevronRight className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      </div>

      {/* Create Blank Article Modal */}
      <CreateArticleModal
        theme={theme}
        isOpen={showCreateModal}
        onClose={() => setShowCreateModal(false)}
        onCreated={(newId, warning) => {
          setShowCreateModal(false);
          if (warning) {
            setToast({ type: 'err', text: `已创建 ${newId}，但补充元数据同步提示：${warning}` });
          }
          onOpenArticle(newId);
        }}
      />

      {/* Generate 8+1 + Vocab Audio Modal */}
      <GenerateLessonModal
        theme={theme}
        isOpen={showGenerateModal}
        onClose={() => setShowGenerateModal(false)}
        onImportedDraft={(newId) => {
          setShowGenerateModal(false);
          onOpenArticle(newId);
        }}
      />

      {/* Shared Course References Modal */}
      {refModalArticle && (
        <CourseReferencesPanel
          theme={theme}
          isModal
          articleId={refModalArticle.articleId}
          articleTitle={refModalArticle.title}
          loading={refModalArticle.loading}
          error={refModalArticle.error}
          courses={refModalArticle.courses}
          onClose={() => setRefModalArticle(null)}
          onJumpToCourse={onJumpToCourse}
        />
      )}
    </div>
  );
};
